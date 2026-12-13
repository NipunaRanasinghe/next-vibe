/**
 * Vibe Sense - Graph List Widget
 * Summary stats + search + card grid showing all pipeline graphs
 */

"use client";
import { Badge } from "next-vibe/ui/components/badge";
import { Button } from "next-vibe/ui/components/button";
import { Card, CardContent } from "next-vibe/ui/components/card";
import { Div } from "next-vibe/ui/components/div";
import { Activity } from "next-vibe/ui/components/icons/Activity";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { Archive } from "next-vibe/ui/components/icons/Archive";
import { GitBranch } from "next-vibe/ui/components/icons/GitBranch";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { Search } from "next-vibe/ui/components/icons/Search";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { Trash } from "next-vibe/ui/components/icons/Trash";
import { User } from "next-vibe/ui/components/icons/User";
import { X } from "next-vibe/ui/components/icons/X";
import { Input } from "next-vibe/ui/components/input";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import React, { useCallback, useMemo } from "react";

import { formatSimpleDate } from "../../core/i18n/core/localization-utils";
import { cn } from "../../unified-ui/_shared/cn";
import {
  useWidgetEndpointMutations,
  useWidgetForm,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetResponse,
  useWidgetTranslation,
  useWidgetValue,
} from "../../unified-ui/_shared/use-widget-context";
import { useDirectoryHistory } from "../../unified-ui/hooks/use-directory-history";
import { GraphOwnerType, GraphResolution } from "../enum";
import { VIBE_SENSE_GRAPHS_ALIAS } from "./constants";
import type definition from "./definition";

type GraphListResponseOutput = typeof definition.GET.types.ResponseOutput;
type GraphSummary = NonNullable<GraphListResponseOutput>["graphs"][number];

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  icon,
  accent,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  accent?: string;
}): React.JSX.Element {
  return (
    <Div
      className={cn(
        "rounded-xl border bg-card p-4 flex flex-col gap-2 transition-shadow hover:shadow-sm",
        accent,
      )}
    >
      <Div className="flex items-center justify-between">
        <Span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {label}
        </Span>
        {icon}
      </Div>
      <Span className="text-3xl font-bold tabular-nums tracking-tight">
        {value.toLocaleString()}
      </Span>
    </Div>
  );
}

// ─── Graph Card ───────────────────────────────────────────────────────────────

function GraphCard({
  graph,
  locale,
  t,
  onClick,
  onArchive,
  onDelete,
}: {
  graph: GraphSummary;
  locale: ReturnType<typeof useWidgetLocale>;
  t: ReturnType<typeof useWidgetTranslation<(typeof definition)["GET"]>>;
  onClick: () => void;
  onArchive: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  const isSystem = graph.ownerType === GraphOwnerType.SYSTEM;
  const isAdmin = graph.ownerType === GraphOwnerType.ADMIN;

  return (
    <Div className="text-start w-full">
      <Card
        className={cn(
          "overflow-hidden transition-all duration-200",
          "hover:border-primary/40 hover:shadow-md hover:-translate-y-0.5",
          graph.isActive
            ? "border-primary/20"
            : "border-border opacity-80 hover:opacity-100",
        )}
      >
        {/* Colored accent strip per owner type */}
        <Div
          className={cn(
            "h-1 w-full",
            isSystem
              ? "bg-gradient-to-r from-blue-500 to-blue-400"
              : isAdmin
                ? "bg-gradient-to-r from-orange-500 to-orange-400"
                : "bg-gradient-to-r from-muted to-muted/60",
          )}
        />
        <CardContent className="pt-3 pb-3">
          <Div className="flex items-start gap-3 min-w-0">
            {/* Icon circle */}
            <Div
              className={cn(
                "flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center mt-0.5",
                graph.isActive
                  ? "bg-primary/10 text-primary"
                  : "bg-muted text-muted-foreground",
              )}
            >
              <GitBranch className="h-4 w-4" />
            </Div>

            {/* Content */}
            <Div className="flex-1 min-w-0">
              {/* Name + active badge row */}
              <Div className="flex items-start justify-between gap-2 mb-1 min-w-0">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={onClick}
                  className="h-auto min-w-0 justify-start whitespace-normal p-0 text-start font-semibold leading-tight [overflow-wrap:anywhere] hover:bg-transparent hover:text-primary hover:underline"
                >
                  {graph.name}
                </Button>
                <Badge
                  variant={graph.isActive ? "default" : "secondary"}
                  className={cn(
                    "text-xs px-1.5 py-0 h-4.5 flex-shrink-0 mt-0.5",
                    graph.isActive &&
                      "bg-emerald-500/10 text-emerald-600 border-emerald-500/30 dark:text-emerald-400",
                  )}
                >
                  {graph.isActive ? t("widget.active") : t("widget.inactive")}
                </Badge>
              </Div>

              {/* Slug */}
              <P className="text-xs text-muted-foreground font-mono truncate mb-1.5">
                {graph.slug}
              </P>

              {/* Description */}
              {graph.description && (
                <P className="text-xs text-muted-foreground mb-2.5 line-clamp-2 leading-relaxed">
                  {graph.description}
                </P>
              )}

              {/* Footer row */}
              <Div className="flex items-center justify-between min-w-0">
                <Div className="flex items-center gap-1.5 text-muted-foreground">
                  {isSystem ? (
                    <Shield className="h-3 w-3 text-primary" />
                  ) : (
                    <User className="h-3 w-3 text-orange-500" />
                  )}
                  <Span className="text-xs capitalize font-medium">
                    {graph.ownerType === GraphOwnerType.SYSTEM
                      ? "System"
                      : isAdmin
                        ? "Admin"
                        : "User"}
                  </Span>
                </Div>
                <Div className="flex items-center gap-2 flex-shrink-0">
                  {!isSystem && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                      aria-label={t("widget.archive")}
                      onClick={onArchive}
                    >
                      <Archive className="h-3 w-3" />
                    </Button>
                  )}
                  {!isSystem && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                      aria-label={t("widget.delete")}
                      onClick={onDelete}
                    >
                      <Trash className="h-3 w-3" />
                    </Button>
                  )}
                  <Span className="text-xs text-muted-foreground">
                    {formatSimpleDate(new Date(graph.createdAt), locale)}
                  </Span>
                </Div>
              </Div>
            </Div>
          </Div>
        </CardContent>
      </Card>
    </Div>
  );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyState({
  hasSearch,
  onClear,
  onCreate,
  t,
}: {
  hasSearch: boolean;
  onClear: () => void;
  onCreate: () => void;
  t: ReturnType<typeof useWidgetTranslation<(typeof definition)["GET"]>>;
}): React.JSX.Element {
  return (
    <Div className="flex flex-col items-center justify-center py-16 gap-4">
      <Div className="w-16 h-16 rounded-2xl bg-muted/60 flex items-center justify-center">
        <GitBranch className="h-7 w-7 text-muted-foreground/50" />
      </Div>
      {hasSearch ? (
        <>
          <Div className="text-center">
            <P className="font-medium text-sm mb-1">
              {t("widget.noMatchTitle")}
            </P>
            <P className="text-xs text-muted-foreground">
              {t("widget.noMatchHint")}
            </P>
          </Div>
          <Button
            variant="outline"
            size="sm"
            onClick={onClear}
            className="gap-1.5"
          >
            <X className="h-3.5 w-3.5" />
            {t("widget.clearSearch")}
          </Button>
        </>
      ) : (
        <>
          <Div className="text-center">
            <P className="font-medium text-sm mb-1">
              {t("widget.empty").split(".")[0]}
            </P>
            <P className="text-xs text-muted-foreground max-w-[260px]">
              {t("widget.empty")}
            </P>
          </Div>
          <Button onClick={onCreate} size="sm" className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            {t("widget.createGraph")}
          </Button>
        </>
      )}
    </Div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function GraphListContainer(): React.JSX.Element {
  const locale = useWidgetLocale();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.GET>();
  const endpointMutations = useWidgetEndpointMutations();
  const form = useWidgetForm<typeof definition.GET>();

  const saveDirectoryHistory = useDirectoryHistory(
    VIBE_SENSE_GRAPHS_ALIAS,
    form?.getValues,
  );
  const search = form?.watch("search") ?? "";

  const data = useWidgetValue<typeof definition.GET>();
  const response = useWidgetResponse();
  const isError = response?.success === false;
  const isLoading = !isError && !data;
  const isLoadingFresh = endpointMutations?.read?.isLoadingFresh ?? false;
  const isFetching = endpointMutations?.read?.isFetching ?? false;
  const isRefreshing = isFetching;

  const graphs = useMemo(() => data?.graphs ?? [], [data?.graphs]);

  const stats = useMemo(() => {
    const total = graphs.length;
    const active = graphs.filter((g) => g.isActive).length;
    const system = graphs.filter(
      (g) => g.ownerType === GraphOwnerType.SYSTEM,
    ).length;
    const admin = graphs.filter(
      (g) => g.ownerType === GraphOwnerType.ADMIN,
    ).length;
    return { total, active, system, admin };
  }, [graphs]);

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleView = useCallback(
    (graph: GraphSummary): void => {
      void (async (): Promise<void> => {
        const dataDef = await import("./[id]/data/definition");
        saveDirectoryHistory();
        navigation.push(dataDef.default.GET, {
          urlPathParams: { id: graph.id },
          data: { resolution: GraphResolution.ONE_DAY },
        });
      })();
    },
    [navigation, saveDirectoryHistory],
  );

  const handleCreate = useCallback((): void => {
    void (async (): Promise<void> => {
      const editDef = await import("./[id]/edit/definition");
      saveDirectoryHistory();
      navigation.push(editDef.default.PUT, {
        urlPathParams: { id: "new" },
        onSuccessCallback: () => {
          void endpointMutations?.read?.refetch?.();
        },
      });
    })();
  }, [navigation, endpointMutations, saveDirectoryHistory]);

  const handleArchive = useCallback(
    (graph: GraphSummary): void => {
      void (async (): Promise<void> => {
        const archiveDef = await import("./[id]/archive/definition");
        navigation.push(archiveDef.default.POST, {
          urlPathParams: { id: graph.id },
          renderInModal: true,
          onSuccessCallback: () => {
            void endpointMutations?.read?.refetch?.();
          },
        });
      })();
    },
    [navigation, endpointMutations],
  );

  const handleDelete = useCallback(
    (graph: GraphSummary): void => {
      void (async (): Promise<void> => {
        const deleteDef = await import("./[id]/delete/definition");
        navigation.push(deleteDef.default.DELETE, {
          urlPathParams: { id: graph.id },
          renderInModal: true,
          onSuccessCallback: () => {
            void endpointMutations?.read?.refetch?.();
          },
        });
      })();
    },
    [navigation, endpointMutations],
  );

  const handleRefresh = useCallback((): void => {
    void endpointMutations?.read?.refetch?.();
  }, [endpointMutations]);

  // ── Loading ──────────────────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <Div className="flex flex-col gap-3 p-4 animate-pulse">
        <Div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Div key={i} className="h-[88px] rounded-xl bg-muted" />
          ))}
        </Div>
        <Div className="h-9 rounded-lg bg-muted w-full" />
        <Div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Div key={i} className="h-[120px] rounded-xl bg-muted" />
          ))}
        </Div>
      </Div>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────────

  if (isError) {
    return (
      <Div
        role="alert"
        className="flex flex-col items-center justify-center gap-4 py-16"
      >
        <Div className="w-14 h-14 rounded-2xl bg-destructive/10 flex items-center justify-center">
          <AlertCircle className="h-6 w-6 text-destructive" />
        </Div>
        <Div className="text-center">
          <P className="font-medium text-sm text-destructive mb-1">
            {t("widget.error")}
          </P>
        </Div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={isFetching}
          className="gap-1.5"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t("widget.refresh")}
        </Button>
      </Div>
    );
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("list.container.title")}
        titleAccessory={
          graphs.length > 0 ? (
            <Badge variant="secondary" className="text-xs">
              {graphs.length}
            </Badge>
          ) : undefined
        }
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleRefresh}
              aria-label={t("widget.refresh")}
            >
              <RefreshCw
                className={cn("h-4 w-4", isRefreshing && "animate-spin")}
              />
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleCreate}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              {t("widget.createGraph")}
            </Button>
          </>
        }
      />

      {/* Stat cards */}
      {graphs.length > 0 && (
        <Div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard
            label={t("widget.stats.total")}
            value={stats.total}
            icon={<GitBranch className="h-4 w-4 text-muted-foreground" />}
          />
          <StatCard
            label={t("widget.stats.active")}
            value={stats.active}
            icon={<Activity className="h-4 w-4 text-emerald-500" />}
            accent="border-emerald-500/20"
          />
          <StatCard
            label={t("widget.stats.system")}
            value={stats.system}
            icon={<Shield className="h-4 w-4 text-primary" />}
            accent="border-blue-500/20"
          />
          <StatCard
            label={t("widget.stats.admin")}
            value={stats.admin}
            icon={<User className="h-4 w-4 text-orange-500" />}
            accent="border-orange-500/20"
          />
        </Div>
      )}

      {/* Search bar */}
      <Div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          aria-label={t("widget.searchPlaceholder")}
          value={search}
          onChangeText={(v) => form?.setValue("search", v)}
          placeholder={t("widget.searchPlaceholder")}
          className="pl-9 pr-9 h-9"
        />
        {search && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            aria-label={t("widget.clearSearch")}
            onClick={() => form?.setValue("search", "")}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </Div>

      {/* Graph grid or empty state */}
      {graphs.length > 0 ? (
        <>
          {search && (
            <P className="text-xs text-muted-foreground">
              {graphs.length} {t("widget.searchResults")} &ldquo;
              {search}&rdquo;
            </P>
          )}
          <Div
            className={cn(
              "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4",
              isFetching && !isLoadingFresh && "opacity-50 pointer-events-none",
            )}
          >
            {graphs.map((graph) => (
              <GraphCard
                key={graph.id}
                graph={graph}
                locale={locale}
                t={t}
                onClick={() => handleView(graph)}
                onArchive={() => handleArchive(graph)}
                onDelete={() => handleDelete(graph)}
              />
            ))}
          </Div>
        </>
      ) : (
        <EmptyState
          hasSearch={search.trim().length > 0}
          onClear={() => form?.setValue("search", "")}
          onCreate={handleCreate}
          t={t}
        />
      )}
    </WidgetShell>
  );
}
