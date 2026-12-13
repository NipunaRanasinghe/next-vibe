"use client";

import cortexListDefinitions from "next-vibe/agent/cortex/list/definition";
import searchDefinitions from "next-vibe/agent/cortex/search/definition";
import writeDefinitions from "next-vibe/agent/cortex/write/definition";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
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
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { FileText } from "next-vibe/ui/components/icons/FileText";
import { FolderTree } from "next-vibe/ui/components/icons/FolderTree";
import { PanelLeft } from "next-vibe/ui/components/icons/PanelLeft";
import { RefreshCw } from "next-vibe/ui/components/icons/RefreshCw";
import { Search } from "next-vibe/ui/components/icons/Search";
import { X } from "next-vibe/ui/components/icons/X";
import { Input } from "next-vibe/ui/components/input";
import { Kbd } from "next-vibe/ui/components/kbd";
import { Sheet, SheetContent, SheetTitle } from "next-vibe/ui/components/sheet";
import { Span } from "next-vibe/ui/components/span";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import { useWindowSize } from "next-vibe/ui/hooks/use-window-size";
import { addWindowListener } from "next-vibe/ui/lib/dom";
import { getSessionItem, setSessionItem } from "next-vibe/ui/lib/storage";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { apiClient } from "next-vibe/unified-ui/hooks/store";
import { useApiMutation } from "next-vibe/unified-ui/hooks/use-api-mutation";
import {
  type JSX,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { scopedTranslation } from "../i18n";
import { EditorPane } from "./editor-pane";
import { FileTree } from "./file-tree";
import { HistoryPanel } from "./history-panel";
import { QuickOpen } from "./quick-open";
import { SearchPanel, type SearchState } from "./search-panel";
import {
  baseName,
  type FolderState,
  isDirEntry,
  isTabDirty,
  type OpenTab,
  QUICK_OPEN_SHORTCUT,
  readWorkspaceSession,
  ROOT_PATH,
  WORKSPACE_SESSION_KEY,
  writeWorkspaceSession,
} from "./workspace-types";

/** Below this width the tree is a drawer (Tailwind md). */
const TREE_INLINE_MIN_WIDTH = 768;
/** Below this width the history is a drawer (Tailwind lg). */
const HISTORY_INLINE_MIN_WIDTH = 1024;
const SEARCH_MAX_RESULTS = 30;

type SidebarMode = "files" | "search";

interface CortexWorkspaceProps {
  locale: CountryLanguage;
  user: JwtPayloadType;
}

/**
 * Cortex as a code-editor workspace: lazy file tree (cortex-list), tabs of
 * open files (cortex-read / cortex-write), per-file version history
 * (cortex-history / cortex-revision / cortex-restore) and search
 * (cortex-search). Ctrl/Cmd+S saves, Ctrl/Cmd+P opens a file by name.
 */
export function CortexWorkspace({
  locale,
  user,
}: CortexWorkspaceProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const logger = useLogger();
  const { width } = useWindowSize();
  const treeInline = width >= TREE_INLINE_MIN_WIDTH;
  const historyInline = width >= HISTORY_INLINE_MIN_WIDTH;

  const [folders, setFolders] = useState<Record<string, FolderState>>({});
  const [expanded, setExpanded] = useState<Partial<Record<string, boolean>>>(
    {},
  );
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("files");
  const [treeOpenDesktop, setTreeOpenDesktop] = useState(true);
  const [treeOpenMobile, setTreeOpenMobile] = useState(false);
  const [filter, setFilter] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchState, setSearchState] = useState<SearchState>({
    status: "idle",
  });
  const [saving, setSaving] = useState<Partial<Record<string, boolean>>>({});
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [pendingClose, setPendingClose] = useState<string | null>(null);

  const write = useApiMutation(
    writeDefinitions.POST,
    logger,
    user,
    writeDefinitions.POST.options?.mutationOptions ?? {},
  );

  const loadFolder = useCallback(
    async (path: string): Promise<void> => {
      setFolders((prev) => ({ ...prev, [path]: { status: "loading" } }));
      const result = await apiClient.fetch(
        cortexListDefinitions.GET,
        logger,
        user,
        { path },
        undefined,
        locale,
      );
      setFolders((prev) => ({
        ...prev,
        [path]: result.success
          ? {
              status: "ready",
              entries: result.data.entries,
              writable: result.data.writable,
            }
          : { status: "error", message: result.message },
      }));
    },
    [logger, user, locale],
  );

  // On mount: restore this browser tab's open files and folders (a reload
  // keeps the workspace), then load the root and every open folder.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) {
      return;
    }
    restored.current = true;
    const session = readWorkspaceSession(
      getSessionItem(WORKSPACE_SESSION_KEY, logger),
    );
    void (async (): Promise<void> => {
      await loadFolder(ROOT_PATH);
      for (const path of session.expanded) {
        void loadFolder(path);
      }
      // Reopen once the tree is there, so the active file shows in it.
      setExpanded(
        Object.fromEntries(session.expanded.map((path) => [path, true])),
      );
      if (session.tabs.length > 0) {
        setTabs(session.tabs.map((path) => ({ path, draft: undefined })));
        setActivePath(session.active ?? session.tabs[0] ?? null);
      }
    })();
  }, [loadFolder, logger]);

  const sessionValue = writeWorkspaceSession({
    tabs: tabs.map((tab) => tab.path),
    active: activePath,
    expanded: Object.keys(expanded).filter((path) => expanded[path]),
  });
  useEffect(() => {
    if (restored.current) {
      setSessionItem(WORKSPACE_SESSION_KEY, sessionValue, logger);
    }
  }, [sessionValue, logger]);

  const toggleFolder = (path: string): void => {
    const willOpen = expanded[path] !== true;
    setExpanded((prev) => ({ ...prev, [path]: willOpen }));
    const state = folders[path];
    if (willOpen && (!state || state.status === "error")) {
      void loadFolder(path);
    }
  };

  const refreshTree = (): void => {
    void loadFolder(ROOT_PATH);
    for (const [path, isOpen] of Object.entries(expanded)) {
      if (isOpen) {
        void loadFolder(path);
      }
    }
  };

  const openFile = (path: string): void => {
    setTabs((prev) =>
      prev.some((tab) => tab.path === path)
        ? prev
        : [...prev, { path, draft: undefined }],
    );
    setActivePath(path);
    setTreeOpenMobile(false);
  };

  const closeTab = (path: string, force: boolean): void => {
    const tab = tabs.find((item) => item.path === path);
    if (!force && tab && isTabDirty(tab)) {
      setPendingClose(path);
      return;
    }
    const index = tabs.findIndex((item) => item.path === path);
    const remaining = tabs.filter((item) => item.path !== path);
    setTabs(remaining);
    setSaveErrors((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
    if (activePath === path) {
      const neighbour = remaining[Math.min(index, remaining.length - 1)];
      setActivePath(neighbour?.path ?? null);
    }
  };

  const setDraft = (path: string, draft: string | undefined): void => {
    setTabs((prev) =>
      prev.map((tab) => (tab.path === path ? { ...tab, draft } : tab)),
    );
  };

  const save = async (path: string): Promise<void> => {
    const tab = tabs.find((item) => item.path === path);
    if (!tab || tab.draft === undefined || saving[path]) {
      return;
    }
    const content = tab.draft;
    setSaving((prev) => ({ ...prev, [path]: true }));
    const result = await write.mutateAsync({
      requestData: { path, content, createParents: true },
    });
    setSaving((prev) => ({ ...prev, [path]: false }));
    if (!result.success) {
      setSaveErrors((prev) => ({ ...prev, [path]: result.message }));
      return;
    }
    setSaveErrors((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
    // cortex-write refetched the file before resolving; keep edits typed
    // while the save ran.
    setTabs((prev) =>
      prev.map((item) =>
        item.path === path && item.draft === content
          ? { ...item, draft: undefined }
          : item,
      ),
    );
  };

  const runSearch = async (text: string): Promise<void> => {
    const query = text.trim();
    if (query.length === 0) {
      return;
    }
    setSearchState({ status: "loading" });
    const result = await apiClient.fetch(
      searchDefinitions.GET,
      logger,
      user,
      { query, path: ROOT_PATH, maxResults: SEARCH_MAX_RESULTS },
      undefined,
      locale,
    );
    setSearchState(
      result.success
        ? { status: "done", results: result.data.results }
        : { status: "error", message: result.message },
    );
  };

  const searchContents = (text: string): void => {
    setSearchQuery(text);
    setSidebarMode("search");
    setTreeOpenDesktop(true);
    setTreeOpenMobile(true);
    void runSearch(text);
  };

  // Global shortcuts read the latest state through a ref (one listener).
  const shortcutRef = useRef({ activePath, save });
  useLayoutEffect(() => {
    shortcutRef.current = { activePath, save };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        const { activePath: path, save: saveFile } = shortcutRef.current;
        if (path) {
          void saveFile(path);
        }
      } else if (key === "p" && !event.shiftKey) {
        event.preventDefault();
        setQuickOpen(true);
      }
    };
    return addWindowListener("keydown", onKeyDown);
  }, []);

  const hasDirty = tabs.some(isTabDirty);
  useEffect(() => {
    if (!hasDirty) {
      return undefined;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    return addWindowListener("beforeunload", onBeforeUnload);
  }, [hasDirty]);

  const dirtyPaths = useMemo(
    () => new Set(tabs.filter(isTabDirty).map((tab) => tab.path)),
    [tabs],
  );
  const loadedFilePaths = useMemo(() => {
    const paths: string[] = [];
    for (const state of Object.values(folders)) {
      if (state.status === "ready") {
        for (const entry of state.entries) {
          if (!isDirEntry(entry)) {
            paths.push(entry.entryPath);
          }
        }
      }
    }
    return paths.toSorted();
  }, [folders]);

  const activeTab = tabs.find((tab) => tab.path === activePath) ?? null;
  const treeVisible = treeInline ? treeOpenDesktop : treeOpenMobile;
  const toggleTree = (): void => {
    if (treeInline) {
      setTreeOpenDesktop((open) => !open);
    } else {
      setTreeOpenMobile((open) => !open);
    }
  };

  const sidebar = (
    <Div className="flex h-full min-h-0 flex-col">
      <Div className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
        <Button
          type="button"
          variant={sidebarMode === "files" ? "secondary" : "ghost"}
          size="xs"
          aria-pressed={sidebarMode === "files"}
          onClick={() => setSidebarMode("files")}
          className="gap-1.5"
        >
          <FolderTree className="h-3.5 w-3.5" />
          {t("workspace.explorer")}
        </Button>
        <Button
          type="button"
          variant={sidebarMode === "search" ? "secondary" : "ghost"}
          size="xs"
          aria-pressed={sidebarMode === "search"}
          onClick={() => setSidebarMode("search")}
          className="gap-1.5"
        >
          <Search className="h-3.5 w-3.5" />
          {t("workspace.searchTab")}
        </Button>
        {sidebarMode === "files" ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ml-auto h-7 w-7"
            onClick={refreshTree}
            aria-label={t("workspace.refresh")}
            title={t("workspace.refresh")}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </Div>
      {sidebarMode === "files" ? (
        <>
          <Div className="shrink-0 p-2">
            <Input
              type="text"
              value={filter}
              placeholder={t("workspace.filterPlaceholder")}
              aria-label={t("workspace.filterPlaceholder")}
              onChangeText={setFilter}
              className="h-8 text-sm"
            />
          </Div>
          <Div className="min-h-0 flex-1 overflow-y-auto">
            <FileTree
              locale={locale}
              folders={folders}
              expanded={expanded}
              activePath={activePath}
              dirtyPaths={dirtyPaths}
              filter={filter.trim().toLowerCase()}
              onToggleFolder={toggleFolder}
              onOpenFile={openFile}
              onRetry={(path) => void loadFolder(path)}
            />
          </Div>
        </>
      ) : (
        <SearchPanel
          locale={locale}
          query={searchQuery}
          state={searchState}
          onQueryChange={setSearchQuery}
          onSearch={() => void runSearch(searchQuery)}
          onOpenFile={openFile}
        />
      )}
    </Div>
  );

  const historyPanel =
    activeTab && historyOpen ? (
      <HistoryPanel
        key={activeTab.path}
        locale={locale}
        user={user}
        logger={logger}
        path={activeTab.path}
        isDirty={isTabDirty(activeTab)}
        onClose={() => setHistoryOpen(false)}
      />
    ) : null;

  return (
    <Div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
      {/* Workspace bar */}
      <Div className="flex h-10 shrink-0 items-center gap-2 border-b bg-muted/30 px-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          aria-pressed={treeVisible}
          onClick={toggleTree}
          aria-label={
            treeVisible ? t("workspace.hideTree") : t("workspace.showTree")
          }
          title={
            treeVisible ? t("workspace.hideTree") : t("workspace.showTree")
          }
        >
          <PanelLeft className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => setQuickOpen(true)}
          className="h-8 min-w-0 flex-1 justify-start gap-2 text-muted-foreground sm:max-w-sm"
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <Span className="truncate">{t("workspace.quickOpen")}</Span>
          <Kbd className="ml-auto hidden rounded border bg-muted px-1.5 font-mono text-xs sm:inline">
            {QUICK_OPEN_SHORTCUT}
          </Kbd>
        </Button>
      </Div>

      <Div className="flex min-h-0 flex-1">
        {treeInline && treeOpenDesktop ? (
          <Div className="flex w-72 shrink-0 flex-col border-r bg-muted/10">
            {sidebar}
          </Div>
        ) : null}

        {/* Editor area */}
        <Div className="flex min-w-0 flex-1 flex-col">
          {tabs.length > 0 ? (
            <Div
              role="tablist"
              className="flex h-9 shrink-0 items-stretch overflow-x-auto border-b bg-muted/20"
            >
              {tabs.map((tab) => {
                const isActive = tab.path === activePath;
                const dirty = isTabDirty(tab);
                const name = baseName(tab.path);
                return (
                  <Div
                    key={tab.path}
                    title={tab.path}
                    className={cn(
                      "group flex shrink-0 items-center border-r text-sm",
                      isActive
                        ? "border-b-2 border-b-primary bg-background text-foreground"
                        : "text-muted-foreground hover:bg-muted/50",
                    )}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActivePath(tab.path)}
                      className="h-full gap-1.5 rounded-none px-3 font-normal hover:bg-transparent"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <Span className="max-w-40 truncate">{name}</Span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => closeTab(tab.path, false)}
                      aria-label={t("workspace.closeTab", { name })}
                      title={t("workspace.closeTab", { name })}
                      className="mr-1 h-6 w-6 rounded"
                    >
                      {dirty ? (
                        <>
                          <Span className="h-2 w-2 rounded-full bg-amber-500 group-hover:hidden" />
                          <X className="hidden h-3.5 w-3.5 group-hover:block" />
                        </>
                      ) : (
                        <X className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </Div>
                );
              })}
            </Div>
          ) : null}

          <Div className="min-h-0 flex-1">
            {activeTab ? (
              <EditorPane
                key={activeTab.path}
                locale={locale}
                user={user}
                logger={logger}
                path={activeTab.path}
                draft={activeTab.draft}
                saving={saving[activeTab.path] === true}
                saveError={saveErrors[activeTab.path] ?? null}
                historyOpen={historyOpen}
                onDraftChange={setDraft}
                onSave={(path) => void save(path)}
                onToggleHistory={() => setHistoryOpen((open) => !open)}
              />
            ) : (
              <Div className="flex h-full items-center justify-center p-6">
                <EmptyBlock
                  icon={<FileText className="h-8 w-8" />}
                  title={t("workspace.emptyTitle")}
                  message={t("workspace.emptyMessage", {
                    shortcut: QUICK_OPEN_SHORTCUT,
                  })}
                />
              </Div>
            )}
          </Div>
        </Div>

        {historyInline && historyPanel ? (
          <Div className="flex w-96 shrink-0 flex-col border-l">
            {historyPanel}
          </Div>
        ) : null}
      </Div>

      {/* Narrow screens: tree and history as drawers */}
      {!treeInline ? (
        <Sheet open={treeOpenMobile} onOpenChange={setTreeOpenMobile}>
          <SheetContent side="left" className="w-80 p-0 pt-10">
            <SheetTitle className="sr-only">
              {t("workspace.explorer")}
            </SheetTitle>
            {sidebar}
          </SheetContent>
        </Sheet>
      ) : null}
      {!historyInline ? (
        <Sheet
          open={historyPanel !== null}
          onOpenChange={(open) => {
            if (!open) {
              setHistoryOpen(false);
            }
          }}
        >
          <SheetContent side="right" className="w-full p-0 pt-10 sm:max-w-md">
            <SheetTitle className="sr-only">
              {t("workspace.history")}
            </SheetTitle>
            {historyPanel}
          </SheetContent>
        </Sheet>
      ) : null}

      <QuickOpen
        locale={locale}
        open={quickOpen}
        onOpenChange={setQuickOpen}
        openPaths={tabs.map((tab) => tab.path)}
        loadedPaths={loadedFilePaths}
        onOpenFile={openFile}
        onSearchContents={searchContents}
      />

      <AlertDialog
        open={pendingClose !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingClose(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("workspace.discardTitle", {
                name: pendingClose ? baseName(pendingClose) : "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("workspace.discardMessage")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("workspace.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingClose) {
                  closeTab(pendingClose, true);
                }
                setPendingClose(null);
              }}
            >
              {t("workspace.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Div>
  );
}
