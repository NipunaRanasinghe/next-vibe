import * as TablePrimitive from "@rn-primitives/table";
import * as React from "react";
import type { ViewStyle } from "react-native";
import { Pressable, Text as RNText, View as RNView } from "react-native";

import { cn } from "../../../unified-ui/_shared/cn";
// MUST import ALL props interfaces from web version (NO local type definitions)
import type {
  TableBodyProps,
  TableCaptionProps,
  TableCellProps,
  TableFooterProps,
  TableHeaderProps,
  TableHeadProps,
  TableProps,
  TableRowProps,
} from "../../web/components/table";
import { applyStyleType } from "../../web/utils/style-type";
import { convertCSSToViewStyle, styledNative } from "../utils/style-converter";
import { TextClassContext } from "./text";

const StyledTableRoot = styledNative(TablePrimitive.Root);
const StyledTableHeader = styledNative(TablePrimitive.Header);
const StyledTableBody = styledNative(TablePrimitive.Body);
const StyledTableFooter = styledNative(TablePrimitive.Footer);
const StyledTableRow = styledNative(TablePrimitive.Row);
const StyledTableHead = styledNative(TablePrimitive.Head);
const StyledTableCell = styledNative(TablePrimitive.Cell);

// Wrapper view for table container (mimics web's div wrapper)
const StyledView = styledNative(RNView);
const NOOP = (): void => undefined;

// Helper to wrap text strings in Text component for React Native
function renderTableCellChildren(content: React.ReactNode): React.ReactNode {
  if (typeof content === "string" || typeof content === "number") {
    return <RNText>{content}</RNText>;
  }
  return content;
}

function Table({
  className,
  style,
  children,
  ...props
}: TableProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <StyledView className="relative w-full overflow-auto">
      <StyledTableRoot
        {...applyStyleType({
          nativeStyle,
          className: cn("w-full caption-bottom text-sm", className),
        })}
        {...props}
      >
        {children}
      </StyledTableRoot>
    </StyledView>
  );
}
Table.displayName = "Table";

function TableHeader({
  className,
  style,
  children,
  ...props
}: TableHeaderProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <StyledTableHeader
      {...applyStyleType({
        nativeStyle,
        className: cn("[&_tr]:border-b", className),
      })}
      {...props}
    >
      {children}
    </StyledTableHeader>
  );
}
TableHeader.displayName = "TableHeader";

function TableBody({
  className,
  style,
  children,
  ...props
}: TableBodyProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <StyledTableBody
      {...applyStyleType({
        nativeStyle,
        className: cn("[&_tr:last-child]:border-0", className),
      })}
      {...props}
    >
      {children}
    </StyledTableBody>
  );
}
TableBody.displayName = "TableBody";

function TableFooter({
  className,
  style,
  children,
  ...props
}: TableFooterProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <StyledTableFooter
      {...applyStyleType({
        nativeStyle,
        className: cn(
          "border-t bg-accent font-medium [&>tr]:last:border-b-0",
          className,
        ),
      })}
      {...props}
    >
      {children}
    </StyledTableFooter>
  );
}
TableFooter.displayName = "TableFooter";

function TableRow({
  className,
  style,
  children,
  onClick,
  // Extract web-only props to prevent passing to native primitives
  onKeyDown,
  role,
  tabIndex,
  ...props
}: TableRowProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <StyledTableRow
      {...applyStyleType({
        nativeStyle,
        className: cn(
          "border-b transition-colors hover:bg-accent data-[state=selected]:bg-muted",
          onClick && "cursor-pointer",
          className,
        ),
      })}
      onPress={onClick}
      accessibilityRole={role}
      accessible={tabIndex === undefined ? undefined : tabIndex >= 0}
      onAccessibilityAction={
        onKeyDown
          ? (event): void => {
              if (event.nativeEvent.actionName === "activate") {
                const target = {
                  addEventListener: NOOP,
                  removeEventListener: NOOP,
                  dispatchEvent: (): boolean => false,
                };
                onKeyDown({
                  currentTarget: target,
                  target,
                  key: "Enter",
                  code: "Enter",
                  preventDefault: NOOP,
                  stopPropagation: NOOP,
                  shiftKey: false,
                  ctrlKey: false,
                  altKey: false,
                  metaKey: false,
                  repeat: false,
                  location: 0,
                  bubbles: false,
                  cancelable: true,
                  defaultPrevented: false,
                  eventPhase: 0,
                  isTrusted: true,
                  timeStamp: Date.now(),
                  type: "keydown",
                });
              }
            }
          : undefined
      }
      {...props}
    >
      {children}
    </StyledTableRow>
  );
}
TableRow.displayName = "TableRow";

function TableHead({
  className,
  style,
  width,
  children,
  // Extract web-only props for native handling
  onClick,
  onKeyDown,
  role,
  tabIndex,
  "aria-sort": ariaSort,
  ...props
}: TableHeadProps): React.JSX.Element {
  const computedStyle: ViewStyle = {
    ...(style ? convertCSSToViewStyle(style) : {}),
    ...(width !== undefined
      ? { width: typeof width === "number" ? width : undefined }
      : {}),
  };

  const isInteractive = onClick || onKeyDown;

  const headContent = (
    <StyledTableHead
      className={cn(
        "h-10 px-2 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 *:[[role=checkbox]]:translate-y-0.5",
        className,
      )}
      style={computedStyle}
      accessibilityRole={role}
      accessible={tabIndex === undefined ? undefined : tabIndex >= 0}
      accessibilityValue={ariaSort ? { text: ariaSort } : undefined}
      {...props}
    >
      {renderTableCellChildren(children)}
    </StyledTableHead>
  );

  if (isInteractive) {
    return (
      <TextClassContext.Provider value="text-muted-foreground">
        <Pressable
          onPress={onClick}
          accessibilityRole={role}
          accessible={tabIndex === undefined ? undefined : tabIndex >= 0}
          accessibilityValue={ariaSort ? { text: ariaSort } : undefined}
          onAccessibilityAction={
            onKeyDown
              ? (event): void => {
                  if (event.nativeEvent.actionName === "activate") {
                    onKeyDown({
                      key: "Enter",
                      preventDefault: (): void => {
                        return undefined;
                      },
                      stopPropagation: (): void => {
                        return undefined;
                      },
                    });
                  }
                }
              : undefined
          }
        >
          {headContent}
        </Pressable>
      </TextClassContext.Provider>
    );
  }

  return (
    <TextClassContext.Provider value="text-muted-foreground">
      {headContent}
    </TextClassContext.Provider>
  );
}
TableHead.displayName = "TableHead";

function TableCell({
  className,
  style,
  children,
  ...props
}: TableCellProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <StyledTableCell
      {...applyStyleType({
        nativeStyle,
        className: cn(
          "p-2 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
          className,
        ),
      })}
      {...props}
    >
      {renderTableCellChildren(children)}
    </StyledTableCell>
  );
}
TableCell.displayName = "TableCell";

function TableCaption({
  className,
  style,
  children,
}: TableCaptionProps): React.JSX.Element {
  const nativeStyle: ViewStyle | undefined = style
    ? convertCSSToViewStyle(style)
    : undefined;

  return (
    <RNText
      {...applyStyleType({
        nativeStyle,
        className: cn("mt-4 text-sm text-muted-foreground", className),
      })}
    >
      {children}
    </RNText>
  );
}
TableCaption.displayName = "TableCaption";

export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
};
