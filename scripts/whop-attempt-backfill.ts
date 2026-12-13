import "next-vibe/platforms/cli/runtime/cli-widget-plugin";

import { parseArgs } from "node:util";

import { z } from "zod";

const usage = [
  "bun scripts/whop-attempt-backfill.ts --account-id biz_… --since YYYY-MM-DD",
  "  --before YYYY-MM-DD   Creation-time upper bound (default: start of this run).",
  "  --cursor CURSOR      Resume the same creation-time window after a known cursor.",
  "  --apply              Write attempts. The default is read-only.",
].join("\n");

const date = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value).toISOString());
const argsSchema = z.object({
  "account-id": z.string().regex(/^biz_[a-z\d_-]+$/iu),
  since: date,
  before: date.optional(),
  cursor: z.string().min(1).optional(),
  apply: z.boolean().optional(),
});

async function main(): Promise<number> {
  try {
    const { values } = parseArgs({
      options: {
        "account-id": { type: "string" },
        since: { type: "string" },
        before: { type: "string" },
        cursor: { type: "string" },
        apply: { type: "boolean" },
        help: { type: "boolean" },
      },
    });
    if (values.help) {
      process.stdout.write(`${usage}\n`);
      return 0;
    }
    const args = argsSchema.safeParse(values);
    if (!args.success) {
      process.stderr.write(`${usage}\n`);
      return 1;
    }
    const before = args.data.before ?? new Date().toISOString();
    if (args.data.since >= before) {
      process.stderr.write(`${usage}\n`);
      return 1;
    }
    const { backfillWhopAttempts } =
      await import("@/payment/providers/whop/attempt-backfill");
    const result = await backfillWhopAttempts({
      accountId: args.data["account-id"],
      since: args.data.since,
      before,
      cursor: args.data.cursor,
      apply: args.data.apply,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.ok ? 0 : 1;
  } catch {
    process.stderr.write(`${usage}\n`);
    return 1;
  }
}

void main().then((exitCode) => process.exit(exitCode));
