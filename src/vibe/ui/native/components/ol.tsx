import * as React from "react";
import { type AccessibilityRole, Pressable, View } from "react-native";

import { cn } from "../../../unified-ui/_shared/cn";
import type { OlMouseEvent, OlProps } from "../../web/components/ol";
import { applyStyleType } from "../../web/utils/style-type";
import { convertCSSToViewStyle, styledNative } from "../utils/style-converter";

const StyledPressable = styledNative(Pressable);
const StyledView = styledNative(View);

function Ol({
  className,
  children,
  style,
  onClick,
  onMouseEnter,
  onMouseLeave,
  start,
  role,
  "aria-label": ariaLabel,
  id,
}: OlProps): React.JSX.Element {
  const nativeStyle = style ? convertCSSToViewStyle(style) : undefined;

  const handlePress = onClick
    ? (): void => {
        const event: OlMouseEvent = {
          preventDefault: (): void => {
            // No-op for native
          },
          stopPropagation: (): void => {
            // No-op for native
          },
        };
        onClick(event);
      }
    : undefined;

  const handlePressIn = onMouseEnter
    ? (): void => {
        const event: OlMouseEvent = {
          preventDefault: (): void => {
            // No-op for native
          },
          stopPropagation: (): void => {
            // No-op for native
          },
        };
        onMouseEnter(event);
      }
    : undefined;

  const handlePressOut = onMouseLeave
    ? (): void => {
        const event: OlMouseEvent = {
          preventDefault: (): void => {
            // No-op for native
          },
          stopPropagation: (): void => {
            // No-op for native
          },
        };
        onMouseLeave(event);
      }
    : undefined;

  // Native doesn't support list styling (start, reversed, type, style) - these are CSS-only
  // But we accept them for API compatibility

  // Valid React Native accessibility roles
  const validRoles: AccessibilityRole[] = [
    "none",
    "button",
    "link",
    "search",
    "image",
    "keyboardkey",
    "text",
    "adjustable",
    "imagebutton",
    "header",
    "summary",
    "alert",
    "checkbox",
    "combobox",
    "menu",
    "menubar",
    "menuitem",
    "progressbar",
    "radio",
    "radiogroup",
    "scrollbar",
    "spinbutton",
    "switch",
    "tab",
    "tablist",
    "timer",
    "toolbar",
    "list",
  ];

  const accessibilityRole: AccessibilityRole | undefined =
    role && validRoles.includes(role) ? role : undefined;

  // If we have click handlers, use Pressable, otherwise use View
  if (onClick || onMouseEnter || onMouseLeave) {
    return (
      <StyledPressable
        {...applyStyleType({ nativeStyle, className: cn(className) })}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole={accessibilityRole}
        accessibilityLabel={ariaLabel}
        accessibilityValue={
          start === undefined ? undefined : { text: String(start) }
        }
        nativeID={id}
      >
        {children}
      </StyledPressable>
    );
  }

  return (
    <StyledView
      {...applyStyleType({ nativeStyle, className: cn(className) })}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={ariaLabel}
      accessibilityValue={
        start === undefined ? undefined : { text: String(start) }
      }
      nativeID={id}
    >
      {children}
    </StyledView>
  );
}

export { Ol };
