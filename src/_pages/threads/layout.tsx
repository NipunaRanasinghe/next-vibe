"use client";

import { PageLayout } from "next-vibe/ui/components/page-layout";
import type { JSX, ReactNode } from "react";

export interface ThreadsLayoutData {
  children?: ReactNode;
}

export async function tanstackLoader(): Promise<Record<string, never>> {
  return {};
}

export function TanstackPage({ children }: ThreadsLayoutData): JSX.Element {
  return (
    <PageLayout
      scrollable={false}
      className="flex flex-col h-dvh w-full overflow-hidden"
    >
      {children}
    </PageLayout>
  );
}

export default function ThreadsLayout({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  return <TanstackPage>{children}</TanstackPage>;
}
