/**
 * Oxlint Configuration Types
 */

import type { Severity } from "../../config/types";

/**
 * Oxlint AST Node Types
 * These types define the structure of AST nodes for Oxlint plugin development
 */

// Base AST Node interface
export interface OxlintASTNode {
  type: string;
  parent?: OxlintASTNode;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

// JSX-specific AST nodes
export interface JSXIdentifier extends OxlintASTNode {
  type: "JSXIdentifier" | "Identifier";
  name: string;
}

export interface JSXLiteral extends OxlintASTNode {
  type: "Literal";
  value: string | number | boolean | null;
}

export interface JSXAttribute extends OxlintASTNode {
  type: "JSXAttribute";
  name: JSXIdentifier;
  value?: JSXLiteral | OxlintASTNode;
}

export interface JSXText extends OxlintASTNode {
  type: "JSXText";
  value: string;
}

// Property node for object literals
export interface Property extends OxlintASTNode {
  type: "Property";
  key?: OxlintASTNode;
  value?: OxlintASTNode;
  computed?: boolean;
  method?: boolean;
}

// TypeScript-specific nodes
export interface TSUnknownKeyword extends OxlintASTNode {
  type: "TSUnknownKeyword";
}

export interface TSObjectKeyword extends OxlintASTNode {
  type: "TSObjectKeyword";
}

// Statement nodes
export interface ThrowStatement extends OxlintASTNode {
  type: "ThrowStatement";
  argument?: OxlintASTNode;
}

// Expression nodes
export interface ParenthesizedExpression extends OxlintASTNode {
  type: "ParenthesizedExpression";
  expression?: OxlintASTNode;
}

// Comment interface
export interface OxlintComment {
  type: "Line" | "Block";
  value: string;
}

// Rule Context for plugins
export interface OxlintRuleContext {
  report: (descriptor: { node: OxlintASTNode; message: string }) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options?: any[];
  getCommentsInside?: (node: OxlintASTNode) => OxlintComment[];
  getCommentsBefore?: (node: OxlintASTNode) => OxlintComment[];
  getFilename?: () => string;
  filename?: string;
  sourceCode?: {
    getCommentsBefore?: (node: OxlintASTNode) => OxlintComment[];
    getCommentsInside?: (node: OxlintASTNode) => OxlintComment[];
  };
}

// Type guard helpers for AST nodes
export function isProperty(node: OxlintASTNode): node is Property {
  return node.type === "Property" && typeof node.method === "boolean";
}

export interface OxlintLabel {
  span: {
    offset: number;
    length: number;
    line: number;
    column: number;
  };
  message?: string;
}

export interface OxlintConfig {
  $schema?: string;
  plugins?: string[];
  jsPlugins?: string[];
  categories?: {
    correctness?: Severity;
    suspicious?: Severity;
    pedantic?: Severity;
    style?: Severity;
    nursery?: Severity;
    restriction?: Severity;
  };
  rules?: LintConfigElement;
  settings?: {
    "jsx-a11y"?: {
      polymorphicPropName?: string | null;
      components?: Record<string, string>;
      attributes?: Record<string, string>;
    };
    next?: {
      rootDir?: string[];
    };
    react?: {
      formComponents?: string[];
      linkComponents?: string[];
    };
    jsdoc?: {
      ignorePrivate?: boolean;
      ignoreInternal?: boolean;
      ignoreReplacesDocs?: boolean;
      overrideReplacesDocs?: boolean;
      augmentsExtendsReplacesDocs?: boolean;
      implementsReplacesDocs?: boolean;
      exemptDestructuredRootsFromChecks?: boolean;
      tagNamePreference?: Record<string, string>;
    };
  };
  env?: {
    builtin?: boolean;
  };
  globals?: Record<string, "readonly" | "writable" | "off">;
}

/**
 * Prettier Configuration
 * Aligned with project formatting standards
 */
export interface PrettierConfig {
  semi: boolean;
  singleQuote: boolean;
  trailingComma: "none" | "es5" | "all";
  tabWidth: number;
  useTabs: boolean;
  printWidth: number;
  arrowParens: "avoid" | "always";
  endOfLine: "lf" | "crlf" | "cr" | "auto";
  bracketSpacing: boolean;
  jsxSingleQuote: boolean;
  jsxBracketSameLine: boolean;
  proseWrap: "always" | "never" | "preserve";
}

type LintPrimitive = string | number | boolean;

type LintConfigValue =
  | LintPrimitive
  | LintPrimitive[]
  | LintConfigObject
  | LintConfigObject[]
  | (LintPrimitive | LintConfigObject)[];

interface LintConfigObject {
  [key: string]: LintConfigValue;
}

type LintConfigElement = Record<string, LintConfigValue>;
