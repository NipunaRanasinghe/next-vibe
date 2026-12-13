"use client";

/**
 * Code Quality List Widget - React Implementation
 *
 * Displays code quality issues grouped by file with severity-based styling
 */

import { Div } from "next-vibe/ui/components/div";
import { ExternalLink } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import type { ReactElement } from "react";
import { useMemo } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import type { ReactRequestResponseWidgetProps } from "../../../_shared/react-types";
import type { FieldUsageConfig } from "../../../_shared/types";
import {
  useWidgetForm,
  useWidgetLocale,
  useWidgetResponse,
} from "../../../_shared/use-widget-context";
import { scopedTranslation as unifiedInterfaceScopedTranslation } from "../../../hooks/i18n";
import type {
  CodeQualityListSchema,
  CodeQualityListWidgetConfig,
} from "./types";

interface CodeQualityItem {
  file: string;
  line?: number;
  column?: number;
  rule?: string;
  severity: "error" | "warning" | "info";
  message: string;
}

const codeQualityListRuntimeSchema = z.array(
  z.object({
    file: z.string(),
    line: z.number().optional(),
    column: z.number().optional(),
    rule: z.string().optional(),
    severity: z.union([
      z.literal("error"),
      z.literal("warning"),
      z.literal("info"),
    ]),
    message: z.string(),
  }),
);

/**
 * Code Quality List React Widget
 */
export default function CodeQualityListWidget<
  TEndpoint extends CreateApiEndpointAny,
  TSchema extends CodeQualityListSchema,
  TUsage extends FieldUsageConfig,
  TSchemaType extends "primitive",
>({
  field,
  fieldName,
}: ReactRequestResponseWidgetProps<
  TEndpoint,
  TUsage,
  CodeQualityListWidgetConfig<TSchema, TUsage, TSchemaType>
>): ReactElement {
  const locale = useWidgetLocale();
  const response = useWidgetResponse();
  const form = useWidgetForm();
  const { usage } = field;

  // Get value from form for request fields, otherwise from field.value
  const parsedValue = codeQualityListRuntimeSchema.safeParse(
    usage.request && fieldName && form
      ? form.watch(fieldName) || field.value
      : field.value,
  );
  const value = parsedValue.success ? parsedValue.data : undefined;

  const { t } = unifiedInterfaceScopedTranslation.scopedT(locale);

  // Get editor URI scheme from response data if field key is provided
  const editorUriScheme = useMemo(() => {
    if (
      field.editorUriSchemaFieldKey &&
      response?.success &&
      response?.data &&
      typeof response.data === "object" &&
      !Array.isArray(response.data)
    ) {
      const parsedScheme = z
        .string()
        .safeParse(Reflect.get(response.data, field.editorUriSchemaFieldKey));
      if (parsedScheme.success) {
        return parsedScheme.data;
      }
    }
    // Default to vscode://file/ if not provided
    return "vscode://file/";
  }, [field.editorUriSchemaFieldKey, response]);

  // Group items by file
  const groupedItems = useMemo(() => {
    const groups = new Map<string, CodeQualityItem[]>();

    if (!value) {
      return groups;
    }

    for (const item of value) {
      const existing = groups.get(item.file) || [];
      existing.push(item);
      groups.set(item.file, existing);
    }

    return groups;
  }, [value]);

  if (!value || value.length === 0) {
    return (
      <Div className="text-success">
        {t("widgets.codeQualityList.noIssues")}
      </Div>
    );
  }

  return (
    <Div className="space-y-4">
      {[...groupedItems.entries()].map(([file, items]) => {
        return (
          <Div key={file} className="space-y-2">
            <Div className="font-bold">
              {/* oxlint-disable-next-line i18n/no-literal-string -- Visual marker character */}
              <Span className="text-primary underline">● {file}</Span>
              <Span className="ml-2 text-gray-500">
                ({items.length} item{items.length !== 1 ? "s" : ""})
              </Span>
            </Div>
            <Div className="ml-4 space-y-1">
              {items.map((item, idx) => {
                const severityColor =
                  item.severity === "error"
                    ? "text-destructive"
                    : item.severity === "warning"
                      ? "text-yellow-600"
                      : "text-primary";

                const icon =
                  item.severity === "error"
                    ? "❌"
                    : item.severity === "warning"
                      ? "⚠️"
                      : "ℹ️";

                // Create clickable editor link using configured URI scheme
                const absolutePath = item.file.startsWith("/")
                  ? item.file
                  : `${process.cwd()}/${item.file}`;
                const editorUrl = `${editorUriScheme}${absolutePath}:${item.line || 1}:${item.column || 1}`;

                return (
                  <Div key={idx} className="text-sm">
                    <ExternalLink
                      href={editorUrl}
                      className="text-primary hover:underline"
                    >
                      {item.line || 1}:{item.column || 1}
                    </ExternalLink>
                    <Span className={`ml-2 ${severityColor}`}>
                      {icon} {item.severity}
                    </Span>
                    <Span className="ml-2">{item.message}</Span>
                    {item.rule && (
                      <Span className="ml-1 text-gray-500">[{item.rule}]</Span>
                    )}
                  </Div>
                );
              })}
            </Div>
          </Div>
        );
      })}
    </Div>
  );
}
