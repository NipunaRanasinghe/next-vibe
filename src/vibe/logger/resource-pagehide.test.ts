/// <reference path="../unified-ui/hooks/jsdom.d.ts" />

import { describe, expect, it } from "bun:test";
import { JSDOM } from "jsdom";

import { isForeignProxyRateLimitResponse } from "../unified-ui/hooks/call-api-report-policy";
import {
  describeExternalImageFallback,
  hasVisibleExternalImageFallback,
  recordExternalImageFallback,
} from "./client-context";
import {
  browserStackEvidence,
  isAndroidWebViewAssetLoaderOpaqueScriptError,
  isBraveWalletInjectionException,
  isCrawlerSkippedImageResource,
  isForeignCrossOriginScriptResource,
  isForeignProxyRateLimitedResource,
  isForeignSourcelessImage,
  isGoogleTranslateOpaqueScriptError,
  isHandledExternalImagePreviewFallback,
  isHiddenAbortedEdgeImage,
  isHiddenDecodedExternalImageFallback,
  isHiddenUnansweredSameOriginImage,
  isHostInjectedOpaqueScriptError,
  isIosBraveOpaqueScriptError,
  isMqqBrowserInjectedOpaqueScriptError,
  isPagehideCancelledResource,
  isRecoveredSameOriginEdgeImage,
  isRetryableEdgeBadgeBody,
  shouldLogResourceFailureAsInfo,
} from "./global-error-listeners";
import {
  isClientOperationalOutcome,
  OperationalOutcome,
} from "./operational-outcomes";
import { describeUrl } from "./resource-diagnostics";

it("distinguishes extension, application, native, and repeating frames", () => {
  expect(browserStackEvidence([
    "RangeError: fixture",
    "    at recurse (https://example.test/_next/static/chunks/test.js:1:20)",
    "    at recurse (https://example.test/_next/static/chunks/test.js:1:20)",
    "probe@chrome-extension://fixture/script.js:1:5",
    "map@[native code]",
    "after@https://example.test/page:12:8",
  ].join("\n"))).toEqual({
    applicationFrames: 2,
    extensionFrames: 1,
    nativeFrames: 1,
    otherFrames: 1,
    longestRepeatedFrame: 2,
  });
});

describe("isPagehideCancelledResource", () => {
  it("recognizes browser-aborted subresources when pagehide interrupts loading", () => {
    expect(
      isPagehideCancelledResource({
        responseSource: "never-sent",
        responseStatus: 0,
        resourceTimingPhase: "no-request-start",
      }),
    ).toBe(true);
    expect(
      isPagehideCancelledResource({
        responseSource: null,
        responseStatus: 0,
        resourceTimingPhase: "opaque",
      }),
    ).toBe(true);
    expect(
      isPagehideCancelledResource({
        responseSource: null,
        responseStatus: null,
        resourceTimingPhase: "unavailable",
      }),
    ).toBe(true);
  });

  it("keeps real HTTP asset errors as warnings even if pagehide interrupts recheck", () => {
    expect(
      isPagehideCancelledResource({
        responseSource: "edge",
        responseStatus: 404,
        resourceTimingPhase: "response",
      }),
    ).toBe(false);
    expect(
      isPagehideCancelledResource({
        responseSource: "edge",
        responseStatus: 502,
        resourceTimingPhase: "response",
      }),
    ).toBe(false);
  });
});

describe("isCrawlerSkippedImageResource", () => {
  const skippedByCrawler = {
    tag: "img",
    browserAutomation: "other-crawler",
    responseSource: "never-sent",
    responseStatus: 0,
    resourceTimingPhase: "no-request-start",
    nearbyAssetResponses: 99,
    nearbyAssetHttpErrors: 0,
  };

  it("counts unsent image fetches by declared crawlers when other page assets loaded cleanly", () => {
    expect(isCrawlerSkippedImageResource(skippedByCrawler)).toBe(true);
    expect(
      isClientOperationalOutcome(OperationalOutcome.CRAWLER_IMAGE_SKIPPED),
    ).toBe(true);
  });

  it("keeps human browsers, scripts, HTTP errors, and pages with asset errors at warning", () => {
    expect(
      isCrawlerSkippedImageResource({
        ...skippedByCrawler,
        browserAutomation: null,
      }),
    ).toBe(false);
    expect(
      isCrawlerSkippedImageResource({ ...skippedByCrawler, tag: "script" }),
    ).toBe(false);
    expect(
      isCrawlerSkippedImageResource({
        ...skippedByCrawler,
        responseSource: "edge",
        responseStatus: 404,
        resourceTimingPhase: "response",
      }),
    ).toBe(false);
    expect(
      isCrawlerSkippedImageResource({
        ...skippedByCrawler,
        nearbyAssetResponses: 0,
      }),
    ).toBe(false);
    expect(
      isCrawlerSkippedImageResource({
        ...skippedByCrawler,
        nearbyAssetHttpErrors: 1,
      }),
    ).toBe(false);
  });
});

describe("isForeignCrossOriginScriptResource", () => {
  const foreignAdblockScript = {
    tag: "script",
    applicationBundle: false,
    foreignElement: true,
    resourceOrigin: "cross-origin",
    resourceExtensionOrigin: null,
  };

  it("counts foreign cross-origin and extension-scheme injected scripts", () => {
    expect(isForeignCrossOriginScriptResource(foreignAdblockScript)).toBe(true);
    expect(
      isForeignCrossOriginScriptResource({
        ...foreignAdblockScript,
        resourceOrigin: null,
        resourceExtensionOrigin: "chrome-extension://example",
      }),
    ).toBe(true);
    expect(
      isClientOperationalOutcome(OperationalOutcome.FOREIGN_SCRIPT_LOAD_FAILED),
    ).toBe(true);
  });

  it("keeps same-origin, React-rendered, application-bundle, and non-script failures at warning", () => {
    expect(
      isForeignCrossOriginScriptResource({
        ...foreignAdblockScript,
        resourceOrigin: "same-origin",
      }),
    ).toBe(false);
    expect(
      isForeignCrossOriginScriptResource({
        ...foreignAdblockScript,
        foreignElement: false,
      }),
    ).toBe(false);
    expect(
      isForeignCrossOriginScriptResource({
        ...foreignAdblockScript,
        applicationBundle: true,
      }),
    ).toBe(false);
    expect(
      isForeignCrossOriginScriptResource({
        ...foreignAdblockScript,
        tag: "img",
      }),
    ).toBe(false);
    expect(
      isForeignCrossOriginScriptResource({
        ...foreignAdblockScript,
        resourceOrigin: null,
        resourceExtensionOrigin: null,
      }),
    ).toBe(false);
  });
});

describe("isIosBraveOpaqueScriptError", () => {
  const baseOpaqueDiag: NonNullable<
    Parameters<typeof isIosBraveOpaqueScriptError>[0]["opaqueDiag"]
  > = {
    opaqueErrorHint: "ios-brave-webkit",
    crossOriginScripts: "",
    crossOriginScriptsWithoutCors: "",
    crossOriginIframes: "",
    isEmbeddedDocument: false,
  };
  const iosBraveOpaqueSample: Parameters<
    typeof isIosBraveOpaqueScriptError
  >[0] = {
    isTrusted: true,
    message: "Script error.",
    filename: "",
    lineno: 0,
    colno: 0,
    hasErrorObject: false,
    errorSource: "opaque-cross-origin",
    opaqueDiag: baseOpaqueDiag,
    opaqueScriptTiming: {
      crossOriginScript: null,
      nonHttpScript: null,
    },
    scriptElementLoads: [{ kind: "application-bundle" }],
    executingScript: null,
  };

  it("counts verified iOS Brave WebKit opaque injected script errors with zero cross-origin scripts", () => {
    expect(isIosBraveOpaqueScriptError(iosBraveOpaqueSample)).toBe(true);
    expect(
      isClientOperationalOutcome(
        OperationalOutcome.IOS_BRAVE_OPAQUE_SCRIPT_ERROR,
      ),
    ).toBe(true);
  });

  it("counts a muted error on any browser when the page runs no cross-origin script", () => {
    // Prod 9719fca2: VivoBrowser 31 / Android 16, only our bundle loaded.
    const vivoDiag: typeof baseOpaqueDiag = {
      ...baseOpaqueDiag,
      opaqueErrorHint: "extension-or-content-script",
    };
    const vivo: typeof iosBraveOpaqueSample = {
      ...iosBraveOpaqueSample,
      opaqueDiag: vivoDiag,
    };
    expect(isHostInjectedOpaqueScriptError(vivo)).toBe(true);
    expect(isIosBraveOpaqueScriptError(vivo)).toBe(false);
    expect(
      isHostInjectedOpaqueScriptError({
        ...vivo,
        opaqueDiag: { ...vivoDiag, crossOriginIframes: "https://x.example" },
      }),
    ).toBe(false);
    expect(
      isHostInjectedOpaqueScriptError({
        ...vivo,
        scriptElementLoads: [{ kind: "cross-origin" }],
      }),
    ).toBe(false);
    expect(
      isHostInjectedOpaqueScriptError({ ...vivo, opaqueScriptTiming: null }),
    ).toBe(false);
  });

  it("counts opaque Script errors from Google Translate injected scripts only when no other cross-origin scripts exist (prod dakEG_-nzvpXye-m)", () => {
    const gtBase = {
      ...iosBraveOpaqueSample,
      opaqueDiag: {
        ...baseOpaqueDiag,
        crossOriginScripts:
          "https://translate.google.com, https://translate.googleapis.com",
        crossOriginScriptsWithoutCors:
          "https://translate.google.com, https://translate.googleapis.com",
        sameOriginScriptsWithoutCors: 0,
        opaqueErrorHint: "cross-origin-script-without-cors" as const,
      },
      translatedClass: false,
      fontWrapperCount: 142,
      extensionMarkers: "fontWrappers",
    };
    expect(isGoogleTranslateOpaqueScriptError(gtBase)).toBe(true);
    expect(
      isGoogleTranslateOpaqueScriptError({
        ...gtBase,
        fontWrapperCount: 0,
        extensionMarkers: "",
      }),
    ).toBe(false);
    expect(
      isGoogleTranslateOpaqueScriptError({
        ...gtBase,
        opaqueDiag: {
          ...gtBase.opaqueDiag,
          crossOriginScripts:
            "https://translate.google.com, https://cdn.example.com",
          crossOriginScriptsWithoutCors:
            "https://translate.google.com, https://cdn.example.com",
        },
      }),
    ).toBe(false);
    expect(
      isGoogleTranslateOpaqueScriptError({
        ...gtBase,
        opaqueDiag: {
          ...gtBase.opaqueDiag,
          sameOriginScriptsWithoutCors: 1,
        },
      }),
    ).toBe(false);
  });

  it("counts MQQBrowser-injected qq.com executing scripts causing muted Script errors (prod dakEG_-nzvpXye-m)", () => {
    const mqqBase = {
      ...iosBraveOpaqueSample,
      userAgent:
        "Mozilla/5.0 (Linux; U; Android 14; zh-cn) AppleWebKit/537.36 Chrome/121.0.6167.71 MQQBrowser/20.8 Mobile Safari/537.36",
      opaqueDiag: {
        ...baseOpaqueDiag,
        crossOriginScripts: "https://bak.res.qq.com",
        crossOriginScriptsWithoutCors: "https://bak.res.qq.com",
        sameOriginScriptsWithoutCors: 0,
        opaqueErrorHint: "cross-origin-script-without-cors" as const,
      },
      executingScript: {
        kind: "cross-origin" as const,
        origin: "https://bak.res.qq.com",
        applicationAsset: null,
        cors: "unset" as const,
      },
    };
    expect(isMqqBrowserInjectedOpaqueScriptError(mqqBase)).toBe(true);
    expect(
      isMqqBrowserInjectedOpaqueScriptError({
        ...mqqBase,
        userAgent: "Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36",
      }),
    ).toBe(false);
    expect(
      isMqqBrowserInjectedOpaqueScriptError({
        ...mqqBase,
        executingScript: {
          ...mqqBase.executingScript,
          origin: "https://cdn.example.com",
        },
      }),
    ).toBe(false);
    expect(
      isMqqBrowserInjectedOpaqueScriptError({
        ...mqqBase,
        executingScript: null,
      }),
    ).toBe(false);
  });

  it("counts foreign extension-injected <link> stylesheets and cross-origin pagehide cancellations (prod 1rX3uRnia1rh14_t, sA2x55jKgq-JrI2y)", () => {
    expect(
      isForeignCrossOriginScriptResource({
        tag: "link",
        applicationBundle: false,
        foreignElement: true,
        resourceOrigin: "cross-origin",
        resourceExtensionOrigin: "chrome-extension://abcdefghijklmnop",
      }),
    ).toBe(true);
    // Keep non-extension cross-origin <link> (e.g. external stylesheets) and
    // our own React-rendered <link> at warning level.
    expect(
      isForeignCrossOriginScriptResource({
        tag: "link",
        applicationBundle: false,
        foreignElement: true,
        resourceOrigin: "cross-origin",
        resourceExtensionOrigin: null,
      }),
    ).toBe(false);
    expect(
      isForeignCrossOriginScriptResource({
        tag: "link",
        applicationBundle: false,
        foreignElement: false,
        resourceOrigin: "cross-origin",
        resourceExtensionOrigin: "chrome-extension://abcdefghijklmnop",
      }),
    ).toBe(false);
    expect(
      isPagehideCancelledResource({
        responseSource: null,
        responseStatus: null,
        resourceTimingPhase: "cross-origin-timing-hidden",
      }),
    ).toBe(true);
  });

  it("keeps other browsers, cross-origin scripts, executing scripts, and untrusted or non-muted events as errors", () => {
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        opaqueDiag: {
          ...baseOpaqueDiag,
          opaqueErrorHint: "extension-or-content-script",
        },
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        opaqueDiag: {
          ...baseOpaqueDiag,
          crossOriginScripts: "https://cdn.example.com",
        },
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        opaqueDiag: {
          ...baseOpaqueDiag,
          isEmbeddedDocument: true,
        },
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        opaqueScriptTiming: null,
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        scriptElementLoads: [{ kind: "cross-origin" }],
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        executingScript: {
          kind: "application-bundle",
          origin: null,
          applicationAsset: "/_next/static/chunks/main.js",
          cors: "unset",
        },
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        isTrusted: false,
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        hasErrorObject: true,
      }),
    ).toBe(false);
    expect(
      isIosBraveOpaqueScriptError({
        ...iosBraveOpaqueSample,
        lineno: 1,
      }),
    ).toBe(false);
  });
});

describe("isBraveWalletInjectionException", () => {
  const sampleUrl = "https://unbottled.ai/en-GLOBAL/threads/incognito/123";
  const baseSample = {
    isTrusted: true,
    fromDocument: true,
    lineno: 1,
    colno: 16,
    filename: sampleUrl,
    errorName: "TypeError",
    errorMessage:
      "undefined is not an object (evaluating 'window.ethereum.emit')",
    errorStack: `global code@${sampleUrl}:1:16`,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2.1 Mobile/15E148 Safari/604.1 Brave",
    maxTouchPoints: 5,
  };

  it("matches iOS Brave WebKit standalone window.ethereum.emit and selectedAddress injections", () => {
    expect(isBraveWalletInjectionException(baseSample)).toBe(true);
    expect(
      isBraveWalletInjectionException({
        ...baseSample,
        errorMessage:
          "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
      }),
    ).toBe(true);
    expect(
      isClientOperationalOutcome(OperationalOutcome.BRAVE_WALLET_EXCEPTION),
    ).toBe(true);
  });

  it("rejects non-Brave browsers, app stacks, untrusted events, and unknown messages", () => {
    expect(
      isBraveWalletInjectionException({
        ...baseSample,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
      }),
    ).toBe(false);
    expect(
      isBraveWalletInjectionException({
        ...baseSample,
        errorStack:
          "fn@https://unbottled.ai/_next/static/chunks/app.js:1:16\nglobal code@https://unbottled.ai/en-GLOBAL/threads/incognito/123:1:16",
      }),
    ).toBe(false);
    expect(
      isBraveWalletInjectionException({ ...baseSample, isTrusted: false }),
    ).toBe(false);
    expect(
      isBraveWalletInjectionException({ ...baseSample, fromDocument: false }),
    ).toBe(false);
    expect(
      isBraveWalletInjectionException({
        ...baseSample,
        errorMessage:
          "undefined is not an object (evaluating 'window.ethereum.request')",
      }),
    ).toBe(false);
  });
});

describe("isHiddenUnansweredSameOriginImage", () => {
  const unanswered = {
    tag: "img",
    visibilityAtFailure: "hidden" as const,
    resourceOrigin: "same-origin",
    responseSource: "never-sent",
    responseStatus: 0,
  };

  it("matches a same-origin image that got no answer while the tab was hidden", () => {
    expect(isHiddenUnansweredSameOriginImage(unanswered)).toBe(true);
    expect(
      isHiddenUnansweredSameOriginImage({
        ...unanswered,
        responseSource: null,
        responseStatus: null,
      }),
    ).toBe(true);
  });

  it("keeps visible, answered, cross-origin and non-image failures out", () => {
    expect(
      isHiddenUnansweredSameOriginImage({
        ...unanswered,
        visibilityAtFailure: "visible",
      }),
    ).toBe(false);
    expect(
      isHiddenUnansweredSameOriginImage({
        ...unanswered,
        responseSource: "edge",
        responseStatus: 404,
      }),
    ).toBe(false);
    expect(
      isHiddenUnansweredSameOriginImage({
        ...unanswered,
        resourceOrigin: "cross-origin",
      }),
    ).toBe(false);
    expect(
      isHiddenUnansweredSameOriginImage({ ...unanswered, tag: "script" }),
    ).toBe(false);
  });
});

describe("isHiddenAbortedEdgeImage", () => {
  const hiddenEdgeImage = {
    tag: "img",
    visibilityAtFailure: "hidden" as const,
    resourceOrigin: "same-origin",
    responseSource: "edge",
    responseStatus: 200,
    responseMediaType: "image",
    nearbyAssetEdgeTransfers: 21,
    nearbyAssetHttpErrors: 0,
  };

  it("matches same-origin edge-200 images aborted mid-body while the tab is hidden on a healthy page", () => {
    expect(isHiddenAbortedEdgeImage(hiddenEdgeImage)).toBe(true);
  });

  it("keeps visible failures, HTTP errors, cross-origin assets, non-images, and unhealthy pages at warning", () => {
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        visibilityAtFailure: "visible",
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        responseStatus: 503,
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        resourceOrigin: "cross-origin",
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        responseSource: "network",
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        responseMediaType: "text",
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        nearbyAssetEdgeTransfers: 0,
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        nearbyAssetHttpErrors: 1,
      }),
    ).toBe(false);
    expect(
      isHiddenAbortedEdgeImage({
        ...hiddenEdgeImage,
        tag: "script",
      }),
    ).toBe(false);
  });
});

it("keeps recovery scoped to a badge with a unique edge-200 body receipt", () => {
  const badge = {
    tag: "img",
    resource: "/images/badges/devtoollab.svg",
    resourceOrigin: "same-origin",
    responseSource: "edge",
    responseStatus: 200,
    responseMediaType: null,
    responseReadMs: 85_382,
    resourceTimingCandidateCount: 1,
    foreignElement: false,
    imageUsesSrcset: false,
    visibilityAtFailure: "visible" as const,
  };

  expect(isRetryableEdgeBadgeBody(badge)).toBe(true);
  expect(
    isRetryableEdgeBadgeBody({ ...badge, visibilityAtFailure: "hidden" }),
  ).toBe(true);
  expect(
    isRetryableEdgeBadgeBody({ ...badge, visibilityAtFailure: null }),
  ).toBe(false);
  expect(isRetryableEdgeBadgeBody({ ...badge, resource: "/images/badges/:id" })).toBe(true);
  expect(isRetryableEdgeBadgeBody({ ...badge, responseStatus: 503 })).toBe(false);
  expect(isRetryableEdgeBadgeBody({ ...badge, responseMediaType: "html" })).toBe(false);
  expect(isRetryableEdgeBadgeBody({ ...badge, resourceTimingCandidateCount: 2 })).toBe(false);
  expect(isRetryableEdgeBadgeBody({ ...badge, resource: "/api/attachment" })).toBe(false);
  expect(isRetryableEdgeBadgeBody({ ...badge, imageUsesSrcset: true })).toBe(false);
});

describe("isRecoveredSameOriginEdgeImage", () => {
  const truncatedAttachmentImage = {
    tag: "img",
    resourceOrigin: "same-origin",
    responseSource: "edge",
    responseStatus: 200,
    responseMediaType: "image",
    resourceFailureKind: "body-received",
  };

  it("matches same-origin edge-200 images truncated mid-body after a retry recovers them", () => {
    expect(isRecoveredSameOriginEdgeImage(truncatedAttachmentImage)).toBe(true);
  });

  it("keeps non-200, cross-origin, non-edge, non-image, and non-body failures at warning", () => {
    expect(
      isRecoveredSameOriginEdgeImage({
        ...truncatedAttachmentImage,
        responseStatus: 404,
      }),
    ).toBe(false);
    expect(
      isRecoveredSameOriginEdgeImage({
        ...truncatedAttachmentImage,
        resourceOrigin: "cross-origin",
      }),
    ).toBe(false);
    expect(
      isRecoveredSameOriginEdgeImage({
        ...truncatedAttachmentImage,
        responseSource: "network",
      }),
    ).toBe(false);
    expect(
      isRecoveredSameOriginEdgeImage({
        ...truncatedAttachmentImage,
        responseMediaType: "text",
      }),
    ).toBe(false);
    expect(
      isRecoveredSameOriginEdgeImage({
        ...truncatedAttachmentImage,
        resourceFailureKind: "http-error",
      }),
    ).toBe(false);
    expect(
      isRecoveredSameOriginEdgeImage({
        ...truncatedAttachmentImage,
        tag: "script",
      }),
    ).toBe(false);
  });
});

describe("external image preview fallback attribution", () => {
  it("registers the studio preview fallback as a client operational outcome", () => {
    expect(
      isClientOperationalOutcome(
        OperationalOutcome.EXTERNAL_IMAGE_PREVIEW_FALLBACK,
      ),
    ).toBe(true);
  });

  it("recognizes only a connected visible fallback element linked to the same failure event", () => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    const originalGetComputedStyle = Object.getOwnPropertyDescriptor(
      globalThis,
      "getComputedStyle",
    );
    Object.defineProperty(globalThis, "getComputedStyle", {
      configurable: true,
      writable: true,
      value: dom.window.getComputedStyle.bind(dom.window),
    });
    const rectList = (count: number): DOMRectList => {
      const rects = Array.from({ length: count }, () => ({
        x: 0,
        y: 0,
        width: 120,
        height: 24,
        top: 0,
        right: 120,
        bottom: 24,
        left: 0,
        toJSON: (): Record<string, number> => ({}),
      }));
      return {
        length: rects.length,
        item: (index: number) => rects[index] ?? null,
        [Symbol.iterator]: function* (): ArrayIterator<DOMRect> {
          yield* rects;
        },
      };
    };
    const makeElement = (
      connected: boolean,
      rectCount: number,
      visibility: string,
    ): HTMLElement => {
      const el = dom.window.document.createElement("div");
      el.style.visibility = visibility;
      el.getClientRects = (): DOMRectList => rectList(rectCount);
      if (connected) {
        dom.window.document.body.append(el);
      }
      return el;
    };
    try {
      const visibleFailure = new dom.window.Event("error");
      const visibleFallback = makeElement(true, 1, "visible");
      recordExternalImageFallback(visibleFailure, visibleFallback);
      expect(hasVisibleExternalImageFallback(visibleFailure)).toBe(true);
      expect(describeExternalImageFallback(visibleFailure, null)).toBe(
        "visible",
      );
      visibleFallback.remove();
      expect(hasVisibleExternalImageFallback(visibleFailure)).toBe(false);
      expect(describeExternalImageFallback(visibleFailure, null)).toBe(
        "fallback-detached-after-visible",
      );

      const unrecordedFailure = new dom.window.Event("error");
      expect(hasVisibleExternalImageFallback(unrecordedFailure)).toBe(false);
      expect(describeExternalImageFallback(unrecordedFailure, null)).toBe(
        "not-recorded",
      );

      const hiddenFailure = new dom.window.Event("error");
      recordExternalImageFallback(
        hiddenFailure,
        makeElement(true, 1, "hidden"),
      );
      expect(hasVisibleExternalImageFallback(hiddenFailure)).toBe(false);
      expect(describeExternalImageFallback(hiddenFailure, null)).toBe(
        "fallback-hidden",
      );

      const detachedFailure = new dom.window.Event("error");
      recordExternalImageFallback(
        detachedFailure,
        makeElement(false, 1, "visible"),
      );
      expect(hasVisibleExternalImageFallback(detachedFailure)).toBe(false);
      expect(describeExternalImageFallback(detachedFailure, null)).toBe(
        "fallback-detached",
      );

      const collapsedFailure = new dom.window.Event("error");
      recordExternalImageFallback(
        collapsedFailure,
        makeElement(true, 0, "visible"),
      );
      expect(hasVisibleExternalImageFallback(collapsedFailure)).toBe(false);
      expect(describeExternalImageFallback(collapsedFailure, null)).toBe(
        "fallback-without-layout-box",
      );
    } finally {
      if (originalGetComputedStyle) {
        Object.defineProperty(
          globalThis,
          "getComputedStyle",
          originalGetComputedStyle,
        );
      } else {
        Reflect.deleteProperty(globalThis, "getComputedStyle");
      }
    }
  });

  it("counts handled Studio preview fallbacks for external URLs and same-origin 404s only", () => {
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "https://external.example/missing.webp",
        responseStatus: 0,
        hasVisibleFallback: true,
      }),
    ).toBe(true);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/api/en-GLOBAL/vibe/agent/chat/threads/files/:token/:id",
        responseStatus: 404,
        hasVisibleFallback: true,
      }),
    ).toBe(true);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/api/en-GLOBAL/vibe/agent/chat/threads/files/:token/:id",
        responseStatus: 500,
        hasVisibleFallback: true,
      }),
    ).toBe(false);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/api/en-GLOBAL/vibe/agent/chat/threads/files/:token/:id",
        responseStatus: 0,
        hasVisibleFallback: true,
      }),
    ).toBe(false);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/track",
        resourceSourceKind: "absolute",
        responseStatus: null,
        hasVisibleFallback: true,
      }),
    ).toBe(true);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/track",
        resourceSourceKind: "root-relative",
        responseStatus: null,
        hasVisibleFallback: true,
      }),
    ).toBe(false);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/track",
        resourceSourceKind: "absolute",
        responseStatus: 500,
        hasVisibleFallback: true,
      }),
    ).toBe(false);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/images/badges/example.svg",
        resourceSourceKind: "absolute",
        responseStatus: null,
        hasVisibleFallback: true,
      }),
    ).toBe(false);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/api/en-GLOBAL/vibe/agent/chat/threads/files/:token/:id",
        resourceSourceKind: "absolute",
        responseStatus: 0,
        hasVisibleFallback: true,
      }),
    ).toBe(false);
    expect(
      isHandledExternalImagePreviewFallback({
        resource: "/api/en-GLOBAL/vibe/agent/chat/threads/files/:token/:id",
        responseStatus: 404,
        hasVisibleFallback: false,
      }),
    ).toBe(false);
  });

  it("recognizes a hidden tab external image fallback only when the swapped copy decoded (prod 3A6zoOu_8NZ8t4sE)", () => {
    const base = {
      completed: true,
      visibilityAtFailure: "hidden" as const,
      visibilityAtRecheck: "hidden" as const,
      imageHadLayoutBox: false,
      imageConnected: true,
      imageSourceChanged: true,
      imageDecoded: true,
      externalImageFallback: "fallback-without-layout-box",
    };
    expect(isHiddenDecodedExternalImageFallback(base)).toBe(true);
    expect(
      isHiddenDecodedExternalImageFallback({
        ...base,
        visibilityAtRecheck: "visible",
      }),
    ).toBe(true);
    expect(
      isHiddenDecodedExternalImageFallback({
        ...base,
        imageHadLayoutBox: true,
      }),
    ).toBe(false);
    expect(
      isHiddenDecodedExternalImageFallback({
        ...base,
        visibilityAtFailure: "visible",
      }),
    ).toBe(false);
    expect(
      isHiddenDecodedExternalImageFallback({ ...base, imageDecoded: false }),
    ).toBe(false);
    expect(
      isHiddenDecodedExternalImageFallback({
        ...base,
        imageSourceChanged: false,
      }),
    ).toBe(false);
    expect(
      isHiddenDecodedExternalImageFallback({
        ...base,
        externalImageFallback: "not-recorded",
      }),
    ).toBe(false);
  });

  it("counts Android WebViewAssetLoader opaque script errors when document.currentScript proves the origin (prod dakEG_-nzvpXye-m)", () => {
    const webViewOpaque = {
      isTrusted: true,
      hasErrorObject: false,
      message: "Script error.",
      filename: "",
      lineno: 0,
      colno: 0,
      errorSource: "opaque-cross-origin",
      executingScript: {
        kind: "cross-origin",
        cors: "unset",
        origin: "https://appassets.androidplatform.net/",
        applicationAsset: null,
      },
      userAgent:
        "Mozilla/5.0 (Linux; Android 16; Model Build/XYZ; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/114.0.0.0 Mobile Safari/537.36",
    };
    expect(isAndroidWebViewAssetLoaderOpaqueScriptError(webViewOpaque)).toBe(
      true,
    );
    expect(
      isAndroidWebViewAssetLoaderOpaqueScriptError({
        ...webViewOpaque,
        userAgent:
          "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36",
      }),
    ).toBe(false);
    expect(
      isAndroidWebViewAssetLoaderOpaqueScriptError({
        ...webViewOpaque,
        executingScript: {
          ...webViewOpaque.executingScript,
          origin: "https://cdn.example.com/",
        },
      }),
    ).toBe(false);
    expect(
      isAndroidWebViewAssetLoaderOpaqueScriptError({
        ...webViewOpaque,
        executingScript: {
          ...webViewOpaque.executingScript,
          applicationAsset: "/_next/static/chunks/app.js",
        },
      }),
    ).toBe(false);
  });

  it("logs hidden-tab badge pagehide aborts at info without downgrading visible badge retries (prod HS_w2b5NhUmnSmV8)", () => {
    expect(
      shouldLogResourceFailureAsInfo({
        observedRecovery: true,
        retryableBadgeBody: true,
        completed: false,
        hiddenAbortedEdgeImage: true,
      }),
    ).toBe(true);
    expect(
      shouldLogResourceFailureAsInfo({
        observedRecovery: true,
        retryableBadgeBody: true,
        completed: true,
        hiddenAbortedEdgeImage: false,
      }),
    ).toBe(false);
    expect(
      shouldLogResourceFailureAsInfo({
        observedRecovery: true,
        retryableBadgeBody: true,
        completed: true,
        hiddenAbortedEdgeImage: true,
      }),
    ).toBe(false);
    expect(
      shouldLogResourceFailureAsInfo({
        observedRecovery: true,
        retryableBadgeBody: false,
        completed: true,
        hiddenAbortedEdgeImage: false,
      }),
    ).toBe(true);
    expect(
      shouldLogResourceFailureAsInfo({
        observedRecovery: false,
        retryableBadgeBody: false,
        completed: false,
        hiddenAbortedEdgeImage: true,
      }),
    ).toBe(false);
  });

  it("keeps shipped public badge filenames identifiable instead of collapsing them to :id (prod W02o2NYy06N3aZDj)", () => {
    const dom = new JSDOM("<!doctype html><body></body>", {
      url: "https://example.com/en-GLOBAL/story",
    });
    const originalWindow = Object.getOwnPropertyDescriptor(
      globalThis,
      "window",
    );
    Object.defineProperty(globalThis, "window", {
      value: dom.window,
      configurable: true,
    });
    try {
      expect(describeUrl("/images/badges/devhub.svg")).toBe(
        "/images/badges/devhub.svg",
      );
      expect(describeUrl("/images/badges/anotherdirectory-light.svg")).toBe(
        "/images/badges/anotherdirectory-light.svg",
      );
      expect(describeUrl("/images/badges/launchnest-dark.svg")).toBe(
        "/images/badges/launchnest-dark.svg",
      );
    } finally {
      if (originalWindow) {
        Object.defineProperty(globalThis, "window", originalWindow);
      } else {
        Reflect.deleteProperty(globalThis, "window");
      }
      dom.window.close();
    }
  });
});

describe("isForeignSourcelessImage", () => {
  // Prod p60Y8g (2026-12-08): an extension's sidebar thumb with src="".
  const injectedThumb = {
    tag: "img",
    applicationBundle: false,
    foreignElement: true,
    resourceSourceKind: "empty",
  };

  it("counts an injected image that has no source", () => {
    expect(isForeignSourcelessImage(injectedThumb)).toBe(true);
    expect(
      isForeignSourcelessImage({
        ...injectedThumb,
        resourceSourceKind: "missing",
      }),
    ).toBe(true);
    expect(
      isClientOperationalOutcome(OperationalOutcome.FOREIGN_SOURCELESS_IMAGE),
    ).toBe(true);
  });

  it("keeps our images and any image with a real source at warning", () => {
    expect(
      isForeignSourcelessImage({ ...injectedThumb, foreignElement: false }),
    ).toBe(false);
    expect(
      isForeignSourcelessImage({
        ...injectedThumb,
        resourceSourceKind: "root-relative",
      }),
    ).toBe(false);
    expect(
      isForeignSourcelessImage({ ...injectedThumb, applicationBundle: true }),
    ).toBe(false);
    expect(isForeignSourcelessImage({ ...injectedThumb, tag: "script" })).toBe(
      false,
    );
  });
});

describe("429 from a proxy outside our edge", () => {
  it("counts a same-origin asset 429 without our edge Server-Timing", () => {
    const envoyBadge: Parameters<typeof isForeignProxyRateLimitedResource>[0] = {
      resourceOrigin: "same-origin",
      responseStatus: 429,
      resourceTimingPhase: "response",
      edgeTimingNode: null,
      edgeRequestId: null,
      proxyTimingStage: null,
    };
    expect(
      isClientOperationalOutcome(OperationalOutcome.FOREIGN_PROXY_RATE_LIMITED),
    ).toBe(true);
    expect(isForeignProxyRateLimitedResource(envoyBadge)).toBe(true);
    expect(
      isForeignProxyRateLimitedResource({ ...envoyBadge, edgeTimingNode: "s1" }),
    ).toBe(false);
    expect(
      isForeignProxyRateLimitedResource({
        ...envoyBadge,
        resourceOrigin: "cross-origin",
      }),
    ).toBe(false);
    expect(
      isForeignProxyRateLimitedResource({ ...envoyBadge, responseStatus: 503 }),
    ).toBe(false);
    expect(
      isForeignProxyRateLimitedResource({
        ...envoyBadge,
        resourceTimingPhase: "unavailable",
      }),
    ).toBe(false);
  });

  it("counts an API 429 from a foreign server header only", () => {
    const envoyApi: Parameters<typeof isForeignProxyRateLimitResponse>[0] = {
      status: 429,
      server: "envoy",
      hasVibeCors: false,
      haUpstreamObserved: false,
      edgeRequestId: null,
      edgeTimingNode: null,
      proxyTimingStage: null,
      responseRequestId: null,
      via: null,
    };
    expect(isForeignProxyRateLimitResponse(envoyApi)).toBe(true);
    for (const ours of [
      { server: "Caddy" },
      { server: null },
      { via: "1.1 Caddy" },
      { edgeTimingNode: "s2" },
      { responseRequestId: "6926a399-c485-4235-9cfa-81585d62a2cf" },
      { hasVibeCors: true },
      { status: 503 },
    ] satisfies Partial<typeof envoyApi>[]) {
      expect(isForeignProxyRateLimitResponse({ ...envoyApi, ...ours })).toBe(
        false,
      );
    }
  });
});
