/* eslint-disable i18next/no-literal-string */
/**
 * Unified Check Configuration
 *
 * Single source of truth for all code quality tools:
 * - Oxlint (fast Rust linter, incl. import sorting via JS plugins)
 * - ESLint (off by default, see `skipEslint`)
 * - Prettier (code formatting)
 * - TypeScript (type checking)
 * - Testing (vitest)
 * - VSCode/Cursor integration
 */

import type {
  CheckConfig,
  EslintFlatConfigItem,
  EslintParser,
  EslintPluginLike,
} from "@next-vibe/checker/tooling/check/config/types";

// --------------------------------------------------------
// Vibe Check Defaults
// --------------------------------------------------------
const vibeCheck: CheckConfig["vibeCheck"] = {
  fix: true,
  // ESLint is off: its only rule set (simple-import-sort) runs inside oxlint as
  // a JS plugin, and typescript-eslint cannot load under TypeScript 7 (no
  // compiler API until 7.1), so ESLint would only crash on startup.
  skipEslint: true,
  skipOxlint: false,
  skipTypecheck: false,
  timeout: 3600,
  limit: 20000,
  mcpLimit: 20, // Compact limit for MCP platform
  editorUriScheme: "cursor://file/", // URI scheme for clickable file links
  // Extensive mode: when false (default), test and generated files are excluded.
  // use "vibe check --extensive" for release validation to catch issues in all files.
  extensive: false,
};

// ============================================================
// Feature Flags (local to this file, not part of CheckConfig)
// ============================================================

const features = {
  // Linting features
  react: true, // React-specific rules
  reactCompiler: true, // React compiler rules (requires react)
  accessibility: true, // jsx-a11y rules
  promise: true, // Promise best practices
  node: true, // Node.js rules
  unicorn: true, // Unicorn rules (modern JS)
  nextjs: true, // Next.js specific rules

  /**
   * The pedantic category, on top of the `rules` block below. Both are scoped by
   * `oxlint.strictPaths`, so this only decides whether the category runs at all.
   *
   * Repo-wide it produces thousands of warnings nobody reads, which is the same
   * as off but noisier. Scoped to the trees that are already clean, they keep
   * meaning something, and the list grows as more of the repo comes up to
   * standard.
   */
  pedantic: false,
  // Custom plugins
  i18n: true, // Check for untranslated strings
  jsxCapitalization: true, // Enforce capitalized JSX components
  restrictedSyntax: true, // No throw, unknown, object types
  boilerplate: true, // Enforce route.ts and i18n boilerplate patterns
  vibeBoundary: true, // Enforce src/vibe/ internal boundary (no cross-boundary imports)
  importSort: true, // simple-import-sort, run as an oxlint JS plugin
  // TypeScript
  strictTypes: true, // Strict type checking rules
} as const;

/**
 * Passed to every restricted-syntax rule. Each rule reads only its own switch,
 * but they share one options object so the plugin's config loader can find the
 * options under any of the rule names.
 */
const restrictedSyntaxOptions = {
  noThrow: true,
  noUnknown: true,
  noObjectType: true,
  jsxAllowedProperties: [
    "icon",
    "content",
    "title",
    "description",
    "children",
    "header",
    "footer",
    "element",
    "component",
    "label",
    "placeholder",
    "tooltip",
    "badge",
    "prefix",
    "suffix",
    "startAdornment",
    "endAdornment",
    "emptyState",
    "fallback",
  ],
};

// ============================================================
// Non-extensive ignore patterns (test + generated files)
// These are excluded by default; pass --extensive to include them.
// ============================================================

const nonExtensivePatterns = [
  "src/generated/**",
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/registry/generated.ts",
  "**/registry/generated.client.ts",
];
const {
  oxlintIgnores: oxlintNonExtensiveIgnores,
  eslintIgnores: eslintNonExtensiveIgnores,
} = formatIgnorePatterns(nonExtensivePatterns);

// ============================================================
// Shared Ignores (files, folders, globs - mixed)
// ============================================================

const { oxlintIgnores, eslintIgnores } = formatIgnorePatterns([
  // Directories
  "dist",
  ".dist",
  ".dist-tanstack",
  ".next",
  ".next-prod",
  ".next-rebuild",
  ".next-prod",
  ".next-old",
  ".tmp",
  "node_modules",
  ".git",
  "coverage",
  "public",
  "drizzle",
  ".vscode",
  ".vibe-guard-instance",
  ".github",
  ".claude",
  "to_migrate",
  "postgres_data",
  ".nyc_output",
  "build",
  "test-files",
  "**/test-project/**",
  "public/vibe-frame/**",
  // Files
  ".DS_Store",
  "thumbs.db",
  ".gitignore",
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  "next-env.d.ts",
  "**/fixtures/**",
  "src/generated/ai-fixtures/**",
  // Glob patterns
  "**/test-files/**",
]);

// --------------------------------------------------------
// Typecheck Configuration
// --------------------------------------------------------
const typecheck = {
  enabled: true as const,
  cachePath: ".tmp/typecheck-cache",
  ignorePatterns: oxlintIgnores,
  nonExtensiveIgnorePatterns: nonExtensivePatterns,
  // Keep a warm tsrs LSP daemon instead of cold-spawning tsrs on every check.
  // First run pays the cold-start cost; subsequent runs return in ~1-3s.
  // Daemon socket at .tmp/tsrs-lsp.sock.
  useLspDaemon: false,
};

// --------------------------------------------------------
// Oxlint Configuration
// --------------------------------------------------------
const oxlint: CheckConfig["oxlint"] = {
  enabled: true,
  typeAware: true,
  configPath: ".tmp/.oxlintrc.json",
  cachePath: ".tmp/oxlint-cache",
  lintableExtensions: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
  $schema: "./node_modules/oxlint/configuration_schema.json",
  ignorePatterns: oxlintIgnores,
  nonExtensiveIgnorePatterns: oxlintNonExtensiveIgnores,
  plugins: [
    "typescript",
    "oxc",
    ...(features.unicorn ? ["unicorn"] : []),
    ...(features.react ? ["react"] : []),
    ...(features.accessibility ? ["jsx-a11y"] : []),
    ...(features.promise ? ["promise"] : []),
    ...(features.node ? ["node"] : []),
    ...(features.nextjs ? ["nextjs"] : []),
  ],
  jsPlugins: [
    ...(features.restrictedSyntax
      ? ["next-vibe/tooling/checker/oxlint/oxlint-plugins/restricted-syntax.ts"]
      : []),
    ...(features.jsxCapitalization
      ? [
          "next-vibe/tooling/checker/oxlint/oxlint-plugins/jsx-capitalization.ts",
        ]
      : []),
    ...(features.i18n ? ["@next-vibe/checker/oxlint-plugins/i18n.js"] : []),
    ...(features.boilerplate
      ? ["next-vibe/tooling/checker/oxlint/oxlint-plugins/boilerplate.ts"]
      : []),
    ...(features.vibeBoundary
      ? ["next-vibe/tooling/checker/oxlint/oxlint-plugins/vibe-boundary.ts"]
      : []),
    // Import/export ordering. The unmodified ESLint plugin, run through
    // oxlint's ESLint-compatible JS plugin API (autofix included). oxlint's
    // own sort-imports enforces a different, incompatible order.
    ...(features.importSort ? ["eslint-plugin-simple-import-sort"] : []),
  ],
  categories: {
    correctness: "error",
    suspicious: "error",
    pedantic: features.pedantic ? "warn" : "off",
    style: "off",
  },
  rules: {
    // ── Core ESLint (always enabled) ──────────────────────────
    "no-debugger": "error",
    "no-console": "error",
    curly: "error",
    eqeqeq: "error",
    "no-undef": "off",
    "no-template-curly-in-string": "error",
    "no-unsafe-optional-chaining": "error",
    "array-callback-return": "error",
    "no-constructor-return": "error",
    "no-self-compare": "error",
    "no-shadow": "error",
    "no-unreachable-loop": "error",
    "no-unused-private-class-members": "error",
    "no-underscore-dangle": "off",
    "prefer-template": "error",
    "no-promise-executor-return": "error",

    // ── TypeScript (always enabled) ───────────────────────────
    "typescript/no-explicit-any": "error",
    "typescript/no-unused-vars": [
      "error",
      {
        vars: "all",
        args: "all",
        caughtErrors: "none",
        ignoreRestSiblings: false,
        argsIgnorePattern: "^$",
        varsIgnorePattern: "^$",
      },
    ],
    "typescript/no-inferrable-types": "error",
    "typescript/consistent-type-imports": "error",
    "typescript/no-empty-function": "error",
    "typescript/prefer-includes": "error",
    "typescript/prefer-string-starts-ends-with": "error",
    "typescript/ban-ts-comment": "error",
    // OFF on purpose: its autofix rewrites `type X = {...}` to `interface X`,
    // and interfaces have no implicit index signature, so objects typed with
    // them stop being assignable to LoggerMetadata (TS2345). Autofix and the
    // type system must agree; either form is allowed.
    "typescript/consistent-type-definitions": "off",
    "typescript/no-empty-object-type": "error",
    "typescript/no-unsafe-function-type": "error",
    "typescript/no-wrapper-object-types": "error",
    "typescript/no-duplicate-enum-values": "error",
    "typescript/no-extra-non-null-assertion": "error",
    "no-extraneous-class": "off",
    // Strict type rules (enabled via strictTypes flag)
    ...(features.strictTypes
      ? {
          "typescript/await-thenable": "error",
          "typescript/no-floating-promises": "error",
          "typescript/no-for-in-array": "error",
          "typescript/no-misused-promises": "error",
          "typescript/no-unsafe-assignment": "error",
          "typescript/no-unnecessary-type-assertion": "error",
          "typescript/explicit-function-return-type": "error",
          "typescript/restrict-template-expressions": "error",
        }
      : {}),

    // ── React (enabled via react flag) ────────────────────────
    ...(features.react
      ? {
          // Ported off eslint-plugin-react-hooks. Verified present in oxlint
          // 1.57.0 - a rule name oxlint does not know makes it abort the whole
          // config load while still reporting "0 issues", i.e. a silently
          // passing lint, so these are checked against `oxlint --rules`.
          "react/rules-of-hooks": "error",
          "react/exhaustive-deps": "error",
          "react/react-in-jsx-scope": "off",
        }
      : {}),

    // ── Accessibility (enabled via accessibility flag) ────────
    ...(features.accessibility
      ? {
          "jsx-a11y/alt-text": "error",
          "jsx-a11y/aria-props": "error",
          "jsx-a11y/aria-role": "error",
          "jsx-a11y/anchor-has-content": "error",
          "jsx-a11y/aria-proptypes": "error",
          "jsx-a11y/aria-unsupported-elements": "error",
          "jsx-a11y/click-events-have-key-events": "error",
          "jsx-a11y/heading-has-content": "error",
          "jsx-a11y/html-has-lang": "error",
          "jsx-a11y/iframe-has-title": "error",
          "jsx-a11y/img-redundant-alt": "error",
          "jsx-a11y/no-access-key": "error",
          "jsx-a11y/no-autofocus": "error",
          "jsx-a11y/no-distracting-elements": "error",
          "jsx-a11y/no-redundant-roles": "error",
          "jsx-a11y/role-has-required-aria-props": "error",
          "jsx-a11y/role-supports-aria-props": "error",
          "jsx-a11y/scope": "error",
          "jsx-a11y/tabindex-no-positive": "error",
        }
      : {}),

    // ── Promise (enabled via promise flag) ────────────────────
    ...(features.promise
      ? {
          "promise/param-names": "error",
          "promise/always-return": "error",
          "promise/catch-or-return": "error",
        }
      : {}),

    // ── Node (enabled via node flag) ──────────────────────────
    ...(features.node ? {} : {}),

    // ── Unicorn (enabled via unicorn flag) ────────────────────
    ...(features.unicorn
      ? {
          "unicorn/prefer-string-starts-ends-with": "error",
          "unicorn/no-empty-file": "error",
          "unicorn/no-unnecessary-await": "error",
          // OFF on purpose: prefer-spread autofixes `for (x of Array.from(map))`
          // to `for (x of [...map])`, which this rule then rejects, so an
          // autofix produced a gate error (r1207j). In a for-of the copy is
          // usually deliberate (the loop mutates the collection), so a spread
          // snapshot there is allowed.
          "unicorn/no-useless-spread": "off",
          "unicorn/prefer-set-size": "error",
          "unicorn/no-await-in-promise-methods": "error",
          "unicorn/no-invalid-fetch-options": "error",
          "unicorn/no-invalid-remove-event-listener": "error",
          "unicorn/no-new-array": "error",
          "unicorn/no-single-promise-in-promise-methods": "error",
          "unicorn/no-thenable": "error",
          "unicorn/no-useless-fallback-in-spread": "off",
          "unicorn/no-useless-length-check": "error",
          "unicorn/prefer-array-flat": "error",
          "unicorn/prefer-array-flat-map": "error",
          "unicorn/prefer-includes": "error",
          "unicorn/prefer-modern-dom-apis": "error",
          "unicorn/prefer-node-protocol": "error",
          "unicorn/prefer-spread": "error",
        }
      : {}),

    // ── OXC (always enabled) ──────────────────────────────────
    "oxc/no-optional-chaining": "off",
    "oxc/missing-throw": "error",
    "oxc/number-arg-out-of-range": "error",
    "oxc/only-used-in-recursion": "error",
    "oxc/bad-array-method-on-arguments": "error",
    "oxc/bad-comparison-sequence": "error",
    "oxc/const-comparisons": "error",
    "oxc/double-comparisons": "error",
    "oxc/erasing-op": "error",
    "oxc/bad-char-at-comparison": "error",
    "oxc/bad-min-max-func": "error",
    "oxc/bad-object-literal-comparison": "error",
    "oxc/bad-replace-all-arg": "error",
    "oxc/uninvoked-array-callback": "error",

    // ── Pedantic rule overrides ─────────────────────────────────
    "max-lines": "off",
    ...(features.pedantic
      ? { "max-lines-per-function": ["warn", { max: 150 }] }
      : {}),
    // Disable rules that conflict with TypeScript strict null checks
    // (.at() and .codePointAt() return T | undefined)
    "unicorn/prefer-at": "off",
    "unicorn/prefer-code-point": "off",
    "unicorn/prefer-negative-index": "off",
    // Conflicts with promise/always-return which requires returning something
    "unicorn/no-useless-undefined": "off",
    "unicorn/no-useless-switch-case": "off",
    "unicorn/no-array-callback-reference": "off",
    "unicorn/prefer-query-selector": "off",

    // ── Import sorting (enabled via importSort flag) ──────────
    ...(features.importSort
      ? {
          "simple-import-sort/imports": "error",
          "simple-import-sort/exports": "error",
        }
      : {}),

    // ── Custom JS Plugins (enabled via feature flags) ────────
    // Options defined inline, plugins read from config.oxlint.rules
    // One rule name per ban. The rule name is the only handle anything outside
    // the plugin has — it is what a diagnostic prints, what `strictRules`
    // matches, and what an `eslint-disable` silences. A single
    // `restricted-syntax` rule could only ever be toggled all-or-nothing.
    ...(features.restrictedSyntax
      ? {
          "oxlint-plugin-restricted/no-unknown": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-object-type": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-throw": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-jsx-in-object-literal": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-raw-fetch": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-browser-globals": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-endpoints-page-in-server-entry": [
            "error",
            restrictedSyntaxOptions,
          ],
          "oxlint-plugin-restricted/no-server-only-in-client": [
            "error",
            restrictedSyntaxOptions,
          ],
        }
      : {}),
    ...(features.jsxCapitalization
      ? {
          "oxlint-plugin-jsx-capitalization/jsx-capitalization": [
            "error",
            {
              excludedPaths: ["/vibe/ui/"],
              excludedFilePatterns: [
                "/email.tsx",
                ".email.tsx",
                "/test.tsx",
                ".test.tsx",
                ".spec.tsx",
                "/__tests__/",
              ],
              typographyElements: [
                "h1",
                "h2",
                "h3",
                "h4",
                "p",
                "blockquote",
                "code",
              ],
              standaloneElements: ["span", "pre"],
              svgElements: [
                "svg",
                "path",
                "circle",
                "rect",
                "line",
                "polyline",
                "polygon",
                "ellipse",
                "g",
                "text",
                "tspan",
                "defs",
                "linearGradient",
                "radialGradient",
                "stop",
                "clipPath",
                "mask",
                "pattern",
                "use",
                "symbol",
                "marker",
                "foreignObject",
              ],
              imageElements: ["img", "picture"],
              commonUiElements: [
                "div",
                "section",
                "article",
                "aside",
                "header",
                "footer",
                "main",
                "nav",
                "button",
                "input",
                "textarea",
                "select",
                "option",
                "label",
                "form",
                "fieldset",
                "legend",
                "ul",
                "ol",
                "li",
                "dl",
                "dt",
                "dd",
                "table",
                "thead",
                "tbody",
                "tfoot",
                "tr",
                "th",
                "td",
                "caption",
                "video",
                "audio",
                "source",
                "track",
                "canvas",
                "hr",
                "br",
                "iframe",
                "embed",
                "object",
                "details",
                "summary",
                "dialog",
                "menu",
                "figure",
                "figcaption",
                "time",
                "progress",
                "meter",
                "output",
                "strong",
                "em",
                "b",
                "i",
                "u",
                "s",
              ],
            },
          ],
        }
      : {}),
    ...(features.i18n
      ? {
          "oxlint-plugin-i18n/no-literal-string": [
            "error",
            {
              words: {
                exclude: [
                  String.raw`^[\[\]{}—<>•+%#@.:_*;,/()\-]+$`,
                  String.raw`^\s+$`,
                  String.raw`^\d+$`,
                  String.raw`^[^\s]+\.[^\s]+$`,
                  String.raw`\.(?:jpe?g|png|svg|webp|gif|csv|json|xml|pdf)$`,
                  String.raw`^(?:https?://|/)[^\s]*$`,
                  String.raw`^[#@]\w+$`,
                  String.raw`^[a-z]+$`,
                  String.raw`^[a-z]+(?:[A-Z][a-zA-Z0-9]*)*$`,
                  String.raw`^[^\s]+(?:-[^\s]+)+$`,
                  String.raw`^[^\s]+\/(?:[^\s]*)$`,
                  String.raw`^[A-Z]+(?:_[A-Z]+)*$`,
                  String.raw`^use (?:client|server|custom)$`,
                  String.raw`^&[a-z]+;$`,
                  String.raw`^[MmLlHhVvCcSsQqTtAaZz0-9\s,.-]+$`,
                  String.raw`^[▶◀▲▼►◄▴▾►◄✅✕✔✓🔧]+$`,
                  String.raw`^[\d\s]+(?:px|em|rem|%|vh|vw|deg|rad)?(?:\s+[\d]+)*$`,
                  String.raw`^url\([^)]+\)$`,
                  String.raw`^(?:translate|rotate|scale|matrix|skew)\([^)]+\)$`,
                  String.raw`^(?:Esc|Enter|Tab|Shift|Ctrl|Alt|Cmd|Space|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|F\d+)$`,
                  String.raw`^[A-Z0-9]{1,2}$`,
                ],
              },
              "jsx-attributes": {
                exclude: [
                  "className",
                  "*ClassName",
                  "id",
                  "data-testid",
                  "to",
                  "href",
                  "style",
                  "target",
                  "rel",
                  "type",
                  "src",
                  "viewBox",
                  "d",
                  "fill",
                  "stroke",
                  "transform",
                  "gradientTransform",
                  "gradientUnits",
                  "cn",
                  "cx",
                  "cy",
                  "r",
                  "fx",
                  "fy",
                  "offset",
                  "stopColor",
                  "stopOpacity",
                  "width",
                  "height",
                  "x",
                  "y",
                  "x1",
                  "x2",
                  "y1",
                  "y2",
                  "strokeWidth",
                  "strokeLinecap",
                  "strokeLinejoin",
                  "fillRule",
                  "clipRule",
                  "opacity",
                  "xmlns",
                  "xmlnsXlink",
                  "aria-label",
                  "aria-labelledby",
                  "aria-describedby",
                  "title",
                  "placeholder",
                  // HTML meta attributes - values are not user-facing text
                  "content",
                  "charSet",
                  "name",
                  "lang",
                ],
              },
              "object-properties": {
                exclude: [
                  "id",
                  "key",
                  "type",
                  "className",
                  "*ClassName",
                  "imageUrl",
                  "style",
                  "path",
                  "href",
                  "to",
                  "data",
                  "alg",
                  "backgroundColor",
                  "borderRadius",
                  "color",
                  "fontSize",
                  "lineHeight",
                  "padding",
                  "textDecoration",
                  "marginTop",
                  "marginBottom",
                  "margin",
                  "value",
                  "email",
                  "displayName",
                ],
              },
            },
          ],
        }
      : {}),
    ...(features.boilerplate
      ? {
          "oxlint-plugin-boilerplate/route-pattern": ["error"],
          "oxlint-plugin-boilerplate/i18n-pattern": ["error"],
        }
      : {}),
    ...(features.vibeBoundary
      ? {
          "oxlint-plugin-vibe-boundary/vibe-internal-boundary": ["error"],
        }
      : {}),

    // ── Next.js (enabled via nextjs flag) ─────────────────────
    ...(features.nextjs
      ? {
          "nextjs/google-font-display": "error",
          "nextjs/google-font-preconnect": "error",
          "nextjs/inline-script-id": "error",
          "nextjs/next-script-for-ga": "error",
          "nextjs/no-assign-module-variable": "error",
          "nextjs/no-before-interactive-script-outside-document": "error",
          "nextjs/no-css-tags": "error",
          "nextjs/no-document-import-in-page": "error",
          "nextjs/no-duplicate-head": "error",
          "nextjs/no-head-element": "error",
          "nextjs/no-head-import-in-document": "error",
          "nextjs/no-html-link-for-pages": "off",
          "nextjs/no-img-element": "warn",
          "nextjs/no-page-custom-font": "error",
          "nextjs/no-script-component-in-head": "error",
          "nextjs/no-styled-jsx-in-document": "error",
          "nextjs/no-sync-scripts": "error",
          "nextjs/no-title-in-document-head": "error",
          "nextjs/no-typos": "error",
          "nextjs/no-unwanted-polyfillio": "error",
        }
      : {}),
  },
  settings: {
    "jsx-a11y": {
      polymorphicPropName: null,
      components: {},
      attributes: {},
    },
    next: { rootDir: ["."] },
    react: { formComponents: [], linkComponents: [] },
    jsdoc: {
      ignorePrivate: false,
      ignoreInternal: false,
      ignoreReplacesDocs: true,
      overrideReplacesDocs: true,
      augmentsExtendsReplacesDocs: false,
      implementsReplacesDocs: false,
      exemptDestructuredRootsFromChecks: false,
      tagNamePreference: {},
    },
  },
  env: { builtin: true },
  globals: {
    React: "readonly",
    JSX: "readonly",
    NodeJS: "readonly",
    __dirname: "readonly",
    __filename: "readonly",
    process: "readonly",
    global: "readonly",
  },
  overrides: [
    {
      // CommonJS imports and unannotated JavaScript callbacks supply untyped values.
      files: ["**/*.cjs", "**/*.mjs"],
      rules: { "typescript/no-unsafe-assignment": "off" },
    },
    {
      // The smoke result starts with null and receives strings from Playwright.
      files: ["**/ha/edge-smoke/edge-smoke.mjs"],
      rules: { "typescript/restrict-template-expressions": "off" },
    },
    {
      // vibe ui platform wrappers legitimately use native HTML elements
      // (head, audio, video, html) that Next.js/a11y rules disallow in app code.
      files: ["**/vibe/ui/**"],
      rules: {
        "nextjs/no-head-element": "off",
        "jsx-a11y/prefer-tag-over-role": "off",
        "jsx-a11y/control-has-associated-label": "off",
        "jsx-a11y/no-noninteractive-element-interactions": "off",
        "jsx-a11y/interactive-supports-focus": "off",
        "react/no-unstable-nested-components": "off",
      },
    },
    {
      // Brand/icon component names and alt text are identifiers, not UI copy.
      files: ["**/vibe/ui/**/icons/**"],
      rules: {
        "oxlint-plugin-i18n/no-literal-string": "off",
      },
    },
  ],
};

// --------------------------------------------------------
// Prettier Configuration
// --------------------------------------------------------
const prettier: CheckConfig["prettier"] = {
  enabled: true,
  configPath: ".tmp/.oxfmtrc.json",
  ignoreFilePath: ".tmp/.prettierignore",
  semi: true,
  singleQuote: false,
  trailingComma: "all",
  tabWidth: 2,
  useTabs: false,
  printWidth: 80,
  arrowParens: "always",
  endOfLine: "lf",
  bracketSpacing: true,
  jsxSingleQuote: false,
  jsxBracketSameLine: false,
  proseWrap: "preserve",
};

// --------------------------------------------------------
// Testing Configuration
// --------------------------------------------------------
const testing: CheckConfig["testing"] = {
  enabled: true,
  command: "bun test",
  timeout: 300_000,
  include: ["**/*.test.ts", "**/*.test.tsx", "**/*.spec.ts", "**/*.spec.tsx"],
  exclude: [...oxlintIgnores],
  coverage: {
    enabled: false,
    provider: "v8",
    thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
  },
};

// --------------------------------------------------------
// VSCode Integration
// --------------------------------------------------------
const vscode: CheckConfig["vscode"] = {
  enabled: true,
  autoGenerateSettings: true,
  settingsPath: "./.vscode/settings.json",
  settings: {
    oxc: {
      enable: true,
      lintRun: "onType",
      configPath: ".tmp/.oxlintrc.json",
      fmtConfigPath: ".tmp/.oxfmtrc.json",
      fmtExperimental: true,
      typeAware: true,
      traceServer: "verbose",
    },
    editor: {
      formatOnSave: true,
      defaultFormatter: "oxc.oxc-vscode",
      codeActionsOnSave: {
        "source.fixAll.eslint": "explicit",
        "source.organizeImports": "explicit",
      },
    },
    typescript: {
      validateEnable: true,
      suggestAutoImports: true,
      preferTypeOnlyAutoImports: true,
      useTsgo: typecheck.enabled,
    },
    files: { eol: "\n" },
    search: {
      exclude: {
        "**/node_modules": true,
        "**/tsconfig.tsbuildinfo": true,
        "**/*.tmp": true,
        "**/*.next": true,
      },
    },
  },
};

// ============================================================
// ESLint FlatConfig Cache (lazy-loaded on first access)
// ============================================================
let cachedEslintFlatConfig: EslintFlatConfigItem[] | null = null;

const config = (): CheckConfig => {
  // --------------------------------------------------------
  // ESLint Configuration (for rules oxlint doesn't support)
  // --------------------------------------------------------
  const eslint: CheckConfig["eslint"] = {
    enabled: !vibeCheck.skipEslint,
    configPath: ".tmp/eslint.config.mjs",
    cachePath: ".tmp/eslint-cache",
    lintableExtensions: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
    ignores: oxlintIgnores,
    nonExtensiveIgnorePatterns: eslintNonExtensiveIgnores,
    // Build flatConfig with plugins (called from eslint.config.mjs which loads plugins)
    buildFlatConfig(
      reactCompilerPlugin: EslintPluginLike,
      reactHooksPlugin: EslintPluginLike,
      simpleImportSortPlugin: EslintPluginLike,
      tseslint: { parser: EslintParser },
    ): EslintFlatConfigItem[] {
      if (cachedEslintFlatConfig) {
        return cachedEslintFlatConfig;
      }

      cachedEslintFlatConfig = [
        { ignores: eslintIgnores },
        {
          files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
              ecmaVersion: "latest",
              sourceType: "module",
              ecmaFeatures: { jsx: true },
            },
          },
          linterOptions: { reportUnusedDisableDirectives: "off" },
          plugins: {
            "simple-import-sort": simpleImportSortPlugin,
            ...(features.react ? { "react-hooks": reactHooksPlugin } : {}),
            ...(features.reactCompiler
              ? { "react-compiler": reactCompilerPlugin }
              : {}),
            // Stubs for oxlint rules
            i18next: createEslintStub(["no-literal-string"]),
            "oxlint-plugin-restricted": createEslintStub(["restricted-syntax"]),
            "oxlint-plugin-jsx-capitalization": createEslintStub([
              "jsx-capitalization",
            ]),
            "oxlint-plugin-i18n": createEslintStub(["no-literal-string"]),
            "oxlint-plugin-boilerplate": createEslintStub([
              "route-pattern",
              "i18n-pattern",
            ]),
            "oxlint-plugin-vibe-boundary": createEslintStub([
              "vibe-internal-boundary",
            ]),
            "@typescript-eslint": createEslintStub([
              "no-explicit-any",
              "no-unused-vars",
              "no-empty-function",
              "no-empty-object-type",
              "no-floating-promises",
              "require-await",
              "only-throw-error",
              "no-unsafe-assignment",
              "triple-slash-reference",
              "consistent-type-definitions",
              "no-require-imports",
              "no-unsafe-function-type",
              "explicit-function-return-type",
              "no-namespace",
              "no-unsafe-enum-comparison",
              "consistent-type-imports",
              "no-unnecessary-condition",
              "no-base-to-string",
              "no-unsafe-member-access",
              "no-implied-eval",
            ]),
            "typescript-eslint": createEslintStub([
              "no-explicit-any",
              "no-unused-vars",
            ]),
            typescript: createEslintStub([
              "consistent-type-definitions",
              "no-unused-vars",
              "no-explicit-any",
              "no-inferrable-types",
              "consistent-type-imports",
              "no-empty-function",
              "no-empty-object-type",
              "no-unsafe-function-type",
              "no-wrapper-object-types",
              "ban-ts-comment",
              "no-duplicate-enum-values",
              "no-extra-non-null-assertion",
              "await-thenable",
              "no-floating-promises",
              "no-for-in-array",
              "no-misused-promises",
              "no-unsafe-assignment",
              "no-unnecessary-type-assertion",
              "explicit-function-return-type",
              "restrict-template-expressions",
              "prefer-includes",
              "prefer-string-starts-ends-with",
            ]),
            "eslint-plugin-unicorn": createEslintStub([
              "require-module-specifiers",
            ]),
            prettier: createEslintStub(["prettier"]),
            "eslint-plugin-promise": createEslintStub(["no-multiple-resolved"]),
            "eslint-plugin-next": createEslintStub([
              "no-html-link-for-pages",
              "no-img-element",
              "no-assign-module-variable",
            ]),
            "@next/next": createEslintStub(["no-img-element"]),
            eslint: createEslintStub(["no-template-curly-in-string"]),
            "jsx-a11y": createEslintStub(["prefer-tag-over-role"]),
            oxc: createEslintStub(["only-used-in-recursion"]),
            "eslint-plugin-import": createEslintStub(["no-named-as-default"]),
            i18n: createEslintStub(["no-literal-string"]),
          },
          rules: {
            // No active rules: simple-import-sort runs inside oxlint (see the
            // oxlint jsPlugins). Plugins stay registered so existing
            // `eslint-disable` comments resolve if ESLint is switched back on.
            "no-unused-vars": "off",
            "no-console": "off",
            "no-template-curly-in-string": "off",
            "no-control-regex": "off",
            "prefer-template": "off",
          },
        },
        {
          files: ["**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"],
          linterOptions: { reportUnusedDisableDirectives: "off" },
          plugins: {
            "simple-import-sort": simpleImportSortPlugin,
            ...(features.react ? { "react-hooks": reactHooksPlugin } : {}),
            i18next: createEslintStub(["no-literal-string"]),
            "oxlint-plugin-restricted": createEslintStub(["restricted-syntax"]),
            "oxlint-plugin-boilerplate": createEslintStub([
              "route-pattern",
              "i18n-pattern",
            ]),
            "oxlint-plugin-vibe-boundary": createEslintStub([
              "vibe-internal-boundary",
            ]),
            "@typescript-eslint": createEslintStub([
              "no-explicit-any",
              "no-unused-vars",
            ]),
            "eslint-plugin-unicorn": createEslintStub([
              "require-module-specifiers",
            ]),
            prettier: createEslintStub(["prettier"]),
            "eslint-plugin-promise": createEslintStub(["no-multiple-resolved"]),
            "eslint-plugin-next": createEslintStub([
              "no-html-link-for-pages",
              "no-img-element",
              "no-assign-module-variable",
            ]),
            "@next/next": createEslintStub(["no-img-element"]),
            eslint: createEslintStub(["no-template-curly-in-string"]),
            "jsx-a11y": createEslintStub(["prefer-tag-over-role"]),
            oxc: createEslintStub(["only-used-in-recursion"]),
            "eslint-plugin-import": createEslintStub(["no-named-as-default"]),
            i18n: createEslintStub(["no-literal-string"]),
          },
          rules: {
            "no-unused-vars": "off",
            "no-console": "off",
            "no-template-curly-in-string": "off",
            "no-control-regex": "off",
            "prefer-template": "off",
          },
        },
      ];

      return cachedEslintFlatConfig;
    },
  };

  return {
    vibeCheck,
    oxlint,
    prettier,
    eslint,
    typecheck,
    testing,
    vscode,
  };
};

/** ESLint stub plugin for rules handled by oxlint */
interface EslintStubPlugin {
  rules: Record<
    string,
    {
      create: () => Record<string, never>;
      meta: { docs: { description: string } };
    }
  >;
}

/** Format result for ignore patterns */
interface IgnoreFormats {
  oxlintIgnores: string[];
  eslintIgnores: string[];
}

/**
 * Creates stub ESLint plugin for rules handled by oxlint.
 *
 * This allows ESLint disable comments (e.g., `// eslint-disable-next-line rule-name`)
 * to work without errors, even though the actual linting is done by oxlint.
 *
 * @param rules - Array of rule names to stub
 * @returns ESLint plugin with no-op rules
 *
 * @example
 * ```typescript
 * const tsStub = createEslintStub(["no-explicit-any", "no-unused-vars"]);
 * // Use in ESLint config:
 * plugins: { "@typescript-eslint": tsStub }
 * ```
 */
export function createEslintStub(rules: string[]): EslintStubPlugin {
  return {
    rules: Object.fromEntries(
      rules.map((rule) => [
        rule,
        {
          create: (): Record<string, never> => ({}),
          meta: { docs: { description: "Stub - handled by oxlint" } },
        },
      ]),
    ),
  };
}

/**
 * Converts an array of ignore patterns to both oxlint and ESLint formats.
 *
 * Oxlint accepts mixed patterns (directories, files, globs) directly.
 * ESLint flat config requires glob patterns with proper prefixes/suffixes.
 *
 * Pattern conversion rules for ESLint:
 * - Glob patterns (contain `*`): kept as-is
 * - Files with extensions (contain `.` but don't start with `.`): wrapped as `** /filename`
 * - Directories and dotfiles/dotdirs: wrapped as `** /name/**`
 *
 * @param patterns - Array of ignore patterns (directories, files, or globs)
 * @returns Object with patterns formatted for oxlint and eslint
 *
 * @example
 * ```typescript
 * const { oxlintIgnores, eslintIgnores } = formatIgnorePatterns([
 *   "dist",           // Directory
 *   ".next",          // Dotdir
 *   ".env",           // Dotfile
 *   "file.min.js",    // File
 *   "** /test/**",    // Glob (already formatted)
 * ]);
 *
 * // oxlintIgnores = ["dist", ".next", ".env", "file.min.js", "** /test/**"]
 * // eslintIgnores = ["** /dist/**", "** /.next/**", "** /.env/**", "** /file.min.js", "** /test/**"]
 * ```
 */
export function formatIgnorePatterns(patterns: string[]): IgnoreFormats {
  const eslintPatterns = patterns.map((pattern) => {
    // Already a glob pattern or regex - keep as-is
    if (
      pattern.includes("*") ||
      pattern.includes("$") ||
      pattern.includes("^") ||
      pattern.includes("\\")
    ) {
      return pattern;
    }
    // File with extension (but not dotfile) - wrap with **/ prefix only
    if (pattern.includes(".") && !pattern.startsWith(".")) {
      return `**/${pattern}`;
    }
    // Directory or dotfile/dotdir - wrap with **/ prefix and /** suffix
    return `**/${pattern}/**`;
  });

  return {
    oxlintIgnores: patterns,
    eslintIgnores: eslintPatterns,
  };
}

export default config;
