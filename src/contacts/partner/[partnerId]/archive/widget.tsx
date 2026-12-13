"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { ChevronLeft } from "next-vibe/ui/components/icons/ChevronLeft";
import { ResultBanner } from "next-vibe/ui/components/result-banner";
import { Span } from "next-vibe/ui/components/span";
import { StatusPill } from "next-vibe/ui/components/status-pill";
import {
  useWidgetForm,
  useWidgetLogger,
  useWidgetNavigation,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";
import { AdminForm } from "next-vibe/unified-ui/widgets/containers/admin-form/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { type JSX, useMemo } from "react";

import getDefinition from "../get/definition";
import type definition from "./definition";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function PartnerArchiveWidget(_props: {
  field: (typeof definition.POST)["fields"];
}): JSX.Element {
  const data = useWidgetValue<typeof definition.POST>();
  const navigation = useWidgetNavigation();
  const t = useWidgetTranslation<typeof definition.POST>();
  const form = useWidgetForm<typeof definition.POST>();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const partnerId = form?.watch("partnerId") ?? "";
  const restore = form?.watch("restore") ?? false;
  const getOptions = useMemo(
    () => ({
      read: {
        urlPathParams: { partnerId },
        queryOptions: { enabled: partnerId !== "" },
      },
    }),
    [partnerId],
  );
  const partner = useEndpoint(getDefinition, getOptions, logger, user).read
    ?.data;

  const openPartner = (): void => {
    if (navigation.canGoBack) {
      navigation.pop();
      return;
    }
    if (partnerId) {
      navigation.push(getDefinition.GET, { urlPathParams: { partnerId } });
    }
  };

  const backButton = navigation.canGoBack ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => navigation.pop()}
      className="-ml-1 gap-1.5 self-start"
    >
      <ChevronLeft className="h-4 w-4" />
      {t("widget.back")}
    </Button>
  ) : undefined;

  const done = data !== undefined;
  const alreadyArchived = !done && !restore && partner?.isActive === false;

  return (
    <AdminForm
      title={partner?.name ?? t("archive.title")}
      description={
        done || alreadyArchived ? undefined : t("archive.description")
      }
      backButton={backButton}
      secondaryActions={
        done || alreadyArchived || !navigation.canGoBack ? undefined : (
          <Button
            type="button"
            variant="outline"
            onClick={() => navigation.pop()}
          >
            {t("widget.cancel")}
          </Button>
        )
      }
      primaryAction={
        done || alreadyArchived ? (
          <Button type="button" onClick={openPartner}>
            {t("widget.openContact")}
          </Button>
        ) : (
          <SubmitButtonWidget<typeof definition.POST>
            field={{
              text: restore ? "widget.restore" : "widget.archive",
              variant: restore ? "default" : "destructive",
            }}
          />
        )
      }
    >
      <FormAlertWidget field={{}} />
      {done ? (
        <ResultBanner
          variant="success"
          title={
            data.partner.isActive
              ? t("archive.restored.title")
              : t("archive.success.title")
          }
          message={
            data.partner.isActive
              ? t("archive.restored.description")
              : t("archive.success.description")
          }
        />
      ) : alreadyArchived ? (
        <ResultBanner
          variant="info"
          title={t("widget.alreadyArchived")}
          message={t("widget.restoreHint")}
        />
      ) : (
        <Div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          {partner ? (
            <Div className="flex flex-wrap items-center gap-2">
              <Span className="text-sm font-semibold">{partner.name}</Span>
              <StatusPill
                status={partner.isActive ? "active" : "inactive"}
                variant={partner.isActive ? "success" : "muted"}
                label={
                  partner.isActive
                    ? t("widget.activeBadge")
                    : t("widget.archivedBadge")
                }
              />
            </Div>
          ) : null}
          <Span className="text-sm text-muted-foreground">
            {t("widget.archiveMessage")}
          </Span>
        </Div>
      )}
    </AdminForm>
  );
}
