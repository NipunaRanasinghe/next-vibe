/**
 * "Start when I log in" switch (finish screen + launcher).
 */

import { Div } from "next-vibe/ui/components/div";
import { Span } from "next-vibe/ui/components/span";
import { Switch } from "next-vibe/ui/components/switch";
import type { JSX } from "react";
import { useEffect, useState } from "react";

import { useInstaller } from "./store";

export function AutostartToggle(): JSX.Element {
  const { t, bridge } = useInstaller();
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async (): Promise<void> => {
      const value = await bridge.getAutostart();
      if (alive) {
        setEnabled(value);
      }
    };
    void load();
    return (): void => {
      alive = false;
    };
  }, [bridge]);

  return (
    <Div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
      <Div className="flex min-w-0 flex-col">
        <Span className="text-sm font-semibold">{t("autostart.title")}</Span>
        <Span className="text-sm text-muted-foreground">
          {t("autostart.body")}
        </Span>
      </Div>
      <Switch
        checked={enabled === true}
        disabled={enabled === null}
        onCheckedChange={(next): void => {
          void (async (): Promise<void> => {
            setEnabled(next);
            const ok = await bridge.setAutostart(next);
            if (!ok) {
              setEnabled(!next);
            }
          })();
        }}
      />
    </Div>
  );
}
