import "server-only";

import { join } from "node:path";
import { Worker } from "node:worker_threads";

import { z } from "zod";

import { getVibeDir } from "@/env/paths";

const payloadSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), payload: z.string().nullable() }),
  z.object({ ok: z.literal(false) }),
]);
const snapshots = new Map<
  "admin" | "customer" | "public",
  { version: string; payload: Promise<string | null> }
>();

/** Prepare one wire snapshot per role and release off the renderer thread. */
export function readCapabilitiesPayload(
  role: "admin" | "customer" | "public",
  version: string,
): Promise<string | null> {
  const cached = snapshots.get(role);
  if (cached?.version === version) {
    return cached.payload;
  }
  const payload = new Promise<string | null>((resolve, reject) => {
    const worker = new Worker(
      join(
        getVibeDir(),
        "remote-connection/sync/capabilities-payload.worker.ts",
      ),
      { workerData: { role, projectRoot: process.cwd() }, env: {} },
    );
    worker.once("message", (value: z.infer<typeof payloadSchema>) => {
      const parsed = payloadSchema.safeParse(value);
      if (!parsed.success) {
        reject(parsed.error);
      } else if (parsed.data.ok) {
        resolve(parsed.data.payload);
      } else {
        reject(new Error("Generated capability snapshot is invalid"));
      }
    });
    worker.once("error", reject);
    worker.once("exit", (code) =>
      reject(
        new Error(
          `Capability snapshot worker exited with code ${String(code)}`,
        ),
      ),
    );
  });
  snapshots.set(role, { version, payload });
  const clear = (): void => {
    if (snapshots.get(role)?.payload === payload) {
      snapshots.delete(role);
    }
  };
  void payload.then((result) => {
    if (result === null) {
      clear();
    }
    return result;
  }, clear);
  return payload;
}
