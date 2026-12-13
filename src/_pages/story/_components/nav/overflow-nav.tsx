"use client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "next-vibe/ui/components/dropdown-menu";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import { MoreHorizontal } from "next-vibe/ui/components/icons/MoreHorizontal";
import { Link } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { usePathname } from "next-vibe/ui/hooks/use-pathname";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import {
  type JSX,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { scopedTranslation } from "../i18n";
import { navLabelTranslation } from "../i18n/nav-labels";
import type { NavChildItem, NavItemType } from "./nav-constants";

interface OverflowNavProps {
  navigationItems: NavItemType[];
  locale: CountryLanguage;
  totalModelCount: number;
}

// Renders a single top-level nav item as a dropdown-menu item (for overflow)
function OverflowNavItem({
  item,
  locale,
  t,
}: {
  item: NavItemType;
  locale: CountryLanguage;
  t: ReturnType<typeof scopedTranslation.scopedT>["t"];
}): JSX.Element {
  if (item.children) {
    return (
      <>
        {item.children.map((child: NavChildItem) => (
          <OverflowChildItem
            key={child.title}
            child={child}
            locale={locale}
            t={t}
          />
        ))}
      </>
    );
  }

  return (
    <Link href={`/${locale}${item.href}`} className="w-full">
      <DropdownMenuItem className="flex items-center gap-2 cursor-pointer">
        {item.icon}
        <Span>{t(item.title)}</Span>
      </DropdownMenuItem>
    </Link>
  );
}

function OverflowChildItem({
  child,
  locale,
  t,
}: {
  child: NavChildItem;
  locale: CountryLanguage;
  t: ReturnType<typeof scopedTranslation.scopedT>["t"];
}): JSX.Element {
  if (child.disabled && child.disabledReason) {
    return (
      <DropdownMenuItem
        key={child.title}
        className="flex items-center gap-2 opacity-50 cursor-not-allowed"
        disabled
      >
        {child.icon}
        <Span>{t(child.title)}</Span>
      </DropdownMenuItem>
    );
  }

  return (
    <Link href={`/${locale}${child.href}`} className="w-full">
      <DropdownMenuItem className="flex items-center gap-2 cursor-pointer">
        {child.icon}
        <Span>{t(child.title)}</Span>
      </DropdownMenuItem>
    </Link>
  );
}

// Renders a top-level nav item inline (visible items)
function InlineNavItem({
  item,
  locale,
  t,
  totalModelCount,
  isActive,
}: {
  item: NavItemType;
  locale: CountryLanguage;
  t: ReturnType<typeof scopedTranslation.scopedT>["t"];
  totalModelCount: number;
  isActive: boolean;
}): JSX.Element {
  if (item.children) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="px-2 py-3 text-sm font-medium transition-colors hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1.5"
          >
            {item.icon}
            {t(item.title)}
            <ChevronDown className="h-4 w-4 ml-0.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-72 bg-white dark:bg-gray-900 shadow-md border rounded-md"
        >
          {item.children.map((child) => {
            if (child.disabled && child.disabledReason) {
              return (
                <DropdownMenuItem
                  key={child.title}
                  className="flex items-center gap-2 opacity-50 cursor-not-allowed"
                  disabled
                >
                  {child.icon}
                  <P className="text-sm">{t(child.title)}</P>
                </DropdownMenuItem>
              );
            }
            return (
              <Link
                key={child.title}
                href={`/${locale}${child.href}`}
                className="w-full font-medium"
              >
                <DropdownMenuItem className="flex items-center gap-2 cursor-pointer">
                  {child.icon}
                  <Div>
                    <P className="text-sm">{t(child.title)}</P>
                    <P className="text-xs text-gray-500 dark:text-gray-400">
                      {t(child.description, { modelCount: totalModelCount })}
                    </P>
                  </Div>
                </DropdownMenuItem>
              </Link>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <Link href={`/${locale}${item.href}`}>
      <Button
        variant={isActive ? "default" : "ghost"}
        className={cn(
          "px-2 py-3 text-sm font-medium transition-colors flex items-center gap-1.5",
          !isActive && "hover:text-blue-600 dark:hover:text-blue-400",
        )}
      >
        {item.icon}
        {t(item.title)}
      </Button>
    </Link>
  );
}

const MORE_BTN_WIDTH = 44; // width of the "..." button incl gap

export function OverflowNav({
  navigationItems,
  locale,
  totalModelCount,
}: OverflowNavProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { t: navLabel } = navLabelTranslation.scopedT(locale);
  const pathname = usePathname() ?? "";
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [visibleCount, setVisibleCount] = useState(navigationItems.length);

  const recalculate = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const containerWidth = container.offsetWidth;
    let usedWidth = 0;
    let count = 0;

    for (let i = 0; i < itemRefs.current.length; i++) {
      const el = itemRefs.current[i];
      if (!el) {
        continue;
      }
      // scrollWidth gives natural width even when the el is hidden via overflow
      const itemWidth = el.scrollWidth + 4; // 4px gap

      const wouldOverflow = usedWidth + itemWidth > containerWidth;
      const hasMoreAfter = i < navigationItems.length - 1;

      if (wouldOverflow) {
        break;
      }

      // If this is the last item that fits but there are more after,
      // reserve space for the "..." button
      const afterThis = navigationItems.length - i - 1;
      const needsMoreBtn = afterThis > 0;
      const availableWithMore = containerWidth - MORE_BTN_WIDTH;

      if (needsMoreBtn && usedWidth + itemWidth > availableWithMore) {
        // This item fits full-width but not when we account for "..." button
        break;
      }

      usedWidth += itemWidth;
      count++;

      if (!hasMoreAfter) {
        break;
      }
    }

    setVisibleCount(count);
  }, [navigationItems.length]);

  useLayoutEffect(() => {
    recalculate();
  }, [recalculate]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const observer = new ResizeObserver(recalculate);
    observer.observe(container);
    // Items grow when the web font swaps in - the container doesn't, so watch them too
    for (const el of itemRefs.current) {
      if (el) {
        observer.observe(el);
      }
    }
    return (): void => observer.disconnect();
  }, [recalculate]);

  const overflowItems = navigationItems.slice(visibleCount);

  return (
    // flex-wrap + one fixed-height row: before hydration measures (SSR, slow
    // fonts) an item that doesn't fit wraps onto the hidden second row
    // instead of being cut in half at the container edge.
    <Div
      ref={containerRef}
      className="flex h-10 w-full flex-wrap content-start items-center gap-x-1 overflow-hidden"
    >
      {navigationItems.map((item, i) => (
        <Div
          key={item.title}
          ref={(el: HTMLDivElement | null) => {
            itemRefs.current[i] = el;
          }}
          className={cn("shrink-0", i >= visibleCount && "invisible absolute")}
        >
          <InlineNavItem
            item={item}
            locale={locale}
            t={t}
            totalModelCount={totalModelCount}
            isActive={
              !item.children &&
              !!item.href &&
              pathname.endsWith(`/${locale}${item.href}`)
            }
          />
        </Div>
      ))}

      {overflowItems.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 h-9 w-9"
              aria-label={navLabel("moreNavigation")}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            {overflowItems.map((item) => (
              <OverflowNavItem
                key={item.title}
                item={item}
                locale={locale}
                t={t}
              />
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </Div>
  );
}
