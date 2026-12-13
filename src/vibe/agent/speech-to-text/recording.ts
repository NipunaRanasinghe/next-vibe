/** A short recording can contain container headers without any usable audio. */
export const MIN_STT_AUDIO_BYTES = 1024;

export function preferredRecordingMimeType(
  isSupported: (mimeType: string) => boolean,
): string {
  // Prefer the Opus containers used by Firefox and Chromium. Safari falls
  // back to MP4 when its recorder cannot encode either of those containers.
  return (
    [
      "audio/ogg;codecs=opus",
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
    ].find(isSupported) ?? ""
  );
}

export function sealRecordedChunk(
  chunks: readonly Blob[],
  mimeType: string,
  index: number,
): File | null {
  if (chunks.length === 0) {
    return null;
  }
  const effectiveMime = mimeType || "audio/webm";
  const blob = new Blob([...chunks], { type: effectiveMime });
  // Match the server upload threshold: a low-bitrate mobile Opus recording can
  // carry several seconds of real speech in 1-5 KB (prod gwR2Cs0G: 4 s in 1,745 B).
  if (blob.size < MIN_STT_AUDIO_BYTES) {
    return null;
  }
  const ext = effectiveMime.includes("ogg")
    ? "ogg"
    : effectiveMime.includes("mp4") || effectiveMime.includes("mpeg")
      ? "mp4"
      : "webm";
  return new File([blob], `chunk-${index}.${ext}`, { type: effectiveMime });
}

export type DirectRecordingResult =
  | { status: "ready"; file: File }
  | { status: "too-short" };

export function finishDirectRecording(
  file: File,
  reportTooShort: () => void,
): DirectRecordingResult {
  if (file.size < MIN_STT_AUDIO_BYTES) {
    reportTooShort();
    return { status: "too-short" };
  }
  return { status: "ready", file };
}

/**
 * A live, unmuted microphone encodes well over {@link MIN_STT_AUDIO_BYTES}
 * per second with every recorder format we request (Opus at 24 kbps or more,
 * AAC in mp4), so only a press shorter than this can end below the minimum
 * without a device fault: the user tapped the mic button instead of holding it.
 */
export const STT_TAP_MAX_MS = 1000;

/** What the recorder knew when a recording came out too short to transcribe. */
export interface ShortRecordingEvidence {
  /** Wall-clock time from the recorder start to the stop, null if unknown. */
  recordingDurationMs: number | null;
  /** `MediaStreamTrack.readyState` of the microphone track at the stop. */
  trackReadyState: string | null;
  /** `MediaStreamTrack.muted` of the microphone track at the stop. */
  trackMuted: boolean | null;
}

/**
 * "tap": the press was shorter than {@link STT_TAP_MAX_MS} on a live, unmuted
 * track, so the empty file is the user's tap and the "too short" notice is
 * the complete answer. "no-audio": a longer press, an ended or muted track or
 * a missing start time; the device produced no usable audio and stays a
 * warning with this evidence.
 */
export function classifyShortRecording(
  evidence: ShortRecordingEvidence,
): "tap" | "no-audio" {
  return evidence.recordingDurationMs !== null &&
    evidence.recordingDurationMs >= 0 &&
    evidence.recordingDurationMs < STT_TAP_MAX_MS &&
    evidence.trackReadyState === "live" &&
    evidence.trackMuted === false
    ? "tap"
    : "no-audio";
}
