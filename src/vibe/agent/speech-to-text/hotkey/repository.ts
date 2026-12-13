/**
 * Speech-to-Text Hotkey Repository
 * Handles hotkey-triggered speech-to-text with automatic insertion
 */

/// <reference types="bun-types" />

import "server-only";

import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { SpeechToTextT } from "../i18n";
import { SpeechToTextRepository } from "../repository";
import { createAdapters } from "./adapters/factory";
import type {
  SttHotkeyPostRequestOutput,
  SttHotkeyPostResponseOutput,
} from "./definition";
import { HotkeyAction, RecordingStatus } from "./enum";
import { createSession, type SpeechHotkeySession } from "./session";
import { checkPlatformDependencies, platformDetector } from "./utils/platform";

/**
 * Speech-to-Text Hotkey Repository
 */
export class SttHotkeyRepository {
  /**
   * Session store (in-memory for now, could be Redis in production)
   */
  private static readonly sessions = new Map<string, SpeechHotkeySession>();

  /**
   * Get session key for user
   */
  private static getSessionKey(user: JwtPayloadType): string {
    const userId = user.isPublic ? user.leadId : user.id;
    return `stt_hotkey_${userId}`;
  }

  /**
   * Handle hotkey action
   */
  static async handleHotkeyAction(
    data: SttHotkeyPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: SpeechToTextT,
  ): Promise<ResponseType<SttHotkeyPostResponseOutput>> {
    logger.debug("Handling hotkey action", {
      action: data.action,
      userId: user.isPublic ? user.leadId : user.id,
    });

    try {
      // Check platform dependencies
      const platform = platformDetector.detect();
      const deps = await checkPlatformDependencies(platform);

      if (!deps.available) {
        logger.error("Platform dependencies not available", {
          platform,
          missing: deps.missing.join(", "),
        });
        return fail({
          message: t("hotkey.post.errors.dependenciesMissing", {
            missing: deps.missing.join(", "),
            recommendations: deps.recommendations.join("; "),
          }),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      // Get or create session
      const sessionKey = SttHotkeyRepository.getSessionKey(user);
      let session = SttHotkeyRepository.sessions.get(sessionKey);

      if (!session) {
        session = await SttHotkeyRepository.createNewSession(
          data,
          user,
          locale,
          logger,
        );
        SttHotkeyRepository.sessions.set(sessionKey, session);
      }

      // Handle action
      switch (data.action) {
        case HotkeyAction.START:
          return await SttHotkeyRepository.handleStart(session, logger, t);

        case HotkeyAction.STOP:
          return await SttHotkeyRepository.handleStop(session, logger, t);

        case HotkeyAction.TOGGLE:
          return await SttHotkeyRepository.handleToggle(session, logger, t);

        case HotkeyAction.STATUS:
          return SttHotkeyRepository.handleStatus(session, logger);

        default:
          // No action provided - should not happen from CLI daemon mode
          return fail({
            message: t("hotkey.post.errors.noActionProvided"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
      }
    } catch (error) {
      // Enhanced error logging to debug the "unknown error" issue
      const errorDetails: Record<
        string,
        string | number | boolean | null | undefined
      > = {
        action: data.action || "none",
        errorType: typeof error,
        errorName: error instanceof Error ? error.name : "unknown",
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : undefined,
      };

      // Log full error object for debugging
      if (error && typeof error === "object") {
        try {
          errorDetails.errorJson = JSON.stringify(error);
        } catch {
          errorDetails.errorJson = "Could not serialize error";
        }
      }

      logger.error("Failed to handle hotkey action", errorDetails);

      const errorMessage = parseError(error).message;

      return fail({
        message: t("hotkey.post.errors.actionFailed", { error: errorMessage }),
        errorType: ErrorResponseTypes.UNKNOWN_ERROR,
      });
    }
  }

  /**
   * Create new session
   */
  private static async createNewSession(
    data: SttHotkeyPostRequestOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<SpeechHotkeySession> {
    logger.debug("Creating new STT hotkey session");

    // Create adapters for current platform
    const { recorder, typer } = createAdapters();

    // Create STT function that wraps the existing repository
    const sttFunction = async (audioPath: string): Promise<string> => {
      logger.debug("Transcribing audio", { audioPath });

      // Read audio file
      const file = Bun.file(audioPath);
      const arrayBuffer = await file.arrayBuffer();
      const blob = new Blob([arrayBuffer], { type: "audio/wav" });
      const audioFile = new File([blob], "recording.wav", {
        type: "audio/wav",
      });

      const result = await SpeechToTextRepository.transcribeAudio(
        [audioFile],
        user,
        locale,
        logger,
        null,
        rootlessToolExecutionContext(),
      );

      if (!result.success) {
        logger.error("Transcription failed in STT hotkey", {
          error: result.message,
        });
        return "";
      }

      return result.data.response.text;
    };

    // Create session
    return createSession({
      recorder,
      typer,
      stt: sttFunction,
      insertPrefix: data.insertPrefix,
      insertSuffix: data.insertSuffix,
      autoCleanup: true,
    });
  }

  /**
   * Handle START action
   */
  private static async handleStart(
    session: SpeechHotkeySession,
    logger: EndpointLogger,
    t: SpeechToTextT,
  ): Promise<ResponseType<SttHotkeyPostResponseOutput>> {
    if (session.isRecording) {
      logger.warn("Recording already in progress");
      return fail({
        message: t("hotkey.post.errors.alreadyRecording"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }

    await session.start();
    logger.debug("Recording started");

    return success({
      response: {
        success: true,
        status: RecordingStatus.RECORDING,
        message: "Recording started",
      },
    });
  }

  /**
   * Handle STOP action
   */
  private static async handleStop(
    session: SpeechHotkeySession,
    logger: EndpointLogger,
    t: SpeechToTextT,
  ): Promise<ResponseType<SttHotkeyPostResponseOutput>> {
    if (!session.isRecording) {
      logger.warn("No recording in progress");
      return fail({
        message: t("hotkey.post.errors.notRecording"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }

    const startTime = session.currentState.recordingStartedAt || Date.now();
    const text = await session.stopAndInsert();
    const duration = Date.now() - startTime;

    // No charge here: the transcription inside stopAndInsert() already
    // billed the selected model's rate (SpeechToTextRepository.transcribeAudio).
    logger.debug("Recording stopped and text inserted", {
      textLength: text.length,
      duration,
    });

    return success({
      response: {
        success: true,
        status: RecordingStatus.COMPLETED,
        message: "Text inserted successfully",
        text,
        recordingDuration: duration,
      },
    });
  }

  /**
   * Handle TOGGLE action
   */
  private static async handleToggle(
    session: SpeechHotkeySession,
    logger: EndpointLogger,
    t: SpeechToTextT,
  ): Promise<ResponseType<SttHotkeyPostResponseOutput>> {
    if (session.isRecording) {
      return await SttHotkeyRepository.handleStop(session, logger, t);
    }
    return await SttHotkeyRepository.handleStart(session, logger, t);
  }

  /**
   * Handle STATUS action
   */
  private static handleStatus(
    session: SpeechHotkeySession,
    logger: EndpointLogger,
  ): ResponseType<SttHotkeyPostResponseOutput> {
    const state = session.currentState;
    logger.debug("Returning session status", { status: state.status });

    return success({
      response: {
        success: true,
        status: state.status,
        message: `Current status: ${state.status}`,
        text: state.lastTranscription || undefined,
        recordingDuration: state.recordingStartedAt
          ? Date.now() - state.recordingStartedAt
          : undefined,
      },
    });
  }
}
