/**
 * Fast Ink Renderer
 * Type-safe drop-in replacement for Ink's render() for static (non-reactive) output
 * 3000x faster than Ink for static responses
 */

import "./reconciler-polyfill";

import type { ColorSupportLevel } from "chalk";
import { Chalk } from "chalk";
import cliBoxes from "cli-boxes";
import type { BoxProps, StaticProps, TextProps } from "ink";
import { Box, Static, Text } from "ink";
import React, {
  type JSXElementConstructor,
  type ReactElement,
  type ReactNode,
} from "react";
import Reconciler from "react-reconciler";
import {
  DefaultEventPriority,
  LegacyRoot,
} from "react-reconciler/constants.js";
import stringWidth from "string-width";
import stripAnsi from "strip-ansi";
import { z } from "zod";

import type { WidgetData } from "../../../../../core/utils/json";
import { parseError } from "../../../../../core/utils/parse-error";
import { shouldUseColors } from "../../../../../logger/colors";
import type { EndpointLogger } from "../../../../../logger/types";

/**
 * Width of a rendered line in terminal COLUMNS, not UTF-16 code units.
 *
 * Border width must be measured in terminal columns: rendered output already
 * carries the children's ANSI colour codes (zero columns but many bytes) and
 * may contain wide glyphs, so raw `.length` skews the right border away from
 * the text it is supposed to box.
 */
function displayWidth(line: string): number {
  return stringWidth(stripAnsi(line));
}

// NoEventPriority is available at runtime but not in type definitions
const NoEventPriority = 0;

// ============================================================================
// ERROR BOUNDARY - Catches render errors so they can be logged
// ============================================================================

interface ErrorBoundaryProps {
  children: ReactNode;
  onError: (error: Error) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class RenderErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    this.props.onError(error);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

/**
 * Colour depth is DETECTED, never forced.
 *
 * Hardcoding `level: 3` emitted 24-bit SGR escapes into pipes, dumb terminals
 * and `NO_COLOR` sessions. `shouldUseColors()` is the shared project policy
 * (NO_COLOR / FORCE_COLOR / TERM=dumb / non-TTY); chalk's own detection then
 * supplies the actual depth so a 16-colour terminal never gets truecolor.
 */
function resolveColorLevel(): ColorSupportLevel {
  if (!shouldUseColors()) {
    return 0;
  }

  // A bare Chalk instance auto-detects depth from the environment.
  const detected = new Chalk().level;

  // Policy says colour is wanted (e.g. FORCE_COLOR on a non-TTY) but detection
  // found none — fall back to basic 16-colour rather than dropping styling.
  return detected > 0 ? detected : 1;
}

const chalk = new Chalk({ level: resolveColorLevel() });

// Noop function for reconciler callbacks
// eslint-disable-next-line no-empty-function
const noop = (): void => {};

// ============================================================================
// TYPES
// ============================================================================

type ComponentFunction =
  | string
  | JSXElementConstructor<
      Record<
        string,
        ReactNode | Record<string, string | number | boolean | null | undefined>
      >
    >;

interface RenderNode {
  type: string | ComponentFunction;
  props: Record<
    string,
    string | number | boolean | null | undefined | RenderNode | RenderNode[]
  >;
  children: RenderNode[];
  /**
   * Ink's `internal_transform`. Ink's <Text> does NOT expose colour/bold/dim as
   * props — it renders `<ink-text style={…} internal_transform={fn}>` and puts
   * every style into that closure (see ink/build/components/Text.js). Since
   * createInstance only copies primitive props, dropping this function silently
   * discarded ALL text styling in the fast renderer.
   *
   * Ink's transform uses the default chalk instance, which auto-detects the
   * terminal — so styling appears on a TTY and piped output stays clean.
   */
  transform?: InkTextTransform;
}

interface HostContext {
  isInsideText: boolean;
}

/**
 * Ink's `internal_transform`: the closure <Text> uses to apply colour, bold,
 * dim, underline and friends to its rendered content.
 */
type InkTextTransform = (content: string) => string;

interface Container {
  node: RenderNode | null;
}

// ============================================================================
// HELPERS
// ============================================================================

const chalkFnSchema = z.custom<(text: string) => string>(
  (value) => typeof value === "function",
);
const reactNodeSchema = z.custom<ReactNode>(() => true);
const primitivePropSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.undefined(),
]);

function assertExhaustive(value: never): boolean {
  return Boolean(value);
}

/**
 * Safely apply a chalk color function
 */
function applyChalkColor(text: string, colorName: string): string {
  try {
    const parsedFn = chalkFnSchema.safeParse(Reflect.get(chalk, colorName));
    if (parsedFn.success) {
      const result = parsedFn.data(text);
      if (typeof result === "string") {
        return result;
      }
    }
  } catch {
    // Continue to hex fallback
  }

  // Try as hex color
  try {
    return chalk.hex(colorName)(text);
  } catch {
    // Invalid color, return unchanged
    return text;
  }
}

/**
 * Safely apply a chalk background color function
 */
function applyChalkBgColor(text: string, colorName: string): string {
  const bgColorKey = `bg${colorName.charAt(0).toUpperCase()}${colorName.slice(1)}`;

  try {
    const parsedFn = chalkFnSchema.safeParse(Reflect.get(chalk, bgColorKey));
    if (parsedFn.success) {
      const result = parsedFn.data(text);
      if (typeof result === "string") {
        return result;
      }
    }
  } catch {
    // Continue to hex fallback
  }

  // Try as hex background color
  try {
    return chalk.bgHex(colorName)(text);
  } catch {
    // Invalid color, return unchanged
    return text;
  }
}

// ============================================================================
// ELEMENT PARSING
// ============================================================================

/**
 * Parse React element tree into a simple node structure
 */
function parseElement(element: ReactNode): RenderNode | null {
  if (!element) {
    return null;
  }

  // Handle text nodes
  if (typeof element === "string" || typeof element === "number") {
    return {
      type: "text",
      props: { content: String(element) },
      children: [],
    };
  }

  // Handle booleans/null/undefined (skip them)
  if (typeof element === "boolean") {
    return null;
  }

  // Handle React elements
  if (typeof element === "object" && "type" in element && element.type) {
    const children: RenderNode[] = [];

    // Safely access props - element.props is unknown type from React
    const elementProps = "props" in element ? element.props : null;
    const elementChildren =
      elementProps &&
      typeof elementProps === "object" &&
      "children" in elementProps
        ? elementProps.children
        : null;

    if (Array.isArray(elementChildren)) {
      for (const child of elementChildren) {
        const parsedChild = reactNodeSchema.safeParse(child);
        const parsed = parsedChild.success
          ? parseElement(parsedChild.data)
          : null;
        if (parsed) {
          children.push(parsed);
        }
      }
    } else if (elementChildren !== null && elementChildren !== undefined) {
      const parsedChild = reactNodeSchema.safeParse(elementChildren);
      const parsed = parsedChild.success
        ? parseElement(parsedChild.data)
        : null;
      if (parsed) {
        children.push(parsed);
      }
    }

    // Build props object safely without assertions
    const safeProps: Record<
      string,
      string | number | boolean | null | undefined | RenderNode | RenderNode[]
    > = {};

    if (elementProps && typeof elementProps === "object") {
      for (const key in elementProps) {
        if (
          key !== "children" &&
          Object.prototype.hasOwnProperty.call(elementProps, key)
        ) {
          const parsedVal = primitivePropSchema.safeParse(
            Reflect.get(elementProps, key),
          );
          if (parsedVal.success) {
            safeProps[key] = parsedVal.data;
          }
        }
      }
    }

    return {
      type: element.type,
      props: safeProps,
      children,
    };
  }

  return null;
}

// ============================================================================
// TEXT RENDERER - Exhaustive handling of all TextProps
// ============================================================================

/**
 * Render Text component to ANSI string
 * Exhaustively handles all TextProps from Ink
 */
function renderText(node: RenderNode): string {
  const props: Partial<TextProps> = node.props;

  // Collect text content from children
  let content = "";

  if (props.children !== null) {
    if (
      typeof props.children === "string" ||
      typeof props.children === "number"
    ) {
      content = String(props.children);
    } else if (typeof props.children === "object" && "type" in props.children) {
      // Handle nested React elements
      const childNode = parseElement(props.children);
      if (childNode) {
        content = renderNode(childNode);
      }
    }
  }

  // If no children prop, look in parsed children
  if (!content && node.children.length > 0) {
    content = node.children
      .map((child) => {
        if (child.type === "text" && typeof child.props.content === "string") {
          return child.props.content;
        }
        return renderNode(child);
      })
      .join("");
  }

  // Empty content - return empty string
  if (!content) {
    return "";
  }

  let styled = content;

  // ============================================================================
  // EXHAUSTIVE TEXT STYLING
  // ============================================================================

  // Text modifiers (order matters - modifiers should be applied before colors)
  if (props.bold) {
    styled = chalk.bold(styled);
  }
  if (props.italic) {
    styled = chalk.italic(styled);
  }
  if (props.underline) {
    styled = chalk.underline(styled);
  }
  if (props.strikethrough) {
    styled = chalk.strikethrough(styled);
  }
  if (props.inverse) {
    styled = chalk.inverse(styled);
  }

  // Dim color (applies to foreground)
  if (props.dimColor) {
    styled = chalk.dim(styled);
  }

  // Foreground color
  if (props.color) {
    styled = applyChalkColor(styled, props.color);
  }

  // Background color
  if (props.backgroundColor) {
    styled = applyChalkBgColor(styled, props.backgroundColor);
  }

  // Wrap property (text wrapping behavior)
  // Note: We don't implement actual wrapping in fast renderer (no layout engine)
  // For static output, we assume content is pre-formatted
  // Exhaustive check ensures we know about all wrap values even though we don't implement them
  if (props.wrap !== undefined) {
    const wrap = props.wrap;
    switch (wrap) {
      case "wrap":
      case "hard":
      case "truncate":
      case "truncate-end":
      case "truncate-middle":
      case "truncate-start":
        // Not implemented - requires terminal width calculation
        break;
      default: {
        // Exhaustive check - if Ink adds new wrap values, TypeScript will error here
        assertExhaustive(wrap);
        break;
      }
    }
  }

  // Accessibility props (aria-label, aria-hidden) are not rendered in terminal output.

  // Ink's own styling, applied last so it composes over anything set above.
  // This is where colour/bold/dim from <Text color=… bold> actually land — they
  // are never props, only this closure.
  if (node.transform) {
    styled = node.transform(styled);
  }

  return styled;
}

// ============================================================================
// BOX RENDERER - Exhaustive handling of all BoxProps
// ============================================================================

/**
 * Helper to apply padding to each line
 */
function applyPadding(
  text: string,
  top: number,
  bottom: number,
  left: number,
  right: number,
): string {
  const lines = text.split("\n");

  // Apply left and right padding
  const paddedLines = lines.map(
    (line) => " ".repeat(left) + line + " ".repeat(right),
  );

  // Apply top and bottom padding
  const topPadding = "\n".repeat(top);
  const bottomPadding = "\n".repeat(bottom);

  return topPadding + paddedLines.join("\n") + bottomPadding;
}

/**
 * Render Box component to ANSI string
 * Exhaustively handles all BoxProps from Ink
 */
function renderBox(node: RenderNode): string {
  const props: Partial<BoxProps> = node.props;

  // Render children first
  const childOutputs: string[] = [];
  for (const child of node.children) {
    const childOutput = renderNode(child);
    if (childOutput) {
      childOutputs.push(childOutput);
    }
  }

  // ============================================================================
  // FLEX LAYOUT (simplified for static output)
  // ============================================================================

  let output = "";

  // Row children that the web spaces apart (gap, justify-between, ...) would
  // otherwise be glued together ("Total€47.60"): one space stands in for it.
  const rowSeparator =
    (props.columnGap ?? props.gap ?? 0) > 0 ||
    props.justifyContent === "space-between" ||
    props.justifyContent === "space-around" ||
    props.justifyContent === "space-evenly"
      ? " "
      : "";

  // FlexDirection determines how children are joined
  // Exhaustive switch to ensure all flex directions are handled
  const flexDirection = props.flexDirection ?? "row"; // default is row
  switch (flexDirection) {
    case "column":
      output = childOutputs.join("\n");
      break;
    case "column-reverse":
      output = childOutputs.toReversed().join("\n");
      break;
    case "row":
      output = childOutputs.join(rowSeparator);
      break;
    case "row-reverse":
      output = childOutputs.toReversed().join(rowSeparator);
      break;
    default: {
      // Exhaustive check - if Ink adds new flexDirection values, TypeScript will error here
      assertExhaustive(flexDirection);
      output = childOutputs.join("");
      break;
    }
  }

  // FlexWrap - exhaustive check for all possible values
  // Not implemented (requires layout engine), but we check we know all values
  if (props.flexWrap !== undefined) {
    const flexWrap = props.flexWrap;
    switch (flexWrap) {
      case "nowrap":
      case "wrap":
      case "wrap-reverse":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(flexWrap);
        break;
      }
    }
  }

  // AlignItems - exhaustive check
  if (props.alignItems !== undefined) {
    const alignItems = props.alignItems;
    switch (alignItems) {
      case "flex-start":
      case "center":
      case "flex-end":
      case "stretch":
      case "baseline":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(alignItems);
        break;
      }
    }
  }

  // AlignSelf - exhaustive check
  if (props.alignSelf !== undefined) {
    const alignSelf = props.alignSelf;
    switch (alignSelf) {
      case "flex-start":
      case "center":
      case "flex-end":
      case "auto":
      case "baseline":
      case "stretch":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(alignSelf);
        break;
      }
    }
  }

  // JustifyContent - exhaustive check
  if (props.justifyContent !== undefined) {
    const justifyContent = props.justifyContent;
    switch (justifyContent) {
      case "flex-start":
      case "flex-end":
      case "space-between":
      case "space-around":
      case "space-evenly":
      case "center":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(justifyContent);
        break;
      }
    }
  }

  // Flex/gap/dimension properties (flexGrow, flexShrink, flexBasis, gap, columnGap,
  // rowGap, width, height, minWidth, minHeight) require a full layout engine.

  // Display property - exhaustive check
  if (props.display !== undefined) {
    const display = props.display;
    switch (display) {
      case "flex":
        // Default behavior, continue rendering
        break;
      case "none":
        return ""; // Don't render hidden elements
      default: {
        assertExhaustive(display);
        break;
      }
    }
  }

  // Position property - exhaustive check
  if (props.position !== undefined) {
    const position = props.position;
    switch (position) {
      case "absolute":
      case "relative":
      case "static":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(position);
        break;
      }
    }
  }

  // Overflow property - exhaustive check
  if (props.overflow !== undefined) {
    const overflow = props.overflow;
    switch (overflow) {
      case "visible":
      case "hidden":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(overflow);
        break;
      }
    }
  }

  // OverflowX - exhaustive check
  if (props.overflowX !== undefined) {
    const overflowX = props.overflowX;
    switch (overflowX) {
      case "visible":
      case "hidden":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(overflowX);
        break;
      }
    }
  }

  // OverflowY - exhaustive check
  if (props.overflowY !== undefined) {
    const overflowY = props.overflowY;
    switch (overflowY) {
      case "visible":
      case "hidden":
        // Not implemented - requires layout engine
        break;
      default: {
        assertExhaustive(overflowY);
        break;
      }
    }
  }

  // ============================================================================
  // PADDING (can be implemented without layout engine)
  // ============================================================================

  // Calculate padding (shorthands expand to individual values)
  let paddingTop = props.paddingTop ?? 0;
  let paddingBottom = props.paddingBottom ?? 0;
  let paddingLeft = props.paddingLeft ?? 0;
  let paddingRight = props.paddingRight ?? 0;

  // Apply paddingY (shorthand for top + bottom)
  if (props.paddingY !== undefined) {
    paddingTop = props.paddingY;
    paddingBottom = props.paddingY;
  }

  // Apply paddingX (shorthand for left + right)
  if (props.paddingX !== undefined) {
    paddingLeft = props.paddingX;
    paddingRight = props.paddingX;
  }

  // Apply padding (shorthand for all sides)
  if (props.padding !== undefined) {
    paddingTop = props.padding;
    paddingBottom = props.padding;
    paddingLeft = props.padding;
    paddingRight = props.padding;
  }

  if (paddingTop || paddingBottom || paddingLeft || paddingRight) {
    output = applyPadding(
      output,
      paddingTop,
      paddingBottom,
      paddingLeft,
      paddingRight,
    );
  }

  // ============================================================================
  // BORDERS (can be implemented without layout engine)
  // ============================================================================

  // Border rendering (simplified - only supports basic borders)
  if (props.borderStyle) {
    const borderTop = props.borderTop ?? true;
    const borderBottom = props.borderBottom ?? true;
    const borderLeft = props.borderLeft ?? true;
    const borderRight = props.borderRight ?? true;

    const lines = output.split("\n");
    const maxWidth = Math.max(...lines.map(displayWidth), 0);

    // Get border characters based on style
    let borderChars: {
      topLeft: string;
      topRight: string;
      bottomLeft: string;
      bottomRight: string;
      horizontal: string;
      vertical: string;
    };

    if (typeof props.borderStyle === "string") {
      // Named border style
      const boxStyle = cliBoxes[props.borderStyle];
      if (boxStyle) {
        borderChars = {
          topLeft: boxStyle.topLeft,
          topRight: boxStyle.topRight,
          bottomLeft: boxStyle.bottomLeft,
          bottomRight: boxStyle.bottomRight,
          horizontal: boxStyle.top,
          vertical: boxStyle.left,
        };
      } else {
        // Fallback to single style
        borderChars = {
          topLeft: "┌",
          topRight: "┐",
          bottomLeft: "└",
          bottomRight: "┘",
          horizontal: "─",
          vertical: "│",
        };
      }
    } else {
      // Custom border style object
      borderChars = {
        topLeft: props.borderStyle.topLeft ?? "┌",
        topRight: props.borderStyle.topRight ?? "┐",
        bottomLeft: props.borderStyle.bottomLeft ?? "└",
        bottomRight: props.borderStyle.bottomRight ?? "┘",
        horizontal: props.borderStyle.top ?? "─",
        vertical: props.borderStyle.left ?? "│",
      };
    }

    // Apply border colors
    const applyBorderColor = (
      char: string,
      color?: string,
      dim?: boolean,
    ): string => {
      let styled = char;
      if (dim) {
        styled = chalk.dim(styled);
      }
      if (color) {
        styled = applyChalkColor(styled, color);
      }
      return styled;
    };

    const borderColor = props.borderColor;
    const borderTopColor = props.borderTopColor ?? borderColor;
    const borderBottomColor = props.borderBottomColor ?? borderColor;
    const borderLeftColor = props.borderLeftColor ?? borderColor;
    const borderRightColor = props.borderRightColor ?? borderColor;

    const borderDimColor = props.borderDimColor ?? false;
    const borderTopDimColor = props.borderTopDimColor ?? borderDimColor;
    const borderBottomDimColor = props.borderBottomDimColor ?? borderDimColor;
    const borderLeftDimColor = props.borderLeftDimColor ?? borderDimColor;
    const borderRightDimColor = props.borderRightDimColor ?? borderDimColor;

    // Build bordered output
    const borderedLines: string[] = [];

    // Top border
    if (borderTop) {
      const left = borderLeft
        ? applyBorderColor(
            borderChars.topLeft,
            borderTopColor,
            borderTopDimColor,
          )
        : "";
      const middle = applyBorderColor(
        borderChars.horizontal.repeat(maxWidth),
        borderTopColor,
        borderTopDimColor,
      );
      const right = borderRight
        ? applyBorderColor(
            borderChars.topRight,
            borderTopColor,
            borderTopDimColor,
          )
        : "";
      borderedLines.push(left + middle + right);
    }

    // Content with side borders
    for (const line of lines) {
      const left = borderLeft
        ? applyBorderColor(
            borderChars.vertical,
            borderLeftColor,
            borderLeftDimColor,
          )
        : "";
      const right = borderRight
        ? applyBorderColor(
            borderChars.vertical,
            borderRightColor,
            borderRightDimColor,
          )
        : "";
      const paddedLine =
        line + " ".repeat(Math.max(0, maxWidth - displayWidth(line)));
      borderedLines.push(left + paddedLine + right);
    }

    // Bottom border
    if (borderBottom) {
      const left = borderLeft
        ? applyBorderColor(
            borderChars.bottomLeft,
            borderBottomColor,
            borderBottomDimColor,
          )
        : "";
      const middle = applyBorderColor(
        borderChars.horizontal.repeat(maxWidth),
        borderBottomColor,
        borderBottomDimColor,
      );
      const right = borderRight
        ? applyBorderColor(
            borderChars.bottomRight,
            borderBottomColor,
            borderBottomDimColor,
          )
        : "";
      borderedLines.push(left + middle + right);
    }

    output = borderedLines.join("\n");
  }

  // ============================================================================
  // MARGINS (can be implemented without layout engine)
  // ============================================================================

  // Calculate margins (shorthands expand to individual values)
  let marginTop = props.marginTop ?? 0;
  let marginBottom = props.marginBottom ?? 0;
  let marginLeft = props.marginLeft ?? 0;
  let marginRight = props.marginRight ?? 0;

  // Apply marginY (shorthand for top + bottom)
  if (props.marginY !== undefined) {
    marginTop = props.marginY;
    marginBottom = props.marginY;
  }

  // Apply marginX (shorthand for left + right)
  if (props.marginX !== undefined) {
    marginLeft = props.marginX;
    marginRight = props.marginX;
  }

  // Apply margin (shorthand for all sides)
  if (props.margin !== undefined) {
    marginTop = props.margin;
    marginBottom = props.margin;
    marginLeft = props.margin;
    marginRight = props.margin;
  }

  // Apply margins
  if (marginTop) {
    output = "\n".repeat(marginTop) + output;
  }
  if (marginBottom) {
    output = output + "\n".repeat(marginBottom);
  }
  if (marginLeft || marginRight) {
    const lines = output.split("\n");
    const leftMargin = " ".repeat(marginLeft);
    const rightMargin = " ".repeat(marginRight);
    output = lines.map((line) => leftMargin + line + rightMargin).join("\n");
  }

  // ============================================================================
  // BACKGROUND COLOR
  // ============================================================================

  if (props.backgroundColor) {
    // Apply background color to each line
    const bgColor = props.backgroundColor;
    const lines = output.split("\n");
    output = lines.map((line) => applyChalkBgColor(line, bgColor)).join("\n");
  }

  // ============================================================================
  // ACCESSIBILITY PROPS (not rendered in terminal, but exhaustively checked)
  // ============================================================================

  // Aria label, hidden, and state are not rendered in terminal output.

  // Aria role - exhaustive check for all possible roles
  if (props["aria-role"] !== undefined) {
    const ariaRole = props["aria-role"];
    switch (ariaRole) {
      case "button":
      case "checkbox":
      case "combobox":
      case "list":
      case "listbox":
      case "listitem":
      case "menu":
      case "menuitem":
      case "option":
      case "progressbar":
      case "radio":
      case "radiogroup":
      case "tab":
      case "tablist":
      case "table":
      case "textbox":
      case "timer":
      case "toolbar":
        // Not rendered in terminal output
        break;
      default: {
        assertExhaustive(ariaRole);
        break;
      }
    }
  }

  return output;
}

// ============================================================================
// STATIC RENDERER - Exhaustive handling of StaticProps
// ============================================================================

/**
 * Render Static component
 * Exhaustively handles all StaticProps from Ink
 */
function renderStatic(node: RenderNode): string {
  const props: Partial<StaticProps<WidgetData>> = node.props;

  // If no items, render children normally
  if (!props.items || !Array.isArray(props.items)) {
    return node.children.map(renderNode).join("");
  }

  // Render each item using the children render function
  const outputs: string[] = [];
  for (let index = 0; index < props.items.length; index++) {
    const item = props.items[index];

    if (typeof props.children === "function") {
      const element = props.children(item, index);
      const parsed = parseElement(element);
      if (parsed) {
        outputs.push(renderNode(parsed));
      }
    }
  }

  let output = outputs.join("");

  // Apply container styles (Static accepts style prop with Box styles)
  if (props.style) {
    const styleProps: Record<
      string,
      string | number | boolean | null | undefined
    > = {};
    for (const [styleKey, styleVal] of Object.entries(props.style)) {
      const parsedVal = primitivePropSchema.safeParse(styleVal);
      if (parsedVal.success) {
        styleProps[styleKey] = parsedVal.data;
      }
    }
    // Render as a box with these styles
    const boxNode: RenderNode = {
      type: Box,
      props: styleProps,
      children: [{ type: "text", props: { content: output }, children: [] }],
    };
    output = renderBox(boxNode);
  }

  return output;
}

// ============================================================================
// REACT RECONCILER - Proper hook support via react-reconciler
// ============================================================================

/**
 * Create a custom reconciler for static rendering
 * This is how Ink and renderToStaticMarkup work internally
 */
function createStaticReconciler(): ReturnType<typeof Reconciler> {
  // Track current update priority (like Ink does)
  let currentUpdatePriority = NoEventPriority;

  const hostConfig = {
    // Configuration (matching Ink's setup)
    isPrimaryRenderer: true,
    supportsMutation: true,
    supportsHydration: false,
    supportsPersistence: false,
    supportsTestSelectors: false,

    createInstance(
      type: string,
      props: Record<
        string,
        | ReactNode
        | InkTextTransform
        | Record<string, string | number | boolean | null | undefined>
      >,
    ): RenderNode {
      const instance: RenderNode = {
        type,
        props: {},
        children: [],
      };

      // Copy primitive props
      for (const key in props) {
        if (
          key !== "children" &&
          Object.prototype.hasOwnProperty.call(props, key)
        ) {
          const propValue = props[key];

          // Ink carries all text styling in this closure, not in props — the
          // prop union above models it, so `typeof` narrows it directly.
          if (key === "internal_transform" && typeof propValue === "function") {
            instance.transform = propValue;
          } else if (
            key === "style" &&
            propValue &&
            typeof propValue === "object"
          ) {
            // Copy all style properties to top-level props
            for (const styleKey in propValue) {
              if (Object.prototype.hasOwnProperty.call(propValue, styleKey)) {
                const parsedStyleVal = primitivePropSchema.safeParse(
                  Reflect.get(propValue, styleKey),
                );
                if (parsedStyleVal.success) {
                  instance.props[styleKey] = parsedStyleVal.data;
                }
              }
            }
          } else if (
            typeof propValue === "string" ||
            typeof propValue === "number" ||
            typeof propValue === "boolean" ||
            propValue === null ||
            propValue === undefined
          ) {
            instance.props[key] = propValue;
          }
        }
      }

      return instance;
    },

    createTextInstance(text: string): RenderNode {
      return {
        type: "text",
        props: { content: text },
        children: [],
      };
    },

    appendInitialChild(parent: RenderNode, child: RenderNode): void {
      parent.children.push(child);
    },

    appendChild(parent: RenderNode, child: RenderNode): void {
      parent.children.push(child);
    },

    appendChildToContainer(container: Container, child: RenderNode): void {
      container.node = child;
    },

    finalizeInitialChildren(): boolean {
      return false;
    },

    // Updates (no-ops for static rendering)
    prepareUpdate(): null {
      return null;
    },

    commitUpdate: noop,
    commitTextUpdate: noop,

    resetTextContent: noop,

    // Removals (no-ops for static rendering)
    removeChild: noop,
    removeChildFromContainer: noop,

    // Insertion (no-ops for static rendering)
    insertBefore: noop,
    insertInContainerBefore: noop,

    // Context
    getRootHostContext(): HostContext {
      return { isInsideText: false };
    },

    getChildHostContext(parentContext: HostContext, type: string): HostContext {
      const isInsideText = type === "ink-text" || type === "ink-virtual-text";

      if (parentContext.isInsideText === isInsideText) {
        return parentContext;
      }

      return { isInsideText };
    },

    shouldSetTextContent(): boolean {
      return false;
    },

    prepareForCommit(): null {
      return null;
    },

    resetAfterCommit: noop,

    getPublicInstance(instance: RenderNode): RenderNode {
      return instance;
    },

    preparePortalMount(): null {
      return null;
    },

    // Static rendering must be fully synchronous. React uses scheduleTimeout to
    // defer passive-effect flushing when microtasks aren't supported. If we let
    // it schedule real timers, effects (e.g. Radix's requestAnimationFrame in a
    // useEffect) fire on a LATER tick - outside our try/catch - and any throw
    // there escapes the error boundary, causing React to re-render the root
    // forever (infinite log spam -> OOM). We no-op scheduling and instead drain
    // passive effects synchronously inside renderWithReconciler's guarded block.
    scheduleTimeout(): number {
      return -1;
    },
    cancelTimeout: noop,
    noTimeout: -1,

    now: Date.now,

    clearContainer(): boolean {
      return false;
    },

    // React 19 required functions
    getCurrentEventPriority(): number {
      return DefaultEventPriority;
    },

    getCurrentUpdatePriority(): number {
      return currentUpdatePriority;
    },

    resolveUpdatePriority(): number {
      if (currentUpdatePriority !== NoEventPriority) {
        return currentUpdatePriority;
      }
      return DefaultEventPriority;
    },

    resolveEventTimeStamp(): number {
      return -1.1;
    },

    resolveEventType(): null {
      return null;
    },

    setCurrentUpdatePriority(newPriority: number): void {
      currentUpdatePriority = newPriority;
    },

    maySuspendCommit(): boolean {
      return false;
    },

    preloadInstance(): boolean {
      return true;
    },

    startSuspendingCommit: noop,
    suspendInstance: noop,
    waitForCommitToBeReady(): null {
      return null;
    },

    resetFormInstance: noop,
    requestPostPaintCallback: noop,
    shouldAttemptEagerTransition(): boolean {
      return false;
    },
    trackSchedulerEvent: noop,

    getInstanceFromNode(): null {
      return null;
    },

    beforeActiveInstanceBlur: noop,
    afterActiveInstanceBlur: noop,

    prepareScopeUpdate: noop,
    getInstanceFromScope(): null {
      return null;
    },

    detachDeletedInstance: noop,

    // React 19 form-state plumbing. The reconciler reads both unconditionally
    // while building the host transition context; leaving them undefined makes
    // it dereference a missing context during render, so these are runtime
    // requirements, not just type requirements. This renderer has no form
    // primitives and never suspends on an action, so "not pending" is a
    // constant and the context value never changes.
    NotPendingTransition: null,
    HostTransitionContext: React.createContext<null>(null),
  };

  // @types/react-reconciler's ReactContext<T> demands renderer internals
  // (_currentValue, _currentValue2, _threadCount) that @types/react's Context<T>
  // does not expose, so the two packages are structurally incompatible here.
  // The directive is used deliberately in preference to a cast: it asserts
  // nothing false about the value, and it FAILS the build the day the two
  // packages line up, so it cannot rot into a permanent silent exception.
  // Dropping the field instead would trade a type error for a real React 19
  // runtime gap - the reconciler reads it unconditionally during render.
  // @ts-expect-error -- see above: cross-package ReactContext incompatibility
  return Reconciler(hostConfig);
}

// Cache the reconciler instance.
// @types/react-reconciler 0.33 declares updateContainerSync, flushSyncWork and
// flushPassiveEffects itself, so the local ExtendedReconciler that used to patch
// them in is gone — it had drifted out of sync (it typed updateContainerSync as
// returning void where the real signature returns a Lane) and only compiled
// behind a cast.
let reconciler: ReturnType<typeof createStaticReconciler> | null = null;

/**
 * Render a React element tree with full hook support using react-reconciler.
 *
 * Uses the same API pattern as Ink: updateContainerSync → flushSyncWork.
 * Error callbacks on createContainer surface reconciler-internal errors that
 * would otherwise be swallowed silently (e.g. missing dispatcher methods).
 */
function renderWithReconciler(
  element: ReactElement,
  logger: EndpointLogger,
): RenderNode | null {
  if (!reconciler) {
    reconciler = createStaticReconciler();
  }

  const container: Container = { node: null };

  // Circuit breaker. A component that throws during render (e.g. a web-only
  // Radix widget calling browser APIs on CLI) is caught by an error boundary,
  // whose componentDidCatch setState + fallback UI can itself throw, which the
  // parent boundary catches, and so on - React re-renders the root
  // synchronously on every recovery attempt, never returning from
  // flushSyncWork. Left unbounded this floods logs with millions of lines and
  // OOMs the process. We count reported errors and, past a threshold, throw a
  // sentinel out of the error callback to unwind the synchronous recovery loop
  // back into the try/catch below - a clean, bounded failure instead of a hang.
  const MAX_RENDER_ERRORS = 8;
  let errorCount = 0;
  let tripped = false;
  let reportingRenderError = false;

  class RenderCircuitBreakerError extends Error {}

  const recordError = (label: string, err: Error): void => {
    errorCount += 1;
    // Only log the first handful; the rest are the same cascade repeating.
    reportingRenderError = true;
    try {
      if (errorCount <= 3) {
        logger.error(`[Fast Renderer] ${label}:`, parseError(err));
      } else if (errorCount === 4) {
        logger.error(
          "[Fast Renderer] Repeated render errors. The renderer will abort if the errors continue.",
          parseError(err),
        );
      }
    } finally {
      reportingRenderError = false;
    }
    if (errorCount >= MAX_RENDER_ERRORS && !tripped) {
      tripped = true;
      // oxlint-disable-next-line restricted-syntax -- circuit breaker: must throw to abort the render loop and unwind the ink tree; there is no ResponseType channel here.
      throw new RenderCircuitBreakerError(
        `Fast renderer aborted after ${errorCount} render errors`,
      );
    }
  };

  interface OpaqueReconcilerRoot {
    readonly _opaqueRoot?: true;
  }
  const root: OpaqueReconcilerRoot = z
    .custom<OpaqueReconcilerRoot>(() => true)
    .parse(
      reconciler.createContainer(
        container,
        LegacyRoot,
        null,
        false,
        null,
        "fast-renderer",
        (err) => {
          recordError("Reconciler uncaught error", parseError(err));
        },
        (err) => {
          recordError("Reconciler caught error (boundary)", parseError(err));
        },
        (err) => {
          recordError("Reconciler recoverable error", parseError(err));
        },
        // onDefaultTransitionIndicator: React 19 invokes this to show its built-in
        // pending indicator. A static CLI frame never transitions, so it is never
        // called - but the reconciler stores it unconditionally, so a function is
        // safer here than the null this used to pass under an `any` cast.
        noop,
        // transitionCallbacks: transition tracing is unused on the CLI.
        null,
      ),
    );

  let boundaryError: Error | null = null;
  const boundaryProps: ErrorBoundaryProps = {
    onError: (err: Error) => {
      boundaryError = err;
    },
    children: element,
  };
  const wrapped = React.createElement(RenderErrorBoundary, boundaryProps);

  // The error cascade is driven mostly through console.error (React's DEV error
  // logging and WidgetErrorBoundary.componentDidCatch both call it), not our
  // reconciler callbacks. We temporarily replace console.error/warn with a
  // counting proxy: after MAX_RENDER_ERRORS it throws the sentinel, which
  // unwinds React's synchronous recovery loop back into the catch below. This
  // is what actually bounds the "infinite log spam -> OOM" failure.
  /* eslint-disable no-console */
  const originalConsoleError = console.error;
  const originalConsoleWarn = console.warn;
  type ConsoleArgs = Parameters<typeof console.error>;
  const guardConsole = (original: (...a: ConsoleArgs) => void) => {
    return (...a: ConsoleArgs): void => {
      // The endpoint logger writes to console too. Only count messages
      // originating outside the renderer's own error reporting.
      if (reportingRenderError) {
        original(...a);
        return;
      }
      const cause = a.find(
        (argument): argument is Error => argument instanceof Error,
      );
      recordError(
        "Render error (console)",
        cause ?? new Error(String(a[0] ?? "")),
      );
      if (errorCount <= 3) {
        original(...a);
      }
    };
  };
  console.error = guardConsole(originalConsoleError);
  console.warn = guardConsole(originalConsoleWarn);
  /* eslint-enable no-console */

  try {
    // Use same render pattern as Ink: updateContainerSync then flushSyncWork.
    reconciler.updateContainerSync(wrapped, root, null, noop);
    reconciler.flushSyncWork();

    // Drain passive effects synchronously RIGHT HERE, inside the try, so any
    // throw (e.g. a web-only widget calling requestAnimationFrame in useEffect)
    // is caught below instead of firing on a later scheduler tick where it
    // would escape every boundary and loop the root forever. scheduleTimeout is
    // a no-op in our host config, so this is the only place effects ever run.
    reconciler.flushPassiveEffects();
  } catch (err) {
    if (err instanceof RenderCircuitBreakerError) {
      logger.error(`[Fast Renderer] ${err.message} - aborting render.`);
    } else {
      logger.error("[Fast Renderer] Reconciler error:", parseError(err));
    }
    // Still attempt to return whatever tree we produced before it threw.
  } finally {
    // Restore console before doing anything else that might log.
    /* eslint-disable no-console */
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
    /* eslint-enable no-console */

    // Tear the root down deterministically. Without this the container, its
    // fibers, and any queued work stay alive across renders and can be
    // re-scheduled, leaking memory over repeated CLI renders.
    try {
      reconciler.updateContainerSync(null, root, null, noop);
      reconciler.flushSyncWork();
    } catch {
      // Unmount best-effort; nothing actionable if teardown itself throws.
    }
  }

  if (boundaryError) {
    logger.error(
      "[Fast Renderer] Render error caught by boundary:",
      parseError(boundaryError),
    );
  }

  if (!container.node) {
    const elType = element.type;
    const componentName =
      typeof elType === "function"
        ? "displayName" in elType && typeof elType.displayName === "string"
          ? elType.displayName
          : elType.name || "Anonymous"
        : typeof elType === "string"
          ? elType
          : "Unknown";
    logger.error(
      `[Fast Renderer] Reconciler produced no output for <${componentName}>${boundaryError ? " (boundary caught error)" : ""}`,
    );
  }

  return container.node;
}

// ============================================================================
// NODE RENDERER - Dispatch to correct renderer
// ============================================================================

/**
 * Render a node to ANSI string
 */
function renderNode(node: RenderNode): string {
  const type = node.type;

  // Handle text nodes (from reconciler)
  if (type === "text" && node.props.content) {
    const content = node.props.content;
    if (
      typeof content === "string" ||
      typeof content === "number" ||
      typeof content === "boolean"
    ) {
      return String(content);
    }
    return "";
  }

  // Handle Text component (reconciler uses "ink-text")
  if (
    type === "ink-text" ||
    type === Text ||
    type === "Text" ||
    (typeof type === "function" && type.name === "Text")
  ) {
    return renderText(node);
  }

  // Handle Box component (reconciler uses "ink-box")
  if (
    type === "ink-box" ||
    type === Box ||
    type === "Box" ||
    (typeof type === "function" && type.name === "Box")
  ) {
    return renderBox(node);
  }

  // Handle Static component
  if (typeof type === "object" && type === Static) {
    return renderStatic(node);
  }

  if (typeof type === "function" && type.name === "Static") {
    return renderStatic(node);
  }

  // Function components should have been handled by reconciler already
  if (typeof type === "function") {
    return "";
  }

  // Fallback: render children
  return node.children.map(renderNode).join("");
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Fast render function - type-safe drop-in replacement for Ink's render()
 * Returns the rendered ANSI string instead of an Ink instance
 *
 * Use this for static (non-reactive) output where performance is critical
 *
 * @example
 * ```tsx
 * const output = renderToString(<MyComponent />);
 * console.log(output);
 * ```
 */
export function renderToString(
  element: ReactElement,
  logger: EndpointLogger,
): string {
  // ALWAYS use reconciler for everything - it handles contexts, hooks, everything properly
  const resolved = renderWithReconciler(element, logger);

  if (!resolved) {
    return "";
  }

  return renderNode(resolved);
}
