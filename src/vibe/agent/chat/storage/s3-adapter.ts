/**
 * S3 storage adapter for chat file attachments
 */

import { Readable } from "node:stream";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { z } from "zod";

import { RunningTaskRegistry } from "../../../tasks/watchdog/registry";
import { agentEnv } from "../../env";
import { createStorageFileId } from "./file-id";
import type {
  ByteRange,
  FileListOptions,
  FileMetadata,
  FileUploadMetadata,
  ListedFileDeleteOptions,
  StorageAdapter,
  StoredFileContent,
} from "./index";
import { storedFileMetadataSchema } from "./local-adapter";
import { logChatStorageReadFailure } from "./read-error";
import { streamS3NodeBody } from "./s3-body-stream";
import { buildStorageFileUrl, isSinglePathSegment } from "./url-utils";

// S3 SDK XML parsing runs on the application thread. Keep pages small and
// yield between pages so guest cleanup never stalls concurrent HTTP traffic.
const ATTACHMENT_LIST_PAGE_SIZE = 25;
const MAINTENANCE_METADATA_CONCURRENCY = 4;
/** Version listing pages read per permanent delete (1000 entries each). */
const MAX_VERSION_LIST_PAGES = 10;
const storedObjectReferenceSchema = z.looseObject({ filename: z.string() });
const webByteChunkSchema = z.instanceof(Uint8Array);

/** The SDK's Web stream has no declared chunk type. */
function streamS3WebBody(
  source: ReadableStream,
): ReadableStream<Uint8Array<ArrayBuffer>> {
  return source.pipeThrough(
    new TransformStream({
      transform(
        chunk,
        controller: TransformStreamDefaultController<Uint8Array<ArrayBuffer>>,
      ) {
        const parsed = webByteChunkSchema.safeParse(chunk);
        if (!parsed.success) {
          controller.error(new TypeError("S3 body emitted a non-byte chunk"));
          return;
        }
        const { buffer, byteOffset, byteLength } = parsed.data;
        controller.enqueue(
          buffer instanceof ArrayBuffer
            ? new Uint8Array(buffer, byteOffset, byteLength)
            : new Uint8Array(parsed.data),
        );
      },
    }),
  );
}

/**
 * Yield a full macrotask timer turn so event-loop lag tickers and HTTP
 * readiness probes run between consecutive S3 list/metadata operations.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

export class S3StorageAdapter implements StorageAdapter {
  private client!: S3Client;
  private bucket!: string;
  private publicUrlBase?: string;

  constructor() {
    if (agentEnv.CHAT_STORAGE_TYPE !== "s3") {
      return;
    }

    this.bucket = agentEnv.S3_BUCKET;
    this.publicUrlBase = agentEnv.S3_PUBLIC_URL_BASE;

    this.client = new S3Client({
      region: agentEnv.S3_REGION,
      endpoint: agentEnv.S3_ENDPOINT,
      credentials: {
        accessKeyId: agentEnv.S3_ACCESS_KEY_ID,
        secretAccessKey: agentEnv.S3_SECRET_ACCESS_KEY,
      },
      forcePathStyle: true,
      // HA S2 reaches MinIO over WireGuard: a black-holed connect must fail
      // in seconds (the SDK then retries on a fresh socket, maxAttempts 3)
      // instead of hanging for the OS TCP timeout; a stalled transfer is cut
      // after a minute without bytes.
      requestHandler: {
        connectionTimeout: 5_000,
        requestTimeout: 60_000,
      },
    });
    this.client.middlewareStack.add(
      (next, context) =>
        (args): ReturnType<typeof next> => {
          const endPhase = RunningTaskRegistry.beginPhase(
            `s3:${context.commandName ?? "unknown"}`,
          );
          return next(args).finally(endPhase);
        },
      { step: "deserialize", name: "traceS3Lag" },
    );
    // The SDK's logger middleware walks every response through the schema
    // sensitive-field filter even with the default no-op logger (it calls
    // NoOpLogger.info with the filtered output). Profiled as the hot frame
    // of 1.3-1.9 s event-loop stalls during guest-media-cleanup on prod
    // (2026-11-25 06:00 UTC, ~1,900 List/Get calls). No logger is configured
    // here, so the middleware only burns CPU.
    this.client.middlewareStack.remove("loggerMiddleware");
  }

  async uploadFile(
    file: File | Buffer,
    metadata: FileUploadMetadata,
  ): Promise<{
    url: string;
    fileId: string;
    metadata: FileMetadata;
  }> {
    const fileId = createStorageFileId(metadata.fileIdPrefix);
    if (agentEnv.CHAT_STORAGE_TYPE !== "s3") {
      return {
        url: "",
        fileId,
        metadata: {
          id: fileId,
          filename: metadata.filename,
          originalFilename: metadata.filename,
          mimeType: metadata.mimeType,
          size: 0,
          uploadedAt: new Date(),
          threadId: metadata.threadId,
        },
      };
    }

    const ext = metadata.filename.split(".").pop();
    const storedFilename = `${fileId}${ext ? `.${ext}` : ""}`;

    // Key structure: chat-attachments/{threadId}/{fileId}.{ext}
    const fileKey = `chat-attachments/${metadata.threadId}/${storedFilename}`;

    let buffer: Buffer;
    let size: number;

    if (Buffer.isBuffer(file)) {
      buffer = file;
      size = buffer.length;
    } else {
      // File type - convert to Buffer
      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      size = file.size;
    }

    // Upload the file to S3
    const uploadCommand = new PutObjectCommand({
      Bucket: this.bucket,
      Key: fileKey,
      Body: buffer,
      ContentType: metadata.mimeType,
    });

    await this.client.send(uploadCommand);

    // Store metadata as a separate JSON object in S3
    const fileMetadata: FileMetadata = {
      id: fileId,
      filename: storedFilename,
      originalFilename: metadata.filename,
      mimeType: metadata.mimeType,
      size,
      uploadedAt: new Date(),
      uploadedBy: metadata.userId,
      leadId: metadata.leadId,
      threadId: metadata.threadId,
      messageId: metadata.messageId,
    };

    await this.writeFileMetadata(fileMetadata);

    // Generate URL
    const url = this.publicUrlBase
      ? `${this.publicUrlBase}/${fileKey}`
      : buildStorageFileUrl(metadata.threadId, storedFilename);

    return {
      url,
      fileId,
      metadata: fileMetadata,
    };
  }

  async deleteFile(
    fileId: string,
    threadId?: string,
    listed?: ListedFileDeleteOptions,
  ): Promise<void> {
    if (agentEnv.CHAT_STORAGE_TYPE !== "s3") {
      return;
    }

    if (
      listed &&
      (listed.file.id !== fileId ||
        listed.file.threadId !== threadId ||
        !isSinglePathSegment(fileId) ||
        !isSinglePathSegment(threadId) ||
        !isSinglePathSegment(listed.file.filename))
    ) {
      return Promise.reject(new Error("Invalid listed file metadata"));
    }
    const metadata =
      listed?.file ??
      (threadId
        ? await this.readMetadataObject(
            `chat-attachments/${threadId}/.metadata/${fileId}.json`,
            storedFileMetadataSchema,
          )
        : await this.getFileMetadata(fileId));
    if (!metadata) {
      return;
    }

    const fileKey = `chat-attachments/${metadata.threadId}/${metadata.filename}`;
    const metadataKey = `chat-attachments/${metadata.threadId}/.metadata/${fileId}.json`;

    // Delete the file
    try {
      const deleteFileCommand = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: fileKey,
      });
      await this.client.send(deleteFileCommand, {
        abortSignal: listed?.signal,
      });
    } catch (error) {
      if (listed) {
        return Promise.reject(error);
      }
      // File already deleted or doesn't exist
    }

    // Delete the metadata
    try {
      const deleteMetadataCommand = new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: metadataKey,
      });
      await this.client.send(deleteMetadataCommand, {
        abortSignal: listed?.signal,
      });
    } catch (error) {
      if (listed) {
        return Promise.reject(error);
      }
      // Metadata already deleted or doesn't exist
    }
  }

  async getFileUrl(fileId: string): Promise<string> {
    const metadata = await this.getFileMetadata(fileId);
    if (!metadata) {
      return "";
    }

    const fileKey = `chat-attachments/${metadata.threadId}/${metadata.filename}`;

    if (this.publicUrlBase) {
      return `${this.publicUrlBase}/${fileKey}`;
    }

    return buildStorageFileUrl(metadata.threadId, metadata.filename);
  }

  async deleteFileContent(
    file: FileMetadata,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.deleteAllVersions(
      `chat-attachments/${file.threadId}/${file.filename}`,
      signal,
    );
  }

  async deleteFileMetadata(file: FileMetadata): Promise<void> {
    await this.deleteAllVersions(
      `chat-attachments/${file.threadId}/.metadata/${file.id}.json`,
      AbortSignal.timeout(10_000),
    );
  }

  /**
   * Remove an object for good. The prod bucket is versioned (MinIO S1->S2
   * replication requires it), so a plain DeleteObject only adds a delete
   * marker and the bytes stay behind as a noncurrent version. This deletes
   * every version and delete marker of the exact key by VersionId; with
   * delete replication on, the replica drops them too. An unversioned bucket
   * lists one "null" version, which deletes the same way. Nothing listed
   * (already gone): one plain delete, which is a no-op.
   */
  private async deleteAllVersions(
    key: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const versionIds: string[] = [];
    let keyMarker: string | undefined;
    let versionIdMarker: string | undefined;
    for (let page = 0; page < MAX_VERSION_LIST_PAGES; page++) {
      const listing = await this.client.send(
        new ListObjectVersionsCommand({
          Bucket: this.bucket,
          Prefix: key,
          KeyMarker: keyMarker,
          VersionIdMarker: versionIdMarker,
        }),
        { abortSignal: signal },
      );
      for (const entry of [
        ...(listing.Versions ?? []),
        ...(listing.DeleteMarkers ?? []),
      ]) {
        // Prefix match: skip longer keys that merely start with this one.
        if (entry.Key === key && entry.VersionId) {
          versionIds.push(entry.VersionId);
        }
      }
      if (!listing.IsTruncated) {
        break;
      }
      keyMarker = listing.NextKeyMarker;
      versionIdMarker = listing.NextVersionIdMarker;
    }

    if (versionIds.length === 0) {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
        {
          abortSignal: signal,
        },
      );
      return;
    }
    for (const versionId of versionIds) {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
          VersionId: versionId,
        }),
        { abortSignal: signal },
      );
    }
  }

  async writeFileMetadata(file: FileMetadata): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: `chat-attachments/${file.threadId}/.metadata/${file.id}.json`,
        Body: JSON.stringify(file, null, 2),
        ContentType: "application/json",
      }),
    );
  }

  async getFileMetadata(
    fileId: string,
    threadId?: string,
    options?: { strict: boolean },
  ): Promise<FileMetadata | null> {
    if (
      agentEnv.CHAT_STORAGE_TYPE !== "s3" ||
      !isSinglePathSegment(fileId) ||
      (threadId !== undefined && !isSinglePathSegment(threadId))
    ) {
      return null;
    }

    if (threadId) {
      return this.readMetadataObject(
        `chat-attachments/${threadId}/.metadata/${fileId}.json`,
        storedFileMetadataSchema,
        options,
      );
    }

    // Search through all thread directories for this fileId
    // List all objects under chat-attachments/
    try {
      const { keys } = await this.listAllKeys("chat-attachments/");

      // Find all .metadata directories and check for our fileId
      for (const key of keys) {
        // Check if this is a metadata file for our fileId
        if (key.includes("/.metadata/") && key.endsWith(`/${fileId}.json`)) {
          const metadata = await this.readMetadataObject(
            key,
            storedFileMetadataSchema,
          );
          if (metadata) {
            return metadata;
          }
        }
      }
    } catch {
      // Bucket or prefix doesn't exist
      return null;
    }

    return null;
  }

  async fileExists(fileId: string): Promise<boolean> {
    if (agentEnv.CHAT_STORAGE_TYPE !== "s3") {
      return false;
    }

    const metadata = await this.getFileMetadata(fileId);
    if (!metadata) {
      return false;
    }

    try {
      const fileKey = `chat-attachments/${metadata.threadId}/${metadata.filename}`;
      const headCommand = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: fileKey,
      });

      await this.client.send(headCommand);
      return true;
    } catch {
      return false;
    }
  }

  async readFileAsBase64(
    fileId: string,
    threadId: string,
  ): Promise<string | null> {
    const file = await this.readFileBytes(fileId, threadId);
    return file ? file.bytes.toString("base64") : null;
  }

  async readFileBytes(
    fileId: string,
    threadId: string,
  ): Promise<{ bytes: Buffer; metadata: FileMetadata } | null> {
    if (
      agentEnv.CHAT_STORAGE_TYPE !== "s3" ||
      !isSinglePathSegment(fileId) ||
      !isSinglePathSegment(threadId)
    ) {
      return null;
    }

    // The lookup only needs the stored filename. Validate the rest before
    // returning metadata so an object read failure still has its own evidence.
    const reference = await this.readMetadataObject(
      `chat-attachments/${threadId}/.metadata/${fileId}.json`,
      storedObjectReferenceSchema,
    );
    if (!reference || !isSinglePathSegment(reference.filename)) {
      return null;
    }

    try {
      const fileResult = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: `chat-attachments/${threadId}/${reference.filename}`,
        }),
      );
      const fileBytes = await fileResult.Body?.transformToByteArray();
      if (!fileBytes) {
        return null;
      }
      const metadata = storedFileMetadataSchema.safeParse(reference);
      if (!metadata.success) {
        logChatStorageReadFailure(
          "s3-parse-object-metadata",
          "INVALID_METADATA",
        );
        return null;
      }
      // Wrap the received bytes without copying them.
      return {
        bytes: Buffer.from(
          fileBytes.buffer,
          fileBytes.byteOffset,
          fileBytes.byteLength,
        ),
        metadata: metadata.data,
      };
    } catch (error) {
      this.logObjectReadFailure(
        "s3-get-object-bytes",
        error instanceof Error ? error : undefined,
      );
      return null;
    }
  }

  async getFileSize(
    threadId: string,
    filename: string,
  ): Promise<number | null> {
    if (
      agentEnv.CHAT_STORAGE_TYPE !== "s3" ||
      !isSinglePathSegment(threadId) ||
      !isSinglePathSegment(filename)
    ) {
      return null;
    }
    try {
      const result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: `chat-attachments/${threadId}/${filename}`,
        }),
      );
      return result.ContentLength ?? null;
    } catch (error) {
      this.logObjectReadFailure(
        "s3-head-object",
        error instanceof Error ? error : undefined,
      );
      return null;
    }
  }

  async readFileContent(
    threadId: string,
    filename: string,
    range?: ByteRange,
  ): Promise<StoredFileContent | null> {
    if (
      agentEnv.CHAT_STORAGE_TYPE !== "s3" ||
      !isSinglePathSegment(threadId) ||
      !isSinglePathSegment(filename)
    ) {
      return null;
    }
    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: `chat-attachments/${threadId}/${filename}`,
          Range: range ? `bytes=${range.start}-${range.end}` : undefined,
        }),
      );
      if (!result.Body) {
        return null;
      }
      const body =
        result.Body instanceof Readable
          ? streamS3NodeBody(result.Body)
          : streamS3WebBody(result.Body.transformToWebStream());
      if (
        result.ContentLength === undefined ||
        (range &&
          (!result.ContentRange?.startsWith(
            `bytes ${range.start}-${range.end}/`,
          ) ||
            result.ContentLength !== range.end - range.start + 1))
      ) {
        await body.cancel();
        return null;
      }
      return { body, length: result.ContentLength };
    } catch (error) {
      this.logObjectReadFailure(
        "s3-get-object",
        error instanceof Error ? error : undefined,
      );
      return null;
    }
  }

  private logObjectReadFailure(
    operation: string,
    error: Error | undefined,
  ): void {
    let errorCode = "UNKNOWN";
    if (error instanceof S3ServiceException) {
      const { name, $metadata } = error;
      if (name === "NoSuchKey" || name === "NotFound" || name === "404") {
        return;
      }
      const status = $metadata.httpStatusCode;
      if (
        /^(?:AccessDenied|ExpiredToken|InternalError|InvalidAccessKeyId|InvalidObjectState|InvalidRange|NoSuchBucket|RequestTimeout|ServiceUnavailable|SignatureDoesNotMatch|SlowDown)$/.test(
          name,
        )
      ) {
        errorCode = name;
      } else if (
        status &&
        Number.isInteger(status) &&
        status >= 400 &&
        status < 600
      ) {
        errorCode = `HTTP_${status}`;
      }
    } else if (error instanceof Error && "code" in error) {
      const code = error.code;
      if (
        typeof code === "string" &&
        /^(?:EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EPIPE|ETIMEDOUT)$/.test(
          code,
        )
      ) {
        errorCode = code;
      }
    }
    logChatStorageReadFailure(operation, errorCode);
  }

  async listFilesByThread(
    threadId: string,
    options?: FileListOptions,
  ): Promise<FileMetadata[]> {
    if (agentEnv.CHAT_STORAGE_TYPE !== "s3") {
      return [];
    }

    const prefix = `chat-attachments/${threadId}/.metadata/${options?.fileIdPrefix ?? ""}`;
    const results: FileMetadata[] = [];

    try {
      const { keys } = await this.listAllKeys(prefix, {
        maxKeys: ATTACHMENT_LIST_PAGE_SIZE,
        signal: options?.signal,
        // Listings can round LastModified down to a whole second. The
        // metadata timestamp below applies the exact cache cutoff.
        modifiedAfter: options?.uploadedAfter
          ? new Date(options.uploadedAfter.getTime() - 1_000)
          : undefined,
      });

      const metadataKeys = keys.filter((key) => key.endsWith(".json"));
      const concurrency = options?.parallelMetadataReads
        ? MAINTENANCE_METADATA_CONCURRENCY
        : 1;
      for (
        let offset = 0;
        offset < metadataKeys.length;
        offset += concurrency
      ) {
        const batch = await Promise.allSettled(
          metadataKeys
            .slice(offset, offset + concurrency)
            .map((key) =>
              this.readMetadataObject(key, storedFileMetadataSchema, options),
            ),
        );
        for (const entry of batch) {
          if (entry.status === "rejected") {
            return Promise.reject(entry.reason);
          }
          const metadata = entry.value;
          if (
            metadata &&
            (!options?.uploadedAfter ||
              metadata.uploadedAt > options.uploadedAfter)
          ) {
            results.push(metadata);
          }
        }
        await yieldToEventLoop();
      }
    } catch (error) {
      if (options?.strict) {
        return Promise.reject(error);
      }
      // Bucket/prefix doesn't exist - return empty
    }

    return results;
  }

  async listThreadIds(signal?: AbortSignal): Promise<string[]> {
    if (agentEnv.CHAT_STORAGE_TYPE !== "s3") {
      return [];
    }

    const root = "chat-attachments/";
    const { prefixes } = await this.listAllKeys(root, {
      delimiter: "/",
      maxKeys: ATTACHMENT_LIST_PAGE_SIZE,
      signal,
    });
    return prefixes
      .map((prefix) => prefix.slice(root.length).replace(/\/$/, ""))
      .filter((threadId) => threadId.length > 0);
  }

  /**
   * List every key (and, with a delimiter, every common prefix) under a
   * prefix, following continuation tokens past the 1000-object page limit.
   */
  private async listAllKeys(
    prefix: string,
    options?: {
      delimiter?: string;
      maxKeys?: number;
      signal?: AbortSignal;
      modifiedAfter?: Date;
    },
  ): Promise<{ keys: string[]; prefixes: string[] }> {
    const keys: string[] = [];
    const prefixes: string[] = [];
    let continuationToken: string | undefined;

    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          Delimiter: options?.delimiter,
          MaxKeys: options?.maxKeys,
          ContinuationToken: continuationToken,
        }),
        { abortSignal: options?.signal },
      );
      for (const obj of response.Contents ?? []) {
        if (
          obj.Key &&
          (!options?.modifiedAfter ||
            !obj.LastModified ||
            obj.LastModified > options.modifiedAfter)
        ) {
          keys.push(obj.Key);
        }
      }
      for (const common of response.CommonPrefixes ?? []) {
        if (common.Prefix) {
          prefixes.push(common.Prefix);
        }
      }
      continuationToken = response.IsTruncated
        ? response.NextContinuationToken
        : undefined;
      if (continuationToken) {
        await yieldToEventLoop();
      }
    } while (continuationToken);

    return { keys, prefixes };
  }

  private async readMetadataObject<TSchema extends z.ZodType>(
    key: string,
    schema: TSchema,
    options?: { strict?: boolean; signal?: AbortSignal },
  ): Promise<z.output<TSchema> | null> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: options?.signal },
      );
      const body = await result.Body?.transformToString();
      if (!body) {
        return null;
      }
      return z.parse(schema, JSON.parse(body));
    } catch (error) {
      if (
        options?.strict &&
        !(error instanceof S3ServiceException && error.name === "NoSuchKey")
      ) {
        return Promise.reject(error);
      }
      // Missing or unreadable metadata object
      return null;
    }
  }
}
