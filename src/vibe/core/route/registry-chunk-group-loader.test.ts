import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

interface RegistryChunkGroupLoader {
  groupRegistryImports: (source: string) => string;
  shareEndpointLoaders: (source: string) => string;
}

const { groupRegistryImports, shareEndpointLoaders }: RegistryChunkGroupLoader = createRequire(
  import.meta.url,
)("./registry-chunk-group-loader.cjs");

const generatedDir = join(import.meta.dir, "../../../generated");
const registries = [
  "endpoints/endpoint.ts",
  "endpoints/endpoint-dev.ts",
];

const CHUNK_NAME = /\/\* webpackChunkName: "[^"]+" \*\/ /g;
const IMPORT_SPECIFIER = /import\(\s*(?:\/\*[^*]*\*\/\s*)*"([^"]+)"\s*\)/g;

function specifiers(source: string): string[] {
  return [...source.matchAll(IMPORT_SPECIFIER)].map((match) => match[1] ?? "");
}

describe("registry chunk group loader", () => {
  test("names definition imports by domain", () => {
    const source = [
      'await import("@/payment/invoice/create/definition")',
      'await import(\n  "@/vibe/agent/chat/threads/definition"\n)',
      'await import("@/[...notFound]/definition")',
    ].join("\n");
    expect(groupRegistryImports(source)).toBe(
      [
        'await import(/* webpackChunkName: "vibe-registry-payment" */ "@/payment/invoice/create/definition")',
        'await import(/* webpackChunkName: "vibe-registry-vibe-agent" */ "@/vibe/agent/chat/threads/definition")',
        'await import(/* webpackChunkName: "vibe-registry-_notFound_" */ "@/[...notFound]/definition")',
      ].join("\n"),
    );
  });

  test("leaves route, bundle-ignored, relative and other imports alone", () => {
    const source = [
      'await import(\n  /* webpackIgnore: true */ /* turbopackIgnore: true */ "@/vibe/platforms/web/build/definition"\n)',
      'await import("./endpoint-dev")',
      'await import("@/payment/invoice/create/route")',
      'await import("@/payment/invoice/create/repository")',
      'await import("@/payment/route-x/widget")',
    ].join("\n");
    expect(groupRegistryImports(source)).toBe(source);
  });

  test("shares aliases while preserving distinct methods and ignored imports", () => {
    const header = "const endpointLoaders: Record<string, () => Promise<CreateApiEndpointAny>> = {\n";
    const asset = '"@/files/example/definition"';
    const ignored = `/* webpackIgnore: true */ /* turbopackIgnore: true */ ${asset}`;
    const source = `${header}  "one": async () => (await import(${asset})).default.GET,\n  "alias": async () => (await import(${asset})).default.GET,\n  "write": async () => (await import(${asset})).default.POST,\n  "skip": async () => (await import(${ignored})).default.GET,\n};`;
    const shared = shareEndpointLoaders(source);
    expect(specifiers(shared)).toHaveLength(3);
    expect(shared).toContain('"one": endpointLoader0,\n  "alias": endpointLoader0,');
    expect(shared).toContain('"write": endpointLoader1,');
    expect(shared).toContain('"skip": endpointLoader2,');
    expect(shared).toContain(ignored);
    const unfamiliar = source.replace('"skip": async () =>', '...existing,\n  "skip": async () =>');
    expect(shareEndpointLoaders(unfamiliar)).toBe(unfamiliar);
  });

  for (const registry of ["endpoints/endpoint.ts", "endpoints/endpoint-dev.ts"]) {
    test(`${registry}: shares loader bodies without changing path-to-method mapping`, () => {
      const source = readFileSync(join(generatedDir, registry), "utf8");
      const shared = shareEndpointLoaders(source);
      const originalPaths = [...source.matchAll(/^  ("[^"]+"): async \(\) =>\s*(\(await import\([\s\S]*?\)\)\.default\.[A-Z]+),$/gm)]
        .map(([, path, loader]) => [path, loader]);
      const loaders = new Map([...shared.matchAll(/^const (endpointLoader\d+) = async \(\) =>\s*(\(await import\([\s\S]*?\)\)\.default\.[A-Z]+);$/gm)]
        .map(([, name, loader]) => [name, loader]));
      const sharedPaths = [...shared.matchAll(/^  ("[^"]+"): (endpointLoader\d+),$/gm)]
        .map(([, path, name]) => [path, loaders.get(name)]);
      expect(sharedPaths).toEqual(originalPaths);
      expect(originalPaths.length).toBeGreaterThan(2000);
      expect(loaders.size * 1.8).toBeLessThan(sharedPaths.length);
    });
  }

  for (const registry of registries) {
    test(`${registry}: same imports, only chunk names added`, () => {
      const source = readFileSync(join(generatedDir, registry), "utf8");
      const grouped = groupRegistryImports(source);
      // Reach is unchanged: every import specifier survives in order.
      expect(specifiers(grouped)).toEqual(specifiers(source));
      // Nothing but the magic comments changed.
      expect(grouped.replace(CHUNK_NAME, "")).toBe(
        source.replaceAll(/import\(\s*("@\/[^"]+")\s*\)/g, "import($1)"),
      );
      // Every literal definition import got a domain group.
      const named = grouped.match(CHUNK_NAME)?.length ?? 0;
      const literal = [
        ...source.matchAll(/import\(\s*"@\/[^"]+\/definition"\s*\)/g),
      ].length;
      expect(named).toBe(literal);
      expect(named).toBeGreaterThan(500);
    });
  }
});
