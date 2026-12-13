import "server-only";

import { hostname } from "node:os";

import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { concatMp3, parseMp3 } from "../audio-concat/mp3";
import { agentEnv } from "../env";
import {
  type AgentEnvAvailability,
  PROVIDER_SETUP_INSTRUCTIONS,
} from "../env-availability";
import {
  EDEN_AI_URLS,
  edenAiErrorMessage,
  edenAiTtsResponseSchema,
  parseEdenAiCost,
  parseEdenAiTtsProviderModel,
} from "../models/eden-ai";
import { ApiProvider, filterRoleModels } from "../models/models";
import { isDeliveredMediaUrl } from "../shared/delivered-media";
import { parseBase64DataUri } from "../shared/media-generation";
import type { MediaProviderAttempt } from "../shared/media-tool-timing";
import {
  extractHeaderRequestId,
  normalizeProviderJobId,
} from "../shared/provider-job-id";
import {
  baseSpeechLanguage,
  isPortugueseVariant,
} from "../shared/speech-language";
import { ModelSelectionType } from "../skills/enum";
import { chunkTextForTTS } from "./chunking";
import {
  DEFAULT_TTS_VOICE_ID,
  TTS_OUTPUT_FORMATS,
  type TtsOutputFormat,
} from "./constants";
import { parseElevenLabsProviderModel } from "./elevenlabs";
import type { TextToSpeechT } from "./i18n";
import { supportsTtsLanguage, supportsTtsPortugueseVariant } from "./language";
import {
  getBestTtsModel,
  type TtsModelOption,
  ttsModelOptions,
  type VoiceModelSelection,
} from "./models";
import {
  describeTtsProviderRejection,
  fetchTtsWithRetry,
  formatTtsProviderFailure,
  isRetryableTtsNetworkError,
  isRetryableTtsStatus,
  isTtsAvailabilityRejection,
  type TtsFetchImpl,
  ttsProviderHttpFailureClass,
  type TtsProviderResult,
  unavailableTtsProvider,
} from "./provider-retry";
import type { VoiceCloneRoute } from "./voices/clone-models";
import type { VoiceForSynthesis } from "./voices/types";

/**
 * Formats each TTS provider can deliver. OpenAI-compatible providers take
 * OpenAI's response_format; ElevenLabs maps a subset onto its output_format;
 * Eden AI always returns mp3.
 */
export const TTS_FORMATS_BY_PROVIDER: Partial<
  Record<ApiProvider, readonly TtsOutputFormat[]>
> = {
  [ApiProvider.OPENAI_TTS]: TTS_OUTPUT_FORMATS,
  [ApiProvider.NANO_GPT]: TTS_OUTPUT_FORMATS,
  [ApiProvider.OPENROUTER]: ["mp3", "pcm"],
  [ApiProvider.ELEVENLABS]: ["mp3", "opus", "pcm"],
  [ApiProvider.EDEN_AI_TTS]: ["mp3"],
};

/** Providers that honour a speed multiplier. */
export const TTS_SPEED_PROVIDERS: readonly ApiProvider[] = [
  ApiProvider.OPENAI_TTS,
  ApiProvider.NANO_GPT,
  ApiProvider.ELEVENLABS,
];

/**
 * Output options of one TTS call (the /v1/audio/speech API). Absent = the
 * provider default (mp3, normal speed), which is what the chat tool uses.
 */
export interface TtsOutputOptions {
  format?: TtsOutputFormat;
  /** 0.25 - 4.0 (ElevenLabs clamps to its own 0.7 - 1.2) */
  speed?: number;
}

const ELEVENLABS_OUTPUT_FORMAT: Partial<Record<TtsOutputFormat, string>> = {
  mp3: "mp3_44100_128",
  opus: "opus_48000_64",
  pcm: "pcm_24000",
};

interface TtsProviderAudio {
  audioUrl: string;
  providerJobId?: string;
  providerCostUsd?: number;
}

type SynthesisCaller =
  | { kind: "endpoint"; hasHttpRequest: boolean; hasToolCall: boolean }
  | {
      kind: "streaming";
      turnSignal: AbortSignal;
      audioSignal: AbortSignal;
      chunkIndex: number;
    };

export interface TtsSynthesizedAudio extends TtsProviderAudio {
  model: TtsModelOption;
}

interface SynthesisParams {
  text: string;
  language: string;
  requestedLanguage?: string;
  primary: TtsModelOption;
  selection: VoiceModelSelection;
  user: JwtPayloadType;
  availability: AgentEnvAvailability;
  logger: EndpointLogger;
  t: TextToSpeechT;
  fetchImpl: TtsFetchImpl;
  output: TtsOutputOptions;
  signal: AbortSignal;
  caller: SynthesisCaller;
  requireMatchingVoice?: boolean;
  onAttempt?: (attempt: MediaProviderAttempt) => void;
  /** Check consent and affordability before a substitute receives the text. */
  authorizeFallback: (
    model: TtsModelOption,
  ) => Promise<ErrorResponseType | undefined>;
}

const NODE = hostname();
const ORPHEUS_OPENROUTER_MAX_CHARS = 300;

export class TtsSynthesis {
  private static readonly streamingAttempts = new WeakMap<
    AbortSignal,
    { completedAt: number; attempt: MediaProviderAttempt }[]
  >();

  /** Provider time that overlapped the final speech flush. */
  static streamingAttemptsSince(
    signal: AbortSignal,
    startedAt: number,
  ): MediaProviderAttempt[] {
    return (this.streamingAttempts.get(signal) ?? []).flatMap(
      ({ completedAt, attempt }) =>
        completedAt > startedAt
          ? [{
              ...attempt,
              elapsedMs: Math.min(attempt.elapsedMs, Math.round(completedAt - startedAt)),
            }]
          : [],
    );
  }

  static resolvePrimary(
    params: Parameters<typeof TtsSynthesis.resolvePrimaryWithReason>[0],
  ): TtsModelOption | null {
    return TtsSynthesis.resolvePrimaryWithReason(params).primary;
  }

  static resolvePrimaryWithReason({
    selection,
    user,
    availability,
    requestedLanguage,
    output,
    requireMatchingVoice,
  }: Pick<
    SynthesisParams,
    | "selection"
    | "user"
    | "availability"
    | "requestedLanguage"
    | "output"
    | "requireMatchingVoice"
  >):
    | { primary: TtsModelOption; failureReason: null }
    | {
        primary: null;
        failureReason:
          | "no-available-model"
          | "unsupported-language"
          | "voice-language-mismatch";
      } {
    const primary = getBestTtsModel(selection, user, availability);
    if (
      !primary ||
      (requireMatchingVoice &&
        selection.selectionType === ModelSelectionType.MANUAL &&
        primary.id !== selection.manualModelId)
    ) {
      return { primary: null, failureReason: "no-available-model" };
    }
    if (!requestedLanguage) {
      return { primary, failureReason: null };
    }
    const compatible = supportsTtsLanguage(primary, requestedLanguage);
    if (requireMatchingVoice) {
      return compatible
        ? { primary, failureReason: null }
        : { primary: null, failureReason: "voice-language-mismatch" };
    }
    const needsRegionalVoice =
      isPortugueseVariant(requestedLanguage) &&
      !supportsTtsPortugueseVariant(primary, requestedLanguage);
    if (compatible && !needsRegionalVoice) {
      return { primary, failureReason: null };
    }
    const candidates = TtsSynthesis.fallbacks(
      { primary, selection, user, availability, requestedLanguage, output },
      true,
    );
    if (needsRegionalVoice) {
      const regional = candidates.find((model) =>
        supportsTtsPortugueseVariant(model, requestedLanguage),
      );
      if (regional) {
        return { primary: regional, failureReason: null };
      }
    }
    const resolved = compatible ? primary : candidates[0];
    return resolved
      ? { primary: resolved, failureReason: null }
      : { primary: null, failureReason: "unsupported-language" };
  }

  static async run(
    params: SynthesisParams,
  ): Promise<TtsProviderResult<TtsSynthesizedAudio>> {
    const { primary, logger, t } = params;
    // A queued request can reach synthesis after the turn or audio was stopped.
    if (params.signal.aborted) {
      return fail({
        message: t("post.errors.audioFetchFailed"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    const { signal } = params;
    const attempt = async (
      model: TtsModelOption,
    ): Promise<TtsProviderResult<TtsSynthesizedAudio>> => {
      const startedAt = performance.now();
      const transport: {
        requestCount: number;
        lastResponseStatus: number | null;
        lastResponseAtMs: number | null;
        lastResponseBodyBytes: number | null;
        lastResponseFirstBodyAtMs: number | null;
        lastResponseLastBodyAtMs: number | null;
        providerRequestId: string | null;
      } = {
        requestCount: 0,
        lastResponseStatus: null,
        lastResponseAtMs: null,
        lastResponseBodyBytes: null,
        lastResponseFirstBodyAtMs: null,
        lastResponseLastBodyAtMs: null,
        providerRequestId: null,
      };
      const fetchImpl: TtsFetchImpl = async (url, init) => {
        transport.requestCount++;
        transport.lastResponseStatus = null;
        transport.lastResponseAtMs = null;
        transport.lastResponseBodyBytes = null;
        transport.lastResponseFirstBodyAtMs = null;
        transport.lastResponseLastBodyAtMs = null;
        transport.providerRequestId = null;
        const response = await params.fetchImpl(url, { ...init, signal });
        transport.lastResponseStatus = response.status;
        transport.lastResponseAtMs = Math.round(performance.now() - startedAt);
        const requestId = extractHeaderRequestId(response.headers);
        if (
          requestId &&
          /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(requestId)
        ) {
          transport.providerRequestId = requestId;
        }
        if (
          !response.ok ||
          !response.body ||
          (model.apiProvider !== ApiProvider.OPENROUTER &&
            model.apiProvider !== ApiProvider.NANO_GPT)
        ) {
          return response;
        }
        // A gateway can send 200 long before it sends audio. Observe the
        // body as the caller reads it so a later abort identifies the stall.
        transport.lastResponseBodyBytes = 0;
        const body = response.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller): void {
              if (chunk.byteLength > 0) {
                const nowMs = Math.round(performance.now() - startedAt);
                transport.lastResponseBodyBytes =
                  (transport.lastResponseBodyBytes ?? 0) + chunk.byteLength;
                transport.lastResponseFirstBodyAtMs ??= nowMs;
                transport.lastResponseLastBodyAtMs = nowMs;
              }
              controller.enqueue(chunk);
            },
          }),
        );
        return new Response(body, response);
      };
      try {
        const result = await TtsSynthesis.callProvider(
          params,
          model,
          fetchImpl,
        );
        if (!result.success) {
          return result;
        }
        if (!isDeliveredMediaUrl(result.data.audioUrl)) {
          logger.error("[TTS] Provider returned empty audio", {
            provider: model.apiProvider,
            modelId: model.id,
            node: NODE,
          });
          return fail({
            message: t("post.errors.noAudioUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        return success({ ...result.data, model });
      } catch (error) {
        const { message } = parseError(error);
        logger.error("[TTS] Synthesis attempt failed", {
          provider: model.apiProvider,
          modelId: model.id,
          node: NODE,
          error: message,
          ttsRequestEvidence: {
            ...transport,
            elapsedMs: Math.round(performance.now() - startedAt),
            errorName: error instanceof Error ? error.name : null,
            cancellationSource: signal.aborted ? "caller" : null,
            caller: params.caller.kind,
            inputChars: params.text.length,
          },
        });
        return isRetryableTtsNetworkError(
          error instanceof Error ? error : message,
        )
          ? unavailableTtsProvider(t)
          : fail({
              message: t("post.errors.conversionFailed", { error: message }),
              errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
            });
      } finally {
        const completedAt = performance.now();
        const evidence = {
          provider: model.apiProvider,
          model: model.providerModel,
          elapsedMs: Math.round(completedAt - startedAt),
          requestId: transport.providerRequestId ?? undefined,
          requestCount: transport.requestCount,
          responseHeadersMs: transport.lastResponseAtMs ?? undefined,
          firstBodyMs: transport.lastResponseFirstBodyAtMs ?? undefined,
        };
        params.onAttempt?.(evidence);
        if (params.caller.kind === "streaming") {
          const { turnSignal } = params.caller;
          const observed = this.streamingAttempts.get(turnSignal) ?? [];
          observed.push({ completedAt, attempt: evidence });
          if (observed.length > 32) {
            observed.shift();
          }
          this.streamingAttempts.set(turnSignal, observed);
        }
      }
    };

    const first = await attempt(primary);
    if (first.success || !first.availabilityFailure || signal.aborted) {
      return first;
    }
    const triedProviders = new Set([primary.apiProvider]);
    logger.warn("[TTS] Speech provider unavailable, trying alternatives", {
      provider: primary.apiProvider,
      modelId: primary.id,
      providerModel: primary.providerModel,
      node: NODE,
    });

    for (const candidate of TtsSynthesis.fallbacks(params)) {
      if (signal.aborted) {
        break;
      }
      if (
        (params.requireMatchingVoice && candidate.id !== primary.id) ||
        triedProviders.has(candidate.apiProvider) ||
        (await params.authorizeFallback(candidate))
      ) {
        continue;
      }
      if (signal.aborted) {
        break;
      }
      triedProviders.add(candidate.apiProvider);
      const result = await attempt(candidate);
      if (result.success) {
        logger.info("[TTS] Speech fallback succeeded", {
          provider: candidate.apiProvider,
          modelId: candidate.id,
          requestedModelId: primary.id,
          node: NODE,
        });
        return result;
      }
      logger.warn("[TTS] Speech fallback failed", {
        provider: candidate.apiProvider,
        modelId: candidate.id,
        providerModel: candidate.providerModel,
        node: NODE,
      });
    }
    return unavailableTtsProvider(t);
  }

  private static fallbacks(
    params: Pick<
      SynthesisParams,
      | "primary"
      | "selection"
      | "user"
      | "availability"
      | "requestedLanguage"
      | "output"
    >,
    includePrimaryProvider = false,
  ): TtsModelOption[] {
    const {
      primary,
      selection,
      user,
      availability,
      requestedLanguage,
      output,
    } = params;
    const pool = ttsModelOptions.filter((model) => {
      const formats = TTS_FORMATS_BY_PROVIDER[model.apiProvider];
      return (
        (includePrimaryProvider || model.apiProvider !== primary.apiProvider) &&
        supportsTtsLanguage(model, requestedLanguage) &&
        formats?.includes(output.format ?? "mp3") &&
        (output.speed === undefined ||
          (TTS_SPEED_PROVIDERS.includes(model.apiProvider) &&
            (model.apiProvider !== ApiProvider.ELEVENLABS ||
              (output.speed >= 0.7 && output.speed <= 1.2)))) &&
        (selection.selectionType !== ModelSelectionType.MANUAL ||
          model.content === primary.content)
      );
    });
    const providers = [...new Set(pool.map((model) => model.apiProvider))];
    const byProvider = providers.map((provider) =>
      pool.filter((model) => model.apiProvider === provider),
    );
    const sameVoice = byProvider.flatMap((models) =>
      filterRoleModels(
        models.filter((model) => model.id === primary.id),
        selection,
        user,
        availability,
      ),
    );
    const alternatives = byProvider.flatMap((models) =>
      filterRoleModels(
        models.filter((model) => model.id !== primary.id),
        selection,
        user,
        availability,
      ),
    );
    // Prefer the same voice on a different gateway, then the multilingual default.
    const isDialectVoice = (model: TtsModelOption): boolean =>
      requestedLanguage !== undefined &&
      requestedLanguage.includes("-") &&
      model.voiceMeta?.language === requestedLanguage;
    return [
      ...sameVoice,
      ...alternatives.filter(isDialectVoice),
      ...alternatives.filter(
        (model) => !isDialectVoice(model) && model.id === DEFAULT_TTS_VOICE_ID,
      ),
      ...alternatives.filter(
        (model) => !isDialectVoice(model) && model.id !== DEFAULT_TTS_VOICE_ID,
      ),
    ];
  }

  /**
   * Speak `text` in a cloned voice: each clone route in order (OpenRouter,
   * reference clip per request); the next route only after an availability
   * failure of the previous one. A stock voice never stands in for a clone.
   */
  static async runClone(params: {
    text: string;
    voice: VoiceForSynthesis;
    routes: readonly VoiceCloneRoute[];
    logger: EndpointLogger;
    t: TextToSpeechT;
    fetchImpl: TtsFetchImpl;
    output: TtsOutputOptions;
    signal: AbortSignal;
    onAttempt?: (attempt: MediaProviderAttempt) => void;
  }): Promise<
    TtsProviderResult<TtsProviderAudio & { route: VoiceCloneRoute }>
  > {
    const { text, voice, routes, logger, t, output, signal } = params;
    const fetchImpl: TtsFetchImpl = (url, init) =>
      params.fetchImpl(url, { ...init, signal });
    let lastFailure: ErrorResponseType & { availabilityFailure?: true } =
      unavailableTtsProvider(t);
    for (const route of routes) {
      if (signal.aborted) {
        break;
      }
      const startedAt = performance.now();
      let result: TtsProviderResult<TtsProviderAudio>;
      try {
        result = await TtsSynthesis.callGatewayTTS(
          text,
          route.providerModel,
          undefined,
          logger,
          t,
          fetchImpl,
          output,
          "openRouter",
          voice,
        );
      } catch (error) {
        const { message } = parseError(error);
        logger.error("[TTS] Cloned voice synthesis failed", {
          modelId: route.id,
          voiceId: voice.id,
          node: NODE,
          error: message,
        });
        result = isRetryableTtsNetworkError(
          error instanceof Error ? error : message,
        )
          ? unavailableTtsProvider(t)
          : fail({
              message: t("post.errors.conversionFailed", { error: message }),
              errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
            });
      }
      params.onAttempt?.({
        provider: route.apiProvider,
        model: route.providerModel,
        elapsedMs: Math.round(performance.now() - startedAt),
        requestId: result.success ? result.data.providerJobId : undefined,
      });
      if (result.success) {
        if (!isDeliveredMediaUrl(result.data.audioUrl)) {
          logger.error("[TTS] Provider returned empty audio", {
            provider: route.apiProvider,
            modelId: route.id,
            node: NODE,
          });
          return fail({
            message: t("post.errors.noAudioUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
        }
        return success({ ...result.data, route });
      }
      if (!result.availabilityFailure) {
        return result;
      }
      lastFailure = result;
      logger.warn("[TTS] Cloned voice route unavailable, trying the next", {
        modelId: route.id,
        voiceId: voice.id,
        node: NODE,
      });
    }
    return lastFailure;
  }

  private static callProvider(
    params: SynthesisParams,
    model: TtsModelOption,
    fetchImpl: TtsFetchImpl,
  ): Promise<TtsProviderResult<TtsProviderAudio>> {
    const { text, language, requestedLanguage, logger, t, output } = params;
    switch (model.apiProvider) {
      case ApiProvider.OPENAI_TTS:
        return TtsSynthesis.callOpenAITTS(
          text,
          model.providerModel,
          language,
          logger,
          t,
          fetchImpl,
          output,
        );
      case ApiProvider.EDEN_AI_TTS:
        return TtsSynthesis.callEdenAITTS(
          text,
          model.providerModel,
          logger,
          t,
          fetchImpl,
          params.signal,
          params.caller,
        );
      case ApiProvider.NANO_GPT:
        return TtsSynthesis.callGatewayTTS(
          text,
          model.providerModel,
          requestedLanguage,
          logger,
          t,
          fetchImpl,
          output,
          "nanoGPT",
        );
      case ApiProvider.OPENROUTER: {
        const synthesize = (
          input: string,
        ): Promise<TtsProviderResult<TtsProviderAudio>> =>
          TtsSynthesis.callGatewayTTS(
            input,
            model.providerModel,
            requestedLanguage,
            logger,
            t,
            fetchImpl,
            output,
            "openRouter",
          );
        if (
          model.providerModel.startsWith("canopylabs/orpheus-3b-0.1-ft:") &&
          text.length > ORPHEUS_OPENROUTER_MAX_CHARS
        ) {
          return TtsSynthesis.synthesizeOrpheusChunks(params, synthesize);
        }
        return synthesize(text);
      }
      case ApiProvider.ELEVENLABS:
        return TtsSynthesis.callElevenLabsTTS(
          text,
          model.providerModel,
          requestedLanguage ? baseSpeechLanguage(requestedLanguage) : undefined,
          logger,
          t,
          fetchImpl,
          output,
        );
      default:
        return Promise.resolve(
          fail({
            message: t("post.errors.unsupportedProvider", {
              voiceId: model.id,
            }),
            errorType: ErrorResponseTypes.BAD_REQUEST,
          }),
        );
    }
  }

  private static async synthesizeOrpheusChunks(
    { text, output, signal, logger, t }: SynthesisParams,
    synthesize: (input: string) => Promise<TtsProviderResult<TtsProviderAudio>>,
  ): Promise<TtsProviderResult<TtsProviderAudio>> {
    const chunks = chunkTextForTTS(text, ORPHEUS_OPENROUTER_MAX_CHARS);
    const pcm = output.format === "pcm";
    const clips: Buffer[] = [];
    let providerJobId: string | undefined;
    const invalidAudio = (reason: string): ErrorResponseType => {
      logger.error("[TTS] Could not join Orpheus speech chunks", {
        provider: ApiProvider.OPENROUTER,
        model: "canopylabs/orpheus-3b-0.1-ft",
        reason,
        format: output.format ?? "mp3",
        completedChunks: clips.length,
        chunkCount: chunks.length,
      });
      return fail({
        message: t("post.errors.noAudioUrl"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    };

    for (const chunk of chunks) {
      if (signal.aborted) {
        return unavailableTtsProvider(t);
      }
      const result = await synthesize(chunk);
      if (!result.success) {
        return result;
      }
      const audio = parseBase64DataUri(result.data.audioUrl);
      if (!audio || (pcm && audio.mimeType !== "audio/pcm")) {
        return invalidAudio("unexpected-content-type");
      }
      const bytes = Buffer.from(audio.base64, "base64");
      if (bytes.length === 0 || (pcm && bytes.length % 2 !== 0)) {
        return invalidAudio("invalid-audio-bytes");
      }
      clips.push(bytes);
      providerJobId ??= result.data.providerJobId;
    }

    if (clips.length === 0) {
      return invalidAudio("no-audio");
    }
    let bytes: Buffer;
    if (pcm) {
      bytes = Buffer.concat(clips);
    } else {
      const parsed = clips.flatMap((clip) => parseMp3(clip) ?? []);
      if (parsed.length !== clips.length) {
        return invalidAudio("invalid-mp3");
      }
      const joined = concatMp3(parsed);
      if (!joined.ok) {
        return invalidAudio(joined.reason);
      }
      bytes = Buffer.from(joined.bytes);
    }
    return success({
      // eslint-disable-next-line i18next/no-literal-string
      audioUrl: `data:${pcm ? "audio/pcm" : "audio/mpeg"};base64,${bytes.toString("base64")}`,
      providerJobId,
    });
  }

  /**
   * Fetch and convert audio URL to base64 data URL
   */
  private static async fetchAndConvertAudio(
    audioResourceUrl: string,
    logger: EndpointLogger,
    t: TextToSpeechT,
    fetchImpl: TtsFetchImpl,
  ): Promise<TtsProviderResult<string>> {
    const audioResponse = await fetchImpl(audioResourceUrl);
    if (!audioResponse.ok) {
      logger.error("Failed to fetch audio file", {
        status: audioResponse.status,
      });
      if (isRetryableTtsStatus(audioResponse.status)) {
        return unavailableTtsProvider(t);
      }
      return fail({
        message: t("post.errors.audioFetchFailed"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    const audioBuffer = await audioResponse.arrayBuffer();
    let contentType = audioResponse.headers.get("content-type") || "audio/mpeg";

    if (
      contentType === "binary/octet-stream" ||
      contentType === "application/octet-stream"
    ) {
      contentType = "audio/mpeg";
    }

    const base64Audio = Buffer.from(audioBuffer).toString("base64");
    // eslint-disable-next-line i18next/no-literal-string
    return success(`data:${contentType};base64,${base64Audio}`);
  }

  /**
   * `providerModel` is the voice name (e.g. "nova", "alloy").
   * The OpenAI TTS model ("tts-1") is the same for all voices and hardcoded.
   */
  private static async callOpenAITTS(
    text: string,
    providerModel: string,
    language: string,
    logger: EndpointLogger,
    t: TextToSpeechT,
    fetchImpl: TtsFetchImpl,
    output: TtsOutputOptions,
  ): Promise<TtsProviderResult<TtsProviderAudio>> {
    const { envKey, url, label } = PROVIDER_SETUP_INSTRUCTIONS.openAiTts;
    if (!agentEnv.OPENAI_API_KEY) {
      return fail({
        message: t("post.errors.notConfigured", { label, envKey, url }),
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
    }

    logger.debug("[TTS] Calling OpenAI TTS API", {
      voice: providerModel,
      language,
    });

    const fetchResult = await fetchTtsWithRetry({
      fetchImpl,
      url: "https://api.openai.com/v1/audio/speech",
      init: {
        method: "POST",
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          Authorization: `Bearer ${agentEnv.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          // eslint-disable-next-line i18next/no-literal-string
          model: "tts-1",
          input: text,
          voice: providerModel,
          response_format: output.format,
          speed: output.speed,
        }),
      },
      logger,
      providerLabel: label,
      context: { voice: providerModel, inputChars: text.length },
    });

    if (!fetchResult.ok) {
      logger.error("[TTS] OpenAI TTS API network error", {
        error: fetchResult.errorMessage,
        voice: providerModel,
        attempts: fetchResult.attempts,
      });
      return fetchResult.retryable
        ? unavailableTtsProvider(t)
        : fail({
            message: t("post.errors.conversionFailed", {
              error: fetchResult.errorMessage,
            }),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
    }

    const { response } = fetchResult;
    if (!response.ok) {
      const errorText = await response.text();
      logger.error("[TTS] OpenAI TTS API error", {
        status: response.status,
        error: errorText,
        attempts: fetchResult.attempts,
      });
      return formatTtsProviderFailure({
        providerLabel: label,
        status: response.status,
        headers: response.headers,
        rawBody: errorText,
        t,
      });
    }

    const audioBuffer = await response.arrayBuffer();
    const contentType = response.headers.get("content-type") || "audio/mpeg";
    const base64Audio = Buffer.from(audioBuffer).toString("base64");
    const providerJobId = extractHeaderRequestId(response.headers, [
      "x-request-id",
      "request-id",
    ]);
    // eslint-disable-next-line i18next/no-literal-string
    return success({
      audioUrl: `data:${contentType};base64,${base64Audio}`,
      providerJobId,
    });
  }

  /**
   * Convert text to speech through an OpenAI-compatible gateway.
   * providerModel = "<modelId>:<voice>".
   */
  private static async callGatewayTTS(
    text: string,
    providerModel: string,
    requestedLanguage: string | undefined,
    logger: EndpointLogger,
    t: TextToSpeechT,
    fetchImpl: TtsFetchImpl,
    output: TtsOutputOptions,
    target: "nanoGPT" | "openRouter",
    /** Cloned voice: the reference clip (+ transcript) rides along. */
    reference?: Pick<VoiceForSynthesis, "referenceAudio" | "transcript">,
  ): Promise<TtsProviderResult<TtsProviderAudio>> {
    const { envKey, url, label } = PROVIDER_SETUP_INSTRUCTIONS[target];
    const apiKey = agentEnv[envKey];
    if (!apiKey) {
      return fail({
        message: t("post.errors.notConfigured", { label, envKey, url }),
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
    }

    const sep = providerModel.indexOf(":");
    const model = sep === -1 ? providerModel : providerModel.slice(0, sep);
    const voice = sep === -1 ? undefined : providerModel.slice(sep + 1);

    // NanoGPT exposes delivery instructions for this Gemini model.
    const instructions =
      requestedLanguage &&
      target === "nanoGPT" &&
      model.startsWith("google/gemini-") &&
      isPortugueseVariant(requestedLanguage)
        ? requestedLanguage === "pt-PT"
          ? "Read this aloud in European Portuguese, using the accent of Portugal."
          : "Read this aloud in Brazilian Portuguese, using the accent of Brazil."
        : undefined;

    logger.debug("[TTS] Calling gateway speech API", { target, model, voice });

    const fetchResult = await fetchTtsWithRetry({
      fetchImpl,
      url:
        target === "openRouter"
          ? "https://openrouter.ai/api/v1/audio/speech"
          : "https://api.nano-gpt.com/api/v1/audio/speech",
      init: {
        method: "POST",
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          input: text,
          instructions,
          voice,
          response_format:
            output.format ??
            (target === "openRouter" ||
            model === "microsoft/mai-voice-2.1" ||
            model === "inworld-tts-1.5-max"
              ? "mp3"
              : undefined),
          speed: target === "nanoGPT" ? output.speed : undefined,
          // Stateless voice cloning (OpenRouter): clip, then its transcript.
          input_references: reference
            ? [
                {
                  type: "input_audio",
                  input_audio: { data: reference.referenceAudio },
                },
                ...(reference.transcript
                  ? [{ type: "text", text: reference.transcript }]
                  : []),
              ]
            : undefined,
        }),
      },
      logger,
      providerLabel: label,
      context: {
        target,
        model,
        voice: voice ?? null,
        inputChars: text.length,
        clonedVoice: reference !== undefined,
      },
    });

    if (!fetchResult.ok) {
      logger.error("[TTS] Gateway speech API network error", {
        provider: label,
        providerFailureClass: /timed? ?out|timeout/i.test(
          fetchResult.errorMessage,
        )
          ? "upstream-timeout"
          : "upstream-network",
        target,
        error: fetchResult.errorMessage,
        model,
        voice,
        format: output.format ?? "default",
        speed: output.speed ?? null,
        inputChars: text.length,
        attempts: fetchResult.attempts,
      });
      return fetchResult.retryable
        ? unavailableTtsProvider(t)
        : fail({
            message: t("post.errors.conversionFailed", {
              error: fetchResult.errorMessage,
            }),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
    }

    const { response } = fetchResult;
    if (!response.ok) {
      const errorText = await response.text();
      const { providerRequestId, providerEdgeRay, ...rejection } =
        await describeTtsProviderRejection(response.headers, errorText);
      logger.error("[TTS] Gateway speech API error", {
        provider: label,
        providerFailureClass: ttsProviderHttpFailureClass(
          response.status,
          rejection.providerErrorCode,
        ),
        target,
        status: response.status,
        ...rejection,
        model,
        voice,
        format: output.format ?? "default",
        speed: output.speed ?? null,
        attempts: fetchResult.attempts,
        ttsRequestEvidence: {
          providerRequestId,
          providerEdgeRay,
          inputChars: text.length,
        },
      });
      return formatTtsProviderFailure({
        providerLabel: label,
        status: response.status,
        headers: response.headers,
        rawBody: errorText,
        t,
      });
    }

    const upstreamContentType = response.headers.get("content-type");
    const mimeType = upstreamContentType?.split(";")[0]?.trim().toLowerCase();
    const isAudio = mimeType?.startsWith("audio/");
    if (
      mimeType &&
      !isAudio &&
      mimeType !== "application/octet-stream" &&
      mimeType !== "binary/octet-stream"
    ) {
      const errorText =
        mimeType === "application/json" || mimeType.endsWith("+json")
          ? await response.text()
          : "";
      if (!errorText) {
        await response.body?.cancel();
      }
      logger.error("[TTS] Gateway returned a non-audio response", {
        provider: label,
        target,
        model,
        voice,
        mimeType,
        ttsRequestEvidence: {
          providerRequestId: extractHeaderRequestId(response.headers),
          inputChars: text.length,
        },
      });
      return errorText
        ? formatTtsProviderFailure({
            providerLabel: label,
            status: response.status,
            headers: response.headers,
            rawBody: errorText,
            t,
          })
        : fail({
            message: t("post.errors.noAudioUrl"),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
    }
    const audioBuffer = await response.arrayBuffer();
    const contentType =
      isAudio && upstreamContentType
        ? upstreamContentType
        : output.format === "pcm"
          ? "audio/pcm"
          : "audio/mpeg";
    const base64Audio = Buffer.from(audioBuffer).toString("base64");
    const providerJobId = extractHeaderRequestId(response.headers, [
      "x-generation-id",
      "x-request-id",
      "request-id",
    ]);
    // eslint-disable-next-line i18next/no-literal-string
    return success({
      audioUrl: `data:${contentType};base64,${base64Audio}`,
      providerJobId,
    });
  }

  /**
   * Convert text to speech via Eden AI TTS (API v3, POST /v3/universal-ai).
   * providerModel = "<provider>/<model>:<voice>" (e.g. "openai/tts-1:nova").
   */
  private static async callEdenAITTS(
    text: string,
    providerModel: string,
    logger: EndpointLogger,
    t: TextToSpeechT,
    fetchImpl: TtsFetchImpl,
    callerSignal: AbortSignal,
    caller: SynthesisCaller,
  ): Promise<TtsProviderResult<TtsProviderAudio>> {
    if (!agentEnv.EDEN_AI_API_KEY) {
      const { envKey, url, label } = PROVIDER_SETUP_INSTRUCTIONS.edenAiTts;
      return fail({
        message: t("post.errors.notConfigured", { label, envKey, url }),
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
    }

    const { model, voice } = parseEdenAiTtsProviderModel(providerModel);
    logger.debug("[TTS] Calling Eden AI TTS API", { model, voice });

    const { label: edenLabel } = PROVIDER_SETUP_INSTRUCTIONS.edenAiTts;
    const fetchResult = await fetchTtsWithRetry({
      fetchImpl,
      url: EDEN_AI_URLS.universalAi,
      init: {
        method: "POST",
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          Authorization: `Bearer ${agentEnv.EDEN_AI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model, input: { text, voice } }),
      },
      logger,
      providerLabel: edenLabel,
      context: { model, voice, inputChars: text.length },
    });

    if (!fetchResult.ok) {
      const callerAborted = callerSignal.aborted;
      const streamAbortSource =
        caller.kind === "streaming" && callerAborted
          ? ([
              { source: "turn", signal: caller.turnSignal },
              { source: "audio", signal: caller.audioSignal },
            ].find(
              ({ signal }) =>
                signal.aborted && signal.reason === callerSignal.reason,
            )?.source ?? null)
          : null;
      logger.error("[TTS] Eden AI TTS API network error", {
        provider: edenLabel,
        providerFailureClass: callerAborted
          ? "caller-cancelled"
          : /timed? ?out|timeout/i.test(fetchResult.errorMessage)
            ? "upstream-timeout"
            : "upstream-network",
        error: fetchResult.errorMessage,
        model,
        attempts: fetchResult.attempts,
        ttsRequestEvidence: {
          ...fetchResult.networkEvidence,
          abortSource: callerAborted ? "caller" : null,
          callerKind: caller.kind,
          ...(caller.kind === "streaming"
            ? {
                chunkIndex: caller.chunkIndex,
                streamAbortSource,
              }
            : {
                hasHttpRequest: caller.hasHttpRequest,
                hasToolCall: caller.hasToolCall,
              }),
        },
      });
      return fetchResult.retryable
        ? unavailableTtsProvider(t)
        : fail({
            message: t("post.errors.conversionFailed", {
              error: fetchResult.errorMessage,
            }),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
    }

    const { response } = fetchResult;
    if (!response.ok) {
      const errorText = await response.text();
      const rejection = await describeTtsProviderRejection(
        response.headers,
        errorText,
      );
      logger.error("[TTS] Eden AI TTS API error", {
        provider: edenLabel,
        providerFailureClass: ttsProviderHttpFailureClass(
          response.status,
          rejection.providerErrorCode,
        ),
        status: response.status,
        ttsRequestEvidence: rejection,
        model,
        attempts: fetchResult.attempts,
      });
      return formatTtsProviderFailure({
        providerLabel: edenLabel,
        status: response.status,
        headers: response.headers,
        rawBody: errorText,
        t,
      });
    }

    const parsed = edenAiTtsResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      logger.error("[TTS] Unexpected Eden AI TTS response", {
        model,
        error: parsed.error.message,
      });
      return fail({
        message: t("post.errors.providerError", {
          error: parsed.error.message,
        }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    const result = parsed.data;

    if (result.status !== "success") {
      const errorMessage =
        edenAiErrorMessage(result.error) ?? "Unknown provider error";
      logger.error("[TTS] Eden AI provider error", {
        model,
        status: result.status,
        error: errorMessage,
      });
      return isTtsAvailabilityRejection(errorMessage)
        ? unavailableTtsProvider(t)
        : fail({
            message: t("post.errors.providerError", { error: errorMessage }),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
    }

    const audioResourceUrl = result.output?.audio_resource_url;
    if (!audioResourceUrl) {
      logger.error("[TTS] No audio URL in Eden AI response", { model });
      return fail({
        message: t("post.errors.noAudioUrl"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }

    const audioResult = await TtsSynthesis.fetchAndConvertAudio(
      audioResourceUrl,
      logger,
      t,
      fetchImpl,
    );
    if (!audioResult.success) {
      return audioResult;
    }
    const providerJobId =
      normalizeProviderJobId(result.public_id ?? result.id) ??
      extractHeaderRequestId(response.headers);
    // Eden AI reports what it charged us; billing prefers it over the list rate.
    return success({
      audioUrl: audioResult.data,
      providerCostUsd: parseEdenAiCost(result.cost),
      providerJobId,
    });
  }

  /**
   * Convert text to speech via ElevenLabs API
   * providerModel = "<model_id>:<voice_id>" (e.g. "eleven_v4:21m00Tcm4TlvDq8ikWAM")
   */
  private static async callElevenLabsTTS(
    text: string,
    providerModel: string,
    languageCode: string | undefined,
    logger: EndpointLogger,
    t: TextToSpeechT,
    fetchImpl: TtsFetchImpl,
    output: TtsOutputOptions,
  ): Promise<TtsProviderResult<TtsProviderAudio>> {
    if (!agentEnv.ELEVENLABS_API_KEY) {
      const { envKey, url, label } = PROVIDER_SETUP_INSTRUCTIONS.elevenlabs;
      return fail({
        message: t("post.errors.notConfigured", { label, envKey, url }),
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
    }

    const { modelId, voiceId } = parseElevenLabsProviderModel(providerModel);
    logger.debug("[TTS] Calling ElevenLabs TTS API", { modelId, voiceId });

    const outputFormat = output.format
      ? ELEVENLABS_OUTPUT_FORMAT[output.format]
      : undefined;
    const query = outputFormat ? `?output_format=${outputFormat}` : "";
    const { label: elevenLabel } = PROVIDER_SETUP_INSTRUCTIONS.elevenlabs;
    const fetchResult = await fetchTtsWithRetry({
      fetchImpl,
      url: `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}${query}`,
      init: {
        method: "POST",
        headers: {
          // eslint-disable-next-line i18next/no-literal-string
          "xi-api-key": agentEnv.ELEVENLABS_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          language_code: languageCode,
          ...(output.speed === undefined
            ? {}
            : {
                voice_settings: {
                  speed: Math.min(1.2, Math.max(0.7, output.speed)),
                },
              }),
        }),
      },
      logger,
      providerLabel: elevenLabel,
      context: { modelId, voiceId, inputChars: text.length },
    });

    if (!fetchResult.ok) {
      logger.error("[TTS] ElevenLabs TTS API network error", {
        error: fetchResult.errorMessage,
        modelId,
        voiceId,
        attempts: fetchResult.attempts,
      });
      return fetchResult.retryable
        ? unavailableTtsProvider(t)
        : fail({
            message: t("post.errors.conversionFailed", {
              error: fetchResult.errorMessage,
            }),
            errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
          });
    }

    const { response } = fetchResult;
    if (!response.ok) {
      const errorText = await response.text();
      logger.error("[TTS] ElevenLabs TTS API error", {
        status: response.status,
        error: errorText,
        attempts: fetchResult.attempts,
      });
      return formatTtsProviderFailure({
        providerLabel: elevenLabel,
        status: response.status,
        headers: response.headers,
        rawBody: errorText,
        t,
      });
    }

    const audioBuffer = await response.arrayBuffer();
    const contentType = response.headers.get("content-type") || "audio/mpeg";
    const base64Audio = Buffer.from(audioBuffer).toString("base64");
    const providerJobId = extractHeaderRequestId(response.headers, [
      "history-item-id",
      "request-id",
      "x-request-id",
    ]);
    // eslint-disable-next-line i18next/no-literal-string
    return success({
      audioUrl: `data:${contentType};base64,${base64Audio}`,
      providerJobId,
    });
  }
}
