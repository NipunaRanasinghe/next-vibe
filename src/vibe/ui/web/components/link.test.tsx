import { expect, it } from "bun:test";
import NextLink from "next/link";

import { Link } from "./link";

it("disables speculative Next.js viewport prefetch by default on dynamic links", () => {
  const element = Link<"/en-US/threads/incognito/new">({
    href: "/en-US/threads/incognito/new",
    children: "Start chat",
  });
  expect(element.type).toBe(NextLink);
  expect(element.props).toMatchObject({
    href: "/en-US/threads/incognito/new",
    prefetch: false,
  });
});

it("honors an explicit prefetch opt-in when requested", () => {
  const element = Link<"/en-US/story">({
    href: "/en-US/story",
    prefetch: true,
    children: "Story",
  });
  expect(element.type).toBe(NextLink);
  expect(element.props).toMatchObject({
    href: "/en-US/story",
    prefetch: true,
  });
});
