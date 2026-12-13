import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import type { Locator, Page, Route } from "playwright";
import { expect } from "vitest";

import { LEAD_ID_COOKIE_NAME } from "@/env/constants";
import definition from "@/user/public/signup/definition";
import { scopedTranslation } from "@/user/public/signup/i18n";
import { SignupRepository } from "@/user/public/signup/repository";

function isSignupEndpoint(url: URL): boolean {
  return url.pathname.endsWith("/user/public/signup");
}

/** Route the browser's initial submission through the repository with a local
 * mailbox. The subsequent code submission and session cookie use the live API. */
export async function submitAndConfirmSignup(
  page: Page,
  submit: Locator,
): Promise<void> {
  const logger = createEndpointLogger(false, defaultLocale);
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const leadCookie = (await page.context().cookies()).find(
    (cookie) => cookie.name === LEAD_ID_COOKIE_NAME,
  );
  if (!leadCookie) {
    expect.fail("Expected the visitor's lead cookie before signup");
  }
  let code = "";
  let intercepted = false;
  const captureSignup = async (route: Route): Promise<void> => {
    const request = route.request();
    if (request.method() !== "POST" || intercepted) {
      await route.fallback();
      return;
    }
    intercepted = true;
    const data = definition.POST.requestSchema.safeParse(
      request.postDataJSON(),
    );
    if (!data.success) {
      await route.fallback();
      return;
    }
    const result = await SignupRepository.registerUser(
      data.data,
      {
        isPublic: true,
        leadId: leadCookie.value,
        roles: [UserPermissionRole.PUBLIC],
      },
      defaultLocale,
      logger,
      Platform.NEXT_API,
      t,
      undefined,
      async (recipient, challenge) => {
        code = challenge.code;
        return `test-mailbox-${recipient.leadId}`;
      },
      async () => "ok",
    );
    await route.fulfill({ json: result, status: result.success ? 200 : 400 });
  };
  await page.route(isSignupEndpoint, captureSignup);
  try {
    const [signupResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          isSignupEndpoint(new URL(response.url())),
      ),
      submit.click(),
    ]);
    expect(signupResponse.ok(), "Signup POST failed").toBe(true);
  } finally {
    await page.unroute(isSignupEndpoint, captureSignup);
  }
  expect(
    /^\d{6}$/.test(code),
    "The synthetic signup mailbox did not capture a confirmation code",
  ).toBe(true);
  const input = page.locator("form[data-hydrated] #signup-confirm-input");
  await input.waitFor();
  await input.fill(code);
  await page
    .getByRole("button", { name: t("confirmation.confirm"), exact: true })
    .click();
  await page.waitForURL((url) => !url.pathname.endsWith("/user/signup"), {
    waitUntil: "commit",
  });
}
