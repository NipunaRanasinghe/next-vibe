/**
 * Group the generated endpoint definition registries into one webpack chunk
 * group per domain for server production builds.
 *
 * Webpack lists every chunk an entry can load in Next's entryNameFilesMap.
 * Grouping keeps definition lookups from adding one chunk group per definition
 * to every entry. The separate handler entry resolves routes independently.
 *
 * Imports carrying a magic comment (webpackIgnore) and relative imports are
 * left untouched.
 *
 * Endpoint aliases share their path's loader. Webpack otherwise emits the
 * entire chunk dependency list into each alias's callback. Keep the
 * generated source intact for the CLI and Vite and share identical loader
 * bodies before Webpack turns them into JavaScript.
 */
"use strict";

const REGISTRY_IMPORT = /import\(\s*"@\/((?:[^"/]+\/)*?)definition"\s*\)/g;
const ENDPOINT_LOADERS =
  /^(const endpointLoaders: Record<string, \(\) => Promise<CreateApiEndpointAny>> = \{\n)([\s\S]*?)^\};/m;
const ENDPOINT_ENTRY =
  /^  ("(?:[^"\\]|\\.)+"): (async \(\) =>\s*\(await import\(\s*(?:\/\*[^*]*\*\/\s*)*"(?:[^"\\]|\\.)+"\s*\)\)\.default\.[A-Z]+),\n/gm;

/**
 * Domain of a registry import: the first path segment, or the first two
 * for framework paths (vibe/agent, vibe/tasks, ...).
 * @param {string} dir - import path below "@/" without the file name
 * @returns {string}
 */
function domainOf(dir) {
  const segments = dir.split("/").filter(Boolean);
  const domain =
    segments[0] === "vibe" ? segments.slice(0, 2).join("-") : segments[0];
  return (domain ?? "root").replace(/[^a-zA-Z0-9-]+/g, "_");
}

/**
 * @param {string} source
 * @returns {string}
 */
function groupRegistryImports(source) {
  return source.replace(REGISTRY_IMPORT, (...groups) => {
    const [, dir] = groups;
    const chunkName = `vibe-registry-${domainOf(dir)}`;
    return `import(/* webpackChunkName: "${chunkName}" */ "@/${dir}definition")`;
  });
}

/**
 * @param {string} source
 * @returns {string}
 */
function shareEndpointLoaders(source) {
  return source.replace(ENDPOINT_LOADERS, (table, header, body) => {
    const entries = [...body.matchAll(ENDPOINT_ENTRY)];
    // Keep an unfamiliar generator layout intact rather than dropping paths.
    if (entries.map(([entry]) => entry).join("") !== body) {
      return table;
    }
    const names = new Map();
    const declarations = [];
    const aliases = [];
    for (const [, path, loader] of entries) {
      let name = names.get(loader);
      if (name === undefined) {
        name = `endpointLoader${names.size}`;
        names.set(loader, name);
        declarations.push(`const ${name} = ${loader};\n`);
      }
      aliases.push(`  ${path}: ${name},\n`);
    }
    if (declarations.length === entries.length) {
      return table;
    }
    return `${declarations.join("")}\n${header}${aliases.join("")}};`;
  });
}

module.exports = function registryChunkGroupLoader(source) {
  return groupRegistryImports(shareEndpointLoaders(source));
};
module.exports.groupRegistryImports = groupRegistryImports;
module.exports.shareEndpointLoaders = shareEndpointLoaders;
