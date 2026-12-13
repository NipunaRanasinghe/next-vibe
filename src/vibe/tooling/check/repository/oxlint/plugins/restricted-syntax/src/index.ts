/**
 * Oxlint JS Plugin: Restricted Syntax
 *
 * Enforces custom syntax restrictions, one rule name per ban:
 * - `no-unknown` — no `unknown` type
 * - `no-object-type` — no `object` type
 * - `no-throw` — no `throw` statements
 * - `no-jsx-in-object-literal` — no JSX in object literals (except common React
 *   node properties like content, icon, title, …)
 * - `no-raw-fetch` — no raw `fetch()` (use typed endpoint hooks; external-API
 *   calls opt out with a disable comment)
 * - `no-as-assertion` — no `as` type assertions, except `as const`
 * - `no-browser-globals` — no direct window/document/navigator/storage access
 * - `no-endpoints-page-in-server-entry` — no `EndpointsPage` in server entry
 *   files (page/layout/template without 'use client')
 * - `no-server-only-in-client` — no value imports from `server-only` modules
 *   (directly or transitively) in client modules
 *
 * Configuration is loaded from check.config.ts via the shared config loader.
 *
 * Supports:
 * - Bun runtime (direct TypeScript)
 * - Node.js runtime (compiled JavaScript)
 * - NPM package installation
 * - Local development
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

import type { RestrictedSyntaxPluginConfig } from "../../../../../config/types";
import type {
  OxlintASTNode,
  OxlintComment,
  OxlintRuleContext,
} from "../../../types";
import type {
  createPluginMessages,
  loadPluginConfig,
} from "../../shared/config-loader";

// ============================================================
// Types
// ============================================================

/** Extended rule context with restricted-syntax options */
interface RestrictedSyntaxRuleContext extends OxlintRuleContext {
  options?: RestrictedSyntaxPluginConfig[];
  getCommentsInside?: (node: OxlintASTNode) => OxlintComment[];
  getCommentsBefore?: (node: OxlintASTNode) => OxlintComment[];
  getFilename?: () => string;
  filename?: string;
  sourceCode?: {
    getCommentsBefore?: (node: OxlintASTNode) => OxlintComment[];
    getCommentsInside?: (node: OxlintASTNode) => OxlintComment[];
  };
}

/** AST node for Identifier */
interface Identifier extends OxlintASTNode {
  type: "Identifier";
  name: string;
}

/** AST node for Literal */
interface Literal extends OxlintASTNode {
  type: "Literal";
  value: string | number | boolean | null;
  raw?: string;
}

/** AST node for Property */
interface Property extends OxlintASTNode {
  type: "Property";
  key?: OxlintASTNode;
  value?: OxlintASTNode;
  computed?: boolean;
  method?: boolean;
  shorthand?: boolean;
}

/** AST node for ParenthesizedExpression */
interface ParenthesizedExpression extends OxlintASTNode {
  type: "ParenthesizedExpression";
  expression?: OxlintASTNode;
}

/** AST node for MemberExpression */
interface MemberExpression extends OxlintASTNode {
  type: "MemberExpression";
  object?: OxlintASTNode;
  property?: OxlintASTNode;
  computed?: boolean;
}

/** AST node for CallExpression */
interface CallExpression extends OxlintASTNode {
  type: "CallExpression";
  callee?: OxlintASTNode;
}

/** AST node for TSAsExpression (`expr as Type`) */
interface TSAsExpression extends OxlintASTNode {
  type: "TSAsExpression";
  expression?: OxlintASTNode;
  typeAnnotation?: OxlintASTNode;
}

/** AST node for TSTypeReference (e.g. the `const` in `as const`) */
interface TSTypeReference extends OxlintASTNode {
  type: "TSTypeReference";
  typeName?: OxlintASTNode;
}

/** AST node for Program */
interface Program extends OxlintASTNode {
  type: "Program";
  body?: OxlintASTNode[];
}

/** AST node for ExpressionStatement */
interface ExpressionStatement extends OxlintASTNode {
  type: "ExpressionStatement";
  expression?: OxlintASTNode;
}

/** AST node for ImportDeclaration */
interface ImportDeclaration extends OxlintASTNode {
  type: "ImportDeclaration";
  source?: { value?: string | number | boolean | null };
  importKind?: "type" | "value";
  specifiers?: ImportSpecifier[];
}

/** AST node for ImportSpecifier */
interface ImportSpecifier extends OxlintASTNode {
  type: string;
  imported?: OxlintASTNode;
  local?: OxlintASTNode;
  importKind?: "type" | "value";
}

/** AST node for ExportSpecifier */
interface ExportSpecifier extends OxlintASTNode {
  type: string;
  exported?: OxlintASTNode;
  local?: OxlintASTNode;
  exportKind?: "type" | "value";
}

/** AST node for ExportNamedDeclaration */
interface ExportNamedDeclaration extends OxlintASTNode {
  type: "ExportNamedDeclaration";
  source?: { value?: string | number | boolean | null } | null;
  exportKind?: "type" | "value";
  specifiers?: ExportSpecifier[];
}

/** AST node for ExportAllDeclaration */
interface ExportAllDeclaration extends OxlintASTNode {
  type: "ExportAllDeclaration";
  source?: { value?: string | number | boolean | null } | null;
  exportKind?: "type" | "value";
}

/** AST node for ImportExpression (`import("...")`) */
interface ImportExpression extends OxlintASTNode {
  type: "ImportExpression";
  source?: OxlintASTNode;
}

/** AST node for CallExpression with arguments */
interface CallExpressionWithArgs extends OxlintASTNode {
  type: "CallExpression";
  callee?: OxlintASTNode;
  arguments?: OxlintASTNode[];
}

/** Default error messages (can be customized via config) */
interface RestrictedSyntaxMessages {
  unknownType: string;
  objectType: string;
  throwStatement: string;
  jsxInObjectLiteral: string;
  windowAccess: string;
  localStorageAccess: string;
  sessionStorageAccess: string;
  documentAccess: string;
  navigatorAccess: string;
  rawFetch: string;
  asAssertion: string;
  endpointsPageInServerEntry: string;
}

/** A single JSON-schema entry for a rule's options. */
interface RuleOptionSchema {
  type: string;
  properties?: Record<string, { type: string; items?: { type: string } }>;
}

/** The shape oxlint expects from a rule module: metadata plus a visitor factory. */
interface OxlintRule {
  meta: {
    type: string;
    docs: { description: string; category: string; recommended: boolean };
    schema: RuleOptionSchema[];
  };
  create: (
    context: RestrictedSyntaxRuleContext,
  ) => Record<string, (node: OxlintASTNode) => void>;
}

// ============================================================
// Default Configuration
// ============================================================

const DEFAULT_CONFIG: RestrictedSyntaxPluginConfig = {
  jsxAllowedProperties: [
    "content",
    "icon",
    "title",
    "label",
    "description",
    "children",
    "render",
    "fallback",
    "error",
    "loading",
    "empty",
    "header",
    "footer",
    "trigger",
    "component",
  ],
  noThrow: true,
  noUnknown: true,
  noObjectType: true,
  // Off by default here: this repo still carries thousands of `as X`
  // assertions, so a default-on ban would fail every check including the
  // checker's own tree. Trees that are clean opt in via check.config.ts
  // (`noAsAssertion: true` in the shared restricted-syntax options).
  noAsAssertion: false,
};

const DEFAULT_MESSAGES: RestrictedSyntaxMessages = {
  unknownType:
    "Replace 'unknown' with existing typed interface. align with codebase types rather than converting or recreating.",
  objectType:
    "Replace 'object' with existing typed interface. align with codebase types rather than converting or recreating.",
  throwStatement:
    "Usage of 'throw' statements is not allowed. Use proper ResponseType<T> patterns instead.",
  jsxInObjectLiteral:
    "JSX elements inside object literals are not allowed. Extract JSX to a separate function to ensure i18n rules work properly.",
  windowAccess:
    "Direct 'window' access is not allowed. Use next-vibe-ui utils/hooks: getCurrentUrl(), openUrl(), openInNewTab(), getScreenWidth(), silentPushState(), silentReplaceState(), useWindowSize() — all from 'next-vibe/ui/utils/browser' or 'next-vibe/ui/hooks/use-window-size'.",
  localStorageAccess:
    "Direct 'localStorage' access is not allowed. Use the cross-platform storage abstraction: import { storage } from 'next-vibe/ui/lib/storage' and call storage.getItem/setItem/removeItem.",
  sessionStorageAccess:
    "Direct 'sessionStorage' access is not allowed. Use the cross-platform storage abstraction: import { storage } from 'next-vibe/ui/lib/storage' and call storage.getItem/setItem/removeItem.",
  documentAccess:
    "Direct 'document' access is not allowed. Use next-vibe-ui abstractions: getCookie/setCookie/deleteCookie from 'next-vibe/ui/lib/cookies', or getReferrer() from 'next-vibe/ui/utils/browser'.",
  navigatorAccess:
    "Direct 'navigator' access is not allowed. Use getUserAgent() from 'next-vibe/ui/utils/browser', or useWindowSize() from 'next-vibe/ui/hooks/use-window-size' / useTouchDevice() from 'next-vibe/ui/hooks/use-touch-device'.",
  rawFetch:
    "Raw 'fetch()' is not allowed. To read endpoint data, use the endpoint's typed hook (it handles caching, auth, and platform routing). Only genuine external-API calls may use raw fetch — mark those with '// oxlint-disable-next-line restricted/no-raw-fetch -- external API'.",
  asAssertion:
    "'as' type assertions are not allowed. Fix the underlying type instead of asserting past the checker ('as const' is unaffected).",
  endpointsPageInServerEntry:
    "'EndpointsPage' cannot be used in a server entry file (page/layout/template without 'use client') — its endpoint props don't survive the server→client boundary. Extract a page-client.tsx with 'use client' that renders EndpointsPage, and render that component from this file (see src/_pages/tools/page.tsx + page-client.tsx).",
};

// ============================================================
// Dynamic Import for Shared Loader
// ============================================================

// Plugin config loader (lazy loaded to handle various runtime environments)
let configLoader: {
  loadPluginConfig: typeof loadPluginConfig;
  createPluginMessages: typeof createPluginMessages;
} | null = null;

let cachedConfig: RestrictedSyntaxPluginConfig | null = null;
let cachedMessages: RestrictedSyntaxMessages | null = null;

interface FallbackCheckConfig {
  oxlint?: {
    rules?: Record<string, string | [string, RestrictedSyntaxPluginConfig]>;
  };
}

interface FallbackConfigModule {
  default?: FallbackCheckConfig | (() => FallbackCheckConfig);
  oxlint?: FallbackCheckConfig["oxlint"];
}

function validateConfigLoader(mod: typeof configLoader): typeof configLoader {
  if (
    mod &&
    typeof mod === "object" &&
    typeof mod.loadPluginConfig === "function" &&
    typeof mod.createPluginMessages === "function"
  ) {
    return mod;
  }
  return null;
}

function extractFallbackConfig(
  mod: FallbackConfigModule | (() => FallbackCheckConfig) | null | undefined,
): RestrictedSyntaxPluginConfig | null {
  if (!mod) {
    return null;
  }
  const checkConfig = typeof mod === "function" ? mod : (mod.default ?? mod);
  const exported =
    typeof checkConfig === "function" ? checkConfig() : checkConfig;
  const ruleConfig =
    exported?.oxlint?.rules?.["oxlint-plugin-restricted/no-unknown"];
  if (Array.isArray(ruleConfig) && ruleConfig[1]) {
    return ruleConfig[1];
  }
  return null;
}

function isParenthesizedExpressionNode(
  node: OxlintASTNode,
): node is ParenthesizedExpression {
  return node.type === "ParenthesizedExpression";
}

function isCallExpressionNode(node: OxlintASTNode): node is CallExpression {
  return node.type === "CallExpression";
}

function isMemberExpressionNode(node: OxlintASTNode): node is MemberExpression {
  return node.type === "MemberExpression";
}

function isTSTypeReferenceNode(node: OxlintASTNode): node is TSTypeReference {
  return node.type === "TSTypeReference";
}

function isTSAsExpressionNode(node: OxlintASTNode): node is TSAsExpression {
  return node.type === "TSAsExpression";
}

function isExpressionStatementNode(
  node: OxlintASTNode,
): node is ExpressionStatement {
  return node.type === "ExpressionStatement";
}

/**
 * Load the shared config loader module
 * Uses dynamic require to handle different runtime environments
 */
function getConfigLoader(): typeof configLoader {
  if (configLoader) {
    return configLoader;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Plugin context requires sync loading
    configLoader = validateConfigLoader(require("../../shared/config-loader"));
    return configLoader;
  } catch {
    // Shared loader not available, will use fallback
    return null;
  }
}

/**
 * Load restricted-syntax config using shared loader or fallback
 */
function loadRestrictedSyntaxConfig(): RestrictedSyntaxPluginConfig {
  if (cachedConfig !== null) {
    return cachedConfig;
  }

  const loader = getConfigLoader();

  if (loader) {
    // Any of the rules works: they are configured with one shared options
    // object, so this only needs a key that still exists.
    const result = loader.loadPluginConfig(
      "oxlint-plugin-restricted/no-unknown",
      DEFAULT_CONFIG,
    );
    cachedConfig = result.config ?? DEFAULT_CONFIG;
  } else {
    // Fallback: try direct require of check.config.ts
    cachedConfig = loadConfigFallback();
  }

  return cachedConfig;
}

/**
 * Fallback config loading when shared loader is not available
 */
function loadConfigFallback(): RestrictedSyntaxPluginConfig {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Plugin fallback requires dynamic loading
    const extracted = extractFallbackConfig(
      require(`${process.cwd()}/check.config.ts`),
    );
    if (extracted) {
      return extracted;
    }
  } catch {
    // Config not available
  }

  return DEFAULT_CONFIG;
}

/**
 * Get error messages (supports customization via config)
 */
function getMessages(): RestrictedSyntaxMessages {
  if (cachedMessages !== null) {
    return cachedMessages;
  }
  cachedMessages = DEFAULT_MESSAGES;
  return cachedMessages;
}

// ============================================================
// Helper Functions
// ============================================================

/** Read the file being linted, across the context shapes oxlint has used. */
function getContextFilename(context: RestrictedSyntaxRuleContext): string {
  if (typeof context.getFilename === "function") {
    return context.getFilename();
  }
  if (typeof context.filename === "string") {
    return context.filename;
  }
  return "";
}

/**
 * Type guard to check if a node is a Property node
 */
function isProperty(node: OxlintASTNode): node is Property {
  return node.type === "Property" && typeof node.method === "boolean";
}

/**
 * Check if the current file is in an allowed path where restricted syntax is permitted
 */
function isAllowedPath(context: RestrictedSyntaxRuleContext): boolean {
  const filename = getContextFilename(context);
  if (!filename) {
    return false;
  }

  const path = filename.replaceAll("\\", "/");

  // The vibe UI browser-abstraction primitives are the canonical implementations
  // of the safe wrappers (getCookie, useWindowSize, copyToClipboard, …). They
  // legitimately touch raw window/document/navigator — that's what they wrap.
  const ALLOWED_UI_PRIMITIVES = [
    // The whole web/cli/native/tanstack primitive component library is the
    // platform-abstraction layer — it wraps raw browser/DOM APIs by design.
    "/vibe/ui/web/",
    "/vibe/ui/cli/",
    "/vibe/ui/native/",
    "/vibe/ui/tanstack/",
  ];
  return ALLOWED_UI_PRIMITIVES.some((p) => path.includes(p));
}

/**
 * Check if the node has a disable comment for this rule.
 *
 * Matches the rule's own name (e.g. "no-unknown") and the legacy combined name
 * "restricted-syntax", so directives written before the split keep working.
 */
function hasDisableComment(
  context: RestrictedSyntaxRuleContext,
  node: OxlintASTNode,
  ruleName: string,
): boolean {
  // Try to get comments from context
  const getComments =
    context.getCommentsBefore ?? context.sourceCode?.getCommentsBefore;
  if (typeof getComments !== "function") {
    // If comment API is not available, allow the node (fail open)
    return false;
  }

  try {
    const comments = getComments(node);
    if (!comments || !Array.isArray(comments)) {
      return false;
    }

    // Check if any preceding comment disables this rule (by its own name) or
    // carries a legacy combined "restricted-syntax" directive.
    for (const comment of comments) {
      if (!comment || typeof comment.value !== "string") {
        continue;
      }
      const commentText = comment.value.trim();
      if (
        (commentText.includes("eslint-disable-next-line") ||
          commentText.includes("oxlint-disable-next-line")) &&
        (commentText.includes(ruleName) ||
          commentText.includes("restricted-syntax"))
      ) {
        return true;
      }
    }
  } catch {
    // If any error occurs, don't block (fail open)
    return false;
  }

  return false;
}

/**
 * Check if a node is an ObjectProperty
 */
function isObjectProperty(prop: OxlintASTNode): prop is Property {
  return isProperty(prop);
}

/**
 * Get the JSX allowed properties Set from rule options or config file
 */
function getJsxAllowedProperties(
  context: RestrictedSyntaxRuleContext,
): Set<string> {
  // First try rule options (primary - passed via oxlint config)
  const ruleOptions = context.options?.[0];
  if (ruleOptions?.jsxAllowedProperties) {
    return new Set(ruleOptions.jsxAllowedProperties);
  }

  // Fallback to config file (for direct plugin usage)
  const config = loadRestrictedSyntaxConfig();
  if (config.jsxAllowedProperties) {
    return new Set(config.jsxAllowedProperties);
  }

  // Return empty set if no config
  return new Set();
}

/**
 * Check if a property key is in the allowlist for JSX values
 */
function isJSXAllowedKey(
  property: Property,
  jsxAllowedProperties: Set<string>,
): boolean {
  if (property.computed) {
    return false;
  }
  const key = property.key;
  if (!key) {
    return false;
  }

  let keyName: string | null = null;

  if (isIdentifierNode(key)) {
    keyName = key.name;
  } else if (isLiteralNode(key) && typeof key.value === "string") {
    keyName = key.value;
  }

  return keyName !== null && jsxAllowedProperties.has(keyName);
}

/**
 * Check if a node is a JSX element or fragment
 */
function isJSX(n: OxlintASTNode): boolean {
  return n && (n.type === "JSXElement" || n.type === "JSXFragment");
}

/**
 * Unwrap parenthesized expressions to get the inner node
 */
function unwrapParen(n: OxlintASTNode): OxlintASTNode {
  let cur = n;
  while (cur && isParenthesizedExpressionNode(cur)) {
    const expr = cur.expression;
    if (!expr) {
      break;
    }
    cur = expr;
  }
  return cur;
}

/**
 * Return true if a CallExpression is a raw global `fetch(...)` call.
 *
 * Matches bare `fetch(...)`, `window.fetch(...)`, and `globalThis.fetch(...)`.
 * Does NOT match method calls on other objects (e.g. `apiClient.fetch(...)`,
 * `sourceCode.fetch(...)`), which are sanctioned wrappers, not the global.
 */
function isRawFetchCall(node: OxlintASTNode): boolean {
  if (!isCallExpressionNode(node)) {
    return false;
  }
  const callee = node.callee;
  if (!callee) {
    return false;
  }
  // Bare `fetch(...)`
  if (isIdentifierNode(callee) && callee.name === "fetch") {
    return true;
  }
  // `window.fetch(...)` / `globalThis.fetch(...)` / `self.fetch(...)`
  if (isMemberExpressionNode(callee)) {
    if (callee.computed || !callee.object || !isIdentifierNode(callee.object)) {
      return false;
    }
    const objectName = callee.object.name;
    if (
      objectName !== "window" &&
      objectName !== "globalThis" &&
      objectName !== "self"
    ) {
      return false;
    }
    const property = callee.property;
    if (!property) {
      return false;
    }
    if (isIdentifierNode(property) && property.name === "fetch") {
      return true;
    }
    if (isLiteralNode(property) && property.value === "fetch") {
      return true;
    }
  }
  return false;
}

/** Return true for the `const` in `as const` (a widening opt-out, not a type assertion). */
function isConstAssertion(typeAnnotation: OxlintASTNode | undefined): boolean {
  if (!typeAnnotation || !isTSTypeReferenceNode(typeAnnotation)) {
    return false;
  }
  const typeName = typeAnnotation.typeName;
  return (
    typeName !== undefined &&
    isIdentifierNode(typeName) &&
    typeName.name === "const"
  );
}

// ============================================================
// Rule Factory
// ============================================================

/**
 * The options schema every rule in this plugin accepts.
 *
 * All rules are configured with one shared options object, so they must all
 * accept the whole shape — a rule that declared only its own switch would make
 * oxlint reject the shared object as having unknown properties.
 */
const SHARED_OPTIONS_SCHEMA: RuleOptionSchema[] = [
  {
    type: "object",
    properties: {
      noThrow: { type: "boolean" },
      noUnknown: { type: "boolean" },
      noObjectType: { type: "boolean" },
      noAsAssertion: { type: "boolean" },
      jsxAllowedProperties: { type: "array", items: { type: "string" } },
    },
  },
];

/** What a ban's visitors are handed. */
interface BanRuleHelpers {
  context: RestrictedSyntaxRuleContext;
  options: RestrictedSyntaxPluginConfig;
  messages: RestrictedSyntaxMessages;
  /**
   * Report `message` at `node`, unless a disable comment covers it.
   *
   * `disableAnchor` is the node whose preceding comments are read; it defaults
   * to `node` but rules that report on a child (the JSX *value* of a property)
   * anchor on the node a human would actually write the comment above.
   */
  report: (
    node: OxlintASTNode,
    message: string,
    disableAnchor?: OxlintASTNode,
  ) => void;
}

/**
 * One rule per ban, rather than one rule with many visitors.
 *
 * The rule name is the only handle anything outside the plugin has: a diagnostic
 * says `oxlint-plugin-restricted(<name>)`, and that name is what `strictRules`,
 * an `eslint-disable` comment and an oxlint severity override all key on. While
 * every ban reported as `restricted-syntax`, they could only ever be toggled
 * together — you could not scope `unknown` to the strict paths while keeping
 * `throw` repo-wide, or silence one line's `object` without silencing its
 * `throw` too.
 *
 * Each still reads its own switch (`noUnknown`/`noObjectType`/`noThrow`), so the
 * plugin config keeps working as before; this only splits *how they report*.
 */
function createBanRule(config: {
  /** Rule name — appears verbatim in the diagnostic and in `strictRules`. */
  name: string;
  description: string;
  /** Which plugin switch turns it off. */
  isEnabled: (options: RestrictedSyntaxPluginConfig) => boolean;
  /** Files this ban does not apply to at all (the abstraction layer itself). */
  isExemptFile?: (context: RestrictedSyntaxRuleContext) => boolean;
  createVisitors: (
    helpers: BanRuleHelpers,
  ) => Record<string, (node: OxlintASTNode) => void>;
}): OxlintRule {
  return {
    meta: {
      type: "problem",
      docs: {
        description: config.description,
        category: "Best Practices",
        recommended: true,
      },
      schema: SHARED_OPTIONS_SCHEMA,
    },
    create(
      context: RestrictedSyntaxRuleContext,
    ): Record<string, (node: OxlintASTNode) => void> {
      const options = context.options?.[0] ?? loadRestrictedSyntaxConfig();
      if (!config.isEnabled(options) || config.isExemptFile?.(context)) {
        // No visitors at all — cheaper than checking the same flag per node.
        return {};
      }

      const messages = getMessages();
      const report = (
        node: OxlintASTNode,
        message: string,
        disableAnchor?: OxlintASTNode,
      ): void => {
        if (hasDisableComment(context, disableAnchor ?? node, config.name)) {
          return;
        }
        context.report({ node, message });
      };

      return config.createVisitors({ context, options, messages, report });
    },
  };
}

// ============================================================
// Rules
// ============================================================

const noUnknownRule = createBanRule({
  name: "no-unknown",
  description: "Disallow the `unknown` type",
  isEnabled: (options) => options.noUnknown !== false,
  isExemptFile: isAllowedPath,
  createVisitors: ({ messages, report }) => ({
    TSUnknownKeyword: (node: OxlintASTNode): void =>
      report(node, messages.unknownType),
  }),
});

const noObjectTypeRule = createBanRule({
  name: "no-object-type",
  description: "Disallow the `object` type",
  isEnabled: (options) => options.noObjectType !== false,
  isExemptFile: isAllowedPath,
  createVisitors: ({ messages, report }) => ({
    TSObjectKeyword: (node: OxlintASTNode): void =>
      report(node, messages.objectType),
  }),
});

const noThrowRule = createBanRule({
  name: "no-throw",
  description: "Disallow `throw` statements",
  isEnabled: (options) => options.noThrow !== false,
  isExemptFile: isAllowedPath,
  createVisitors: ({ messages, report }) => ({
    ThrowStatement: (node: OxlintASTNode): void =>
      report(node, messages.throwStatement),
  }),
});

const noJsxInObjectLiteralRule = createBanRule({
  name: "no-jsx-in-object-literal",
  description:
    "Disallow JSX values in object literals outside the React-node property allowlist",
  // Always on: it has no switch of its own, the plugin being enabled is the switch.
  isEnabled: () => true,
  createVisitors: ({ context, messages, report }) => {
    const jsxAllowedProperties = getJsxAllowedProperties(context);

    return {
      Property: (node: OxlintASTNode): void => {
        // Only process ObjectProperty nodes
        if (!isObjectProperty(node)) {
          return;
        }

        // Skip properties that are allowed to have JSX values
        if (isJSXAllowedKey(node, jsxAllowedProperties)) {
          return;
        }

        const value = node.value;
        if (!value) {
          return;
        }

        // Check for direct JSX
        if (isJSX(value)) {
          report(value, messages.jsxInObjectLiteral, node);
          return;
        }

        // Check for parenthesized JSX
        if (value.type === "ParenthesizedExpression") {
          const inner = unwrapParen(value);
          if (isJSX(inner)) {
            report(inner, messages.jsxInObjectLiteral, node);
          }
        }
      },
    };
  },
});

/**
 * No raw fetch — read endpoint data through typed hooks.
 *
 * No path is auto-exempt: genuine external-API calls opt out with an explicit
 * disable comment ("you know it when you see it").
 */
const noRawFetchRule = createBanRule({
  name: "no-raw-fetch",
  description: "Disallow raw `fetch()` calls outside external-API integrations",
  isEnabled: () => true,
  createVisitors: ({ messages, report }) => ({
    CallExpression: (node: OxlintASTNode): void => {
      if (!isRawFetchCall(node)) {
        return;
      }
      report(node, messages.rawFetch);
    },
  }),
});

const noAsAssertionRule = createBanRule({
  name: "no-as-assertion",
  description: "Disallow `as` type assertions, except `as const`",
  // Default OFF (see DEFAULT_CONFIG): only reports where the config opts in.
  isEnabled: (options) => options.noAsAssertion === true,
  isExemptFile: isAllowedPath,
  createVisitors: ({ messages, report }) => ({
    TSAsExpression: (node: OxlintASTNode): void => {
      if (isTSAsExpressionNode(node) && isConstAssertion(node.typeAnnotation)) {
        return;
      }
      report(node, messages.asAssertion);
    },
  }),
});

// ============================================================
// next-vibe layout-specific rules
//
// These two key on the next-vibe UI/Next.js layout — the `next-vibe/ui/*`
// browser abstractions the messages point at, and the `EndpointsPage`
// component. A consumer that does not vendor that UI layer has nothing for
// them to point at, so they are not part of the shared rule set.
// ============================================================

/** Browser globals that must be accessed through vibe-ui abstractions */
const BROWSER_GLOBALS = new Set([
  "window",
  "localStorage",
  "sessionStorage",
  "document",
  "navigator",
]);

/**
 * Paths that ARE the browser abstraction layer — the rule does not apply here.
 * These implement the very APIs that app code should use instead.
 */
const BROWSER_IMPL_PATH_FRAGMENTS = [
  "next-vibe/ui/",
  "next-vibe/ui/tanstack/",
  // The vibe-frame embed bundle is a standalone, zero-dependency script that
  // runs on third-party pages / inside the iframe. It talks to the browser
  // directly and must NOT pull in next-vibe-ui. Only the in-frame runtime
  // files are exempt — host-side app code (VibeFrameHost, mount/) still uses
  // the abstractions.
  "vibe-frame/bridge.ts",
  "vibe-frame/inside-bridge.ts",
  "vibe-frame/embed.ts",
  "vibe-frame/embed-package.ts",
  "vibe-frame/triggers.ts",
];

/**
 * window.* properties that are universal globals — no abstraction needed.
 * window.setTimeout === setTimeout, etc.
 */
const WINDOW_UNIVERSAL_PROPS = new Set([
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "queueMicrotask",
  "fetch",
  "Promise",
  "URL",
  "URLSearchParams",
  "Blob",
  "File",
  "FormData",
  "AbortController",
  "ResizeObserver",
  "IntersectionObserver",
  "MutationObserver",
  "crypto",
  "performance",
  "matchMedia",
  "devicePixelRatio",
  "isSecureContext",
  "postMessage",
  "Audio",
  "AudioContext",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "RTCPeerConnection",
  "MediaRecorder",
  "MediaStream",
  "atob",
  "btoa",
  "getComputedStyle",
]);

/** Per-property messages for window.* access */
const WINDOW_PROPERTY_MESSAGES: Record<string, string> = {
  location:
    "Use getCurrentUrl(), assignUrl(url), reloadPage(), getCurrentOrigin(), getCurrentHostname(), getCurrentPathname(), or getCurrentSearch() from 'next-vibe/ui/utils/browser' instead of window.location.*.",
  open: "Use openInNewTab(url) from 'next-vibe/ui/utils/browser' instead of window.open().",
  history:
    "Use silentPushState(url) or silentReplaceState(url) from 'next-vibe/ui/utils/browser' instead of window.history.",
  innerWidth:
    "Use getScreenWidth() or useWindowSize() from 'next-vibe/ui/hooks/use-window-size' instead of window.innerWidth.",
  innerHeight:
    "Use useWindowSize() from 'next-vibe/ui/hooks/use-window-size' instead of window.innerHeight.",
  scrollTo:
    "Use scrollToTop() from 'next-vibe/ui/utils/browser' instead of window.scrollTo().",
  print:
    "Use triggerPrint() from 'next-vibe/ui/utils/browser' instead of window.print().",
  ontouchstart:
    "Use useTouchDevice() from 'next-vibe/ui/hooks/use-touch-device' instead of window.ontouchstart.",
  addEventListener:
    "Use addWindowListener(event, handler) from 'next-vibe/ui/utils/browser' instead of window.addEventListener().",
  removeEventListener:
    "Use the cleanup function returned by addWindowListener() from 'next-vibe/ui/utils/browser' instead of window.removeEventListener().",
};

/** Per-property messages for document.* access */
const DOCUMENT_PROPERTY_MESSAGES: Record<string, string> = {
  cookie:
    "Use getCookie/setCookie/deleteCookie/getAllCookies from 'next-vibe/ui/lib/cookies' instead of document.cookie.",
  referrer:
    "Use getReferrer() from 'next-vibe/ui/utils/browser' instead of document.referrer.",
  documentElement:
    "Use getRootCssVar/setRootCssVar/rootHasClass/addRootClass/removeRootClass/observeRootMutations/getDocumentScrollHeight from 'next-vibe/ui/utils/browser' instead of document.documentElement.",
  getElementById:
    "Use getElementById(id) from 'next-vibe/ui/utils/browser' instead of document.getElementById().",
  querySelector:
    "Use querySelector(selector) from 'next-vibe/ui/utils/browser' instead of document.querySelector().",
  querySelectorAll:
    "Use querySelector(selector) from 'next-vibe/ui/utils/browser' instead of document.querySelectorAll().",
  createElement:
    "Use downloadFile(filename, content) from 'next-vibe/ui/utils/browser' for download links, or add a specific helper if needed.",
  addEventListener:
    "Use addDocumentListener(event, handler) from 'next-vibe/ui/utils/browser' instead of document.addEventListener().",
  removeEventListener:
    "Use the cleanup function returned by addDocumentListener() from 'next-vibe/ui/utils/browser' instead of document.removeEventListener().",
  body: "Use getDocumentBody() from 'next-vibe/ui/utils/browser' instead of document.body.",
  title:
    "Set document.title via a <title> tag or metadata API instead of direct document.title access.",
};

/** Per-property messages for navigator.* access */
const NAVIGATOR_PROPERTY_MESSAGES: Record<string, string> = {
  userAgent:
    "Use getUserAgent() from 'next-vibe/ui/utils/browser' instead of navigator.userAgent.",
  maxTouchPoints:
    "Use useTouchDevice() from 'next-vibe/ui/hooks/use-touch-device' instead of navigator.maxTouchPoints.",
  clipboard:
    "Use copyToClipboard(text) from 'next-vibe/ui/utils/browser' instead of navigator.clipboard.",
  geolocation:
    "Use getGeolocation() from 'next-vibe/ui/utils/browser' instead of navigator.geolocation.",
  mediaDevices:
    "Use navigator.mediaDevices directly — no abstraction exists yet. Add one to 'next-vibe/ui/utils/browser' if needed.",
  language:
    "Use navigator.language directly — no abstraction exists yet. Add one to 'next-vibe/ui/utils/browser' if needed.",
  onLine:
    "Use navigator.onLine directly — no abstraction exists yet. Add one to 'next-vibe/ui/utils/browser' if needed.",
};

/**
 * Build a specific error message based on which global and property was accessed.
 */
function getBrowserGlobalMessage(
  globalName: string,
  propertyName: string | null,
  messages: RestrictedSyntaxMessages,
): string {
  if (propertyName) {
    let specific: string | undefined;
    if (globalName === "window") {
      specific = WINDOW_PROPERTY_MESSAGES[propertyName];
    } else if (globalName === "document") {
      specific = DOCUMENT_PROPERTY_MESSAGES[propertyName];
    } else if (globalName === "navigator") {
      specific = NAVIGATOR_PROPERTY_MESSAGES[propertyName];
    }
    if (specific) {
      return specific;
    }
  }
  if (globalName === "window") {
    return messages.windowAccess;
  }
  if (globalName === "localStorage") {
    return messages.localStorageAccess;
  }
  if (globalName === "sessionStorage") {
    return messages.sessionStorageAccess;
  }
  if (globalName === "document") {
    return messages.documentAccess;
  }
  return messages.navigatorAccess;
}

/**
 * Check if the file is part of the browser abstraction layer (exempt from this rule).
 */
function isBrowserImplFile(context: RestrictedSyntaxRuleContext): boolean {
  const filename = getContextFilename(context);
  if (!filename) {
    return false;
  }
  const normalized = filename.replaceAll("\\", "/");
  return BROWSER_IMPL_PATH_FRAGMENTS.some((fragment) =>
    normalized.includes(fragment),
  );
}

/**
 * Return browser global info if node is a MemberExpression rooted at a bare browser global.
 */
function getBrowserGlobal(node: OxlintASTNode): {
  globalName: string;
  propertyName: string | null;
} | null {
  if (!isMemberExpressionNode(node)) {
    return null;
  }
  if (!node.object || !isIdentifierNode(node.object)) {
    return null;
  }
  const globalName = node.object.name;
  if (!BROWSER_GLOBALS.has(globalName)) {
    return null;
  }
  let propertyName: string | null = null;
  if (node.property && !node.computed) {
    if (isIdentifierNode(node.property)) {
      propertyName = node.property.name;
    } else if (
      isLiteralNode(node.property) &&
      typeof node.property.value === "string"
    ) {
      propertyName = node.property.value;
    }
  }
  // Skip universal globals that are available in all environments (setTimeout, fetch, etc.)
  if (
    globalName === "window" &&
    propertyName !== null &&
    WINDOW_UNIVERSAL_PROPS.has(propertyName)
  ) {
    return null;
  }
  return { globalName, propertyName };
}

/**
 * Next.js server entry filenames — always server components unless the file
 * itself starts with a 'use client' directive.
 */
const NEXT_SERVER_ENTRY_RE = /\/(?:page|layout|template|default)\.[jt]sx$/;

/**
 * Check if the file is a Next.js server entry file (page/layout/template/default).
 */
function isNextServerEntryFile(context: RestrictedSyntaxRuleContext): boolean {
  const filename = getContextFilename(context);
  if (!filename) {
    return false;
  }
  return NEXT_SERVER_ENTRY_RE.test(filename.replaceAll("\\", "/"));
}

/**
 * Return true if a statement is a `"use client"` directive
 * (an ExpressionStatement whose expression is the string literal).
 */
function isUseClientDirective(stmt: OxlintASTNode): boolean {
  if (!isExpressionStatementNode(stmt)) {
    return false;
  }
  const expr = stmt.expression;
  return (
    expr !== undefined && isLiteralNode(expr) && expr.value === "use client"
  );
}

/**
 * Return true if an ImportDeclaration imports the EndpointsPage component
 * (as a value, not a type).
 */
function importsEndpointsPage(node: OxlintASTNode): boolean {
  if (!isImportDeclarationNode(node)) {
    return false;
  }
  if (node.importKind === "type") {
    return false;
  }
  const specifiers = node.specifiers;
  if (!specifiers || !Array.isArray(specifiers)) {
    return false;
  }
  return specifiers.some((spec) => {
    if (spec.importKind === "type") {
      return false;
    }
    const imported = spec.imported;
    if (
      imported &&
      isIdentifierNode(imported) &&
      imported.name === "EndpointsPage"
    ) {
      return true;
    }
    const local = spec.local;
    return (
      local !== undefined &&
      isIdentifierNode(local) &&
      local.name === "EndpointsPage"
    );
  });
}

const noBrowserGlobalsRule = createBanRule({
  name: "no-browser-globals",
  description:
    "Disallow direct window/document/navigator/storage access outside the UI abstraction layer",
  isEnabled: () => true,
  // Both the vibe UI primitives and the browser-abstraction implementations
  // legitimately touch the raw globals — they are what app code should use.
  isExemptFile: (context) =>
    isAllowedPath(context) || isBrowserImplFile(context),
  createVisitors: ({ messages, report }) => ({
    MemberExpression: (node: OxlintASTNode): void => {
      const result = getBrowserGlobal(node);
      if (!result) {
        return;
      }
      report(
        node,
        getBrowserGlobalMessage(
          result.globalName,
          result.propertyName,
          messages,
        ),
      );
    },
  }),
});

const noEndpointsPageInServerEntryRule = createBanRule({
  name: "no-endpoints-page-in-server-entry",
  description:
    "Disallow `EndpointsPage` in Next.js server entry files (page/layout/template without 'use client')",
  isEnabled: () => true,
  isExemptFile: (context) => !isNextServerEntryFile(context),
  createVisitors: ({ messages, report }) => {
    // The directive prologue is visited before any ImportDeclaration, so the
    // flag is always set in time.
    let hasUseClientDirective = false;

    return {
      Program: (node: OxlintASTNode): void => {
        if (!isProgramNode(node)) {
          return;
        }
        const body = node.body;
        if (!body || !Array.isArray(body)) {
          return;
        }
        for (const stmt of body) {
          if (stmt.type !== "ExpressionStatement") {
            break;
          }
          if (isUseClientDirective(stmt)) {
            hasUseClientDirective = true;
            break;
          }
        }
      },

      // Fallback for runtimes without a Program visitor: the directive's own
      // ExpressionStatement is visited before any later node in the file.
      ExpressionStatement: (node: OxlintASTNode): void => {
        if (isUseClientDirective(node)) {
          hasUseClientDirective = true;
        }
      },

      ImportDeclaration: (node: OxlintASTNode): void => {
        if (hasUseClientDirective || !importsEndpointsPage(node)) {
          return;
        }
        report(node, messages.endpointsPageInServerEntry);
      },
    };
  },
});

// ============================================================
// Server-only import boundary (no-server-only-in-client)
// ============================================================

/** Client module filenames (in addition to any file with `"use client"`). */
// widget.cli.tsx is not a client module: CLI widgets render in the terminal
// process next to the server code, so they may import server-only modules.
const CLIENT_MODULE_FILENAME_RE =
  /(?:^|\/)(?:widget\.tsx|hooks\.tsx?|[^/]+\.client\.tsx?)$/;

const RESOLVABLE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
] as const;

const JS_TO_TS_EXTENSION_MAP: Record<string, readonly string[]> = {
  ".js": [".ts", ".tsx"],
  ".jsx": [".tsx", ".ts"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
};

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "else",
  "do",
]);

interface TsconfigPathMapping {
  prefix: string;
  suffix: string;
  isWildcard: boolean;
  targets: string[];
}

interface TsconfigPathsInfo {
  rootDir: string;
  baseDir: string;
  mappings: TsconfigPathMapping[];
}

interface ParsedModuleImports {
  isUseServer: boolean;
  hasServerOnlyImport: boolean;
  valueImports: string[];
}

interface CachedModuleParse {
  mtimeMs: number;
  parsed: ParsedModuleImports;
}

interface CachedChainEntry {
  cachedAt: number;
  chain: string[] | null;
}

type JsonScalar = string | number | boolean | null;
interface JsonObject {
  [key: string]: JsonValue;
}
type JsonValue = JsonScalar | JsonValue[] | JsonObject;

const SERVER_ONLY_CACHE_TTL_MS = 1000;
const tsconfigCache = new Map<string, TsconfigPathsInfo | null>();
const fileResolutionCache = new Map<string, string | null>();
const moduleParseCache = new Map<string, CachedModuleParse>();
const serverOnlyChainCache = new Map<string, CachedChainEntry>();

/** Clear in-memory module resolution caches (used by unit tests). */
export function clearServerOnlyRuleCaches(): void {
  tsconfigCache.clear();
  fileResolutionCache.clear();
  moduleParseCache.clear();
  serverOnlyChainCache.clear();
}

function isProgramNode(node: OxlintASTNode): node is Program {
  return node.type === "Program";
}

function isImportDeclarationNode(
  node: OxlintASTNode,
): node is ImportDeclaration {
  return node.type === "ImportDeclaration";
}

function isExportNamedDeclarationNode(
  node: OxlintASTNode,
): node is ExportNamedDeclaration {
  return node.type === "ExportNamedDeclaration";
}

function isExportAllDeclarationNode(
  node: OxlintASTNode,
): node is ExportAllDeclaration {
  return node.type === "ExportAllDeclaration";
}

function isImportExpressionNode(node: OxlintASTNode): node is ImportExpression {
  return node.type === "ImportExpression";
}

function isCallExpressionWithArgsNode(
  node: OxlintASTNode,
): node is CallExpressionWithArgs {
  return node.type === "CallExpression";
}

function isIdentifierNode(node: OxlintASTNode): node is Identifier {
  return node.type === "Identifier";
}

function isLiteralNode(node: OxlintASTNode): node is Literal {
  return node.type === "Literal";
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Minimal recursive-descent JSONC parser (supports `//`, `/* * /`, trailing commas).
 * Returns `undefined` on invalid syntax instead of throwing.
 */
function parseJsonc(text: string): JsonValue | undefined {
  let pos = 0;
  const len = text.length;

  function skipWsAndComments(): void {
    while (pos < len) {
      const ch = text[pos];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        pos++;
        continue;
      }
      if (ch === "/" && text[pos + 1] === "/") {
        pos += 2;
        while (pos < len && text[pos] !== "\n") {
          pos++;
        }
        continue;
      }
      if (ch === "/" && text[pos + 1] === "*") {
        pos += 2;
        while (pos < len && !(text[pos] === "*" && text[pos + 1] === "/")) {
          pos++;
        }
        pos += 2;
        continue;
      }
      break;
    }
  }

  function parseString(): string | undefined {
    if (text[pos] !== '"') {
      return undefined;
    }
    pos++;
    let result = "";
    while (pos < len) {
      const ch = text[pos];
      if (ch === '"') {
        pos++;
        return result;
      }
      if (ch === "\\") {
        pos++;
        if (pos >= len) {
          return undefined;
        }
        const esc = text[pos];
        pos++;
        if (esc === "n") {
          result += "\n";
        } else if (esc === "r") {
          result += "\r";
        } else if (esc === "t") {
          result += "\t";
        } else if (esc === "b") {
          result += "\b";
        } else if (esc === "f") {
          result += "\f";
        } else if (esc === "u" && pos + 4 <= len) {
          const hex = text.slice(pos, pos + 4);
          const code = Number.parseInt(hex, 16);
          if (Number.isNaN(code)) {
            return undefined;
          }
          result += String.fromCharCode(code);
          pos += 4;
        } else {
          result += esc;
        }
        continue;
      }
      result += ch;
      pos++;
    }
    return undefined;
  }

  function parseObject(): JsonObject | undefined {
    pos++; // skip '{'
    const obj: JsonObject = {};
    skipWsAndComments();
    if (text[pos] === "}") {
      pos++;
      return obj;
    }
    while (pos < len) {
      skipWsAndComments();
      if (text[pos] === "}") {
        pos++;
        return obj;
      }
      const key = parseString();
      if (key === undefined) {
        return undefined;
      }
      skipWsAndComments();
      if (text[pos] !== ":") {
        return undefined;
      }
      pos++;
      const val = parseValue();
      if (val === undefined) {
        return undefined;
      }
      obj[key] = val;
      skipWsAndComments();
      if (text[pos] === ",") {
        pos++;
        continue;
      }
      if (text[pos] === "}") {
        pos++;
        return obj;
      }
      return undefined;
    }
    return undefined;
  }

  function parseArray(): JsonValue[] | undefined {
    pos++; // skip '['
    const arr: JsonValue[] = [];
    skipWsAndComments();
    if (text[pos] === "]") {
      pos++;
      return arr;
    }
    while (pos < len) {
      skipWsAndComments();
      if (text[pos] === "]") {
        pos++;
        return arr;
      }
      const val = parseValue();
      if (val === undefined) {
        return undefined;
      }
      arr.push(val);
      skipWsAndComments();
      if (text[pos] === ",") {
        pos++;
        continue;
      }
      if (text[pos] === "]") {
        pos++;
        return arr;
      }
      return undefined;
    }
    return undefined;
  }

  function parseValue(): JsonValue | undefined {
    skipWsAndComments();
    if (pos >= len) {
      return undefined;
    }
    const ch = text[pos];
    if (ch === '"') {
      return parseString();
    }
    if (ch === "{") {
      return parseObject();
    }
    if (ch === "[") {
      return parseArray();
    }
    if (text.startsWith("true", pos)) {
      pos += 4;
      return true;
    }
    if (text.startsWith("false", pos)) {
      pos += 5;
      return false;
    }
    if (text.startsWith("null", pos)) {
      pos += 4;
      return null;
    }
    const numMatch = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(pos));
    if (numMatch) {
      pos += numMatch[0].length;
      return Number(numMatch[0]);
    }
    return undefined;
  }

  return parseValue();
}

/** Check if a file path matches a client module filename convention. */
export function isClientModuleFilename(filename: string): boolean {
  if (!filename) {
    return false;
  }
  return CLIENT_MODULE_FILENAME_RE.test(filename.replaceAll("\\", "/"));
}

/** Find and parse the nearest `tsconfig.json` for a directory, caching the result. */
function findTsconfigPaths(startDir: string): TsconfigPathsInfo | null {
  const cached = tsconfigCache.get(startDir);
  if (cached !== undefined) {
    return cached;
  }

  const visited: string[] = [];
  let current = resolve(startDir);
  let found: TsconfigPathsInfo | null = null;

  while (true) {
    const existing = tsconfigCache.get(current);
    if (existing !== undefined) {
      found = existing;
      break;
    }
    visited.push(current);

    const candidate = resolve(current, "tsconfig.json");
    if (existsSync(candidate)) {
      found = parseTsconfigPaths(candidate, current);
      break;
    }

    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  for (const dir of visited) {
    tsconfigCache.set(dir, found);
  }
  return found;
}

function parseTsconfigPaths(
  tsconfigPath: string,
  rootDir: string,
): TsconfigPathsInfo | null {
  try {
    const raw = readFileSync(tsconfigPath, "utf8");
    const parsed = parseJsonc(raw);
    if (!isJsonObject(parsed)) {
      return { rootDir, baseDir: rootDir, mappings: [] };
    }
    const compilerOptions = parsed["compilerOptions"];
    if (!isJsonObject(compilerOptions)) {
      return { rootDir, baseDir: rootDir, mappings: [] };
    }

    const baseUrlVal = compilerOptions["baseUrl"];
    const baseDir =
      typeof baseUrlVal === "string" ? resolve(rootDir, baseUrlVal) : rootDir;

    const pathsVal = compilerOptions["paths"];
    const mappings: TsconfigPathMapping[] = [];

    if (isJsonObject(pathsVal)) {
      for (const [pattern, rawTargets] of Object.entries(pathsVal)) {
        if (!Array.isArray(rawTargets)) {
          continue;
        }
        const targets: string[] = [];
        for (const item of rawTargets) {
          if (typeof item === "string") {
            targets.push(item);
          }
        }
        if (targets.length === 0) {
          continue;
        }
        const starIdx = pattern.indexOf("*");
        if (starIdx === -1) {
          mappings.push({
            prefix: pattern,
            suffix: "",
            isWildcard: false,
            targets,
          });
        } else {
          mappings.push({
            prefix: pattern.slice(0, starIdx),
            suffix: pattern.slice(starIdx + 1),
            isWildcard: true,
            targets,
          });
        }
      }
    }

    // Match TypeScript path precedence: exact matches first, then longest
    // wildcard prefix (e.g. `next-vibe/ui/*` before `next-vibe/*`).
    mappings.sort((a, b) => {
      if (a.isWildcard !== b.isWildcard) {
        return a.isWildcard ? 1 : -1;
      }
      if (b.prefix.length !== a.prefix.length) {
        return b.prefix.length - a.prefix.length;
      }
      return b.suffix.length - a.suffix.length;
    });

    return { rootDir, baseDir, mappings };
  } catch {
    return null;
  }
}

function isRegularFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDirectoryPath(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function resolveFileOnDisk(candidatePath: string): string | null {
  if (isRegularFile(candidatePath)) {
    return candidatePath;
  }

  for (const [jsExt, tsExts] of Object.entries(JS_TO_TS_EXTENSION_MAP)) {
    if (candidatePath.endsWith(jsExt)) {
      const stem = candidatePath.slice(0, -jsExt.length);
      for (const tsExt of tsExts) {
        const mapped = `${stem}${tsExt}`;
        if (isRegularFile(mapped)) {
          return mapped;
        }
      }
    }
  }

  for (const ext of RESOLVABLE_EXTENSIONS) {
    const withExt = `${candidatePath}${ext}`;
    if (isRegularFile(withExt)) {
      return withExt;
    }
  }

  if (isDirectoryPath(candidatePath)) {
    for (const ext of RESOLVABLE_EXTENSIONS) {
      const indexFile = resolve(candidatePath, `index${ext}`);
      if (isRegularFile(indexFile)) {
        return indexFile;
      }
    }
  }

  return null;
}

/**
 * Resolve a relative or tsconfig-aliased import specifier from `fromFile`.
 * External bare package specifiers return `null`.
 */
export function resolveModuleSpecifier(
  specifier: string,
  fromFile: string,
): string | null {
  const fromDir = dirname(resolve(fromFile));
  const cacheKey = `${fromDir}\0${specifier}`;
  const cached = fileResolutionCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  let resolved: string | null = null;

  if (specifier.startsWith(".")) {
    resolved = resolveFileOnDisk(resolve(fromDir, specifier));
  } else {
    const tsconfig = findTsconfigPaths(fromDir);
    if (tsconfig) {
      for (const mapping of tsconfig.mappings) {
        if (!mapping.isWildcard) {
          if (specifier === mapping.prefix) {
            for (const target of mapping.targets) {
              const hit = resolveFileOnDisk(resolve(tsconfig.baseDir, target));
              if (hit) {
                resolved = hit;
                break;
              }
            }
          }
        } else if (
          specifier.startsWith(mapping.prefix) &&
          specifier.endsWith(mapping.suffix) &&
          specifier.length >= mapping.prefix.length + mapping.suffix.length
        ) {
          const matched = specifier.slice(
            mapping.prefix.length,
            specifier.length - mapping.suffix.length,
          );
          for (const target of mapping.targets) {
            const expanded = target.includes("*")
              ? target.replace("*", matched)
              : target;
            const hit = resolveFileOnDisk(resolve(tsconfig.baseDir, expanded));
            if (hit) {
              resolved = hit;
              break;
            }
          }
        }
        if (resolved) {
          break;
        }
      }
    }
  }

  fileResolutionCache.set(cacheKey, resolved);
  return resolved;
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === "_" ||
    ch === "$"
  );
}

function isIdentPart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return isIdentStart(ch) || (code >= 48 && code <= 57);
}

interface ScannedToken {
  kind: "ident" | "string" | "punct";
  value: string;
  depth: number;
}

/**
 * Lightweight, comment/string/template/regex-aware tokenizer for extracting
 * ES module imports, re-exports, directive prologues, and `require("server-only")`.
 */
function tokenizeModuleSource(source: string): ScannedToken[] {
  const tokens: ScannedToken[] = [];
  const len = source.length;
  let pos = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  const templateBraceStack: number[] = [];
  let regexAllowed = true;

  function scanQuotedString(quote: string): string | null {
    let i = pos + 1;
    let out = "";
    while (i < len) {
      const ch = source[i];
      if (ch === "\n" || ch === "\r") {
        // Unclosed quote before newline (e.g. apostrophe in JSX text): bail out
        // so we never swallow a closing brace later on the same line.
        return null;
      }
      if (ch === "\\") {
        if (i + 1 >= len) {
          return null;
        }
        const next = source[i + 1];
        if (next === "\r" && source[i + 2] === "\n") {
          i += 3;
          continue;
        }
        if (next === "\n") {
          i += 2;
          continue;
        }
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        pos = i + 1;
        return out;
      }
      out += ch;
      i++;
    }
    return null;
  }

  function scanTemplatePart(): void {
    // Assumes `source[pos]` is '`' or the '}' closing a `${...}` expression.
    pos++;
    while (pos < len) {
      const ch = source[pos];
      if (ch === "\\") {
        pos += 2;
        continue;
      }
      if (ch === "`") {
        pos++;
        regexAllowed = false;
        return;
      }
      if (ch === "$" && source[pos + 1] === "{") {
        pos += 2;
        templateBraceStack.push(braceDepth);
        braceDepth++;
        regexAllowed = true;
        return;
      }
      pos++;
    }
  }

  function tryScanRegex(): boolean {
    let i = pos + 1;
    let inCharClass = false;
    while (i < len) {
      const ch = source[i];
      if (ch === "\n" || ch === "\r") {
        return false;
      }
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "[") {
        inCharClass = true;
        i++;
        continue;
      }
      if (ch === "]") {
        inCharClass = false;
        i++;
        continue;
      }
      if (ch === "/" && !inCharClass) {
        i++;
        while (i < len && isIdentStart(source[i])) {
          i++;
        }
        pos = i;
        regexAllowed = false;
        return true;
      }
      i++;
    }
    return false;
  }

  while (pos < len) {
    const ch = source[pos];

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      pos++;
      continue;
    }

    // Comments
    if (ch === "/" && source[pos + 1] === "/") {
      pos += 2;
      while (pos < len && source[pos] !== "\n") {
        pos++;
      }
      continue;
    }
    if (ch === "/" && source[pos + 1] === "*") {
      pos += 2;
      while (pos < len && !(source[pos] === "*" && source[pos + 1] === "/")) {
        pos++;
      }
      pos += 2;
      continue;
    }

    // Regex literal (never a JSX closing tag `</...>`).
    if (ch === "/" && regexAllowed && source[pos - 1] !== "<") {
      if (tryScanRegex()) {
        continue;
      }
    }

    // Single or double-quoted string
    if (ch === '"' || ch === "'") {
      const depth = braceDepth + parenDepth + bracketDepth;
      const str = scanQuotedString(ch);
      if (str !== null) {
        tokens.push({ kind: "string", value: str, depth });
        regexAllowed = false;
        continue;
      }
      pos++;
      continue;
    }

    // Template literal
    if (ch === "`") {
      scanTemplatePart();
      continue;
    }

    // Identifier / keyword
    if (isIdentStart(ch)) {
      const start = pos;
      pos++;
      while (pos < len && isIdentPart(source[pos])) {
        pos++;
      }
      const value = source.slice(start, pos);
      const depth = braceDepth + parenDepth + bracketDepth;
      tokens.push({ kind: "ident", value, depth });
      regexAllowed = REGEX_PRECEDING_KEYWORDS.has(value);
      continue;
    }

    // Number literal
    if (ch >= "0" && ch <= "9") {
      pos++;
      while (pos < len && (isIdentPart(source[pos]) || source[pos] === ".")) {
        pos++;
      }
      regexAllowed = false;
      continue;
    }

    // Closing brace that resumes a template literal
    if (
      ch === "}" &&
      templateBraceStack.length > 0 &&
      braceDepth - 1 === templateBraceStack[templateBraceStack.length - 1]
    ) {
      templateBraceStack.pop();
      braceDepth--;
      scanTemplatePart();
      continue;
    }

    // Punctuation and nesting tracking
    const depthBefore = braceDepth + parenDepth + bracketDepth;
    if (ch === "{") {
      tokens.push({ kind: "punct", value: "{", depth: depthBefore });
      braceDepth++;
      regexAllowed = true;
      pos++;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) {
        braceDepth--;
      }
      tokens.push({
        kind: "punct",
        value: "}",
        depth: braceDepth + parenDepth + bracketDepth,
      });
      regexAllowed = true;
      pos++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "punct", value: "(", depth: depthBefore });
      parenDepth++;
      regexAllowed = true;
      pos++;
      continue;
    }
    if (ch === ")") {
      if (parenDepth > 0) {
        parenDepth--;
      }
      tokens.push({
        kind: "punct",
        value: ")",
        depth: braceDepth + parenDepth + bracketDepth,
      });
      regexAllowed = false;
      pos++;
      continue;
    }
    if (ch === "[") {
      tokens.push({ kind: "punct", value: "[", depth: depthBefore });
      bracketDepth++;
      regexAllowed = true;
      pos++;
      continue;
    }
    if (ch === "]") {
      if (bracketDepth > 0) {
        bracketDepth--;
      }
      tokens.push({
        kind: "punct",
        value: "]",
        depth: braceDepth + parenDepth + bracketDepth,
      });
      regexAllowed = false;
      pos++;
      continue;
    }

    tokens.push({ kind: "punct", value: ch, depth: depthBefore });
    regexAllowed = true;
    pos++;
  }

  return tokens;
}

/**
 * Given the tokens strictly inside `{ ... }` of an import/export clause,
 * return true iff EVERY specifier is explicitly `type`-qualified.
 *
 * Examples:
 * - `{ type Foo, type Bar as B }` -> true
 * - `{ type Foo, bar }` -> false
 * - `{ type }` -> false (imports a value literally named `type`)
 * - `{ type as T }` -> false (imports a value literally named `type`)
 * - `{ type type as T }` -> true
 */
function areAllNamedSpecifiersTypeOnly(specTokens: ScannedToken[]): boolean {
  let hasAny = false;
  let itemStart = 0;

  for (let i = 0; i <= specTokens.length; i++) {
    const isEnd = i === specTokens.length;
    const isComma =
      !isEnd && specTokens[i].kind === "punct" && specTokens[i].value === ",";
    if (!isEnd && !isComma) {
      continue;
    }
    const item = specTokens.slice(itemStart, i);
    itemStart = i + 1;
    if (item.length === 0) {
      continue;
    }
    hasAny = true;
    const first = item[0];
    const second = item[1];
    const third = item[2];
    const isTypeQualified =
      first.kind === "ident" &&
      first.value === "type" &&
      second !== undefined &&
      (second.kind === "ident" || second.kind === "string") &&
      (second.value !== "as" ||
        (third !== undefined &&
          third.kind === "ident" &&
          third.value === "as"));
    if (!isTypeQualified) {
      return false;
    }
  }

  return hasAny;
}

/**
 * Extract `"use server"`, `"server-only"`, and all non-type-only import/re-export
 * specifiers from a module's source text.
 */
export function parseModuleImportsFromSource(
  source: string,
): ParsedModuleImports {
  const tokens = tokenizeModuleSource(source);
  const len = tokens.length;

  // Directive prologue: leading top-level string literals.
  let idx = 0;
  while (
    idx < len &&
    tokens[idx].depth === 0 &&
    tokens[idx].kind === "string"
  ) {
    if (tokens[idx].value === "use server") {
      return {
        isUseServer: true,
        hasServerOnlyImport: false,
        valueImports: [],
      };
    }
    idx++;
    if (
      idx < len &&
      tokens[idx].depth === 0 &&
      tokens[idx].kind === "punct" &&
      tokens[idx].value === ";"
    ) {
      idx++;
    }
  }

  let hasServerOnlyImport = false;
  const valueImports: string[] = [];

  const recordSpecifier = (specifier: string): void => {
    if (specifier === "server-only") {
      hasServerOnlyImport = true;
    } else if (!valueImports.includes(specifier)) {
      valueImports.push(specifier);
    }
  };

  for (let i = 0; i < len; i++) {
    const tok = tokens[i];

    // Check `require("server-only")` anywhere in the file.
    if (
      tok.kind === "ident" &&
      tok.value === "require" &&
      i + 3 < len &&
      tokens[i + 1].kind === "punct" &&
      tokens[i + 1].value === "(" &&
      tokens[i + 2].kind === "string" &&
      tokens[i + 2].value === "server-only" &&
      tokens[i + 3].kind === "punct" &&
      tokens[i + 3].value === ")"
    ) {
      hasServerOnlyImport = true;
      continue;
    }

    if (tok.depth !== 0 || tok.kind !== "ident") {
      continue;
    }

    if (tok.value === "import") {
      const next = tokens[i + 1];
      if (!next) {
        continue;
      }
      // Side-effect import: `import "foo"`
      if (next.kind === "string" && next.depth === 0) {
        recordSpecifier(next.value);
        i++;
        continue;
      }
      // Skip `import.meta` and dynamic `import(...)`
      if (next.kind === "punct" && (next.value === "." || next.value === "(")) {
        continue;
      }
      // `import type ...` — unless it's `import type from "..."` or `import type, { ... } from "..."`
      if (next.kind === "ident" && next.value === "type") {
        const afterType = tokens[i + 2];
        const isDefaultNamedType =
          afterType !== undefined &&
          ((afterType.kind === "ident" && afterType.value === "from") ||
            (afterType.kind === "punct" && afterType.value === ","));
        if (!isDefaultNamedType) {
          // Type-only import: advance past `from "..."`
          let j = i + 2;
          while (
            j < len &&
            !(
              tokens[j].depth === 0 &&
              tokens[j].kind === "ident" &&
              tokens[j].value === "from"
            )
          ) {
            if (
              tokens[j].depth === 0 &&
              tokens[j].kind === "punct" &&
              tokens[j].value === ";"
            ) {
              break;
            }
            j++;
          }
          i = j;
          continue;
        }
      }

      // Parse import clause until top-level `from "<specifier>"`.
      const startsWithBrace = next.kind === "punct" && next.value === "{";
      let j = i + 1;
      let closingBraceIdx = -1;
      while (j < len) {
        if (
          tokens[j].depth === 0 &&
          tokens[j].kind === "ident" &&
          tokens[j].value === "from"
        ) {
          break;
        }
        if (
          tokens[j].depth === 0 &&
          tokens[j].kind === "punct" &&
          tokens[j].value === ";"
        ) {
          j = -1;
          break;
        }
        if (
          startsWithBrace &&
          closingBraceIdx === -1 &&
          tokens[j].depth === 0 &&
          tokens[j].kind === "punct" &&
          tokens[j].value === "}"
        ) {
          closingBraceIdx = j;
        }
        j++;
      }

      if (
        j !== -1 &&
        j + 1 < len &&
        tokens[j].kind === "ident" &&
        tokens[j].value === "from" &&
        tokens[j + 1].kind === "string"
      ) {
        const isTypeOnlyNamed =
          startsWithBrace &&
          closingBraceIdx !== -1 &&
          closingBraceIdx === j - 1 &&
          areAllNamedSpecifiersTypeOnly(tokens.slice(i + 2, closingBraceIdx));
        if (!isTypeOnlyNamed) {
          recordSpecifier(tokens[j + 1].value);
        }
        i = j + 1;
      }
      continue;
    }

    if (tok.value === "export") {
      const next = tokens[i + 1];
      if (!next) {
        continue;
      }
      // `export type ...` is always type-only
      if (next.kind === "ident" && next.value === "type") {
        continue;
      }
      // `export * from "..."` or `export * as ns from "..."`
      if (next.kind === "punct" && next.value === "*") {
        let j = i + 2;
        while (
          j < len &&
          !(
            tokens[j].depth === 0 &&
            tokens[j].kind === "ident" &&
            tokens[j].value === "from"
          )
        ) {
          if (
            tokens[j].depth === 0 &&
            tokens[j].kind === "punct" &&
            tokens[j].value === ";"
          ) {
            j = -1;
            break;
          }
          j++;
        }
        if (
          j !== -1 &&
          j + 1 < len &&
          tokens[j].kind === "ident" &&
          tokens[j].value === "from" &&
          tokens[j + 1].kind === "string"
        ) {
          recordSpecifier(tokens[j + 1].value);
          i = j + 1;
        }
        continue;
      }
      // `export { ... } from "..."`
      if (next.kind === "punct" && next.value === "{") {
        let j = i + 2;
        while (
          j < len &&
          !(
            tokens[j].depth === 0 &&
            tokens[j].kind === "punct" &&
            tokens[j].value === "}"
          )
        ) {
          j++;
        }
        if (
          j + 2 < len &&
          tokens[j].kind === "punct" &&
          tokens[j].value === "}" &&
          tokens[j + 1].kind === "ident" &&
          tokens[j + 1].value === "from" &&
          tokens[j + 2].kind === "string"
        ) {
          const isTypeOnlyNamed = areAllNamedSpecifiersTypeOnly(
            tokens.slice(i + 2, j),
          );
          if (!isTypeOnlyNamed) {
            recordSpecifier(tokens[j + 2].value);
          }
          i = j + 2;
        }
      }
    }
  }

  return { isUseServer: false, hasServerOnlyImport, valueImports };
}

function getParsedModuleImports(filePath: string): ParsedModuleImports | null {
  try {
    const stat = statSync(filePath);
    const cached = moduleParseCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return cached.parsed;
    }
    const source = readFileSync(filePath, "utf8");
    const parsed = parseModuleImportsFromSource(source);
    moduleParseCache.set(filePath, { mtimeMs: stat.mtimeMs, parsed });
    return parsed;
  } catch {
    return null;
  }
}

interface ChainSearchResult {
  chain: string[] | null;
  hitCycle: boolean;
}

function searchServerOnlyChain(
  filePath: string,
  visiting: Set<string>,
  now: number,
): ChainSearchResult {
  const cached = serverOnlyChainCache.get(filePath);
  if (cached && now - cached.cachedAt <= SERVER_ONLY_CACHE_TTL_MS) {
    return { chain: cached.chain, hitCycle: false };
  }
  if (visiting.has(filePath)) {
    return { chain: null, hitCycle: true };
  }

  const parsed = getParsedModuleImports(filePath);
  if (!parsed || parsed.isUseServer) {
    serverOnlyChainCache.set(filePath, { cachedAt: now, chain: null });
    return { chain: null, hitCycle: false };
  }
  if (parsed.hasServerOnlyImport) {
    const chain = [filePath];
    serverOnlyChainCache.set(filePath, { cachedAt: now, chain });
    return { chain, hitCycle: false };
  }

  visiting.add(filePath);
  let anyHitCycle = false;

  for (const specifier of parsed.valueImports) {
    const targetPath = resolveModuleSpecifier(specifier, filePath);
    if (!targetPath) {
      continue;
    }
    const res = searchServerOnlyChain(targetPath, visiting, now);
    if (res.chain !== null) {
      visiting.delete(filePath);
      const chain = [filePath, ...res.chain];
      serverOnlyChainCache.set(filePath, { cachedAt: now, chain });
      return { chain, hitCycle: false };
    }
    if (res.hitCycle) {
      anyHitCycle = true;
    }
  }

  visiting.delete(filePath);
  if (!anyHitCycle) {
    serverOnlyChainCache.set(filePath, { cachedAt: now, chain: null });
  }
  return { chain: null, hitCycle: anyHitCycle };
}

/**
 * Find a path of resolved files from `entryFilePath` to a module importing
 * `"server-only"`, or `null` if the module graph is client-safe.
 */
export function findServerOnlyChain(entryFilePath: string): string[] | null {
  const now = Date.now();
  const visiting = new Set<string>();
  const result = searchServerOnlyChain(entryFilePath, visiting, now);
  if (result.chain === null) {
    // Top-level search finished with empty visiting set: this node cannot reach
    // any server-only module even through cycles within its component.
    serverOnlyChainCache.set(entryFilePath, { cachedAt: now, chain: null });
  }
  return result.chain;
}

function formatDisplayPath(filePath: string, fromFile: string): string {
  const tsconfig = findTsconfigPaths(dirname(resolve(fromFile)));
  const baseRoot = tsconfig?.rootDir ?? process.cwd();
  const rel = relative(baseRoot, filePath).replaceAll("\\", "/");
  if (rel && !rel.startsWith("..")) {
    return rel;
  }
  return filePath.replaceAll("\\", "/");
}

function buildServerOnlyViolationMessage(
  specifier: string,
  chain: string[] | null,
  fromFile: string,
): string {
  if (specifier === "server-only") {
    return 'Client module cannot import "server-only". Remove this import or move server-only logic out of this client module.';
  }
  if (!chain || chain.length === 0) {
    return `Client module cannot value-import "${specifier}" because it imports "server-only". Use \`import type\` if you only need types, or move client-safe helpers/constants into a separate module without \`import "server-only"\`.`;
  }
  if (chain.length === 1) {
    const targetDisplay = formatDisplayPath(chain[0], fromFile);
    return `Client module cannot value-import "${specifier}" because it imports "server-only" (${targetDisplay}). Use \`import type\` if you only need types, or move client-safe helpers/constants into a separate module without \`import "server-only"\`.`;
  }
  const chainDisplay = chain
    .map((p) => formatDisplayPath(p, fromFile))
    .join(" -> ");
  return `Client module cannot value-import "${specifier}" because it transitively imports "server-only" (via ${chainDisplay}). Use \`import type\` if you only need types, or split client-safe exports into a separate module without \`import "server-only"\`.`;
}

function isTypeOnlyImportDeclaration(node: ImportDeclaration): boolean {
  if (node.importKind === "type") {
    return true;
  }
  const specifiers = node.specifiers;
  if (!Array.isArray(specifiers) || specifiers.length === 0) {
    // Side-effect import (`import "server-only"` / `import "./mod"`) is a value import.
    return false;
  }
  return specifiers.every((spec) => spec.importKind === "type");
}

function isTypeOnlyExportNamedDeclaration(
  node: ExportNamedDeclaration,
): boolean {
  if (node.exportKind === "type") {
    return true;
  }
  const specifiers = node.specifiers;
  if (!Array.isArray(specifiers) || specifiers.length === 0) {
    return false;
  }
  return specifiers.every((spec) => spec.exportKind === "type");
}

const noServerOnlyInClientRule = createBanRule({
  name: "no-server-only-in-client",
  description:
    'Disallow client modules from value-importing modules that import "server-only" (directly or transitively)',
  isEnabled: () => true,
  createVisitors: ({ context, report }) => {
    const filename = getContextFilename(context);
    let isClientModule = isClientModuleFilename(filename);

    const checkSpecifier = (node: OxlintASTNode, specifier: string): void => {
      if (!isClientModule || !filename) {
        return;
      }
      if (specifier === "server-only") {
        report(
          node,
          buildServerOnlyViolationMessage(specifier, null, filename),
        );
        return;
      }
      const targetPath = resolveModuleSpecifier(specifier, filename);
      if (!targetPath) {
        return;
      }
      const chain = findServerOnlyChain(targetPath);
      if (chain !== null) {
        report(
          node,
          buildServerOnlyViolationMessage(specifier, chain, filename),
        );
      }
    };

    return {
      Program: (node: OxlintASTNode): void => {
        if (isClientModule || !isProgramNode(node)) {
          return;
        }
        const body = node.body;
        if (!Array.isArray(body)) {
          return;
        }
        for (const stmt of body) {
          if (stmt.type !== "ExpressionStatement") {
            break;
          }
          if (isUseClientDirective(stmt)) {
            isClientModule = true;
            break;
          }
        }
      },

      // Fallback for runtimes without a Program visitor.
      ExpressionStatement: (node: OxlintASTNode): void => {
        if (!isClientModule && isUseClientDirective(node)) {
          isClientModule = true;
        }
      },

      ImportDeclaration: (node: OxlintASTNode): void => {
        if (!isClientModule || !isImportDeclarationNode(node)) {
          return;
        }
        if (isTypeOnlyImportDeclaration(node)) {
          return;
        }
        const src = node.source?.value;
        if (typeof src === "string") {
          checkSpecifier(node, src);
        }
      },

      ExportNamedDeclaration: (node: OxlintASTNode): void => {
        if (!isClientModule || !isExportNamedDeclarationNode(node)) {
          return;
        }
        const src = node.source?.value;
        if (typeof src !== "string") {
          return;
        }
        if (isTypeOnlyExportNamedDeclaration(node)) {
          return;
        }
        checkSpecifier(node, src);
      },

      ExportAllDeclaration: (node: OxlintASTNode): void => {
        if (!isClientModule || !isExportAllDeclarationNode(node)) {
          return;
        }
        if (node.exportKind === "type") {
          return;
        }
        const src = node.source?.value;
        if (typeof src === "string") {
          checkSpecifier(node, src);
        }
      },

      ImportExpression: (node: OxlintASTNode): void => {
        if (!isClientModule || !isImportExpressionNode(node)) {
          return;
        }
        const source = node.source;
        if (
          source &&
          isLiteralNode(source) &&
          typeof source.value === "string"
        ) {
          checkSpecifier(node, source.value);
        }
      },

      CallExpression: (node: OxlintASTNode): void => {
        if (!isClientModule || !isCallExpressionWithArgsNode(node)) {
          return;
        }
        const callee = node.callee;
        if (!callee || !isIdentifierNode(callee) || callee.name !== "require") {
          return;
        }
        const firstArg = node.arguments?.[0];
        if (
          firstArg &&
          isLiteralNode(firstArg) &&
          typeof firstArg.value === "string"
        ) {
          checkSpecifier(node, firstArg.value);
        }
      },
    };
  },
});

// ============================================================
// Plugin Export
// ============================================================

export default {
  meta: {
    name: "oxlint-plugin-restricted",
    version: "1.0.0",
  },
  rules: {
    "no-unknown": noUnknownRule,
    "no-object-type": noObjectTypeRule,
    "no-throw": noThrowRule,
    "no-jsx-in-object-literal": noJsxInObjectLiteralRule,
    "no-raw-fetch": noRawFetchRule,
    "no-as-assertion": noAsAssertionRule,
    "no-browser-globals": noBrowserGlobalsRule,
    "no-endpoints-page-in-server-entry": noEndpointsPageInServerEntryRule,
    "no-server-only-in-client": noServerOnlyInClientRule,
  },
};

// Named exports for direct access
export { DEFAULT_CONFIG as defaultConfig, DEFAULT_MESSAGES as defaultMessages };
export type { RestrictedSyntaxMessages, RestrictedSyntaxPluginConfig };
