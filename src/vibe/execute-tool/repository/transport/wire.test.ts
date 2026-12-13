import { expect, it } from "bun:test";

import { marshalFilesForWire } from "./wire";

it("keeps literal string fields when marshalling a nested record", async () => {
  const fields = Object.fromEntries([["__proto__", "column label"]]);

  const result = await marshalFilesForWire({ fields });

  expect(JSON.stringify(result)).toBe(JSON.stringify({ fields }));
});
