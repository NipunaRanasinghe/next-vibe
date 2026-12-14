import { describe, expect, it } from "bun:test";

import {
  isValidStudioMediaReference,
  resolvePreviewImageSrc,
} from "./image-modes";

describe("resolvePreviewImageSrc", () => {
  it("accepts root-relative local and storage paths", () => {
    expect(
      resolvePreviewImageSrc("/api/en-US/vibe/agent/chat/threads/files/a.png"),
    ).toBe("/api/en-US/vibe/agent/chat/threads/files/a.png");
    expect(resolvePreviewImageSrc("  /images/example.webp  ")).toBe(
      "/images/example.webp",
    );
  });

  it("accepts complete http(s) URLs with valid hosts", () => {
    expect(resolvePreviewImageSrc("https://example.test/photo.png")).toBe(
      "https://example.test/photo.png",
    );
    expect(resolvePreviewImageSrc("http://localhost:3000/sample.jpg")).toBe(
      "http://localhost:3000/sample.jpg",
    );
    expect(
      resolvePreviewImageSrc("https://photos.example.test/share-link"),
    ).toBe("https://photos.example.test/share-link");
  });

  it("skips empty strings, partial keystrokes, protocol-relative paths, and non-web schemes", () => {
    expect(resolvePreviewImageSrc(undefined)).toBeUndefined();
    expect(resolvePreviewImageSrc("")).toBeUndefined();
    expect(resolvePreviewImageSrc("   ")).toBeUndefined();
    expect(resolvePreviewImageSrc("h")).toBeUndefined();
    expect(resolvePreviewImageSrc("https://")).toBeUndefined();
    expect(resolvePreviewImageSrc("https://photos")).toBeUndefined();
    expect(resolvePreviewImageSrc("https://photos.")).toBeUndefined();
    expect(resolvePreviewImageSrc("https://.example.test/a.png")).toBeUndefined();
    expect(resolvePreviewImageSrc("https://example..test/a.png")).toBeUndefined();
    expect(resolvePreviewImageSrc("//example.test/a.png")).toBeUndefined();
    expect(resolvePreviewImageSrc("ftp://example.test/a.png")).toBeUndefined();
    expect(resolvePreviewImageSrc("javascript:alert(1)")).toBeUndefined();
    expect(
      resolvePreviewImageSrc("data:image/png;base64,iVBORw0KGgo="),
    ).toBeUndefined();
  });

  it("rejects partial or backspaced internal thread-file paths until an image filename is complete", () => {
    const completeRelative =
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.webp";
    const completeAbsolute = `https://example.test${completeRelative}?v=1`;
    expect(resolvePreviewImageSrc(completeRelative)).toBe(completeRelative);
    expect(resolvePreviewImageSrc(completeAbsolute)).toBe(
      `${completeRelative}?v=1`,
    );

    for (const partial of [
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.web",
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.w",
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.",
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa",
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/a",
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/",
      "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/.png",
      "https://example.test/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa",
    ]) {
      expect(resolvePreviewImageSrc(partial)).toBeUndefined();
    }
  });
});

describe("isValidStudioMediaReference", () => {
  it("accepts complete http(s), own storage, and base64 data URIs", () => {
    expect(isValidStudioMediaReference("https://example.test/photo.png")).toBe(
      true,
    );
    expect(
      isValidStudioMediaReference("  https://example.test/photo.webp  "),
    ).toBe(true);
    expect(
      isValidStudioMediaReference(
        "/api/en-GLOBAL/vibe/agent/chat/threads/files/11111111-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.png",
      ),
    ).toBe(true);
    expect(
      isValidStudioMediaReference("data:image/png;base64,iVBORw0KGgo="),
    ).toBe(true);
  });

  it("rejects bare domains, local paths, non-storage relative paths, and blob URLs", () => {
    for (const bad of [
      undefined,
      "",
      "   ",
      "example.test/photo.png",
      "C:\\Users\\demo\\photo.png",
      "/images/example.webp",
      "blob:https://example.test/1234",
      "file:///tmp/photo.png",
      "https://",
      "https://localhost-invalid",
    ]) {
      expect(isValidStudioMediaReference(bad)).toBe(false);
    }
  });
});
