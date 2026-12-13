import { describe, expect, it } from "bun:test";

import { CLIENT_LOG_FINGERPRINT_IGNORE_KEYS } from "../../logger/error-monitor/client-log/fingerprint-keys";
import {
  isClientOperationalOutcome,
  OperationalOutcome,
} from "../../logger/operational-outcomes";
import {
  classifyMicrophoneUnavailableLog,
  getDevicePlatform,
  getMicrophoneErrorMessage,
  isAndroidWebView,
  isIosInAppBrowser,
  isMicrophonePromptDismissed,
  PROMPT_DISMISSAL_MIN_DURATION_MS,
} from "./hooks";
import { scopedTranslation as chatScopedTranslation } from "../chat/i18n";

describe("STT logging and client fingerprint ignore keys", () => {
  const denied: Parameters<typeof classifyMicrophoneUnavailableLog>[0] = {
    promptDismissed: false,
    errorName: "NotAllowedError",
    userActivationActive: true,
    diagnostics: {
      permissionState: "denied",
      audioInputCount: 1,
      isSecureContext: true,
      hasMediaDevices: true,
      isEmbeddedDocument: false,
      microphoneAllowedByPolicy: true,
      labelledAudioInputCount: 0,
    },
  };

  it("counts a confirmed browser permission block and distinguishes a dismissed prompt", () => {
    expect(classifyMicrophoneUnavailableLog(denied)).toEqual({
      level: "info",
      message: OperationalOutcome.MICROPHONE_PERMISSION_HANDLED,
    });
    expect(
      isClientOperationalOutcome(OperationalOutcome.MICROPHONE_PERMISSION_HANDLED),
    ).toBe(true);
    expect(
      classifyMicrophoneUnavailableLog({ ...denied, promptDismissed: true }),
    ).toEqual({
      level: "info",
      message: "STT: Microphone prompt dismissed",
    });
  });

  it("counts an exact Permission denied when the WebView has no Permissions API", () => {
    expect(
      classifyMicrophoneUnavailableLog({
        ...denied,
        errorMessage: "Permission denied",
        devicePlatform: "android",
        diagnostics: { ...denied.diagnostics, permissionState: null },
      }),
    ).toEqual({
      level: "info",
      message: OperationalOutcome.MICROPHONE_PERMISSION_HANDLED,
    });
    expect(
      classifyMicrophoneUnavailableLog({
        ...denied,
        errorMessage: "Could not start audio source",
        diagnostics: { ...denied.diagnostics, permissionState: null },
      }).level,
    ).toBe("warn");
  });

  it("keeps ambiguous denials, policy blocks, and microphone failures at warn", () => {
    const warning: ReturnType<typeof classifyMicrophoneUnavailableLog> = {
      level: "warn",
      message: "STT: Microphone stream unavailable",
    };
    for (const diagnostic of [
      { permissionState: "prompt" },
      { microphoneAllowedByPolicy: false },
      { isEmbeddedDocument: true },
      { isSecureContext: false },
      { audioInputCount: 0 },
      { hasMediaDevices: false },
    ] satisfies Partial<typeof denied.diagnostics>[]) {
      expect(
        classifyMicrophoneUnavailableLog({
          ...denied,
          diagnostics: { ...denied.diagnostics, ...diagnostic },
        }),
      ).toEqual(warning);
    }
    expect(
      classifyMicrophoneUnavailableLog({ ...denied, errorName: "NotReadableError" }),
    ).toEqual(warning);
    expect(
      classifyMicrophoneUnavailableLog({ ...denied, userActivationActive: false }),
    ).toEqual(warning);
    // Explicit "Permission denied" while iOS WebKit still reports permissionState "prompt"
    // (prod Uqg4F87qebrkFw9t on iOS DuckDuckGo) is counted as handled permission guidance,
    // whereas generic WebKit "not allowed" strings remain warnings.
    expect(
      classifyMicrophoneUnavailableLog({
        ...denied,
        errorMessage: "Permission denied",
        diagnostics: {
          ...denied.diagnostics,
          permissionState: "prompt",
          microphoneAllowedByPolicy: null,
        },
      }),
    ).toEqual({
      level: "info",
      message: OperationalOutcome.MICROPHONE_PERMISSION_HANDLED,
    });
    expect(
      classifyMicrophoneUnavailableLog({
        ...denied,
        errorMessage:
          "The request is not allowed by the user agent or the platform in the current context.",
        diagnostics: {
          ...denied.diagnostics,
          permissionState: "prompt",
          microphoneAllowedByPolicy: null,
        },
      }),
    ).toEqual(warning);

    // iOS in-app WKWebViews (e.g. Pinterest/iOS, prod Uqg4F87qebrkFw9t) reject
    // getUserMedia immediately with WebKit's platform NotAllowedError while
    // leaving permissionState at "prompt"; the UI shows Open-in-Safari guidance.
    const pinterestUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Pinterest/iOS";
    const iosSafariUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1";
    expect(isIosInAppBrowser(pinterestUa)).toBe(true);
    expect(getDevicePlatform(pinterestUa)).toBe("ios-in-app");
    expect(isIosInAppBrowser(iosSafariUa)).toBe(false);
    expect(getDevicePlatform(iosSafariUa)).toBe("ios");
    expect(
      classifyMicrophoneUnavailableLog({
        ...denied,
        devicePlatform: "ios-in-app",
        errorMessage:
          "The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.",
        diagnostics: {
          ...denied.diagnostics,
          permissionState: "prompt",
          microphoneAllowedByPolicy: null,
        },
      }),
    ).toEqual({
      level: "info",
      message: OperationalOutcome.MICROPHONE_PERMISSION_HANDLED,
    });
    // Standalone iOS browser (FxiOS, prod Uqg4F87q 2026-12-11) without the
    // app's iOS microphone permission: rejected in 74 ms, before any prompt.
    // A rejection slow enough to be a dismissed prompt stays a warning.
    const iosPlatformRefusal: Parameters<
      typeof classifyMicrophoneUnavailableLog
    >[0] = {
      ...denied,
      devicePlatform: "ios",
      errorMessage:
        "The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.",
      diagnostics: {
        ...denied.diagnostics,
        permissionState: "prompt",
        microphoneAllowedByPolicy: null,
      },
    };
    expect(
      classifyMicrophoneUnavailableLog({ ...iosPlatformRefusal, durationMs: 74 }),
    ).toEqual({
      level: "info",
      message: OperationalOutcome.MICROPHONE_PERMISSION_HANDLED,
    });
    expect(
      classifyMicrophoneUnavailableLog({
        ...iosPlatformRefusal,
        durationMs: PROMPT_DISMISSAL_MIN_DURATION_MS,
      }).level,
    ).toBe("warn");
    expect(classifyMicrophoneUnavailableLog(iosPlatformRefusal).level).toBe(
      "warn",
    );
    const { t } = chatScopedTranslation.scopedT("en-US");
    expect(
      getMicrophoneErrorMessage("NotAllowedError", t, {
        permissionState: "prompt",
        devicePlatform: "ios-in-app",
      }),
    ).toBe(t("hooks.stt.permission-denied-ios-in-app"));
    expect(
      getMicrophoneErrorMessage("NotAllowedError", t, {
        permissionState: "prompt",
        devicePlatform: "ios",
      }),
    ).toBe(t("hooks.stt.permission-denied-ios"));
    // Android OEM browser without WebView UA token or Permissions API:
    // NotReadableError with zero labelled audio inputs points to missing
    // OS microphone permission rather than another app holding the mic.
    expect(
      getMicrophoneErrorMessage("NotReadableError", t, {
        permissionState: null,
        devicePlatform: "android",
        androidWebView: false,
        labelledAudioInputCount: 0,
      }),
    ).toBe(t("hooks.stt.permission-denied-android"));
    expect(
      getMicrophoneErrorMessage("NotReadableError", t, {
        permissionState: null,
        devicePlatform: "android",
        androidWebView: false,
        labelledAudioInputCount: 1,
      }),
    ).toBe(t("hooks.stt.microphone-in-use"));
  });

  it("recognizes Firefox and Safari one-time prompt dismissals and selects retry guidance", () => {
    const promptDiagnostics = {
      ...denied.diagnostics,
      permissionState: "prompt" as const,
      microphoneAllowedByPolicy: null,
    };
    const genericErrorMessage =
      "The request is not allowed by the user agent or the platform in the current context.";

    // Prod samples: iOS Safari (1643 ms) and Firefox Android (2283 ms).
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: genericErrorMessage,
        userActivationActive: true,
        durationMs: 1643,
        diagnostics: promptDiagnostics,
      }),
    ).toBe(true);
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: genericErrorMessage,
        userActivationActive: true,
        durationMs: 2283,
        diagnostics: promptDiagnostics,
      }),
    ).toBe(true);

    // Chrome explicit dismissal string stays recognized regardless of duration.
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: "Permission dismissed",
        userActivationActive: true,
        durationMs: 20,
        diagnostics: promptDiagnostics,
      }),
    ).toBe(true);

    // Instant rejection without a prompt, policy block, embedded context, or
    // missing user activation must NOT be treated as a user dismissal.
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: genericErrorMessage,
        userActivationActive: true,
        durationMs: PROMPT_DISMISSAL_MIN_DURATION_MS - 1,
        diagnostics: promptDiagnostics,
      }),
    ).toBe(false);
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: genericErrorMessage,
        userActivationActive: false,
        durationMs: 2000,
        diagnostics: promptDiagnostics,
      }),
    ).toBe(false);
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: genericErrorMessage,
        userActivationActive: true,
        durationMs: 2000,
        diagnostics: { ...promptDiagnostics, microphoneAllowedByPolicy: false },
      }),
    ).toBe(false);
    expect(
      isMicrophonePromptDismissed({
        errorName: "NotAllowedError",
        errorMessage: genericErrorMessage,
        userActivationActive: true,
        durationMs: 2000,
        diagnostics: { ...promptDiagnostics, audioInputCount: 0 },
      }),
    ).toBe(false);

    // UX: a dismissed prompt tells the user to tap the mic again and choose Allow.
    const { t } = chatScopedTranslation.scopedT("en-US");
    expect(
      getMicrophoneErrorMessage("NotAllowedError", t, {
        errorMessage: genericErrorMessage,
        permissionState: "prompt",
        promptDismissed: true,
      }),
    ).toBe(t("hooks.stt.permission-dismissed"));
    expect(
      getMicrophoneErrorMessage("NotAllowedError", t, {
        errorMessage: genericErrorMessage,
        permissionState: "prompt",
        promptDismissed: false,
      }),
    ).not.toBe(t("hooks.stt.permission-dismissed"));
  });

  it("guides an Android app WebView that cannot open the audio source to Chrome", () => {
    // prod dzw0bxzw 2026-12-10: moto g04s WebView inside an app.
    const webViewUa =
      "Mozilla/5.0 (Linux; Android 14; moto g04s Build/ULAS34.89-208-4) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.8127.92 Mobile Safari/537.36 buscari/185";
    const chromeUa =
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
    expect(isAndroidWebView(webViewUa)).toBe(true);
    expect(
      isAndroidWebView(
        "Mozilla/5.0 (Linux; Android 15; 23076PC4BI Build/AQ3A.240912.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.8127.92 Mobile Safari/537.36",
      ),
    ).toBe(true);
    expect(isAndroidWebView(chromeUa)).toBe(false);
    const notReadable = {
      ...denied,
      errorName: "NotReadableError",
      errorMessage: "Could not start audio source",
      devicePlatform: "android" as const,
      diagnostics: { ...denied.diagnostics, permissionState: "prompt" as const },
    };
    expect(
      classifyMicrophoneUnavailableLog({ ...notReadable, androidWebView: true }),
    ).toEqual({
      level: "info",
      message: OperationalOutcome.MICROPHONE_PERMISSION_HANDLED,
    });
    // Chrome itself: the device is busy or broken, keep the warning.
    expect(classifyMicrophoneUnavailableLog(notReadable).level).toBe("warn");
    const { t } = chatScopedTranslation.scopedT("en-US");
    expect(
      getMicrophoneErrorMessage("NotReadableError", t, { androidWebView: true }),
    ).toBe(t("hooks.stt.permission-denied-android-in-app"));
    expect(getMicrophoneErrorMessage("NotReadableError", t, {})).toBe(
      t("hooks.stt.microphone-in-use"),
    );
  });

  it("ignores per-occurrence request ids and mic prompt durations in client fingerprints", () => {
    expect(CLIENT_LOG_FINGERPRINT_IGNORE_KEYS.has("firstRequestId")).toBe(true);
    expect(CLIENT_LOG_FINGERPRINT_IGNORE_KEYS.has("requestDurationMs")).toBe(
      true,
    );
  });
});
