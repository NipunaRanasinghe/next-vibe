/**
 * Cron Queue Widget
 * Upcoming task execution queue sorted by next run time, with countdown timers
 */

"use client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "next-vibe/ui/components/alert-dialog";
import { Button } from "next-vibe/ui/components/button";
import { Checkbox } from "next-vibe/ui/components/checkbox";
import { Div } from "next-vibe/ui/components/div";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { BarChart3 } from "next-vibe/ui/components/icons/BarChart3";
import { CheckCircle } from "next-vibe/ui/components/icons/CheckCircle";
import { Circle } from "next-vibe/ui/components/icons/Circle";
import { Clock } from "next-vibe/ui/components/icons/Clock";
import { History } from "next-vibe/ui/components/icons/History";
import { List } from "next-vibe/ui/components/icons/List";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Pencil } from "next-vibe/ui/components/icons/Pencil";
import { Play } from "next-vibe/ui/components/icons/Play";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { Search } from "next-vibe/ui/components/icons/Search";
import { Trash2 } from "next-vibe/ui/components/icons/Trash2";
import { XCircle } from "next-vibe/ui/components/icons/XCircle";
import { Input } from "next-vibe/ui/components/input";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { useTouchDevice } from "next-vibe/ui/hooks/use-touch-device";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { CountryLanguage } from "../../../core/i18n/core/config";
import { toIntlLocale } from "../../../core/i18n/core/language-utils";
import { getDefaultTimezone } from "../../../core/i18n/core/localization-utils";
import type { EndpointLogger } from "../../../logger/types";
import { cn } from "../../../unified-ui/_shared/cn";
import {
  useWidgetContext,
  useWidgetForm,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetResponse,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "../../../unified-ui/_shared/use-widget-context";
import { useApiMutation } from "../../../unified-ui/hooks/use-api-mutation";
import { NavigateButtonWidget } from "../../../unified-ui/widgets/interactive/navigate-button/widget";
import { formatCronScheduleShort } from "../../cron-formatter";
import type {
  CronTaskPriorityDB,
  CronTaskPriorityFilterValue,
  TaskCategoryDB,
  TaskCategoryValue,
} from "../../enum";
import {
  CronTaskHiddenFilter,
  CronTaskPriority,
  CronTaskPriorityOptions,
  CronTaskStatus,
  TaskCategoryOptions,
} from "../../enum";
import executeDefinition from "../../execute/definition";
import { scopedTranslation as tasksScopedTranslation } from "../../i18n";
import cronTaskIdDefinition from "../[id]/definition";
import bulkEndpoints from "../bulk/definition";
import cronHistoryDefinition from "../history/definition";
import { scopedTranslation as historyTranslation } from "../history/i18n";
import cronTasksDefinition from "../tasks/definition";
import type endpoints from "./definition";
import type { CronQueueListResponseOutput } from "./definition";
import { queueFilterKey } from "./filter-key";

type Task = CronQueueListResponseOutput["tasks"][number];

interface WidgetProps {
  field: (typeof endpoints.GET)["fields"];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<string, string> = {
  [CronTaskStatus.RUNNING]: "bg-info/10 text-info",
  [CronTaskStatus.COMPLETED]: "bg-success/10 text-success",
  [CronTaskStatus.FAILED]: "bg-destructive/10 text-destructive",
  [CronTaskStatus.ERROR]: "bg-destructive/10 text-destructive",
  [CronTaskStatus.TIMEOUT]:
    "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
  [CronTaskStatus.PENDING]: "bg-warning/10 text-warning",
  [CronTaskStatus.SCHEDULED]:
    "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
  [CronTaskStatus.CANCELLED]:
    "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300",
};

const PRIORITY_COLORS: Record<string, string> = {
  [CronTaskPriority.CRITICAL]: "text-destructive",
  [CronTaskPriority.HIGH]: "text-orange-600 dark:text-orange-400",
  [CronTaskPriority.MEDIUM]: "text-info",
  [CronTaskPriority.LOW]: "text-success",
  [CronTaskPriority.BACKGROUND]: "text-gray-500 dark:text-gray-400",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(value: string | null, locale: CountryLanguage): string {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(toIntlLocale(locale), {
        dateStyle: "short",
        timeStyle: "short",
      }).format(date)
    : "";
}

function formatDuration(ms: number | null): string {
  if (ms === null) {
    return "—";
  }
  if (ms < 1000) {
    return `${ms}ms`;
  }
  if (ms < 60000) {
    return `${Math.round(ms / 1000)}s`;
  }
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.round((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/**
 * Format relative time until/since a timestamp.
 * Returns e.g. "in 5m 30s", "2h ago", "overdue", "just now"
 */
function formatRelativeTime(
  isoString: string | null,
  inLabel: string,
  agoLabel: string,
  justNowLabel: string,
  overdueLabel: string,
): { text: string; isOverdue: boolean; isSoon: boolean } {
  if (!isoString) {
    return { text: "", isOverdue: false, isSoon: false };
  }
  const diffMs = new Date(isoString).getTime() - Date.now();
  const absDiff = Math.abs(diffMs);

  if (absDiff < 10000) {
    return { text: justNowLabel, isOverdue: false, isSoon: true };
  }

  const isFuture = diffMs > 0;
  const seconds = Math.floor(absDiff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  let text: string;
  if (days > 0) {
    text = `${days}d ${hours % 24}h`;
  } else if (hours > 0) {
    text = `${hours}h ${minutes % 60}m`;
  } else if (minutes > 0) {
    text = `${minutes}m ${seconds % 60}s`;
  } else {
    text = `${seconds}s`;
  }

  if (isFuture) {
    return {
      text: `${inLabel} ${text}`,
      isOverdue: false,
      isSoon: diffMs < 60000,
    };
  }

  // Past: could be overdue (no run since scheduled time) or just last ran
  return {
    text: diffMs < 0 ? `${overdueLabel} ${text}` : `${text} ${agoLabel}`,
    isOverdue: true,
    isSoon: false,
  };
}

function getStatusColorClass(status: string | null): string {
  if (!status) {
    return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400";
  }
  return (
    STATUS_COLORS[status] ??
    "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300"
  );
}

// ---------------------------------------------------------------------------
// Countdown cell - re-renders every second
// ---------------------------------------------------------------------------

function CountdownCell({
  nextExecutionAt,
  inLabel,
  agoLabel,
  justNowLabel,
  overdueLabel,
  notScheduledLabel,
}: {
  nextExecutionAt: string | null;
  inLabel: string;
  agoLabel: string;
  justNowLabel: string;
  overdueLabel: string;
  notScheduledLabel: string;
}): React.JSX.Element {
  const [, setTick] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setTick((t) => t + 1);
    }, 1000);
    return (): void => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  if (!nextExecutionAt) {
    return (
      <Span className="text-xs text-muted-foreground">{notScheduledLabel}</Span>
    );
  }

  const { text, isOverdue, isSoon } = formatRelativeTime(
    nextExecutionAt,
    inLabel,
    agoLabel,
    justNowLabel,
    overdueLabel,
  );

  return (
    <Span
      className={cn(
        "text-xs font-mono font-medium",
        isOverdue && "text-destructive",
        isSoon && !isOverdue && "text-warning",
        !isOverdue && !isSoon && "text-foreground",
      )}
    >
      {text}
    </Span>
  );
}

// ---------------------------------------------------------------------------
// Queue row
// ---------------------------------------------------------------------------

function QueueRow({
  task,
  position,
  selected,
  selectionDisabled,
  onToggleSelect,
  onEdit,
  onHistory,
  onRun,
  t,
  tTasks,
  isTouch,
  locale,
  logger,
}: {
  task: Task;
  position: number;
  selected: boolean;
  selectionDisabled: boolean;
  onToggleSelect: (id: string) => void;
  onEdit: (task: Task) => void;
  onHistory: (task: Task) => void;
  onRun: (task: Task) => void;
  t: ReturnType<typeof useWidgetTranslation<typeof endpoints.GET>>;
  tTasks: ReturnType<typeof tasksScopedTranslation.scopedT>["t"];
  isTouch: boolean;
  locale: CountryLanguage;
  logger: EndpointLogger;
}): React.JSX.Element {
  const nextRunText = formatDate(task.nextExecutionAt, locale);
  const lastRunText = formatDate(task.lastExecutedAt, locale);

  const hasFailures =
    task.consecutiveFailures > 0 ||
    task.lastExecutionStatus === CronTaskStatus.FAILED ||
    task.lastExecutionStatus === CronTaskStatus.ERROR;

  return (
    <Div
      className={cn(
        "group grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 border-b px-4 py-3 transition-colors last:border-b-0 hover:bg-muted/40 @md:flex @md:gap-3",
        selected && "bg-primary/5",
      )}
    >
      {/* Checkbox */}
      <Div className="col-start-1 row-start-1 mt-1 shrink-0">
        <Checkbox
          checked={selected}
          disabled={selectionDisabled}
          onCheckedChange={() => onToggleSelect(task.id)}
          aria-label={t("widget.bulk.selectTask", { name: task.displayName })}
        />
      </Div>

      {/* Position number */}
      <Div className="mt-0.5 hidden w-6 shrink-0 text-center @md:block">
        <Span className="text-xs text-muted-foreground font-mono">
          {position}
        </Span>
      </Div>

      {/* Countdown - most important info */}
      <Div className="col-start-2 row-start-2 flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 @md:min-w-[90px] @md:flex-col @md:items-end @md:gap-0.5">
        <CountdownCell
          nextExecutionAt={task.nextExecutionAt}
          inLabel={t("widget.queue.in")}
          agoLabel={t("widget.queue.ago")}
          justNowLabel={t("widget.queue.justNow")}
          overdueLabel={t("widget.queue.overdue")}
          notScheduledLabel={t("widget.queue.notScheduled")}
        />
        {nextRunText && (
          <Span className="text-xs tabular-nums text-muted-foreground">
            {nextRunText}
          </Span>
        )}
      </Div>

      {/* Main content */}
      <Div className="col-start-2 row-start-1 min-w-0 flex-1">
        <Div className="flex flex-wrap items-center gap-1.5 mb-0.5">
          <Span className="min-w-0 break-words text-sm font-semibold">
            {task.displayName}
          </Span>
          <Span
            className={cn(
              "hidden min-w-0 break-all rounded px-1.5 py-0.5 font-mono text-xs @xl:inline",
              "bg-muted text-muted-foreground",
            )}
          >
            {task.routeId}
          </Span>
          {task.owner.type === "system" ? (
            <Span className="px-1.5 py-0.5 rounded text-xs font-medium bg-violet-100 text-violet-800 dark:bg-violet-900/30 dark:text-violet-300">
              {t("widget.queue.owner.system")}
            </Span>
          ) : (
            <Span className="px-1.5 py-0.5 rounded text-xs font-medium bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300">
              {t("widget.queue.owner.user")}
            </Span>
          )}
          {task.priority && (
            <Span
              className={cn(
                "text-xs font-medium",
                PRIORITY_COLORS[task.priority] ?? "text-muted-foreground",
              )}
            >
              {tTasks(task.priority)}
            </Span>
          )}
          {task.hidden && (
            <Span className="px-1.5 py-0.5 rounded text-xs font-medium bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-400 line-through">
              {t("widget.queue.hiddenBadge")}
            </Span>
          )}
          {hasFailures && (
            <Span className="flex items-center gap-0.5 text-xs text-destructive">
              <AlertTriangle className="h-3 w-3" />
              {task.consecutiveFailures > 0 ? task.consecutiveFailures : ""}
            </Span>
          )}
        </Div>

        <Span className="text-xs text-muted-foreground">
          {formatCronScheduleShort(
            task.schedule,
            getDefaultTimezone(locale),
            locale,
            logger,
          )}
        </Span>

        {/* Stats */}
        <Div className="mt-0.5 hidden flex-wrap items-center gap-3 text-xs text-muted-foreground @md:flex">
          <Span>
            {t("widget.queue.lastRun")}
            {` `}
            {lastRunText ? (
              <Span
                className={cn(
                  "px-1 py-0.5 rounded",
                  getStatusColorClass(task.lastExecutionStatus),
                )}
              >
                {lastRunText}
              </Span>
            ) : (
              t("widget.queue.never")
            )}
          </Span>
          {task.lastExecutionStatus && (
            <Span
              className={cn(
                "inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium",
                getStatusColorClass(task.lastExecutionStatus),
              )}
            >
              {tTasks(task.lastExecutionStatus)}
            </Span>
          )}
          {task.averageExecutionTime !== null && (
            <Span>{formatDuration(task.averageExecutionTime)} avg</Span>
          )}
        </Div>
      </Div>

      {/* Action buttons */}
      <Div
        className={cn(
          "col-start-2 row-start-3 flex shrink-0 items-center gap-1",
          isTouch
            ? "opacity-100"
            : "transition-opacity @md:opacity-0 @md:group-hover:opacity-100 @md:focus-within:opacity-100",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 p-0 text-success hover:text-success/80"
          onClick={() => onRun(task)}
          title={t("widget.action.run")}
        >
          <Play className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 p-0"
          onClick={() => onHistory(task)}
          title={t("widget.action.history")}
        >
          <Clock className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 p-0"
          onClick={() => onEdit(task)}
          title={t("widget.action.edit")}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </Div>
    </Div>
  );
}

// ---------------------------------------------------------------------------
// Bulk action toolbar
// ---------------------------------------------------------------------------

function BulkToolbar({
  selectedTasks,
  totalCount,
  allSelected,
  isBulkLoading,
  onSelectAll,
  onClearSelection,
  onBulkEnable,
  onReviewAction,
  t,
}: {
  selectedTasks: Task[];
  totalCount: number;
  allSelected: boolean;
  isBulkLoading: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBulkEnable: () => void;
  onReviewAction: (action: "disable" | "run" | "delete") => void;
  t: ReturnType<typeof useWidgetTranslation<typeof endpoints.GET>>;
}): React.JSX.Element {
  const [review, setReview] = useState<"disable" | "run" | "delete" | null>(
    null,
  );
  const selectedCount = selectedTasks.length;
  const reviewLabel = t(
    review === "disable"
      ? "widget.bulk.disable"
      : review === "run"
        ? "widget.bulk.runNow"
        : "widget.bulk.delete",
  );
  return (
    <Div className="flex items-center gap-2 px-3 py-2 border-b bg-primary/5 flex-wrap rounded-md">
      {/* Checkbox + count */}
      <Div className="flex items-center gap-2">
        <Checkbox
          checked={allSelected}
          onCheckedChange={allSelected ? onClearSelection : onSelectAll}
          aria-label={
            allSelected
              ? t("widget.bulk.clearSelection")
              : t("widget.bulk.selectAll")
          }
        />
        <Span className="text-xs font-medium text-primary">
          {t("widget.bulk.selected").replace("{count}", String(selectedCount))}
        </Span>
        <Span className="text-xs text-muted-foreground">/ {totalCount}</Span>
      </Div>

      <Div className="w-px bg-border self-stretch mx-1" />

      {/* Action buttons */}
      <Div className="flex items-center gap-1 flex-wrap">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={onBulkEnable}
          disabled={isBulkLoading}
        >
          {t("widget.bulk.enable")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5"
          onClick={() => setReview("disable")}
          disabled={isBulkLoading}
        >
          {t("widget.bulk.disable")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5 text-success hover:text-success/80 border-success/30 hover:border-success/50"
          onClick={() => setReview("run")}
          disabled={isBulkLoading}
        >
          <Play className="h-3 w-3" />
          {t("widget.bulk.runNow")}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2.5 text-xs gap-1.5 text-destructive hover:text-destructive border-destructive/30 hover:border-destructive/50"
          disabled={isBulkLoading}
          onClick={() => setReview("delete")}
        >
          <Trash2 className="h-3 w-3" />
          {t("widget.bulk.delete")}
        </Button>
        <AlertDialog
          open={review !== null}
          onOpenChange={(open) => {
            if (!open) {
              setReview(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {review === "delete"
                  ? t("widget.bulk.confirmDeleteTitle")
                  : reviewLabel}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {review === "delete"
                  ? t("widget.bulk.confirmDelete").replace(
                      "{count}",
                      String(selectedCount),
                    )
                  : t("widget.bulk.selected").replace(
                      "{count}",
                      String(selectedCount),
                    )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Div className="max-h-40 overflow-y-auto">
              {selectedTasks.map((task) => (
                <Div key={task.id} className="text-sm [overflow-wrap:anywhere]">
                  {task.displayName}
                </Div>
              ))}
            </Div>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("widget.bulk.cancel")}</AlertDialogCancel>
              <AlertDialogAction
                disabled={isBulkLoading}
                className={
                  review === "delete"
                    ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    : undefined
                }
                onClick={() => {
                  if (review) {
                    onReviewAction(review);
                  }
                }}
              >
                {reviewLabel}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Div>

      {/* Loading indicator */}
      {isBulkLoading && (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground ml-auto" />
      )}

      {/* Clear selection */}
      {!isBulkLoading && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground ml-auto"
          onClick={onClearSelection}
        >
          {t("widget.bulk.clearSelection")}
        </Button>
      )}
    </Div>
  );
}

// ---------------------------------------------------------------------------
// Main widget
// ---------------------------------------------------------------------------

export function CronQueueContainer({ field }: WidgetProps): React.JSX.Element {
  const children = field.children;
  const data = useWidgetValue<typeof endpoints.GET>();
  const { endpointMutations } = useWidgetContext();
  const { push: navigate } = useWidgetNavigation();
  const t = useWidgetTranslation<typeof endpoints.GET>();
  const locale = useWidgetLocale();
  const { t: tTasks } = tasksScopedTranslation.scopedT(locale);
  const { t: tPagination } = historyTranslation.scopedT(locale);
  const form = useWidgetForm<typeof endpoints.GET>();

  const read = endpointMutations?.read;
  const response = useWidgetResponse();
  const hasError = response?.success === false;
  const isLoading = !hasError && (!data || read?.isLoading);
  const isTouch = useTouchDevice();
  const logger = useWidgetLogger();
  const user = useWidgetUser();

  const tasks: Task[] = useMemo(() => data?.tasks ?? [], [data?.tasks]);
  const totalTasks = data?.totalTasks ?? 0;

  // ── Bulk selection state ──────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const pageIds = useMemo(
    () => JSON.stringify(tasks.map(({ id }) => id).toSorted()),
    [tasks],
  );
  const [selectionPageIds, setSelectionPageIds] = useState(pageIds);
  if (selectionPageIds !== pageIds) {
    setSelectionPageIds(pageIds);
    setSelectedIds(new Set());
  }

  // ── Bulk mutation ─────────────────────────────────────────────────────────
  const bulkMutation = useApiMutation(bulkEndpoints.POST, logger, user);

  // ── Search from form state ────────────────────────────────────────────────
  const search = form.watch("search") ?? "";
  const offset = Math.max(
    0,
    Number.parseInt(form.watch("offset") ?? "", 10) || 0,
  );
  const pageSize = Math.max(
    1,
    Number.parseInt(form.watch("limit") ?? "", 10) || 200,
  );
  const changePage = (nextOffset: number): void => {
    setSelectedIds(new Set());
    form.setValue("offset", String(nextOffset), { shouldDirty: true });
  };

  // ── Patch form helper ─────────────────────────────────────────────────────
  const patchForm = useCallback(
    (
      patch: Partial<(typeof endpoints.GET)["types"]["RequestOutput"]>,
    ): void => {
      if (!form) {
        return;
      }
      setSelectedIds(new Set());
      form.setValue("offset", "0", { shouldDirty: true });
      if (patch.priority !== undefined) {
        form.setValue("priority", patch.priority, {
          shouldValidate: true,
          shouldDirty: true,
          shouldTouch: true,
        });
      }
      if (patch.category !== undefined) {
        form.setValue("category", patch.category, {
          shouldValidate: true,
          shouldDirty: true,
          shouldTouch: true,
        });
      }
      if (patch.hidden !== undefined) {
        form.setValue("hidden", patch.hidden, {
          shouldValidate: true,
          shouldDirty: true,
          shouldTouch: true,
        });
      }
    },
    [form],
  );

  // ── Priority filter ───────────────────────────────────────────────────────
  const priorityValue = form.watch("priority");
  const activePriority: typeof CronTaskPriorityFilterValue | "" = useMemo(
    () =>
      Array.isArray(priorityValue) && priorityValue.length === 1
        ? (priorityValue[0] ?? "")
        : "",
    [priorityValue],
  );
  const handlePriorityChange = useCallback(
    (value: (typeof CronTaskPriorityDB)[number] | ""): void => {
      patchForm({ priority: value ? [value] : [] });
    },
    [patchForm],
  );

  // ── Category filter ───────────────────────────────────────────────────────
  const categoryValue = form.watch("category");
  const activeCategory: typeof TaskCategoryValue | "all" = useMemo(
    () =>
      Array.isArray(categoryValue) && categoryValue.length === 1
        ? (categoryValue[0] ?? "")
        : "all",
    [categoryValue],
  );
  const handleCategoryChange = useCallback(
    (value: (typeof TaskCategoryDB)[number] | ""): void => {
      patchForm({ category: value ? [value] : [] });
    },
    [patchForm],
  );

  // ── Hidden filter ─────────────────────────────────────────────────────────
  const hiddenValue = form.watch("hidden");
  const activeHiddenFilter = hiddenValue ?? CronTaskHiddenFilter.ALL;
  const canSelect =
    !hasError &&
    !isLoading &&
    !read?.isFetching &&
    data?.filterKey ===
      queueFilterKey({
        search,
        offset,
        limit: pageSize,
        hidden: activeHiddenFilter,
        priority: priorityValue,
        category: categoryValue,
      });

  // All filtering is server-side; tasks from server are already filtered
  const filteredTasks = tasks;
  const selectedTasks = useMemo(
    () => filteredTasks.filter((task) => selectedIds.has(task.id)),
    [filteredTasks, selectedIds],
  );
  const hasFilters = Boolean(
    search.trim() ||
    priorityValue?.length ||
    categoryValue?.length ||
    activeHiddenFilter !== CronTaskHiddenFilter.ALL,
  );

  // ── Derived selection state ───────────────────────────────────────────────
  const allFilteredSelected =
    filteredTasks.length > 0 &&
    filteredTasks.every((task) => selectedIds.has(task.id));

  // ── Bulk selection handlers ───────────────────────────────────────────────
  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    setSelectedIds(new Set(filteredTasks.map((task) => task.id)));
  }, [filteredTasks]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  // ── Bulk action executor ──────────────────────────────────────────────────
  const executeBulkAction = useCallback(
    (action: "enable" | "disable" | "run" | "delete") => {
      if (!canSelect || bulkMutation.isPending || selectedTasks.length === 0) {
        return;
      }
      const ids = selectedTasks.map((task) => task.id);
      void bulkMutation
        .mutateAsync({ requestData: { ids, action } })
        .then(async (result) => {
          if (!result.success) {
            return undefined;
          }
          handleClearSelection();
          const { apiClient } = await import("../../../unified-ui/hooks/store");
          await Promise.all([
            apiClient.refetchEndpoint(cronTasksDefinition.GET, logger),
            endpointMutations?.read?.refetch(),
          ]);
          return undefined;
        });
    },
    [
      canSelect,
      selectedTasks,
      bulkMutation,
      handleClearSelection,
      logger,
      endpointMutations,
    ],
  );

  // ── Navigation handlers ───────────────────────────────────────────────────
  const handleRefresh = useCallback((): void => {
    handleClearSelection();
    void endpointMutations?.read?.refetch?.();
  }, [endpointMutations, handleClearSelection]);

  const handleNavigateTasks = useCallback((): void => {
    navigate(cronTasksDefinition.GET, {});
  }, [navigate]);

  const handleNavigateHistory = useCallback((): void => {
    navigate(cronHistoryDefinition.GET, {});
  }, [navigate]);

  const handleNavigateStats = useCallback((): void => {
    void (async (): Promise<void> => {
      const m = await import("../stats/definition");
      navigate(m.default.GET, {});
    })();
  }, [navigate]);

  const handleCreate = useCallback((): void => {
    navigate(cronTasksDefinition.POST, {
      popNavigationOnSuccess: 1,
    });
  }, [navigate]);

  const handleEdit = useCallback(
    (task: Task): void => {
      navigate(cronTaskIdDefinition.PUT, {
        urlPathParams: { id: task.id },
        data: {
          displayName: task.displayName,
          description: task.description ?? undefined,
          schedule: task.schedule,
          enabled: task.enabled,
          hidden: task.hidden,
          priority: task.priority,
          outputMode: task.outputMode,
          timeout: task.timeout ?? undefined,
          retries: task.retries ?? undefined,
          retryDelay: task.retryDelay ?? undefined,
        },
        popNavigationOnSuccess: 1,
      });
    },
    [navigate],
  );

  const handleTaskHistory = useCallback(
    (task: Task): void => {
      navigate(cronHistoryDefinition.GET, {
        data: { taskId: task.id },
      });
    },
    [navigate],
  );

  const handleRun = useCallback(
    (task: Task): void => {
      navigate(executeDefinition.POST, {
        data: { taskId: task.id },
        renderInModal: true,
        popNavigationOnSuccess: 1,
      });
    },
    [navigate],
  );

  const handleClearFilters = useCallback((): void => {
    if (form) {
      form.setValue("search", "", {
        shouldValidate: true,
        shouldDirty: true,
        shouldTouch: true,
      });
    }
    patchForm({
      priority: [],
      category: [],
      hidden: CronTaskHiddenFilter.ALL,
    });
  }, [form, patchForm]);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <WidgetShell layout="page" className="@container min-w-0 gap-0">
      <WidgetHeader
        size="page"
        title={t("widget.title")}
        backButton={<NavigateButtonWidget field={children.backButton} />}
        titleAccessory={
          <Span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full flex-shrink-0">
            {totalTasks}
          </Span>
        }
        actions={
          <Div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 gap-1.5 text-xs"
              onClick={handleNavigateStats}
              aria-label={t("widget.header.stats")}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <Span className="hidden sm:inline">
                {t("widget.header.stats")}
              </Span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 gap-1.5 text-xs"
              onClick={handleNavigateTasks}
              aria-label={t("widget.header.tasks")}
            >
              <List className="h-3.5 w-3.5" />
              <Span className="hidden sm:inline">
                {t("widget.header.tasks")}
              </Span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 gap-1.5 text-xs"
              onClick={handleNavigateHistory}
              aria-label={t("widget.header.history")}
            >
              <History className="h-3.5 w-3.5" />
              <Span className="hidden sm:inline">
                {t("widget.header.history")}
              </Span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={handleRefresh}
              aria-label={t("widget.header.refresh")}
              title={t("widget.header.refresh")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              className="h-8 px-2.5 gap-1.5 text-xs"
              onClick={handleCreate}
              aria-label={t("widget.header.create")}
            >
              <Plus className="h-3.5 w-3.5" />
              <Span className="hidden sm:inline">
                {t("widget.header.create")}
              </Span>
            </Button>
          </Div>
        }
      />

      {/* ── Bulk toolbar (shown when items are selected) ─────────────── */}
      {canSelect && selectedTasks.length > 0 && (
        <BulkToolbar
          key={JSON.stringify(selectedTasks.map((task) => task.id))}
          selectedTasks={selectedTasks}
          totalCount={filteredTasks.length}
          allSelected={allFilteredSelected}
          isBulkLoading={bulkMutation.isPending}
          onSelectAll={handleSelectAll}
          onClearSelection={handleClearSelection}
          onBulkEnable={() => executeBulkAction("enable")}
          onReviewAction={executeBulkAction}
          t={t}
        />
      )}

      {bulkMutation.error && (
        <ResultBanner
          className="my-2"
          variant="danger"
          title={bulkMutation.error.message}
        />
      )}
      {bulkMutation.data?.success && (
        <ResultBanner
          className="my-2"
          variant={bulkMutation.data.data.failed > 0 ? "warning" : "success"}
          title={t("widget.bulk.success", {
            succeeded: bulkMutation.data.data.succeeded,
            failed: bulkMutation.data.data.failed,
          })}
        />
      )}

      {/* ── Filters row ─────────────────────────────────────────────── */}
      <Div className="flex items-center gap-2 py-2 border-b flex-wrap">
        {/* Select-all checkbox */}
        <Checkbox
          checked={allFilteredSelected}
          disabled={!canSelect}
          aria-label={t("widget.bulk.selectAll")}
          onCheckedChange={
            allFilteredSelected ? handleClearSelection : handleSelectAll
          }
        />

        {/* Search */}
        <Div className="relative flex-1 min-w-[140px]">
          <Div className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
          </Div>
          <Input
            type="text"
            value={search}
            onChangeText={(val) => {
              handleClearSelection();
              form.setValue("offset", "0", { shouldDirty: true });
              form.setValue("search", val, {
                shouldValidate: true,
                shouldDirty: true,
                shouldTouch: true,
              });
            }}
            placeholder={t("widget.search.placeholder")}
            aria-label={t("get.fields.search.label")}
            className="pl-8 h-8 text-sm"
          />
        </Div>

        {/* Visibility filter */}
        <Select
          value={activeHiddenFilter}
          onValueChange={(v) =>
            patchForm({
              hidden: v,
            })
          }
        >
          <SelectTrigger
            className="h-8 w-auto min-w-[100px] text-xs"
            aria-label={t("get.fields.hidden.label")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={CronTaskHiddenFilter.ALL}>
              {t("widget.filter.allTasks")}
            </SelectItem>
            <SelectItem value={CronTaskHiddenFilter.VISIBLE}>
              {t("widget.filter.visible")}
            </SelectItem>
            <SelectItem value={CronTaskHiddenFilter.HIDDEN}>
              {t("widget.filter.hiddenOnly")}
            </SelectItem>
          </SelectContent>
        </Select>

        {/* Priority filter */}
        <Select
          value={activePriority || "ALL"}
          onValueChange={(v) => handlePriorityChange(v === "ALL" ? "" : v)}
        >
          <SelectTrigger
            className="h-8 w-auto min-w-[110px] text-xs"
            aria-label={t("get.fields.priority.label")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">
              {t("widget.filter.allPriorities")}
            </SelectItem>
            {CronTaskPriorityOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {t(opt.label as Parameters<typeof t>[0])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Category filter */}
        <Select<typeof TaskCategoryValue | "all">
          value={activeCategory}
          onValueChange={(v) => handleCategoryChange(v === "all" ? "" : v)}
        >
          <SelectTrigger
            className="h-8 w-auto min-w-[110px] text-xs"
            aria-label={t("get.fields.category.label")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("widget.filter.allCategories")}
            </SelectItem>
            {TaskCategoryOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {t(opt.label as Parameters<typeof t>[0])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Div>

      {hasError && (
        <Div
          role="alert"
          className="flex flex-col items-center gap-3 px-4 py-10"
        >
          <ResultBanner
            variant="danger"
            title={t("get.errors.internal.title")}
          />
          <Button type="button" variant="outline" onClick={handleRefresh}>
            {t("widget.header.refresh")}
          </Button>
        </Div>
      )}

      {/* ── Loading ──────────────────────────────────────────────────── */}
      {isLoading && (
        <Div className="flex flex-col items-center justify-center gap-3 py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          <Span className="text-sm text-muted-foreground">
            {t("widget.loading")}
          </Span>
        </Div>
      )}

      {/* ── Queue list ───────────────────────────────────────────────── */}
      {!hasError && !isLoading && filteredTasks.length > 0 && (
        <Div className="mt-3 overflow-hidden rounded-lg border">
          {filteredTasks.map((task, index) => (
            <QueueRow
              key={task.id}
              task={task}
              position={offset + index + 1}
              selected={selectedIds.has(task.id)}
              selectionDisabled={!canSelect || bulkMutation.isPending}
              onToggleSelect={handleToggleSelect}
              onEdit={handleEdit}
              onHistory={handleTaskHistory}
              onRun={handleRun}
              t={t}
              tTasks={tTasks}
              isTouch={isTouch}
              locale={locale}
              logger={logger}
            />
          ))}
        </Div>
      )}

      {/* ── Empty state ──────────────────────────────────────────────── */}
      {!hasError && !isLoading && filteredTasks.length === 0 && (
        <Div className="flex flex-col items-center justify-center gap-4 py-16 text-center px-4">
          {!hasFilters ? (
            <Circle className="h-10 w-10 text-muted-foreground" />
          ) : (
            <XCircle className="h-10 w-10 text-muted-foreground" />
          )}
          <Div className="flex flex-col gap-1">
            <Span className="font-medium text-sm">
              {!hasFilters
                ? t("widget.empty.noTasks")
                : t("widget.empty.noMatches")}
            </Span>
            <Span className="text-xs text-muted-foreground">
              {!hasFilters
                ? t("widget.empty.noTasksDesc")
                : t("widget.empty.noMatchesDesc")}
            </Span>
          </Div>
          {hasFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClearFilters}
            >
              <CheckCircle className="h-3.5 w-3.5 mr-1.5" />
              {t("widget.empty.clearFilters")}
            </Button>
          )}
        </Div>
      )}
      {!hasError && !isLoading && (offset > 0 || totalTasks > pageSize) && (
        <Div className="flex flex-wrap items-center justify-between gap-2 pt-3">
          <Span className="text-sm text-muted-foreground">
            {tPagination("widget.pagination.info", {
              page: Math.floor(offset / pageSize) + 1,
              totalPages: Math.max(1, Math.ceil(totalTasks / pageSize)),
              total: totalTasks,
            })}
          </Span>
          <Div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canSelect || offset === 0}
              onClick={() => changePage(Math.max(0, offset - pageSize))}
            >
              {tPagination("widget.pagination.prev")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canSelect || offset + pageSize >= totalTasks}
              onClick={() => changePage(offset + pageSize)}
            >
              {tPagination("widget.pagination.next")}
            </Button>
          </Div>
        </Div>
      )}
    </WidgetShell>
  );
}
