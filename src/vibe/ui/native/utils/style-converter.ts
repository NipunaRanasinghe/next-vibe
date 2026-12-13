/**
 * Centralized utility for converting React web CSSProperties to React Native styles
 * This ensures consistent style conversion across all native components
 */

import { styled } from "nativewind";
import type * as React from "react";
import type { ImageStyle, TextStyle, ViewStyle } from "react-native";
import { z } from "zod";

const styledComponentSchema = z.custom<
  React.ComponentType<{ style?: ViewStyle }>
>(() => true);

/**
 * Type-safe wrapper for nativewind's styled() function.
 * Handles the "Type instantiation is excessively deep" error from nativewind v5.
 *
 * @example
 * const StyledView = styledNative(View);
 * const StyledPressable = styledNative(Pressable);
 */
export function styledNative<T extends React.ElementType>(
  Component: T,
): React.ComponentType<React.ComponentProps<T> & { className?: string }>;
export function styledNative(Component: React.ElementType): React.ElementType {
  const parsed = styledComponentSchema.safeParse(Component);
  if (!parsed.success) {
    return Component;
  }
  return styled(parsed.data, {
    className: "style",
  });
}

/**
 * Type-safe wrapper for nativewind's styled() with ref forwarding support.
 * Use this for components that need ref forwarding (ScrollView, TextInput, etc.)
 *
 * @example
 * const StyledScrollView = styledNativeRef(ScrollView);
 */
export function styledNativeRef<
  T extends React.ElementType,
  R = React.ComponentRef<T>,
>(
  Component: T,
): React.ComponentType<
  React.ComponentProps<T> & { className?: string } & React.RefAttributes<R>
>;
export function styledNativeRef(
  Component: React.ElementType,
): React.ElementType {
  const parsed = styledComponentSchema.safeParse(Component);
  if (!parsed.success) {
    return Component;
  }
  return styled(parsed.data, {
    className: "style",
  });
}

function toNumber(value: string | number | undefined): number | undefined {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
}

function pickEnum<T extends string>(
  value: string | number | undefined,
  allowed: readonly T[],
): T | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  return allowed.find((item) => item === value);
}

const FLEX_DIRECTIONS = [
  "row",
  "column",
  "row-reverse",
  "column-reverse",
] as const satisfies readonly NonNullable<ViewStyle["flexDirection"]>[];

const FLEX_WRAPS = [
  "wrap",
  "nowrap",
  "wrap-reverse",
] as const satisfies readonly NonNullable<ViewStyle["flexWrap"]>[];

const ALIGN_ITEMS = [
  "flex-start",
  "flex-end",
  "center",
  "stretch",
  "baseline",
] as const satisfies readonly NonNullable<ViewStyle["alignItems"]>[];

const ALIGN_SELF = [
  "auto",
  "flex-start",
  "flex-end",
  "center",
  "stretch",
  "baseline",
] as const satisfies readonly NonNullable<ViewStyle["alignSelf"]>[];

const ALIGN_CONTENT = [
  "flex-start",
  "flex-end",
  "center",
  "stretch",
  "space-between",
  "space-around",
  "space-evenly",
] as const satisfies readonly NonNullable<ViewStyle["alignContent"]>[];

const JUSTIFY_CONTENT = [
  "flex-start",
  "flex-end",
  "center",
  "space-between",
  "space-around",
  "space-evenly",
] as const satisfies readonly NonNullable<ViewStyle["justifyContent"]>[];

const POSITIONS = [
  "absolute",
  "relative",
  "static",
] as const satisfies readonly NonNullable<ViewStyle["position"]>[];

const VIEW_OVERFLOWS = [
  "visible",
  "hidden",
  "scroll",
] as const satisfies readonly NonNullable<ViewStyle["overflow"]>[];

const IMAGE_OVERFLOWS = [
  "visible",
  "hidden",
] as const satisfies readonly NonNullable<ImageStyle["overflow"]>[];

const DISPLAYS = [
  "none",
  "flex",
  "contents",
] as const satisfies readonly NonNullable<ViewStyle["display"]>[];

const FONT_STYLES = [
  "normal",
  "italic",
] as const satisfies readonly NonNullable<TextStyle["fontStyle"]>[];

const TEXT_ALIGNS = [
  "auto",
  "left",
  "right",
  "center",
  "justify",
] as const satisfies readonly NonNullable<TextStyle["textAlign"]>[];

const TEXT_DECORATION_LINES = [
  "none",
  "underline",
  "line-through",
  "underline line-through",
] as const satisfies readonly NonNullable<TextStyle["textDecorationLine"]>[];

const TEXT_DECORATION_STYLES = [
  "solid",
  "double",
  "dotted",
  "dashed",
] as const satisfies readonly NonNullable<TextStyle["textDecorationStyle"]>[];

const TEXT_TRANSFORMS = [
  "none",
  "capitalize",
  "uppercase",
  "lowercase",
] as const satisfies readonly NonNullable<TextStyle["textTransform"]>[];

const FONT_WEIGHT_MAP: Record<string, NonNullable<TextStyle["fontWeight"]>> = {
  normal: "normal",
  bold: "bold",
  "100": "100",
  "200": "200",
  "300": "300",
  "400": "400",
  "500": "500",
  "600": "600",
  "700": "700",
  "800": "800",
  "900": "900",
};

function toFontWeight(
  value: React.CSSProperties["fontWeight"],
): TextStyle["fontWeight"] {
  if (value === undefined) {
    return undefined;
  }
  return FONT_WEIGHT_MAP[String(value)];
}

/**
 * Convert React.CSSProperties to React Native ViewStyle
 * Only converts properties that exist in both web CSS and React Native ViewStyle
 */
export function convertCSSToViewStyle(
  cssStyle: React.CSSProperties,
): ViewStyle {
  return {
    // Layout
    ...(cssStyle.width !== undefined && {
      width: cssStyle.width,
    }),
    ...(cssStyle.height !== undefined && {
      height: cssStyle.height,
    }),
    ...(cssStyle.minWidth !== undefined && {
      minWidth: cssStyle.minWidth,
    }),
    ...(cssStyle.minHeight !== undefined && {
      minHeight: cssStyle.minHeight,
    }),
    ...(cssStyle.maxWidth !== undefined && {
      maxWidth: cssStyle.maxWidth,
    }),
    ...(cssStyle.maxHeight !== undefined && {
      maxHeight: cssStyle.maxHeight,
    }),

    // Spacing
    ...(cssStyle.margin !== undefined && {
      margin: cssStyle.margin,
    }),
    ...(cssStyle.marginTop !== undefined && {
      marginTop: cssStyle.marginTop,
    }),
    ...(cssStyle.marginBottom !== undefined && {
      marginBottom: cssStyle.marginBottom,
    }),
    ...(cssStyle.marginLeft !== undefined && {
      marginLeft: cssStyle.marginLeft,
    }),
    ...(cssStyle.marginRight !== undefined && {
      marginRight: cssStyle.marginRight,
    }),
    ...(cssStyle.padding !== undefined && {
      padding: cssStyle.padding,
    }),
    ...(cssStyle.paddingTop !== undefined && {
      paddingTop: cssStyle.paddingTop,
    }),
    ...(cssStyle.paddingBottom !== undefined && {
      paddingBottom: cssStyle.paddingBottom,
    }),
    ...(cssStyle.paddingLeft !== undefined && {
      paddingLeft: cssStyle.paddingLeft,
    }),
    ...(cssStyle.paddingRight !== undefined && {
      paddingRight: cssStyle.paddingRight,
    }),

    // Background & Border
    ...(cssStyle.backgroundColor !== undefined && {
      backgroundColor: cssStyle.backgroundColor,
    }),
    ...(cssStyle.borderRadius !== undefined && {
      borderRadius: cssStyle.borderRadius,
    }),
    ...(cssStyle.borderWidth !== undefined && {
      borderWidth: toNumber(cssStyle.borderWidth),
    }),
    ...(cssStyle.borderColor !== undefined && {
      borderColor: cssStyle.borderColor,
    }),
    ...(cssStyle.borderTopWidth !== undefined && {
      borderTopWidth: toNumber(cssStyle.borderTopWidth),
    }),
    ...(cssStyle.borderBottomWidth !== undefined && {
      borderBottomWidth: toNumber(cssStyle.borderBottomWidth),
    }),
    ...(cssStyle.borderLeftWidth !== undefined && {
      borderLeftWidth: toNumber(cssStyle.borderLeftWidth),
    }),
    ...(cssStyle.borderRightWidth !== undefined && {
      borderRightWidth: toNumber(cssStyle.borderRightWidth),
    }),

    // Opacity
    ...(cssStyle.opacity !== undefined && {
      opacity: toNumber(cssStyle.opacity),
    }),

    // Flexbox
    ...(cssStyle.flex !== undefined && {
      flex: toNumber(cssStyle.flex),
    }),
    ...(cssStyle.flexDirection !== undefined && {
      flexDirection: pickEnum(cssStyle.flexDirection, FLEX_DIRECTIONS),
    }),
    ...(cssStyle.flexWrap !== undefined && {
      flexWrap: pickEnum(cssStyle.flexWrap, FLEX_WRAPS),
    }),
    ...(cssStyle.alignItems !== undefined && {
      alignItems: pickEnum(cssStyle.alignItems, ALIGN_ITEMS),
    }),
    ...(cssStyle.alignSelf !== undefined && {
      alignSelf: pickEnum(cssStyle.alignSelf, ALIGN_SELF),
    }),
    ...(cssStyle.alignContent !== undefined && {
      alignContent: pickEnum(cssStyle.alignContent, ALIGN_CONTENT),
    }),
    ...(cssStyle.justifyContent !== undefined && {
      justifyContent: pickEnum(cssStyle.justifyContent, JUSTIFY_CONTENT),
    }),
    ...(cssStyle.flexGrow !== undefined && {
      flexGrow: toNumber(cssStyle.flexGrow),
    }),
    ...(cssStyle.flexShrink !== undefined && {
      flexShrink: toNumber(cssStyle.flexShrink),
    }),
    ...(cssStyle.flexBasis !== undefined && {
      flexBasis: cssStyle.flexBasis,
    }),

    // Positioning
    ...(cssStyle.position !== undefined && {
      position: pickEnum(cssStyle.position, POSITIONS),
    }),
    ...(cssStyle.top !== undefined && {
      top: cssStyle.top,
    }),
    ...(cssStyle.bottom !== undefined && {
      bottom: cssStyle.bottom,
    }),
    ...(cssStyle.left !== undefined && {
      left: cssStyle.left,
    }),
    ...(cssStyle.right !== undefined && {
      right: cssStyle.right,
    }),
    ...(cssStyle.zIndex !== undefined && {
      zIndex: toNumber(cssStyle.zIndex),
    }),

    // Overflow & Display
    ...(cssStyle.overflow !== undefined && {
      overflow: pickEnum(cssStyle.overflow, VIEW_OVERFLOWS),
    }),
    ...(cssStyle.display !== undefined && {
      display: pickEnum(cssStyle.display, DISPLAYS),
    }),
  };
}

/**
 * Convert React.CSSProperties to React Native TextStyle
 * Only converts properties that exist in both web CSS and React Native TextStyle
 */
export function convertCSSToTextStyle(
  cssStyle: React.CSSProperties,
): TextStyle {
  return {
    // Typography
    ...(cssStyle.color !== undefined && {
      color: cssStyle.color,
    }),
    ...(cssStyle.fontSize !== undefined && {
      fontSize: toNumber(cssStyle.fontSize),
    }),
    ...(cssStyle.fontWeight !== undefined && {
      fontWeight: toFontWeight(cssStyle.fontWeight),
    }),
    ...(cssStyle.fontStyle !== undefined && {
      fontStyle: pickEnum(cssStyle.fontStyle, FONT_STYLES),
    }),
    ...(cssStyle.fontFamily !== undefined && {
      fontFamily: cssStyle.fontFamily,
    }),
    ...(cssStyle.lineHeight !== undefined && {
      lineHeight: toNumber(cssStyle.lineHeight),
    }),
    ...(cssStyle.textAlign !== undefined && {
      textAlign: pickEnum(cssStyle.textAlign, TEXT_ALIGNS),
    }),
    ...(cssStyle.textDecorationLine !== undefined && {
      textDecorationLine: pickEnum(
        cssStyle.textDecorationLine,
        TEXT_DECORATION_LINES,
      ),
    }),
    ...(cssStyle.textDecorationStyle !== undefined && {
      textDecorationStyle: pickEnum(
        cssStyle.textDecorationStyle,
        TEXT_DECORATION_STYLES,
      ),
    }),
    ...(cssStyle.textDecorationColor !== undefined && {
      textDecorationColor: cssStyle.textDecorationColor,
    }),
    ...(cssStyle.textTransform !== undefined && {
      textTransform: pickEnum(cssStyle.textTransform, TEXT_TRANSFORMS),
    }),
    ...(cssStyle.letterSpacing !== undefined && {
      letterSpacing: toNumber(cssStyle.letterSpacing),
    }),

    // Opacity
    ...(cssStyle.opacity !== undefined && {
      opacity: toNumber(cssStyle.opacity),
    }),

    // Spacing (TextStyle also supports these)
    ...(cssStyle.margin !== undefined && {
      margin: cssStyle.margin,
    }),
    ...(cssStyle.marginTop !== undefined && {
      marginTop: cssStyle.marginTop,
    }),
    ...(cssStyle.marginBottom !== undefined && {
      marginBottom: cssStyle.marginBottom,
    }),
    ...(cssStyle.marginLeft !== undefined && {
      marginLeft: cssStyle.marginLeft,
    }),
    ...(cssStyle.marginRight !== undefined && {
      marginRight: cssStyle.marginRight,
    }),
    ...(cssStyle.padding !== undefined && {
      padding: cssStyle.padding,
    }),
    ...(cssStyle.paddingTop !== undefined && {
      paddingTop: cssStyle.paddingTop,
    }),
    ...(cssStyle.paddingBottom !== undefined && {
      paddingBottom: cssStyle.paddingBottom,
    }),
    ...(cssStyle.paddingLeft !== undefined && {
      paddingLeft: cssStyle.paddingLeft,
    }),
    ...(cssStyle.paddingRight !== undefined && {
      paddingRight: cssStyle.paddingRight,
    }),
  };
}

/**
 * Convert React.CSSProperties to React Native ImageStyle
 * Only converts properties that exist in both web CSS and React Native ImageStyle
 */
export function convertCSSToImageStyle(
  cssStyle: React.CSSProperties,
): ImageStyle {
  return {
    // Layout
    ...(cssStyle.width !== undefined && {
      width: cssStyle.width,
    }),
    ...(cssStyle.height !== undefined && {
      height: cssStyle.height,
    }),

    // Opacity
    ...(cssStyle.opacity !== undefined && {
      opacity: toNumber(cssStyle.opacity),
    }),

    // Border
    ...(cssStyle.borderRadius !== undefined && {
      borderRadius: cssStyle.borderRadius,
    }),
    ...(cssStyle.borderWidth !== undefined && {
      borderWidth: toNumber(cssStyle.borderWidth),
    }),
    ...(cssStyle.borderColor !== undefined && {
      borderColor: cssStyle.borderColor,
    }),
    ...(cssStyle.borderTopWidth !== undefined && {
      borderTopWidth: toNumber(cssStyle.borderTopWidth),
    }),
    ...(cssStyle.borderBottomWidth !== undefined && {
      borderBottomWidth: toNumber(cssStyle.borderBottomWidth),
    }),
    ...(cssStyle.borderLeftWidth !== undefined && {
      borderLeftWidth: toNumber(cssStyle.borderLeftWidth),
    }),
    ...(cssStyle.borderRightWidth !== undefined && {
      borderRightWidth: toNumber(cssStyle.borderRightWidth),
    }),

    // Background color
    ...(cssStyle.backgroundColor !== undefined && {
      backgroundColor: cssStyle.backgroundColor,
    }),

    // Overflow
    ...(cssStyle.overflow !== undefined && {
      overflow: pickEnum(cssStyle.overflow, IMAGE_OVERFLOWS),
    }),

    // Positioning (ImageStyle also supports these)
    ...(cssStyle.position !== undefined && {
      position: pickEnum(cssStyle.position, POSITIONS),
    }),
    ...(cssStyle.top !== undefined && {
      top: cssStyle.top,
    }),
    ...(cssStyle.bottom !== undefined && {
      bottom: cssStyle.bottom,
    }),
    ...(cssStyle.left !== undefined && {
      left: cssStyle.left,
    }),
    ...(cssStyle.right !== undefined && {
      right: cssStyle.right,
    }),

    // Margin
    ...(cssStyle.margin !== undefined && {
      margin: cssStyle.margin,
    }),
    ...(cssStyle.marginTop !== undefined && {
      marginTop: cssStyle.marginTop,
    }),
    ...(cssStyle.marginBottom !== undefined && {
      marginBottom: cssStyle.marginBottom,
    }),
    ...(cssStyle.marginLeft !== undefined && {
      marginLeft: cssStyle.marginLeft,
    }),
    ...(cssStyle.marginRight !== undefined && {
      marginRight: cssStyle.marginRight,
    }),
  };
}
