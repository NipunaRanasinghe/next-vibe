import type { JSX } from "react";
import { Image } from "react-native";

import { coreClientEnv as envClient } from "../../../../core/env-client";

/**
 * Uncensored AI Logo for React Native
 */

export function UncensoredAILogo({
  width = 48,
  height = 48,
}: {
  width?: number;
  height?: number;
  className?: string;
}): JSX.Element {
  return (
    <Image
      source={{
        uri: `${envClient.NEXT_PUBLIC_APP_URL}/images/providers/uncensored.ai.png`,
      }}
      style={{ width, height }}
      // oxlint-disable-next-line i18n/no-literal-string -- Non-translatable string
      accessibilityLabel="Uncensored AI"
    />
  );
}
