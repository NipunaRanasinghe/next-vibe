/* eslint-disable i18n/no-literal-string */
/**
 * CLI Button
 *
 * Focusable button with Enter/Space to activate onClick.
 * Uses Ink's useFocus for Tab navigation.
 */
import { cva } from "class-variance-authority";
import { Text, useFocus, useInput, useStdin } from "ink";
import type { JSX, ReactNode } from "react";
import { Children, Fragment, isValidElement, useEffect, useState } from "react";

import { useIsMcp } from "../../../unified-ui/_shared/use-widget-context";
import type { ButtonProps } from "../../web/components/button";
import { isOverlayOpen, useFocusScopeRegister, useShouldFocus } from "./dialog";
import { useDropdownTrigger } from "./dropdown-menu";
import { usePopoverTrigger } from "./popover";

// Stub variants for CLI - CSS classes are unused in terminal rendering
export const buttonVariants = cva("");
export const buttonTextVariants = cva("");
export type {
  ButtonMouseEvent,
  ButtonSize,
  ButtonVariant,
} from "../../web/components/button";

/**
 * True if a string is a meaningful label (more than just an icon/emoji).
 * Single emoji codepoints or 1-2 char strings are treated as icons.
 */
function isLabelText(s: string): boolean {
  const trimmed = s.trim();
  if (trimmed.length === 0) {
    return false;
  }
  // A single grapheme cluster (emoji or 1-char symbol) is not a label.
  // Count Unicode codepoints (surrogate pairs count as 1), not UTF-16 units.
  let codepoints = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.codePointAt(i);
    if (code !== undefined && code > 0xffff) {
      i += 1;
    }
    codepoints += 1;
    if (codepoints > 2) {
      return true;
    }
  }
  return false;
}

/**
 * Check if React children contain any visible label text (not just icons).
 */
function hasText(node: ReactNode): boolean {
  if (typeof node === "string") {
    return isLabelText(node);
  }
  if (typeof node === "number") {
    return true;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) {
    return false;
  }
  if (node.props.children) {
    return childrenHaveText(node.props.children);
  }
  return false;
}

function childrenHaveText(c: ReactNode): boolean {
  if (typeof c === "string") {
    return isLabelText(c);
  }
  if (typeof c === "number") {
    return true;
  }
  if (Array.isArray(c)) {
    return c.some(hasText);
  }
  if (isValidElement(c)) {
    return hasText(c);
  }
  return false;
}

/**
 * Build button label for CLI:
 * - No children → title alone
 * - Children with text → children alone (already labeled)
 * - Icon-only + focused → icon + title (acts like tooltip on hover)
 * - Icon-only + unfocused → icon only (compact)
 */
/**
 * Join a button's children with single spaces.
 *
 * A button is usually `<Icon/>` + label. On web the gap comes from the icon's
 * `mr-2`, but a CLI icon renders as an Ink <Text> and margin classes do not
 * apply to text — so the two ran together as `⚙Run Check`. Spacing has to be
 * real characters on a terminal.
 */
function spaceChildren(children: ReactNode): ReactNode {
  const parts = Children.toArray(children).filter(
    (child) => child !== null && child !== undefined && child !== "",
  );
  if (parts.length <= 1) {
    return parts[0] ?? null;
  }
  return parts.map((child, index) => (
    <Fragment key={index}>
      {index > 0 ? " " : ""}
      {child}
    </Fragment>
  ));
}

function buildLabel(
  children: ReactNode,
  title: string | undefined,
  isFocused: boolean,
): ReactNode {
  if (!children) {
    return title;
  }
  const arr = Children.toArray(children);
  if (arr.length === 0) {
    return title;
  }
  if (title && isFocused && !arr.some(hasText)) {
    return (
      <>
        {spaceChildren(children)} {title}
      </>
    );
  }
  return spaceChildren(children);
}

let buttonIdCounter = 0;

export function Button({
  variant,
  children,
  onClick,
  disabled,
  title,
}: ButtonProps): JSX.Element | null {
  const isMcp = useIsMcp();
  const { isRawModeSupported } = useStdin();
  const [focusId] = useState(() => `btn-${(buttonIdCounter++).toString()}`);
  const dropdownTrigger = useDropdownTrigger();
  const popoverTrigger = usePopoverTrigger();

  // Register this button's focus ID with parent trigger context for focus restoration
  useEffect(() => {
    if (dropdownTrigger) {
      dropdownTrigger.registerFocusId(focusId);
    }
    if (popoverTrigger) {
      popoverTrigger.registerFocusId(focusId);
    }
  }, [dropdownTrigger, popoverTrigger, focusId]);

  const shouldFocus = useShouldFocus();
  const { isFocused } = useFocus({
    id: focusId,
    autoFocus: false,
    isActive: !disabled && shouldFocus,
  });

  // Register with parent Dialog/Popover focus scope (if any) so the
  // container can auto-focus the first item when it opens.
  useFocusScopeRegister(focusId);

  useInput(
    (input, key) => {
      if (key.return || input === " ") {
        // Double-check focus: useEffectEvent reads the latest isFocused
        // from the render, catching cases where the subscription cleanup
        // hasn't run yet after focus moved away.
        if (!isFocused) {
          return;
        }
        // Suppress button activation while a dialog or popover is open —
        // prevents the wrong handler from firing on Enter/Space.
        if (isOverlayOpen()) {
          return;
        }
        // If inside asChild trigger contexts, toggle the overlay
        if (dropdownTrigger) {
          dropdownTrigger.toggle();
        }
        if (popoverTrigger) {
          popoverTrigger.toggle();
        }
        if (onClick) {
          void onClick({ stopPropagation: () => undefined });
        }
      }
    },
    { isActive: isRawModeSupported && !isMcp && isFocused && !disabled },
  );

  if (isMcp) {
    return null;
  }

  // CLI label: show children, append title only when focused (tooltip-like).
  // Skip title when children already has text to avoid duplication.
  const label = buildLabel(children, title, isFocused);

  // Focus indicator: «label» when focused, [label] when not.
  // Text-based so it survives ANSI stripping in agent frame capture.
  // Padded so the label never sits flush against the bracket: « Run Check »
  const open = isFocused ? "« " : "[ ";
  const close = isFocused ? " »" : " ]";

  if (variant === "destructive") {
    return (
      <Text color={isFocused ? "red" : undefined} dimColor={!isFocused}>
        {open}
        {label}
        {close}
      </Text>
    );
  }

  if (variant === "success") {
    return (
      <Text color={isFocused ? "green" : undefined} dimColor={!isFocused}>
        {open}
        {label}
        {close}
      </Text>
    );
  }

  if (variant === "link") {
    return (
      <Text color="cyan" underline={isFocused}>
        {open}
        {label}
        {close}
      </Text>
    );
  }

  return (
    <Text color={isFocused ? "cyan" : undefined} dimColor={!isFocused}>
      {open}
      {label}
      {close}
    </Text>
  );
}
