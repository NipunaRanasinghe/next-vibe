/**
 * Migration journal pairing for the deploy gate.
 *
 * drizzle's migrator walks `drizzle/meta/_journal.json` and reads
 * `drizzle/<tag>.sql` for every entry: a tag without its SQL file crashes the
 * app at startup, and a SQL file without a journal entry never runs. Both
 * happen when a commit takes one half of a `vibe dgen` output.
 */

import { z } from "zod";

import { parseError } from "../../core/utils/parse-error";

export const MIGRATIONS_DIR = "drizzle" as const;
export const MIGRATION_JOURNAL_REL = "drizzle/meta/_journal.json" as const;

const journalSchema = z.object({
  entries: z.array(z.object({ tag: z.string().min(1) })),
});

export type MigrationJournalProblem =
  | { kind: "unreadableJournal"; detail: string }
  | { kind: "missingSql"; tag: string }
  | { kind: "unjournaledSql"; tag: string }
  | { kind: "duplicateTag"; tag: string };

/** Every mismatch between the journal and the SQL files beside it. */
export function findMigrationJournalProblems(
  journalJson: string,
  sqlFileNames: string[],
): MigrationJournalProblem[] {
  let parsed: ReturnType<typeof journalSchema.safeParse>;
  try {
    parsed = journalSchema.safeParse(JSON.parse(journalJson));
  } catch (error) {
    return [
      {
        kind: "unreadableJournal",
        detail: parseError(error).message,
      },
    ];
  }
  if (!parsed.success) {
    return [{ kind: "unreadableJournal", detail: parsed.error.message }];
  }

  const sqlTags = new Set(
    sqlFileNames
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.slice(0, -".sql".length)),
  );
  const problems: MigrationJournalProblem[] = [];
  const journalTags = new Set<string>();
  for (const { tag } of parsed.data.entries) {
    if (journalTags.has(tag)) {
      problems.push({ kind: "duplicateTag", tag });
      continue;
    }
    journalTags.add(tag);
    if (!sqlTags.has(tag)) {
      problems.push({ kind: "missingSql", tag });
    }
  }
  for (const tag of [...sqlTags].toSorted()) {
    if (!journalTags.has(tag)) {
      problems.push({ kind: "unjournaledSql", tag });
    }
  }
  return problems;
}

function describeProblem(problem: MigrationJournalProblem): string {
  switch (problem.kind) {
    case "unreadableJournal":
      return `${MIGRATION_JOURNAL_REL} unreadable: ${problem.detail}`;
    case "missingSql":
      return `journal lists ${problem.tag} but ${MIGRATIONS_DIR}/${problem.tag}.sql is missing`;
    case "unjournaledSql":
      return `${MIGRATIONS_DIR}/${problem.tag}.sql has no journal entry`;
    case "duplicateTag":
      return `journal lists ${problem.tag} twice`;
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

/** One line per problem, for the gate's refusal message. */
export function describeMigrationJournalProblems(
  problems: MigrationJournalProblem[],
): string {
  return problems.map(describeProblem).join("; ");
}
