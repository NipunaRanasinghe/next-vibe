import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { z } from "zod";

import { GENERATED_DIR } from "@/env/paths";

import { RemoteToolCapabilitySchema } from "../db";
import { readCapabilitiesPayload } from "./capabilities-payload";

describe("sync capability payload", () => {
  for (const role of ["admin", "customer", "public"] as const) {
    it(`keeps the validated ${role} wire snapshot`, async () => {
      const source = await readFile(
        join(GENERATED_DIR, "remote-capabilities", "en", `${role}.json`),
        "utf8",
      );
      const catalog = z.array(RemoteToolCapabilitySchema).parse(JSON.parse(source));
      const expected = JSON.stringify(catalog);
      const pending = readCapabilitiesPayload(role, "fixture-version");
      expect(readCapabilitiesPayload(role, "fixture-version")).toBe(pending);
      const actual = await pending;
      expect(catalog.length).toBeGreaterThan(0);
      expect(actual).not.toBeNull();
      expect(createHash("sha256").update(actual ?? "").digest("hex")).toBe(
        createHash("sha256").update(expected).digest("hex"),
      );
    });
  }
});
