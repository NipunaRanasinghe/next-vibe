/**
 * Webpack loader (production Node.js server compile only): lazy per-locale
 * server translations.
 *
 * Every scope's `i18n/index.ts` registers non-English locales as
 * `de: () => require("./de").translations`. On the server, Webpack compiles
 * `require("./de")` as a static synchronous dependency and attaches all nine
 * non-English translation bundles to the route's initial chunk list (`b.X`).
 * That forces Node.js to read, parse and compile megabytes of unused locale
 * chunks synchronously on the first English request (causing cold boot stalls).
 *
 * Next.js's Node.js server runtime loads async chunks synchronously via
 * `__webpack_require__.f.require` inside `__webpack_require__.e(chunkId)`
 * before returning the Promise. Rewriting each lazy getter to trigger a
 * domain+language grouped `import()` followed by a weak synchronous
 * `__webpack_require__(require.resolveWeak(...))` keeps non-English bundles
 * out of initial server chunks while keeping `t()` 100% synchronous when a
 * non-English locale is actually requested.
 *
 * Passing the imported namespace to `Object.keys(...)` prevents Webpack from
 * tree-shaking or mangling the `translations` export name in production mode.
 */

"use strict";

const NON_ENGLISH_LANGUAGES = "de|pl|fr|it|es|sk|hi|pt|id";

const LAZY_LOCALE_PATTERN = new RegExp(
  `\\(\\)\\s*=>\\s*require\\((["'])([^"'\`]+\\/(${NON_ENGLISH_LANGUAGES}))\\1\\)\\.translations`,
  "g",
);

/**
 * Derive a bounded chunk group domain from a scope index file path so Webpack
 * groups async locale chunks per domain+language instead of per scope file.
 *
 * @param {string} resourcePath
 * @returns {string}
 */
function localeDomainOf(resourcePath) {
  const normalized = (resourcePath || "").replaceAll("\\", "/");
  const marker = "/src/";
  const idx = normalized.lastIndexOf(marker);
  const rel = idx === -1 ? normalized : normalized.slice(idx + marker.length);
  const segments = rel.split("/").filter(Boolean);
  let domain = "shared";
  if (segments[0] === "vibe") {
    domain = segments.slice(0, 2).join("-");
  } else if (segments[0] === "_pages") {
    const second = segments[1];
    domain =
      second && second !== "i18n" && second !== "layout-i18n"
        ? `pages-${second}`
        : "pages-layout";
  } else if (segments[0]) {
    domain = segments[0];
  }
  return domain.replace(/[^a-zA-Z0-9-]+/g, "_");
}

/**
 * @param {string} source
 * @param {string} [resourcePath]
 * @returns {string}
 */
function transformServerLocaleSource(source, resourcePath) {
  if (!source.includes("require(")) {
    return source;
  }
  const domain = localeDomainOf(resourcePath);
  return source.replace(LAZY_LOCALE_PATTERN, (...[, , specifier, language]) => {
    const spec = JSON.stringify(specifier);
    const chunkName = `vibe-i18n-${domain}-${language}`;
    return (
      `() => { ` +
      `void import(/* webpackChunkName: ${JSON.stringify(chunkName)} */ ${spec}).then((__vibeLocaleMod) => Object.keys(__vibeLocaleMod), () => undefined); ` +
      `return __webpack_require__(require.resolveWeak(${spec})).translations; ` +
      `}`
    );
  });
}

/**
 * @this {{ cacheable?: (flag: boolean) => void; resourcePath?: string }}
 * @param {string} source
 * @returns {string}
 */
function serverLocaleLoader(source) {
  if (this && typeof this.cacheable === "function") {
    this.cacheable(true);
  }
  return transformServerLocaleSource(source, this?.resourcePath);
}

module.exports = serverLocaleLoader;
module.exports.localeDomainOf = localeDomainOf;
module.exports.transformServerLocaleSource = transformServerLocaleSource;
