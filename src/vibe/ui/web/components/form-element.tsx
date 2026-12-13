import type { ForwardedRef, ReactNode } from "react";
import { forwardRef } from "react";

import type { StyleType } from "../utils/style-type";

export interface FormElementRefObject {
  submit?: () => void;
  reset?: () => void;
  focus?: () => void;
  blur?: () => void;
}

export type FormElementProps = {
  /** A browser destination for forms that also work before hydration. */
  action?: string;
  method?: "get" | "post";
  onSubmit?: () => void | Promise<void>;
  children?: ReactNode;
} & StyleType;

/**
 * Platform-agnostic Form element component for web
 * On web, this is a form element
 * Provides semantic HTML5 form element with platform consistency
 */
export const FormElement = forwardRef(function FormElement(
  { className, style, action, method, onSubmit, children }: FormElementProps,
  ref: ForwardedRef<FormElementRefObject>,
) {
  return (
    <form
      ref={
        ref
          ? (el): void => {
              if (typeof ref === "function") {
                ref(el);
              } else {
                ref.current = el;
              }
            }
          : undefined
      }
      action={action}
      method={method}
      className={className}
      style={style}
      onSubmit={
        action && !onSubmit
          ? undefined
          : (e): void => {
              e.preventDefault();
              void onSubmit?.();
            }
      }
    >
      {children}
    </form>
  );
});
