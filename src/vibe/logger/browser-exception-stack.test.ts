import { describe, expect, it } from "bun:test";

import {
  exceptionStackShape,
  isExtensionOnlyExceptionStack,
  isHostInjectedAnonymousExceptionStack,
} from "./browser-exception-stack";
import { classifyErrorSource } from "./error-source";
import {
  isBrowserTranslatorRecursionException,
  isTranslatedPageHydrationMismatch,
  isTranslatorInjectedRejection,
  isHostWebViewBridgeException,
} from "./global-error-listeners";

const origin = "https://app.example.test";
const asset = "/_next/static/chunks/12345-e05d92542ca9524a.js";

describe("exceptionStackShape", () => {
  it("retains public same-origin positions past a truncated stack and drops private frame data", () => {
    const stack = [
      "Error: private browser payload",
      `first@https://private-host.example.test${asset}:2:24`,
      "at privateName (moz-extension://private-extension/user.js:9:15)",
      "nativeCall@[native code]",
      `privateSitePath@${origin}/accounts/private-id?token=private-query:3:7`,
      `at ${"x".repeat(1_100)} (https://private-host.example.test/file:2:48)`,
      `appMinified@${origin}${asset}?dpl=private-query#private-fragment:1:289`,
      `at moduleRead (${origin}${asset}:1:801)`,
      `skipUnhashed@${origin}/_next/static/chunks/private-name.js:2:90`,
    ].join("\n");
    const evidence = exceptionStackShape(stack, origin, [
      `${origin}/accounts/private-id?token=private-query#private-fragment`,
    ]);
    expect(evidence).toMatchObject({
      frameCount: 8,
      leadingFrameKinds: [
        "cross-origin",
        "extension",
        "native",
        "document",
        "cross-origin",
        "application-bundle",
      ],
      frameKinds: {
        "cross-origin": 2,
        extension: 1,
        native: 1,
        document: 1,
        "same-origin": 1,
        "application-bundle": 2,
      },
      bundlePositions: [
        { asset, line: 1, column: 289, frameIndex: 5 },
        { asset, line: 1, column: 801, frameIndex: 6 },
      ],
      repeatedFrames: null,
    });
    expect(JSON.stringify(evidence)).not.toContain("private");
    expect(JSON.stringify(evidence)).not.toContain("appMinified");
  });

  it("reports a repeated multi-frame cycle without treating nonconsecutive repeats as recursion", () => {
    const paired = [`at read (${origin}${asset}:1:92)`, `at parse (${origin}${asset}:1:56)`];
    const stack = [
      "RangeError: Maximum call stack size exceeded",
      "at setup (https://script.example.test/bootstrap.js:1:2)",
      ...paired,
      ...paired,
      ...paired,
      `at end (${origin}${asset}:1:12)`,
      paired[0],
    ].join("\n");
    const evidence = exceptionStackShape(stack, origin);
    expect(evidence.repeatedFrames).toEqual({ firstFrame: 1, period: 2, frames: 6 });
    expect(evidence.bundlePositions).toHaveLength(3);
  });

  it("caps report positions and stack work while distinguishing a missing stack", () => {
    const frames = Array.from({ length: 70 }, (_, index) => `@${origin}${asset}:1:${index}`);
    const evidence = exceptionStackShape(frames.join("\n"), origin);
    expect(evidence.frameCount).toBe(64);
    expect(evidence.bundlePositions).toHaveLength(6);
    expect(evidence.sampleCapped).toBe(true);
    expect(exceptionStackShape(undefined, origin)).toMatchObject({
      frameCount: 0,
      leadingFrameKinds: [],
      bundlePositions: [],
      sampleCapped: false,
    });
  });

  it("keeps WebKit masked and generated sources anonymous", () => {
    const stack = [
      "run@webkit-masked-url://private-host/secret-source:1:10",
      "at read (blob:https://private-host.example.test/private-id:3:8)",
      "at read (data:text/javascript,private-payload:2:7)",
    ].join("\n");
    const evidence = exceptionStackShape(stack, origin);
    expect(evidence.leadingFrameKinds).toEqual(["browser-masked", "generated", "generated"]);
    expect(JSON.stringify(evidence)).not.toContain("private");
  });
});

describe("isExtensionOnlyExceptionStack", () => {
  const extension = "chrome-extension://extension-id/content.js";
  const rejection = [
    "TypeError: Cannot read properties of undefined (reading 'M_ID')",
    `    at readState (${extension}:1:25)`,
    `    at ${extension}:1:40`,
  ].join("\n");

  it("recognizes located extension frames in V8 and WebKit or Gecko stacks", () => {
    expect(isExtensionOnlyExceptionStack(rejection)).toBe(true);
    expect(isExtensionOnlyExceptionStack("read@moz-extension://extension-id/content.js:9:15")).toBe(true);
    expect(isExtensionOnlyExceptionStack("read@safari-web-extension://extension-id/content.js:9:15")).toBe(true);
  });

  it("accepts a leading builtin frame that only an extension frame called", () => {
    const phantom = [
      "TypeError: Cannot redefine property: ethereum",
      "    at Object.defineProperty (<anonymous>)",
      `    at t.inject (${extension}:76:5259)`,
      `    at RF.window.addEventListener.once (${extension}:76:9179)`,
    ].join("\n");
    expect(isExtensionOnlyExceptionStack(phantom)).toBe(true);
    expect(
      isExtensionOnlyExceptionStack(
        `defineProperty@[native code]\nread@moz-extension://extension-id/content.js:9:15`,
      ),
    ).toBe(true);
  });

  it("keeps a builtin between extension and app frames, or without any extension frame", () => {
    for (const stack of [
      `Error: x\n    at t.inject (${extension}:1:2)\n    at Array.map (<anonymous>)\n    at ${extension}:1:40`,
      "Error: x\n    at Object.defineProperty (<anonymous>)",
      `Error: x\n    at Object.defineProperty (<anonymous>)\n    at send (${origin}${asset}:1:300)`,
    ]) {
      expect(isExtensionOnlyExceptionStack(stack)).toBe(false);
    }
  });

  it("preserves errors with app, inline, native, misleading, or omitted frames", () => {
    for (const stack of [
      `${rejection}\n    at send (${origin}${asset}:1:300)`,
      `${rejection}\n    at <anonymous>:1:300`,
      `${rejection}\nsend@[native code]`,
      `Error: failed to load ${extension}`,
      `Error: failure\n    at eval (eval at send (${origin}${asset}:1:24), ${extension}:1:40)`,
      `Error: failure\n    at send (${origin}/bridge.js?source=${extension}:1:25)`,
      undefined,
    ]) {
      expect(isExtensionOnlyExceptionStack(stack)).toBe(false);
    }
    expect(isExtensionOnlyExceptionStack(Array(65).fill(rejection.split("\n")[1]).join("\n"))).toBe(false);
  });
});

describe("isHostInjectedAnonymousExceptionStack and isHostWebViewBridgeException", () => {
  const pageUrl = `${origin}/fr-FR/threads/private/123`;

  it("matches Chromium anonymous and WebKit line-1 document WebViewJavascriptBridge stacks", () => {
    const chromiumStack = [
      "ReferenceError: WebViewJavascriptBridge is not defined",
      "    at <anonymous>:1:5803",
      "    at <anonymous>:1:6423",
    ].join("\n");
    const webkitStack = `global code@${pageUrl}:1:5803`;

    expect(isHostInjectedAnonymousExceptionStack(chromiumStack, [pageUrl])).toBe(true);
    expect(isHostInjectedAnonymousExceptionStack(webkitStack, [pageUrl])).toBe(true);

    const attributed = classifyErrorSource({
      message: "WebViewJavascriptBridge is not defined",
      filename: pageUrl,
      lineno: 1,
      stack: chromiumStack,
      pageOrigin: origin,
      pageUrl,
    });
    expect(
      isHostWebViewBridgeException({
        isTrusted: true,
        fromDocument: true,
        errorName: "ReferenceError",
        attributed,
        stack: chromiumStack,
        documentUrls: [pageUrl],
      }),
    ).toBe(true);
  });

  it("preserves errors with bundle, script, extension, missing, or untrusted context", () => {
    const appStack = [
      "ReferenceError: WebViewJavascriptBridge is not defined",
      `    at f (${origin}${asset}:1:100)`,
    ].join("\n");
    const mixedStack = [
      "ReferenceError: WebViewJavascriptBridge is not defined",
      "    at <anonymous>:1:5803",
      `    at send (${origin}${asset}:1:300)`,
    ].join("\n");
    const evalFromAppStack = [
      "ReferenceError: WebViewJavascriptBridge is not defined",
      `    at eval (eval at send (${origin}${asset}:1:24), <anonymous>:1:10)`,
    ].join("\n");
    const otherDocWebkitStack = `global code@${origin}/other-page:1:10`;

    for (const stack of [
      appStack,
      mixedStack,
      evalFromAppStack,
      otherDocWebkitStack,
      "",
      undefined,
    ]) {
      expect(isHostInjectedAnonymousExceptionStack(stack, [pageUrl])).toBe(false);
    }

    const attributed = classifyErrorSource({
      message: "WebViewJavascriptBridge is not defined",
      filename: pageUrl,
      lineno: 1,
      stack: "ReferenceError: WebViewJavascriptBridge is not defined\n    at <anonymous>:1:5803",
      pageOrigin: origin,
      pageUrl,
    });
    expect(
      isHostWebViewBridgeException({
        isTrusted: false,
        fromDocument: true,
        errorName: "ReferenceError",
        attributed,
        stack: "ReferenceError: WebViewJavascriptBridge is not defined\n    at <anonymous>:1:5803",
        documentUrls: [pageUrl],
      }),
    ).toBe(false);
    expect(
      isHostWebViewBridgeException({
        isTrusted: true,
        fromDocument: true,
        errorName: "TypeError",
        attributed,
        stack: "ReferenceError: WebViewJavascriptBridge is not defined\n    at <anonymous>:1:5803",
        documentUrls: [pageUrl],
      }),
    ).toBe(false);
  });
});

describe("isBrowserTranslatorRecursionException", () => {
  const doc = `${origin}/en-GLOBAL/threads/incognito/new`;
  const recursion = Array.from(
    { length: 60 },
    (_, i) => `${i % 2 === 0 ? "Ck" : "Ak"}@${doc}:235:${i % 2 === 0 ? 427 : 70}`,
  ).join("\n");
  const base = {
    isTrusted: true,
    errorName: "RangeError",
    errorMessage: "Maximum call stack size exceeded.",
    stack: recursion,
    translatedClass: true,
    extensionMarkers: "googleTranslateFrame",
  };

  it("matches an overflow made only of repeated injected document frames on a translated page", () => {
    expect(isBrowserTranslatorRecursionException(base)).toBe(true);
  });

  it("keeps overflows with bundle frames, untranslated pages and other errors", () => {
    expect(
      isBrowserTranslatorRecursionException({
        ...base,
        stack: `${recursion}\nrender@${origin}${asset}:1:20`,
      }),
    ).toBe(false);
    expect(
      isBrowserTranslatorRecursionException({
        ...base,
        translatedClass: false,
        extensionMarkers: "",
      }),
    ).toBe(false);
    expect(isBrowserTranslatorRecursionException({ ...base, isTrusted: false })).toBe(false);
    expect(isBrowserTranslatorRecursionException({ ...base, errorName: "TypeError" })).toBe(false);
  });
});

describe("isTranslatedPageHydrationMismatch", () => {
  const msg = "Minified React error #418; visit https://react.dev/errors/418 for the full message or use the non-minified dev environment";
  it("matches text-mismatch hydration errors only on translated pages", () => {
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: true, fontWrapperCount: 0, extensionMarkers: "" })).toBe(true);
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: false, fontWrapperCount: 12, extensionMarkers: "fontWrappers" })).toBe(true);
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: false, fontWrapperCount: 0, extensionMarkers: "" })).toBe(false);
    expect(isTranslatedPageHydrationMismatch({ errorMessage: "Minified React error #185; x", translatedClass: true, fontWrapperCount: 3, extensionMarkers: "" })).toBe(false);
  });
  it("matches in-place page translators without class or font wrappers", () => {
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: false, fontWrapperCount: 0, extensionMarkers: "msTranslator" })).toBe(true);
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: false, fontWrapperCount: 0, extensionMarkers: "grammarly,yandexTranslate" })).toBe(true);
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: false, fontWrapperCount: 0, extensionMarkers: "quarkTranslate" })).toBe(true);
    expect(isTranslatedPageHydrationMismatch({ errorMessage: msg, translatedClass: false, fontWrapperCount: 0, extensionMarkers: "grammarly,darkReader" })).toBe(false);
    // Yandex Browser's built-in translator: no marker, only <html lang> rewritten.
    const plain = { errorMessage: msg, translatedClass: false, fontWrapperCount: 0, extensionMarkers: "" };
    expect(isTranslatedPageHydrationMismatch({ ...plain, htmlLang: "ru", pathname: "/en-GLOBAL/threads/private/new" })).toBe(true);
    expect(isTranslatedPageHydrationMismatch({ ...plain, htmlLang: "en", pathname: "/en-GLOBAL/threads/private/new" })).toBe(false);
    expect(isTranslatedPageHydrationMismatch({ ...plain, htmlLang: "de-DE", pathname: "/de-DE/story" })).toBe(false);
    expect(isTranslatedPageHydrationMismatch({ ...plain, htmlLang: "hi-IN", pathname: "/hi-IN" })).toBe(false);
    expect(isTranslatedPageHydrationMismatch({ ...plain, htmlLang: "ru", pathname: "/" })).toBe(false);
    expect(isTranslatedPageHydrationMismatch({ ...plain, htmlLang: null, pathname: "/en-US/story" })).toBe(false);
  });
});

describe("isTranslatorInjectedRejection", () => {
  const stack = `@${origin}/en-GLOBAL/user/settings:508:420\nDi@${origin}/en-GLOBAL/user/settings:202:221`;
  it("matches inline document-only stacks on translated pages", () => {
    expect(isTranslatorInjectedRejection({ stack, translatedClass: true, fontWrapperCount: 0 })).toBe(true);
    expect(isTranslatorInjectedRejection({ stack, translatedClass: false, fontWrapperCount: 0 })).toBe(false);
    expect(isTranslatorInjectedRejection({ stack: `${stack}\nf@${origin}${asset}:1:2`, translatedClass: true, fontWrapperCount: 4 })).toBe(false);
  });
});
