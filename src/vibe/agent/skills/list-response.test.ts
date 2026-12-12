import { expect, it } from "bun:test";

import definition from "./definition";
import { skillsListForPageBuild } from "./list-response-compat";

it("keeps open tabs on earlier builds compatible with their strict enum", () => {
  const example = definition.GET.responseSchema.parse(
    definition.GET.examples.responses.listAll,
  );
  expect(skillsListForPageBuild(example, "old-build", null)).toBe(example);
  expect(skillsListForPageBuild(example, "new-build", "new-build")).toBe(example);
  const compatible = skillsListForPageBuild(example, "old-build", "new-build");
  expect(
    compatible.sections.flatMap((section) =>
      section.skills.map((skill) => skill.modelId),
    ),
  ).toEqual([null, null]);
  expect(compatible.sections[0]?.skills[0]?.modelInfo).toBe(
    example.sections[0]?.skills[0]?.modelInfo,
  );
});

it("preserves skill cards when the server catalog is newer than the client catalog", () => {
  const example = definition.GET.responseSchema.parse(
    definition.GET.examples.responses.listAll,
  );
  const section = example.sections[0]!;
  const known = section.skills[0]!;
  const future = {
    ...known,
    modelId: "future-model-3.1",
    modelInfo: "Future Model",
  };
  const response = {
    ...example,
    sections: [{ ...section, skills: [known, future] }],
  };

  const parsed = definition.GET.responseSchema.safeParse(response);

  expect(parsed.success).toBe(true);
  if (parsed.success) {
    expect(parsed.data.sections[0]?.skills).toEqual([
      known,
      { ...future, modelId: null },
    ]);
  }
});

it("still rejects a malformed model id in a skill card", () => {
  const example = definition.GET.responseSchema.parse(
    definition.GET.examples.responses.listAll,
  );
  const section = example.sections[0]!;
  const card = section.skills[0]!;
  expect(
    definition.GET.responseSchema.safeParse({
      ...example,
      sections: [{ ...section, skills: [{ ...card, modelId: 123 }] }],
    }).success,
  ).toBe(false);
});
