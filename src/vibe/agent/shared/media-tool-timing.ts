import "server-only";

export type MediaProviderAttempt = {
  provider: string;
  model: string;
  elapsedMs: number;
  outcome?: "content-refusal";
  requestId?: string;
  upstreamProvider?: string;
  requestCount?: number;
  responseHeadersMs?: number;
  firstBodyMs?: number;
  jobTiming?: {
    submitMs: number;
    pollDelayMs: number;
    pollRequestMs: number;
    pollCount: number;
    failedPollCount: number;
    initialEtaSeconds: number | null;
    providerGenerationTime: number | null;
  };
};

export type MediaToolTiming =
  | {
      tool: "concat_video";
      loadMs: number;
      probeMs: number;
      encodeMs: number;
      outputMs: number;
      storeMs: number;
      reencoded: boolean;
      clipCount: number;
    }
  | {
      tool: "describe_audio";
      resolveMs: number;
      downloadMs: number;
      attempts: MediaProviderAttempt[];
    }
  | {
      tool: "image_audio_to_video";
      loadMs: number;
      workspaceWaitMs: number;
      probeMs: number;
      encodeMs: number;
      outputMs: number;
      storeMs: number;
      width: number;
      height: number;
      durationSeconds: number;
    }
  | {
      tool: "text-to-speech";
      storeMs: number;
      attempts: MediaProviderAttempt[];
    }
  | {
      tool: "generate_image";
      referenceMs: number;
      deliveryMs: number;
      downloadMs?: number;
      imageProcessingMs?: number;
      storageMs?: number;
      attempts: MediaProviderAttempt[];
    }
  | {
      tool: "generate_video";
      referenceMs: number;
      deliveryMs: number;
      downloadMs?: number;
      storageMs?: number;
      attempts: MediaProviderAttempt[];
    };

const timings = new Map<string, MediaToolTiming>();
const MAX_TIMINGS = 256;

export function recordMediaToolTiming(
  toolCallId: string | undefined,
  timing: MediaToolTiming,
): void {
  if (!toolCallId) {
    return;
  }
  timings.delete(toolCallId);
  timings.set(toolCallId, timing);
  if (timings.size > MAX_TIMINGS) {
    const oldest = timings.keys().next().value;
    if (oldest !== undefined) {
      timings.delete(oldest);
    }
  }
}

export function takeMediaToolTiming(
  toolCallId: string,
): MediaToolTiming | undefined {
  const timing = timings.get(toolCallId);
  timings.delete(toolCallId);
  return timing;
}
