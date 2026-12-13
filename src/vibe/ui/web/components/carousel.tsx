"use client";

import useEmblaCarousel from "embla-carousel-react";
import * as React from "react";

import { useTranslation } from "../../../core/i18n/core/client";
import { cn } from "../../../unified-ui/_shared/cn";
import { scopedTranslation } from "../i18n";
import type { StyleType } from "../utils/style-type";
import { Button } from "./button";
import type { DivKeyboardEvent } from "./div";
import { ArrowLeftIcon } from "./icons/ArrowLeftIcon";
import { ArrowRightIcon } from "./icons/ArrowRightIcon";

// Cross-platform types for Embla Carousel
export interface CarouselApi {
  scrollPrev: () => void;
  scrollNext: () => void;
  canScrollPrev: () => boolean;
  canScrollNext: () => boolean;
}
export type CarouselOptions = Parameters<typeof useEmblaCarousel>[0];
export type CarouselPlugin = Parameters<typeof useEmblaCarousel>[1];

// Carousel
export type CarouselProps = {
  children?: React.ReactNode;
  opts?: CarouselOptions;
  plugins?: CarouselPlugin;
  orientation?: "horizontal" | "vertical";
  setApi?: (api: CarouselApi) => void;
} & StyleType;

// CarouselContent
export type CarouselContentProps = {
  children?: React.ReactNode;
} & StyleType;

// CarouselItem
export type CarouselItemProps = {
  children?: React.ReactNode;
} & StyleType;

type CarouselContextProps = {
  carouselRef: ReturnType<typeof useEmblaCarousel>[0];
  api: ReturnType<typeof useEmblaCarousel>[1];
  scrollPrev: () => void;
  scrollNext: () => void;
  canScrollPrev: boolean;
  canScrollNext: boolean;
  opts?: CarouselOptions;
  plugins?: CarouselPlugin;
  orientation?: "horizontal" | "vertical";
  setApi?: (api: CarouselApi) => void;
  children?: React.ReactNode;
} & StyleType;

const CarouselContext = React.createContext<CarouselContextProps | null>(null);

function useCarousel(): CarouselContextProps {
  const context = React.useContext(CarouselContext);

  if (!context) {
    // oxlint-disable-next-line restricted/restricted-syntax -- Standard React context hook pattern - throw is correct for developer mistakes
    // eslint-disable-next-line i18next/no-literal-string -- Error handling for context
    throw new Error("useCarousel must be used within a <Carousel />");
  }

  return context;
}

function Carousel({
  orientation = "horizontal",
  opts,
  setApi,
  plugins,
  className,
  style,
  children,
}: CarouselProps): React.JSX.Element {
  const [carouselRef, api] = useEmblaCarousel(
    {
      ...opts,
      axis: orientation === "horizontal" ? "x" : "y",
    },
    plugins,
  );
  // Subscribe to embla's select/reInit events and read scroll state as an external store
  const subscribe = React.useCallback(
    (onStoreChange: () => void): (() => void) => {
      if (!api) {
        return (): void => undefined;
      }
      api.on("reInit", onStoreChange);
      api.on("select", onStoreChange);
      return (): void => {
        api.off("reInit", onStoreChange);
        api.off("select", onStoreChange);
      };
    },
    [api],
  );
  const canScrollPrev = React.useSyncExternalStore(
    subscribe,
    (): boolean => api?.canScrollPrev() ?? false,
    (): boolean => false,
  );
  const canScrollNext = React.useSyncExternalStore(
    subscribe,
    (): boolean => api?.canScrollNext() ?? false,
    (): boolean => false,
  );

  const scrollPrev = React.useCallback(() => {
    api?.scrollPrev();
  }, [api]);

  const scrollNext = React.useCallback(() => {
    api?.scrollNext();
  }, [api]);

  const handleKeyDown = React.useCallback(
    (event: DivKeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        scrollPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        scrollNext();
      }
    },
    [scrollPrev, scrollNext],
  );

  React.useEffect(() => {
    if (!api || !setApi) {
      return;
    }

    setApi(api);
  }, [api, setApi]);

  return (
    <CarouselContext.Provider
      value={{
        carouselRef,
        api: api,
        opts,
        orientation:
          orientation || (opts?.axis === "y" ? "vertical" : "horizontal"),
        scrollPrev,
        scrollNext,
        canScrollPrev,
        canScrollNext,
      }}
    >
      <div
        onKeyDown={handleKeyDown}
        className={cn("relative", className)}
        style={style}
        role="region"
        aria-roledescription="carousel"
      >
        {children}
      </div>
    </CarouselContext.Provider>
  );
}

function CarouselContent({
  className,
  style,
  children,
}: CarouselContentProps): React.JSX.Element {
  const { carouselRef, orientation } = useCarousel();

  return (
    <div ref={carouselRef} className="overflow-hidden">
      <div
        className={cn(
          "flex",
          orientation === "horizontal" ? "-ml-4" : "-mt-4 flex-col",
          className,
        )}
        style={style}
      >
        {children}
      </div>
    </div>
  );
}

function CarouselItem({
  className,
  style,
  children,
}: CarouselItemProps): React.JSX.Element {
  const { orientation } = useCarousel();

  return (
    <div
      role="group"
      aria-roledescription="slide"
      className={cn(
        "min-w-0 shrink-0 grow-0 basis-full",
        orientation === "horizontal" ? "pl-4" : "pt-4",
        className,
      )}
      style={style}
    >
      {children}
    </div>
  );
}

export interface CarouselButtonProps {
  variant?:
    | "default"
    | "destructive"
    | "outline"
    | "secondary"
    | "ghost"
    | "link";
  size?: "default" | "sm" | "lg" | "icon" | "unset";
  className?: string;
  suppressHydrationWarning?: boolean;
  role?:
    | "button"
    | "link"
    | "menuitem"
    | "tab"
    | "switch"
    | "checkbox"
    | "radio"
    | "combobox";
  title?: string;
  type?: "button" | "submit" | "reset";
}

function CarouselPrevious(props: CarouselButtonProps): React.JSX.Element {
  const { orientation, scrollPrev, canScrollPrev } = useCarousel();
  const { locale } = useTranslation();
  const { t } = scopedTranslation.scopedT(locale);

  return (
    <Button
      variant={props.variant}
      size={props.size}
      className={cn(
        "absolute  h-8 w-8 rounded-full",
        orientation === "horizontal"
          ? "-left-12 top-1/2 -translate-y-1/2"
          : "-top-12 left-1/2 -translate-x-1/2 rotate-90",
        props.className,
      )}
      role={props.role}
      suppressHydrationWarning={props.suppressHydrationWarning}
      title={props.title}
      type={props.type}
      disabled={!canScrollPrev}
      onClick={scrollPrev}
    >
      <ArrowLeftIcon className="h-4 w-4" />
      <span className="sr-only">
        {t("common.accessibility.srOnly.previousSlide")}
      </span>
    </Button>
  );
}

function CarouselNext(props: CarouselButtonProps): React.JSX.Element {
  const { orientation, scrollNext, canScrollNext } = useCarousel();
  const { locale } = useTranslation();
  const { t } = scopedTranslation.scopedT(locale);

  return (
    <Button
      variant={props.variant}
      size={props.size}
      className={cn(
        "absolute h-8 w-8 rounded-full",
        orientation === "horizontal"
          ? "-right-12 top-1/2 -translate-y-1/2"
          : "-bottom-12 left-1/2 -translate-x-1/2 rotate-90",
        props.className,
      )}
      role={props.role}
      suppressHydrationWarning={props.suppressHydrationWarning}
      title={props.title}
      type={props.type}
      disabled={!canScrollNext}
      onClick={scrollNext}
    >
      <ArrowRightIcon className="h-4 w-4" />
      <span className="sr-only">
        {t("common.accessibility.srOnly.nextSlide")}
      </span>
    </Button>
  );
}

export {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
};
