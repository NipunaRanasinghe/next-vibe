import "server-only";

import { and, eq } from "drizzle-orm";

import { BEARER_LEAD_ID_SEPARATOR } from "@/env/constants";

import type { ToolExecutionContext } from "../../../core/execution-context";
import { parseError } from "../../../core/utils/parse-error";
import { db } from "../../../database";
import type { JwtPayloadType } from "../../../identity/auth/types";
import type { EndpointLogger } from "../../../logger/types";
import { remoteConnections } from "../../../remote-connection/db";
import {
  REMOTE_ORIGIN_INSTANCE_HEADER,
  REMOTE_TOOL_CONFIRMED_HEADER,
} from "../../constants";

/**
 * Carry audit metadata (and the caller's confirmation) from an authenticated
 * remote HTTP call into the target handler.
 */
export async function withDirectDispatchContext(
  context: ToolExecutionContext,
  headers: Headers | undefined,
  user: JwtPayloadType,
  logger: EndpointLogger,
): Promise<ToolExecutionContext> {
  const authorization = headers?.get("authorization");
  if (
    user.isPublic ||
    !authorization?.startsWith("Bearer ") ||
    authorization.indexOf(BEARER_LEAD_ID_SEPARATOR) <= "Bearer ".length
  ) {
    return context;
  }
  // The caller cleared the target's confirmation gate on its side (approved
  // AI call or CLI --yes). An HTTP call has no confirmation UI here, so the
  // gate would otherwise park it as waiting_for_confirmation for good.
  const remoteContext: ToolExecutionContext = {
    ...context,
    remoteHttpDispatch: true,
    ...(headers?.get(REMOTE_TOOL_CONFIRMED_HEADER) === "1"
      ? { isConfirmedReExecution: true }
      : {}),
  };
  const originHeader = headers?.get(REMOTE_ORIGIN_INSTANCE_HEADER);
  if (!originHeader) {
    return remoteContext;
  }

  let origin: string;
  try {
    origin = decodeURIComponent(originHeader);
  } catch (error) {
    logger.debug("[RouteExecute] Malformed remote caller label", {
      error: parseError(error).message,
    });
    return remoteContext;
  }
  const connection = await resolveDispatchConnection(user.id, origin, logger);
  return {
    ...remoteContext,
    remoteOriginInstanceId: connection?.instanceId,
    remoteConnectionId: connection?.id,
  };
}

/** Resolve the claimed origin only within the authenticated account's peers. */
export async function resolveDispatchConnection(
  userId: string,
  instanceId: string,
  logger: EndpointLogger,
): Promise<{ id: string; instanceId: string } | undefined> {
  try {
    const [connection] = await db
      .select({
        id: remoteConnections.id,
        instanceId: remoteConnections.instanceId,
      })
      .from(remoteConnections)
      .where(
        and(
          eq(remoteConnections.userId, userId),
          eq(remoteConnections.instanceId, instanceId),
          eq(remoteConnections.isActive, true),
        ),
      )
      .limit(1);
    return connection;
  } catch (error) {
    logger.warn("[RouteExecute] Remote caller connection lookup failed", {
      error: parseError(error).message,
    });
    return undefined;
  }
}
