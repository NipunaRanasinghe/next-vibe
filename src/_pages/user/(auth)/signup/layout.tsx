import { Div } from "next-vibe/ui/components/div";
import type { JSX, ReactNode } from "react";

export interface SignupLayoutData {
  children?: ReactNode;
}

export async function tanstackLoader(): Promise<Record<string, never>> {
  return {};
}

export function TanstackPage({ children }: SignupLayoutData): JSX.Element {
  return <Div className="w-full">{children}</Div>;
}

export default function SignupLayout({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  return <TanstackPage>{children}</TanstackPage>;
}
