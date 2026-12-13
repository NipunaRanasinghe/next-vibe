/**
 * next/image's default loader, for the TanStack build.
 *
 * The Next build serves every non-`unoptimized` Image through its optimizer
 * (`/_next/image?url=…&w=…&q=…`), so a 500 px logo shown at 32 px ships as a
 * ~1 KB WebP. The TanStack build emits the same `src`/`srcSet` from this
 * module and its server answers those URLs with the same sharp pipeline
 * (`next-vibe/platforms/web/frameworks/tanstack-start/image-optimizer`).
 *
 * Values mirror Next 16's `imageConfigDefault` (next.config.ts sets no image
 * sizes or qualities). Keep both in sync when next.config.ts changes them.
 */

export const IMAGE_OPTIMIZER_PATH = "/_next/image";

export const IMAGE_DEVICE_SIZES = [
  640, 750, 828, 1080, 1200, 1920, 2048, 3840,
] as const;
export const IMAGE_SIZES = [32, 48, 64, 96, 128, 256, 384] as const;
export const IMAGE_ALL_SIZES: readonly number[] = [
  ...IMAGE_SIZES,
  ...IMAGE_DEVICE_SIZES,
].toSorted((a, b) => a - b);
export const IMAGE_QUALITY = 75;
/** Optimizer output cache lifetime, Next's `minimumCacheTTL`. */
export const IMAGE_MIN_CACHE_TTL_SECONDS = 14_400;
/** next.config.ts `images.remotePatterns`: the only remote hosts optimized. */
export const IMAGE_REMOTE_HOSTS: readonly string[] = [
  "images.unsplash.com",
  "upload.wikimedia.org",
];

export interface OptimizedImageAttributes {
  src: string;
  srcSet: string | undefined;
  sizes: string | undefined;
}

/** True when next/image would serve `src` as is (data/blob URLs, SVG). */
export function isUnoptimizedImageSource(src: string): boolean {
  return (
    !src ||
    src.startsWith("data:") ||
    src.startsWith("blob:") ||
    src.split("?", 1)[0]?.endsWith(".svg")
  );
}

export function imageOptimizerUrl(src: string, width: number): string {
  return `${IMAGE_OPTIMIZER_PATH}?url=${encodeURIComponent(src)}&w=${String(width)}&q=${String(IMAGE_QUALITY)}`;
}

/**
 * next/image's `generateImgAttrs` without a `sizes` prop: a fixed width gets
 * 1x/2x candidates, a `fill` image (no width) gets every device size.
 */
export function optimizedImageAttributes(
  src: string,
  width: number | undefined,
): OptimizedImageAttributes {
  if (width === undefined) {
    return {
      sizes: "100vw",
      srcSet: IMAGE_DEVICE_SIZES.map(
        (size) => `${imageOptimizerUrl(src, size)} ${String(size)}w`,
      ).join(", "),
      src: imageOptimizerUrl(src, IMAGE_DEVICE_SIZES.at(-1) ?? 3840),
    };
  }
  const largest = IMAGE_ALL_SIZES.at(-1) ?? 3840;
  const widths = [
    ...new Set(
      [width, width * 2].map(
        (target) => IMAGE_ALL_SIZES.find((size) => size >= target) ?? largest,
      ),
    ),
  ];
  return {
    sizes: undefined,
    srcSet: widths
      .map(
        (size, index) =>
          `${imageOptimizerUrl(src, size)} ${String(index + 1)}x`,
      )
      .join(", "),
    src: imageOptimizerUrl(src, widths.at(-1) ?? width),
  };
}
