"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import { ChevronRight } from "next-vibe/ui/components/icons/ChevronRight";
import { FileText } from "next-vibe/ui/components/icons/FileText";
import { Folder } from "next-vibe/ui/components/icons/Folder";
import { FolderOpen } from "next-vibe/ui/components/icons/FolderOpen";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { Span } from "next-vibe/ui/components/span";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type { JSX } from "react";

import { scopedTranslation } from "../i18n";
import {
  type CortexEntry,
  type FolderState,
  isDirEntry,
} from "./workspace-types";

/** Indent per tree level, in px (dynamic, so it goes into style). */
const INDENT_PX = 12;

/** Leading space of a row: one step per tree level. */
function Indent({ depth }: { depth: number }): JSX.Element | null {
  return depth > 0 ? (
    <Span style={{ width: depth * INDENT_PX, flexShrink: 0 }} />
  ) : null;
}

interface FileTreeProps {
  locale: CountryLanguage;
  folders: Record<string, FolderState>;
  expanded: Partial<Record<string, boolean>>;
  activePath: string | null;
  dirtyPaths: ReadonlySet<string>;
  /** Lower-cased filename filter; empty = no filter. */
  filter: string;
  onToggleFolder: (path: string) => void;
  onOpenFile: (path: string) => void;
  onRetry: (path: string) => void;
}

/**
 * True when the entry, or (for a folder) anything loaded below it, matches
 * the filename filter. Only folders already loaded are searched, like the
 * filter of a desktop file explorer.
 */
function entryMatches(
  entry: CortexEntry,
  filter: string,
  folders: Record<string, FolderState>,
): boolean {
  if (entry.name.toLowerCase().includes(filter)) {
    return true;
  }
  if (!isDirEntry(entry)) {
    return false;
  }
  const folder = folders[entry.entryPath];
  if (folder?.status !== "ready") {
    return false;
  }
  return folder.entries.some((child) => entryMatches(child, filter, folders));
}

export function FileTree(props: FileTreeProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(props.locale);
  const root = props.folders["/"];
  const hasFilterMatch =
    props.filter.length === 0 ||
    (root?.status === "ready" &&
      root.entries.some((entry) =>
        entryMatches(entry, props.filter, props.folders),
      ));

  return (
    <Div ariaLabel={t("workspace.explorer")} className="py-1">
      <TreeLevel {...props} path="/" depth={0} />
      {!hasFilterMatch && (
        <Div className="px-3 py-4 text-xs text-muted-foreground">
          {t("workspace.noFilterMatch")}
        </Div>
      )}
    </Div>
  );
}

function TreeLevel({
  path,
  depth,
  ...props
}: FileTreeProps & { path: string; depth: number }): JSX.Element | null {
  const { t } = scopedTranslation.scopedT(props.locale);
  const folder = props.folders[path];

  if (!folder || folder.status === "loading") {
    return (
      <Div className="flex h-7 items-center gap-2 pl-2 text-xs text-muted-foreground">
        <Indent depth={depth} />
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {t("workspace.loading")}
      </Div>
    );
  }

  if (folder.status === "error") {
    return (
      <Div className="flex flex-wrap items-center gap-2 py-1 pl-2 text-xs text-destructive">
        <Indent depth={depth} />
        <Span>{t("workspace.loadFailed")}</Span>
        <Button
          type="button"
          variant="link"
          size="xs"
          className="h-auto p-0"
          onClick={() => props.onRetry(path)}
        >
          {t("workspace.retry")}
        </Button>
      </Div>
    );
  }

  // Folders first, like a desktop file explorer; server order otherwise.
  const visible =
    props.filter.length === 0
      ? folder.entries
      : folder.entries.filter((entry) =>
          entryMatches(entry, props.filter, props.folders),
        );
  const entries = [
    ...visible.filter((entry) => isDirEntry(entry)),
    ...visible.filter((entry) => !isDirEntry(entry)),
  ];

  if (entries.length === 0) {
    return props.filter.length === 0 ? (
      <Div className="flex h-7 items-center pl-2 text-xs italic text-muted-foreground">
        <Indent depth={depth} />
        {t("workspace.emptyFolder")}
      </Div>
    ) : null;
  }

  return (
    <>
      {entries.map((entry) => {
        const isDir = isDirEntry(entry);
        // A filter opens every folder that holds a loaded match.
        const isOpen =
          isDir &&
          (props.expanded[entry.entryPath] === true ||
            (props.filter.length > 0 &&
              !entry.name.toLowerCase().includes(props.filter) &&
              props.folders[entry.entryPath]?.status === "ready"));
        const isActive = !isDir && props.activePath === entry.entryPath;
        const isDirty = !isDir && props.dirtyPaths.has(entry.entryPath);
        return (
          <Div key={entry.entryPath}>
            <Button
              type="button"
              variant="ghost"
              aria-expanded={isDir ? isOpen : undefined}
              aria-current={isActive ? "true" : undefined}
              title={entry.entryPath}
              onClick={() =>
                isDir
                  ? props.onToggleFolder(entry.entryPath)
                  : props.onOpenFile(entry.entryPath)
              }
              className={cn(
                "h-7 w-full justify-start gap-1.5 rounded-none pl-2 pr-2 text-sm font-normal",
                isActive
                  ? "bg-primary/10 text-foreground hover:bg-primary/15"
                  : "text-foreground/90 hover:bg-muted/60",
              )}
            >
              <Indent depth={depth} />
              {isDir ? (
                isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )
              ) : (
                <Span className="w-3.5 shrink-0" />
              )}
              {isDir ? (
                isOpen ? (
                  <FolderOpen className="h-4 w-4 shrink-0 text-primary/80" />
                ) : (
                  <Folder className="h-4 w-4 shrink-0 text-primary/80" />
                )
              ) : (
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <Span className="min-w-0 flex-1 truncate text-left">
                {entry.name}
              </Span>
              {isDirty && (
                <Span
                  className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                  ariaLabel={t("workspace.unsaved")}
                />
              )}
            </Button>
            {isOpen && (
              <TreeLevel {...props} path={entry.entryPath} depth={depth + 1} />
            )}
          </Div>
        );
      })}
    </>
  );
}
