/**
 * Locates a React hydration text mismatch (#418/#423/#425) without keeping any
 * page text: the server-rendered document is read again and its text nodes are
 * compared with the live ones by structural path. The report holds the path,
 * both lengths and a coarse shape of each string (never the text), so a
 * logged-in user's names, prompts or balances never reach the error log.
 *
 * Prod 2026-12-09: untranslated #418 groups on /create/image, /create/sound
 * and /user/settings (Upc1ad00, CSssMuqt, _6hQmr577, ybPUQS0r, kQ3slqhd,
 * EsI1dcVL) could not be reproduced locally; the first located node names the
 * component to fix.
 *
 * Prod 2026-12-11: after #418 React throws the server DOM away and renders on
 * the client with the real viewport, so a phone (392 px) loses the desktop
 * sidebar that hydration rendered (useWindowSize hydrates with the server
 * size). Those layout nodes are "server-only" and filled all five report
 * slots, hiding the node that really differed. Same-path text changes are the
 * hydration suspects and are reported first; the browser's language and time
 * zone travel along because locale or zone dependent formatting is the usual
 * cause of a mismatch that only one visitor hits.
 */

import {
  readEdgeRequestTimingHeader,
  readEdgeTimingHeader,
} from "next-vibe/realtime/core/proxy-timing";
import {
  getDocumentBody,
  getReadyState,
  getVisibilityState,
  querySelector,
} from "next-vibe/ui/lib/dom";

const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
const MAX_PATH_DEPTH = 10;
const MAX_REPORTED = 5;

export type TextShape =
  | "empty"
  | "number"
  | "date-or-time"
  | "currency"
  | "short-word"
  | "text";

export interface HydrationTextDifference {
  path: string;
  kind: "changed" | "server-only" | "client-only";
  serverLength: number | null;
  clientLength: number | null;
  serverShape: TextShape | null;
  clientShape: TextShape | null;
  scriptChange?: "latin-to-han" | "latin-to-kana" | "latin-to-cyrillic";
}

export interface HydrationMismatchEvidence {
  serverTextNodes: number;
  clientTextNodes: number;
  differenceCount: number;
  /** Same path, different text: the likely hydration culprits. */
  changedCount: number;
  differences: HydrationTextDifference[];
}

/** Rank: changed text first, then nodes only one side has (layout). */
const KIND_RANK: Record<HydrationTextDifference["kind"], number> = {
  changed: 0,
  "server-only": 1,
  "client-only": 2,
};

export function textShape(text: string): TextShape {
  const value = text.trim();
  if (value === "") {
    return "empty";
  }
  if (/^[\d\s.,%+-]+$/.test(value)) {
    return "number";
  }
  if (/[$€£¥₹]\s?[\d.,]+|[\d.,]+\s?(?:[$€£¥₹]|credits?)/i.test(value)) {
    return "currency";
  }
  if (
    /\d{1,4}[:./-]\d{1,2}([:./-]\d{1,4})?/.test(value) ||
    /\b(?:ago|today|yesterday|am|pm|min|hours?|days?)\b/i.test(value)
  ) {
    return "date-or-time";
  }
  return value.length <= 12 ? "short-word" : "text";
}

// Short labels can be rewritten by a native translator without an extension
// marker or a new document lang. Report scripts without retaining the text.
const LATIN_LABEL =
  /^[\p{Script=Latin}\p{Mark}\p{Punctuation}\p{Separator}]+$/u;
const HAN_LABEL = /^[\p{Script=Han}\p{Mark}\p{Punctuation}\p{Separator}]+$/u;
const KANA_LABEL =
  /^[\p{Script=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Mark}\p{Punctuation}\p{Separator}]+$/u;
const CYRILLIC_LABEL =
  /^[\p{Script=Cyrillic}\p{Mark}\p{Punctuation}\p{Separator}]+$/u;

function labelScriptChange(
  server: string,
  client: string,
): HydrationTextDifference["scriptChange"] {
  if (
    server.length > 48 ||
    client.length > 48 ||
    !/\p{Script=Latin}/u.test(server) ||
    !LATIN_LABEL.test(server)
  ) {
    return undefined;
  }
  if (HAN_LABEL.test(client) && /\p{Script=Han}/u.test(client)) {
    return "latin-to-han";
  }
  if (
    KANA_LABEL.test(client) &&
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(client)
  ) {
    return "latin-to-kana";
  }
  if (CYRILLIC_LABEL.test(client) && /\p{Script=Cyrillic}/u.test(client)) {
    return "latin-to-cyrillic";
  }
  return undefined;
}

function elementPath(node: Node, root: Element): string {
  const parts: string[] = [];
  let current: Element | null = node.parentElement;
  while (current && current !== root && parts.length < MAX_PATH_DEPTH) {
    const { tagName } = current;
    const siblings = current.parentElement
      ? [...current.parentElement.children].filter(
          (child) => child.tagName === tagName,
        )
      : [];
    const index = siblings.indexOf(current);
    parts.push(`${tagName.toLowerCase()}${index > 0 ? `[${index}]` : ""}`);
    current = current.parentElement;
  }
  return parts.toReversed().join(">");
}

/** Non-empty text nodes keyed by structural path plus ordinal in that parent. */
function collectText(root: Element, doc: Document): Map<string, string> {
  const result = new Map<string, string>();
  const ordinals = new Map<string, number>();
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent?.trim() ?? "";
    const parent = node.parentElement;
    if (text !== "" && parent && !SKIPPED_TAGS.has(parent.tagName)) {
      const path = elementPath(node, root);
      const ordinal = ordinals.get(path) ?? 0;
      ordinals.set(path, ordinal + 1);
      result.set(`${path}#${ordinal}`, text);
    }
    node = walker.nextNode();
  }
  return result;
}

/** Compare the body text of the server-rendered document with the live one. */
export function compareHydratedText(
  server: Document,
  client: Document,
): HydrationMismatchEvidence {
  return compareTextSnapshots(
    collectText(server.body, server),
    collectText(client.body, client),
  );
}

function compareTextSnapshots(
  serverText: ReadonlyMap<string, string>,
  clientText: ReadonlyMap<string, string>,
): HydrationMismatchEvidence {
  const differences: HydrationTextDifference[] = [];
  for (const [path, text] of serverText) {
    const live = clientText.get(path);
    if (live === text) {
      continue;
    }
    const scriptChange =
      live === undefined ? undefined : labelScriptChange(text, live);
    differences.push({
      path,
      kind: live === undefined ? "server-only" : "changed",
      serverLength: text.length,
      clientLength: live === undefined ? null : live.length,
      serverShape: textShape(text),
      clientShape: live === undefined ? null : textShape(live),
      ...(scriptChange ? { scriptChange } : {}),
    });
  }
  for (const [path, text] of clientText) {
    if (!serverText.has(path)) {
      differences.push({
        path,
        kind: "client-only",
        serverLength: null,
        clientLength: text.length,
        serverShape: null,
        clientShape: textShape(text),
      });
    }
  }
  // Stable sort: document order within each kind.
  const ranked = differences.toSorted(
    (a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind],
  );
  return {
    serverTextNodes: serverText.size,
    clientTextNodes: clientText.size,
    differenceCount: differences.length,
    changedCount: differences.filter((d) => d.kind === "changed").length,
    differences: ranked.slice(0, MAX_REPORTED),
  };
}

export interface HydrationClientEnvironment {
  /** Locale Intl resolves with no argument. */
  intlLocale: string | null;
  /** Time zone dates format in without an explicit timeZone. */
  timeZone: string | null;
  /** Minutes east of UTC right now. */
  utcOffsetMinutes: number;
}

/** The client settings that make the same render differ from the server's. */
export function readHydrationClientEnvironment(): HydrationClientEnvironment {
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  return {
    intlLocale: resolved.locale ?? null,
    timeZone: resolved.timeZone ?? null,
    utcOffsetMinutes: -new Date().getTimezoneOffset(),
  };
}

const HYDRATION_ERROR_PATTERN = /^Minified React error #(?:418|423|425)\b/;

export function isHydrationTextMismatch(message: string): boolean {
  return HYDRATION_ERROR_PATTERN.test(message);
}

/** React #418 supplies the mismatched node kind before URL redaction. */
export function hydrationMismatchKind(
  message: string,
): "text" | "html" | "unavailable" | undefined {
  if (!/^Minified React error #418\b/.test(message)) {
    return undefined;
  }
  const query = /https:\/\/react\.dev\/errors\/418\?([^\s]+)/.exec(
    message,
  )?.[1];
  const kind = query ? new URLSearchParams(query).get("args[]") : null;
  if (kind === "text") {
    return "text";
  }
  if (kind === "HTML") {
    return "html";
  }
  return "unavailable";
}

let located = false;

/**
 * Once per page load: snapshot the browser text at the failure and compare it
 * with a fresh render of that URL. The HTML reply can arrive after the next
 * navigation, when reading the live DOM would compare two different pages.
 */
export async function locateHydrationMismatch(
  url: string,
  report: (
    evidence: HydrationMismatchEvidence,
    language: { server: string | null; client: string | null },
    receipt: {
      clientReadyState: DocumentReadyState;
      clientVisibility: DocumentVisibilityState;
      comparisonEdgeNode: ReturnType<typeof readEdgeTimingHeader>;
      comparisonEdgeRequestId: ReturnType<typeof readEdgeRequestTimingHeader>;
    },
  ) => void,
): Promise<void> {
  if (located || typeof document === "undefined") {
    return;
  }
  located = true;
  try {
    const body = getDocumentBody();
    if (!body) {
      return;
    }
    const clientText = collectText(body, document);
    const clientLang =
      querySelector("html")?.getAttribute("lang")?.slice(0, 35) || null;
    const clientReadyState = getReadyState();
    const clientVisibility = getVisibilityState();
    // oxlint-disable-next-line restricted/no-raw-fetch -- own HTML document, not an endpoint
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { accept: "text/html" },
    });
    if (!response.ok || response.redirected) {
      return;
    }
    const server = new DOMParser().parseFromString(
      await response.text(),
      "text/html",
    );
    const timing = response.headers.get("server-timing");
    report(
      compareTextSnapshots(collectText(server.body, server), clientText),
      {
        server: server.documentElement.lang.slice(0, 35) || null,
        client: clientLang,
      },
      {
        clientReadyState,
        clientVisibility,
        comparisonEdgeNode: readEdgeTimingHeader(timing),
        comparisonEdgeRequestId: readEdgeRequestTimingHeader(timing),
      },
    );
  } catch {
    // No evidence is better than a second error on the error path.
  }
}
