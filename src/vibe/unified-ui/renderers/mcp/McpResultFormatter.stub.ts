/**
 * MCP Result Formatter Stub
 *
 * This stub prevents Next.js from bundling the real McpResultFormatter
 * which has dependencies on ink and other Node-only packages.
 *
 * The real implementation is only used in MCP server contexts, not in Next.js routes.
 */

import type { CreateApiEndpointAny } from "../../../core/definition/endpoint-base";
import type { CountryLanguage } from "../../../core/i18n/core/config";
import type { InferJwtPayloadTypeFromRoles } from "../../../core/route/handler-roles";
import type { ResponseType } from "../../../core/route/response.schema";
import type { WidgetData } from "../../../core/utils/json";
import type { UserRoleValue } from "../../../identity/roles/enum";
import type { EndpointLogger } from "../../../logger/types";

type StubArg =
  | WidgetData
  | CreateApiEndpointAny
  | EndpointLogger
  | InferJwtPayloadTypeFromRoles<readonly UserRoleValue[]>
  | ResponseType<WidgetData>;

function consumeStubArgs(...args: StubArg[]): number {
  return args.length;
}

export class McpResultFormatter {
  static async formatSuccess(
    data: WidgetData,
    endpoint: CreateApiEndpointAny | null,
    locale: CountryLanguage,
    logger: EndpointLogger,
    user: InferJwtPayloadTypeFromRoles<readonly UserRoleValue[]>,
    requestInput?: Record<string, WidgetData>,
    innerEndpoint?: CreateApiEndpointAny | null,
  ): Promise<string> {
    consumeStubArgs(
      data,
      endpoint,
      locale,
      logger,
      user,
      requestInput,
      innerEndpoint,
    );
    // eslint-disable-next-line restricted/restricted-syntax
    throw new Error("McpResultFormatter.formatSuccess not implemented");
  }

  private static formatError(error: ResponseType<WidgetData>): string {
    consumeStubArgs(error);
    // eslint-disable-next-line restricted/restricted-syntax
    throw new Error("McpResultFormatter.formatError not implemented");
  }
}
