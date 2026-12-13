"use client";

import { Div } from "next-vibe/ui/components/div";
import type { JSX } from "react";

import { uiEndpointRefSchema } from "../../../core/definition/ui-binding";
import { cn } from "../../_shared/cn";
import { LegacyTemplate } from "../states/legacy-template";
import type { EndpointTemplateProps } from "../types";
import { ActionPageContext, ActionPreviewContext } from "./preview-context";

/**
 * The sheet card (`toolPageTokens.sheetCard`), unless the widget brings its
 * own surface. Spelled out because Tailwind only sees literal class names.
 */
const sheetCardWhenBare =
  "[&:not(:has([data-action-surface]))]:rounded-xl [&:not(:has([data-action-surface]))]:border [&:not(:has([data-action-surface]))]:bg-card [&:not(:has([data-action-surface]))]:p-4 @3xl/page:[&:not(:has([data-action-surface]))]:p-6";

/**
 * Odoo-style action page: the frame's control panel carries the breadcrumbs
 * and the action's name, the form sits on one sheet. Widgets that bring their
 * own surface (`data-action-surface`) are the sheet. Padding and width come
 * from the page frame like on every other tool page.
 */
export function ActionTemplate(props: EndpointTemplateProps): JSX.Element {
  const { endpoint, locale, ui } = props;
  const action = uiEndpointRefSchema.safeParse({
    method: endpoint.method,
    path: endpoint.path,
  });
  const translator = endpoint.scopedTranslation.scopedT(locale);
  const preview =
    ui.preview && ui.eligibility && action.success
      ? { action: action.data, title: translator.t(ui.preview.title) }
      : null;

  const showAction =
    !props.pickerMode && props.state.kind !== "missing-argument";
  return (
    <ActionPageContext.Provider value={showAction}>
      <ActionPreviewContext.Provider value={preview}>
        {/*
          One tree for both states: filling the last required picker flips
          showAction, and a changed wrapper would remount the form and lose
          what the user already entered.
        */}
        <Div
          data-tool-template={showAction ? "action" : undefined}
          className={
            showAction ? "@container flex min-w-0 flex-1 flex-col" : "contents"
          }
        >
          <Div
            className={
              showAction
                ? cn(
                    "min-w-0 [&_[data-testid=endpoint-submit]]:min-h-10 @max-md:[&_[data-testid=endpoint-submit]]:w-full",
                    sheetCardWhenBare,
                  )
                : "contents"
            }
          >
            <LegacyTemplate {...props}>{props.children}</LegacyTemplate>
          </Div>
        </Div>
      </ActionPreviewContext.Provider>
    </ActionPageContext.Provider>
  );
}
