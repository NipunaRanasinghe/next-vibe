import { expect, it } from "bun:test";

import { missingSubscriptionPathParams } from "./subscription-path-params";

const messagesPath = ["vibe", "agent", "chat", "threads", "[threadId]", "messages"];

it("names a path parameter the subscription lacks", () => {
  expect(missingSubscriptionPathParams(messagesPath)).toEqual(["threadId"]);
  expect(missingSubscriptionPathParams(messagesPath, {})).toEqual(["threadId"]);
  expect(missingSubscriptionPathParams(messagesPath, { threadId: "" })).toEqual([
    "threadId",
  ]);
});

it("keeps an unbound folder read from naming a subscription resource", () => {
  const folderPath = [
    "vibe",
    "agent",
    "chat",
    "folder-contents",
    "[rootFolderId]",
  ];
  expect(missingSubscriptionPathParams(folderPath)).toEqual(["rootFolderId"]);
  expect(
    missingSubscriptionPathParams(folderPath, { rootFolderId: "incognito" }),
  ).toEqual([]);
});

it("accepts complete params and paths without parameters", () => {
  expect(
    missingSubscriptionPathParams(messagesPath, { threadId: "thread-1" }),
  ).toEqual([]);
  expect(missingSubscriptionPathParams(["vibe", "agent", "chat"], {})).toEqual([]);
});
