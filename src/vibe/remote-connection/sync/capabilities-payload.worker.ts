import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

import { z } from "zod";

import { GENERATED_DIR } from "@/env/paths";

import { RemoteToolCapabilitySchema } from "../db";

async function prepareSnapshot(): Promise<void> {
  try {
    const { role, projectRoot } = z
      .object({
        role: z.enum(["admin", "customer", "public"]),
        projectRoot: z.string(),
      })
      .parse(workerData);
    const path = join(
      projectRoot,
      GENERATED_DIR,
      "remote-capabilities",
      "en",
      `${role}.json`,
    );
    const snapshot = await readFile(path, "utf8").catch(() => null);
    const payload =
      snapshot === null
        ? null
        : JSON.stringify(
            z.array(RemoteToolCapabilitySchema).parse(JSON.parse(snapshot)),
          );
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- This is a node:worker_threads MessagePort.
    parentPort?.postMessage({ ok: true, payload });
  } catch {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- This is a node:worker_threads MessagePort.
    parentPort?.postMessage({ ok: false });
  }
}

void prepareSnapshot();
