/**
 * Code Quality Files Widget - React Implementation
 *
 * Displays list of files with error/warning counts
 */

import { Div } from "next-vibe/ui/components/div";
import { Span } from "next-vibe/ui/components/span";
import { H2 } from "next-vibe/ui/components/typography";
import type { ReactElement } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import type { ReactRequestResponseWidgetProps } from "../../../_shared/react-types";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useWidgetForm,
  useWidgetLocale,
} from "../../../_shared/use-widget-context";
import { scopedTranslation as unifiedInterfaceScopedTranslation } from "../../../hooks/i18n";
import type {
  CodeQualityFilesSchema,
  CodeQualityFilesWidgetConfig,
} from "./types";

const codeQualityFilesRuntimeSchema = z.array(
  z.object({
    file: z.string(),
    errors: z.number(),
    warnings: z.number(),
    total: z.number(),
  }),
);

/**
 * Code Quality Files React Widget
 */
export default function CodeQualityFilesWidget<
  TEndpoint extends CreateApiEndpointAny,
  TSchema extends
    | CodeQualityFilesSchema
    | z.ZodOptional<CodeQualityFilesSchema>,
  TUsage extends FieldUsageConfig,
  TSchemaType extends "primitive",
>({
  field,
  fieldName,
}: ReactRequestResponseWidgetProps<
  TEndpoint,
  TUsage,
  CodeQualityFilesWidgetConfig<TSchema, TUsage, TSchemaType>
>): ReactElement {
  const locale = useWidgetLocale();
  const form = useWidgetForm();
  const { usage } = field;

  // Get value from form for request fields, otherwise from field.value
  const parsedValue = codeQualityFilesRuntimeSchema.safeParse(
    usage.request && fieldName && form
      ? (form.watch(fieldName) ?? field.value)
      : field.value,
  );
  const value = parsedValue.success ? parsedValue.data : undefined;

  const { t } = unifiedInterfaceScopedTranslation.scopedT(locale);

  if (!value || value.length === 0) {
    return <></>;
  }

  return (
    <Div className="mt-4 space-y-2">
      <H2 className="border-0 pb-0 text-sm font-semibold">
        {t("widgets.codeQualityFiles.affectedFiles")}
      </H2>
      <Div className="space-y-1">
        {value.map((fileEntry, idx) => {
          const { file, errors, warnings, total } = fileEntry;
          return (
            <Div key={idx} className="flex items-center gap-2 text-sm">
              <Span className="font-mono text-primary underline">{file}</Span>
              {errors > 0 && (
                <Span className="text-destructive">
                  {errors} error{errors !== 1 ? "s" : ""}
                </Span>
              )}
              {warnings > 0 && (
                <Span className="text-yellow-600">
                  {warnings} warning{warnings !== 1 ? "s" : ""}
                </Span>
              )}
              {errors === 0 && warnings === 0 && total > 0 && (
                <Span className="text-gray-500">
                  {total} issue{total !== 1 ? "s" : ""}
                </Span>
              )}
            </Div>
          );
        })}
      </Div>
    </Div>
  );
}
