/**
 * Browser Automation Shared Repository
 * Shared utilities for browser tool route handlers
 */

import type {
  ContentResponse,
  ResponseType,
} from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  isContentResponse,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { Platform } from "next-vibe/platforms/platforms";

import type { BrowserT } from "../i18n";
import { BrowserRepository } from "../repository";

export interface MCPContentBlock {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

interface BrowserToolResponse {
  success: boolean;
  result?: MCPContentBlock[];
  error?: string;
  executionId?: string;
}

/**
 * Explicit type for MCP argument values - no any or unknown
 */
type MCPArgValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[]
  | boolean[]
  | Record<string, string | number | boolean | undefined>
  | Array<Record<string, string | number | boolean>>;

interface MCPToolParams {
  toolName: string;
  args: Record<string, MCPArgValue>;
  instanceId?: string;
}

export class BrowserSharedRepository {
  /**
   * Filter undefined values from args object
   */
  static filterUndefinedArgs(
    args: Record<string, MCPArgValue | undefined>,
  ): Record<string, MCPArgValue> {
    const filtered: Record<string, MCPArgValue> = {};
    for (const [key, value] of Object.entries(args)) {
      if (value !== undefined) {
        filtered[key] = value;
      }
    }
    return filtered;
  }

  /**
   * Generic MCP tool executor that calls the main browser repository
   */
  static async executeMCPTool(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
    user?: JwtPayloadType,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    try {
      const requestData: {
        tool: string;
        arguments?: string;
        instanceId?: string;
      } = {
        tool: params.toolName,
        arguments: JSON.stringify(params.args),
        instanceId: params.instanceId,
      };

      const result = await BrowserRepository.executeTool(
        requestData,
        t,
        logger,
        platform,
        threadId,
        user,
      );

      if (isContentResponse(result)) {
        return result;
      }

      return result;
    } catch (error) {
      logger.error(`MCP tool execution failed: ${params.toolName}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      return fail({
        message: t("repository.mcp.tool.call.toolExecutionFailed", {
          toolName: params.toolName,
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  // ============================================================================
  // Type-Safe Wrapper Methods
  // All wrappers return Promise<ResponseType<T> | ContentResponse> because
  // tools that return images (e.g. take_screenshot without filePath) produce
  // a ContentResponse that must be propagated directly to the platform handler.
  // ============================================================================

  static executeClick(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeClosePage(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeDrag(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeFill(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeEmulate(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeEvaluateScript(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeFillForm(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeGetConsoleMessage(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeGetNetworkRequest(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executePressKey(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeResizePage(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeSelectPage(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeTakeScreenshot(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeTakeSnapshot(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeUploadFile(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }

  static executeWaitFor(
    params: MCPToolParams,
    t: BrowserT,
    logger: EndpointLogger,
    platform: Platform,
    threadId: string | undefined,
  ): Promise<ResponseType<BrowserToolResponse> | ContentResponse> {
    return BrowserSharedRepository.executeMCPTool(
      params,
      t,
      logger,
      platform,
      threadId,
    );
  }
}
