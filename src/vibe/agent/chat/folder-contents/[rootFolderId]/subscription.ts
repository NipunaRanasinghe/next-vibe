import { DefaultFolderId } from "next-vibe/core/execution-context";
import {
  type ChannelDecision,
  type ChannelKind,
  SIGN_IN_REQUIRED_CHANNEL,
} from "next-vibe/core/route/handler-realtime";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";

/** Root-level channel policy shared by the sidebar and the socket resolver. */
export function folderIdToChannelKind(
  user: JwtPayloadType | undefined,
  rootFolderId: DefaultFolderId,
): ChannelKind {
  if (!user) {
    return "deny";
  }
  switch (rootFolderId) {
    case DefaultFolderId.INCOGNITO:
      // Guests receive their own incognito events on their lead-scoped channel.
      return (user.isPublic ? user.leadId : user.id) ? "user" : "deny";
    case DefaultFolderId.PUBLIC:
    case DefaultFolderId.SHARED:
      return user.isPublic ? (user.leadId ? "resource" : "deny") : "resource";
    case DefaultFolderId.PRIVATE:
    case DefaultFolderId.BACKGROUND:
    case DefaultFolderId.REMOTE:
      return !user.isPublic && !!user.id ? "user" : "deny";
    default: {
      const exhaustive: never = rootFolderId;
      return exhaustive;
    }
  }
}

/**
 * The root's decision for the socket resolver: a guest asking for an
 * account-only root (private, background, remote) is told sign-in is required.
 */
export function folderIdToChannelDecision(
  user: JwtPayloadType | undefined,
  rootFolderId: DefaultFolderId,
): ChannelDecision {
  const kind = folderIdToChannelKind(user, rootFolderId);
  if (
    kind === "deny" &&
    user?.isPublic &&
    (rootFolderId === DefaultFolderId.PRIVATE ||
      rootFolderId === DefaultFolderId.BACKGROUND ||
      rootFolderId === DefaultFolderId.REMOTE)
  ) {
    return SIGN_IN_REQUIRED_CHANNEL;
  }
  return { kind };
}
