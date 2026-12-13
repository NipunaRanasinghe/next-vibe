export const AI_RUN_ALIAS = "ai-run" as const;

export function hasAiRunModelSource(input: {
  model?: string;
  skill?: string;
  favoriteId?: string;
  name?: string;
}): boolean {
  return Boolean(
    input.model ||
    input.skill?.trim() ||
    input.favoriteId?.trim() ||
    input.name?.trim(),
  );
}
