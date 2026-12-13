"use client";

import { useEffect } from "react";
import { create } from "zustand";

import { platform } from "../../../core/env-client";

interface TouchDeviceStore {
  isTouch: boolean;
  isInitialized: boolean;
  initialize: () => void;
}

const useTouchDeviceStore = create<TouchDeviceStore>((set, get) => {
  const checkTouch = (): void => {
    const hasTouch =
      "ontouchstart" in window ||
      navigator.maxTouchPoints > 0 ||
      ("msMaxTouchPoints" in navigator &&
        typeof navigator.msMaxTouchPoints === "number" &&
        navigator.msMaxTouchPoints > 0);

    set({ isTouch: hasTouch, isInitialized: true });
  };

  return {
    isTouch: false,
    isInitialized: false,

    initialize: (): void => {
      if (get().isInitialized) {
        return;
      }

      if (platform.isReactNative) {
        set({ isTouch: true, isInitialized: true });
        return;
      }

      if (typeof window === "undefined") {
        return;
      }

      checkTouch();

      window.addEventListener("resize", checkTouch);
    },
  };
});

export function useTouchDevice(): boolean {
  const isTouch = useTouchDeviceStore((state) => state.isTouch);
  const initialize = useTouchDeviceStore((state) => state.initialize);

  useEffect(() => {
    initialize();
  }, [initialize]);

  return isTouch;
}
