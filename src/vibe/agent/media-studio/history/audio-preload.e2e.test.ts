import { db } from "next-vibe/database";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import { describe, expect } from "vitest";

import { LEAD_ID_COOKIE_NAME } from "@/env/constants";

import { createE2EFreeGuest } from "../../ai-stream/testing/e2e-credit-user";
import { studioGenerations } from "../db";

describe("E2E: Media Studio history audio", () => {
  const e2e = useE2E("media-studio/audio-history");

  e2e.it("loads history audio on play in the hub and speech gallery", async ({
    baseUrl,
    cleanup,
    context,
    gotoReady,
    page,
  }) => {
    const guest = await createE2EFreeGuest("studio-audio-history");
    cleanup(guest.remove);
    const path = "/studio-history-fixture.wav";
    await db.insert(studioGenerations).values({
      leadId: guest.leadId,
      kind: "speech",
      model: "test",
      title: "Audio history fixture",
      status: "completed",
      url: path,
    });
    await context.addCookies([
      {
        name: LEAD_ID_COOKIE_NAME,
        value: guest.leadId,
        url: baseUrl,
        httpOnly: true,
      },
    ]);
    const clip = Buffer.from(
      await Bun.file("src/generated/ai-fixtures/media/test-voice.wav").arrayBuffer(),
    );
    let requests = 0;
    await page.route(`**${path}`, async (route) => {
      requests++;
      await route.fulfill({ contentType: "audio/wav", body: clip });
    });

    for (const [url, width] of [
      ["/create", 1440],
      ["/create/speech", 390],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      const before = requests;
      const players = page.locator(`audio[src="${path}"]`);
      const player = page.locator(`audio[src="${path}"]:visible`);
      await gotoReady(url, async () => {
        await player.waitFor();
      });
      expect(await players.evaluateAll((elements) => elements.map((el) => el.getAttribute("preload")))).toEqual([
        "none",
        "none",
      ]);
      expect(requests).toBe(before);

      await player.evaluate(async (element) => {
        if (element instanceof HTMLAudioElement) {
          await element.play();
          element.pause();
        }
      });
      expect(requests).toBeGreaterThan(before);
    }
  });
});
