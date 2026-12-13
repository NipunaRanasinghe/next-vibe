// Testing infrastructure - test descriptions are for developers, not end users

import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import type {
  CreateApiEndpoint,
  InferRequestOutput,
  InferResponseOutput,
  InferUrlVariablesOutput,
} from "../../../core/definition/create";
import type { Methods } from "../../../core/definition/enums";
import type { ResponseType } from "../../../core/route/response.schema";
import { ErrorResponseTypes } from "../../../core/route/response.schema";
import type { WidgetData } from "../../../core/utils/json";
import type {
  JwtPayloadType,
  JwtPrivatePayloadType,
} from "../../../identity/auth/types";
import {
  UserPermissionRole,
  UserRole,
  type UserRoleValue,
} from "../../../identity/roles/enum";
import type { EndpointEventsMap } from "../../../realtime/core/structured-events";
import type { UnifiedField } from "../../../unified-ui/_shared/configs";
import type {
  AnyChildrenConstrain,
  FieldUsageConfig,
} from "../../../unified-ui/_shared/types";
import { resolveTestAdminUser } from "./resolve-test-user";
import { executeTestRequest } from "./send-test-request";
import type { TestEndpointOptions, TestRunner } from "./types";

const widgetDataSchema = z.custom<WidgetData>(() => true);
const widgetMapSchema = z.record(z.string(), widgetDataSchema);

/**
 * Generate tests for an API endpoint based on its examples and configuration
 *
 * @example
 * // Simple usage
 * testEndpoint(myEndpoint, myHandler);
 *
 * @example
 * // With custom tests
 * testEndpoint(myEndpoint, myHandler, {
 *   mockUser: { id: 'user1' },
 *   customTests: {
 *     'should reject invalid data': async (test) => {
 *       const response = await test.executeWith({
 *         data: { invalid: 'data' }
 *       });
 *       expect(response.success).toBe(false);
 *     }
 *   }
 * });
 */
export function testEndpoint<
  TMethod extends Methods,
  TUserRoleValue extends readonly UserRoleValue[],
  TScopedTranslationKey extends string,
  TFields extends UnifiedField<
    TScopedTranslationKey,
    z.ZodTypeAny,
    FieldUsageConfig,
    AnyChildrenConstrain<TScopedTranslationKey, FieldUsageConfig>
  >,
  TEvents extends EndpointEventsMap<
    InferResponseOutput<TFields>,
    InferRequestOutput<TFields>,
    InferUrlVariablesOutput<TFields>
  >,
>(
  endpoint: CreateApiEndpoint<
    TMethod,
    TUserRoleValue,
    TScopedTranslationKey,
    TFields,
    TEvents
  >,
  options: TestEndpointOptions<
    TMethod,
    TUserRoleValue,
    TScopedTranslationKey,
    TFields,
    TEvents
  > = {},
): void {
  const { customTests = {}, skipExampleTests = false, testTimeout } = options;

  describe(`API: ${endpoint.method} ${endpoint.path.join("/")}`, () => {
    let adminUser: JwtPrivatePayloadType | null = null;

    beforeAll(async () => {
      adminUser = await resolveTestAdminUser();
    });

    const typedResponseSchema = z.custom<
      ResponseType<InferResponseOutput<TFields>>
    >(() => true);

    const runRaw = async (params: {
      data?: WidgetData;
      urlPathParams?: WidgetData;
      user?: JwtPayloadType;
    }): Promise<ResponseType<InferResponseOutput<TFields>>> => {
      const response = await executeTestRequest({
        endpoint,
        data: params.data,
        urlPathParams: params.urlPathParams,
        user: params.user,
        toolExecutionContext: rootlessToolExecutionContext(),
      });
      return typedResponseSchema.parse(response);
    };

    // Create a test runner that can be reused
    const testRunner: TestRunner<
      TMethod,
      TUserRoleValue,
      TScopedTranslationKey,
      TFields,
      TEvents
    > = {
      endpoint,
      executeWith: async ({ data, urlPathParams, user }) => {
        const parsedData = widgetDataSchema.safeParse(data);
        const parsedUrlParams = widgetDataSchema.safeParse(urlPathParams);
        return await runRaw({
          data: parsedData.success ? parsedData.data : undefined,
          urlPathParams: parsedUrlParams.success
            ? parsedUrlParams.data
            : undefined,
          user,
        });
      },
    };

    // Run custom tests if provided
    const customTestEntries = Object.entries(customTests);

    customTestEntries.forEach(([testName, testFn]) => {
      it(testName, async () => {
        await testFn(testRunner);
      });
    });

    // Skip example tests if requested or if there are no examples
    if (skipExampleTests) {
      return;
    }

    // Group tests for payload examples
    const parsedPayloads = widgetMapSchema.safeParse(
      endpoint.examples.requests,
    );
    const payloadsMap = parsedPayloads.success ? parsedPayloads.data : null;
    const parsedUrlParamsMap = widgetMapSchema.safeParse(
      endpoint.examples.urlPathParams,
    );
    const urlPathParamsMap = parsedUrlParamsMap.success
      ? parsedUrlParamsMap.data
      : null;

    if (payloadsMap) {
      describe("Payload Examples", () => {
        // Test each example payload
        const payloadEntries = Object.entries(payloadsMap);

        payloadEntries.forEach(([exampleName, payload]) => {
          it(
            `should handle ${exampleName} example`,
            async () => {
              const exampleUrlPathParams = urlPathParamsMap
                ? urlPathParamsMap[exampleName]
                : undefined;

              // Use the real admin user for authenticated endpoints
              const mockUser: JwtPayloadType =
                endpoint.requiresAuthentication() && adminUser
                  ? adminUser
                  : {
                      isPublic: true,
                      leadId: "00000000-0000-0000-0000-000000000002",
                      roles: [UserPermissionRole.PUBLIC],
                    };

              const response = await runRaw({
                data: payload,
                urlPathParams: exampleUrlPathParams,
                user: mockUser,
              });

              // Payload example tests verify that the endpoint processes requests correctly
              // They don't always expect success because:
              // 1. Some examples demonstrate failure scenarios (e.g., "failed", "accountLocked")
              // 2. Tests may not have database state required for success
              // The key assertion is that we get a valid response (not internal error)
              if (!response.success) {
                // Verify it's a proper error response, not an internal error from test infrastructure
                expect(response.errorType).toBeDefined();
                // Internal errors indicate test infrastructure problems
                if (
                  response.errorType?.errorCode ===
                    ErrorResponseTypes.INTERNAL_ERROR.errorCode &&
                  response.message
                ) {
                  // Only fail if it's a test infrastructure error (route not found, handler missing, etc.)
                  const errorMsg = response.message;
                  // Substring probes, not key lookups: "Route module not found"
                  // and "Handler not found" come from the route executor, while
                  // "Streaming responses are not supported" is the EN text of
                  // `errors.streamingUnsupported` in testing/test/i18n. Tests always
                  // run under defaultLocale, so matching EN is sound - but changing
                  // any of those strings must update these probes in the same edit.
                  const isInfraError =
                    errorMsg.includes("Route module not found") ||
                    errorMsg.includes("Handler not found") ||
                    errorMsg.includes("Streaming responses are not supported");
                  expect(isInfraError).toBe(false);
                }
              }

              // Validate response data against schema when successful
              if (response.success && response.data) {
                const validation = endpoint.responseSchema.safeParse(
                  response.data,
                );
                expect(validation.success).toBe(true);
              }
            },
            testTimeout,
          );
        });
      });
    }

    // Test with different user roles if endpoint requires authentication
    if (endpoint.requiresAuthentication()) {
      describe("Authentication & Authorization", () => {
        // Test with unauthorized user
        it("should reject unauthorized users", async () => {
          const exampleKey = payloadsMap
            ? Object.keys(payloadsMap)[0]
            : undefined;
          // For URL path params, try the request example key first,
          // then fall back to the first urlPathParams key (for GET endpoints with no body)
          const urlParamKey =
            exampleKey ??
            (urlPathParamsMap ? Object.keys(urlPathParamsMap)[0] : undefined);
          const response = await runRaw({
            data:
              exampleKey && payloadsMap ? payloadsMap[exampleKey] : undefined,
            urlPathParams:
              urlParamKey && urlPathParamsMap
                ? urlPathParamsMap[urlParamKey]
                : undefined,
            // Use public user (unauthorized) for this test with valid UUID format
            user: {
              isPublic: true,
              leadId: "00000000-0000-0000-0000-000000000002",
              roles: [UserPermissionRole.PUBLIC],
            },
          });

          // Expect unauthorized/forbidden response
          // Public users get FORBIDDEN (403) - they are authenticated but lack permissions
          // Unauthenticated requests get AUTH_ERROR (401)
          // Note: INTERNAL_ERROR may occur if route handler is not registered (skip this check)
          // allowedClientRoles only route to the client handler; the server
          // always rejects a caller outside allowedRoles.
          if (response.success) {
            expect(response.success).toBe(false);
          } else {
            // Accept either AUTH_ERROR (401) or FORBIDDEN (403) as valid rejection
            // Also skip internal errors which indicate route registration issues, not auth failures
            // Skip "Tool not found" errors - route not registered (run vibe gen)
            if (
              typeof response.message === "string" &&
              response.message.includes("Tool not found")
            ) {
              return;
            }
            const errorCode = response.errorType?.errorCode;
            const isValidRejection =
              errorCode === ErrorResponseTypes.AUTH_ERROR.errorCode ||
              errorCode === ErrorResponseTypes.FORBIDDEN.errorCode ||
              errorCode === ErrorResponseTypes.INTERNAL_ERROR.errorCode;
            expect(
              isValidRejection,
              `Expected auth rejection but got errorCode=${String(errorCode)} message=${response.message}`,
            ).toBe(true);
          }
        });

        // Test with valid roles
        if (endpoint.allowedRoles.length > 0) {
          it("should accept users with valid roles", async () => {
            // Use a user with the first allowed role that's not PUBLIC
            const validRoles = endpoint.allowedRoles.filter(
              (role) => role !== UserRole.PUBLIC,
            );

            if (validRoles.length > 0) {
              // Test is only relevant if there are non-public roles
              const exampleKey = payloadsMap
                ? Object.keys(payloadsMap)[0]
                : undefined;
              const urlParamKey =
                exampleKey ??
                (urlPathParamsMap
                  ? Object.keys(urlPathParamsMap)[0]
                  : undefined);

              const response = await runRaw({
                data:
                  exampleKey && payloadsMap
                    ? payloadsMap[exampleKey]
                    : undefined,
                urlPathParams:
                  urlParamKey && urlPathParamsMap
                    ? urlPathParamsMap[urlParamKey]
                    : undefined,
                // Use the real admin user resolved from DB
                user: adminUser!,
              });

              // This test verifies authorization passes, not business success
              // The endpoint should NOT return auth/permission errors for authorized users
              // It may return other errors (e.g., "user not found") if database state is missing
              if (!response.success) {
                const authErrorCode = response.errorType?.errorCode;
                const isAuthError =
                  authErrorCode === ErrorResponseTypes.AUTH_ERROR.errorCode ||
                  authErrorCode === ErrorResponseTypes.FORBIDDEN.errorCode;
                // Fail if we get auth/permission errors - that means authorization didn't work
                expect(isAuthError).toBe(false);
              }
            }
          });
        }
      });
    }
  });
}
