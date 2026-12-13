import * as React from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";

import { useTranslation } from "../../../core/i18n/core/client";
import { cn } from "../../../unified-ui/_shared/cn";
import type {
  ToastActionProps,
  ToastCloseProps,
  ToastDescriptionProps,
  ToastProviderProps,
  ToastRootProps,
  ToastTitleProps,
  ToastViewportProps,
} from "../../web/components/toast";
import { toastVariants } from "../../web/components/toast";
import { scopedTranslation } from "../../web/i18n";
import { applyStyleType } from "../../web/utils/style-type";
import { convertCSSToViewStyle, styledNative } from "../utils/style-converter";
import { Span } from "./span";

// Re-export types for cross-platform compatibility
export type {
  ToastActionProps,
  ToastCloseProps,
  ToastDescriptionProps,
  ToastProviderProps,
  ToastRootProps,
  ToastTitleProps,
  ToastViewportProps,
};

// Define ToastActionElement and ToastProps locally since they're not exported from web
export type ToastActionElement = React.ReactElement<ToastActionProps>;
export type ToastProps = ToastRootProps;

const StyledAnimatedView = styledNative(Animated.View);
const StyledView = styledNative(View);
const StyledPressable = styledNative(Pressable);

export function ToastProvider({
  children,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Web-only props extracted for React Native compatibility
  duration, // Intentionally extracted - not used in React Native
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Web-only props extracted for React Native compatibility
  label, // Intentionally extracted - not used in React Native
}: ToastProviderProps): React.JSX.Element {
  // Native implementation: Toast management handled by context/hooks
  return <>{children}</>;
}
ToastProvider.displayName = "ToastProvider";

export function ToastViewport({
  className,
  style,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Web-only props extracted for React Native compatibility
  hotkey, // Intentionally extracted - not used in React Native
  label,
}: ToastViewportProps): React.JSX.Element {
  const nativeStyle = style ? convertCSSToViewStyle(style) : undefined;
  return (
    <StyledView
      {...applyStyleType({
        nativeStyle,
        className: cn(
          "absolute top-0 right-0 z-[100] flex max-h-screen flex-col-reverse p-4 pointer-events-none md:max-w-[420px]",
          className,
        ),
      })}
      accessibilityLabel={label}
    />
  );
}
ToastViewport.displayName = "ToastViewport";

export function Toast({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Web-only props extracted for React Native compatibility
  type, // Intentionally extracted - not used in React Native
  open,
  onOpenChange,
  defaultOpen,
  duration,
  variant,
  className,
  style,
  children,
}: ToastRootProps): React.JSX.Element {
  // Controlled `open` wins over `defaultOpen` (previously applied by a mount effect)
  const [isOpen, setIsOpen] = React.useState(open ?? defaultOpen ?? true);
  const nativeStyle = style ? convertCSSToViewStyle(style) : undefined;

  // Sync isOpen when the open prop changes (adjusted during render)
  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open !== undefined) {
      setIsOpen(open);
    }
  }

  React.useEffect((): (() => void) | undefined => {
    if (duration && isOpen) {
      const timer = setTimeout(() => {
        setIsOpen(false);
        onOpenChange?.(false);
      }, duration);
      return (): void => clearTimeout(timer);
    }
    return undefined;
  }, [duration, isOpen, onOpenChange]);

  if (!isOpen) {
    return <></>;
  }

  return (
    <StyledAnimatedView
      entering={FadeInUp}
      exiting={FadeOutUp}
      {...applyStyleType({
        nativeStyle,
        className: cn(toastVariants({ variant }), className),
      })}
      role="alert"
    >
      {children}
    </StyledAnimatedView>
  );
}
Toast.displayName = "Toast";

export function ToastAction({
  altText,
  className,
  style,
  children,
  onClick,
}: ToastActionProps): React.JSX.Element {
  const nativeStyle = style ? convertCSSToViewStyle(style) : undefined;
  return (
    <StyledPressable
      onPress={onClick}
      {...applyStyleType({
        nativeStyle,
        className: cn(
          "inline-flex flex-row h-8 shrink-0 items-center justify-center rounded-md border border-border bg-transparent px-3 text-sm font-medium ring-offset-background transition-colors hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
          className,
        ),
      })}
      accessibilityRole="button"
      accessibilityLabel={altText}
    >
      {typeof children === "string" ? (
        <Span className="text-sm font-medium text-foreground">{children}</Span>
      ) : (
        children
      )}
    </StyledPressable>
  );
}
ToastAction.displayName = "ToastAction";

export function ToastClose({
  className,
  style,
  children,
}: ToastCloseProps): React.JSX.Element {
  const { locale } = useTranslation();
  const { t } = scopedTranslation.scopedT(locale);
  const nativeStyle = style ? convertCSSToViewStyle(style) : undefined;
  return (
    <StyledPressable
      {...applyStyleType({
        nativeStyle,
        className: cn(
          "absolute right-2 top-2 rounded-md p-1 text-foreground/50 opacity-100 transition-opacity hover:text-foreground focus:opacity-100 focus:outline-none focus:ring-2",
          className,
        ),
      })}
      accessibilityRole="button"
      accessibilityLabel={t("common.accessibility.srOnly.close")}
    >
      {children ?? <Span className="text-foreground h-4 w-4">✕</Span>}
    </StyledPressable>
  );
}
ToastClose.displayName = "ToastClose";

export function ToastTitle({
  className,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Not passed to sub-component due to StyleType discriminated union
  style, // Intentionally extracted - not passed to sub-component due to StyleType discriminated union
  children,
}: ToastTitleProps): React.JSX.Element {
  // Native uses className for styling via NativeWind (either style OR className, not both)
  return (
    <Span className={cn("text-sm font-semibold text-foreground", className)}>
      {children}
    </Span>
  );
}
ToastTitle.displayName = "ToastTitle";

export function ToastDescription({
  className,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Not passed to sub-component due to StyleType discriminated union
  style, // Intentionally extracted - not passed to sub-component due to StyleType discriminated union
  children,
}: ToastDescriptionProps): React.JSX.Element {
  // Native uses className for styling via NativeWind (either style OR className, not both)
  return (
    <Span className={cn("text-sm opacity-90 text-foreground", className)}>
      {children}
    </Span>
  );
}
ToastDescription.displayName = "ToastDescription";

export { toastVariants };
export default Toast;
