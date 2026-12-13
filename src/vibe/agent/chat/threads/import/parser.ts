/**
 * Chat history export parser (ChatGPT and Claude `conversations.json`).
 *
 * Pure functions: no network, no DB, nothing in the file is executed or
 * fetched. Attachments and images become a short placeholder line.
 *
 * ChatGPT: array of { id | conversation_id, title, create_time, mapping,
 * current_node }. mapping = node id -> { message, parent, children }. Only the
 * active branch (current_node walked up via parent) is imported.
 *
 * Claude: array of { uuid, name, created_at, chat_messages: [{ sender, text,
 * content: [{ type, text }], created_at, attachments, files }] }.
 */

import { createHash } from "node:crypto";

import { z } from "zod";

import {
  CHAT_IMPORT_MAX_BYTES,
  CHAT_IMPORT_MAX_INPUT_CHARS,
  CHAT_IMPORT_MAX_MESSAGE_CHARS,
  CHAT_IMPORT_MAX_MESSAGES,
  CHAT_IMPORT_MAX_TITLE_CHARS,
  CHAT_IMPORT_TITLE_FROM_MESSAGE_CHARS,
} from "./constants";
import { ChatImportSource } from "./enum";

// ─── Output shape ───────────────────────────────────────────────────────────

export type ImportedRole = "user" | "assistant";

export interface ParsedChatMessage {
  role: ImportedRole;
  content: string;
  createdAt: Date;
}

export interface ParsedConversation {
  /** Stable id from the export (or a content hash when the export has none). */
  sourceId: string;
  /** Empty when the export has no title and no user message to borrow from. */
  title: string;
  createdAt: Date;
  updatedAt: Date;
  /** Oldest first, strictly increasing createdAt. */
  messages: ParsedChatMessage[];
}

/** User-visible placeholder lines, passed in so the parser stays locale-free. */
export interface ChatImportPlaceholders {
  image: string;
  attachment: (name: string) => string;
  truncated: string;
}

export type ChatImportSourceValue =
  | typeof ChatImportSource.CHATGPT
  | typeof ChatImportSource.CLAUDE;

export type ParseExportResult =
  | {
      ok: true;
      source: ChatImportSourceValue;
      conversations: ParsedConversation[];
      /** Conversations in the file without a single importable message. */
      empty: number;
    }
  | {
      ok: false;
      reason: "tooLarge" | "zip" | "invalidJson";
    }
  | {
      ok: false;
      reason: "unknownFormat";
      /** Key names and counts only, never content: tells a foreign file from an export we failed to read. */
      shape: ExportShape;
    };

/** What an unreadable upload looks like, without any of its content. */
export type ExportShape = {
  topLevel: "array" | "object" | "other";
  itemCount: number;
  /** Sorted key names of the first object item (or the object itself), at most 20. */
  firstItemKeys: string[];
  /** The upload carries ChatGPT (mapping) or Claude (chat_messages) conversation keys. */
  looksLikeExport: boolean;
};

// ─── Schemas (tolerant: unknown keys dropped, bad values become null) ─────────

const text = z.string().nullish().catch(null);
const time = z.union([z.number(), z.string()]).nullish().catch(null);

const chatGptPartSchema = z
  .union([
    z.string(),
    z.object({
      content_type: text,
      name: text,
    }),
  ])
  .nullable()
  .catch(null);

const chatGptMessageSchema = z.object({
  author: z.object({ role: text }).nullish().catch(null),
  content: z
    .object({
      content_type: text,
      parts: z.array(chatGptPartSchema).nullish().catch(null),
      text,
    })
    .nullish()
    .catch(null),
  create_time: time,
  recipient: text,
  metadata: z
    .object({
      is_visually_hidden_from_conversation: z.boolean().nullish().catch(null),
    })
    .nullish()
    .catch(null),
});

const chatGptNodeSchema = z.object({
  message: chatGptMessageSchema.nullish().catch(null),
  parent: text,
  children: z.array(z.string()).nullish().catch(null),
});

const chatGptConversationSchema = z.object({
  id: text,
  conversation_id: text,
  title: text,
  create_time: time,
  update_time: time,
  current_node: text,
  mapping: z.record(z.string(), chatGptNodeSchema.nullable().catch(null)),
});

const claudeFileRefSchema = z
  .object({ file_name: text })
  .nullable()
  .catch(null);

const claudeMessageSchema = z.object({
  sender: text,
  text,
  content: z
    .array(z.object({ type: text, text }).nullable().catch(null))
    .nullish()
    .catch(null),
  created_at: time,
  attachments: z.array(claudeFileRefSchema).nullish().catch(null),
  files: z.array(claudeFileRefSchema).nullish().catch(null),
});

const claudeConversationSchema = z.object({
  uuid: text,
  name: text,
  created_at: time,
  updated_at: time,
  chat_messages: z.array(claudeMessageSchema.nullable().catch(null)),
});

/** A file is an array of conversations; a single conversation is accepted too. */
function fileSchema<T>(conversation: z.ZodType<T>): z.ZodType<Array<T | null>> {
  const item = conversation.nullable().catch(null);
  return z.union([z.array(item), conversation.transform((one) => [one])]);
}

const chatGptFileSchema = fileSchema(chatGptConversationSchema);
const claudeFileSchema = fileSchema(claudeConversationSchema);

type ChatGptConversation = z.infer<typeof chatGptConversationSchema>;
type ChatGptMessage = z.infer<typeof chatGptMessageSchema>;
type ClaudeConversation = z.infer<typeof claudeConversationSchema>;

// ─── Input decoding ─────────────────────────────────────────────────────────

export type DecodeInputResult =
  | { ok: true; text: string }
  | { ok: false; reason: "tooLarge" | "zip" | "invalidJson" };

/**
 * Turn what the client sent into JSON text: raw JSON (CLI `--conversations-file`,
 * MCP) or base64 file bytes (web upload, optionally with a data URL prefix).
 */
export function decodeImportInput(input: string): DecodeInputResult {
  if (input.length > CHAT_IMPORT_MAX_INPUT_CHARS) {
    return { ok: false, reason: "tooLarge" };
  }
  const trimmed = stripBom(input).trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    return Buffer.byteLength(trimmed, "utf8") > CHAT_IMPORT_MAX_BYTES
      ? { ok: false, reason: "tooLarge" }
      : { ok: true, text: trimmed };
  }
  const base64 = trimmed.replace(/^data:[a-z0-9./+;=-]{0,80};base64,/i, "");
  if (!/^[A-Za-z0-9+/=\s_-]+$/.test(base64.slice(0, 4096))) {
    return { ok: false, reason: "invalidJson" };
  }
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > CHAT_IMPORT_MAX_BYTES) {
    return { ok: false, reason: "tooLarge" };
  }
  // "PK\x03\x04": a zip archive (the whole export instead of conversations.json).
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    return { ok: false, reason: "zip" };
  }
  const decoded = stripBom(bytes.toString("utf8")).trim();
  if (!decoded.startsWith("[") && !decoded.startsWith("{")) {
    return { ok: false, reason: "invalidJson" };
  }
  return { ok: true, text: decoded };
}

function stripBom(value: string): string {
  return value.codePointAt(0) === 0xfeff ? value.slice(1) : value;
}

// ─── Entry point ────────────────────────────────────────────────────────────

/** Parse a decoded export file. Format is auto-detected. */
export function parseChatExport(
  rawText: string,
  placeholders: ChatImportPlaceholders,
): ParseExportResult {
  if (Buffer.byteLength(rawText, "utf8") > CHAT_IMPORT_MAX_BYTES) {
    return { ok: false, reason: "tooLarge" };
  }
  const jsonResult = parseJsonText(rawText);
  if (!jsonResult.ok) {
    return { ok: false, reason: "invalidJson" };
  }
  const json = jsonResult.value;
  const chatGptItems = (parseWith(json, chatGptFileSchema) ?? []).filter(
    (c): c is ChatGptConversation => c !== null,
  );
  const claudeItems = (parseWith(json, claudeFileSchema) ?? []).filter(
    (c): c is ClaudeConversation => c !== null,
  );

  if (chatGptItems.length === 0 && claudeItems.length === 0) {
    return { ok: false, reason: "unknownFormat", shape: describeShape(json) };
  }

  const source =
    chatGptItems.length >= claudeItems.length
      ? ChatImportSource.CHATGPT
      : ChatImportSource.CLAUDE;
  const parsed =
    source === ChatImportSource.CHATGPT
      ? chatGptItems.map((c) => fromChatGpt(c, placeholders))
      : claudeItems.map((c) => fromClaude(c, placeholders));

  const conversations = parsed.filter(
    (c): c is ParsedConversation => c !== null,
  );
  return {
    ok: true,
    source,
    conversations,
    empty: parsed.length - conversations.length,
  };
}

const jsonValueSchema = z.json();
type JsonValue = z.infer<typeof jsonValueSchema>;

function parseJsonText(
  raw: string,
): { ok: true; value: JsonValue } | { ok: false } {
  try {
    const parsed = jsonValueSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return { ok: false };
    }
    return { ok: true, value: parsed.data };
  } catch {
    return { ok: false };
  }
}

const EXPORT_CONVERSATION_KEYS = ["mapping", "chat_messages"];

function describeShape(json: JsonValue): ExportShape {
  const items = Array.isArray(json) ? json : [json];
  const first = items.find(
    (item) => item !== null && typeof item === "object" && !Array.isArray(item),
  );
  const firstItemKeys =
    first !== undefined && first !== null && typeof first === "object"
      ? Object.keys(first).toSorted().slice(0, 20)
      : [];
  return {
    topLevel: Array.isArray(json)
      ? "array"
      : json !== null && typeof json === "object"
        ? "object"
        : "other",
    itemCount: Array.isArray(json) ? json.length : 1,
    firstItemKeys,
    looksLikeExport: firstItemKeys.some((key) =>
      EXPORT_CONVERSATION_KEYS.includes(key),
    ),
  };
}

function parseWith<T>(json: JsonValue, schema: z.ZodType<T>): T | null {
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}

// ─── ChatGPT ────────────────────────────────────────────────────────────────

/** Content types that carry the visible conversation. Everything else
 * (code sent to tools, tool output, reasoning, memory/context blocks) is
 * internal plumbing and skipped. */
const CHATGPT_VISIBLE_CONTENT = new Set(["text", "multimodal_text"]);

function fromChatGpt(
  conversation: ChatGptConversation,
  placeholders: ChatImportPlaceholders,
): ParsedConversation | null {
  const mapping = conversation.mapping;
  const leafId = conversation.current_node ?? findLatestLeaf(mapping);
  if (!leafId) {
    return null;
  }

  // Walk the active branch from the leaf up to the root.
  const branch: ChatGptMessage[] = [];
  const visited = new Set<string>();
  let nodeId: string | null = leafId;
  while (nodeId && !visited.has(nodeId)) {
    visited.add(nodeId);
    const node: z.infer<typeof chatGptNodeSchema> | null | undefined =
      Object.hasOwn(mapping, nodeId) ? mapping[nodeId] : null;
    if (!node) {
      break;
    }
    if (node.message) {
      branch.push(node.message);
    }
    nodeId = node.parent ?? null;
  }
  branch.reverse();

  const raw: RawMessage[] = [];
  for (const message of branch) {
    const role = message.author?.role;
    if (role !== "user" && role !== "assistant") {
      continue;
    }
    if (message.metadata?.is_visually_hidden_from_conversation) {
      continue;
    }
    // Assistant messages addressed to a tool (browser, python, dalle) are calls.
    if (message.recipient && message.recipient !== "all") {
      continue;
    }
    const contentType = message.content?.content_type ?? "text";
    if (!CHATGPT_VISIBLE_CONTENT.has(contentType)) {
      continue;
    }
    const lines: string[] = [];
    for (const part of message.content?.parts ?? []) {
      if (typeof part === "string") {
        lines.push(part);
      } else if (part) {
        lines.push(
          part.content_type === "image_asset_pointer"
            ? placeholders.image
            : placeholders.attachment(part.name ?? part.content_type ?? ""),
        );
      }
    }
    if (lines.length === 0 && message.content?.text) {
      lines.push(message.content.text);
    }
    raw.push({ role, text: lines.join("\n"), time: message.create_time });
  }

  return buildConversation({
    sourceId: conversation.conversation_id ?? conversation.id ?? null,
    title: conversation.title,
    createdAt: conversation.create_time,
    updatedAt: conversation.update_time,
    messages: raw,
    placeholders,
  });
}

/** Fallback when current_node is missing: the most recent leaf node. */
function findLatestLeaf(
  mapping: ChatGptConversation["mapping"],
): string | null {
  let best: { id: string; time: number } | null = null;
  for (const [id, node] of Object.entries(mapping)) {
    if (!node || (node.children && node.children.length > 0)) {
      continue;
    }
    const nodeTime = toDate(node.message?.create_time)?.getTime() ?? 0;
    if (!best || nodeTime >= best.time) {
      best = { id, time: nodeTime };
    }
  }
  return best?.id ?? null;
}

// ─── Claude ─────────────────────────────────────────────────────────────────

function fromClaude(
  conversation: ClaudeConversation,
  placeholders: ChatImportPlaceholders,
): ParsedConversation | null {
  const raw: RawMessage[] = [];
  for (const message of conversation.chat_messages) {
    if (!message) {
      continue;
    }
    const role =
      message.sender === "human"
        ? "user"
        : message.sender === "assistant"
          ? "assistant"
          : null;
    if (!role) {
      continue;
    }
    // Text blocks only: tool_use / tool_result / thinking blocks are skipped.
    const blocks = (message.content ?? [])
      .filter((block) => block?.type === "text" && block.text)
      .map((block) => block?.text ?? "");
    const lines = blocks.length > 0 ? blocks : [message.text ?? ""];
    for (const file of [
      ...(message.attachments ?? []),
      ...(message.files ?? []),
    ]) {
      if (file) {
        lines.push(placeholders.attachment(file.file_name ?? ""));
      }
    }
    raw.push({ role, text: lines.join("\n\n"), time: message.created_at });
  }

  return buildConversation({
    sourceId: conversation.uuid ?? null,
    title: conversation.name,
    createdAt: conversation.created_at,
    updatedAt: conversation.updated_at,
    messages: raw,
    placeholders,
  });
}

// ─── Shared normalization ───────────────────────────────────────────────────

interface RawMessage {
  role: ImportedRole;
  text: string;
  time: number | string | null | undefined;
}

function buildConversation(params: {
  sourceId: string | null;
  title: string | null | undefined;
  createdAt: number | string | null | undefined;
  updatedAt: number | string | null | undefined;
  messages: RawMessage[];
  placeholders: ChatImportPlaceholders;
}): ParsedConversation | null {
  const conversationStart = toDate(params.createdAt);
  const messages: ParsedChatMessage[] = [];
  // Strictly increasing timestamps keep the order stable in every view.
  let previous = conversationStart?.getTime() ?? null;
  for (const message of params.messages) {
    if (messages.length >= CHAT_IMPORT_MAX_MESSAGES) {
      break;
    }
    const content = normalizeText(message.text, params.placeholders);
    if (!content) {
      continue;
    }
    const own = toDate(message.time)?.getTime() ?? null;
    let stamp = own ?? (previous === null ? Date.now() : previous + 1);
    if (previous !== null && stamp <= previous && messages.length > 0) {
      stamp = previous + 1;
    }
    previous = stamp;
    messages.push({ role: message.role, content, createdAt: new Date(stamp) });
  }

  const first = messages[0];
  const last = messages.at(-1);
  if (!first || !last) {
    return null;
  }

  const createdAt =
    conversationStart && conversationStart <= first.createdAt
      ? conversationStart
      : first.createdAt;
  const exportUpdated = toDate(params.updatedAt);
  const updatedAt =
    exportUpdated && exportUpdated >= last.createdAt
      ? exportUpdated
      : last.createdAt;

  return {
    sourceId:
      params.sourceId?.trim() ||
      createHash("sha256")
        .update(
          `${params.title ?? ""}\n${createdAt.toISOString()}\n${first.content}`,
        )
        .digest("hex"),
    title: buildTitle(params.title, messages),
    createdAt,
    updatedAt,
    messages,
  };
}

function buildTitle(
  title: string | null | undefined,
  messages: ParsedChatMessage[],
): string {
  const own = collapseWhitespace(title ?? "");
  if (own) {
    return own.slice(0, CHAT_IMPORT_MAX_TITLE_CHARS);
  }
  const firstUser = messages.find((m) => m.role === "user");
  const fromMessage = collapseWhitespace(firstUser?.content ?? "");
  if (fromMessage.length <= CHAT_IMPORT_TITLE_FROM_MESSAGE_CHARS) {
    return fromMessage;
  }
  return `${fromMessage.slice(0, CHAT_IMPORT_TITLE_FROM_MESSAGE_CHARS).trimEnd()}...`;
}

function collapseWhitespace(value: string): string {
  return stripControlChars(value).replaceAll(/\s+/g, " ").trim();
}

/**
 * Drop C0/C1 control characters except tab and newline. Titles and messages
 * end up in terminals (CLI) too, where ESC sequences could rewrite the screen.
 */
function stripControlChars(value: string): string {
  // oxlint-disable-next-line no-control-regex -- the point is to match them
  return value.replaceAll(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "");
}

function normalizeText(
  value: string,
  placeholders: ChatImportPlaceholders,
): string {
  const cleaned = stripControlChars(value.replaceAll("\r\n", "\n")).trim();
  if (cleaned.length <= CHAT_IMPORT_MAX_MESSAGE_CHARS) {
    return cleaned;
  }
  return `${cleaned.slice(0, CHAT_IMPORT_MAX_MESSAGE_CHARS)}\n\n${placeholders.truncated}`;
}

/**
 * Export timestamps may be skewed by a few hours (time zones, clocks). Anything
 * beyond this is not an export date: it would pin a thread above every real
 * one, so it is treated as missing.
 */
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

/** ChatGPT uses epoch seconds (float), Claude ISO strings. */
function toDate(value: number | string | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const ms =
    typeof value === "number"
      ? value < 1e11
        ? value * 1000
        : value
      : Date.parse(value);
  if (!Number.isFinite(ms) || ms <= 0 || ms > Date.now() + MAX_FUTURE_SKEW_MS) {
    return null;
  }
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

// ─── Stable ids ─────────────────────────────────────────────────────────────

/**
 * Deterministic UUID (v5 layout over SHA-256) so a re-import of the same
 * conversation by the same user maps to the same thread / folder id.
 */
export function stableImportUuid(...parts: string[]): string {
  const hex = createHash("sha256")
    .update(`chat-import\n${parts.join("\n")}`)
    .digest("hex")
    .slice(0, 32)
    .split("");
  hex[12] = "5";
  const variant = Number.parseInt(hex[16] ?? "0", 16);
  hex[16] = ((variant & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
