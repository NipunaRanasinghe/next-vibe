import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { z } from "zod";

import { getVibeDir } from "@/env/paths";

import { ChatModelIdOptions } from "../agent/ai-stream/models";
import { generator } from "./generator";

const publicCatalogSchema = z.array(z.object({ toolName: z.string(), fields: z.json() }));
const aiRunFieldsSchema = z.object({
  children: z.object({
    model: z.object({
      options: z.array(z.object({ value: z.string() })),
    }),
  }),
});

describe("published remote model choices", () => {
  it("offers the same AI run model IDs as the local endpoint", async () => {
    const file = Bun.file(
      new URL("../../generated/remote-capabilities/en/public.json", import.meta.url),
    );
    const catalog = publicCatalogSchema.parse(await file.json());
    const aiRun = catalog.find((tool) => tool.toolName === "ai-run");
    const fields = aiRunFieldsSchema.parse(aiRun?.fields);
    expect(fields.children.model.options.map((option) => option.value)).toEqual(
      ChatModelIdOptions.map((option) => option.value),
    );
  });

  it("invalidates the capability cache when model availability changes", () => {
    const inputs = generator.findInputs();
    for (const name of ["models-definitions.ts", "models.ts", "vision-models.generated.ts"]) {
      expect(inputs.includes(join(getVibeDir(), "agent", "ai-stream", name))).toBe(true);
    }
  });
});
