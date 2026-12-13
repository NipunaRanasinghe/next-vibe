"use client";
import { Button } from "next-vibe/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "next-vibe/ui/components/card";
import { Div } from "next-vibe/ui/components/div";
import {
  FormAlert,
  type FormAlertState,
} from "next-vibe/ui/components/form/form-alert";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import { H2, P } from "next-vibe/ui/components/typography";
import { type JSX, useContext, useState } from "react";
import { useWatch } from "react-hook-form";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import { LayoutType, Methods } from "../../../../core/definition/enums";
import { type WidgetData, WidgetDataSchema } from "../../../../core/utils/json";
import { UserPermissionRole } from "../../../../identity/roles/enum";
import { Platform } from "../../../../platforms/platforms";
import { AdminDestructiveConfirmation } from "../../../_shared/admin-destructive-confirmation";
import {
  AdminRecordContext,
  isToolsAdminOperator,
} from "../../../_shared/admin-record-context";
import { AdminRecordDetail } from "../../../_shared/admin-record-detail";
import { cn } from "../../../_shared/cn";
import { readFieldVisibility } from "../../../_shared/field-helpers";
import type { ReactWidgetProps } from "../../../_shared/react-types";
import { hasChild, hasChildren } from "../../../_shared/type-guards";
import type {
  ArrayChildConstraint,
  ConstrainedChildUsage,
  FieldUsageConfig,
  ObjectChildrenConstraint,
  UnionObjectWidgetConfigConstrain,
} from "../../../_shared/types";
import {
  useWidgetCancelButton,
  useWidgetContext,
  useWidgetForm,
  useWidgetIsSubmitting,
  useWidgetLocale,
  useWidgetNavigation,
  useWidgetOnCancel,
  useWidgetOnSubmit,
  useWidgetPlatform,
  useWidgetResponse,
  useWidgetSubmitButton,
  useWidgetUser,
} from "../../../_shared/use-widget-context";
import {
  getIconSizeClassName,
  getLayoutClassName,
  getSpacingClassName,
  getTextSizeClassName,
  type LayoutConfig,
} from "../../../_shared/widget-helpers";
import { scopedTranslation as reactScopedTranslation } from "../../../hooks/i18n";
import {
  ChildrenDataRenderer,
  hasSlotChildren,
  hasSlotContent,
  isRawIdentifier,
} from "../../../renderers/web/ChildrenDataRenderer";
import { MultiWidgetRenderer } from "../../../renderers/web/MultiWidgetRenderer";
import { useRecordPage } from "../../../templates/record/page-context";
import { Icon } from "../../form-fields/icon-field/icon-component";
import type { IconKey } from "../../form-fields/icon-field/icons";
import { getRootFormErrorMessage } from "../../interactive/form-alert/root-error";
import { SubmitButtonWidget } from "../../interactive/submit-button/widget";
import { AdminForm, AdminFormSection } from "../admin-form/widget";
import type {
  ContainerArrayWidgetConfig,
  ContainerObjectWidgetConfig,
  ContainerUnionWidgetConfig,
} from "./types";

/** Response keys that name a record well enough to be its page title. */
const RECORD_NAME_KEYS = [
  "name",
  "title",
  "displayName",
  "label",
  "email",
] as const;

const getCountFnSchema = z.custom<(data: WidgetData) => number | undefined>(
  (val) => typeof val === "function",
);

/**
 * Container Widget - Displays container layouts with nested fields
 *
 * Renders field.children definitions - each widget decides if it should render based on data.
 * Handles both regular object fields and discriminated union fields.
 *
 * Auto-features (enabled by default, can be disabled):
 * - showFormAlert: Shows FormAlert at top for error/success messages (default: true)
 * - showSubmitButton: Shows submit button at bottom when there are request fields (default: true)
 *
 * UI Config options:
 * - layoutType: "stacked" | "grid" | "grid_2_columns" | "grid_3_columns" | "grid_4_columns" | "flex" | "horizontal"
 * - columns: Number of columns for grid layout (1-12, default: 1)
 * - gap: Spacing between elements ("0"-"8", default: "4")
 * - paddingTop: Top padding ("0", "2", "3", "4", "6", "8")
 * - title: Translation key for container title
 * - description: Translation key for container description
 * - noCard: Render without Card wrapper (default: false)
 * - showFormAlert: Show automatic form alert (default: true)
 * - showSubmitButton: Show automatic submit button (default: true)
 * - submitButton: Custom submit button configuration
 * - getCount: Function to calculate count for title badge
 */
export function ContainerWidget<
  TEndpoint extends CreateApiEndpointAny,
  TKey extends (TEndpoint extends CreateApiEndpointAny
    ? TEndpoint["scopedTranslation"]["ScopedTranslationKey"]
    : never),
  TUsage extends FieldUsageConfig,
  TSchemaType extends
    | "object"
    | "object-optional"
    | "object-union"
    | "array"
    | "array-optional"
    | "widget-object",
  TChildren extends
    | ObjectChildrenConstraint<TKey, ConstrainedChildUsage<TUsage>>
    | UnionObjectWidgetConfigConstrain<TKey, ConstrainedChildUsage<TUsage>>
    | ArrayChildConstraint<TKey, ConstrainedChildUsage<TUsage>>,
>({
  field,
  fieldName,
  inlineButtonInfo,
}: ReactWidgetProps<
  TEndpoint,
  TUsage,
  | ContainerObjectWidgetConfig<
      TKey,
      TUsage,
      Extract<TSchemaType, "object" | "object-optional" | "widget-object">,
      Extract<
        TChildren,
        ObjectChildrenConstraint<TKey, ConstrainedChildUsage<TUsage>>
      >
    >
  | ContainerArrayWidgetConfig<
      TKey,
      TUsage,
      Extract<TSchemaType, "array" | "array-optional">,
      Extract<
        TChildren,
        ArrayChildConstraint<TKey, ConstrainedChildUsage<TUsage>>
      >
    >
  | ContainerUnionWidgetConfig<
      TKey,
      TUsage,
      Extract<
        TChildren,
        UnionObjectWidgetConfigConstrain<TKey, ConstrainedChildUsage<TUsage>>
      >
    >
>): JSX.Element {
  // Get context from hooks
  const locale = useWidgetLocale();
  const { t: tField, endpoint } = useWidgetContext();
  const adminShell = useContext(AdminRecordContext);
  const recordPage = useRecordPage();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useWidgetForm();
  const onSubmit = useWidgetOnSubmit();
  const onCancel = useWidgetOnCancel();
  const isSubmitting = useWidgetIsSubmitting() ?? false;
  const submitButton = useWidgetSubmitButton<TEndpoint>();
  const cancelButton = useWidgetCancelButton<TEndpoint>();
  const response = useWidgetResponse();
  const navigation = useWidgetNavigation();
  const user = useWidgetUser();
  const platform = useWidgetPlatform();

  const { t: globalT } = reactScopedTranslation.scopedT(locale);

  const {
    layoutType: layoutTypeRaw = LayoutType.STACKED,
    columns = 1,
    gap = "4",
    alignItems,
    paddingTop,
    paddingBottom,
    borderBottom,
    title: titleKey,
    adminForm,
    adminConfirmation,
    description: descriptionKey,
    noCard = false,
    innerClassName,
    submitButton: submitButtonConfig,
    // Auto-features: default to true, can be disabled
    showFormAlert = true,
    showSubmitButton = true,
    // Styling config
    titleAlign,
    titleSize,
    descriptionSize,
    buttonGap,
    iconSize,
    iconSpacing,
    headerGap,
    spacing = "normal",
    className,
  } = field;

  // Helper to extract field data based on narrowed type
  interface FieldData {
    childrenForRenderer:
      | ObjectChildrenConstraint<TKey, ConstrainedChildUsage<TUsage>>
      | UnionObjectWidgetConfigConstrain<TKey, ConstrainedChildUsage<TUsage>>
      | ArrayChildConstraint<TKey, ConstrainedChildUsage<TUsage>>
      | undefined;
    discriminator: string | undefined;
    fieldValue: WidgetData;
  }
  const extractFieldData = (): FieldData => {
    if (hasChildren(field)) {
      const { children, value } = field;
      return {
        childrenForRenderer: children,
        fieldValue: value,
        discriminator: undefined,
      } satisfies FieldData;
    }
    if (hasChild(field)) {
      const { child, value } = field;
      return {
        childrenForRenderer: child,
        fieldValue: value,
        discriminator: undefined,
      } satisfies FieldData;
    }
    return {
      childrenForRenderer: undefined,
      fieldValue: undefined,
      discriminator: undefined,
    } satisfies FieldData;
  };

  const { childrenForRenderer, discriminator, fieldValue } = extractFieldData();

  // Calculate count - extract separately to handle complex conditional types
  // field.getCount is defined on ContainerObjectWidgetConfig / ContainerArrayWidgetConfig
  // but TypeScript can't infer it through the complex intersection after type guard narrowing
  const countFromField = ((): number | undefined => {
    if (!("getCount" in field)) {
      return undefined;
    }
    const parsedGetCount = getCountFnSchema.safeParse(field.getCount);
    if (!parsedGetCount.success) {
      return undefined;
    }
    const parsedValue = WidgetDataSchema.safeParse(Reflect.get(field, "value"));
    return parsedGetCount.data(
      parsedValue.success ? parsedValue.data : undefined,
    );
  })();

  // Call useWatch unconditionally (React hooks rule) - disabled when not needed
  const watchPath = discriminator ?? "";
  const parsedWatchedDiscriminator = z.string().safeParse(
    useWatch({
      control: form.control,
      name: watchPath,
      disabled: !discriminator || !form,
    }),
  );
  const watchedDiscriminator = parsedWatchedDiscriminator.success
    ? parsedWatchedDiscriminator.data
    : undefined;

  // Check if this is the ROOT container (first in the chain)
  // Only root container can have inlineButtonInfo prop
  const isRootContainer = inlineButtonInfo !== undefined;

  // Check if we're in loading/response state (no form inputs)
  const hasFormInputs = onSubmit && form;

  // Explicit submitButton config (only in root container, only if not loading)
  const showHeaderButton =
    isRootContainer &&
    hasFormInputs &&
    submitButtonConfig?.position === "header";
  const showBottomButton =
    isRootContainer &&
    hasFormInputs &&
    submitButtonConfig?.position === "bottom";

  // Auto SubmitButton logic:
  // 1. Only ROOT container (has inlineButtonInfo prop)
  // 2. Only if showSubmitButton is enabled (default true)
  // 3. Only if there's NO explicit submitButton config
  // 4. Only if there are NO inline buttons already defined in the field tree
  // 5. Only if form context exists (not in loading/response-only state)
  const shouldShowAutoSubmitButton =
    isRootContainer &&
    showSubmitButton &&
    !submitButtonConfig &&
    !(inlineButtonInfo?.hasSubmitButton ?? false) &&
    hasFormInputs;

  // Auto BackButton logic:
  // Show auto back button when:
  // 1. Root container
  // 2. No inline back button already defined in the field tree
  // 3. Navigation stack exists and can go back
  const shouldShowAutoBackButton =
    isRootContainer &&
    !(inlineButtonInfo?.hasBackButton ?? false) &&
    navigation?.canGoBack;

  // Auto FormAlert logic: only in root container
  const shouldShowAutoFormAlert =
    isRootContainer &&
    showFormAlert &&
    !(inlineButtonInfo?.hasFormAlert ?? false);

  // Find backButton field in children if it exists (for explicit submitButton config)
  let hasBackButton = false;
  let backButtonFieldName: string | undefined;

  if (!Array.isArray(childrenForRenderer) && childrenForRenderer) {
    if (
      typeof childrenForRenderer === "object" &&
      childrenForRenderer !== null &&
      "backButton" in childrenForRenderer
    ) {
      backButtonFieldName = "backButton";
      hasBackButton = true;
    }
  }

  const layoutTypeStr = layoutTypeRaw;

  let layoutType: "grid" | "flex" | "stack" = "stack";
  let gridColumns = 12; // Default to 12-column grid for maximum flexibility

  if (layoutTypeStr === LayoutType.GRID || layoutTypeStr.startsWith("grid_")) {
    layoutType = "grid";
    // Use explicit columns if provided, otherwise infer from layout type preset
    if (columns && columns > 0) {
      gridColumns = columns;
    } else if (layoutTypeStr === LayoutType.GRID_2_COLUMNS) {
      gridColumns = 2;
    }
  } else if (
    layoutTypeStr === LayoutType.FLEX ||
    layoutTypeStr === LayoutType.HORIZONTAL ||
    layoutTypeStr === LayoutType.INLINE
  ) {
    layoutType = "flex";
  }

  // Use 12-column grid for maximum flexibility with child column spans
  const layoutConfig: LayoutConfig = {
    type: layoutType,
    columns: layoutType === "grid" ? gridColumns : undefined,
    gap,
    alignItems,
  };
  const layoutClass = getLayoutClassName(layoutConfig);

  // Translate title and description early (before any early returns)
  const title = titleKey ? tField(titleKey) : undefined;
  const description = descriptionKey ? tField(descriptionKey) : undefined;

  let displayTitle: string | undefined = title;
  if (countFromField !== undefined && displayTitle) {
    displayTitle = `${displayTitle} (${countFromField})`;
  }

  const buttonIcon: IconKey | undefined = submitButtonConfig?.icon
    ? submitButtonConfig.icon
    : undefined;

  // Get classes from config (no hardcoding!)
  const contentGap = getSpacingClassName("gap", spacing) || "space-y-6";
  const topPadding = paddingTop
    ? getSpacingClassName("padding", paddingTop)
    : "";
  const bottomPadding = paddingBottom
    ? getSpacingClassName("padding", paddingBottom)
    : "";
  const bottomBorder = borderBottom ? "border-b" : "";
  const titleAlignClass =
    titleAlign === "center"
      ? "text-center"
      : titleAlign === "right"
        ? "text-right"
        : "text-left";
  const titleSizeClass = getTextSizeClassName(titleSize);
  const descriptionSizeClass = getTextSizeClassName(descriptionSize);
  const buttonGapClass = getSpacingClassName("gap", buttonGap);
  const iconSizeClass = getIconSizeClassName(iconSize);
  const iconSpacingClass = getSpacingClassName("margin", iconSpacing);
  const headerGapClass = getSpacingClassName("gap", headerGap);

  const buttonText = submitButtonConfig?.text
    ? tField(submitButtonConfig.text)
    : globalT("widgets.endpointRenderer.submit");

  const loadingText = submitButtonConfig?.loadingText
    ? tField(submitButtonConfig.loadingText)
    : globalT("widgets.endpointRenderer.submitting");

  // One admin form template for every mutating root form inside the tools
  // shell (explicit `adminForm` config, or any non-GET form without its own
  // layout). Chat tool calls, public pages and CLI keep the plain layout.
  const isAdminUser =
    !user.isPublic && user.roles.includes(UserPermissionRole.ADMIN);
  const inToolsShell = adminShell !== null;
  const isToolsWeb =
    inToolsShell &&
    !user.isPublic &&
    (platform === Platform.NEXT_PAGE || platform === Platform.ELECTRON);
  const useSharedAdminUx = isToolsWeb && isToolsAdminOperator(user.roles);
  const useFormTemplate =
    isRootContainer &&
    hasFormInputs &&
    !showHeaderButton &&
    !showBottomButton &&
    ((adminForm !== undefined && (isAdminUser || inToolsShell)) ||
      (inToolsShell && endpoint.method !== Methods.GET));
  // Generic record GET inside the tools shell: the shared record-detail
  // template (H1 from the record's name, facts card, nested sections, raw
  // ids only under "Technical details").
  const recordValue =
    fieldValue !== null &&
    typeof fieldValue === "object" &&
    !Array.isArray(fieldValue) &&
    !(fieldValue instanceof Date)
      ? fieldValue
      : undefined;
  const isRecordRead =
    isRootContainer &&
    inToolsShell &&
    endpoint.method === Methods.GET &&
    response?.success === true &&
    recordValue !== undefined &&
    (("usage" in endpoint.fields &&
      endpoint.fields.usage.request === "urlPathParams") ||
      (recordPage &&
        !hasSlotChildren(
          childrenForRenderer,
          fieldValue,
          "fields",
          user.roles,
        ) &&
        !hasSlotChildren(
          childrenForRenderer,
          fieldValue,
          "actions",
          user.roles,
        )));
  if (isRecordRead && hasChildren(field)) {
    const endpointTitle = tField(endpoint.titleShort ?? endpoint.title);
    const visibleFields = ChildrenDataRenderer.extractChildren(
      field.children,
      recordValue,
      {
        userRoles: user.roles,
        responseOnly: true,
        predicate: (name, child) =>
          Object.hasOwn(recordValue, name) &&
          !readFieldVisibility(child).hiddenForPlatforms?.includes(platform),
      },
    );
    const recordText = (key: string): string | undefined => {
      const value = visibleFields.find(({ name }) => name === key)?.data;
      return typeof value === "string" && value.trim() ? value : undefined;
    };
    const nameValue = RECORD_NAME_KEYS.map(recordText).find(Boolean);
    const email = recordText("email");
    const technicalDetails = visibleFields.flatMap(
      ({ name, field: child, data }) => {
        if (typeof data !== "string" || !isRawIdentifier(data)) {
          return [];
        }
        const label =
          "label" in child && typeof child.label === "string"
            ? tField(child.label)
            : name;
        return [{ key: name, label, value: data }];
      },
    );
    return (
      <AdminRecordDetail
        title={nameValue ?? endpointTitle}
        subtitle={
          email && email !== nameValue
            ? email
            : nameValue
              ? endpointTitle
              : description
        }
        technicalDetails={technicalDetails}
      >
        {hasSlotContent(
          childrenForRenderer,
          fieldValue,
          "facts",
          user.roles,
        ) && (
          <SectionGroup title={globalT("widgets.recordState.details")}>
            <Div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 @sm:grid-cols-2 @lg:grid-cols-3">
              <MultiWidgetRenderer
                childrenSchema={childrenForRenderer}
                value={fieldValue}
                fieldName={fieldName}
                slot="facts"
              />
            </Div>
          </SectionGroup>
        )}
        <MultiWidgetRenderer
          childrenSchema={childrenForRenderer}
          value={fieldValue}
          fieldName={fieldName}
          slot="sections"
        />
      </AdminRecordDetail>
    );
  }

  if (useFormTemplate) {
    const endpointTitle = tField(endpoint.titleShort ?? endpoint.title);
    const pageTitle = displayTitle ?? tField(endpoint.title);
    const endpointDescription = endpoint.description
      ? tField(endpoint.description)
      : undefined;
    const pageDescription =
      description ??
      (endpointDescription && endpointDescription.length <= 160
        ? endpointDescription
        : undefined);
    const isDelete = endpoint.method === Methods.DELETE;
    const destructiveCopy =
      useSharedAdminUx && typeof adminConfirmation === "object"
        ? adminConfirmation
        : undefined;
    const isDestructive = isDelete || destructiveCopy !== undefined;
    const isSaveMethod =
      endpoint.method === Methods.PUT || endpoint.method === Methods.PATCH;
    const derivedSubmitText = destructiveCopy?.actionLabel
      ? tField(destructiveCopy.actionLabel)
      : isSaveMethod
        ? globalT("widgets.endpointRenderer.saveChanges")
        : endpointTitle;
    const hasInlineSubmit = inlineButtonInfo?.hasSubmitButton ?? false;
    const useExistingDeletePrompt =
      isDelete && !useSharedAdminUx && Boolean(shouldShowAutoSubmitButton);
    const showResult =
      response?.success === true &&
      endpoint.method !== Methods.GET &&
      hasSlotContent(childrenForRenderer, fieldValue, "response", user.roles);
    const fields = (
      <MultiWidgetRenderer
        childrenSchema={childrenForRenderer}
        value={fieldValue}
        fieldName={fieldName}
        discriminator={discriminator}
        watchedDiscriminatorValue={watchedDiscriminator}
        slot="fields"
        formGrid
        adminAdvanced={isToolsWeb}
      />
    );
    return (
      <AdminForm
        title={pageTitle}
        description={pageDescription}
        alert={
          hasSlotChildren(
            childrenForRenderer,
            fieldValue,
            "alert",
            user.roles,
          ) ? (
            <MultiWidgetRenderer
              childrenSchema={childrenForRenderer}
              value={fieldValue}
              fieldName={fieldName}
              slot="alert"
            />
          ) : showFormAlert ? undefined : (
            false
          )
        }
        backButton={
          shouldShowAutoBackButton ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 self-start"
              onClick={() => navigation?.pop()}
            >
              <Icon icon="arrow-left" className="h-4 w-4" />
              {globalT("widgets.endpointRenderer.cancel")}
            </Button>
          ) : undefined
        }
        secondaryActions={
          onCancel && !shouldShowAutoBackButton ? (
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={isSubmitting}
            >
              {cancelButton?.text
                ? tField(cancelButton.text)
                : globalT("widgets.endpointRenderer.cancel")}
            </Button>
          ) : undefined
        }
        primaryAction={
          adminForm ? (
            <SubmitButtonWidget<TEndpoint>
              field={{ text: adminForm.submitText }}
              variant={isDestructive ? "destructive" : undefined}
            />
          ) : submitButtonConfig ? (
            <SubmitButtonWidget<TEndpoint> field={submitButtonConfig} />
          ) : hasInlineSubmit ? (
            <Div className="flex [&_button]:w-full @md:[&_button]:w-auto">
              <MultiWidgetRenderer
                childrenSchema={childrenForRenderer}
                value={fieldValue}
                fieldName={fieldName}
                discriminator={discriminator}
                watchedDiscriminatorValue={watchedDiscriminator}
                slot="actions"
              />
            </Div>
          ) : shouldShowAutoSubmitButton ? (
            <Button
              type="button"
              data-testid="endpoint-submit"
              variant={isDestructive ? "destructive" : "default"}
              disabled={isSubmitting}
              onClick={(): void => {
                if (useExistingDeletePrompt) {
                  setConfirmDelete(true);
                  return;
                }
                onSubmit?.();
              }}
            >
              {isSubmitting
                ? globalT(
                    isSaveMethod
                      ? "widgets.endpointRenderer.saving"
                      : "widgets.endpointRenderer.submitting",
                  )
                : derivedSubmitText}
            </Button>
          ) : undefined
        }
        result={
          showResult ? (
            <SectionGroup
              title={globalT("widgets.endpointRenderer.result")}
              className={cn(
                isToolsWeb &&
                  "border-emerald-600/30 dark:border-emerald-400/25",
              )}
            >
              <Div className="grid min-w-0 grid-cols-1 gap-4">
                <MultiWidgetRenderer
                  childrenSchema={childrenForRenderer}
                  value={fieldValue}
                  fieldName={fieldName}
                  discriminator={discriminator}
                  watchedDiscriminatorValue={watchedDiscriminator}
                  slot="response"
                />
              </Div>
            </SectionGroup>
          ) : undefined
        }
      >
        {adminForm ? (
          <AdminFormSection title={tField(adminForm.sectionTitle)} columns={2}>
            {fields}
          </AdminFormSection>
        ) : hasSlotChildren(
            childrenForRenderer,
            fieldValue,
            "fields",
            user.roles,
          ) ? (
          <Div
            className={cn(
              "grid min-w-0 grid-cols-1 gap-4 @lg:grid-cols-2",
              !isToolsWeb && "rounded-lg border bg-card p-4",
            )}
          >
            {fields}
          </Div>
        ) : null}
        {useExistingDeletePrompt && (
          <AdminDestructiveConfirmation
            locale={locale}
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title={pageTitle}
            description={
              pageDescription ?? globalT("widgets.adminForm.confirmDescription")
            }
            actionLabel={derivedSubmitText}
            onConfirm={() => onSubmit?.()}
          />
        )}
      </AdminForm>
    );
  }

  // Check if children are present for validation
  const hasChildren_ = childrenForRenderer !== undefined;

  if (!hasChildren_) {
    if (noCard) {
      return (
        <Div className={cn("text-muted-foreground italic", className)}>
          {globalT("widgets.container.noContent")}
        </Div>
      );
    }

    return (
      <Card className={className}>
        <CardContent className="pt-6">
          <P className="italic text-muted-foreground">
            {globalT("widgets.container.noContent")}
          </P>
        </CardContent>
      </Card>
    );
  }

  // Build FormAlert state from response
  let formAlertState: FormAlertState | null = null;
  const rootFormError = getRootFormErrorMessage(form?.formState.errors, locale);
  if (rootFormError) {
    formAlertState = {
      variant: "destructive",
      message: { message: rootFormError },
    };
  } else if (response && !response.success) {
    formAlertState = {
      variant: "destructive",
      // `response.message` is already fully interpolated - nothing left to fill in.
      message: {
        message: response.message,
      },
    };
  }

  // Say the action: a GET form shows results, a save saves, anything else
  // is named after the endpoint ("Rename instance", "Send newsletter").
  const autoSubmitText =
    endpoint.method === Methods.GET
      ? globalT("widgets.endpointRenderer.showResults")
      : endpoint.method === Methods.PUT || endpoint.method === Methods.PATCH
        ? globalT("widgets.endpointRenderer.saveChanges")
        : tField(endpoint.titleShort ?? endpoint.title);
  const autoSubmitLoadingText = globalT("widgets.endpointRenderer.submitting");

  // If noCard is true, render without Card wrapper
  if (noCard) {
    return (
      <Div
        className={cn(
          contentGap,
          topPadding,
          bottomPadding,
          bottomBorder,
          className,
        )}
      >
        {(displayTitle || description) && (
          <Div className={titleAlignClass}>
            {displayTitle && (
              <H2
                className={cn(
                  "font-bold",
                  titleSizeClass || "text-3xl md:text-4xl",
                )}
              >
                {displayTitle}
              </H2>
            )}
            {description && (
              <P className={cn(descriptionSizeClass || "text-lg")}>
                {description}
              </P>
            )}
          </Div>
        )}
        {/* Auto FormAlert at top */}
        {shouldShowAutoFormAlert && <FormAlert alert={formAlertState} />}
        <Div className={cn(layoutClass, innerClassName)}>
          <MultiWidgetRenderer
            childrenSchema={childrenForRenderer}
            value={fieldValue}
            fieldName={fieldName}
            discriminator={discriminator}
            watchedDiscriminatorValue={watchedDiscriminator}
            defaultColumns={layoutType === "grid" ? 12 : undefined}
          />
        </Div>
        {/* Explicit submitButton config at bottom position */}
        {showBottomButton && (
          <Div className="flex gap-2">
            {/* Back button (left side) */}
            {hasBackButton && backButtonFieldName && (
              <MultiWidgetRenderer
                key={backButtonFieldName}
                childrenSchema={undefined}
                value={null}
                fieldName={undefined}
              />
            )}
            {/* Submit button (right side) */}
            <Button
              type="button"
              data-testid="endpoint-submit"
              onClick={(): void => {
                if (onSubmit) {
                  onSubmit();
                }
              }}
              disabled={isSubmitting}
              variant={
                (submitButtonConfig.variant === "primary"
                  ? "default"
                  : submitButtonConfig.variant) ?? "default"
              }
              size={submitButtonConfig.size ?? "default"}
              className={hasBackButton ? "flex-1" : "w-full"}
            >
              {buttonIcon && (
                <Icon
                  icon={buttonIcon}
                  className={cn(
                    iconSizeClass || "h-4 w-4",
                    iconSpacingClass || "mr-2",
                  )}
                />
              )}
              {isSubmitting ? loadingText : buttonText}
            </Button>
          </Div>
        )}
        {/* Auto SubmitButton when no explicit config */}
        {shouldShowAutoSubmitButton && (
          <Div className={cn("flex", buttonGapClass || "gap-2")}>
            {shouldShowAutoBackButton && (
              <Button
                type="button"
                onClick={(): void => {
                  navigation?.pop();
                }}
                disabled={isSubmitting}
                variant="outline"
              >
                <Icon icon="arrow-left" className="h-4 w-4 mr-2" />
                {globalT("widgets.endpointRenderer.cancel")}
              </Button>
            )}
            {onCancel && !shouldShowAutoBackButton && (
              <Button
                type="button"
                onClick={onCancel}
                disabled={isSubmitting}
                variant={cancelButton?.variant ?? "outline"}
                size={cancelButton?.size}
                className="flex-1"
              >
                {cancelButton?.text
                  ? tField(cancelButton.text)
                  : globalT("widgets.endpointRenderer.cancel")}
              </Button>
            )}
            <Button
              type="button"
              data-testid="endpoint-submit"
              onClick={(): void => {
                if (onSubmit) {
                  onSubmit();
                }
              }}
              disabled={isSubmitting}
              variant={submitButton?.variant}
              size={submitButton?.size}
              className={
                onCancel || shouldShowAutoBackButton
                  ? "flex-1"
                  : "w-full sm:ml-auto sm:w-auto"
              }
            >
              {isSubmitting ? autoSubmitLoadingText : autoSubmitText}
            </Button>
          </Div>
        )}
        {/* Standalone back button when auto submit is not showing (e.g. custom widgets) */}
        {!shouldShowAutoSubmitButton && shouldShowAutoBackButton && (
          <Button
            type="button"
            onClick={(): void => {
              navigation?.pop();
            }}
            variant="outline"
            className="w-full"
          >
            <Icon icon="arrow-left" className="h-4 w-4 mr-2" />
            {globalT("widgets.endpointRenderer.cancel")}
          </Button>
        )}
      </Div>
    );
  }

  return (
    <Card className={cn(topPadding, bottomPadding, bottomBorder, className)}>
      {(displayTitle ?? description ?? showHeaderButton) && (
        <CardHeader>
          <Div
            className={cn("flex items-center justify-between", headerGapClass)}
          >
            <Div>
              {displayTitle && <CardTitle>{displayTitle}</CardTitle>}
              {description && <CardDescription>{description}</CardDescription>}
            </Div>
            {showHeaderButton && (
              <Button
                type="button"
                data-testid="endpoint-submit"
                onClick={(): void => {
                  if (form && onSubmit) {
                    void form.handleSubmit(() => {
                      onSubmit();
                    })();
                  }
                }}
                disabled={isSubmitting}
                variant={
                  (submitButtonConfig.variant === "primary"
                    ? "default"
                    : submitButtonConfig.variant) ?? "default"
                }
                size={submitButtonConfig.size ?? "default"}
              >
                {buttonIcon && (
                  <Icon
                    icon={buttonIcon}
                    className={cn(
                      iconSizeClass || "h-4 w-4",
                      iconSpacingClass || "mr-2",
                    )}
                  />
                )}
                {isSubmitting ? loadingText : buttonText}
              </Button>
            )}
          </Div>
        </CardHeader>
      )}
      {/* Auto FormAlert at top */}
      {shouldShowAutoFormAlert && (
        <CardContent
          className={
            (displayTitle ?? description ?? showHeaderButton)
              ? "pb-0"
              : "pb-0 pt-6"
          }
        >
          <FormAlert alert={formAlertState} />
        </CardContent>
      )}
      <CardContent
        className={
          (displayTitle ??
          description ??
          showHeaderButton ??
          shouldShowAutoFormAlert)
            ? ""
            : "pt-6"
        }
      >
        <Div className={cn(layoutClass, innerClassName)}>
          <MultiWidgetRenderer
            childrenSchema={childrenForRenderer}
            value={fieldValue}
            fieldName={fieldName}
            discriminator={discriminator}
            watchedDiscriminatorValue={watchedDiscriminator}
            defaultColumns={layoutType === "grid" ? 12 : undefined}
          />
        </Div>
      </CardContent>
      {/* Explicit submitButton config at bottom position */}
      {showBottomButton && (
        <CardContent
          className={
            (displayTitle ?? description ?? showHeaderButton) ? "" : "pt-6"
          }
        >
          <Div className="flex gap-2">
            {/* Back button (left side) */}
            {hasBackButton && backButtonFieldName && (
              <MultiWidgetRenderer
                key={backButtonFieldName}
                childrenSchema={undefined}
                value={null}
                fieldName={fieldName}
              />
            )}
            {/* Submit button (right side) */}
            <Button
              type="button"
              data-testid="endpoint-submit"
              onClick={(): void => {
                if (onSubmit) {
                  onSubmit();
                }
              }}
              disabled={isSubmitting}
              variant={
                (submitButtonConfig.variant === "primary"
                  ? "default"
                  : submitButtonConfig.variant) ?? "default"
              }
              size={submitButtonConfig.size ?? "default"}
              className={hasBackButton ? "flex-1" : "w-full"}
            >
              {buttonIcon && (
                <Icon
                  icon={buttonIcon}
                  className={cn(
                    iconSizeClass || "h-4 w-4",
                    iconSpacingClass || "mr-2",
                  )}
                />
              )}
              {isSubmitting ? loadingText : buttonText}
            </Button>
          </Div>
        </CardContent>
      )}
      {/* Auto SubmitButton when no explicit config */}
      {shouldShowAutoSubmitButton && (
        <CardContent
          className={
            (displayTitle ?? description ?? showHeaderButton) ? "" : "pt-6"
          }
        >
          <Div className={cn("flex", buttonGapClass || "gap-2")}>
            {shouldShowAutoBackButton && (
              <Button
                type="button"
                onClick={(): void => {
                  navigation?.pop();
                }}
                disabled={isSubmitting}
                variant="outline"
              >
                <Icon icon="arrow-left" className="h-4 w-4 mr-2" />
                {globalT("widgets.endpointRenderer.cancel")}
              </Button>
            )}
            {onCancel && !shouldShowAutoBackButton && (
              <Button
                type="button"
                onClick={onCancel}
                disabled={isSubmitting}
                variant="outline"
                className="flex-1"
              >
                {globalT("widgets.endpointRenderer.cancel")}
              </Button>
            )}
            <Button
              type="button"
              data-testid="endpoint-submit"
              onClick={(): void => {
                if (onSubmit) {
                  onSubmit();
                }
              }}
              disabled={isSubmitting}
              className={
                onCancel || shouldShowAutoBackButton
                  ? "flex-1"
                  : "w-full sm:ml-auto sm:w-auto"
              }
            >
              {isSubmitting ? autoSubmitLoadingText : autoSubmitText}
            </Button>
          </Div>
        </CardContent>
      )}
      {/* Standalone back button when auto submit is not showing (e.g. custom widgets) */}
      {!shouldShowAutoSubmitButton && shouldShowAutoBackButton && (
        <CardContent>
          <Button
            type="button"
            onClick={(): void => {
              navigation?.pop();
            }}
            variant="outline"
            className="w-full"
          >
            <Icon icon="arrow-left" className="h-4 w-4 mr-2" />
            {globalT("widgets.endpointRenderer.cancel")}
          </Button>
        </CardContent>
      )}
    </Card>
  );
}

ContainerWidget.displayName = "ContainerWidget";

export default ContainerWidget;
