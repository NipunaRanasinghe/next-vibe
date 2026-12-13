/// <reference path="../../../../unified-ui/hooks/jsdom.d.ts" />

import { describe, expect, it } from "bun:test";
import { DefaultFolderId } from "next-vibe/core/execution-context";

import { ThreadStatus, ThreadStreamingState } from "../../enum";
import { groupByTime } from "../../threads/widget/widget";
import { getTimeGroup } from "./widget";

describe("sidebar time-group UTC hydration boundaries", () => {
  it("keeps UTC day grouping independent of local timezone during hydration", () => {
    // 2026-12-12T22:41:42Z is still Dec 12 in UTC, while UTC+3 (Europe/Minsk)
    // is already Dec 13 01:41:42. A thread updated at 2026-12-12T18:00:00Z
    // belongs to UTC "today" on both server and client while hydrating.
    const nowUtc = new Date("2026-12-12T22:41:42.000Z");
    const updatedEarlierSameUtcDay = "2026-12-12T18:00:00.000Z";
    const updatedYesterdayUtc = "2026-12-11T23:59:59.000Z";

    expect(getTimeGroup(updatedEarlierSameUtcDay, true, nowUtc)).toBe("today");
    expect(getTimeGroup(updatedYesterdayUtc, true, nowUtc)).toBe("lastWeek");

    // 2026-12-13T02:13:28Z is Dec 13 in UTC, while UTC-5 (America/Toronto) is
    // still Dec 12 21:13:28. A thread updated at 2026-12-12T23:30:00Z is in
    // UTC "lastWeek" during hydration everywhere.
    const nowEarlyUtc = new Date("2026-12-13T02:13:28.000Z");
    const updatedLatePriorUtcDay = "2026-12-12T23:30:00.000Z";
    expect(getTimeGroup(updatedLatePriorUtcDay, true, nowEarlyUtc)).toBe(
      "lastWeek",
    );
  });

  it("groups threads consistently with UTC boundaries in groupByTime", () => {
    const nowUtc = new Date("2026-12-13T02:13:28.000Z");
    const baseThread = {
      id: "00000000-0000-0000-0000-000000000001",
      title: "Sample thread",
      description: null,
      rootFolderId: DefaultFolderId.PRIVATE,
      folderId: null,
      status: ThreadStatus.ACTIVE,
      preview: null,
      pinned: false,
      archived: false,
      rolesView: null,
      rolesEdit: null,
      rolesPost: null,
      rolesModerate: null,
      rolesAdmin: null,
      streamingState: ThreadStreamingState.IDLE,
      canEdit: true,
      canPost: true,
      canModerate: true,
      canDelete: true,
      canManagePermissions: true,
      createdAt: new Date("2026-12-12T20:00:00.000Z"),
      updatedAt: new Date("2026-12-12T23:30:00.000Z"),
    };

    const utcTodayThread = {
      ...baseThread,
      id: "00000000-0000-0000-0000-000000000002",
      updatedAt: new Date("2026-12-13T01:00:00.000Z"),
    };

    const grouped = groupByTime([baseThread, utcTodayThread], true, nowUtc);
    expect(grouped.today.map((t) => t.id)).toEqual([utcTodayThread.id]);
    expect(grouped.lastWeek.map((t) => t.id)).toEqual([baseThread.id]);
  });
});
