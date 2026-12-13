/**
 * Tracking Pixel Repository
 * Handles pixel tracking requests and engagement recording
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { parseError } from "next-vibe/core/utils/parse-error";
import { scopedTranslation as leadsScopedTranslation } from "next-vibe/identity/lead/i18n";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { NextRequest } from "next-vibe/ui/lib/request";
import { z } from "zod";

import { LeadTrackingRepository } from "../repository";

/**
 * Repository for handling tracking pixel requests
 */
export class PixelTrackingRepository {
  private static readonly pixelTrackingRequestSchema = z.object({
    leadId: z.uuid(),
    campaignId: z.uuid().optional(),
    t: z.string().optional(), // Timestamp parameter to prevent caching
  });
  /**
   * Handle pixel tracking request
   * Returns a 1x1 transparent GIF and records engagement asynchronously
   */
  static handlePixelRequest(
    request: NextRequest,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Response {
    try {
      const { searchParams } = new URL(request.url);

      // Validate tracking parameters
      const validationResult =
        PixelTrackingRepository.validateTrackingParams(searchParams);

      // Always return pixel first to avoid broken images, even on errors
      const pixelResponse =
        LeadTrackingRepository.createTrackingPixelResponse();

      if (!validationResult.success || !validationResult.data?.leadId) {
        logger.warn("tracking.pixel.request.invalid", {
          error: validationResult.success
            ? "Missing leadId"
            : validationResult.error,
          searchParams: Object.fromEntries(searchParams),
          ip: PixelTrackingRepository.getClientIp(request),
        });
        return pixelResponse;
      }

      const { leadId: trackedLeadId, campaignId } = validationResult.data;
      const clientIp = PixelTrackingRepository.getClientIp(request);

      // Basic rate limiting check - log suspicious activity
      if (clientIp === "unknown") {
        logger.warn("tracking.pixel.request.unknown.ip", {
          leadId: trackedLeadId,
          campaignId,
        });
      }

      const clientInfo = LeadTrackingRepository.extractClientInfo(request);

      // Record engagement asynchronously to avoid blocking pixel response
      // This ensures the pixel loads quickly even if database is slow
      setImmediate(() => {
        void (async (): Promise<void> => {
          try {
            const leadsT = leadsScopedTranslation.scopedT(locale).t;
            const result = await LeadTrackingRepository.handleTrackingPixel(
              trackedLeadId,
              campaignId,
              clientInfo,
              logger,
              leadsT,
            );

            if (result.success) {
              logger.info("tracking.pixel.engagement.recorded", {
                leadId: trackedLeadId,
                campaignId,
                clientIp,
                engagementRecorded: result.data.engagementRecorded,
              });
            } else {
              logger.error("tracking.pixel.engagement.failed", {
                leadId: trackedLeadId,
                campaignId,
                error: result.message,
                clientIp,
              });
            }
          } catch (error) {
            logger.error("tracking.pixel.engagement.error", {
              error: parseError(error),
              leadId: trackedLeadId,
              campaignId,
              clientIp,
            });
          }
        })();
      });

      logger.info("tracking.pixel.served", {
        leadId: trackedLeadId,
        campaignId,
        userAgent: clientInfo.userAgent,
        clientIp,
      });

      return pixelResponse;
    } catch (error) {
      logger.error("tracking.pixel.serve.error", parseError(error));
      return LeadTrackingRepository.createTrackingPixelResponse(); // Always return pixel to avoid broken images
    }
  }

  /**
   * Validate tracking parameters from URL search params
   */
  private static validateTrackingParams(searchParams: URLSearchParams): {
    success: boolean;
    data?: z.infer<typeof PixelTrackingRepository.pixelTrackingRequestSchema>;
    error?: string;
  } {
    try {
      const params = {
        leadId: searchParams.get("leadId"),
        campaignId: searchParams.get("campaignId") || undefined,
        t: searchParams.get("t") || undefined,
      };

      // Filter out null values
      const filteredParams = Object.fromEntries(
        Object.entries(params).filter(([, value]) => value !== null),
      );

      const result =
        PixelTrackingRepository.pixelTrackingRequestSchema.safeParse(
          filteredParams,
        );

      if (!result.success) {
        // Use Zod's built-in error formatting
        const fallbackError = "validation.failed"; // Avoid i18next literal string
        return {
          success: false,
          error: result.error.message || fallbackError,
        };
      }

      return {
        success: true,
        data: result.data,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Extract client IP address from request headers
   */
  private static getClientIp(request: NextRequest): string {
    return (
      request.headers.get("x-forwarded-for") ||
      request.headers.get("x-real-ip") ||
      "unknown"
    );
  }
}
