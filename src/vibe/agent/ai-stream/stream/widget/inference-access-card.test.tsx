import { expect, it } from "bun:test";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { InferenceAccessRefusal } from "next-vibe/core/route/response.schema";
import { renderToStaticMarkup } from "react-dom/server";

import { scopedTranslation as unlockTranslation } from "@/api-keys/unlock/i18n";

import { scopedTranslation } from "../i18n";
import { inferenceVerificationUrl } from "../inference-access";
import { InferenceAccessCard } from "./inference-access-card";

const locale: CountryLanguage = "de-DE";
const { t } = scopedTranslation.scopedT(locale);
const { t: unlockT } = unlockTranslation.scopedT(locale);
const peerUrl = "http://127.0.0.1:34123";
const capRefusal: InferenceAccessRefusal = {
  reason: "cap_reached",
  remainingCredits: 12.5,
  unlocksAt: "2026-12-21T12:00:00.000Z",
  verificationUrl: `${peerUrl}/en-US/user/api-keys?verify=1`,
};

it("renders the allowance and sends a German viewer to the connected peer", () => {
  const markup = renderToStaticMarkup(
    <InferenceAccessCard locale={locale} refusal={capRefusal} />,
  );
  expect(markup).toContain(t("inferenceAccess.capTitle"));
  expect(markup).toContain(t("inferenceAccess.remaining", { credits: "12,5" }));
  expect(markup).toContain("21.12.2026");
  expect(markup).toContain(unlockT("status.widget.remoteVerify"));
  expect(markup).toContain(`href="${peerUrl}/de-DE/user/api-keys?verify=1"`);
});

it("explains the ID check and leaves out the date when no unlock is scheduled", () => {
  const markup = renderToStaticMarkup(
    <InferenceAccessCard
      locale={locale}
      refusal={{
        ...capRefusal,
        reason: "id_check_required",
        remainingCredits: 0,
        unlocksAt: null,
      }}
    />,
  );
  expect(markup).toContain(t("inferenceAccess.idReason"));
  expect(markup).toContain(t("inferenceAccess.remaining", { credits: "0" }));
  expect(markup).toContain(unlockT("status.widget.remoteReviewPrivacy"));
  expect(markup).not.toContain("21.12.2026");
});

it("keeps the authenticated peer origin and leaves connection credentials out of the URL", () => {
  expect(
    inferenceVerificationUrl(
      "https://fixture:password@peer.example.test:8443/path?token=test",
      locale,
    ),
  ).toBe("https://peer.example.test:8443/de-DE/user/api-keys?verify=1");
  expect(
    inferenceVerificationUrl("javascript:alert(1)", locale),
  ).toBeUndefined();
});
