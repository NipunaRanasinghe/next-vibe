/**
 * Installer window: step rail on the left, the active screen on the right.
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Languages } from "next-vibe/ui/components/icons/Languages";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Moon } from "next-vibe/ui/components/icons/Moon";
import { Sun } from "next-vibe/ui/components/icons/Sun";
import { Image } from "next-vibe/ui/components/image";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import {
  addRootClass,
  removeRootClass,
  setDocumentLang,
} from "next-vibe/ui/lib/css-vars";
import type { JSX } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { scopedTranslation } from "../i18n";
import type {
  FolderCheck,
  InstallerInfo,
  InstallState,
  LogLine,
  ScriptStep,
} from "../protocol";
import iconLight from "./assets/unbottled-icon.png";
import iconDark from "./assets/unbottled-icon-white.png";
import {
  getBridge,
  LANGUAGE_OPTIONS,
  loadPrefs,
  matchLocale,
  savePrefs,
} from "./bridge";
import type { ScreenId } from "./components";
import { StepRail } from "./components";
import { ConfigureScreen } from "./screens/configure";
import { FinishScreen } from "./screens/finish";
import { FolderScreen } from "./screens/folder";
import { LaunchScreen } from "./screens/launch";
import { LauncherScreen } from "./screens/launcher";
import { SourceScreen } from "./screens/source";
import { ToolsScreen } from "./screens/tools";
import { WelcomeScreen } from "./screens/welcome";
import type { ConfigDraft, InstallerStore, SourceMode } from "./store";
import {
  DEFAULT_PORT,
  DEFAULT_REPO_NAME,
  EMPTY_CONFIG,
  InstallerContext,
} from "./store";

const MAX_LOG_LINES = 600;

function applyTheme(dark: boolean): void {
  addRootClass(dark ? "dark" : "light");
  removeRootClass(dark ? "light" : "dark");
}

export function App(): JSX.Element {
  const bridge = getBridge();
  const prefs = useMemo(() => loadPrefs(), []);
  const [info, setInfo] = useState<InstallerInfo | null>(null);
  const [locale, setLocale] = useState<CountryLanguage>(
    prefs.locale ?? "en-US",
  );
  const [dark, setDark] = useState<boolean>(prefs.dark ?? false);
  const [screen, setScreen] = useState<ScreenId>("welcome");
  const [launcher, setLauncher] = useState(false);
  const [folder, setFolder] = useState<FolderCheck | null>(null);
  const [installState, setInstallState] = useState<InstallState | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [sourceMode, setSourceMode] = useState<SourceMode>("public");
  const [repoName, setRepoName] = useState(DEFAULT_REPO_NAME);
  const [privateRepoUrl, setPrivateRepoUrl] = useState("");
  const [config, setConfig] = useState<ConfigDraft>(EMPTY_CONFIG);

  const { t } = scopedTranslation.scopedT(locale);

  useEffect(() => {
    if (!bridge) {
      return undefined;
    }
    const load = async (): Promise<void> => {
      const loaded = await bridge.info();
      setInfo(loaded);
      setLauncher(loaded.existing !== null);
      if (!prefs.locale) {
        setLocale(matchLocale(loaded.osLocale));
      }
      if (prefs.dark === null) {
        setDark(loaded.prefersDark);
      }
    };
    void load();
    const offLog = bridge.onLog((line) => {
      setLogs((previous) => [...previous, line].slice(-MAX_LOG_LINES));
    });
    const offState = bridge.onState(setInstallState);
    return (): void => {
      offLog();
      offState();
    };
  }, [bridge, prefs]);

  useEffect(() => {
    applyTheme(dark);
  }, [dark]);

  useEffect(() => {
    setDocumentLang(locale.split("-")[0] ?? "en");
  }, [locale]);

  const pushLog = useCallback((line: LogLine): void => {
    setLogs((previous) => [...previous, line].slice(-MAX_LOG_LINES));
  }, []);

  const runSteps = useCallback(
    async (steps: ScriptStep[], installDir?: string) => {
      const dir = installDir ?? folder?.path ?? "";
      if (!bridge) {
        return {
          ok: false,
          cancelled: false,
          state: null,
          error: "",
          hint: "",
        };
      }
      const result = await bridge.run({
        installDir: dir,
        steps,
        port: DEFAULT_PORT,
      });
      if (result.state) {
        setInstallState(result.state);
      }
      return result;
    },
    [bridge, folder],
  );

  if (!bridge || !info) {
    return (
      <Div className="flex h-full items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </Div>
    );
  }

  const store: InstallerStore = {
    t,
    locale,
    info,
    bridge,
    go: setScreen,
    folder,
    setFolder,
    installState,
    logs,
    pushLog,
    runSteps,
    sourceMode,
    setSourceMode,
    repoName,
    setRepoName,
    privateRepoUrl,
    setPrivateRepoUrl,
    config,
    setConfig,
    leaveLauncher: (): void => {
      setLauncher(false);
      setScreen("folder");
    },
  };

  const changeLocale = (next: CountryLanguage): void => {
    setLocale(next);
    savePrefs({ locale: next, dark });
  };
  const toggleTheme = (): void => {
    setDark(!dark);
    savePrefs({ locale, dark: !dark });
  };

  return (
    <InstallerContext.Provider value={store}>
      <Div className="flex h-full bg-background text-foreground">
        <Div className="flex w-64 shrink-0 flex-col justify-between border-r border-border bg-muted/30 px-4 py-6">
          <Div className="flex flex-col gap-8">
            <Div className="flex items-center gap-3 px-2">
              <Image
                src={dark ? iconDark : iconLight}
                alt={t("app.name")}
                width={36}
                height={36}
                className="h-9 w-9 object-contain"
              />
              <Div className="flex flex-col leading-tight">
                <Span className="text-base font-bold">{t("app.name")}</Span>
                <Span className="text-xs text-muted-foreground">
                  {t("app.tagline")}
                </Span>
              </Div>
            </Div>
            {!launcher && <StepRail current={screen} t={t} />}
          </Div>
          <Div className="flex flex-col gap-2">
            <Select<CountryLanguage>
              value={locale}
              onValueChange={changeLocale}
            >
              <SelectTrigger className="h-9 gap-2 bg-background">
                <Languages className="h-4 w-4 shrink-0 text-muted-foreground" />
                <SelectValue placeholder={t("rail.language")} />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGE_OPTIONS.map((option) => (
                  <SelectItem key={option.locale} value={option.locale}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="sm"
              className="justify-start gap-2 px-3 text-muted-foreground"
              onClick={toggleTheme}
            >
              {dark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
              {dark ? t("rail.themeLight") : t("rail.themeDark")}
            </Button>
            <Span className="px-3 text-[11px] text-muted-foreground/70">
              {t("rail.version", { version: info.appVersion })}
            </Span>
          </Div>
        </Div>
        <Div className="min-w-0 flex-1">
          {launcher && <LauncherScreen />}
          {!launcher && screen === "welcome" && <WelcomeScreen />}
          {!launcher && screen === "folder" && <FolderScreen />}
          {!launcher && screen === "tools" && <ToolsScreen />}
          {!launcher && screen === "source" && <SourceScreen />}
          {!launcher && screen === "configure" && <ConfigureScreen />}
          {!launcher && screen === "launch" && <LaunchScreen />}
          {!launcher && screen === "finish" && <FinishScreen />}
        </Div>
      </Div>
    </InstallerContext.Provider>
  );
}
