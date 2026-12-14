import "server-only";

import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import type { ResolvedToolPermissions } from "next-vibe/execute-tool/repository/guards";

import type { SystemPromptServerParams } from "./types";

/**
 * Prompt fragments that name tools must name only tools this context may call.
 * The execute-tool preflight resolves the same cascade (favorite -> skill ->
 * folder -> role defaults); a fragment that skips it sends the model to a tool
 * the preflight then refuses. Prod 2026-12-11 16:14/16:17: two skills whose
 * whitelists (20 and 8 tools) leave out describe_image followed the media and
 * web sections, called describe_image through execute-tool and were refused
 * with "not_in_whitelist" ("execute-tool denied by permission cascade").
 *
 * One prompt build shares a single toolExecutionContext object, so the
 * resolution runs once per build no matter how many fragments ask.
 */
const resolvedPerContext = new WeakMap<
  ToolExecutionContext,
  Promise<ResolvedToolPermissions>
>();

export function resolvePromptToolPermissions(
  params: SystemPromptServerParams,
): Promise<ResolvedToolPermissions> {
  const tec = params.toolExecutionContext;
  const cached = resolvedPerContext.get(tec);
  if (cached) {
    return cached;
  }
  const resolving = (async (): Promise<ResolvedToolPermissions> => {
    const { ExecuteToolGuards } =
      await import("next-vibe/execute-tool/repository/guards");
    return ExecuteToolGuards.resolveToolPermissions({
      favoriteId: tec.favoriteId,
      skillId: tec.skillId ?? params.skillId ?? undefined,
      availableToolsOverride: tec.availableToolsOverride,
      pinnedToolsOverride: tec.pinnedToolsOverride,
      user: params.user,
      rootFolderId: params.rootFolderId,
      logger: params.logger,
      applyAiPreferences: true,
    });
  })();
  resolvedPerContext.set(tec, resolving);
  return resolving;
}

/** Returns a predicate: may this prompt's model call `toolAlias`? */
export async function promptToolFilter(
  params: SystemPromptServerParams,
): Promise<(toolAlias: string) => boolean> {
  const [permissions, { ExecuteToolGuards }] = await Promise.all([
    resolvePromptToolPermissions(params),
    import("next-vibe/execute-tool/repository/guards"),
  ]);
  return (toolAlias) =>
    ExecuteToolGuards.checkToolPermission(toolAlias, permissions) === null;
}
