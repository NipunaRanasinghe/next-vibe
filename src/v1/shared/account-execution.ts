import "server-only";

import {
  isAccountSuspended,
  watchForAccessRevocation,
} from "next-vibe/identity/auth/account-access";

import { API_KEY_LOOKUP_RETRY_AFTER_SECONDS } from "@/api-keys/auth";

import type { V1T } from "../i18n";
import { v1Error } from "./errors";
import {
  runV1Generate,
  runV1Stream,
  type V1Call,
  type V1StreamEncoder,
} from "./execution";
import type { InferenceRunner } from "./inference";

function revokedKey(t: V1T): ReturnType<typeof v1Error> {
  return v1Error(
    401,
    t("openai.invalidKey"),
    "authentication_error",
    "invalid_api_key",
  );
}

async function checkAccount(
  accountId: string,
  call: V1Call,
  t: V1T,
): Promise<ReturnType<typeof v1Error> | null> {
  try {
    return (await isAccountSuspended(accountId)) ? revokedKey(t) : null;
  } catch (error) {
    call.logger.error("API account access check failed", {
      error: error instanceof Error ? error.name : String(error),
    });
    const seconds = API_KEY_LOOKUP_RETRY_AFTER_SECONDS;
    return v1Error(
      503,
      t("openai.authUnavailable", { seconds }),
      "server_error",
      "auth_unavailable",
      null,
      { "Retry-After": String(seconds) },
    );
  }
}

function watchInference(
  call: V1Call,
  accountId: string,
): {
  call: V1Call;
  stop: () => void;
} {
  const controller = new AbortController();
  const requestSignal = call.inference.abortSignal;
  const signal = requestSignal
    ? AbortSignal.any([requestSignal, controller.signal])
    : controller.signal;
  const stop = watchForAccessRevocation(
    () => isAccountSuspended(accountId),
    () => controller.abort(),
    call.logger,
  );
  return {
    call: { ...call, inference: { ...call.inference, abortSignal: signal } },
    stop,
  };
}

export async function runV1GenerateForAccount(
  accountId: string,
  call: V1Call,
  runner: InferenceRunner,
  t: V1T,
): ReturnType<typeof runV1Generate> {
  const refusal = await checkAccount(accountId, call, t);
  if (refusal) {
    return { ok: false, error: refusal };
  }
  const watched = watchInference(call, accountId);
  try {
    return await runV1Generate(watched.call, runner, t);
  } finally {
    watched.stop();
  }
}

export async function runV1StreamForAccount(
  accountId: string,
  call: V1Call,
  runner: InferenceRunner,
  encoder: V1StreamEncoder,
  options: Parameters<typeof runV1Stream>[3],
): ReturnType<typeof runV1Stream> {
  const refusal = await checkAccount(accountId, call, options.t);
  if (refusal) {
    options.onDone?.();
    return options.renderError(refusal);
  }
  const watched = watchInference(call, accountId);
  try {
    return await runV1Stream(watched.call, runner, encoder, {
      ...options,
      onDone: () => {
        watched.stop();
        options.onDone?.();
      },
    });
  } catch (error) {
    watched.stop();
    options.onDone?.();
    call.logger.error("API inference stream could not start", {
      error: error instanceof Error ? error.name : String(error),
    });
    return options.renderError(
      v1Error(
        500,
        options.t("openai.upstreamFailed", { error: "stream setup" }),
        "server_error",
        "inference_failed",
      ),
    );
  }
}
