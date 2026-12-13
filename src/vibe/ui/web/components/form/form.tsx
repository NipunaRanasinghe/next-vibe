"use client";

import { Slot } from "@radix-ui/react-slot";
import * as React from "react";
import type {
  ControllerProps,
  FieldError,
  FieldPath,
  FieldValues,
  UseFormReturn,
} from "react-hook-form";
import { Controller, FormProvider, useFormContext } from "react-hook-form";

import { cn } from "../../../../unified-ui/_shared/cn";
import {
  FormNestingProvider,
  FormSlotProvider,
  type FormSlotRegistry,
  useInsideForm,
} from "../../../../unified-ui/_shared/form-nesting";
import { useWidgetResponseOnly } from "../../../../unified-ui/_shared/use-widget-context";
import type { LabelRootProps } from "../label";
import { Label } from "../label";

export interface FormProps<TRequest extends FieldValues = FieldValues> {
  children: React.ReactNode;
  form?: UseFormReturn<TRequest>;
  /** Receives the submitted form element: a `<form>`, or the
   *  `<div role="form">` a form nested inside another form renders. */
  onSubmit?: (submittedForm?: HTMLElement) => void | Promise<void>;
  className?: string;
  noValidate?: boolean;
  /** When true, renders FormProvider without a <form> element.
   *  Use this to embed form fields inside an existing form (avoids nested <form>). */
  noFormElement?: boolean;
}

export interface FormFieldContextValue<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
> {
  name: TName;
}

export interface FormItemContextValue {
  id: string;
}

export interface UseFormFieldReturn {
  invalid: boolean;
  isDirty: boolean;
  isTouched: boolean;
  isValidating: boolean;
  error?: FieldError;
  id: string;
  name: string;
  formItemId: string;
  formDescriptionId: string;
  formMessageId: string;
}
export interface FormItemProps {
  children?: React.ReactNode;
  className?: string;
}

export type FormLabelProps = LabelRootProps;

export interface FormControlProps {
  children?: React.ReactNode;
  asChild?: boolean;
}

export interface FormDescriptionProps {
  children?: React.ReactNode;
  className?: string;
}

// bivariant hack: method syntax disables strict function type checking,
// allowing both global t(globalKey) and scoped t(scopedKey) to be passed
export interface FormMessageProps {
  children?: React.ReactNode;
  t(key: string): string;
}

export type FormFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
> = ControllerProps<TFieldValues, TName>;

export interface FormComboboxProps {
  label?: string;
  description?: string;
  value?: { label: string; value: string };
  onChange?: (value: { label: string; value: string }) => void;
  options?: { label: string; value: string }[];
}

export interface FormDatePickerProps {
  label?: string;
  description?: string;
  value?: string;
  onChange?: (value: string) => void;
}

export function Form<TRequest extends FieldValues>(
  props: FormProps<TRequest>,
): React.JSX.Element {
  // false during SSR + hydration, true once this form is interactive.
  // `data-hydrated` is the E2E driver's per-form "safe to type" signal.
  // The flip is a transition: as a sync update (useSyncExternalStore) it
  // re-rendered the form right after hydration, its new FormProvider value
  // reached field widgets whose boundary was still hydrating, and React
  // replaced their server HTML with the empty fallback until their chunk
  // arrived. A transition waits for that boundary instead.
  const [hydrated, setHydrated] = React.useState(false);
  React.useEffect(() => {
    React.startTransition(() => {
      setHydrated(true);
    });
  }, []);
  const hydratedAttr = hydrated ? "" : undefined;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    e.stopPropagation();
    void props.onSubmit?.(e.currentTarget);
  };

  // Slot hosts this form's `SlotPortal`s render into (a /tools control
  // panel): where its submit button lives when the page frame moved it.
  const slotHosts = React.useRef(new Set<HTMLElement>());
  const registerSlot = React.useCallback<FormSlotRegistry>((host) => {
    slotHosts.current.add(host);
    return (): void => {
      slotHosts.current.delete(host);
    };
  }, []);
  // Enter in a field submits the form (HTML implicit submission) only when
  // the form holds a submit button. A form whose only submit button was moved
  // into a slot outside its DOM submits itself, as the browser would have.
  const handleTopKeyDown = (e: React.KeyboardEvent<HTMLFormElement>): void => {
    if (
      e.key !== "Enter" ||
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      !(e.target instanceof HTMLInputElement) ||
      NO_IMPLICIT_SUBMIT_INPUTS.has(e.target.type) ||
      e.target.closest(NESTED_FORM_BOUNDARY) !== e.currentTarget ||
      hasOwnSubmitter(e.currentTarget) ||
      ![...slotHosts.current].some(hasSlottedSubmitter)
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.requestSubmit();
  };

  // A form inside another form (e.g. the files panel on a record page)
  // cannot be a <form>: the HTML parser drops the inner tag and hydration
  // breaks. It renders a <div role="form"> and performs its own submission:
  // its submit buttons and Enter in its inputs submit THIS form, and the
  // native default (submitting the outer form) is cancelled.
  const nested = useInsideForm();
  const handleNestedClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented || !(e.target instanceof Element)) {
      return;
    }
    if (isSlottedSubmitter(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      void props.onSubmit?.(e.currentTarget);
      return;
    }
    if (!ownsEvent(e)) {
      return;
    }
    const control = e.target.closest("button, input");
    const isSubmitter =
      (control instanceof HTMLButtonElement && control.type === "submit") ||
      (control instanceof HTMLInputElement &&
        (control.type === "submit" || control.type === "image"));
    if (
      !isSubmitter ||
      control.disabled ||
      control.hasAttribute("form") ||
      control.closest(NESTED_FORM_BOUNDARY) !== e.currentTarget
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    void props.onSubmit?.(e.currentTarget);
  };
  const handleNestedKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
  ): void => {
    if (
      e.key !== "Enter" ||
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      !ownsEvent(e) ||
      !(e.target instanceof HTMLInputElement) ||
      NO_IMPLICIT_SUBMIT_INPUTS.has(e.target.type)
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    void props.onSubmit?.(e.currentTarget);
  };
  const topForm = (children: React.ReactNode): React.JSX.Element => (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- only clicks of slotted submit buttons, which keyboards activate as clicks
    <form
      className={cn(props.className)}
      onSubmit={handleSubmit}
      onClick={handleSlottedSubmitClick}
      onKeyDown={handleTopKeyDown}
      noValidate={props.noValidate}
      data-hydrated={hydratedAttr}
    >
      <FormSlotProvider register={registerSlot}>{children}</FormSlotProvider>
    </form>
  );
  const nestedForm = (children: React.ReactNode): React.JSX.Element => (
    <div
      role="form"
      data-vibe-form=""
      className={cn(props.className)}
      onClick={handleNestedClick}
      onKeyDown={handleNestedKeyDown}
      data-hydrated={hydratedAttr}
    >
      <FormSlotProvider register={registerSlot}>{children}</FormSlotProvider>
    </div>
  );

  // If form is provided, wrap with FormProvider for react-hook-form integration
  if (props.form) {
    // noFormElement: provide FormProvider context without a <form> element
    // Use this when embedding inside an existing form to avoid nested <form>
    if (props.noFormElement) {
      return (
        <FormProvider {...props.form}>
          <div className={cn(props.className)} data-hydrated={hydratedAttr}>
            {props.children}
          </div>
        </FormProvider>
      );
    }

    return (
      <FormProvider {...props.form}>
        <FormNestingProvider>
          {nested ? nestedForm(props.children) : topForm(props.children)}
        </FormNestingProvider>
      </FormProvider>
    );
  }

  // Otherwise, render a simple form element
  return (
    <FormNestingProvider>
      {nested ? nestedForm(props.children) : topForm(props.children)}
    </FormNestingProvider>
  );
}

/** The nearest element that owns a submission: a real or a nested form. */
const NESTED_FORM_BOUNDARY = "form, [data-vibe-form]";

/**
 * A submit button a widget renders into a slot outside its form (a /tools
 * page's control panel, see `SlotPortal`) is not a DOM descendant, so the
 * browser never submits for it. React still bubbles its click to the form
 * through the portal: submit the form as the browser would (validation
 * included).
 */
function handleSlottedSubmitClick(e: React.MouseEvent<HTMLFormElement>): void {
  if (e.defaultPrevented || !isSlottedSubmitter(e.target)) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  e.currentTarget.requestSubmit();
}

/**
 * True for an enabled submit control that sits in a slot host (portaled out
 * of its form by a page frame) and belongs to no DOM form. Its click reaches
 * the form only through React's tree, so the form submits itself.
 */
function isSlottedSubmitter(target: EventTarget): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const control = target.closest("button, input");
  const isSubmitter =
    (control instanceof HTMLButtonElement && control.type === "submit") ||
    (control instanceof HTMLInputElement &&
      (control.type === "submit" || control.type === "image"));
  return (
    isSubmitter &&
    !control.disabled &&
    control.form === null &&
    !control.hasAttribute("form") &&
    control.closest(NESTED_FORM_BOUNDARY) === null &&
    control.closest("[data-slot-host]") !== null
  );
}

/** True when the form holds a submit button of its own (its default button). */
function hasOwnSubmitter(form: HTMLFormElement): boolean {
  return [...form.elements].some(
    (element) =>
      (element instanceof HTMLButtonElement && element.type === "submit") ||
      (element instanceof HTMLInputElement &&
        (element.type === "submit" || element.type === "image")),
  );
}

/** A slot host still in the page holding an enabled, form-less submit button. */
function hasSlottedSubmitter(host: HTMLElement): boolean {
  if (!host.isConnected) {
    return false;
  }
  return [...host.querySelectorAll("button, input")].some(
    (control) =>
      ((control instanceof HTMLButtonElement && control.type === "submit") ||
        (control instanceof HTMLInputElement &&
          (control.type === "submit" || control.type === "image"))) &&
      !control.disabled &&
      control.form === null &&
      !control.hasAttribute("form") &&
      control.closest(NESTED_FORM_BOUNDARY) === null,
  );
}

/** True when the event's nearest form boundary is the nested form itself. */
function ownsEvent(e: React.SyntheticEvent<HTMLDivElement>): boolean {
  return (
    e.target instanceof Element &&
    e.target.closest(NESTED_FORM_BOUNDARY) === e.currentTarget
  );
}

/** Inputs where Enter does not submit the form (HTML implicit submission). */
const NO_IMPLICIT_SUBMIT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

const FormFieldContext = React.createContext<
  FormFieldContextValue<FieldValues, FieldPath<FieldValues>> | undefined
>(undefined);

export const FormField = <
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
>({
  ...props
}: FormFieldProps<TFieldValues, TName>): React.JSX.Element => {
  // A form field is an INPUT — there is nothing to type into on a response-only
  // surface (the non-interactive CLI frame, MCP). Enforced here rather than in
  // each widget so forgetting the check in one place cannot leak request fields
  // into agent output, where they are pure wasted context.
  const responseOnly = useWidgetResponseOnly();
  if (responseOnly === true) {
    return <></>;
  }

  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  );
};

const FormItemContext = React.createContext<FormItemContextValue | undefined>(
  undefined,
);

export const useFormField = (): UseFormFieldReturn => {
  const fieldContext = React.useContext(FormFieldContext);
  const itemContext = React.useContext(FormItemContext);
  const { getFieldState, formState } = useFormContext();

  if (!fieldContext) {
    // oxlint-disable-next-line restricted/restricted-syntax -- Standard React context hook pattern - throw is correct for developer mistakes
    // eslint-disable-next-line i18next/no-literal-string -- Error handling for context
    throw new Error("useFormField should be used within <FormField>");
  }

  if (!itemContext) {
    // oxlint-disable-next-line restricted/restricted-syntax -- Standard React context hook pattern - throw is correct for developer mistakes
    // eslint-disable-next-line i18next/no-literal-string -- Error handling for context
    throw new Error("useFormField should be used within <FormItem>");
  }

  const fieldState = getFieldState(fieldContext.name, formState);

  const { id } = itemContext;

  return {
    id,
    name: fieldContext.name,
    formItemId: `${id}-form-item`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    ...fieldState,
  };
};

export function FormItem({
  className,
  ...props
}: FormItemProps): React.JSX.Element {
  const id = React.useId();
  // Stable per-field hook for E2E drivers (e2e/field-drivers.ts) — the field
  // path ("basicInfo.email") is the one selector every widget shares.
  const fieldContext = React.useContext(FormFieldContext);

  return (
    <FormItemContext.Provider value={{ id }}>
      <div
        className={cn("space-y-1", className)}
        data-field={fieldContext?.name}
        {...props}
      />
    </FormItemContext.Provider>
  );
}
FormItem.displayName = "FormItem";

export function FormLabel({
  className,
  ...props
}: FormLabelProps): React.JSX.Element {
  const { error, formItemId } = useFormField();

  return (
    <Label
      className={cn(
        error && "text-destructive dark:text-destructive",
        className,
      )}
      htmlFor={formItemId}
      {...props}
    />
  );
}
FormLabel.displayName = "FormLabel";

export function FormControl({ ...props }: FormControlProps): React.JSX.Element {
  const { error, formItemId, formDescriptionId, formMessageId } =
    useFormField();

  return (
    <Slot
      id={formItemId}
      aria-describedby={
        error ? `${formDescriptionId} ${formMessageId}` : formDescriptionId
      }
      aria-invalid={!!error}
      {...props}
    />
  );
}
FormControl.displayName = "FormControl";

export function FormDescription({
  className,
  ...props
}: FormDescriptionProps): React.JSX.Element {
  const { formDescriptionId } = useFormField();

  return (
    <p
      id={formDescriptionId}
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}
FormDescription.displayName = "FormDescription";

/**
 * The message to show for a field. Array fields (File[], string[]) carry no
 * message of their own when one ITEM fails (e.g. a non-audio upload) — the
 * error sits under the item's index, so surface the first item's message
 * instead of rendering nothing.
 */
function fieldErrorMessage(error: FieldError): string | undefined {
  if (error.message) {
    return error.message;
  }
  for (const item of Object.values(error)) {
    if (
      typeof item === "object" &&
      item !== null &&
      "message" in item &&
      typeof item.message === "string" &&
      item.message
    ) {
      return item.message;
    }
  }
  return undefined;
}

export function FormMessage(props: FormMessageProps): React.JSX.Element | null {
  const { error, formMessageId } = useFormField();
  const body = error ? fieldErrorMessage(error) : props.children;

  if (!body || body === "undefined") {
    return null;
  }

  const content =
    typeof body === "string"
      ? props.t(body)
      : typeof body === "number" ||
          typeof body === "boolean" ||
          typeof body === "bigint"
        ? props.t(String(body))
        : body;

  return (
    <p
      id={formMessageId}
      data-field-error=""
      className="text-xs font-medium text-destructive dark:text-destructive"
    >
      {content}
    </p>
  );
}
FormMessage.displayName = "FormMessage";
