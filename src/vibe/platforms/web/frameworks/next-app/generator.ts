import "server-only";

import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";

import { z } from "zod";

import {
  getApiDir,
  getGeneratedDir,
  getNextAppDir,
  getSrcDir,
  getUiDir,
} from "@/env/paths";

import type { ApiSection } from "../../../../core/definition/endpoint-base";
import {
  API_ROUTE_PATH_INPUT,
  getPublicApiRoutePath,
} from "../../../../core/generators/shared/api-route-path";
import { hasCustomDirective } from "../../../../core/generators/shared/custom-directive";
import type { GeneratorDefinition } from "../../../../core/generators/shared/shared-inputs";
import {
  toPosixPath,
  writeFileIfChanged,
} from "../../../../core/generators/shared/utils";
import { parseError } from "../../../../core/utils/parse-error";
import {
  filterPlatformMarkers,
  PlatformMarker,
  UserRoleDB,
} from "../../../../identity/roles/enum";

const RolesHolderSchema = z.object({
  allowedRoles: z.array(z.enum(UserRoleDB)),
});

const PROJECT_ROOT = process.cwd();
const UI_DIR = getUiDir();
const API_DIR = getApiDir();
// Directories inside src/ that contain framework/system code — not user API routes.
const SRC_DIR = getSrcDir();
const API_EXCLUDE_DIRS = new Set([
  join(SRC_DIR, "_pages"),
  join(SRC_DIR, "_old"),
  getGeneratedDir(),
  getNextAppDir(),
  join(SRC_DIR, "env"),
  join(SRC_DIR, "i18n"),
]);
const OUT_ROOT = getNextAppDir();
const OUT_UI = join(OUT_ROOT, "[locale]");
const OUT_API = join(OUT_ROOT, "api", "[locale]");

// Special Next.js file names (beyond page/layout/route) that get re-export shells.
// Files that require "use client" are listed in CLIENT_REQUIRED.
const SPECIAL_FILES = [
  "error.tsx",
  "global-error.tsx",
  "not-found.tsx",
  "loading.tsx",
  "template.tsx",
  "default.tsx",
] as const;
const CLIENT_REQUIRED = new Set(["error.tsx", "global-error.tsx"]);

// Returns true when a route should be excluded from the Next.js generated app.
// Reads allowedRoles from the evaluated definitionModules map (populated by the
// generator context after importing every definition.ts). Null entry (failed
// import) is treated as not-excluded to avoid silently dropping routes.
function isWebExcluded(
  routePath: string,
  definitionModules: Map<string, ApiSection | null>,
): boolean {
  // routePath may arrive OS-native (backslash on Windows) from the local
  // findFiles()/cleanupStaleShells() walkers below, but definitionModules
  // keys are always POSIX (see shared-inputs.ts) — normalize first or the
  // replace() below silently no-ops and every PRODUCTION_OFF/WEB_OFF
  // endpoint falls through to the "unknown key -> not excluded" default.
  const defPath = toPosixPath(routePath).replace(
    /\/route\.ts$/,
    "/definition.ts",
  );
  const def = definitionModules.get(defPath);
  // Unknown key → not in scan scope → treat as not excluded.
  if (def === undefined || def === null) {
    return false;
  }
  for (const method of Object.values(def)) {
    const parsedRoles = RolesHolderSchema.safeParse(method);
    if (!parsedRoles.success) {
      continue;
    }
    const markers = filterPlatformMarkers(parsedRoles.data.allowedRoles);
    if (
      markers.includes(PlatformMarker.WEB_OFF) ||
      markers.includes(PlatformMarker.PRODUCTION_OFF)
    ) {
      return true;
    }
  }
  return false;
}

function sourceAlias(absSrc: string, outPath: string): string {
  const rel = relative(
    dirname(outPath),
    absSrc.replace(/\.tsx?$/, ""),
  ).replaceAll("\\", "/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

function findFiles(
  dir: string,
  target: string,
  out: string[] = [],
  excludeDirs?: Set<string>,
): string[] {
  if (!existsSync(dir)) {
    return out;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name.startsWith(".") ||
        excludeDirs?.has(full)
      ) {
        continue;
      }
      findFiles(full, target, out, excludeDirs);
    } else if (entry.name === target) {
      out.push(full);
    }
  }
  return out;
}

function hasHttpExports(file: string): boolean {
  let src: string;
  try {
    src = readFileSync(file, "utf8");
  } catch {
    return false;
  }
  return /export\s+(?:const\s+\{[^}]*|\s*(?:async\s+)?function\s+)(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/.test(
    src,
  );
}

const HTTP_METHOD_NAMES = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

function exportedHttpMethods(file: string): Set<string> {
  const found = new Set<string>();
  let src: string;
  try {
    src = readFileSync(file, "utf8");
  } catch {
    return found;
  }
  for (const m of src.matchAll(/export\s+const\s+\{([^}]*)\}/g)) {
    for (const name of (m[1] ?? "").split(",")) {
      const trimmed = name.trim();
      if (HTTP_METHOD_NAMES.has(trimmed)) {
        found.add(trimmed);
      }
    }
  }
  for (const m of src.matchAll(
    /export\s+(?:async\s+function|function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g,
  )) {
    if (m[1]) {
      found.add(m[1]);
    }
  }
  return found;
}

/**
 * The definition's platform markers are THE source of truth for "is this
 * endpoint on the web": tool lists, the /tools page and the permission
 * registry all read them. This generator additionally skips any route.ts that
 * does not export a method's HTTP handler. When the two disagree, the endpoint
 * is listed on the web but its API route is missing from the build (404 on
 * prod). Returns the web-enabled definition methods the route does not export.
 */
function findMissingWebExports(
  routePath: string,
  definitionModules: Map<string, ApiSection | null>,
): string[] {
  if (hasCustomDirective(routePath)) {
    return [];
  }
  const def = definitionModules.get(
    toPosixPath(routePath).replace(/\/route\.ts$/, "/definition.ts"),
  );
  if (def === undefined || def === null) {
    return [];
  }
  if (isWebExcluded(routePath, definitionModules)) {
    return [];
  }
  const exported = exportedHttpMethods(routePath);
  return Object.keys(def).filter(
    (method) => HTTP_METHOD_NAMES.has(method) && !exported.has(method),
  );
}

/**
 * Returns whether the shell is generator-owned (false only when a "use custom"
 * directive means we must preserve the file) — NOT whether bytes hit the disk.
 * The write itself is content-conditional: these shells land under `src/app/**`
 * which `getApiDir()` (= `src/`) scans as `route.ts` INPUT, so rewriting
 * identical bytes would bump mtime and re-dirty the gen-cache every run.
 */
function writeIfNotCustom(outPath: string, content: string): boolean {
  if (existsSync(outPath) && hasCustomDirective(outPath)) {
    return false;
  }
  writeFileIfChanged(outPath, content);
  return true;
}

type ShellKind = "page" | "layout" | "route" | "special";

function shell(
  srcAbs: string,
  outPath: string,
  kind: ShellKind,
  fileName?: string,
): string {
  const srcRel = relative(PROJECT_ROOT, srcAbs).replaceAll("\\", "/");
  const alias = sourceAlias(srcAbs, outPath);
  const header = `// AUTO-GENERATED from ${srcRel}. Add "use custom" to this file to preserve customizations.`;
  if (kind === "route") {
    return [header, `export * from "${alias}";`, ``].join("\n");
  }
  const needsUseClient =
    kind === "special" &&
    fileName !== undefined &&
    CLIENT_REQUIRED.has(fileName);
  const lines: string[] = [];
  if (needsUseClient) {
    lines.push(`"use client";`);
  }
  lines.push(
    header,
    `export { default } from "${alias}";`,
    `export * from "${alias}";`,
    ``,
  );
  return lines.join("\n");
}

function emit(
  srcFiles: string[],
  srcRoot: string,
  outRoot: string,
  kind: ShellKind,
  created: string[],
  skipped: string[],
  errors: { file: string; error: string }[],
  filter?: (f: string) => boolean,
): void {
  for (const srcFile of srcFiles) {
    if (hasCustomDirective(srcFile)) {
      skipped.push(relative(PROJECT_ROOT, srcFile));
      continue;
    }
    if (filter && !filter(srcFile)) {
      skipped.push(relative(PROJECT_ROOT, srcFile));
      continue;
    }
    const fileName = srcFile.split("/").pop();
    const sourcePath = relative(srcRoot, srcFile);
    const outPath = join(
      outRoot,
      kind === "route" ? getPublicApiRoutePath(sourcePath) : sourcePath,
    );
    try {
      if (writeIfNotCustom(outPath, shell(srcFile, outPath, kind, fileName))) {
        created.push(relative(PROJECT_ROOT, outPath));
      } else {
        skipped.push(relative(PROJECT_ROOT, outPath));
      }
    } catch (error) {
      errors.push({
        file: relative(PROJECT_ROOT, srcFile),
        error: parseError(error).message,
      });
    }
  }
}

// Remove AUTO-GENERATED shells whose source file no longer exists or is excluded.
function cleanupStaleShells(
  outRoot: string,
  removed: string[],
  isStale: (outPath: string) => boolean,
): void {
  if (!existsSync(outRoot)) {
    return;
  }
  for (const entry of readdirSync(outRoot, { withFileTypes: true })) {
    const fullOut = join(outRoot, entry.name);
    if (entry.isDirectory()) {
      cleanupStaleShells(fullOut, removed, isStale);
      continue;
    }
    if (!entry.name.endsWith(".tsx") && !entry.name.endsWith(".ts")) {
      continue;
    }
    let isDir = false;
    try {
      isDir = statSync(fullOut).isDirectory();
    } catch {
      continue;
    }
    if (isDir) {
      continue;
    }
    try {
      const content = readFileSync(fullOut, "utf8");
      if (
        !content.startsWith("// AUTO-GENERATED") ||
        hasCustomDirective(fullOut)
      ) {
        continue;
      }
    } catch {
      continue;
    }
    if (isStale(fullOut)) {
      try {
        rmSync(fullOut);
        removed.push(relative(PROJECT_ROOT, fullOut));
      } catch {
        /* ignore */
      }
    }
  }
}

const API_ROUTE_INDEX_FILE = join(
  getGeneratedDir(),
  "routes",
  "api-route-index.ts",
);

/**
 * Every public API route path under `/api/<locale>/` with the HTTP methods its
 * route.ts exports. The middleware reads it to answer a credentialless request
 * for a path or method that no route serves with 404/405 instead of an
 * identity refusal. Deliberately a superset of the Next shells (WEB_OFF and
 * PRODUCTION_OFF routes stay listed): the dev server still serves them, and a
 * listed route only keeps the stricter identity path. The `[...notFound]`
 * catch-all is no registered route.
 */
function emitApiRouteIndex(
  apiRouteFiles: string[],
  created: string[],
  skipped: string[],
): void {
  const entries = apiRouteFiles
    .map((file) => ({
      route: getPublicApiRoutePath(
        toPosixPath(relative(API_DIR, dirname(file))),
      ),
      methods: [...exportedHttpMethods(file)].toSorted(),
    }))
    .filter(
      (entry) => entry.methods.length > 0 && !entry.route.startsWith("[..."),
    )
    .toSorted((a, b) => a.route.localeCompare(b.route));
  const content = [
    `/**`,
    ` * AUTO-GENERATED FILE - DO NOT EDIT`,
    ` * Generated by next-app (src/vibe/platforms/web/frameworks/next-app/generator.ts)`,
    ` *`,
    ` * API routes: ${String(entries.length)}`,
    ` * Public API route path after /api/<locale>/ -> exported HTTP methods.`,
    ` */`,
    ``,
    `/* eslint-disable prettier/prettier */`,
    ``,
    `export const API_ROUTE_INDEX: ReadonlyArray<readonly [string, string]> = [`,
    ...entries.map(
      (entry) =>
        `  [${JSON.stringify(entry.route)}, ${JSON.stringify(entry.methods.join(","))}],`,
    ),
    `];`,
    ``,
  ].join("\n");
  if (writeFileIfChanged(API_ROUTE_INDEX_FILE, content)) {
    created.push(relative(PROJECT_ROOT, API_ROUTE_INDEX_FILE));
  } else {
    skipped.push(relative(PROJECT_ROOT, API_ROUTE_INDEX_FILE));
  }
}

// Emit the proxy.ts re-export at the generated app root.
function emitProxyShell(
  created: string[],
  skipped: string[],
  errors: { file: string; error: string }[],
): void {
  const srcFile = join(SRC_DIR, "proxy.ts");
  if (!existsSync(srcFile)) {
    return;
  }
  const outPath = join(OUT_ROOT, "proxy.ts");
  const srcRel = relative(PROJECT_ROOT, srcFile).replaceAll("\\", "/");
  const alias = sourceAlias(srcFile, outPath);
  const content = [
    `// AUTO-GENERATED from ${srcRel}. Add "use custom" to this file to preserve customizations.`,
    `export * from "${alias}";`,
    ``,
  ].join("\n");
  try {
    if (writeIfNotCustom(outPath, content)) {
      created.push(relative(PROJECT_ROOT, outPath));
    } else {
      skipped.push(relative(PROJECT_ROOT, outPath));
    }
  } catch (error) {
    errors.push({ file: srcRel, error: parseError(error).message });
  }
}

/**
 * Root routes: `src/_pages/_root/<public file>/root-route.ts` (e.g.
 * `sitemap.xml`) is served at `/<public file>`, outside `[locale]`.
 * Emitted as `src/app/<public file>/route.ts`; shells whose source is gone
 * are pruned.
 */
const ROOT_ROUTES_DIR = join(UI_DIR, "_root");
const ROOT_ROUTE_FILE = "root-route.ts";

function listRootRouteNames(rootRoutesDir: string): string[] {
  if (!existsSync(rootRoutesDir)) {
    return [];
  }
  return readdirSync(rootRoutesDir).filter((name) =>
    existsSync(join(rootRoutesDir, name, ROOT_ROUTE_FILE)),
  );
}

function emitRootRouteShells(
  created: string[],
  skipped: string[],
  removed: string[],
  errors: { file: string; error: string }[],
): void {
  const names = listRootRouteNames(ROOT_ROUTES_DIR);
  for (const name of names) {
    const srcFile = join(ROOT_ROUTES_DIR, name, ROOT_ROUTE_FILE);
    const outPath = join(OUT_ROOT, name, "route.ts");
    const srcRel = relative(PROJECT_ROOT, srcFile).replaceAll("\\", "/");
    const content = [
      `// AUTO-GENERATED from ${srcRel}. Add "use custom" to this file to preserve customizations.`,
      `export * from "${sourceAlias(srcFile, outPath)}";`,
      ``,
    ].join("\n");
    try {
      if (writeIfNotCustom(outPath, content)) {
        created.push(relative(PROJECT_ROOT, outPath));
      } else {
        skipped.push(relative(PROJECT_ROOT, outPath));
      }
    } catch (error) {
      errors.push({ file: srcRel, error: parseError(error).message });
    }
  }
  // Prune root shells whose source root-route.ts no longer exists
  if (!existsSync(OUT_ROOT)) {
    return;
  }
  for (const entry of readdirSync(OUT_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory() || names.includes(entry.name)) {
      continue;
    }
    const shellPath = join(OUT_ROOT, entry.name, "route.ts");
    if (!existsSync(shellPath) || hasCustomDirective(shellPath)) {
      continue;
    }
    const head = readFileSync(shellPath, "utf8").split("\n")[0] ?? "";
    if (head.includes("AUTO-GENERATED from src/_pages/_root/")) {
      rmSync(join(OUT_ROOT, entry.name), { recursive: true, force: true });
      removed.push(relative(PROJECT_ROOT, shellPath));
    }
  }
}

export const generator: GeneratorDefinition = {
  key: "next-app",
  phase: "default",
  needs: { definitionModules: true },
  cacheKey: "next-app",
  // The route shells live under src/app (a whole tree, no single artefact);
  // the API route index is written on every successful run.
  output: API_ROUTE_INDEX_FILE,
  findInputs(live) {
    const specialFiles = [
      "error.tsx",
      "global-error.tsx",
      "not-found.tsx",
      "loading.tsx",
      "template.tsx",
      "default.tsx",
    ];
    const specials = specialFiles.flatMap((name) => findFiles(UI_DIR, name));
    if (live) {
      return [
        API_ROUTE_PATH_INPUT,
        ...live.routeFiles,
        ...findFiles(UI_DIR, ROOT_ROUTE_FILE),
        ...findFiles(UI_DIR, "page.tsx"),
        ...findFiles(UI_DIR, "layout.tsx"),
        ...specials,
      ].toSorted();
    }
    return [
      API_ROUTE_PATH_INPUT,
      ...findFiles(API_DIR, "route.ts"),
      ...findFiles(UI_DIR, ROOT_ROUTE_FILE),
      ...findFiles(UI_DIR, "page.tsx"),
      ...findFiles(UI_DIR, "layout.tsx"),
      ...specials,
    ].toSorted();
  },
  async generate(ctx) {
    const created: string[] = [];
    const skipped: string[] = [];
    const removed: string[] = [];
    const errors: { file: string; error: string }[] = [];

    // — UI: page.tsx, layout.tsx, and all special Next.js file types —
    emit(
      findFiles(UI_DIR, "page.tsx"),
      UI_DIR,
      OUT_UI,
      "page",
      created,
      skipped,
      errors,
    );
    emit(
      findFiles(UI_DIR, "layout.tsx"),
      UI_DIR,
      OUT_UI,
      "layout",
      created,
      skipped,
      errors,
    );
    for (const specialFile of SPECIAL_FILES) {
      emit(
        findFiles(UI_DIR, specialFile),
        UI_DIR,
        OUT_UI,
        "special",
        created,
        skipped,
        errors,
      );
    }

    // — API: route.ts shells, skipping WEB_OFF / PRODUCTION_OFF endpoints —
    const apiRouteFiles = findFiles(API_DIR, "route.ts", [], API_EXCLUDE_DIRS);
    // Fail closed on marker/export drift: a web-enabled endpoint whose route.ts
    // omits the HTTP export would be listed on the web yet 404 in the build.
    const exportDrift = apiRouteFiles.flatMap((f) => {
      const missing = findMissingWebExports(f, ctx.computed.definitionModules);
      return missing.length > 0
        ? [`${relative(PROJECT_ROOT, f)} (${missing.join(", ")})`]
        : [];
    });
    if (exportDrift.length > 0) {
      return {
        summary: `next-app shells (${String(exportDrift.length)} routes missing HTTP exports)`,
        failed: `Web-enabled endpoints whose route.ts does not export the HTTP handler. Export the method (e.g. \`export const { GET, tools } = endpointsHandler(...)\`) or add UserRole.WEB_OFF to the definition: ${exportDrift.join("; ")}`,
      };
    }
    emit(
      apiRouteFiles,
      API_DIR,
      OUT_API,
      "route",
      created,
      skipped,
      errors,
      (f) => {
        if (!hasHttpExports(f)) {
          return false;
        }
        return !isWebExcluded(f, ctx.computed.definitionModules);
      },
    );

    // — API route index for the middleware's unregistered-route answer —
    emitApiRouteIndex(apiRouteFiles, created, skipped);

    // — proxy.ts at app root —
    emitProxyShell(created, skipped, errors);

    // — root routes (sitemap.xml, …) at app root —
    emitRootRouteShells(created, skipped, removed, errors);

    // — Stale shell cleanup —
    cleanupStaleShells(
      OUT_UI,
      removed,
      (outPath) => !existsSync(join(UI_DIR, relative(OUT_UI, outPath))),
    );
    // Also clean API stale shells — remove both missing-source and excluded shells.
    const apiSourceByPublicPath = new Map(
      apiRouteFiles.map((srcPath) => [
        getPublicApiRoutePath(relative(API_DIR, srcPath)),
        srcPath,
      ]),
    );
    cleanupStaleShells(OUT_API, removed, (outPath) => {
      const srcPath = apiSourceByPublicPath.get(
        toPosixPath(relative(OUT_API, outPath)),
      );
      return !srcPath || isWebExcluded(srcPath, ctx.computed.definitionModules);
    });

    if (errors.length > 0) {
      return {
        summary: `next-app shells (${String(created.length)} created, ${String(removed.length)} removed, ${String(errors.length)} errors)`,
        failed: errors.map((e) => `${e.file}: ${e.error}`).join("; "),
      };
    }
    return {
      summary: `next-app shells (${String(created.length)} created, ${String(skipped.length)} skipped, ${String(removed.length)} removed)`,
      counts: {
        created: created.length,
        skipped: skipped.length,
        removed: removed.length,
      },
    };
  },
};
