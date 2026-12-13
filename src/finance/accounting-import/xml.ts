import { createHash } from "node:crypto";

import { decode } from "iconv-lite";

import { MAX_SOURCE_BASE64, MAX_SOURCE_BYTES } from "./limits";

export interface XmlNode {
  namespace: string;
  name: string;
  attributes: ReadonlyMap<string, string>;
  children: XmlNode[];
  content: string;
}

interface XmlFrame {
  tag: string;
  prefixes: Map<string, string>;
  node: XmlNode;
}

const declaration =
  /^<\?xml[ \t\r\n]+version=(["'])1\.0\1(?:[ \t\r\n]+encoding=(["'])([a-zA-Z0-9._-]+)\2)?(?:[ \t\r\n]+standalone=(["'])(?:yes|no)\4)?[ \t\r\n]*\?>/u;
function isXmlCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (
    code === 9 ||
    code === 10 ||
    code === 13 ||
    (code >= 32 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    code >= 0x10000
  );
}
const whitespace = /^[ \t\r\n]*$/u;
const builtinEntities = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["apos", "'"],
  ["quot", '"'],
]);
const xmlNamespace = "http://www.w3.org/XML/1998/namespace";
const xmlnsNamespace = "http://www.w3.org/2000/xmlns/";

function decodeText(value: string): string | null {
  let invalid = false;
  const decoded = value.replace(/&([^&;]*;)?/gu, (match: string) => {
    const entity = match.slice(1, -1);
    const predefined = builtinEntities.get(entity);
    if (predefined !== undefined) {
      return predefined;
    }
    const code = /^#x[0-9a-f]{1,6}$/iu.test(entity)
      ? Number.parseInt(entity.slice(2), 16)
      : /^#[0-9]{1,7}$/u.test(entity)
        ? Number(entity.slice(1))
        : -1;
    if (code < 0 || code > 0x10ffff) {
      invalid = true;
      return "";
    }
    const character = String.fromCodePoint(code);
    if (!isXmlCharacter(character)) {
      invalid = true;
    }
    return character;
  });
  return invalid ? null : decoded;
}

/** Bounded XML 1.0 data reader. DTDs, custom entities, processing instructions
 * and resource resolution are outside this grammar. Namespace URIs are data. */
function parseXml(xml: string): XmlNode | null {
  const tokens =
    /<!--(?:[^-]|-(?!-))*-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[^<>"']|"[^"<]*"|'[^'<]*')*>|[^<]+/guy;
  const element =
    /^<(\/?)([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)([\s\S]*?)\s*(\/?)>$/u;
  const attribute =
    /([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;
  let position = 0;
  let root: XmlNode | null = null;
  let count = 0;
  const stack: XmlFrame[] = [];
  for (const [token] of xml.matchAll(tokens)) {
    position += token.length;
    const frame = stack.at(-1);
    if (token.startsWith("<!--")) {
      continue;
    }
    if (token.startsWith("<![CDATA[")) {
      if (!frame) {
        return null;
      }
      frame.node.content += token.slice(9, -3);
      continue;
    }
    if (!token.startsWith("<")) {
      if (!frame) {
        if (!whitespace.test(token)) {
          return null;
        }
        continue;
      }
      const content = token.includes("]]>") ? null : decodeText(token);
      if (content === null) {
        return null;
      }
      frame.node.content += content;
      continue;
    }
    const [, closing, tag, notation, simple] = element.exec(token) ?? [];
    if (!tag || notation === undefined || notation.length > 8192) {
      return null;
    }
    if (closing) {
      if (frame?.tag !== tag || simple || !whitespace.test(notation)) {
        return null;
      }
      stack.pop();
      continue;
    }
    if (++count > 20_000 || stack.length >= 24 || (!frame && root)) {
      return null;
    }
    const prefixes = new Map(frame?.prefixes ?? [["xml", xmlNamespace]]);
    const attributes = new Map<string, string>();
    const seen = new Set<string>();
    let cursor = 0;
    for (const match of notation.matchAll(attribute)) {
      const [raw, name, double, single] = match;
      const index = match.index ?? 0;
      if (
        !name ||
        seen.has(name) ||
        index === cursor ||
        !whitespace.test(notation.slice(cursor, index))
      ) {
        return null;
      }
      cursor = index + raw.length;
      seen.add(name);
      const value = decodeText(
        (double ?? single ?? "").replace(/[\t\n]/gu, " "),
      );
      if (value === null || value.length > 1024) {
        return null;
      }
      if (name === "xmlns" || name.startsWith("xmlns:")) {
        const prefix = name === "xmlns" ? "" : name.slice(6);
        if (
          prefix === "xmlns" ||
          value === xmlnsNamespace ||
          (prefix === "xml") !== (value === xmlNamespace) ||
          (prefix && !value)
        ) {
          return null;
        }
        if (prefixes.size >= 100 && !prefixes.has(prefix)) {
          return null;
        }
        prefixes.set(prefix, value);
      } else {
        attributes.set(name, value);
      }
    }
    if (!whitespace.test(notation.slice(cursor))) {
      return null;
    }
    const resolved = new Map<string, string>();
    for (const [key, value] of attributes) {
      const split = key.indexOf(":");
      const namespace = split < 0 ? "" : prefixes.get(key.slice(0, split));
      const local = key.slice(split + 1);
      const name = namespace ? `{${namespace}}${local}` : local;
      if (namespace === undefined || resolved.has(name)) {
        return null;
      }
      resolved.set(name, value);
    }
    const colon = tag.indexOf(":");
    const namespace =
      colon < 0 ? (prefixes.get("") ?? "") : prefixes.get(tag.slice(0, colon));
    if (namespace === undefined) {
      return null;
    }
    const node: XmlNode = {
      namespace,
      name: tag.slice(colon + 1),
      attributes: resolved,
      children: [],
      content: "",
    };
    if (frame) {
      frame.node.children.push(node);
    } else {
      root = node;
    }
    if (!simple) {
      stack.push({ tag, prefixes, node });
    }
  }
  return stack.length === 0 && position === xml.length ? root : null;
}

export function readXmlSource(base64: string): {
  root: XmlNode;
  sha256: string;
  encoding: "utf-8" | "windows-1250";
} | null {
  if (!base64 || base64.length > MAX_SOURCE_BASE64) {
    return null;
  }
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > MAX_SOURCE_BYTES || bytes.toString("base64") !== base64) {
    return null;
  }
  const bom = bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]));
  const prefix = bytes.subarray(bom ? 3 : 0, 512).toString("latin1");
  const header = declaration.exec(prefix);
  const encoding = header?.[3]?.toLowerCase() ?? "utf-8";
  if (
    (encoding !== "utf-8" && encoding !== "windows-1250") ||
    (bom && encoding !== "utf-8")
  ) {
    return null;
  }
  try {
    const xml =
      encoding === "windows-1250"
        ? decode(bytes, encoding)
        : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // Windows-1250 cannot represent U+FFFD. Its decoder emits it for an undefined byte.
    if (encoding === "windows-1250" && xml.includes("\uFFFD")) {
      return null;
    }
    for (const character of xml) {
      if (!isXmlCharacter(character)) {
        return null;
      }
    }
    const root = parseXml(
      xml.slice(header?.[0].length ?? 0).replace(/\r\n?/gu, "\n"),
    );
    return root
      ? {
          root,
          encoding,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        }
      : null;
  } catch {
    return null;
  }
}
