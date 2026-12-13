/**
 * Chat System Constants
 * Centralized constants for chat system including storage keys, limits, and defaults
 */

import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import {
  filterUserPermissionRoles,
  UserRole,
} from "next-vibe/identity/roles/enum";

import {
  DEFAULT_AI_PINNED_IDS,
  DEFAULT_WEB_PINNED_IDS,
} from "@/generated/endpoints/meta/default-pins";

import { MAX_CHAT_CONTEXT_WINDOW } from "../ai-stream/vision-models.generated";
import {
  CORTEX_DELETE_ALIAS,
  CORTEX_EDIT_ALIAS,
  CORTEX_LIST_ALIAS,
  CORTEX_MKDIR_ALIAS,
  CORTEX_MOVE_ALIAS,
  CORTEX_READ_ALIAS,
  CORTEX_SEARCH_ALIAS,
  CORTEX_TREE_ALIAS,
  CORTEX_WRITE_ALIAS,
} from "../cortex/constants";

/**
 * Storage keys for localStorage persistence
 */
export const STORAGE_KEYS = {
  FAVORITE_CHARACTERS: "chat-favorites-v2",
  FAVORITE_MODELS: "chat-favorite-models",
  RECENT_SELECTIONS: "chat-recent-selections",
  DEFAULT_BUDGET: "chat-default-budget",
  /** The first-run selector onboarding auto-opened once on this device. */
  SELECTOR_ONBOARDING_SHOWN: "chat-selector-onboarding-v3",
  /** Last UUID skillId that a public user favorited - used for signup attribution */
  LAST_ATTRIBUTED_SKILL: "chat-last-attributed-skill",
} as const;

/** Same char/token ratio the server's token estimator uses (token-estimator.ts). */
const CHARS_PER_TOKEN = 3.5;

/**
 * Server-side (zod schema) content length cap. The schema is built once at
 * module load with no per-request model context, so it MUST be sized off the
 * LARGEST context window across every chat model - otherwise a legitimate
 * paste for a large-context model would be rejected outright by the API
 * before ever reaching model-aware handling. This is only the outer
 * "never silently reject" gate; the actual per-request cap enforced in the
 * UI is the SELECTED model's own context window (getAgentMessageMaxLength).
 */
export const AGENT_MESSAGE_LENGTH = Math.floor(
  MAX_CHAT_CONTEXT_WINDOW * CHARS_PER_TOKEN,
);

/**
 * Chat input max length for the CURRENTLY SELECTED model, in characters.
 * Every model has a contextWindow (models.ts always resolves one - see
 * getChatModelById), so this is never a "no model" case in practice; it
 * exists only to satisfy the type while a model id hasn't loaded yet on the
 * very first render; the widest window is used at that instant (never a
 * SMALLER, silently-truncating number) — but recomputes to the real
 * selected model's window on the next render.
 */
export function getAgentMessageMaxLength(
  contextWindow: number | null | undefined,
): number {
  if (!contextWindow) {
    return AGENT_MESSAGE_LENGTH;
  }
  return Math.floor(contextWindow * CHARS_PER_TOKEN);
}

/**
 * Convenience wrapper: derive role flags from a JWT payload and return the
 * role-appropriate default AI-pinned tool IDs.
 * Reads from the generated default-pins.ts - no manual alias lists needed.
 */
export function getDefaultToolIdsForUser(
  user: JwtPayloadType,
): readonly string[] {
  return defaultPinsForUser(DEFAULT_AI_PINNED_IDS, user);
}

/** Role defaults include each permission role carried by the current viewer. */
export function getDefaultWebPinnedIdsForUser(
  user: JwtPayloadType,
): readonly string[] {
  return defaultPinsForUser(DEFAULT_WEB_PINNED_IDS, user);
}

function defaultPinsForUser(
  registry: Readonly<Record<string, readonly string[]>>,
  user: JwtPayloadType,
): string[] {
  const roles = user.isPublic
    ? [UserRole.PUBLIC]
    : filterUserPermissionRoles(user.roles);
  return [...new Set(roles.flatMap((role) => registry[role] ?? []))];
}

/**
 * Folder-aware default pinned tool IDs.
 * Incognito and public folders strip all cortex tools from the defaults
 * because cortex requires authenticated server-side storage.
 */
const CORTEX_EXCLUDED_FOLDERS: ReadonlySet<string> = new Set([
  DefaultFolderId.INCOGNITO,
  DefaultFolderId.PUBLIC,
]);

export function getDefaultToolIdsForFolder(
  user: JwtPayloadType,
  rootFolderId: string,
): readonly string[] {
  const base = getDefaultToolIdsForUser(user);
  if (CORTEX_EXCLUDED_FOLDERS.has(rootFolderId)) {
    const cortexAliases = new Set([
      CORTEX_LIST_ALIAS,
      CORTEX_READ_ALIAS,
      CORTEX_WRITE_ALIAS,
      CORTEX_EDIT_ALIAS,
      CORTEX_MKDIR_ALIAS,
      CORTEX_MOVE_ALIAS,
      CORTEX_DELETE_ALIAS,
      CORTEX_TREE_ALIAS,
      CORTEX_SEARCH_ALIAS,
    ]);
    return base.filter((id) => !cortexAliases.has(id));
  }
  return base;
}

/**
 * Get the effective default AI-pinned tool IDs based on user role and environment.
 * Reads from the generated default-pins.ts. In local mode, the ADMIN role already
 * includes sql and rebuild from their defaultAiPinned flags.
 */
export function getDefaultToolIds(
  isAdmin?: boolean,
  isCustomer?: boolean,
): readonly string[] {
  const effectiveAdmin = isAdmin ?? false;
  if (effectiveAdmin) {
    return DEFAULT_AI_PINNED_IDS[UserRole.ADMIN] ?? [];
  }
  if (isCustomer) {
    return DEFAULT_AI_PINNED_IDS[UserRole.CUSTOMER] ?? [];
  }
  return DEFAULT_AI_PINNED_IDS[UserRole.PUBLIC] ?? [];
}
