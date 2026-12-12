import type { SkillListResponseOutput } from "./definition";

export function skillsListForPageBuild(
  skills: SkillListResponseOutput,
  pageBuildId: string,
  deploymentId: string | null,
): SkillListResponseOutput {
  if (deploymentId === null || pageBuildId === deploymentId) {
    return skills;
  }
  // An open tab may still validate this field against its old model enum.
  // Its UI can always render the display fields and the server picks the
  // actual model from the skill independently of this optional price badge.
  return {
    ...skills,
    sections: skills.sections.map((section) => ({
      ...section,
      skills: section.skills.map((skill) => ({ ...skill, modelId: null })),
    })),
  };
}
