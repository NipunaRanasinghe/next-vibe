import { cardIdentityKey } from "./whop";

/** Individual HMACs support subset matching without storing readable names. */
export function cardholderTokenKeys(name: string | null | undefined): string[] {
  const tokens = name
    ?.normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return [...new Set(tokens ?? [])]
    .slice(0, 16)
    .map((token) => cardIdentityKey("cardholder-token", token))
    .toSorted();
}
