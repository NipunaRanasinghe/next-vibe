"use client";

import { Button } from "next-vibe/ui/components/button";
import { Checkbox } from "next-vibe/ui/components/checkbox";
import { Div } from "next-vibe/ui/components/div";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "next-vibe/ui/components/dropdown-menu";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import { ChevronRight } from "next-vibe/ui/components/icons/ChevronRight";
import { Columns3 } from "next-vibe/ui/components/icons/Columns3";
import { Skeleton } from "next-vibe/ui/components/skeleton";
import { Span } from "next-vibe/ui/components/span";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "next-vibe/ui/components/table";
import { P } from "next-vibe/ui/components/typography";
import {
  createContext,
  Fragment,
  type JSX,
  type ReactNode,
  useContext,
  useState,
} from "react";
import { z } from "zod";

import type { CountryLanguage } from "../../../core/i18n/core/config";
import { toIntlLocale } from "../../../core/i18n/core/language-utils";
import { cn } from "../../_shared/cn";
import {
  ControlPanel,
  ControlPanelPager,
  ControlPanelSelection,
  type ControlPanelSelectionAction,
  type ControlPanelViewMode,
  ControlPanelViewSwitcher,
} from "../control-panel";
import { scopedTranslation } from "../control-panel/i18n";
import {
  collectResourceBulkActions,
  type ResourceBulkAction,
  ResourceBulkDialog,
  type ResourceRowBulkAction,
} from "./bulk-actions";
import { EmptyState, type ResourceEmptyView } from "./empty-state";
import { scopedTranslation as collectionTranslation } from "./i18n";
import {
  type ResourceColumnSum,
  type ResourceFooterTotals,
  resourceFooterTotals,
  type ResourceSumValue,
} from "./list-totals";
import { type ResourceRowAction, ResourceRowActions } from "./row-actions";
import { formatCollectionAmount } from "./workspace";

export interface ResourceColumnView {
  id: string;
  label: string;
  align: "start" | "end";
  /** Enum badges: cards show them as an unlabeled tag row, like Odoo. */
  tag?: boolean;
  /**
   * The list footer sums this column (view.sums). `server` holds the
   * full-filter totals from the response; without it the page is summed.
   */
  total?: { server?: readonly ResourceColumnSum[] };
}

export interface ResourceRowLink {
  id: string;
  label: string;
  run: () => void;
}

export interface ResourceRowView {
  key: string;
  title: string;
  /** The record has no name of its own: the title is a muted placeholder. */
  untitled?: boolean;
  /** Stable key of the row's group value; the kanban column it belongs to. */
  groupKey?: string;
  cells: Readonly<Record<string, ReactNode>>;
  /** Column ids without a value; cards leave them out. */
  empty?: readonly string[];
  /** Full text of plain text cells, shown as a tooltip when truncated. */
  cellText?: Readonly<Record<string, string>>;
  /** Group field rendered as a badge on cards. */
  badge?: ReactNode;
  open?: () => void;
  links: readonly ResourceRowLink[];
  /** Values of the summed columns. */
  sums?: Readonly<Record<string, ResourceSumValue>>;
  /** Row actions that can run on a whole selection. */
  bulk?: readonly ResourceRowBulkAction[];
  /** The record's own actions (view.actions): row buttons and its menu. */
  actions?: readonly ResourceRowAction[];
}

export interface ResourceGroupView {
  key: string;
  label: string;
  /** Real total across every page (view.group.counts); page count otherwise. */
  count?: number;
}

export interface ResourcePagerView {
  from: number;
  to: number;
  total: number;
  onPrevious?: () => void;
  onNext?: () => void;
}

export interface ResourceWorkspaceProps {
  locale: CountryLanguage;
  title: string;
  primary?: ReactNode;
  actions?: ReactNode;
  search: ReactNode;
  pager?: ResourcePagerView;
  modes: readonly ControlPanelViewMode[];
  mode: ControlPanelViewMode;
  onModeChange: (mode: ControlPanelViewMode) => void;
  columns: readonly ResourceColumnView[];
  titleColumn?: string;
  /** Column of the group field; kanban columns and card badges already show it. */
  groupColumn?: string;
  rows: readonly ResourceRowView[];
  /** Ordered groups of the group field; drives kanban and grouped lists. */
  groups?: readonly ResourceGroupView[];
  /** List rows are grouped under collapsible group headers. */
  groupedList?: boolean;
  /** Calendar, pivot and graph views render their own body. */
  body?: ReactNode;
  /**
   * Kanban columns that load their own rows (view.group.filter). Returns the
   * column's cards; the page rows are then ignored for that column.
   */
  columnBody?: (group: ResourceGroupView) => ReactNode;
  /**
   * Kanban drag and drop (view.group.move): a card with this row key was
   * dropped on the column with this group key.
   */
  onMove?: (rowKey: string, groupKey: string) => void;
  /** Above the records, below the control panel: e.g. a quick-add line. */
  header?: ReactNode;
  totals?: ReactNode;
  footer?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  /** The rows are every matching record, so page sums are full totals. */
  completeTotals?: boolean;
  /** Downloads the given rows with the given (visible) columns. */
  onExport?: (keys: readonly string[], columns: readonly string[]) => void;
  /** A bulk run ended; reload the list. */
  onBulkSettled?: () => void;
  /**
   * Mass edit of a selection (view.bulkEdit): the menu label and the dialog
   * for the selected keys; `close` gets the keys that changed.
   */
  bulkEdit?: {
    label: string;
    render: (
      keys: readonly string[],
      close: (succeeded: readonly string[]) => void,
    ) => ReactNode;
  };
  /** Tells "nothing yet" apart from "nothing matches". */
  empty?: ResourceEmptyView;
  /** A row action's confirm or input dialog. */
  dialog?: ReactNode;
}

/**
 * Field widgets render at body size with heavy badges; dense list cells and
 * cards tone them down to one 14px line.
 */
const cellContent =
  "[&_.text-base]:text-sm [&_.text-lg]:text-sm [&_.font-semibold]:font-medium";

function SelectBox({
  checked,
  label,
  onChange,
  className,
}: {
  checked: boolean | "indeterminate";
  label: string;
  onChange: () => void;
  className?: string;
}): JSX.Element {
  return (
    <Div
      className={cn(
        "flex size-8 shrink-0 items-center justify-center @max-2xl/rw:size-11",
        className,
      )}
      role="presentation"
      onClick={(event) => event.stopPropagation()}
    >
      <Checkbox
        checked={checked === true}
        aria-label={label}
        className={cn(
          "size-4 rounded-[3px] border-muted-foreground/60",
          checked === "indeterminate" && "bg-primary/40",
        )}
        onCheckedChange={onChange}
      />
    </Div>
  );
}

function LoadingRows(): JSX.Element {
  return (
    <Div aria-busy="true" className="flex flex-col divide-y">
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <Div key={index} className="flex flex-row items-center gap-4 px-4 py-3">
          <Skeleton className="size-4" />
          <Skeleton className="h-4 w-48 max-w-[40%]" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="ms-auto h-4 w-20" />
        </Div>
      ))}
    </Div>
  );
}

/** Title link that keeps keyboard access to the record form. */
function RowTitle({
  row,
  locale,
  className,
}: {
  row: ResourceRowView;
  locale: CountryLanguage;
  className?: string;
}): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const tone = row.untitled && "font-normal text-muted-foreground italic";
  if (!row.open) {
    return (
      <Span
        title={row.title}
        className={cn("block min-w-0 max-w-full truncate", tone, className)}
      >
        {row.title}
      </Span>
    );
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="unset"
      className={cn(
        "block h-auto max-w-full min-w-0 justify-start truncate rounded-sm p-0 text-start font-medium whitespace-nowrap hover:bg-transparent hover:underline",
        tone,
        className,
      )}
      aria-label={t("open", { name: row.title })}
      title={row.title}
      onClick={(event) => {
        event.stopPropagation();
        row.open?.();
      }}
    >
      {row.title}
    </Button>
  );
}

/** Stacked cards: list view on phones and the ungrouped cards view. */
export function ResourceRecordCard({
  row,
  columns,
  titleColumn,
  groupColumn,
  locale,
  selected,
  onToggle,
}: {
  row: ResourceRowView;
  columns: readonly ResourceColumnView[];
  titleColumn?: string;
  groupColumn?: string;
  locale: CountryLanguage;
  selected?: boolean;
  onToggle?: () => void;
}): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const shown = columns.filter(
    ({ id }) =>
      id !== titleColumn && id !== groupColumn && !row.empty?.includes(id),
  );
  const tags = shown.filter(({ tag }) => tag).slice(0, 4);
  const facts = shown.filter(({ tag }) => !tag).slice(0, 3);
  const draggable = useContext(KanbanDragContext);
  return (
    <Div
      className={cn(
        "flex min-w-0 flex-row items-start gap-2 rounded-md border bg-card p-3 shadow-xs transition-colors",
        row.open && "cursor-pointer hover:border-primary/40",
        draggable && "active:cursor-grabbing",
        selected && "border-primary/50 bg-primary/5",
      )}
      data-resource-card=""
      draggable={draggable || undefined}
      onDragStart={
        draggable
          ? (event): void => {
              event.dataTransfer.setData(
                KANBAN_DRAG_TYPE,
                JSON.stringify({ key: row.key, group: row.groupKey ?? "" }),
              );
              event.dataTransfer.effectAllowed = "move";
            }
          : undefined
      }
      // The whole card opens the record; the title button keeps keyboard
      // access and the checkbox stops the click.
      onClick={row.open}
    >
      {onToggle && (
        <SelectBox
          checked={selected === true}
          label={t("selectRow", { name: row.title })}
          onChange={onToggle}
          className="-ms-1.5 -mt-1.5"
        />
      )}
      <Div className="flex min-w-0 flex-1 flex-col gap-1">
        <Div className="flex min-w-0 flex-row items-start justify-between gap-2">
          <RowTitle row={row} locale={locale} className="text-sm" />
          {row.badge && (
            <Div className={cn("shrink-0", cellContent)}>{row.badge}</Div>
          )}
        </Div>
        {tags.length > 0 && (
          <Div
            className={cn(
              "flex min-w-0 flex-row flex-wrap items-center gap-1",
              cellContent,
            )}
          >
            {tags.map((column) => (
              <Fragment key={column.id}>{row.cells[column.id]}</Fragment>
            ))}
          </Div>
        )}
        {facts.map((column) => (
          <Div
            key={column.id}
            className="flex min-w-0 flex-row gap-2 text-xs text-muted-foreground"
          >
            <Span className="shrink-0">{column.label}</Span>
            <Span
              className={cn(
                "min-w-0 text-foreground/80 [overflow-wrap:anywhere]",
                cellContent,
              )}
            >
              {row.cells[column.id]}
            </Span>
          </Div>
        ))}
        {row.actions && row.actions.length > 0 && (
          <Div className="-mb-1 flex min-w-0 flex-row justify-end pt-1">
            <ResourceRowActions
              actions={row.actions}
              name={row.title}
              locale={locale}
              compact
            />
          </Div>
        )}
      </Div>
    </Div>
  );
}

/** Cards on a board that can move them are draggable. */
const KanbanDragContext = createContext(false);
const KANBAN_DRAG_TYPE = "application/x-vibe-resource-row";

const kanbanDragSchema = z.object({
  key: z.string(),
  group: z.string(),
});

/** The dragged card's row key and group key, or undefined for foreign drags. */
function readKanbanDrag(
  raw: string,
): { key: string; group: string } | undefined {
  try {
    const parsed = kanbanDragSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function Kanban({
  locale,
  groups,
  rows,
  columns,
  titleColumn,
  groupColumn,
  columnBody,
  onMove,
}: {
  locale: CountryLanguage;
  groups: readonly ResourceGroupView[];
  rows: readonly ResourceRowView[];
  columns: readonly ResourceColumnView[];
  titleColumn?: string;
  groupColumn?: string;
  columnBody?: (group: ResourceGroupView) => ReactNode;
  onMove?: ResourceWorkspaceProps["onMove"];
}): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const [over, setOver] = useState<string>();
  // Drop targets: every column, folded ones included, when cards can move.
  const dropTarget = (
    key: string,
  ): {
    onDragOver?: (event: {
      preventDefault: () => void;
      dataTransfer: { types: readonly string[]; dropEffect: string };
    }) => void;
    onDragLeave?: () => void;
    onDrop?: (event: {
      preventDefault: () => void;
      dataTransfer: { getData: (format: string) => string };
    }) => void;
  } =>
    onMove
      ? {
          onDragOver: (event): void => {
            if (!event.dataTransfer.types.includes(KANBAN_DRAG_TYPE)) {
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOver(key);
          },
          onDragLeave: (): void =>
            setOver((current) => (current === key ? undefined : current)),
          onDrop: (event): void => {
            event.preventDefault();
            setOver(undefined);
            const drag = readKanbanDrag(
              event.dataTransfer.getData(KANBAN_DRAG_TYPE),
            );
            if (drag && drag.group !== key) {
              onMove(drag.key, key);
            }
          },
        }
      : {};
  const number = new Intl.NumberFormat(toIntlLocale(locale));
  const byGroup = Map.groupBy(rows, (row) => row.groupKey ?? "");
  // With real totals every stage shows, in enum order; without them only the
  // stages present on this page can be shown honestly.
  const totals = groups.some((group) => group.count !== undefined);
  // Self-loading columns are exactly the groups; page rows play no part.
  const ordered: ResourceGroupView[] = columnBody
    ? [...groups]
    : [
        ...groups.filter((group) => totals || byGroup.has(group.key)),
        ...[...byGroup.keys()]
          .filter((key) => !groups.some((group) => group.key === key))
          .map((key): ResourceGroupView => ({ key, label: key })),
      ];
  return (
    <KanbanDragContext.Provider value={onMove !== undefined}>
      <Div
        className="flex min-h-0 min-w-0 flex-1 flex-row gap-3 overflow-x-auto pb-2"
        data-resource-kanban=""
      >
        {ordered.map((group) => {
          const items = byGroup.get(group.key) ?? [];
          const total = group.count ?? items.length;
          if (total === 0 && items.length === 0) {
            return (
              <Div
                key={group.key}
                className={cn(
                  "flex w-10 shrink-0 flex-col items-center gap-2 rounded-md bg-muted/40 py-3 text-muted-foreground",
                  over === group.key && "bg-primary/10 ring-2 ring-primary/40",
                )}
                data-kanban-column=""
                data-kanban-folded=""
                {...dropTarget(group.key)}
                ariaLabel={`${group.label} (${number.format(0)})`}
              >
                <Span className="text-xs tabular-nums">{number.format(0)}</Span>
                <Span className="text-sm font-medium whitespace-nowrap [writing-mode:vertical-rl]">
                  {group.label}
                </Span>
              </Div>
            );
          }
          // Own-loading columns compare stage sizes; page columns show how much
          // of the stage this page holds.
          const largest = Math.max(
            1,
            ...ordered.map(({ count }) => count ?? 0),
          );
          const share = columnBody
            ? total / largest
            : total > 0
              ? Math.min(1, items.length / total)
              : 0;
          return (
            <Div
              key={group.key}
              className={cn(
                "flex w-72 shrink-0 flex-col gap-2 rounded-md @max-2xl/rw:w-[85%]",
                over === group.key && "bg-primary/5 ring-2 ring-primary/40",
              )}
              data-kanban-column=""
              {...dropTarget(group.key)}
            >
              <Div className="flex flex-row items-baseline justify-between gap-2 px-1">
                <P className="min-w-0 truncate text-base font-semibold">
                  {group.label}
                </P>
                <Span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                  {number.format(total)}
                </Span>
              </Div>
              <Div className="h-1 overflow-hidden rounded-full bg-primary/15">
                <Div
                  style={{
                    width: `${Math.max(share * 100, items.length || columnBody ? 4 : 0)}%`,
                    height: "100%",
                  }}
                >
                  <Div className="h-full rounded-full bg-primary/60" />
                </Div>
              </Div>
              {columnBody ? (
                columnBody(group)
              ) : items.length === 0 ? (
                <P className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                  {t("notOnPage")}
                </P>
              ) : (
                <Div className="flex min-w-0 flex-col gap-2">
                  {items.map((row) => (
                    <ResourceRecordCard
                      key={row.key}
                      row={{ ...row, badge: undefined }}
                      columns={columns}
                      titleColumn={titleColumn}
                      groupColumn={groupColumn}
                      locale={locale}
                    />
                  ))}
                </Div>
              )}
            </Div>
          );
        })}
      </Div>
    </KanbanDragContext.Provider>
  );
}

/** A footer sum: currency amounts like the list cells, plain numbers grouped. */
export function formatResourceSum(
  { amount, currency }: ResourceColumnSum,
  locale: CountryLanguage,
): string {
  if (currency && /^[A-Z]{3}$/u.test(currency)) {
    // Same look as the money cells; beyond float precision keep the exact
    // decimal in the code format.
    return Math.abs(Number(amount)) < 1e12
      ? new Intl.NumberFormat(toIntlLocale(locale), {
          style: "currency",
          currency,
        }).format(Number(amount))
      : formatCollectionAmount({ amount, currency }, locale);
  }
  const precision = Math.min(amount.split(".")[1]?.length ?? 0, 6);
  return new Intl.NumberFormat(toIntlLocale(locale), {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  }).format(Number(amount));
}

function footerLabel(
  totals: ResourceFooterTotals,
  locale: CountryLanguage,
): string {
  const { t } = collectionTranslation.scopedT(locale);
  switch (totals.scope) {
    case "selection":
      return t("totalSelected");
    case "page":
      return t("totalPage");
    case "all":
    case "mixed":
    default:
      return t("totalAll");
  }
}

function FooterSums({
  sums,
  pageOnly,
  locale,
}: {
  sums: readonly ResourceColumnSum[];
  pageOnly: boolean;
  locale: CountryLanguage;
}): JSX.Element {
  const { t } = collectionTranslation.scopedT(locale);
  return (
    <Div className="flex flex-col items-end gap-0.5 tabular-nums">
      {sums.length === 0 ? (
        <Span className="text-muted-foreground">
          {formatResourceSum({ amount: "0" }, locale)}
        </Span>
      ) : (
        sums.map((sum) => (
          <Span
            key={sum.currency ?? ""}
            className="whitespace-nowrap"
            data-footer-sum=""
          >
            {formatResourceSum(sum, locale)}
          </Span>
        ))
      )}
      {pageOnly && (
        <Span className="text-xs font-normal text-muted-foreground">
          {t("totalPageOnly")}
        </Span>
      )}
    </Div>
  );
}

/**
 * The Odoo-pattern collection page generated from a resource view: one
 * control panel row, then a dense list, grouped list, kanban or cards.
 */
export function ResourceWorkspace({
  locale,
  title,
  primary,
  actions,
  search,
  pager,
  modes,
  mode,
  onModeChange,
  columns,
  titleColumn,
  groupColumn,
  rows,
  groups,
  groupedList,
  body,
  columnBody,
  onMove,
  header,
  totals,
  footer,
  loading,
  disabled,
  completeTotals,
  onExport,
  onBulkSettled,
  bulkEdit,
  empty,
  dialog,
}: ResourceWorkspaceProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { t: collectionT } = collectionTranslation.scopedT(locale);
  const number = new Intl.NumberFormat(toIntlLocale(locale));
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const rowKeys = rows.map(({ key }) => key);
  const selectedRows = rows.filter(({ key }) => selected.has(key));
  const allSelected =
    rowKeys.length > 0 && selectedRows.length === rowKeys.length;
  const toggle = (key: string): void =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  const toggleAll = (): void =>
    setSelected(allSelected ? new Set() : new Set(rowKeys));
  const visibleColumns = columns.filter(
    ({ id }) => id === titleColumn || !hidden.has(id),
  );
  const [bulkRun, setBulkRun] = useState<{
    action: ResourceBulkAction<ResourceRowView>;
    selectedCount: number;
  }>();
  const [bulkEditKeys, setBulkEditKeys] = useState<readonly string[]>();
  const single = selectedRows.length === 1 ? selectedRows[0] : undefined;
  const selectionActions: ControlPanelSelectionAction[] = single
    ? [
        ...(single.open
          ? [
              {
                id: "open",
                label: t("open", { name: single.title }),
                run: single.open,
              },
            ]
          : []),
        ...single.links,
        ...(single.actions ?? []).map(({ id, label, run }) => ({
          id,
          label,
          run,
        })),
      ]
    : [];
  const bulkActions: ControlPanelSelectionAction[] = [
    ...(onExport
      ? [
          {
            id: "export",
            label: collectionT("bulkExport"),
            run: (): void =>
              onExport(
                selectedRows.map(({ key }) => key),
                visibleColumns.map(({ id }) => id),
              ),
          },
        ]
      : []),
    ...(bulkEdit
      ? [
          {
            id: "bulk-edit",
            label: bulkEdit.label,
            run: (): void =>
              setBulkEditKeys(selectedRows.map(({ key }) => key)),
          },
        ]
      : []),
    // One record keeps its normal action buttons, which open the form.
    ...collectResourceBulkActions(single ? [] : selectedRows).map((action) => ({
      id: `bulk:${action.id}`,
      label: action.label,
      detail:
        action.rows.length < selectedRows.length
          ? collectionT("bulkApplies", {
              count: number.format(action.rows.length),
              total: number.format(selectedRows.length),
            })
          : undefined,
      run: (): void =>
        setBulkRun({ action, selectedCount: selectedRows.length }),
    })),
  ];
  const center =
    selectedRows.length > 0 ? (
      <ControlPanelSelection
        locale={locale}
        count={selectedRows.length}
        onClear={() => setSelected(new Set())}
        actions={selectionActions}
        bulk={bulkActions}
        bulkLabel={collectionT("bulkActions")}
        selectAll={
          allSelected
            ? undefined
            : {
                label: collectionT("selectAllOnPage", {
                  count: number.format(rowKeys.length),
                }),
                run: (): void => setSelected(new Set(rowKeys)),
              }
        }
      />
    ) : (
      search
    );
  const end = (
    <>
      {pager && (
        <ControlPanelPager
          locale={locale}
          from={pager.from}
          to={pager.to}
          total={pager.total}
          onPrevious={pager.onPrevious}
          onNext={pager.onNext}
          disabled={disabled}
        />
      )}
      <ControlPanelViewSwitcher
        locale={locale}
        modes={modes}
        active={mode}
        onChange={onModeChange}
      />
    </>
  );

  const columnToggle = columns.length > 2 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="unset"
          className="size-8 p-0 text-muted-foreground"
          aria-label={t("optionalColumns")}
          title={t("optionalColumns")}
        >
          <Columns3 className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuLabel>{t("optionalColumns")}</DropdownMenuLabel>
        {columns
          .filter(({ id }) => id !== titleColumn)
          .map((column) => (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={!hidden.has(column.id)}
              onCheckedChange={(checked) =>
                setHidden((previous) => {
                  const next = new Set(previous);
                  if (checked) {
                    next.delete(column.id);
                  } else {
                    next.add(column.id);
                  }
                  return next;
                })
              }
            >
              {column.label}
            </DropdownMenuCheckboxItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const renderRow = (row: ResourceRowView): JSX.Element => {
    const isSelected = selected.has(row.key);
    return (
      <TableRow
        key={row.key}
        tabIndex={-1}
        onClick={row.open}
        className={cn(
          "h-10 border-b border-border/70 hover:bg-muted/60",
          isSelected && "bg-primary/5 hover:bg-primary/10",
        )}
      >
        <TableCell className="w-10 px-2 py-0">
          <SelectBox
            checked={isSelected}
            label={t("selectRow", { name: row.title })}
            onChange={() => toggle(row.key)}
          />
        </TableCell>
        {visibleColumns.map((column) => (
          <TableCell
            key={column.id}
            className={cn(
              "max-w-[22rem] px-2 py-1.5 text-sm",
              column.align === "end" && "text-end tabular-nums",
              column.id !== titleColumn && "text-foreground/90",
            )}
          >
            {column.id === titleColumn ? (
              <RowTitle row={row} locale={locale} />
            ) : (
              <Div
                title={row.cellText?.[column.id]}
                className={cn(
                  "min-w-0 truncate [&_*]:max-w-full [&_*]:truncate",
                  cellContent,
                )}
              >
                {row.cells[column.id]}
              </Div>
            )}
          </TableCell>
        ))}
        <TableCell className="w-10 px-1 py-0 text-end whitespace-nowrap">
          {row.actions && (
            <ResourceRowActions
              actions={row.actions}
              name={row.title}
              locale={locale}
            />
          )}
        </TableCell>
      </TableRow>
    );
  };

  const groupRows = (): JSX.Element[] => {
    const byGroup = Map.groupBy(rows, (row) => row.groupKey ?? "");
    const ordered = [
      ...(groups ?? []).filter((group) => byGroup.has(group.key)),
      ...[...byGroup.keys()]
        .filter((key) => !(groups ?? []).some((group) => group.key === key))
        .map((key): ResourceGroupView => ({ key, label: key })),
    ];
    return ordered.map((group) => {
      const items = byGroup.get(group.key) ?? [];
      const isCollapsed = collapsed.has(group.key);
      return (
        <Fragment key={group.key}>
          <TableRow className="h-9 border-b bg-muted/40 hover:bg-muted/60">
            <TableCell colSpan={visibleColumns.length + 2} className="p-0">
              <Button
                type="button"
                variant="ghost"
                size="unset"
                aria-expanded={!isCollapsed}
                className="h-9 w-full justify-start gap-1.5 rounded-none px-3 text-sm font-semibold"
                onClick={() =>
                  setCollapsed((previous) => {
                    const next = new Set(previous);
                    if (next.has(group.key)) {
                      next.delete(group.key);
                    } else {
                      next.add(group.key);
                    }
                    return next;
                  })
                }
              >
                {isCollapsed ? (
                  <ChevronRight className="size-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-4" aria-hidden="true" />
                )}
                {group.label}
                <Span className="font-normal text-muted-foreground tabular-nums">
                  ({number.format(group.count ?? items.length)})
                </Span>
              </Button>
            </TableCell>
          </TableRow>
          {!isCollapsed && items.map(renderRow)}
        </Fragment>
      );
    });
  };

  const totalColumns = visibleColumns.filter(({ total }) => total);
  const footerTotals = resourceFooterTotals({
    columns: totalColumns.map(({ id, total }) => ({
      id,
      server: total?.server,
    })),
    rows,
    selected,
    complete: completeTotals === true,
  });
  const footerText = footerTotals && footerLabel(footerTotals, locale);
  const pageOnly = (id: string): boolean =>
    footerTotals?.scope === "mixed" && footerTotals.cells[id]?.scope === "page";
  const firstColumn = visibleColumns[0];
  const labelInFirst = firstColumn !== undefined && !firstColumn.total;
  const tableFooter = footerTotals && (
    <TableFooter className="sticky bottom-0 z-10 border-t-2 bg-muted/60 font-semibold">
      <TableRow className="h-10 hover:bg-transparent" data-resource-totals="">
        <TableCell className="w-10 px-2 py-1.5">
          {!labelInFirst && <Span className="sr-only">{footerText}</Span>}
        </TableCell>
        {visibleColumns.map((column, index) => {
          const cell = footerTotals.cells[column.id];
          return (
            <TableCell
              key={column.id}
              className={cn(
                "px-2 py-1.5 text-sm",
                column.total && "text-end align-top",
              )}
            >
              {index === 0 && labelInFirst ? (
                <Span className="whitespace-nowrap">{footerText}</Span>
              ) : cell ? (
                <FooterSums
                  sums={cell.sums}
                  pageOnly={pageOnly(column.id)}
                  locale={locale}
                />
              ) : null}
            </TableCell>
          );
        })}
        <TableCell className="w-10 p-0" />
      </TableRow>
    </TableFooter>
  );
  const compactTotals = footerTotals && (
    <Div
      className="flex min-w-0 flex-col gap-1 rounded-md border bg-muted/40 px-3 py-2 text-sm"
      data-resource-totals-compact=""
    >
      <Span className="font-semibold">{footerText}</Span>
      {totalColumns.map((column) => {
        const cell = footerTotals.cells[column.id];
        return (
          <Div
            key={column.id}
            className="flex min-w-0 flex-row items-start justify-between gap-3"
          >
            <Span className="text-muted-foreground">{column.label}</Span>
            {cell && (
              <FooterSums
                sums={cell.sums}
                pageOnly={pageOnly(column.id)}
                locale={locale}
              />
            )}
          </Div>
        );
      })}
    </Div>
  );

  const list = (
    <>
      <Div className="hidden min-w-0 @2xl/rw:block" data-resource-list="">
        <Table className="text-sm">
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow className="h-10 border-b hover:bg-transparent">
              <TableHead className="w-10 px-2">
                <SelectBox
                  checked={
                    allSelected
                      ? true
                      : selectedRows.length > 0
                        ? "indeterminate"
                        : false
                  }
                  label={t("selectAll")}
                  onChange={toggleAll}
                />
              </TableHead>
              {visibleColumns.map((column) => (
                <TableHead
                  key={column.id}
                  className={cn(
                    "h-10 px-2 text-sm font-medium whitespace-nowrap text-foreground",
                    column.align === "end" && "text-end",
                  )}
                >
                  {column.label}
                </TableHead>
              ))}
              <TableHead className="w-10 px-1 text-end">
                {columnToggle}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groupedList && groups ? groupRows() : rows.map(renderRow)}
          </TableBody>
          {tableFooter}
        </Table>
      </Div>
      <Div
        className="flex min-w-0 flex-col gap-2 @2xl/rw:hidden"
        data-resource-list-compact=""
      >
        {rows.map((row) => (
          <ResourceRecordCard
            key={row.key}
            row={row}
            columns={columns}
            titleColumn={titleColumn}
            groupColumn={groupColumn}
            locale={locale}
            selected={selected.has(row.key)}
            onToggle={() => toggle(row.key)}
          />
        ))}
        {compactTotals}
      </Div>
    </>
  );

  const content = body ? (
    <Div className="min-w-0">{body}</Div>
  ) : mode === "group" && groups && columnBody ? (
    <Kanban
      locale={locale}
      groups={groups}
      rows={[]}
      columns={visibleColumns}
      titleColumn={titleColumn}
      groupColumn={groupColumn}
      columnBody={columnBody}
      onMove={onMove}
    />
  ) : loading && rows.length === 0 ? (
    <LoadingRows />
  ) : rows.length === 0 ? (
    <EmptyState locale={locale} empty={empty} />
  ) : mode === "group" && groups ? (
    <Kanban
      locale={locale}
      groups={groups}
      rows={rows}
      columns={visibleColumns}
      titleColumn={titleColumn}
      groupColumn={groupColumn}
      columnBody={columnBody}
      onMove={onMove}
    />
  ) : mode === "cards" ? (
    <Div className="grid min-w-0 grid-cols-1 gap-2 @2xl/rw:grid-cols-2 @5xl/rw:grid-cols-3 @7xl/rw:grid-cols-4">
      {rows.map((row) => (
        <ResourceRecordCard
          key={row.key}
          row={row}
          columns={visibleColumns}
          titleColumn={titleColumn}
          groupColumn={groupColumn}
          locale={locale}
        />
      ))}
    </Div>
  ) : (
    list
  );

  return (
    <Div
      data-resource-workspace=""
      className="@container/rw flex w-full min-w-0 flex-1 flex-col"
    >
      <ControlPanel
        locale={locale}
        title={title}
        primary={primary}
        actions={actions}
        center={center}
        end={end}
        below={
          totals ? (
            <Div className="flex min-w-0 flex-row flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {totals}
            </Div>
          ) : undefined
        }
      />
      <Div
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col transition-opacity",
          loading && rows.length > 0 && "opacity-60",
        )}
        {...{ "aria-busy": loading === true }}
      >
        {header}
        {content}
      </Div>
      {footer}
      {dialog}
      {bulkEdit &&
        bulkEditKeys &&
        bulkEdit.render(bulkEditKeys, (succeeded) => {
          setBulkEditKeys(undefined);
          // Records that did not change stay selected, ready for another try.
          setSelected((previous) => {
            const next = new Set(previous);
            for (const key of succeeded) {
              next.delete(key);
            }
            return next;
          });
        })}
      {bulkRun && (
        <ResourceBulkDialog
          action={bulkRun.action}
          selectedCount={bulkRun.selectedCount}
          locale={locale}
          onSettled={() => onBulkSettled?.()}
          onClose={(succeeded) => {
            setBulkRun(undefined);
            // Failed records stay selected, ready for another try.
            setSelected((previous) => {
              const next = new Set(previous);
              for (const key of succeeded) {
                next.delete(key);
              }
              return next;
            });
          }}
        />
      )}
    </Div>
  );
}
