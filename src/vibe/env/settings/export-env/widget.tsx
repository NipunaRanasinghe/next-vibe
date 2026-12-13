/**
 * Export Env Widget
 * Displays the generated .env.prod content with copy and download buttons.
 */

"use client";

import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Check } from "next-vibe/ui/components/icons/Check";
import { Copy } from "next-vibe/ui/components/icons/Copy";
import { Download } from "next-vibe/ui/components/icons/Download";
import { Pre } from "next-vibe/ui/components/pre";
import { WidgetShell } from "next-vibe/ui/components/widget-shell";
import { copyToClipboard } from "next-vibe/ui/lib/clipboard";
import { downloadFile } from "next-vibe/ui/lib/download";
import type { JSX } from "react";
import { useState } from "react";

import {
  useWidgetLogger,
  useWidgetTranslation,
  useWidgetValue,
} from "../../../unified-ui/_shared/use-widget-context";
import type endpoints from "./definition";

export function ExportEnvWidget(): JSX.Element {
  const value = useWidgetValue<typeof endpoints.GET>();
  const t = useWidgetTranslation<typeof endpoints.GET>();
  const logger = useWidgetLogger();
  const [copied, setCopied] = useState(false);

  if (!value?.content) {
    return <Div />;
  }

  const handleCopy = (): void => {
    void copyToClipboard(value.content, logger).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return undefined;
    });
  };

  const handleDownload = (): void => {
    downloadFile(value.filename ?? ".env.prod", value.content, "text/plain");
  };

  return (
    <WidgetShell layout="page" className="gap-3">
      <Div className="text-xs text-muted-foreground">
        {t("get.widget.instructions")}
      </Div>

      <Div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={handleCopy}>
          {copied ? (
            <Check className="h-3.5 w-3.5 mr-1.5 text-success" />
          ) : (
            <Copy className="h-3.5 w-3.5 mr-1.5" />
          )}
          {copied ? t("get.widget.copied") : t("get.widget.copy")}
        </Button>
        <Button size="sm" variant="outline" onClick={handleDownload}>
          <Download className="h-3.5 w-3.5 mr-1.5" />
          {t("get.widget.download")}
        </Button>
      </Div>

      <Div className="relative rounded-md border bg-muted/40 overflow-hidden">
        <Pre className="text-xs font-mono p-4 overflow-auto max-h-[60vh] whitespace-pre leading-relaxed">
          {value.content}
        </Pre>
      </Div>
    </WidgetShell>
  );
}
