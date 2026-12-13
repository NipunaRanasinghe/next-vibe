/**
 * IMAP Connection Repository
 * Core service for managing IMAP connections with connection pooling and error handling
 */

import "server-only";

import type { HeaderValue } from "mailparser";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { createImap } from "@/messenger/providers/email/imap-client/safe-imap";

import type { ImapAccountShape } from "../db";
import {
  ImapAuthMethod,
  ImapConnectionStatus,
  ImapSpecialUseType,
} from "../enum";
import type { ImapClientT } from "../i18n";
import type {
  ImapConnectionConfig,
  ImapConnectionTestRequestOutput,
  ImapConnectionTestResponseOutput,
  ImapFolderInfo,
  ImapFolderListRequestOutput,
  ImapFolderListResponseOutput,
  ImapMessageInfo,
  ImapMessageListRequestOutput,
  ImapMessageListResponseOutput,
} from "./config";

/**
 * IMAP Box Information from node-imap library
 */
interface ImapBoxInfo {
  displayName?: string;
  delimiter?: string;
  noselect?: boolean;
  children?: Record<string, ImapBoxInfo>;
  special_use_attrib?: string;
  uidvalidity?: number;
  uidnext?: number;
  messages?: {
    total?: number;
    recent?: number;
    unseen?: number;
  };
}

/**
 * IMAP Message Structure Information
 */
interface ImapMessageStruct {
  disposition?: {
    type?: string;
    params?: Record<string, string>;
  };
  type?: string;
  subtype?: string;
  params?: Record<string, string>;
  id?: string;
  description?: string;
  encoding?: string;
  size?: number;
  lines?: number;
  md5?: string;
  partID?: string;
}

const imapStructSchema = z.looseObject({
  disposition: z
    .looseObject({
      type: z.string().optional(),
      params: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

const imapStructArrayOrSingleSchema = z.union([
  imapStructSchema,
  z.array(imapStructSchema.catch({})),
]);

function formatHeaderValue(value: HeaderValue): string {
  if (typeof value === "string") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const item of value) {
      if (typeof item === "string") {
        parts.push(item);
      } else if ("text" in item && typeof item.text === "string") {
        parts.push(item.text);
      } else if (typeof item.value === "string") {
        parts.push(item.value);
      }
    }
    return parts.join(", ");
  }
  if ("text" in value && typeof value.text === "string") {
    return value.text;
  }
  if ("value" in value && typeof value.value === "string") {
    return value.value;
  }
  return "";
}

/**
 * IMAP Connection Repository Implementation
 */
export class ImapConnectionRepository {
  /**
   * Map IMAP special use attributes to our enum values
   */
  private static mapImapSpecialUseType(
    specialUseAttrib?: string,
  ): (typeof ImapSpecialUseType)[keyof typeof ImapSpecialUseType] | undefined {
    if (!specialUseAttrib) {
      return undefined;
    }

    // IMAP special use attributes come with backslashes (e.g., "\Trash", "\Drafts")
    // We need to map them to our enum values
    switch (specialUseAttrib.toLowerCase()) {
      case "\\trash":
        return ImapSpecialUseType.TRASH;
      case "\\drafts":
        return ImapSpecialUseType.DRAFTS;
      case "\\sent":
        return ImapSpecialUseType.SENT;
      case "\\archive":
        return ImapSpecialUseType.ARCHIVE;
      case "\\junk":
      case "\\spam":
        return ImapSpecialUseType.JUNK;
      case "\\inbox":
        return ImapSpecialUseType.INBOX;
      default:
        return undefined;
    }
  }

  /**
   * Create connection configuration from account
   */
  private static createConnectionConfig(
    account: ImapAccountShape,
  ): ImapConnectionConfig {
    return {
      host: account.host,
      port: account.port,
      secure: account.secure || false,
      username: account.username,
      password: account.password,
      authMethod: account.authMethod || ImapAuthMethod.PLAIN,
      connectionTimeout: account.connectionTimeout || 30000,
      keepAlive: account.keepAlive || false,
    };
  }

  /**
   * Test IMAP connection
   */
  static async testConnection(
    data: ImapConnectionTestRequestOutput,
    logger: EndpointLogger,
    t: ImapClientT,
  ): Promise<ResponseType<ImapConnectionTestResponseOutput>> {
    const startTime = Date.now();
    const config = ImapConnectionRepository.createConnectionConfig(
      data.account,
    );

    try {
      logger.debug("Testing IMAP connection", {
        host: config.host,
        port: config.port,
        username: config.username,
      });

      // Implement actual IMAP connection test
      try {
        // Basic validation
        if (
          !config.host ||
          !config.port ||
          !config.username ||
          !config.password
        ) {
          logger.error("IMAP connection test failed", {
            error: "Missing required configuration",
            host: config.host,
            port: config.port,
            username: config.username,
          });
          return fail({
            message: t("imapErrors.validation.account.username.required"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // Validate port range
        if (config.port < 1 || config.port > 65535) {
          logger.error("IMAP connection test failed", {
            error: "Invalid port number",
            port: config.port,
          });
          return fail({
            message: t("imapErrors.validation.account.port.invalid"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // Validate host format (basic check)
        if (!/^[a-zA-Z0-9.-]+$/.test(config.host)) {
          logger.error("IMAP connection test failed", {
            error: "Invalid host format",
            host: config.host,
          });
          return fail({
            message: t("imapErrors.validation.account.host.invalid"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        // Implement actual IMAP connection test using node-imap
        return await new Promise<
          ResponseType<ImapConnectionTestResponseOutput>
        >((resolve) => {
          const imap = createImap({
            user: config.username,
            password: config.password,
            host: config.host,
            port: config.port,
            tls: config.secure,
            tlsOptions: { rejectUnauthorized: false },
            connTimeout: 10000,
            authTimeout: 5000,
          });

          let resolved = false;

          const resolveOnce = (
            result: ResponseType<ImapConnectionTestResponseOutput>,
          ): void => {
            if (!resolved) {
              resolved = true;
              resolve(result);
            }
          };

          imap.once("ready", () => {
            const responseTime = Date.now() - startTime;

            logger.debug("IMAP connection test successful", {
              host: config.host,
              responseTime,
            });

            resolveOnce(
              success({
                success: true,
                message: t("imap.connection.test.success"),
                connectionStatus: ImapConnectionStatus.CONNECTED,
                details: {
                  host: config.host,
                  port: config.port,
                  secure: config.secure,
                  authMethod: config.authMethod,
                  responseTime,
                  serverCapabilities: [],
                },
              }),
            );

            imap.end();
          });

          imap.once("error", (error: Error) => {
            logger.error("IMAP connection test failed", {
              error: error.message || "IMAP connection error",
              host: config.host,
              port: config.port,
              secure: config.secure,
              username: config.username,
              errorDetails: error,
            });

            resolveOnce(
              fail({
                message: t("imapErrors.connection.test.failed"),
                errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
              }),
            );
          });

          // Timeout fallback
          setTimeout(() => {
            resolveOnce(
              fail({
                message: t("imap.connection.test.timeout"),
                errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
              }),
            );
          }, 15000);

          imap.connect();
        });
      } catch (error) {
        logger.error("IMAP connection test failed", parseError(error));

        return fail({
          message: t("imap.connection.test.failed"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }
    } catch (error) {
      logger.error("IMAP connection test failed", parseError(error));

      return fail({
        message: t("imap.connection.test.failed"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * List folders from IMAP server
   */
  static async listFolders(
    data: ImapFolderListRequestOutput,
    logger: EndpointLogger,
    t: ImapClientT,
  ): Promise<ResponseType<ImapFolderListResponseOutput>> {
    try {
      logger.debug("Listing IMAP folders", { accountId: data.account.id });

      // Implement actual folder listing using IMAP
      const folders = await new Promise<ImapFolderInfo[]>((resolve, reject) => {
        const imap = createImap({
          user: data.account.username,
          password: data.account.password,
          host: data.account.host,
          port: data.account.port,
          tls: data.account.secure || false,
          tlsOptions: { rejectUnauthorized: false },
          connTimeout: 10000,
          authTimeout: 5000,
        });

        imap.once("ready", () => {
          imap.getBoxes((err, boxes) => {
            if (err) {
              reject(err);
              return;
            }

            const folderList: ImapFolderInfo[] = [];

            const processBox = (
              box: ImapBoxInfo,
              name: string,
              path: string,
            ): void => {
              folderList.push({
                name,
                displayName: box.displayName || name,
                path,
                delimiter: box.delimiter || "/",
                isSelectable: !box.noselect,
                hasChildren: Boolean(
                  box.children && Object.keys(box.children).length > 0,
                ),
                isSpecialUse: Boolean(box.special_use_attrib),
                specialUseType: ImapConnectionRepository.mapImapSpecialUseType(
                  box.special_use_attrib,
                ),
                uidValidity: box.uidvalidity || undefined,
                uidNext: box.uidnext || undefined,
                messageCount: box.messages?.total || 0,
                recentCount: box.messages?.recent || 0,
                unseenCount: box.messages?.unseen || 0,
              });

              if (box.children) {
                Object.keys(box.children).forEach((childName) => {
                  const childPath = path
                    ? `${path}${box.delimiter || "/"}${childName}`
                    : childName;
                  processBox(box.children![childName], childName, childPath);
                });
              }
            };

            Object.keys(boxes).forEach((boxName) => {
              processBox(boxes[boxName], boxName, boxName);
            });

            resolve(folderList);
            imap.end();
          });
        });

        imap.once("error", (err: Error) => {
          reject(err);
        });

        imap.connect();
      });

      return success({ folders });
    } catch (error) {
      logger.error("Error listing IMAP folders", parseError(error));
      return fail({
        message: t("imapErrors.connection.folders.list.failed"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
  }

  /**
   * List messages from IMAP folder
   */
  static async listMessages(
    data: ImapMessageListRequestOutput,
    logger: EndpointLogger,
    t: ImapClientT,
  ): Promise<ResponseType<ImapMessageListResponseOutput>> {
    try {
      logger.debug("Listing IMAP messages", {
        accountId: data.account.id,
        folderPath: data.folderPath,
      });

      // Implement actual message listing using IMAP
      const messages = await new Promise<ImapMessageInfo[]>(
        (resolve, reject) => {
          const imap = createImap({
            user: data.account.username,
            password: data.account.password,
            host: data.account.host,
            port: data.account.port,
            tls: data.account.secure || false,
            tlsOptions: { rejectUnauthorized: false },
            connTimeout: 10000,
            authTimeout: 5000,
          });

          imap.once("ready", () => {
            imap.openBox(data.folderPath, true, (err) => {
              if (err) {
                reject(err);
                return;
              }

              const searchCriteria: (string | (string | Date)[])[] = ["ALL"];
              if (data.options?.since) {
                searchCriteria.push(["SINCE", data.options.since]);
              }
              if (data.options?.before) {
                searchCriteria.push(["BEFORE", data.options.before]);
              }

              imap.search(searchCriteria, (searchErr, results) => {
                if (searchErr) {
                  reject(searchErr);
                  return;
                }

                if (!results || results.length === 0) {
                  resolve([]);
                  imap.end();
                  return;
                }

                // Apply limit if specified
                const limit = data.options?.limit || 50;
                // Fetch newest messages: take last N from results (IMAP returns oldest-first)
                const limitedResults = results.slice(-limit);

                const fetch = imap.fetch(limitedResults, {
                  bodies: "",
                  struct: true,
                });

                const messageList: ImapMessageInfo[] = [];
                let pendingCount = 0;
                let fetchEnded = false;

                const tryResolve = (): void => {
                  if (fetchEnded && pendingCount === 0) {
                    resolve(messageList);
                    imap.end();
                  }
                };

                fetch.on("message", (msg) => {
                  const chunks: Buffer[] = [];
                  let attributes: {
                    uid?: number;
                    size?: number;
                    flags?: string[];
                    struct?: ImapMessageStruct | ImapMessageStruct[];
                  } = {};
                  pendingCount++;

                  msg.on("body", (stream) => {
                    stream.on("data", (chunk: Buffer) => {
                      chunks.push(chunk);
                    });
                  });

                  msg.on("attributes", (attrs) => {
                    const parsedStruct =
                      imapStructArrayOrSingleSchema.safeParse(attrs.struct);
                    attributes = {
                      uid: attrs.uid,
                      size: attrs.size,
                      flags: attrs.flags,
                      struct: parsedStruct.success
                        ? parsedStruct.data
                        : undefined,
                    };
                  });

                  msg.once("end", () => {
                    const rawEmail = Buffer.concat(chunks);
                    void (async (): Promise<void> => {
                      try {
                        // Lazy: mailparser's module graph costs ~80 ms of
                        // sync evaluation; only IMAP sync needs it.
                        const { simpleParser } = await import("mailparser");
                        // textAsHtml is never read; skipping it skips
                        // linkify over the whole text part.
                        const parsed = await simpleParser(rawEmail, {
                          skipTextToHtml: true,
                        });
                        const rawMessageId = parsed.messageId || "";
                        const messageId =
                          rawMessageId ||
                          `uid-${attributes.uid || 0}-${data.account.id}`;

                        const headers: Record<string, string> = {};
                        parsed.headers.forEach((value, key) => {
                          headers[key] = formatHeaderValue(value);
                        });

                        messageList.push({
                          uid: attributes.uid || 0,
                          messageId,
                          subject: parsed.subject || "",
                          from: parsed.from?.text || "",
                          to: parsed.to
                            ? Array.isArray(parsed.to)
                              ? parsed.to.map((a) => a.text).join(", ")
                              : parsed.to.text
                            : "",
                          date: parsed.date || new Date(),
                          size: attributes.size || 0,
                          flags: attributes.flags || [],
                          headers,
                          bodyText: parsed.text || undefined,
                          bodyHtml: parsed.html || undefined,
                          hasAttachments:
                            ImapConnectionRepository.checkHasAttachments(
                              attributes.struct,
                            ),
                          attachmentCount:
                            ImapConnectionRepository.countAttachments(
                              attributes.struct,
                            ),
                        });
                      } catch {
                        // ignore parse errors for individual messages
                      } finally {
                        pendingCount--;
                        tryResolve();
                      }
                    })();
                  });
                });

                fetch.once("error", (fetchErr) => {
                  reject(fetchErr);
                });

                fetch.once("end", () => {
                  fetchEnded = true;
                  tryResolve();
                });
              });
            });
          });

          imap.once("error", (err: Error) => {
            reject(err);
          });

          imap.connect();
        },
      );

      return success({ messages });
    } catch (error) {
      logger.error("Error listing IMAP messages", parseError(error));
      return fail({
        message: t("imapErrors.connection.messages.list.failed"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
  }

  /**
   * Check if message has attachments based on structure
   */
  private static checkHasAttachments(
    struct: ImapMessageStruct | ImapMessageStruct[] | undefined,
  ): boolean {
    if (!struct) {
      return false;
    }

    // Check if it's a multipart message
    if (Array.isArray(struct)) {
      return struct.some((part: ImapMessageStruct) => {
        const disposition = part.disposition;
        return Boolean(
          disposition?.type &&
          typeof disposition.type === "string" &&
          disposition.type.toLowerCase() === "attachment",
        );
      });
    }

    // Check single part
    const disposition = struct.disposition;
    return Boolean(
      disposition?.type &&
      typeof disposition.type === "string" &&
      disposition.type.toLowerCase() === "attachment",
    );
  }

  /**
   * Count attachments in message structure
   */
  private static countAttachments(
    struct: ImapMessageStruct | ImapMessageStruct[] | undefined,
  ): number {
    if (!struct) {
      return 0;
    }

    // Check if it's a multipart message
    if (Array.isArray(struct)) {
      return struct.filter((part: ImapMessageStruct) => {
        const disposition = part.disposition;
        return (
          disposition?.type &&
          typeof disposition.type === "string" &&
          disposition.type.toLowerCase() === "attachment"
        );
      }).length;
    }

    // Check single part
    const disposition = struct.disposition;
    return disposition?.type &&
      typeof disposition.type === "string" &&
      disposition.type.toLowerCase() === "attachment"
      ? 1
      : 0;
  }
}
