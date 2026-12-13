import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { Glob } from "bun";
import { describe, expect, it } from "bun:test";

import {
  localeDomainOf,
  transformServerLocaleSource,
} from "./server-locale-loader.cjs";

const SCOPE_GLOB = new Glob("src/**/en/index.ts");

interface WebpackCompilerStats {
  hasErrors: () => boolean;
  toJson: () => { errors?: Array<{ message?: string }> };
}

interface WebpackCompiler {
  run: (
    cb: (err: Error | null | undefined, stats?: WebpackCompilerStats) => void,
  ) => void;
  close: (cb: (closeErr?: Error | null) => void) => void;
}

interface WebpackConfig {
  mode: "production";
  target: "node";
  experiments?: { layers: boolean };
  context: string;
  entry:
    | string
    | Record<
        string,
        { import: string; layer: string; runtime: string }
      >;
  output: {
    path: string;
    filename: string;
    chunkFilename: string;
    library: { type: "commonjs2" };
  };
  resolve: {
    extensions: string[];
  };
  optimization: {
    usedExports: boolean;
    mangleExports: "deterministic";
    minimize: boolean;
    splitChunks?: {
      chunks: "async";
      minSize: number;
      cacheGroups: {
        sharedLocale: {
          test: RegExp;
          name: string;
          chunks: "async";
          minChunks: number;
          minSize: number;
          priority: number;
        };
      };
    };
  };
  module: {
    rules: Array<{
      test: RegExp;
      enforce: "pre";
      loader: string;
    }>;
  };
}

interface NextWebpackModule {
  webpack: (config: WebpackConfig) => WebpackCompiler;
}

const nextWebpack: NextWebpackModule = createRequire(import.meta.url)(
  "next/dist/compiled/webpack/webpack",
);

describe("server-locale-loader", () => {
  it("groups scope paths by domain for bounded async chunk counts", () => {
    expect(localeDomainOf("/repo/src/leads/i18n/index.ts")).toBe("leads");
    expect(localeDomainOf("/repo/src/vibe/agent/chat/i18n/index.ts")).toBe(
      "vibe-agent",
    );
    expect(localeDomainOf("/repo/src/_pages/story/i18n/index.ts")).toBe(
      "pages-story",
    );
    expect(localeDomainOf("/repo/src/_pages/layout-i18n/index.ts")).toBe(
      "pages-layout",
    );
    expect(localeDomainOf("/repo/src/_pages/i18n/index.ts")).toBe(
      "pages-layout",
    );
    expect(localeDomainOf("C:\\repo\\src\\payment\\i18n\\index.ts")).toBe(
      "payment",
    );
  });

  it("rewrites lazy non-English requires into grouped server async chunks with sync weak resolution", () => {
    const source = [
      'import { translations as enTranslations } from "./en";',
      "export const scopedTranslation = createScopedTranslation({",
      "  en: enTranslations,",
      '  de: () => require("./de").translations,',
      '  hi: () => require("./hi").translations,',
      "});",
    ].join("\n");

    const out = transformServerLocaleSource(
      source,
      "/repo/src/_pages/story/i18n/index.ts",
    );

    expect(out).not.toContain('require("./de")');
    expect(out).not.toContain('require("./hi")');
    expect(out).toContain(
      'import(/* webpackChunkName: "vibe-i18n-pages-story-de" */ "./de")',
    );
    expect(out).toContain(
      'import(/* webpackChunkName: "vibe-i18n-pages-story-hi" */ "./hi")',
    );
    expect(out).toContain(
      '__webpack_require__(require.resolveWeak("./de")).translations',
    );
    expect(out).toContain(
      '__webpack_require__(require.resolveWeak("./hi")).translations',
    );
  });

  it("leaves files without lazy non-English requires untouched", () => {
    const source = 'export const x = require("./other").value;';
    expect(
      transformServerLocaleSource(source, "/repo/src/leads/i18n/index.ts"),
    ).toBe(source);
  });

  it("covers every i18n scope in the repo", () => {
    const missed: string[] = [];
    let scopes = 0;
    for (const english of SCOPE_GLOB.scanSync({ cwd: process.cwd() })) {
      const file = join(dirname(dirname(english)), "index.ts");
      if (file.includes("/generated/")) {
        continue;
      }
      const source = readFileSync(file, "utf8");
      if (!/require\(["'][^"']+\/(de|pl)["']\)/.test(source)) {
        continue;
      }
      scopes++;
      if (transformServerLocaleSource(source, file).includes('require("')) {
        missed.push(file);
      }
    }
    expect(scopes).toBeGreaterThan(100);
    expect(missed).toEqual([]);
  });

  it("keeps non-English translations out of initial server bundles and resolves multi-chunk locales synchronously in Node.js", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "vibe-server-locale-loader-"));
    try {
      const storyScopeDir = join(workDir, "src/_pages/story/i18n");
      const leadsScopeDir = join(workDir, "src/leads/i18n");
      const sharedDir = join(workDir, "src/shared-de");
      const outDir = join(workDir, "dist");

      mkdirSync(join(storyScopeDir, "en"), { recursive: true });
      mkdirSync(join(storyScopeDir, "de"), { recursive: true });
      mkdirSync(join(storyScopeDir, "hi"), { recursive: true });
      mkdirSync(join(leadsScopeDir, "en"), { recursive: true });
      mkdirSync(join(leadsScopeDir, "de"), { recursive: true });
      mkdirSync(sharedDir, { recursive: true });

      writeFileSync(
        join(sharedDir, "index.ts"),
        'export const sharedWord = "Welt";\n',
      );
      writeFileSync(
        join(storyScopeDir, "en/index.ts"),
        'export const translations = { greeting: "Hello English" };\n',
      );
      writeFileSync(
        join(storyScopeDir, "de/index.ts"),
        'import { sharedWord } from "../../../../shared-de";\nexport const translations = { greeting: `Hallo ${sharedWord}` };\n',
      );
      writeFileSync(
        join(storyScopeDir, "hi/index.ts"),
        'export const translations = { greeting: "नमस्ते दुनिया" };\n',
      );
      writeFileSync(
        join(storyScopeDir, "index.ts"),
        [
          'import { translations as enTranslations } from "./en";',
          "export const storyScopes = {",
          "  en: () => enTranslations,",
          '  de: () => require("./de").translations,',
          '  hi: () => require("./hi").translations,',
          "};",
        ].join("\n"),
      );

      writeFileSync(
        join(leadsScopeDir, "en/index.ts"),
        'export const translations = { title: "Leads" };\n',
      );
      writeFileSync(
        join(leadsScopeDir, "de/index.ts"),
        'import { sharedWord } from "../../../shared-de";\nexport const translations = { title: `Kontakte ${sharedWord}` };\n',
      );
      writeFileSync(
        join(leadsScopeDir, "index.ts"),
        [
          'import { translations as enTranslations } from "./en";',
          "export const leadsScopes = {",
          "  en: () => enTranslations,",
          '  de: () => require("./de").translations,',
          "};",
        ].join("\n"),
      );

      writeFileSync(
        join(workDir, "src/entry.js"),
        [
          'import { storyScopes } from "./_pages/story/i18n/index.ts";',
          'import { leadsScopes } from "./leads/i18n/index.ts";',
          "export function getStory(lang) { return storyScopes[lang]().greeting; }",
          "export function getLeads(lang) { return leadsScopes[lang]().title; }",
        ].join("\n"),
      );

      const loaderPath = join(import.meta.dir, "server-locale-loader.cjs");

      await new Promise<void>((resolvePromise, rejectPromise) => {
        const compiler = nextWebpack.webpack({
          mode: "production",
          target: "node",
          context: workDir,
          entry: "./src/entry.js",
          output: {
            path: outDir,
            filename: "entry.js",
            chunkFilename: "chunks/[name].js",
            library: { type: "commonjs2" },
          },
          resolve: {
            extensions: [".ts", ".js"],
          },
          optimization: {
            usedExports: true,
            mangleExports: "deterministic",
            minimize: false,
            splitChunks: {
              chunks: "async",
              minSize: 0,
              cacheGroups: {
                sharedLocale: {
                  test: /shared-de/,
                  name: "shared-de-chunk",
                  chunks: "async",
                  minChunks: 2,
                  minSize: 0,
                  priority: 20,
                },
              },
            },
          },
          module: {
            rules: [
              {
                test: /[\\/]i18n[\\/]index\.ts$/,
                enforce: "pre",
                loader: loaderPath,
              },
            ],
          },
        });
        compiler.run((err, stats) => {
          compiler.close(() => {
            if (err) {
              rejectPromise(err);
              return;
            }
            if (stats?.hasErrors()) {
              rejectPromise(
                new Error(
                  (stats.toJson().errors ?? [])
                    .map((item) => item.message ?? "webpack error")
                    .join("\n"),
                ),
              );
              return;
            }
            resolvePromise();
          });
        });
      });

      const entryCode = readFileSync(join(outDir, "entry.js"), "utf8");
      expect(entryCode).toContain("Hello English");
      expect(entryCode).toContain("Leads");
      expect(entryCode).not.toContain("Hallo");
      expect(entryCode).not.toContain("नमस्ते");
      expect(entryCode).not.toContain("Kontakte");

      // Multi-chunk split: shared-de is in its own async chunk alongside domain chunks.
      expect(
        readFileSync(join(outDir, "chunks/shared-de-chunk.js"), "utf8"),
      ).toContain("Welt");
      expect(
        readFileSync(
          join(outDir, "chunks/vibe-i18n-pages-story-de.js"),
          "utf8",
        ),
      ).toContain("Hallo");
      expect(
        readFileSync(
          join(outDir, "chunks/vibe-i18n-pages-story-hi.js"),
          "utf8",
        ),
      ).toContain("नमस्ते");
      expect(
        readFileSync(join(outDir, "chunks/vibe-i18n-leads-de.js"), "utf8"),
      ).toContain("Kontakte");

      // Verify in real Node.js that English loads zero locale chunks from disk,
      // and non-English locales resolve synchronously across multiple chunks.
      const verifyScript = [
        'const Module = require("node:module");',
        "const loadedChunks = [];",
        "const origLoad = Module._load;",
        "Module._load = function (request, parent, isMain) {",
        '  if (typeof request === "string" && request.includes("chunks/")) {',
        "    loadedChunks.push(request);",
        "  }",
        "  return origLoad.apply(this, arguments);",
        "};",
        `const mod = require(${JSON.stringify(join(outDir, "entry.js"))});`,
        'const enResult = [mod.getStory("en"), mod.getLeads("en")];',
        "const afterEn = [...loadedChunks];",
        'const deResult = mod.getStory("de");',
        "const afterStoryDe = [...loadedChunks];",
        'const hiResult = mod.getStory("hi");',
        'const leadsDeResult = mod.getLeads("de");',
        'const deRepeat = mod.getStory("de");',
        "console.log(JSON.stringify({ enResult, afterEn, deResult, afterStoryDe, hiResult, leadsDeResult, deRepeat }));",
      ].join("\n");

      const output = execFileSync("node", ["-e", verifyScript], {
        encoding: "utf8",
      });
      const parsed: {
        enResult: string[];
        afterEn: string[];
        deResult: string;
        afterStoryDe: string[];
        hiResult: string;
        leadsDeResult: string;
        deRepeat: string;
      } = JSON.parse(output);

      expect(parsed.enResult).toEqual(["Hello English", "Leads"]);
      // ZERO non-English chunks touched on English boot!
      expect(parsed.afterEn).toEqual([]);
      // German Story synchronously loads BOTH shared-de-chunk and vibe-i18n-pages-story-de,
      // without loading leads-de or story-hi!
      expect(parsed.deResult).toBe("Hallo Welt");
      expect(parsed.afterStoryDe.some((c) => c.includes("shared-de-chunk"))).toBe(
        true,
      );
      expect(
        parsed.afterStoryDe.some((c) => c.includes("vibe-i18n-pages-story-de")),
      ).toBe(true);
      expect(
        parsed.afterStoryDe.some((c) => c.includes("vibe-i18n-leads-de")),
      ).toBe(false);
      expect(
        parsed.afterStoryDe.some((c) => c.includes("vibe-i18n-pages-story-hi")),
      ).toBe(false);
      expect(parsed.hiResult).toBe("नमस्ते दुनिया");
      expect(parsed.leadsDeResult).toBe("Kontakte Welt");
      expect(parsed.deRepeat).toBe("Hallo Welt");
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it("shares domain+language locale chunks across RSC and SSR layers with a shared webpack-runtime", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "vibe-server-locale-layers-"));
    try {
      const scopeDir = join(workDir, "src/_pages/story/i18n");
      const outDir = join(workDir, "dist");
      mkdirSync(join(scopeDir, "en"), { recursive: true });
      mkdirSync(join(scopeDir, "de"), { recursive: true });

      writeFileSync(
        join(scopeDir, "en/index.ts"),
        'export const translations = { label: "Story" };\n',
      );
      writeFileSync(
        join(scopeDir, "de/index.ts"),
        'export const translations = { label: "Geschichte" };\n',
      );
      writeFileSync(
        join(scopeDir, "index.ts"),
        [
          'import { translations as en } from "./en";',
          "export const scoped = {",
          "  en: () => en,",
          '  de: () => require("./de").translations,',
          "};",
        ].join("\n"),
      );
      writeFileSync(
        join(workDir, "src/rsc.js"),
        'import { scoped } from "./_pages/story/i18n/index.ts";\nexport const readRsc = (l) => scoped[l]().label;\n',
      );
      writeFileSync(
        join(workDir, "src/ssr.js"),
        'import { scoped } from "./_pages/story/i18n/index.ts";\nexport const readSsr = (l) => scoped[l]().label;\n',
      );

      const loaderPath = join(import.meta.dir, "server-locale-loader.cjs");

      await new Promise<void>((resolvePromise, rejectPromise) => {
        const compiler = nextWebpack.webpack({
          mode: "production",
          target: "node",
          experiments: { layers: true },
          context: workDir,
          entry: {
            "app/story/page": {
              import: "./src/rsc.js",
              layer: "rsc",
              runtime: "webpack-runtime",
            },
            "app/story/ssr": {
              import: "./src/ssr.js",
              layer: "ssr",
              runtime: "webpack-runtime",
            },
          },
          output: {
            path: outDir,
            filename: "[name].js",
            chunkFilename: "chunks/[name].js",
            library: { type: "commonjs2" },
          },
          resolve: { extensions: [".ts", ".js"] },
          optimization: {
            usedExports: true,
            mangleExports: "deterministic",
            minimize: false,
          },
          module: {
            rules: [
              {
                test: /[\\/]i18n[\\/]index\.ts$/,
                enforce: "pre",
                loader: loaderPath,
              },
            ],
          },
        });
        compiler.run((err, stats) => {
          compiler.close(() => {
            if (err) {
              rejectPromise(err);
              return;
            }
            if (stats?.hasErrors()) {
              rejectPromise(
                new Error(
                  (stats.toJson().errors ?? [])
                    .map((item) => item.message ?? "webpack error")
                    .join("\n"),
                ),
              );
              return;
            }
            resolvePromise();
          });
        });
      });

      const verifyScript = [
        `const rsc = require(${JSON.stringify(join(outDir, "app/story/page.js"))});`,
        `const ssr = require(${JSON.stringify(join(outDir, "app/story/ssr.js"))});`,
        'console.log(JSON.stringify({ rscEn: rsc.readRsc("en"), rscDe: rsc.readRsc("de"), ssrEn: ssr.readSsr("en"), ssrDe: ssr.readSsr("de") }));',
      ].join("\n");
      const parsed: {
        rscEn: string;
        rscDe: string;
        ssrEn: string;
        ssrDe: string;
      } = JSON.parse(execFileSync("node", ["-e", verifyScript], { encoding: "utf8" }));

      expect(parsed).toEqual({
        rscEn: "Story",
        rscDe: "Geschichte",
        ssrEn: "Story",
        ssrDe: "Geschichte",
      });
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
