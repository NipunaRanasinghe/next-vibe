/**
 * Journey Variants Widget
 * A/B testing variant management with weight distribution bar,
 * inline weight editing, and active/inactive toggles.
 */

"use client";

import { Button } from "next-vibe/ui/components/button";
import { Card, CardContent } from "next-vibe/ui/components/card";
import { Div } from "next-vibe/ui/components/div";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { Check } from "next-vibe/ui/components/icons/Check";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { Input } from "next-vibe/ui/components/input";
import { Span } from "next-vibe/ui/components/span";
import { Switch } from "next-vibe/ui/components/switch";
import { P } from "next-vibe/ui/components/typography";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import {
  useWidgetContext,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import React, { useCallback, useState } from "react";

import type definition from "./definition";

// ── Types ────────────────────────────────────────────────────────────────────

type VariantItem =
  (typeof definition.GET.types.ResponseOutput)["items"][number];

interface VariantEdit {
  active?: boolean;
  weight?: number;
}

// ── Colors for weight distribution bar ───────────────────────────────────────

const VARIANT_COLORS = [
  "bg-blue-500",
  "bg-green-500",
  "bg-purple-500",
  "bg-orange-500",
  "bg-pink-500",
  "bg-cyan-500",
  "bg-yellow-500",
  "bg-red-500",
];

// ── Component ────────────────────────────────────────────────────────────────

export function JourneyVariantsWidget(): React.JSX.Element {
  const { endpointMutations } = useWidgetContext();
  const t = useWidgetTranslation<typeof definition.GET>();
  const data = useWidgetValue<typeof definition.GET>();
  const items = data?.items ?? [];

  const [edits, setEdits] = useState<Map<string, VariantEdit>>(new Map());
  const [isSaving, setIsSaving] = useState(false);

  const hasEdits = edits.size > 0;

  // Get effective value (edited or original)
  const getEffectiveActive = useCallback(
    (item: VariantItem): boolean => edits.get(item.id)?.active ?? item.active,
    [edits],
  );
  const getEffectiveWeight = useCallback(
    (item: VariantItem): number => edits.get(item.id)?.weight ?? item.weight,
    [edits],
  );

  // Update a single field for a variant
  const setEdit = useCallback(
    (id: string, key: keyof VariantEdit, value: boolean | number) => {
      setEdits((prev) => {
        const next = new Map(prev);
        const existing = next.get(id) ?? {};
        next.set(id, { ...existing, [key]: value });
        return next;
      });
    },
    [],
  );

  // Save all edits via PATCH
  const updateMutation = endpointMutations?.update;
  const handleSave = useCallback(async () => {
    if (!updateMutation || edits.size === 0) {
      return;
    }
    setIsSaving(true);
    for (const [id, changes] of edits) {
      await updateMutation.submit({ id, ...changes });
    }
    setEdits(new Map());
    setIsSaving(false);
  }, [edits, updateMutation]);

  // Compute active weights for distribution bar
  const activeItems = items.filter((item) => getEffectiveActive(item));
  const totalWeight = activeItems.reduce(
    (sum, item) => sum + getEffectiveWeight(item),
    0,
  );

  return (
    <WidgetShell layout="page">
      <WidgetHeader
        size="page"
        title={t("widget.title")}
        titleAccessory={
          <Span className="text-sm text-muted-foreground">
            {data?.total ?? 0} {t("get.response.total")}
          </Span>
        }
        actions={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => endpointMutations?.read?.refetch?.()}
            title={t("widget.refresh")}
            aria-label={t("widget.refresh")}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        }
      />

      {/* Empty state */}
      {items.length === 0 && (
        <Div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
          {t("widget.noVariants")}
        </Div>
      )}

      {/* Weight Distribution Bar */}
      {activeItems.length > 0 && (
        <Div className="flex flex-col gap-2">
          {/* Stacked bar */}
          <Div className="flex h-6 rounded-lg overflow-hidden">
            {activeItems.map((item, idx) => {
              const w = getEffectiveWeight(item);
              const pct = totalWeight > 0 ? (w / totalWeight) * 100 : 0;
              return (
                <Div
                  key={item.id}
                  style={{ width: `${pct}%`, minWidth: pct > 0 ? 20 : 0 }}
                >
                  <Div
                    className={`${VARIANT_COLORS[idx % VARIANT_COLORS.length]} h-full flex items-center justify-center text-white text-xs font-medium transition-all`}
                  >
                    {pct >= 10 ? `${Math.round(pct)}%` : ""}
                  </Div>
                </Div>
              );
            })}
          </Div>
          {/* Legend + total */}
          <Div className="flex items-center gap-3 flex-wrap">
            {activeItems.map((item, idx) => (
              <Div key={item.id} className="flex items-center gap-1">
                <Div
                  className={`h-2.5 w-2.5 rounded-sm ${VARIANT_COLORS[idx % VARIANT_COLORS.length]}`}
                />
                <Span className="text-xs">{item.displayName}</Span>
              </Div>
            ))}
            <Span className="text-xs text-muted-foreground ml-auto">
              {t("widget.weightLabel")}: {totalWeight}
            </Span>
            {totalWeight !== 100 && (
              <Span className="text-xs text-warning flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
              </Span>
            )}
          </Div>
        </Div>
      )}

      {/* Variant list */}
      {items.length > 0 && (
        <Div className="flex flex-col gap-2">
          {items.map((item, idx) => {
            const isActive = getEffectiveActive(item);
            const weight = getEffectiveWeight(item);
            const hasErrors = item.checkErrors.length > 0;

            return (
              <Card
                key={item.id}
                className={!isActive ? "opacity-60" : undefined}
              >
                <CardContent className="flex flex-col gap-2 py-3 px-4">
                  {/* Main row */}
                  <Div className="flex items-center gap-3 flex-wrap">
                    {/* Color dot */}
                    <Div
                      className={`h-3 w-3 rounded-full flex-shrink-0 ${
                        isActive
                          ? VARIANT_COLORS[idx % VARIANT_COLORS.length]
                          : "bg-muted"
                      }`}
                    />

                    {/* Display name */}
                    <Span className="font-medium text-sm flex-1 min-w-0 truncate">
                      {item.displayName}
                    </Span>

                    {/* Variant key badge */}
                    <Span className="text-xs font-mono bg-muted px-2 py-0.5 rounded hidden sm:inline">
                      {item.variantKey}
                    </Span>

                    {/* Check errors badge */}
                    {hasErrors && (
                      <Span className="text-xs bg-destructive/10 text-destructive px-2 py-0.5 rounded flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        {item.checkErrors.length} {t("widget.checkErrorsLabel")}
                      </Span>
                    )}

                    {/* Weight input */}
                    <Div className="flex items-center gap-1.5">
                      <Span className="text-xs text-muted-foreground">
                        {t("widget.weightLabel")}:
                      </Span>
                      <Input
                        type="number"
                        min={1}
                        max={100}
                        value={weight}
                        aria-label={`${t("widget.weightLabel")}: ${item.displayName}`}
                        onChange={(e) => {
                          const num = e.target.value;
                          if (!Number.isNaN(num) && num >= 1 && num <= 100) {
                            setEdit(item.id, "weight", num);
                          }
                        }}
                        className="w-16 h-7 text-sm text-center font-mono"
                      />
                    </Div>

                    {/* Active toggle */}
                    <Div className="flex items-center gap-1.5">
                      <Switch
                        checked={isActive}
                        aria-label={`${t("widget.activeLabel")}: ${item.displayName}`}
                        onCheckedChange={(checked) =>
                          setEdit(item.id, "active", checked)
                        }
                      />
                      <Span className="text-xs text-muted-foreground w-14">
                        {isActive
                          ? t("widget.activeLabel")
                          : t("widget.inactiveLabel")}
                      </Span>
                    </Div>
                  </Div>

                  {/* Description */}
                  {item.description && (
                    <P className="text-xs text-muted-foreground pl-6">
                      {item.description}
                    </P>
                  )}

                  {/* Check errors */}
                  {hasErrors && (
                    <Div className="rounded bg-destructive/10 p-2 ml-6">
                      {item.checkErrors.map((err, i) => (
                        <Span
                          key={i}
                          className="text-xs text-destructive block"
                        >
                          {err}
                        </Span>
                      ))}
                    </Div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </Div>
      )}

      {/* Actions bar */}
      {hasEdits && (
        <Div className="flex items-center gap-3 pt-2 border-t">
          <Span className="text-xs text-muted-foreground">
            {edits.size} {t("widget.unsavedChanges")}
          </Span>
          <Button
            size="sm"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className="ml-auto"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                {t("widget.saving")}
              </>
            ) : (
              <>
                <Check className="h-4 w-4 mr-1" />
                {t("widget.saveChanges")}
              </>
            )}
          </Button>
        </Div>
      )}
    </WidgetShell>
  );
}
