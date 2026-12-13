import { describe, expect, it, spyOn } from "bun:test";
import { makeHeadlessContext } from "next-vibe/core/execution-context";

import { BEARER_LEAD_ID_SEPARATOR } from "@/env/constants";

import { defaultLocale } from "../../../core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type InferenceAccessRefusal,
} from "../../../core/route/response.schema";
import { createEndpointLogger } from "../../../logger/server";
import { scopedTranslation } from "../../../platforms/ai/i18n";
import type { ResolvedRelayContext } from "../../../realtime/core/relay-context";
import { RemoteEventBridgeRepository } from "../../../realtime/remote-event-bridge/repository";
import { RemoteConnectionRepository } from "../../../remote-connection/repository";
import {
  REMOTE_ORIGIN_INSTANCE_HEADER,
  REMOTE_TOOL_CONFIRMED_HEADER,
} from "../../constants";
import { ExecuteToolGuards } from "../guards";
import * as runEndpointRemoteModule from "../run-endpoint-remote";
import { callToolDirect } from "./direct";
import { withDirectDispatchContext } from "./direct-context";

describe("callToolDirect session rejection", () => {
  it("preserves a structured remote inference refusal", async () => {
    const inferenceAccess: InferenceAccessRefusal = {
      reason: "id_check_required",
      remainingCredits: 48.5,
      unlocksAt: null,
      verificationUrl: "https://peer.example.com/de-DE/user/api-keys?verify=1",
    };
    const body = {
      success: false,
      message: "Synthetic refusal",
      errorType: ErrorResponseTypes.PAYMENT_REQUIRED,
      inferenceAccess,
    };
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json(body, { status: 402 }),
    );
    try {
      const { t } = scopedTranslation.scopedT(defaultLocale);
      const result = await callToolDirect({
        instanceId: "peer-a",
        originInstanceId: undefined,
        remoteUrl: "https://peer.example.com",
        token: "fixture-token",
        leadId: "lead-1",
        toolName: "ai-stream",
        input: {},
        locale: defaultLocale,
        logger: createEndpointLogger(false, defaultLocale),
        t,
        confirmed: false,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorType).toEqual(ErrorResponseTypes.PAYMENT_REQUIRED);
        expect(result.inferenceAccess).toEqual(inferenceAccess);
        expect(body.message).toBe(result.message);
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("deactivates the connection once when a peer rejects a stale bearer with 403 User public", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          message:
            "User public lacks required roles: Customer, Partner Admin, Partner Employee, Admin (has: Public)",
          errorType: { errorKey: "errorTypes.forbidden", errorCode: 403 },
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    const markSpy = spyOn(
      RemoteConnectionRepository,
      "markSessionRejected",
    ).mockResolvedValueOnce(true);
    const logger = createEndpointLogger(false, defaultLocale);
    const warnSpy = spyOn(logger, "warn").mockImplementation(() => undefined);
    const debugSpy = spyOn(logger, "debug").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT(defaultLocale);

    try {
      const first = await callToolDirect({
        connectionId: "conn-1",
        instanceId: "peer-a",
        originInstanceId: "origin-peer",
        remoteUrl: "https://peer.example.com",
        token: "expired-token",
        leadId: "lead-1",
        toolName: "remote-event-bridge",
        input: {},
        locale: defaultLocale,
        logger,
        t,
        confirmed: false,
      });

      expect(first.success).toBe(false);
      if (!first.success) {
        expect(first.errorType).toBe(ErrorResponseTypes.UNAUTHORIZED);
      }
      expect(markSpy).toHaveBeenCalledTimes(1);
      expect(markSpy).toHaveBeenCalledWith({
        id: "conn-1",
        remoteUrl: "https://peer.example.com",
        token: "expired-token",
        leadId: "lead-1",
      });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toBe(
        "[RouteExecute] Remote session rejected; connection marked inactive",
      );

      // A concurrent in-flight call seeing the same stale token after the
      // first already marked it inactive logs at debug, not warn.
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            message:
              "User public lacks required roles: Customer, Partner Admin, Partner Employee, Admin (has: Public)",
            errorType: { errorKey: "errorTypes.forbidden", errorCode: 403 },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
      markSpy.mockResolvedValueOnce(false);
      const second = await callToolDirect({
        connectionId: "conn-1",
        instanceId: "peer-a",
        originInstanceId: "origin-peer",
        remoteUrl: "https://peer.example.com",
        token: "expired-token",
        leadId: "lead-1",
        toolName: "remote-event-bridge",
        input: {},
        locale: defaultLocale,
        logger,
        t,
        confirmed: false,
      });

      expect(second.success).toBe(false);
      if (!second.success) {
        expect(second.errorType).toBe(ErrorResponseTypes.UNAUTHORIZED);
      }
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(debugSpy).toHaveBeenCalledWith(
        "[RouteExecute] Remote session already marked inactive",
        expect.objectContaining({ instanceId: "peer-a", status: 403 }),
      );
    } finally {
      fetchSpy.mockRestore();
      markSpy.mockRestore();
      warnSpy.mockRestore();
      debugSpy.mockRestore();
    }
  });

  it("keeps authenticated 403 permission denials active and logs callToolDirect HTTP error", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          message: "Read-only connection forbids writes",
          errorType: { errorKey: "errorTypes.forbidden", errorCode: 403 },
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    const markSpy = spyOn(
      RemoteConnectionRepository,
      "markSessionRejected",
    ).mockResolvedValue(true);
    const logger = createEndpointLogger(false, defaultLocale);
    const warnSpy = spyOn(logger, "warn").mockImplementation(() => undefined);
    const { t } = scopedTranslation.scopedT(defaultLocale);

    try {
      const result = await callToolDirect({
        connectionId: "conn-2",
        instanceId: "peer-b",
        originInstanceId: "origin-peer",
        remoteUrl: "https://peer.example.com",
        token: "valid-token",
        leadId: "lead-2",
        toolName: "cortex-write",
        input: {},
        locale: defaultLocale,
        logger,
        t,
        confirmed: false,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorType).toBe(
          ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        );
      }
      expect(markSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        "[RouteExecute] callToolDirect HTTP error",
        expect.objectContaining({ instanceId: "peer-b", status: 403 }),
      );
    } finally {
      fetchSpy.mockRestore();
      markSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("stops dispatching further direct-http bridge events on a stream after session rejection", async () => {
    const logger = createEndpointLogger(false, defaultLocale);
    const { t } = scopedTranslation.scopedT(defaultLocale);
    const runRemoteSpy = spyOn(
      runEndpointRemoteModule,
      "runEndpointRemote",
    ).mockResolvedValue(
      fail({
        message: t("executeTool.post.errors.remoteFailed.title", {
          message: "rejected",
        }),
        errorType: ErrorResponseTypes.UNAUTHORIZED,
      }),
    );
    const recordSpy = spyOn(
      RemoteConnectionRepository,
      "recordTransportUse",
    ).mockResolvedValue(undefined);

    const resolvedRelayContext: ResolvedRelayContext = {
      originInstanceId: "origin-peer",
      connections: [
        {
          instanceId: "peer-stale",
          tokenLeadId: "lead-stale",
          remoteUserId: "remote-u1",
          isReverseEntry: false,
          transportMode: "direct-http",
          remoteTransportMode: "direct-http",
          syncScope: null,
        },
      ],
      rejectedInstances: new Set<string>(),
    };

    try {
      await RemoteEventBridgeRepository.pushRemoteEvent({
        userId: "user-1",
        logger,
        envelope: {
          endpointPath: ["vibe", "agent", "chat", "threads"],
          endpointMethod: "POST",
          eventName: "thread-updated",
          responseData: { id: "thread-1" },
          requestData: {},
          urlPathParams: {},
          payload: {},
        },
        resolvedRelayContext,
      });
      const deadline = Date.now() + 2_000;
      while (!resolvedRelayContext.rejectedInstances?.has("peer-stale") && Date.now() < deadline) {
        await Bun.sleep(10);
      }

      expect(runRemoteSpy).toHaveBeenCalledTimes(1);
      expect(recordSpy).not.toHaveBeenCalled();
      expect(resolvedRelayContext.rejectedInstances?.has("peer-stale")).toBe(
        true,
      );

      await RemoteEventBridgeRepository.pushRemoteEvent({
        userId: "user-1",
        logger,
        envelope: {
          endpointPath: ["vibe", "agent", "chat", "threads"],
          endpointMethod: "POST",
          eventName: "thread-updated",
          responseData: { id: "thread-2" },
          requestData: {},
          urlPathParams: {},
          payload: {},
        },
        resolvedRelayContext,
      });
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 10);
      });

      expect(runRemoteSpy).toHaveBeenCalledTimes(1);
    } finally {
      runRemoteSpy.mockRestore();
      recordSpy.mockRestore();
    }
  });
});

const sentHeaders = async (confirmed: boolean): Promise<Headers> => {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({ success: true, data: { result: { ok: true } } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
  const logger = createEndpointLogger(false, defaultLocale);
  const { t } = scopedTranslation.scopedT(defaultLocale);
  try {
    await callToolDirect({
      instanceId: "peer-c",
      originInstanceId: undefined,
      remoteUrl: "https://peer.example.com",
      token: "valid-token",
      leadId: "lead-3",
      toolName: "support-ticket-admin-reply",
      input: { ticketId: "T-1", body: "hello" },
      locale: defaultLocale,
      logger,
      t,
      confirmed,
    });
    const init = fetchSpy.mock.calls[0]?.[1];
    return new Headers(init?.headers);
  } finally {
    fetchSpy.mockRestore();
  }
};

describe("callToolDirect confirmation", () => {
  it("carries the caller's approval only when the caller cleared its gate", async () => {
    expect((await sentHeaders(true)).get(REMOTE_TOOL_CONFIRMED_HEADER)).toBe(
      "1",
    );
    expect((await sentHeaders(false)).has(REMOTE_TOOL_CONFIRMED_HEADER)).toBe(
      false,
    );
  });
});

describe("withDirectDispatchContext confirmation", () => {
  const logger = createEndpointLogger(false, defaultLocale);
  const user = {
    id: "14000000-0000-4000-8000-000000000001",
    leadId: "14000000-0000-4000-8000-000000000002",
    isPublic: false as const,
    roles: [],
  };
  // The peer's HTTP execute-tool context: a live request, NOT headless, so
  // the requiresConfirmation gate applies to it.
  const httpContext = {
    ...makeHeadlessContext(undefined, undefined, "UTC"),
    headless: undefined,
  };
  const bearer = `Bearer peer-token${BEARER_LEAD_ID_SEPARATOR}${user.leadId}`;
  const gateFires = (
    toolExecutionContext: Awaited<ReturnType<typeof withDirectDispatchContext>>,
  ): Promise<boolean> =>
    ExecuteToolGuards.isConfirmationRequired({
      toolName: "support-ticket-admin-reply",
      data: { callbackMode: null },
      toolExecutionContext,
      logger,
    });

  it("lets a remote call the caller already approved run instead of parking it", async () => {
    const approved = await withDirectDispatchContext(
      httpContext,
      new Headers({
        authorization: bearer,
        [REMOTE_TOOL_CONFIRMED_HEADER]: "1",
      }),
      user,
      logger,
    );
    expect(approved.isConfirmedReExecution).toBe(true);
    expect(await gateFires(approved)).toBe(false);
  });

  it("keeps the gate for a remote call without the caller's approval", async () => {
    const unapproved = await withDirectDispatchContext(
      httpContext,
      new Headers({ authorization: bearer }),
      user,
      logger,
    );
    expect(unapproved.isConfirmedReExecution).toBeUndefined();
    expect(await gateFires(unapproved)).toBe(true);
  });

  it("ignores the approval header on a call that is not an authenticated remote dispatch", async () => {
    const plain = await withDirectDispatchContext(
      httpContext,
      new Headers({
        [REMOTE_TOOL_CONFIRMED_HEADER]: "1",
        [REMOTE_ORIGIN_INSTANCE_HEADER]: "hermes",
      }),
      user,
      logger,
    );
    expect(plain.isConfirmedReExecution).toBeUndefined();
    expect(await gateFires(plain)).toBe(true);
  });
});
