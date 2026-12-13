/**
 * Task Execute Widget
 * Identifies the task and shows its saved inputs before the manual run.
 */

"use client";

import { Div } from "next-vibe/ui/components/div";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { CheckCircle } from "next-vibe/ui/components/icons/CheckCircle";
import { Clock } from "next-vibe/ui/components/icons/Clock";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { XCircle } from "next-vibe/ui/components/icons/XCircle";
import { Span } from "next-vibe/ui/components/span";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";

import { getEndpoint } from "@/generated/endpoints/endpoint";

import { getFullPath } from "../../core/core-utils/path";
import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import { Methods } from "../../core/definition/enums";
import {
  useWidgetContext,
  useWidgetForm,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "../../unified-ui/_shared/use-widget-context";
import { useEndpoint } from "../../unified-ui/hooks/use-endpoint";
import { EndpointsPage } from "../../unified-ui/renderers/web/EndpointsPage";
import { TextFieldWidget } from "../../unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "../../unified-ui/widgets/interactive/form-alert/widget";
import { NavigateButtonWidget } from "../../unified-ui/widgets/interactive/navigate-button/widget";
import { SubmitButtonWidget } from "../../unified-ui/widgets/interactive/submit-button/widget";
import { endpoints as cronTaskEndpoints } from "../cron/[id]/definition";
import { CronTaskStatus } from "../enum";
import type endpoints from "./definition";
import { formatExecutionDate } from "./format-execution-date";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WidgetProps {
  field: (typeof endpoints.POST)["fields"];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) {
    return "—";
  }
  if (ms < 1000) {
    return `${ms}ms`;
  }
  if (ms < 60000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

// ---------------------------------------------------------------------------
// Status icon
// ---------------------------------------------------------------------------

function StatusIcon({
  status,
}: {
  status: string | null | undefined;
}): JSX.Element {
  if (status === CronTaskStatus.COMPLETED) {
    return <CheckCircle className="h-6 w-6 text-success" />;
  }
  if (
    status === CronTaskStatus.FAILED ||
    status === CronTaskStatus.ERROR ||
    status === CronTaskStatus.TIMEOUT
  ) {
    return <XCircle className="h-6 w-6 text-destructive" />;
  }
  return <AlertTriangle className="h-6 w-6 text-warning" />;
}

// ---------------------------------------------------------------------------
// Main widget
// ---------------------------------------------------------------------------

export function TaskExecuteContainer({ field }: WidgetProps): JSX.Element {
  const t = useWidgetTranslation<typeof endpoints.POST>();
  const { endpointMutations } = useWidgetContext();
  const form = useWidgetForm<typeof endpoints.POST>();
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();
  const logger = useWidgetLogger();
  const { canGoBack } = useWidgetNavigation();
  const children = field.children;

  const isSubmitting = endpointMutations?.create?.isSubmitting;
  const result = useWidgetValue<typeof endpoints.POST>();

  // Watch taskId from form
  const taskId = form.watch("taskId") ?? "";

  // Fetch cron task details to get routeId + taskInput
  // Use only { GET } so options type doesn't require PUT/DELETE url params
  const cronGetOnly = useMemo(() => ({ GET: cronTaskEndpoints.GET }), []);
  const taskState = useEndpoint(
    cronGetOnly,
    useMemo(
      () => ({
        read: {
          urlPathParams: { id: taskId },
          queryOptions: { enabled: !!taskId },
        },
      }),
      [taskId],
    ),
    logger,
    user,
  );

  const taskData =
    taskState?.read?.response?.success === true
      ? taskState.read.response.data.task
      : null;

  const routeId = taskData?.routeId ?? null;
  const taskInput = useMemo(() => taskData?.taskInput ?? {}, [taskData]);

  // Resolve routeId → endpoint definition
  const [toolEndpoint, setToolEndpoint] = useState<CreateApiEndpointAny | null>(
    null,
  );

  // No route - drop any previous endpoint (adjust state during render)
  if (!routeId && toolEndpoint !== null) {
    setToolEndpoint(null);
  }

  useEffect((): (() => void) => {
    if (!routeId) {
      return () => undefined;
    }

    let cancelled = false;
    const resolve = async (): Promise<void> => {
      const canonicalId = getFullPath(routeId) ?? routeId;
      const ep = await getEndpoint(canonicalId);
      if (!cancelled) {
        setToolEndpoint(ep ?? null);
      }
    };
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [routeId]);

  const toolMethod = toolEndpoint?.method;

  const renderToolEndpoint = (
    ep: CreateApiEndpointAny,
    epMethod: Methods,
    mode: "preview" | "result",
  ): JSX.Element | null => {
    const commonProps = { logger, locale, user, platform, disabled: true };
    const hasTaskInput =
      taskInput !== undefined && Object.keys(taskInput).length > 0;
    if (mode === "preview" && !hasTaskInput) {
      return null;
    }
    switch (epMethod) {
      case Methods.GET:
        return (
          <EndpointsPage
            {...commonProps}
            endpoint={{ GET: ep }}
            endpointOptions={{
              read:
                mode === "result"
                  ? { initialData: taskInput, queryOptions: { enabled: false } }
                  : {
                      urlPathParams: taskInput,
                      queryOptions: { enabled: false },
                    },
            }}
          />
        );
      case Methods.DELETE:
        return (
          <EndpointsPage
            {...commonProps}
            endpoint={{ DELETE: ep }}
            endpointOptions={{
              delete: {
                urlPathParams: taskInput,
                autoPrefillData: taskInput,
              },
            }}
          />
        );
      case Methods.PATCH:
        return (
          <EndpointsPage
            {...commonProps}
            endpoint={{ PATCH: ep }}
            endpointOptions={{ update: { autoPrefillData: taskInput } }}
          />
        );
      case Methods.PUT:
        return (
          <EndpointsPage
            {...commonProps}
            endpoint={{ PUT: ep }}
            endpointOptions={{ create: { autoPrefillData: taskInput } }}
          />
        );
      default:
        return (
          <EndpointsPage
            {...commonProps}
            endpoint={{ POST: ep }}
            endpointOptions={{ create: { autoPrefillData: taskInput } }}
          />
        );
    }
  };

  // ── Loading / submitting state ──
  if (isSubmitting) {
    return (
      <Div className="flex flex-col items-center gap-3 py-10">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        <Div className="text-sm text-muted-foreground">
          {t("post.container.description")}
        </Div>
      </Div>
    );
  }

  // ── Result state ──
  if (result) {
    const isSuccess = result.success;
    const status = result.status;

    const statusBgClass = isSuccess
      ? "bg-success/10 border-success/30"
      : "bg-destructive/10 border-destructive/30";

    const statusTextClass = isSuccess ? "text-success" : "text-destructive";

    return (
      <Div className="flex flex-col gap-4 p-4">
        {/* Back button */}
        <Div className="flex items-center gap-2">
          <NavigateButtonWidget field={children.backButton} />
        </Div>

        {/* Status banner */}
        <Div
          className={`rounded-lg border p-4 flex items-center gap-3 ${statusBgClass}`}
        >
          <StatusIcon status={status} />
          <Div className="flex flex-col gap-0.5">
            <Div className={`font-semibold text-sm ${statusTextClass}`}>
              {isSuccess
                ? t("post.success.title")
                : t("post.errors.internal.title")}
            </Div>
            {result.message && (
              <Div className="text-xs text-muted-foreground">
                {result.message}
              </Div>
            )}
          </Div>
        </Div>

        {/* Execution summary */}
        <Div className="rounded-lg border p-4 flex flex-col gap-3">
          <Div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground pb-1 border-b">
            {t("post.fields.taskId.label")}:{" "}
            <Span className="font-mono normal-case">{result.taskId}</Span>
          </Div>

          {result.taskName && (
            <Div className="flex flex-col gap-0.5">
              <Div className="text-xs text-muted-foreground">
                {t("post.response.taskName")}
              </Div>
              <Div className="text-sm font-medium">{result.taskName}</Div>
            </Div>
          )}

          <Div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {status && (
              <Div className="flex flex-col gap-0.5">
                <Div className="text-xs text-muted-foreground">
                  {t("post.response.status")}
                </Div>
                <Div className="text-sm font-mono">{status}</Div>
              </Div>
            )}

            {result.duration !== undefined && result.duration !== null && (
              <Div className="flex flex-col gap-0.5">
                <Div className="text-xs text-muted-foreground">
                  {t("post.response.duration")}
                </Div>
                <Div className="flex items-center gap-1 text-sm">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  {formatDuration(result.duration)}
                </Div>
              </Div>
            )}

            {result.executedAt && (
              <Div className="flex flex-col gap-0.5">
                <Div className="text-xs text-muted-foreground">
                  {t("post.response.executedAt")}
                </Div>
                <Div className="text-sm">
                  {formatExecutionDate(result.executedAt)}
                </Div>
              </Div>
            )}
          </Div>
        </Div>

        {/* Tool result rendered via its own endpoint UI */}
        {toolEndpoint &&
          toolMethod &&
          renderToolEndpoint(toolEndpoint, toolMethod, "result")}
      </Div>
    );
  }

  return (
    <WidgetShell layout="page" className="mx-auto max-w-3xl">
      <WidgetHeader
        size="page"
        title={t("post.container.title")}
        subtitle={t("post.container.description")}
        backButton={<NavigateButtonWidget field={children.backButton} />}
        actions={
          <SubmitButtonWidget<typeof endpoints.POST>
            field={children.submitButton}
          />
        }
      />
      <FormAlertWidget field={{}} />
      {(!canGoBack || !taskData) && (
        <TextFieldWidget field={children.taskId} fieldName="taskId" />
      )}
      {taskId && taskState?.read?.isLoading && (
        <Div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <Span>{t("post.container.description")}</Span>
        </Div>
      )}
      {taskData && (
        <Div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
          <Div className="break-words text-sm font-semibold">
            <Span>{taskData.displayName}</Span>
            <Span className="ml-2 font-mono text-xs font-normal text-muted-foreground">
              {routeId}
            </Span>
          </Div>
          {toolEndpoint &&
            toolMethod &&
            Object.keys(taskInput).length > 0 &&
            renderToolEndpoint(toolEndpoint, toolMethod, "preview")}
        </Div>
      )}
    </WidgetShell>
  );
}
