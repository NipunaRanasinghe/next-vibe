/**
 * Desktop ListMonitors Repository
 * Enumerates connected monitors via kscreen-doctor or xrandr.
 */

import "server-only";

import type { ResponseType } from "next-vibe/core/route/response.schema";
import { success } from "next-vibe/core/route/response.schema";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { DesktopT } from "../i18n";
import { checkPlatformSupported, listMonitors } from "../shared/repository";
import type { DesktopListMonitorsResponseOutput } from "./definition";

export class DesktopListMonitorsRepository {
  static async listMonitors(
    t: DesktopT,
    logger: EndpointLogger,
  ): Promise<ResponseType<DesktopListMonitorsResponseOutput>> {
    const platformErr = checkPlatformSupported(t);
    if (platformErr) {
      return platformErr;
    }

    const executionId = `exec_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const monitors = await listMonitors(logger);

    return success({
      success: true,
      monitors,
      executionId,
    });
  }
}
