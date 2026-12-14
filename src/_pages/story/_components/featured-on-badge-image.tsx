"use client";

import { recordExternalImageFallback } from "next-vibe/logger/client-context";
import { Image } from "next-vibe/ui/components/image";
import { Span } from "next-vibe/ui/components/span";
import { useThemeToggle } from "next-vibe/ui/components/theme-provider";
import { getElementById } from "next-vibe/ui/lib/dom";
import { type JSX, useEffect, useId, useRef, useState } from "react";

type Variant = "light" | "dark";

/**
 * Light/dark badge images of one directory. A hotlinked badge whose load
 * fails switches to its self-hosted copy once, and the failure is recorded as
 * a handled fallback so the error monitor sees a visible badge instead of a
 * broken image (prod 2026-12-08 3A6zoO: LaunchNest's badge host gave no
 * response for 38.6 s).
 */
export function FeaturedOnBadgeImage({
  img,
  imgDark,
  fallbackImg,
  alt,
  width,
  height,
  className,
}: {
  img: string;
  imgDark?: string;
  fallbackImg?: { light: string; dark?: string };
  alt: string;
  width: number;
  height: number;
  className: string;
}): JSX.Element {
  const { theme, isMounted } = useThemeToggle();
  const wrapperId = useId();
  const [fallenBack, setFallenBack] = useState<Record<Variant, boolean>>({
    light: false,
    dark: false,
  });
  // The failed URL is read when the error fires: the swap re-renders the
  // element with the copy before the effect records the fallback.
  const pendingFailures = useRef<{ event: Event; url: string | null }[]>([]);

  useEffect(() => {
    // Runs after the swap rendered, so the wrapper shows the copy.
    if (
      (!fallenBack.light && !fallenBack.dark) ||
      pendingFailures.current.length === 0
    ) {
      return;
    }
    const wrapper = getElementById(wrapperId);
    if (!wrapper) {
      return;
    }
    for (const failure of pendingFailures.current) {
      recordExternalImageFallback(failure.event, wrapper, failure.url);
    }
    pendingFailures.current = [];
  }, [fallenBack, wrapperId]);

  const fallbackFor = (variant: Variant): string | undefined =>
    variant === "dark"
      ? (fallbackImg?.dark ?? fallbackImg?.light)
      : fallbackImg?.light;

  const onFailure =
    (variant: Variant) =>
    (event: Event): void => {
      // Swap once: a failing self-hosted copy is our own asset and must
      // still be reported as a failure.
      if (fallenBack[variant] || !fallbackFor(variant)) {
        return;
      }
      const target = event.target;
      pendingFailures.current.push({
        event,
        url:
          target instanceof HTMLImageElement
            ? target.currentSrc || target.src || null
            : null,
      });
      setFallenBack((current) => ({ ...current, [variant]: true }));
    };

  // Keep the hotlinked light URL in SSR HTML so directory badge verifiers see
  // it, then switch the hidden light variant to the local copy once mounted in
  // dark mode (symmetric to useDarkCopy below).
  const useLightCopy =
    fallenBack.light || (Boolean(imgDark) && isMounted && theme === "dark");
  const lightSrc = useLightCopy ? (fallbackFor("light") ?? img) : img;
  // Keep the local dark copy available for first paint. Its hotlink is needed
  // only after the browser resolves the theme and displays the dark badge.
  const useDarkCopy = fallenBack.dark || !isMounted || theme !== "dark";
  const darkSrc =
    imgDark && useDarkCopy ? (fallbackFor("dark") ?? imgDark) : imgDark;

  return (
    <Span id={wrapperId} className="inline-flex items-center">
      <Image
        src={lightSrc}
        alt={alt}
        width={width}
        height={height}
        unoptimized
        onErrorEvent={
          fallbackImg && lightSrc === img ? onFailure("light") : undefined
        }
        className={`${className} ${imgDark ? "block dark:hidden" : "block"}`}
      />
      {darkSrc ? (
        <Image
          src={darkSrc}
          alt={alt}
          width={width}
          height={height}
          unoptimized
          onErrorEvent={
            fallbackImg && darkSrc === imgDark ? onFailure("dark") : undefined
          }
          className={`${className} hidden dark:block`}
        />
      ) : null}
    </Span>
  );
}
