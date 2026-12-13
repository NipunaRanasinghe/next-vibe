import "server-only";

import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  sql,
  sum,
} from "drizzle-orm";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { creditTransactions, creditWallets } from "@/credits/db";
import { v1MediaJobs } from "@/v1/db";

import { providerGenerationAttempts } from "../ai-stream/provider-costs/db";
import { chatThreads } from "../chat/db";
import { type FileMetadata, getStorageAdapter } from "../chat/storage";
import { isSafeStoredFile } from "../chat/storage/storage-purge/selection";
import { findDeletedThreadNamespaces } from "../chat/storage/storage-purge/thread-deletion";
import { buildStorageFilePath } from "../chat/storage/storage-url";
import { findReferencedNamespaces } from "../chat/storage/thread-orphan-sweep/references";
import { isThreadNamespaceCandidate } from "../chat/storage/thread-orphan-sweep/selection";
import { MEDIA_PROVIDER_REFUSAL_REASON } from "../models/media-refusal";
import { VIDEO_GEN_ALIAS } from "../video-generation/constants";
import {
  videoGenModelDefinitions,
  VideoGenModelId,
} from "../video-generation/models";
import { studioGenerations } from "./db";

const NAMESPACE_BATCH = 100;
const STORAGE_CONCURRENCY = 6;
// Let in-flight generations on the old app finish writing their Studio rows.
const SETTLE_MS = 60_000;

interface StandaloneCharge {
  userId: string | null;
  providerJobId: string | null;
  modelId: string | null;
  providerFinishedAt: Date | null;
  chargedAt: Date;
  amount: string | null;
}

async function findStandaloneCharges(
  before: Date,
): Promise<StandaloneCharge[]> {
  return db
    .select({
      userId: creditWallets.userId,
      providerJobId: creditTransactions.providerJobId,
      modelId: creditTransactions.modelId,
      providerFinishedAt: providerGenerationAttempts.endedAt,
      chargedAt: creditTransactions.createdAt,
      amount: sum(sql`-${creditTransactions.amount}`),
    })
    .from(providerGenerationAttempts)
    .innerJoin(
      creditTransactions,
      eq(
        creditTransactions.providerJobId,
        providerGenerationAttempts.generationId,
      ),
    )
    .innerJoin(creditWallets, eq(creditTransactions.walletId, creditWallets.id))
    .where(
      and(
        eq(creditTransactions.feature, VIDEO_GEN_ALIAS),
        sql`${creditTransactions.metadata}->>'reason' IS DISTINCT FROM ${MEDIA_PROVIDER_REFUSAL_REASON}`,
        lt(creditTransactions.amount, 0),
        lt(creditTransactions.createdAt, before),
        isNotNull(creditWallets.userId),
        isNull(providerGenerationAttempts.threadId),
        isNull(providerGenerationAttempts.messageId),
        isNotNull(providerGenerationAttempts.endedAt),
        notExists(
          db
            .select({ id: studioGenerations.id })
            .from(studioGenerations)
            .where(
              eq(
                studioGenerations.providerJobId,
                creditTransactions.providerJobId,
              ),
            ),
        ),
        notExists(
          db
            .select({ id: v1MediaJobs.id })
            .from(v1MediaJobs)
            .where(
              eq(v1MediaJobs.providerJobId, creditTransactions.providerJobId),
            ),
        ),
      ),
    )
    .groupBy(
      creditWallets.userId,
      creditTransactions.providerJobId,
      creditTransactions.modelId,
      providerGenerationAttempts.endedAt,
      creditTransactions.createdAt,
    );
}

/** Recover only owner-verified clips that match exactly one paid standalone job. */
export async function recoverStandaloneVideos(
  logger: EndpointLogger,
): Promise<void> {
  const charges = await findStandaloneCharges(new Date(Date.now() - SETTLE_MS));
  if (!charges.length) {
    return;
  }
  const uploadedAfter = new Date(
    charges.reduce(
      (earliest, charge) =>
        Math.min(earliest, charge.providerFinishedAt?.getTime() ?? earliest),
      Date.now(),
    ) - 1,
  );
  const storage = getStorageAdapter();
  const namespaces = (await storage.listThreadIds()).filter(
    isThreadNamespaceCandidate,
  );
  const matches = new Map<StandaloneCharge, FileMetadata | null>();
  for (let offset = 0; offset < namespaces.length; offset += NAMESPACE_BATCH) {
    const batch = namespaces.slice(offset, offset + NAMESPACE_BATCH);
    const threads = await db
      .select({ id: chatThreads.id })
      .from(chatThreads)
      .where(inArray(chatThreads.id, batch));
    const stored = new Set(threads.map(({ id }) => id));
    const threadless = batch.filter(
      (namespace) => !stored.has(namespace.toLowerCase()),
    );
    const tombstones = await findDeletedThreadNamespaces(db, threadless);
    const candidates = threadless.filter(
      (namespace) => !tombstones.has(namespace.toLowerCase()),
    );
    for (let i = 0; i < candidates.length; i += STORAGE_CONCURRENCY) {
      const files = await Promise.all(
        candidates.slice(i, i + STORAGE_CONCURRENCY).map(async (namespace) =>
          (
            await storage.listFilesByThread(namespace, {
              strict: true,
              uploadedAfter,
            })
          ).filter((file) => isSafeStoredFile(file, namespace)),
        ),
      );
      for (const file of files.flat()) {
        if (
          !file.uploadedBy ||
          file.leadId ||
          file.messageId ||
          !z.uuid().safeParse(file.id).success ||
          !/^generated-video-\d+\.(mp4|webm)$/.test(file.originalFilename) ||
          !file.mimeType.startsWith("video/") ||
          ![`${file.id}.mp4`, `${file.id}.webm`].includes(file.filename)
        ) {
          continue;
        }
        const uploadedAt = file.uploadedAt.getTime();
        const candidatesForFile = charges.filter(
          (charge) =>
            charge.userId === file.uploadedBy &&
            charge.providerFinishedAt &&
            charge.providerFinishedAt.getTime() <= uploadedAt &&
            uploadedAt <= charge.chargedAt.getTime(),
        );
        for (const charge of candidatesForFile) {
          // A file that matches multiple debits is never safe to restore.
          matches.set(
            charge,
            candidatesForFile.length === 1 && !matches.has(charge)
              ? file
              : null,
          );
        }
      }
    }
  }

  let restored = 0;
  for (const [charge, file] of matches) {
    const model = z.enum(VideoGenModelId).safeParse(charge.modelId);
    if (!file || !charge.userId || !model.success) {
      continue;
    }
    const referenced = await findReferencedNamespaces([file.threadId]);
    if (
      referenced.size ||
      !(await storage.getFileSize(file.threadId, file.filename))
    ) {
      continue;
    }
    const rows = await db
      .insert(studioGenerations)
      .values({
        id: file.id,
        userId: charge.userId,
        kind: "video",
        model: model.data,
        title: videoGenModelDefinitions[model.data].name,
        createdAt: file.uploadedAt,
        status: "completed",
        url: buildStorageFilePath(file.threadId, file.filename),
        credits: Number(charge.amount),
        providerJobId: charge.providerJobId,
      })
      .onConflictDoNothing()
      .returning({ id: studioGenerations.id });
    restored += rows.length;
  }
  logger.info("Standalone video history recovery finished", {
    restored,
    candidateCharges: charges.length,
  });
}
