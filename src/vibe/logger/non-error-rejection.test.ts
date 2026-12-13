import { describe, expect, it } from "bun:test";

import {
  describeNonErrorRejection,
  isWebExtensionApiRejection,
  readHonorAdEmptyResponseRequestId,
} from "./global-error-listeners";

describe("describeNonErrorRejection", () => {
  it("extracts non-enumerable name, message, code and stack from DOMException-like objects", () => {
    const domLike: Record<string, string | number> = {};
    Object.defineProperty(domLike, "name", {
      value: "InvalidStateError",
      enumerable: false,
    });
    Object.defineProperty(domLike, "message", {
      value: "The operation is insecure.",
      enumerable: false,
    });
    Object.defineProperty(domLike, "code", {
      value: 11,
      enumerable: false,
    });
    Object.defineProperty(domLike, "stack", {
      value: "InvalidStateError: The operation is insecure.\n    at test:1:1",
      enumerable: false,
    });

    const details = describeNonErrorRejection(domLike);
    expect(details.summary).toBe(
      "InvalidStateError: The operation is insecure.",
    );
    expect(details.reasonName).toBe("InvalidStateError");
    expect(details.reasonCode).toBe(11);
    expect(details.reasonStack).toContain("InvalidStateError");
  });

  it("extracts event type and class name from DOM Event rejections instead of '{}'", () => {
    const eventLike: Record<string, string> = {};
    Object.defineProperty(eventLike, "type", {
      value: "error",
      enumerable: false,
    });
    const details = describeNonErrorRejection(eventLike);
    expect(details.summary).toBe("Object(type=error)");
    expect(details.reasonEventType).toBe("error");
    expect(details.reasonKeys).toBe("type");
  });

  it("records empty plain objects without throwing", () => {
    const details = describeNonErrorRejection({});
    expect(details.summary).toBe("{}");
    expect(details.reasonType).toBe("object");
    expect(details.reasonClass).toBe("Object");
    expect(details.reasonKeys).toBeNull();
  });

  it("records the Coupert capture marker when WebKit masks every frame", () => {
    const masked = {
      message: "No Listener: tabs:outgoing.message.ready",
      stack: "g@webkit-masked-url://hidden/:159:18562",
      __coupert_captured__: true,
    };
    expect(describeNonErrorRejection(masked).capturedBy).toBe("Coupert");
    expect(
      describeNonErrorRejection({
        message: masked.message,
        stack: masked.stack,
      }).capturedBy,
    ).toBeNull();
    expect(
      describeNonErrorRejection({
        ...masked,
        stack: `${masked.stack}\napp@https://example.com/_next/static/chunks/app.js:1:20`,
      }).capturedBy,
    ).toBeNull();
  });
});

describe("readHonorAdEmptyResponseRequestId", () => {
  it("recognizes the Honor advertising signature without guessing from the code", () => {
    const requestId = "0123456789abcdef0123456789abcdef";
    const message = `Ad loaded,but response or ad data is empty, and reqId is : ${requestId}`;
    const reason = { code: 30005, message };
    const userAgent = "Mozilla/5.0 (Android) HonorBrowser/5.0.5.303";
    expect(
      readHonorAdEmptyResponseRequestId(
        describeNonErrorRejection(reason),
        userAgent,
      ),
    ).toBe(requestId);
    for (const [value, agent] of [
      [reason, "Mozilla/5.0 Chrome/143.0.0.0"],
      [{ ...reason, code: 30101 }, userAgent],
      [{ ...reason, message: "Other empty response" }, userAgent],
      [{ ...reason, stack: "at app (https://example.test/x.js:1:4)" }, userAgent],
    ] as const) {
      expect(
        readHonorAdEmptyResponseRequestId(
          describeNonErrorRejection(value),
          agent,
        ),
      ).toBeNull();
    }
  });
});

describe("isWebExtensionApiRejection", () => {
  it("recognizes a stackless cross-realm runtime messaging error", () => {
    // Prod 5dbe04e0: DuckDuckGo iOS, hidden tab.
    const crossRealm: Record<string, string> = {};
    Object.defineProperty(crossRealm, "message", {
      value: "Invalid call to runtime.sendMessage(). Tab not found.",
      enumerable: false,
    });
    Object.defineProperty(crossRealm, "name", {
      value: "Error",
      enumerable: false,
    });
    const details = describeNonErrorRejection(crossRealm);
    expect(details.summary).toBe(
      "Error: Invalid call to runtime.sendMessage(). Tab not found.",
    );
    expect(isWebExtensionApiRejection(details)).toBe(true);
    expect(
      isWebExtensionApiRejection({
        ...details,
        reasonStack: "Error: Invalid call\n    at https://unbottled.ai/_next/x.js:1:1",
      }),
    ).toBe(false);
    expect(
      isWebExtensionApiRejection(
        describeNonErrorRejection({ message: "Failed to fetch" }),
      ),
    ).toBe(false);
  });
});
