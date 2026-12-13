import { expect, it, mock } from "bun:test";

import {
  classifyShortRecording,
  finishDirectRecording,
  MIN_STT_AUDIO_BYTES,
  preferredRecordingMimeType,
  sealRecordedChunk,
  STT_TAP_MAX_MS,
} from "./recording";

it("prefers Chromium WebM over its MP4 Opus recorder", () => {
  expect(preferredRecordingMimeType((type) => type !== "audio/ogg;codecs=opus")).toBe(
    "audio/webm;codecs=opus",
  );
});

it("uses native Ogg first and falls back to MP4 and the browser default", () => {
  expect(preferredRecordingMimeType(() => true)).toBe("audio/ogg;codecs=opus");
  expect(preferredRecordingMimeType((type) => type === "audio/mp4")).toBe("audio/mp4");
  expect(preferredRecordingMimeType(() => false)).toBe("");
});

it.each([0, 772, MIN_STT_AUDIO_BYTES - 1])(
  "reports a %i-byte recording as too short without returning an uploadable file",
  (size) => {
    const file = new File([new Uint8Array(size)], "recording.mp4", {
      type: "audio/mp4",
    });
    const reportTooShort = mock(() => undefined);
    expect(finishDirectRecording(file, reportTooShort)).toEqual({
      status: "too-short",
    });
    expect(reportTooShort).toHaveBeenCalledTimes(1);
  },
);

it("keeps the original file at the server upload threshold", () => {
  const file = new File([new Uint8Array(MIN_STT_AUDIO_BYTES)], "recording.webm", {
    type: "audio/webm",
  });
  const reportTooShort = mock(() => undefined);
  const result = finishDirectRecording(file, reportTooShort);
  expect(result.status === "ready" && result.file).toBe(file);
  expect(reportTooShort).not.toHaveBeenCalled();
});

it("seals low-bitrate mobile Opus chunks above the server upload threshold", () => {
  // Prod gwR2Cs0G: 4.016 s on Android Edge produced 6 Opus chunks (1,745 bytes).
  const chunks = Array.from({ length: 6 }, (_, idx) =>
    new Blob([new Uint8Array(idx === 5 ? 295 : 290)], {
      type: "audio/webm;codecs=opus",
    }),
  );
  const sealed = sealRecordedChunk(chunks, "audio/webm;codecs=opus", 0);
  expect(sealed).not.toBeNull();
  expect(sealed?.size).toBe(1745);
  expect(sealed?.name).toBe("chunk-0.webm");
  expect(
    sealRecordedChunk(
      [new Blob([new Uint8Array(MIN_STT_AUDIO_BYTES - 1)])],
      "audio/webm;codecs=opus",
      0,
    ),
  ).toBeNull();
});

it("counts a sub-second press on a live, unmuted microphone as a tap", () => {
  expect(
    classifyShortRecording({
      recordingDurationMs: 180,
      trackReadyState: "live",
      trackMuted: false,
    }),
  ).toBe("tap");
});

it.each([
  ["a press of one second or more", STT_TAP_MAX_MS, "live", false],
  ["a muted microphone", 200, "live", true],
  ["an ended microphone track", 200, "ended", false],
  ["an unknown start time", null, "live", false],
  ["an unknown track state", 200, null, null],
] as const)(
  "keeps %s without usable audio as a device warning",
  (_label, recordingDurationMs, trackReadyState, trackMuted) => {
    expect(
      classifyShortRecording({
        recordingDurationMs,
        trackReadyState,
        trackMuted,
      }),
    ).toBe("no-audio");
  },
);
