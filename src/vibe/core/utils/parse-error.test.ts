import { expect, it } from "bun:test";

import { parseError } from "./parse-error";

it("extracts a provider error message without serializing the rest of the response", () => {
  const error = { error: { message: "Invalid format", request: { body: "sample text" } } };
  expect(parseError(error).message).toBe("Invalid format");
});
