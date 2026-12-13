/**
 * `/_next/image` for the TanStack production server.
 *
 * Answers the URLs that the TanStack Image emits (next-vibe/ui/lib/image-loader)
 * with the transform Next's own optimizer runs (next/dist/server/image-optimizer/
 * transform.js): sharp `rotate()`, `resize(w, undefined, { withoutEnlargement })`,
 * WebP at the requested quality when the browser accepts it, else the source
 * format. Same widths, qualities and remote hosts as the Next build, so both
 * builds serve the same bytes for the same image.
 */

import "server-only";

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

import { z } from "zod";

import {
  IMAGE_ALL_SIZES,
  IMAGE_MIN_CACHE_TTL_SECONDS,
  IMAGE_OPTIMIZER_PATH,
  IMAGE_QUALITY,
  IMAGE_REMOTE_HOSTS,
} from "../../../../ui/tanstack/lib/image-loader";

/** Nitro copies public/ here; the repo copy covers files added after a build. */
const PUBLIC_ROOTS = [
  join(process.cwd(), ".dist-tanstack", "public"),
  join(process.cwd(), "public"),
];
const MAX_SOURCE_BYTES = 50_000_000;
const CACHE_LIMIT = 256;
/** Next's optimizer response headers for a served image. */
const SECURITY_POLICY = "script-src 'none'; frame-src 'none'; sandbox;";

const SOURCE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

/** Bytes on a plain ArrayBuffer, which is what a Response body accepts. */
type ImageBytes = Uint8Array<ArrayBuffer>;

interface OptimizedImage {
  body: ImageBytes;
  contentType: string;
  etag: string;
}

interface SharpPipeline {
  rotate: () => SharpPipeline;
  resize: (
    width: number,
    height: undefined,
    options: { withoutEnlargement: boolean },
  ) => SharpPipeline;
  webp: (options: { quality: number }) => SharpPipeline;
  png: (options: { quality: number }) => SharpPipeline;
  jpeg: (options: { quality: number; mozjpeg: boolean }) => SharpPipeline;
  toBuffer: () => Promise<Uint8Array>;
}

type SharpFactory = (input: Uint8Array) => SharpPipeline;

const cache = new Map<string, OptimizedImage>();
let sharpFactory: Promise<SharpFactory | null> | null = null;

const SharpModuleSchema = z.object({
  default: z.custom<SharpFactory>((v) => typeof v === "function"),
});

function loadSharp(): Promise<SharpFactory | null> {
  sharpFactory ??= (async (): Promise<SharpFactory | null> => {
    // Native package: keep it out of the Nitro bundle and load it at run time.
    const sharpPackage = "sharp";
    try {
      const parsed = SharpModuleSchema.safeParse(
        await import(/* @vite-ignore */ sharpPackage),
      );
      return parsed.success ? parsed.data.default : null;
    } catch {
      return null;
    }
  })();
  return sharpFactory;
}

export function isImageOptimizerRequest(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return false;
  }
  const { pathname } = new URL(request.url);
  return pathname === IMAGE_OPTIMIZER_PATH;
}

function badRequest(message: string): Response {
  return new Response(message, {
    status: 400,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function readLocalSource(path: string): Promise<ImageBytes | null> {
  const relative = normalize(decodeURIComponent(path)).replace(/^[/\\]+/, "");
  if (relative.startsWith("..") || relative.includes(`${sep}..${sep}`)) {
    return null;
  }
  for (const root of PUBLIC_ROOTS) {
    const file = join(root, relative);
    if (!file.startsWith(root + sep)) {
      return null;
    }
    const info = await stat(file).catch(() => null);
    if (info?.isFile() && info.size <= MAX_SOURCE_BYTES) {
      return new Uint8Array(await readFile(file));
    }
  }
  return null;
}

async function readRemoteSource(url: URL): Promise<ImageBytes | null> {
  if (url.protocol !== "https:" || !IMAGE_REMOTE_HOSTS.includes(url.hostname)) {
    return null;
  }
  // oxlint-disable-next-line restricted/no-raw-fetch -- external API: allow-listed image hosts, as next.config.ts remotePatterns
  const response = await fetch(url, { redirect: "follow" }).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const body = new Uint8Array(await response.arrayBuffer());
  return body.byteLength <= MAX_SOURCE_BYTES ? body : null;
}

function sourceType(pathname: string): string | null {
  return SOURCE_TYPES[extname(pathname).toLowerCase()] ?? null;
}

async function optimize(
  source: ImageBytes,
  type: string,
  width: number,
  acceptsWebp: boolean,
): Promise<{ body: ImageBytes; contentType: string }> {
  // Animated GIFs stay as they are, like Next.
  if (type === "image/gif") {
    return { body: source, contentType: type };
  }
  // Next downlevels WebP/AVIF sources to JPEG for browsers without WebP.
  const contentType = acceptsWebp
    ? "image/webp"
    : type === "image/webp" || type === "image/avif"
      ? "image/jpeg"
      : type;
  const sharp = await loadSharp();
  if (!sharp) {
    return { body: source, contentType: type };
  }
  try {
    const pipeline = sharp(source)
      .rotate()
      .resize(width, undefined, { withoutEnlargement: true });
    const encoded =
      contentType === "image/webp"
        ? pipeline.webp({ quality: IMAGE_QUALITY })
        : contentType === "image/png"
          ? pipeline.png({ quality: IMAGE_QUALITY })
          : pipeline.jpeg({ quality: IMAGE_QUALITY, mozjpeg: true });
    return { body: new Uint8Array(await encoded.toBuffer()), contentType };
  } catch {
    // Next falls back to the original image when the transform fails.
    return { body: source, contentType: type };
  }
}

export async function handleImageOptimizerRequest(
  request: Request,
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const url = params.get("url");
  const width = Number(params.get("w"));
  const quality = Number(params.get("q"));
  if (!url) {
    return badRequest('"url" parameter is required');
  }
  if (!IMAGE_ALL_SIZES.includes(width)) {
    return badRequest('"w" parameter (width) is not allowed');
  }
  if (quality !== IMAGE_QUALITY) {
    return badRequest('"q" parameter (quality) is not allowed');
  }

  let pathname: string;
  let read: () => Promise<ImageBytes | null>;
  if (url.startsWith("/") && !url.startsWith("//")) {
    pathname = url.split("?", 1)[0] ?? url;
    read = (): Promise<ImageBytes | null> => readLocalSource(pathname);
  } else {
    let remote: URL;
    try {
      remote = new URL(url);
    } catch {
      return badRequest('"url" parameter is invalid');
    }
    pathname = remote.pathname;
    read = (): Promise<ImageBytes | null> => readRemoteSource(remote);
  }
  const type = sourceType(pathname);
  if (!type) {
    return badRequest('"url" parameter is valid but image type is not allowed');
  }

  const acceptsWebp = (request.headers.get("accept") ?? "").includes(
    "image/webp",
  );
  const key = `${url}|${String(width)}|${acceptsWebp ? "webp" : "src"}`;
  let image = cache.get(key);
  if (!image) {
    const source = await read();
    if (!source) {
      return badRequest(
        '"url" parameter is valid but upstream response is invalid',
      );
    }
    const { body, contentType } = await optimize(
      source,
      type,
      width,
      acceptsWebp,
    );
    image = {
      body,
      contentType,
      etag: createHash("sha256").update(body).digest("base64url"),
    };
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) {
        cache.delete(oldest);
      }
    }
    cache.set(key, image);
  }

  const headers = new Headers({
    "Content-Type": image.contentType,
    "Cache-Control": `public, max-age=${String(IMAGE_MIN_CACHE_TTL_SECONDS)}, must-revalidate`,
    ETag: `"${image.etag}"`,
    Vary: "Accept",
    "Content-Security-Policy": SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
  });
  if (request.headers.get("if-none-match") === `"${image.etag}"`) {
    return new Response(null, { status: 304, headers });
  }
  headers.set("Content-Length", String(image.body.byteLength));
  return new Response(request.method === "HEAD" ? null : image.body, {
    status: 200,
    headers,
  });
}
