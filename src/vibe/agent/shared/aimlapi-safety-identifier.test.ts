import { expect, test } from "bun:test";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";

import { aimlapiSafetyIdentifier } from "./aimlapi-safety-identifier";

test("derives stable, distinct pseudonyms for accounts and guest leads", () => {
  const guest: JwtPayloadType = { isPublic: true, leadId: "fixture-lead", roles: [] };
  const user: JwtPayloadType = {
    isPublic: false,
    id: guest.leadId,
    leadId: guest.leadId,
    roles: [],
  };
  const guestIdentifier = aimlapiSafetyIdentifier(guest);
  const userIdentifier = aimlapiSafetyIdentifier(user);
  expect(guestIdentifier).toMatch(/^[a-f0-9]{64}$/);
  expect(userIdentifier).toMatch(/^[a-f0-9]{64}$/);
  expect(userIdentifier).not.toBe(guestIdentifier);
  expect(aimlapiSafetyIdentifier({ ...user, leadId: "new-guest-session" })).toBe(userIdentifier);
  expect(aimlapiSafetyIdentifier({ ...guest, leadId: "another-lead" })).not.toBe(guestIdentifier);
});
