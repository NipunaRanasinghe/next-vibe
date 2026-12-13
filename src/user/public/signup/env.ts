import "server-only";

import { defineEnv } from "next-vibe/env/define-env";
import { z } from "zod";

export const {
  env: signupEnv,
  schema: signupEnvSchema,
  examples: signupEnvExamples,
} = defineEnv({
  SIGNUP_EMAIL_VERIFICATION_DEFERRED_DOMAINS: {
    schema: z.string().optional(),
    example: "outlook.com,hotmail.com,live.com,msn.com,windowslive.com",
    comment:
      "Comma-separated exact Microsoft consumer domains with a mail delivery incident. Clear after recovery. Existing accounts keep access and can verify later.",
    commented: true,
  },
});
