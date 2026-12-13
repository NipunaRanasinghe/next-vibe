"use client";

/**
 * Lightweight mock ChatBootProvider for landing page chat demo.
 * Provides a mock ChatBootValue so the real chat components
 * can render without the full chat infrastructure.
 */

import { ChatNavigationProvider } from "next-vibe/agent/chat/hooks/chat-navigation-provider";
import type { ChatBootValue } from "next-vibe/agent/chat/hooks/context";
import { ChatBootContext } from "next-vibe/agent/chat/hooks/context";
import messagesDefinitions from "next-vibe/agent/chat/threads/[threadId]/messages/definition";
import type { CreateApiEndpointAny } from "next-vibe/core/definition/endpoint-base";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { JWTPublicPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { Platform } from "next-vibe/platforms/platforms";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import type { ReactWidgetContext } from "next-vibe/unified-ui/_shared/react-types";
import { WidgetContextStoreContext } from "next-vibe/unified-ui/_shared/use-widget-context";
import { createWidgetContextStore } from "next-vibe/unified-ui/_shared/widget-context-store";
import type { UseNavigationStackReturn } from "next-vibe/unified-ui/hooks/use-navigation-stack";
import { NavigationStackProvider } from "next-vibe/unified-ui/hooks/use-navigation-stack";
import type { JSX, ReactNode } from "react";
import { useMemo } from "react";
import { useForm } from "react-hook-form";

/**
 * Identity for demo user bubbles. It must be a guest: a placeholder signed-in
 * user makes their hooks (read-aloud voices) call private APIs with the
 * visitor's guest cookies, and the resulting 403 forces a page reload.
 */
export const STORY_DEMO_VISITOR: JWTPublicPayloadType = {
  isPublic: true,
  leadId: "00000000-0000-0000-0000-000000000000",
  roles: [UserPermissionRole.PUBLIC],
};

const MOCK_CREDITS: ChatBootValue["initialCredits"] = {
  total: 0,
  expiring: 0,
  permanent: 0,
  earned: 0,
  free: 0,
  expiresAt: null,
  capacity: 20,
};

const MOCK_NAVIGATION: UseNavigationStackReturn = {
  push: (): void => {
    /* no-op for demo */
  },
  pop: (): void => {
    /* no-op for demo */
  },
  replace: (): void => {
    /* no-op for demo */
  },
  stack: [],
  canGoBack: false,
  current: null,
  isPushPending: false,
};

const MOCK_ENDPOINT: CreateApiEndpointAny = messagesDefinitions.GET;

export function MockChatProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const logger = useLogger();
  const form = useForm();
  const widgetStore = useMemo(() => {
    const scopedT = MOCK_ENDPOINT.scopedTranslation.scopedT(defaultLocale);
    return createWidgetContextStore<
      CreateApiEndpointAny,
      ReactWidgetContext<CreateApiEndpointAny>
    >({
      locale: defaultLocale,
      isInteractive: false,
      user: STORY_DEMO_VISITOR,
      logger,
      platform: Platform.NEXT_PAGE,
      endpoint: MOCK_ENDPOINT,
      endpointFields: MOCK_ENDPOINT.fields,
      disabled: true,
      response: undefined,
      navigation: MOCK_NAVIGATION,
      t: (key, params) => scopedT.t(key, params),
      form,
    });
  }, [logger, form]);

  const mockValue = useMemo(
    (): ChatBootValue => ({
      initialCredits: MOCK_CREDITS,
      rootFolderPermissions: { canCreateThread: false, canCreateFolder: false },
      initialFoldersData: null,
      initialThreadsData: null,
      initialRootFolderId: DefaultFolderId.PRIVATE,
      initialMessagesData: null,
      initialPathData: null,
      initialSettingsData: null,
      initialSkillData: null,
      initialPublicFeedData: null,
      initialThreadId: null,
      initialFolderContentsData: null,
      initialSubFolderContentsData: null,
      initialSubFolderId: null,
    }),
    [],
  );

  return (
    <WidgetContextStoreContext.Provider value={widgetStore}>
      <ChatBootContext.Provider value={mockValue}>
        <NavigationStackProvider>
          <ChatNavigationProvider
            activeThreadId={null}
            currentRootFolderId={DefaultFolderId.PRIVATE}
            currentSubFolderId={null}
            leafMessageId={null}
            isEmbedded={false}
          >
            {children}
          </ChatNavigationProvider>
        </NavigationStackProvider>
      </ChatBootContext.Provider>
    </WidgetContextStoreContext.Provider>
  );
}
