/**
 * Skills Index Generator (domain-co-located).
 *
 * Emits the skill catalog separately from the embedding index so UI consumers
 * can import skill definitions without loading search vectors. Both use the
 * same ordered list of skill IDs from the shared GeneratorContext.
 */

import "server-only";

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import type {
  GeneratorContext,
  GeneratorDefinition,
  GeneratorResult,
} from "next-vibe/core/generators/shared/shared-inputs";
import {
  findFilesRecursively,
  generateFileHeader,
  getRelativeImportPath,
  toImportUrl,
  writeGeneratedFile,
} from "next-vibe/core/generators/shared/utils";
import { parseError } from "next-vibe/core/utils/parse-error";
import { z } from "zod";

import { GENERATED_DIR, getApiDir, VIBE_DIR } from "@/env/paths";

const OUTPUT_FILE = `${GENERATED_DIR}/skills/index.ts`;
const CATALOG_FILE = `${GENERATED_DIR}/skills/catalog.ts`;

/**
 * Real locations of the modules the emitted files import. Both are resolved
 * from the GENERATED file's directory, not this one — hand-written "./config"
 * and "./embedding-type" were computed against this generator and pointed at
 * <generated>/skills/, which holds neither. The embedding files are emitted
 * beside each skill.ts, so their depth varies per skill and must be computed.
 */
const SKILL_CONFIG_MODULE = `${VIBE_DIR}/agent/skills/config.ts`;
const SKILL_EMBEDDING_TYPE_MODULE = `${VIBE_DIR}/agent/skills/embedding-type.ts`;

/** Skill IDs that go into COMPANION_SKILLS (order matters). */
const COMPANION_SKILL_IDS = ["thea", "hermes"] as const;

/** Opt-in flag to call the live embedding API for stale/missing embeddings. */
export const REGENERATE_EMBEDDINGS_ENV = "VIBE_REGENERATE_EMBEDDINGS" as const;

export function shouldRegenerateEmbeddings(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[REGENERATE_EMBEDDINGS_ENV] === "true";
}

export interface SkillEntry {
  exportName: string;
  skillId: string;
  absPath: string;
  isCompanion: boolean;
  /** Resolved systemPrompt captured at scan time — fed to embeddings in-memory. */
  systemPrompt: string;
}

async function extractSkills(
  skillFiles: string[],
  logger: GeneratorContext["logger"],
): Promise<SkillEntry[]> {
  const skills: SkillEntry[] = [];

  for (const skillFile of skillFiles) {
    try {
      const content = readFileSync(skillFile, "utf-8");

      const exportMatch = /export const (\w+): Skill\s*=/.exec(content);
      if (!exportMatch) {
        logger.warn(
          `Could not parse skill file ${basename(skillFile)} - skipping`,
        );
        continue;
      }

      const exportName = exportMatch[1];
      const modSchema = z.object({
        [exportName]: z
          .object({
            id: z.string().optional(),
            systemPrompt: z.string().optional(),
          })
          .optional(),
      });
      const parsedMod = modSchema.safeParse(
        await import(
          /* webpackIgnore: true */ /* turbopackIgnore: true */ toImportUrl(
            skillFile,
          )
        ),
      );
      const parsedEntry = parsedMod.success
        ? parsedMod.data[exportName]
        : undefined;
      const skillId = parsedEntry?.id;

      if (!skillId) {
        logger.warn(
          `Could not parse skill file ${basename(skillFile)} - skipping`,
        );
        continue;
      }

      const isCompanion = (COMPANION_SKILL_IDS as readonly string[]).includes(
        skillId,
      );

      skills.push({
        exportName,
        skillId,
        absPath: skillFile,
        isCompanion,
        systemPrompt: parsedEntry?.systemPrompt ?? "",
      });
    } catch (error) {
      logger.warn(
        `Could not read skill file ${skillFile}: ${parseError(error).message}`,
      );
    }
  }

  return skills.toSorted((a, b) => {
    const companions: readonly string[] = COMPANION_SKILL_IDS;
    const aCompIdx = companions.indexOf(a.skillId);
    const bCompIdx = companions.indexOf(b.skillId);
    if (aCompIdx !== -1 && bCompIdx !== -1) {
      return aCompIdx - bCompIdx;
    }
    if (aCompIdx !== -1) {
      return -1;
    }
    if (bCompIdx !== -1) {
      return 1;
    }
    return a.skillId.localeCompare(b.skillId);
  });
}

function generateCatalog(skills: SkillEntry[]): string {
  const companions = skills.filter((s) => s.isCompanion);
  const nonCompanions = skills.filter((s) => !s.isCompanion);

  const absOutputFile = join(process.cwd(), CATALOG_FILE);

  const header = generateFileHeader(
    "AUTO-GENERATED SKILLS INDEX",
    "generators/skills-index",
    {
      "Skills found": skills.length,
      "Companion skills": companions.map((s) => s.skillId).join(", "),
    },
  );

  const imports = skills
    .map(
      (s) =>
        `import { ${s.exportName} } from "${getRelativeImportPath(s.absPath, absOutputFile)}";`,
    )
    .join("\n");

  const companionNames = companions.map((s) => s.exportName);
  const companionSingleLine = `export const COMPANION_SKILLS: Skill[] = [${companionNames.join(", ")}];`;
  const companionList =
    companionSingleLine.length <= 80
      ? companionNames.join(", ")
      : companions.map((s) => `  ${s.exportName},`).join("\n");

  const skillIdList = skills.map((s) => `  "${s.skillId}",`).join("\n");

  return `${header}

/* eslint-disable prettier/prettier */
/* eslint-disable simple-import-sort/imports */

import type { Skill } from "${getRelativeImportPath(SKILL_CONFIG_MODULE, CATALOG_FILE)}";

${imports}

export const COMPANION_SKILLS: Skill[] = [${companionSingleLine.length <= 80 ? companionList : `\n${companionList}\n`}];

export const DEFAULT_SKILL_IDS = [
${skillIdList}
] as const;

export type DefaultSkillId = (typeof DEFAULT_SKILL_IDS)[number];

export const DEFAULT_SKILLS: Skill[] = [
  ...COMPANION_SKILLS,
${nonCompanions.map((s) => `  ${s.exportName},`).join("\n")}
];
`;
}

export function generateEmbeddingIndex(
  skills: readonly SkillEntry[],
  options?: {
    cwd?: string;
    fileExists?: (path: string) => boolean;
  },
): string {
  const cwd = options?.cwd ?? process.cwd();
  const fileExists = options?.fileExists ?? existsSync;
  const absOutputFile = join(cwd, OUTPUT_FILE);

  const embeddingImports: string[] = [];
  const embeddingEntries: string[] = [];

  for (const s of skills) {
    const embeddingPath = s.absPath.replace(/skill\.ts$/, "skill.embedding.ts");
    if (fileExists(embeddingPath)) {
      embeddingImports.push(
        `import { embedding as ${s.exportName}Embedding } from "${getRelativeImportPath(embeddingPath, absOutputFile)}";`,
      );
      embeddingEntries.push(`  ${s.exportName}Embedding,`);
    } else {
      embeddingEntries.push("  undefined,");
    }
  }

  const importBlock =
    embeddingImports.length > 0 ? `\n\n${embeddingImports.join("\n")}` : "";

  return `${generateFileHeader("AUTO-GENERATED SKILL EMBEDDING INDEX", "generators/skills-index")}

/* eslint-disable prettier/prettier */
/* eslint-disable simple-import-sort/imports */

import type { SkillEmbedding } from "${getRelativeImportPath(SKILL_EMBEDDING_TYPE_MODULE, OUTPUT_FILE)}";${importBlock}

export * from "./catalog";

export const DEFAULT_SKILL_EMBEDDINGS: (SkillEmbedding | undefined)[] = [
${embeddingEntries.join("\n")}
];
`;
}

/**
 * Write both indexes from the same ordered skill list.
 * Returns the resolved skills so the embeddings pass can consume them in-memory
 * (no re-import of the just-written generated index).
 */
export async function generateSkillsIndex(
  ctx: GeneratorContext,
  preloadedSkills?: readonly SkillEntry[],
): Promise<{ result: GeneratorResult; skills: SkillEntry[] }> {
  const skills = preloadedSkills
    ? [...preloadedSkills]
    : await extractSkills(ctx.files.skill, ctx.logger);
  await writeGeneratedFile(CATALOG_FILE, generateCatalog(skills));
  await writeGeneratedFile(OUTPUT_FILE, generateEmbeddingIndex(skills));

  return {
    result: {
      summary: `skills index (${skills.length} skills)`,
      counts: { skills: skills.length },
    },
    skills,
  };
}

// ─── Skill embeddings (opt-in refresh; secretless deterministic by default) ─

function readFileSafe(path: string): string {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return "";
  }
}

export function extractHash(fileContent: string): string | null {
  const match = /embeddingHash:\s*["']([a-f0-9]+)["']/.exec(fileContent);
  return match?.[1] ?? null;
}

export function buildSkillEmbeddingFile(
  skillId: string,
  hash: string,
  embeddingStr: string,
  outputFile: string,
): string {
  return `import type { SkillEmbedding } from "${getRelativeImportPath(SKILL_EMBEDDING_TYPE_MODULE, outputFile)}";

/** Generated by \`vibe gen\` - do not edit manually */
export const embedding: SkillEmbedding = {
  skillId: "${skillId}",
  embeddingHash: "${hash}",
  // prettier-ignore
  embedding: ${embeddingStr},
};
`;
}

export interface SkillEmbeddingGenOptions {
  env?: Readonly<Record<string, string | undefined>>;
  readFile?: (path: string) => string;
  writeFile?: (path: string, content: string) => void;
  computeHash?: (path: string, content: string) => string;
  embedText?: (text: string) => Promise<number[] | null>;
}

export interface SkillEmbeddingGenSummary {
  total: number;
  generated: number;
  cached: number;
  pending: number;
}

export async function generateSkillEmbeddings(
  ctx: GeneratorContext,
  skills: readonly SkillEntry[],
  options?: SkillEmbeddingGenOptions,
): Promise<SkillEmbeddingGenSummary> {
  const { logger } = ctx;
  const regenerate = shouldRegenerateEmbeddings(options?.env);
  const readFile = options?.readFile ?? readFileSafe;
  const writeFile =
    options?.writeFile ??
    ((path: string, content: string): void => {
      writeFileSync(path, content, "utf-8");
    });

  const computeHash =
    options?.computeHash ??
    (await import("../cortex/embeddings/service")).computeEmbeddingHash;

  interface PendingSkill {
    skillId: string;
    path: string;
    content: string;
    hash: string;
    embeddingFile: string;
  }

  const pendingWork: PendingSkill[] = [];
  let cached = 0;
  let total = 0;

  for (const skill of skills) {
    const { skillId, systemPrompt, absPath } = skill;
    total++;

    const path = `/skills/default/${skillId}.md`;
    const content = `# ${skillId}\n\n${systemPrompt}`;
    const hash = computeHash(path, content);

    const embeddingFile = join(dirname(absPath), "skill.embedding.ts");
    const existingHash = extractHash(readFile(embeddingFile));

    if (existingHash === hash) {
      cached++;
      continue;
    }

    pendingWork.push({ skillId, path, content, hash, embeddingFile });
  }

  if (pendingWork.length === 0 || !regenerate) {
    if (pendingWork.length > 0) {
      logger.debug(
        `  ${pendingWork.length} skill embedding(s) pending refresh (run ${REGENERATE_EMBEDDINGS_ENV}=true vibe gen --force to update)`,
      );
    }
    return { total, generated: 0, cached, pending: pendingWork.length };
  }

  let embedText = options?.embedText;
  if (!embedText) {
    const { generateEmbedding } = await import("../cortex/embeddings/service");
    // Build-time skill embedding generation — no stream; thread-less root runs live.
    const { rootlessToolExecutionContext } =
      await import("next-vibe/core/execution-context");
    const rootCtx = rootlessToolExecutionContext();
    embedText = (text: string): Promise<number[] | null> =>
      generateEmbedding(text, rootCtx);
  }

  let generated = 0;
  let pending = 0;

  for (const item of pendingWork) {
    const textToEmbed = `${item.path}\n\n${item.content}`;
    const embedding = await embedText(textToEmbed);

    if (!embedding) {
      logger.warn(`  skipped (API unavailable): ${item.skillId}`);
      pending++;
      continue;
    }

    const embeddingStr = `[${embedding.map((v) => Number(v.toPrecision(15))).join(",")}]`;
    writeFile(
      item.embeddingFile,
      buildSkillEmbeddingFile(
        item.skillId,
        item.hash,
        embeddingStr,
        item.embeddingFile,
      ),
    );

    generated++;
    logger.debug(`  embedded: ${item.skillId}`);
  }

  return { total, generated, cached, pending };
}

export const generator: GeneratorDefinition = {
  key: "skills",
  phase: "default",
  needs: {},
  cacheKey: "skills-index",
  findInputs(live) {
    if (live) {
      return [...live.defaultSkillFiles].toSorted();
    }
    return findFilesRecursively(getApiDir(), "skill.ts");
  },
  /**
   * Both indexes. The individual embedding files written alongside skills are
   * opt-in (VIBE_REGENERATE_EMBEDDINGS=true) so secretless `vibe gen` stays
   * deterministic and never fails or drifts without an embedding API key.
   */
  output: [CATALOG_FILE, OUTPUT_FILE],
  async generate(ctx) {
    const skills = await extractSkills(ctx.files.skill, ctx.logger);
    const emb = await generateSkillEmbeddings(ctx, skills);
    const { result: index } = await generateSkillsIndex(ctx, skills);
    const embParts = [`${emb.generated} embedded`, `${emb.cached} cached`];
    if (emb.pending > 0) {
      embParts.push(`${emb.pending} pending`);
    }
    return {
      summary: `${index.summary}; embeddings (${embParts.join(", ")})`,
      counts: {
        ...index.counts,
        embedded: emb.generated,
        cached: emb.cached,
        pending: emb.pending,
      },
    };
  },
};
