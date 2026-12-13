/**
 * System Settings Widget
 * Grouped accordion view with health badges, type-aware edit inputs, save/restart buttons
 */

"use client";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import { ChevronRight } from "next-vibe/ui/components/icons/ChevronRight";
import { Lock } from "next-vibe/ui/components/icons/Lock";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { Save } from "next-vibe/ui/components/icons/Save";
import { Server } from "next-vibe/ui/components/icons/Server";
import { Settings } from "next-vibe/ui/components/icons/Settings";
import { ShieldPlus } from "next-vibe/ui/components/icons/ShieldPlus";
import { Sparkles } from "next-vibe/ui/components/icons/Sparkles";
import { Wand2 } from "next-vibe/ui/components/icons/Wand2";
import type { InputChangeEvent } from "next-vibe/ui/components/input";
import { Input } from "next-vibe/ui/components/input";
import { Link } from "next-vibe/ui/components/link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import { Switch } from "next-vibe/ui/components/switch";
import { WidgetHeader } from "next-vibe/ui/components/widget-header";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { storage } from "next-vibe/ui/lib/storage";
import type { JSX } from "react";
import React, { useCallback, useEffect, useState } from "react";

import { SETUP_PATH_SEGMENT } from "../../identity/setup-state";
import { ServerFramework } from "../../platforms/web/enum";
import { cn } from "../../unified-ui/_shared/cn";
import {
  useWidgetContext,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "../../unified-ui/_shared/use-widget-context";
import { EndpointsPage } from "../../unified-ui/renderers/web/EndpointsPage";
import {
  WIZARD_DISMISSED_STORAGE_KEY,
  WIZARD_PROGRESS_DONE,
  WIZARD_PROGRESS_STORAGE_KEY,
} from "./constants";
import type endpoints from "./definition";
import exportEnvEndpoints from "./export-env/definition";

const SettingsWizard = React.lazy(() =>
  import("./widget-wizard").then((m) => ({
    default: m.SettingsWizard,
  })),
);

type Module = (typeof endpoints.GET.types.ResponseOutput)["modules"][number];
type Setting = Module["settings"][number];

const MODULE_LABEL_KEYS: Record<string, Parameters<SettingsT>[0]> = {
  env: "widget.moduleLabels.env",
  agent: "widget.moduleLabels.agent",
  leadsCampaigns: "widget.moduleLabels.leadsCampaigns",
  messenger: "widget.moduleLabels.messenger",
  imap: "widget.moduleLabels.imap",
  payment: "widget.moduleLabels.payment",
  sms: "widget.moduleLabels.sms",
  serverSystem: "widget.moduleLabels.serverSystem",
};

function isBooleanValue(value: string): boolean {
  return value === "true" || value === "false";
}

function generateSecret(type: "hex32" | "hex64"): string {
  const bytes = type === "hex64" ? 32 : 16;
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type SettingsT = ReturnType<typeof useWidgetTranslation<typeof endpoints.GET>>;

function SettingFieldInput({
  setting,
  editedValue,
  onEdit,
  t,
}: {
  setting: Setting;
  editedValue: string | undefined;
  onEdit: (key: string, value: string) => void;
  t: SettingsT;
}): JSX.Element {
  const isEdited = editedValue !== undefined;
  const displayValue = isEdited ? editedValue : setting.value;

  // Sensitive fields always get password input
  if (setting.isSensitive) {
    return (
      <Div className="flex items-center gap-1.5 w-full">
        <Input
          aria-label={setting.key}
          className={cn(
            "h-7 text-xs font-mono flex-1",
            isEdited && "border-primary",
          )}
          type="password"
          value={isEdited ? displayValue : ""}
          placeholder={
            // eslint-disable-next-line i18next/no-literal-string
            setting.isConfigured ? "••••••••" : ""
          }
          onChange={(e: InputChangeEvent<"password">): void =>
            onEdit(setting.key, e.target.value ?? "")
          }
        />
        {setting.autoGenerate && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 shrink-0 text-xs"
            onClick={(): void =>
              onEdit(setting.key, generateSecret(setting.autoGenerate!))
            }
          >
            <Sparkles className="h-3 w-3 mr-1" />
            {t("widget.generate")}
          </Button>
        )}
      </Div>
    );
  }

  // Select dropdown
  if (
    setting.fieldType === "select" &&
    setting.options &&
    setting.options.length > 0
  ) {
    return (
      <Select
        value={displayValue}
        onValueChange={(v: string): void => onEdit(setting.key, v)}
      >
        <SelectTrigger
          aria-label={setting.key}
          className={cn("h-7 text-xs font-mono", isEdited && "border-primary")}
        >
          <SelectValue placeholder={t("widget.selectPlaceholder")} />
        </SelectTrigger>
        <SelectContent>
          {setting.options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  // Boolean switch
  if (
    setting.fieldType === "boolean" ||
    (!setting.fieldType && isBooleanValue(displayValue))
  ) {
    const checked = displayValue === "true";
    return (
      <Div className="flex items-center gap-2">
        <Switch
          aria-label={setting.key}
          checked={checked}
          onCheckedChange={(v: boolean): void =>
            onEdit(setting.key, v ? "true" : "false")
          }
        />
        <Span className="text-xs text-muted-foreground font-mono">
          {checked ? t("widget.boolTrue") : t("widget.boolFalse")}
        </Span>
      </Div>
    );
  }

  // Log path: switch to enable/disable + path input when enabled
  if (setting.fieldType === "log-path") {
    const enabled = displayValue !== "false";
    const pathValue = enabled ? displayValue : ".tmp";
    return (
      <Div className="flex items-center gap-2 w-full">
        <Switch
          aria-label={setting.key}
          checked={enabled}
          onCheckedChange={(v: boolean): void =>
            onEdit(setting.key, v ? pathValue : "false")
          }
        />
        {enabled ? (
          <Input
            aria-label={setting.key}
            className={cn(
              "h-7 text-xs font-mono flex-1",
              isEdited && "border-primary",
            )}
            value={pathValue}
            placeholder=".tmp"
            onChange={(e: InputChangeEvent): void =>
              onEdit(setting.key, (e.target.value ?? "") || ".tmp")
            }
          />
        ) : (
          <Span className="text-xs text-muted-foreground">
            {t("widget.logPathDisabled")}
          </Span>
        )}
      </Div>
    );
  }

  // Text input (all env values are strings - fieldType is just metadata)
  return (
    <Input
      aria-label={setting.key}
      className={cn("h-7 text-xs font-mono", isEdited && "border-primary")}
      value={displayValue}
      placeholder={setting.example || setting.comment || ""}
      onChange={(e: InputChangeEvent): void =>
        onEdit(setting.key, e.target.value ?? "")
      }
    />
  );
}

function SettingRow({
  setting,
  isWritable,
  editedValue,
  onEdit,
  t,
}: {
  setting: Setting;
  isWritable: boolean;
  editedValue: string | undefined;
  onEdit: (key: string, value: string) => void;
  t: SettingsT;
}): JSX.Element {
  return (
    <Div className="flex flex-col gap-1 px-4 py-2 border-b last:border-b-0 text-sm">
      <Div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
        <Div className="flex min-w-0 items-center gap-1.5 sm:w-64 sm:shrink-0">
          {setting.isSensitive && !setting.isEncrypted && (
            <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
          )}
          {setting.isSensitive && setting.isEncrypted && (
            <ShieldPlus className="h-3 w-3 text-success shrink-0" />
          )}
          <Span className="font-mono text-xs text-muted-foreground truncate">
            {setting.key}
          </Span>
          {setting.onboardingRequired && (
            <Span className="text-xs px-1 py-0.5 rounded bg-warning/10 text-warning shrink-0">
              {t("widget.required")}
            </Span>
          )}
        </Div>

        <Div className="flex-1 min-w-0">
          {isWritable ? (
            <SettingFieldInput
              setting={setting}
              editedValue={editedValue}
              onEdit={onEdit}
              t={t}
            />
          ) : (
            <Span
              className={cn(
                "font-mono text-xs truncate block",
                !setting.isConfigured && "text-destructive",
              )}
            >
              {setting.isConfigured
                ? (editedValue ?? setting.value)
                : t("widget.notSet")}
            </Span>
          )}
        </Div>
      </Div>

      {setting.comment && (
        <Span className="text-xs text-muted-foreground pl-0 leading-tight">
          {setting.comment}
        </Span>
      )}
    </Div>
  );
}

function ModuleCard({
  module,
  isWritable,
  edits,
  onEdit,
  t,
}: {
  module: Module;
  isWritable: boolean;
  edits: Record<string, string>;
  onEdit: (key: string, value: string) => void;
  t: SettingsT;
}): JSX.Element {
  const [expanded, setExpanded] = useState(true);
  const labelKey = MODULE_LABEL_KEYS[module.name];
  const label = labelKey ? t(labelKey) : module.name;

  const allConfigured = module.configuredCount === module.totalCount;
  const noneConfigured = module.configuredCount === 0;
  const healthColor = allConfigured
    ? "bg-success/10 text-success"
    : noneConfigured
      ? "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
      : "bg-warning/10 text-warning";
  const healthLabel = allConfigured
    ? t("widget.configured")
    : noneConfigured
      ? t("widget.notConfigured")
      : t("widget.partial");

  return (
    <Div className="rounded-lg border bg-card overflow-hidden">
      <Button
        variant="ghost"
        size="unset"
        className="flex items-center gap-3 p-3 w-full hover:bg-muted/30 transition-colors rounded-none justify-start"
        onClick={(): void => setExpanded((v) => !v)}
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4 shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0" />
        )}
        <Span className="font-medium flex-1 text-left">{label}</Span>
        <Span
          className={cn(
            "text-xs px-2 py-0.5 rounded-full font-medium",
            healthColor,
          )}
        >
          {module.configuredCount}/{module.totalCount}
        </Span>
        <Span
          className={cn(
            "text-xs px-2 py-0.5 rounded-full font-medium",
            healthColor,
          )}
        >
          {healthLabel}
        </Span>
      </Button>

      {expanded && (
        <Div className="border-t">
          {module.settings.map((setting) => (
            <SettingRow
              key={setting.key}
              setting={setting}
              isWritable={isWritable}
              editedValue={edits[setting.key]}
              onEdit={onEdit}
              t={t}
            />
          ))}
        </Div>
      )}
    </Div>
  );
}

export function SystemSettingsWidget(): JSX.Element {
  const value = useWidgetValue<typeof endpoints.GET>();
  const t = useWidgetTranslation<typeof endpoints.GET>();
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const platform = useWidgetPlatform();
  const { endpointMutations } = useWidgetContext();
  const isLoading = endpointMutations?.read?.isLoading ?? value === undefined;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [pendingRestart, setPendingRestart] = useState(false);
  const [applying, setApplying] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showWizard, setShowWizard] = useState(false);

  // Reopen the wizard after the reload that follows one of its saved steps
  useEffect(() => {
    if (!value) {
      return;
    }
    void (async (): Promise<void> => {
      const dismissed = !!(await storage.getItem(
        WIZARD_DISMISSED_STORAGE_KEY,
        logger,
      ));
      // A saved wizard step restarts the dev server and reloads the page.
      // Reopen the wizard where the user was, even though the step just
      // fixed the onboarding issue that opened it.
      const progress = await storage.getItem(
        WIZARD_PROGRESS_STORAGE_KEY,
        logger,
      );
      const inProgress = !!progress && progress !== WIZARD_PROGRESS_DONE;
      // First-run setup lives on the /setup page (the banner links there);
      // this wizard only opens by itself to resume a run started here.
      if (inProgress && !dismissed) {
        setShowWizard(true);
      }
    })();
  }, [value, logger]);

  const modules = value?.modules ?? [];
  const isWritable = value?.isWritable ?? false;
  const isDevMode = value?.isDevMode ?? false;
  const needsOnboarding = value?.needsOnboarding ?? false;
  const onboardingIssues = value?.onboardingIssues ?? [];

  const handleEdit = useCallback((key: string, newValue: string): void => {
    setEdits((prev) => ({ ...prev, [key]: newValue }));
  }, []);

  const hasEdits = Object.keys(edits).length > 0;

  const handleSave = useCallback(async (): Promise<void> => {
    if (!hasEdits || !user) {
      return;
    }
    setSaving(true);
    try {
      const filtered: Record<string, string> = {};
      for (const [key, val] of Object.entries(edits)) {
        if (val !== "") {
          filtered[key] = val;
        }
      }
      const { apiClient } = await import("../../unified-ui/hooks/store");
      const endpointsDef = await import("./definition");
      await apiClient.mutate(
        endpointsDef.PATCH,
        logger,
        user,
        filtered,
        undefined,
        locale,
      );
      setEdits({});
      setPendingRestart(true);
      void endpointMutations?.read?.refetch?.();
    } finally {
      setSaving(false);
    }
  }, [edits, hasEdits, user, logger, locale, endpointMutations]);

  const handleApplyRestart = useCallback(async (): Promise<void> => {
    if (!user) {
      return;
    }
    setApplying(true);
    try {
      const { apiClient } = await import("../../unified-ui/hooks/store");
      const rebuildDef = await import("../../platforms/web/rebuild/definition");
      await apiClient.mutate(
        rebuildDef.default.POST,
        logger,
        user,
        { framework: ServerFramework.NEXT, webpack: true },
        undefined,
        locale,
      );
      setPendingRestart(false);
    } finally {
      setApplying(false);
    }
  }, [user, logger, locale]);

  return (
    <Div className="flex flex-col gap-0">
      {/* Header */}
      <Div className="flex min-w-0 flex-col gap-3 border-b p-4 md:flex-row md:items-center">
        <Div className="flex min-w-0 flex-1 items-start gap-2">
          <Settings className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
          <Div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            <Span className="text-base font-semibold">{t("widget.title")}</Span>
            <Span className="text-xs text-muted-foreground">
              {t("widget.subtitle")}
            </Span>
          </Div>
        </Div>
        <Div className="flex min-w-0 flex-wrap gap-2">
          {!showWizard && (
            <Button
              variant="outline"
              size="sm"
              className="h-auto min-h-8 max-w-full whitespace-normal text-start"
              onClick={(): void => setShowExport((v) => !v)}
            >
              <Server className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              {t("widget.exportProd")}
            </Button>
          )}
          <Button
            variant={showWizard ? "default" : "outline"}
            size="sm"
            className="h-auto min-h-8 max-w-full whitespace-normal text-start"
            onClick={(): void => {
              if (showWizard) {
                void storage.setItem(WIZARD_DISMISSED_STORAGE_KEY, "1", logger);
                void storage.removeItem(WIZARD_PROGRESS_STORAGE_KEY, logger);
                setShowWizard(false);
                setShowExport(false);
              } else {
                // Restarting the wizard starts from step one.
                void storage.removeItem(WIZARD_PROGRESS_STORAGE_KEY, logger);
                setShowWizard(true);
                setShowExport(false);
              }
            }}
          >
            <Wand2 className="mr-1.5 h-3.5 w-3.5 shrink-0" />
            {showWizard
              ? t("wizard.viewAllSettings")
              : t("widget.restartWizard")}
          </Button>
        </Div>
      </Div>

      {/* Export for Production panel */}
      {showExport && (
        <Div className="border-b">
          <EndpointsPage
            logger={logger}
            endpoint={exportEnvEndpoints}
            locale={locale}
            user={user}
            platform={platform}
          />
        </Div>
      )}

      {/* Setup Wizard (replaces main content when active) */}
      {showWizard && value && (
        <React.Suspense fallback={null}>
          <SettingsWizard
            data={value}
            onDone={(): void => setShowWizard(false)}
          />
        </React.Suspense>
      )}

      {!showWizard && (
        <>
          {/* Banners */}
          {isLoading && (
            <Div className="flex items-center gap-2 px-4 py-2 bg-muted/50 border-b text-sm text-muted-foreground animate-pulse">
              {t("widget.loading")}
            </Div>
          )}
          {!isLoading && !isWritable && (
            <Div className="flex items-center gap-2 px-4 py-2 bg-muted/50 border-b text-sm text-muted-foreground">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              {t("widget.readOnlyBanner")}
            </Div>
          )}

          {needsOnboarding && (
            <Div className="flex items-center gap-2 px-4 py-2 bg-warning/10 border-b text-sm text-warning">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <Div className="flex flex-col">
                <Span>{t("widget.onboardingBanner")}</Span>
                {onboardingIssues.map((issue) => (
                  <Span key={issue} className="text-xs opacity-80">
                    {issue}
                  </Span>
                ))}
              </Div>
              {isWritable && (
                <Button variant="outline" size="sm" className="ml-auto" asChild>
                  <Link href={`/${locale}/${SETUP_PATH_SEGMENT}`}>
                    {t("widget.openSetup")}
                  </Link>
                </Button>
              )}
            </Div>
          )}

          {/* Module cards */}
          <Div className="flex flex-col gap-2 p-4">
            {modules.map((module) => (
              <ModuleCard
                key={module.name}
                module={module}
                isWritable={isWritable}
                edits={edits}
                onEdit={handleEdit}
                t={t}
              />
            ))}
          </Div>

          {/* Restart banner */}
          {pendingRestart && (
            <Div className="flex items-center gap-2 px-4 py-3 bg-info/10 border-t text-sm text-info">
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              <Span className="flex-1">
                {isDevMode
                  ? t("widget.devRestartHint")
                  : t("widget.restartRequired")}
              </Span>
              {!isDevMode && (
                <Button
                  size="sm"
                  disabled={applying}
                  onClick={handleApplyRestart}
                >
                  {applying ? t("widget.applying") : t("widget.apply")}
                </Button>
              )}
            </Div>
          )}

          {/* Save bar - always visible when writable */}
          {isWritable && (
            <Div className="sticky bottom-0 flex items-center justify-end gap-2 px-4 py-3 bg-background border-t">
              {hasEdits && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={(): void => setEdits({})}
                >
                  {t("widget.cancel")}
                </Button>
              )}
              <Button
                size="sm"
                disabled={!hasEdits || saving}
                onClick={handleSave}
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                {saving ? t("widget.saving") : t("widget.save")}
              </Button>
            </Div>
          )}
        </>
      )}
    </Div>
  );
}

/** The CLI override provides its terminal editor. The web editor belongs to GET. */
export function SystemSettingsPatchWidget(): JSX.Element {
  const t = useWidgetTranslation<typeof endpoints.PATCH>();
  const value = useWidgetValue<typeof endpoints.PATCH>();
  const navigation = useWidgetNavigation();
  const interactive = useWidgetIsInteractive();
  const responseOnly = useWidgetResponseOnly();

  return (
    <WidgetShell>
      <WidgetHeader title={t("patch.title")} />
      {value?.resultMessage && <Span>{value.resultMessage}</Span>}
      {interactive && !responseOnly && (
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            const settings = await import("./definition");
            navigation.push(settings.default.GET, {});
          }}
        >
          {t("get.title")}
        </Button>
      )}
    </WidgetShell>
  );
}
