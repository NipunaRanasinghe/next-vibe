import "server-only";

import { signupEnv } from "./env";
import { isMicrosoftConsumerMail } from "./microsoft-mail";

const deferredDomains = new Set(
  signupEnv.SIGNUP_EMAIL_VERIFICATION_DEFERRED_DOMAINS?.toLowerCase()
    .split(",")
    .map((domain) => domain.trim())
    .filter(Boolean),
);

export function signupVerificationDeferredDomains(): string[] {
  return [...deferredDomains].filter((domain) =>
    isMicrosoftConsumerMail(`check@${domain}`),
  );
}

export function isSignupVerificationDeferred(email: string): boolean {
  if (!isMicrosoftConsumerMail(email)) {
    return false;
  }
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  return deferredDomains.has(domain);
}
