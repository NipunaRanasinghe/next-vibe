"use client";

import type {
  CustomColumnValue,
  CustomColumnValues,
} from "next-vibe/core/definition/custom-columns";
import { isAgentPlatform, isCliPlatform } from "next-vibe/platforms/platforms";
import { Button } from "next-vibe/ui/components/button";
import { Checkbox } from "next-vibe/ui/components/checkbox";
import { DetailField, DetailGrid } from "next-vibe/ui/components/detail-grid";
import { Div } from "next-vibe/ui/components/div";
import { EmptyBlock } from "next-vibe/ui/components/empty-block";
import { Input } from "next-vibe/ui/components/input";
import { Label } from "next-vibe/ui/components/label";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { SectionGroup } from "next-vibe/ui/components/section-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { P } from "next-vibe/ui/components/typography";
import {
  useWidgetEndpointMutations,
  useWidgetIsInteractive,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetResponseOnly,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { EndpointsPage } from "next-vibe/unified-ui/renderers/web/EndpointsPage";
import { formatCustomValue } from "next-vibe/unified-ui/templates/collection/custom-columns";
import { type JSX, useId, useMemo, useState } from "react";

import type { CustomFieldEntityValue } from "../enum";
import type { CustomFieldInput } from "../schema";
import definition from "./definition";
import saveDefinition from "./save/definition";

/** Radix selects need a non-empty value for "none". */
const NONE = "__none";

function FieldInput({
  field,
  value,
  disabled,
  onChange,
  noneLabel,
}: {
  field: CustomFieldInput;
  value: CustomColumnValue | undefined;
  disabled: boolean;
  onChange: (value: CustomColumnValue) => void;
  noneLabel: string;
}): JSX.Element {
  const id = useId();
  const label = field.required ? `${field.label} *` : field.label;
  if (field.kind === "boolean") {
    return (
      <Div className="flex min-h-9 flex-row items-center gap-2">
        <Checkbox
          id={id}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked)}
        />
        <Label htmlFor={id}>{label}</Label>
      </Div>
    );
  }
  return (
    <Div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {field.kind === "choice" ? (
        <Select
          value={typeof value === "string" && value ? value : NONE}
          disabled={disabled}
          onValueChange={(next: string) =>
            onChange(next === NONE ? null : next)
          }
        >
          <SelectTrigger id={id}>
            <SelectValue>
              {typeof value === "string" && value ? value : noneLabel}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{noneLabel}</SelectItem>
            {field.options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id={id}
          type={
            field.kind === "number"
              ? "number"
              : field.kind === "date"
                ? "date"
                : "text"
          }
          disabled={disabled}
          value={
            typeof value === "number"
              ? String(value)
              : typeof value === "string"
                ? value
                : ""
          }
          onChangeText={(text) => {
            if (field.kind !== "number") {
              onChange(text);
              return;
            }
            const number = Number(text);
            onChange(
              text.trim() === "" || !Number.isFinite(number) ? null : number,
            );
          }}
        />
      )}
    </Div>
  );
}

/**
 * The record's custom fields: inputs for members, read-only values for
 * viewers, saved in one go. CLI and AI get the plain values.
 */
export function CustomFieldValuesWidget(): JSX.Element | null {
  const data = useWidgetValue<typeof definition.GET>();
  const t = useWidgetTranslation<typeof definition.GET>();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const interactive = useWidgetIsInteractive();
  const navigation = useWidgetNavigation();
  const read = useWidgetEndpointMutations()?.read;
  const [draft, setDraft] = useState<CustomColumnValues>();
  const save = useEndpoint(
    saveDefinition,
    useMemo(() => ({}), []),
    logger,
    user,
  ).create;

  if (!data) {
    return null;
  }
  const values = draft ?? data.values;
  const editable = interactive && data.canEdit;
  const manage = (): void => {
    void import("../list/definition").then((mod) =>
      navigation.push(mod.default.GET, {
        data: { companyId: data.record.companyId },
      }),
    );
  };

  if (data.fields.length === 0) {
    return (
      <SectionGroup title={t("values.heading")}>
        <EmptyBlock
          size="compact"
          title={t("values.noFields")}
          action={
            interactive && data.canManage
              ? {
                  label: t("values.manage"),
                  variant: "outline",
                  onClick: manage,
                }
              : undefined
          }
        />
      </SectionGroup>
    );
  }

  if (!editable) {
    return (
      <SectionGroup title={t("values.heading")}>
        <DetailGrid columns={2}>
          {data.fields.map((field) => (
            <DetailField
              key={field.key}
              label={field.label}
              value={
                formatCustomValue(
                  field,
                  data.values[field.key] ?? null,
                  locale,
                ) ?? t("values.none")
              }
            />
          ))}
        </DetailGrid>
        {interactive ? (
          <P className="text-xs text-muted-foreground">
            {t("values.readOnly")}
          </P>
        ) : null}
      </SectionGroup>
    );
  }

  const submit = async (): Promise<void> => {
    const request = data.record;
    if (!save) {
      return;
    }
    save.setValue("companyId", request.companyId);
    save.setValue("entity", request.entity);
    save.setValue("recordId", request.recordId);
    save.setValue("values", values);
    await save.submitForm();
    setDraft(undefined);
    await read?.refetch();
  };
  const failed = save?.response?.success === false ? save.response : undefined;

  return (
    <SectionGroup title={t("values.heading")}>
      <Div
        className="grid grid-cols-1 gap-4 @2xl:grid-cols-2"
        data-custom-fields=""
      >
        {data.fields.map((field) => (
          <FieldInput
            key={field.key}
            field={field}
            value={values[field.key]}
            disabled={save?.isSubmitting ?? false}
            noneLabel={t("values.none")}
            onChange={(value) => setDraft({ ...values, [field.key]: value })}
          />
        ))}
      </Div>
      {failed ? <ResultBanner variant="danger" title={failed.message} /> : null}
      <Div className="flex flex-row flex-wrap items-center justify-end gap-2">
        {data.canManage ? (
          <Button type="button" variant="ghost" size="sm" onClick={manage}>
            {t("values.manage")}
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          disabled={draft === undefined || (save?.isSubmitting ?? false)}
          onClick={() => void submit()}
          data-custom-fields-save=""
        >
          {t("save.action")}
        </Button>
      </Div>
    </SectionGroup>
  );
}

/** A record page's custom fields panel (web only, like the files panel). */
export function RecordCustomFieldsPanel({
  companyId,
  entity,
  recordId,
}: {
  companyId: string;
  entity: typeof CustomFieldEntityValue;
  recordId: string;
}): JSX.Element | null {
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const platform = useWidgetPlatform();
  const responseOnly = useWidgetResponseOnly();
  if (responseOnly || isCliPlatform(platform) || isAgentPlatform(platform)) {
    return null;
  }
  return (
    <EndpointsPage
      endpoint={definition}
      locale={locale}
      user={user}
      logger={logger}
      platform={platform}
      endpointOptions={{
        read: { initialState: { companyId, entity, recordId } },
      }}
    />
  );
}
