"use client";

import { resolveMediaSrc } from "next-vibe/agent/chat/storage/media-src";
import { isStorageUrl } from "next-vibe/agent/chat/storage/storage-url";
import { parseUrl } from "next-vibe/core/utils/parse-url";
import { recordExternalImageFallback } from "next-vibe/logger/client-context";
import { Div } from "next-vibe/ui/components/div";
import { Image as ImageIcon } from "next-vibe/ui/components/icons/Image";
import { Maximize } from "next-vibe/ui/components/icons/Maximize";
import { Pencil } from "next-vibe/ui/components/icons/Pencil";
import { Image } from "next-vibe/ui/components/image";
import { Input } from "next-vibe/ui/components/input";
import { Label } from "next-vibe/ui/components/label";
import { Link } from "next-vibe/ui/components/link";
import { Nav } from "next-vibe/ui/components/nav";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { getElementById } from "next-vibe/ui/lib/dom";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import {
  useWidgetIsSubmitting,
  useWidgetLocale,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { type JSX, useEffect, useId, useRef, useState } from "react";

import { scopedTranslation } from "../i18n";
import { IMAGE_MODE_PARAM, IMAGE_MODES, type ImageMode } from "./create-kinds";

const MODE_ICONS = {
  generate: ImageIcon,
  edit: Pencil,
  upscale: Maximize,
};

/** Create / Edit / Upscale switch at the top of the image page. */
export function ImageModeSwitch({ mode }: { mode: ImageMode }): JSX.Element {
  const locale = useWidgetLocale();
  const { t } = scopedTranslation.scopedT(locale);
  return (
    <Nav
      aria-label={t("imageModes.label")}
      className="grid grid-cols-3 gap-1 rounded-xl border bg-muted/40 p-1"
    >
      {IMAGE_MODES.map((item) => {
        const Icon = MODE_ICONS[item];
        const active = item === mode;
        return (
          <Link
            key={item}
            href={
              item === "generate"
                ? `/${locale}/create/image`
                : `/${locale}/create/image?${IMAGE_MODE_PARAM}=${item}`
            }
            aria-current={active ? "page" : undefined}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium ${active ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:bg-background hover:text-foreground"}`}
          >
            <Icon className="size-4 shrink-0" />
            <Span className="truncate">{t(`imageModes.${item}`)}</Span>
          </Link>
        );
      })}
    </Nav>
  );
}

const THREAD_FILES_PATH_MARKER = "/vibe/agent/chat/threads/files/";
const PREVIEW_IMAGE_EXT_RE =
  /\.(?:png|jpe?g|webp|gif|avif|svg|bmp|ico|tiff?)$/i;
const BASE64_DATA_URI_RE =
  /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[^;,]+)*;base64,./i;
export const SOURCE_IMAGE_PREVIEW_DEBOUNCE_MS = 400;

function hasCompleteThreadFilePath(pathname: string): boolean {
  const markerIndex = pathname.indexOf(THREAD_FILES_PATH_MARKER);
  if (markerIndex < 0) {
    return true;
  }
  const cleanPath = pathname.split(/[?#]/, 1)[0] ?? "";
  const remainder = cleanPath.slice(
    markerIndex + THREAD_FILES_PATH_MARKER.length,
  );
  const lastSegment = remainder.split("/").at(-1) ?? "";
  return (
    lastSegment.length > 0 &&
    !lastSegment.startsWith(".") &&
    PREVIEW_IMAGE_EXT_RE.test(lastSegment)
  );
}

/** Return a previewable image URL, skipping partial typing and non-web schemes. */
export function resolvePreviewImageSrc(
  value: string | undefined,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  const resolved = resolveMediaSrc(trimmed);
  if (resolved.startsWith("/") && !resolved.startsWith("//")) {
    return hasCompleteThreadFilePath(resolved) ? resolved : undefined;
  }
  const parsed = parseUrl(resolved);
  if (
    !parsed ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:")
  ) {
    return undefined;
  }
  const host = parsed.hostname.toLowerCase();
  const validHost =
    host === "localhost" ||
    (host.startsWith("[") && host.endsWith("]")) ||
    (host.includes(".") &&
      !host.startsWith(".") &&
      !host.endsWith(".") &&
      !host.includes(".."));
  if (!validHost || !hasCompleteThreadFilePath(parsed.pathname)) {
    return undefined;
  }
  return resolved;
}

/**
 * True when a Studio reference/source URL matches what `resolveMediaReference`
 * accepts (complete `http(s)://` URL with a valid host, a complete own storage
 * file path, or a base64 `data:` URI). Blocks bare filenames, partial typing,
 * local paths, or `blob:` URLs before they 404 server-side (prod 2026-12-14
 * `CsKjh5AD2MItyu03`).
 */
export function isValidStudioMediaReference(
  value: string | undefined,
): boolean {
  const trimmed = value?.trim();
  if (!trimmed) {
    return false;
  }
  if (BASE64_DATA_URI_RE.test(trimmed)) {
    return true;
  }
  if (isStorageUrl(trimmed)) {
    return resolvePreviewImageSrc(trimmed) !== undefined;
  }
  if (trimmed.startsWith("/")) {
    return false;
  }
  return resolvePreviewImageSrc(trimmed) !== undefined;
}

/** Link field for the picture to edit or upscale, with a preview once set. */
export function SourceImageInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (url: string | undefined) => void;
}): JSX.Element {
  const locale = useWidgetLocale();
  const submitting = useWidgetIsSubmitting();
  const { t } = scopedTranslation.scopedT(locale);
  const id = useId();
  const hintId = useId();
  const fallbackId = useId();
  // A broken link replaces the preview with inline guidance instead of leaving
  // a broken image icon or silently hiding the problem before submission.
  const [failed, setFailed] = useState<string | null>(null);
  const pendingFallback = useRef<{ src: string; failures: Event[] } | null>(
    null,
  );
  const candidateSrc = resolvePreviewImageSrc(value);
  const invalidReference =
    Boolean(value?.trim()) && !isValidStudioMediaReference(value);
  const [debouncedSrc, setDebouncedSrc] = useState<string | undefined>(
    () => candidateSrc,
  );
  const src = candidateSrc ? debouncedSrc : undefined;

  useEffect(() => {
    if (candidateSrc === debouncedSrc) {
      return undefined;
    }
    const timer = setTimeout(
      () => {
        setDebouncedSrc(candidateSrc);
      },
      candidateSrc ? SOURCE_IMAGE_PREVIEW_DEBOUNCE_MS : 0,
    );
    return (): void => {
      clearTimeout(timer);
    };
  }, [candidateSrc, debouncedSrc]);

  useEffect(() => {
    if (!src || failed !== src || pendingFallback.current?.src !== src) {
      return;
    }
    const fallbackElement = getElementById(fallbackId);
    if (!fallbackElement) {
      return;
    }
    for (const failure of pendingFallback.current.failures) {
      recordExternalImageFallback(failure, fallbackElement);
    }
    pendingFallback.current = null;
  }, [failed, fallbackId, src]);

  return (
    <Div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="url"
        placeholder="https://"
        value={value ?? ""}
        onChangeText={(text) => onChange(text.trim() || undefined)}
        required
        disabled={!!submitting}
        aria-invalid={invalidReference || undefined}
        aria-describedby={hintId}
        className="min-h-11"
      />
      <P
        id={hintId}
        className={cn(
          "m-0 text-xs leading-relaxed",
          invalidReference ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {t("sourceHint")}
      </P>
      {src && failed !== src && (
        <Div className="overflow-hidden rounded-lg border bg-muted/40">
          <Image
            src={src}
            alt={label}
            width={512}
            height={512}
            unoptimized
            onError={() => setFailed(src)}
            onErrorEvent={(nativeEvent) => {
              if (pendingFallback.current?.src !== src) {
                pendingFallback.current = { src, failures: [] };
              }
              pendingFallback.current.failures.push(nativeEvent);
            }}
            className="max-h-56 w-full object-contain"
          />
        </Div>
      )}
      {src && failed === src && (
        <Div
          id={fallbackId}
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:text-amber-300"
        >
          {t("sourcePreviewFailed")}
        </Div>
      )}
    </Div>
  );
}
