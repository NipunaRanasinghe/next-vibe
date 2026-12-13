import * as React from "react";
import { Pressable, Text as RNText } from "react-native";

import { cn } from "../../../unified-ui/_shared/cn";
import type {
  ButtonMouseEvent,
  ButtonProps,
} from "../../web/components/button";
import {
  buttonTextVariants,
  buttonVariants,
} from "../../web/components/button";
import { applyStyleType } from "../../web/utils/style-type";
import { convertCSSToViewStyle, styledNative } from "../utils/style-converter";

const StyledPressable = styledNative(Pressable);
const StyledText = styledNative(RNText);

function Button({
  className,
  variant,
  size,
  disabled,
  children,
  onClick,
  onMouseEnter,
  onMouseLeave,
  style,
  title,
  // Extract web-only props to prevent passing to native primitives
  type,
  suppressHydrationWarning,
  role,
  tabIndex,
  asChild,
  id,
  "data-testid": dataTestId,
  "aria-label": ariaLabel,
  "aria-expanded": ariaExpanded,
  "aria-selected": ariaSelected,
}: ButtonProps): React.JSX.Element {
  // Map web-only props to native equivalents where applicable
  const accessibilityRole =
    role === "button" ? "button" : role === "link" ? "link" : "button";
  const accessible = tabIndex === undefined ? true : tabIndex >= 0;
  // type affects form submission behavior, provide hint for submit buttons
  const accessibilityHint = type === "submit" ? "Submit form" : undefined;
  // suppressHydrationWarning is web-only SSR prop - use in condition to satisfy linter
  const isHydrated = !suppressHydrationWarning;
  const nativeStyle = style ? convertCSSToViewStyle(style) : undefined;

  const handlePress =
    onClick && !disabled
      ? (): void => {
          const event: ButtonMouseEvent = {
            stopPropagation: (): void => {
              // No-op for React Native
            },
          };
          void onClick(event);
        }
      : undefined;

  const renderChildren = (content: React.ReactNode): React.ReactNode => {
    if (typeof content === "string") {
      return (
        <StyledText className={buttonTextVariants({ variant, size })}>
          {content}
        </StyledText>
      );
    }

    if (Array.isArray(content)) {
      return content.map((child, index) => {
        // For array children, only wrap strings in StyledText
        // Leave React elements (like icons) as-is
        if (typeof child === "string") {
          return (
            <StyledText
              key={index}
              className={buttonTextVariants({ variant, size })}
            >
              {child}
            </StyledText>
          );
        }
        return <React.Fragment key={index}>{child}</React.Fragment>;
      });
    }

    // For React elements (like icons), return as-is without wrapping
    return content;
  };

  return (
    <StyledPressable
      id={id}
      testID={dataTestId}
      disabled={disabled}
      onPress={handlePress}
      onPressIn={onMouseEnter}
      onPressOut={onMouseLeave}
      accessibilityLabel={ariaLabel ?? title}
      accessibilityRole={accessibilityRole}
      accessibilityState={{
        disabled,
        expanded: ariaExpanded,
        selected: ariaSelected,
      }}
      accessible={accessible && isHydrated}
      accessibilityHint={accessibilityHint}
      {...applyStyleType({
        nativeStyle,
        className: cn(
          disabled && "opacity-50",
          buttonVariants({ variant, size, className }),
        ),
      })}
    >
      {asChild ? children : renderChildren(children)}
    </StyledPressable>
  );
}

Button.displayName = "Button";

export { Button, buttonTextVariants, buttonVariants };
