/**
 * Reads a customer's mail answer for the ticket intake: sender, Message-ID,
 * subject, whether it is an automatic reply, and the new text without the
 * quoted history mail clients append ("On ... wrote:", "> ..." lines,
 * Outlook header blocks, signatures).
 */

import "server-only";

import { createHash } from "node:crypto";

import type { Headers } from "mailparser";

import { mailBodyText } from "@/messenger/system-mailbox/html-text";

import { TICKET_MESSAGE_MAX_CHARS } from "../constants";

export interface CustomerMail {
  /** Message-ID header, or a hash of the raw mail when it has none. */
  messageId: string;
  /** Sender address (From), lower case; null when missing or ambiguous. */
  fromAddress: string | null;
  subject: string;
  /** Out-of-office and other automatic answers are never filed. */
  automated: boolean;
  /** Body text with the quoted history removed. */
  body: string;
}

/** "On Mon, 8 Dec 2026 ... wrote:" and its translations (one line). */
const REPLY_HEADER_PATTERNS: readonly RegExp[] = [
  /^On\b.{0,300}\bwrote\s?:$/iu,
  /^Am\b.{0,300}\bschrieb\b.{0,200}:$/iu,
  /^Le\b.{0,300}\ba [ée]crit\s?:$/iu,
  /^El\b.{0,300}\bescribi[óo]\s?:$/iu,
  /^Il\b.{0,300}\bha scritto\s?:$/iu,
  /^(?:W dniu|Dnia)\b.{0,300}\b(?:napisa[łl]\S*|pisze)\s?:$/iu,
  /^Em\b.{0,300}\bescreveu\s?:$/iu,
  /^D[ňn]a\b.{0,300}\bnap[íi]sal\S*\s?:$/iu,
  /^Pada\b.{0,300}\bmenulis\s?:$/iu,
  /ने लिखा\s?:$/u,
];

/** "-----Original Message-----" separators. */
const ORIGINAL_MESSAGE_PATTERN =
  /^-{2,}\s*(?:Original Message|Ursprüngliche Nachricht|Message d'origine|Mensaje original|Messaggio originale|Wiadomość oryginalna|Mensagem original|Pôvodná správa|Pesan Asli)\s*-{2,}$/iu;
/** Outlook's line above the quoted header block. */
const OUTLOOK_RULE_PATTERN = /^_{10,}$/u;
/** First line of a quoted header block ("From: ..."). */
const HEADER_FROM_PATTERN = /^\*?(?:From|Von|De|Da|Od|Dari|Від)\*?:\s*\S/iu;
/** A following line of that block ("Sent: ...", "Date: ...", "To: ..."). */
const HEADER_NEXT_PATTERN =
  /^\*?(?:Sent|Date|To|Subject|Gesendet|Datum|An|Betreff|Envoyé|Enviado|Inviato|Wysłano|Data|Odoslané|Dátum|Dikirim|Tanggal)\*?:\s*\S/iu;

function isReplyHeader(line: string): boolean {
  return REPLY_HEADER_PATTERNS.some((pattern) => pattern.test(line));
}

/** Index of the first line of quoted history, or the line count. */
function quoteStart(lines: readonly string[]): number {
  for (let index = 0; index < lines.length; index++) {
    const line = (lines[index] ?? "").trim();
    // Signature delimiter "-- " (some clients drop the trailing space).
    if (line === "--") {
      return index;
    }
    if (
      isReplyHeader(line) ||
      ORIGINAL_MESSAGE_PATTERN.test(line) ||
      OUTLOOK_RULE_PATTERN.test(line)
    ) {
      return index;
    }
    // Clients wrap long attribution lines: "On ... <a@b.c>" / "wrote:".
    const next = (lines[index + 1] ?? "").trim();
    if (next && isReplyHeader(`${line} ${next}`)) {
      return index;
    }
    if (
      HEADER_FROM_PATTERN.test(line) &&
      lines
        .slice(index + 1, index + 4)
        .some((candidate) => HEADER_NEXT_PATTERN.test(candidate.trim()))
    ) {
      return index;
    }
  }
  return lines.length;
}

/** The text a customer wrote, without quoted history or signature. */
export function stripQuotedReply(text: string): string {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const own = lines
    .slice(0, quoteStart(lines))
    .filter((line) => !line.trimStart().startsWith(">"));
  const body = own
    .join("\n")
    .replaceAll(/\n{3,}/gu, "\n\n")
    .trim();
  return body.length > TICKET_MESSAGE_MAX_CHARS
    ? `${body.slice(0, TICKET_MESSAGE_MAX_CHARS - 1).trimEnd()}…`
    : body;
}

/** RFC 3834 automatic answers and the common vendor equivalents. */
function isAutomated(headers: Headers): boolean {
  const header = (name: string): string => {
    const value = headers.get(name);
    if (typeof value === "string") {
      return value.trim().toLowerCase();
    }
    if (!value || Array.isArray(value) || value instanceof Date) {
      return "";
    }
    // Structured headers keep their main value in `value`.
    const main = value.value;
    return typeof main === "string" ? main.trim().toLowerCase() : "";
  };
  const autoSubmitted = header("auto-submitted");
  if (autoSubmitted !== "" && autoSubmitted !== "no") {
    return true;
  }
  if (headers.has("x-autoreply") || headers.has("x-autorespond")) {
    return true;
  }
  return ["auto_reply", "bulk", "junk", "list"].includes(header("precedence"));
}

export async function parseCustomerMail(raw: Buffer): Promise<CustomerMail> {
  // Lazy: mailparser's module graph is heavy (see imap-ops parseFull).
  const { simpleParser } = await import("mailparser");
  // Nothing here reads textAsHtml or inlined cid: data-URI images. Skipping
  // both avoids linkify over long replies (prod 5UNrcYvC 2026-12-11) and
  // updateImageLinks base64-inlining on the event loop (prod lCRQ0fCh
  // 2026-12-14 03:46 UTC).
  const parsed = await simpleParser(raw, {
    skipTextToHtml: true,
    keepCidLinks: true,
    skipImageLinks: true,
  });
  const senders = parsed.from?.value ?? [];
  const sender = senders.length === 1 ? senders[0]?.address : undefined;
  return {
    messageId:
      parsed.messageId?.trim() ||
      `<sha256-${createHash("sha256").update(raw).digest("hex")}@mail-intake>`,
    fromAddress: sender ? sender.trim().toLowerCase() : null,
    subject: parsed.subject ?? "",
    automated: isAutomated(parsed.headers),
    body: stripQuotedReply(mailBodyText(parsed)),
  };
}
