import { expect, it } from "bun:test";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findTargetByGitTag } from "./release-discovery";

it("matches a tagged package alongside a package without a custom prefix", async () => {
  const directory = await mkdtemp(join(tmpdir(), "release-discovery-"));
  const configPath = join(directory, "release.config.mjs");
  const target = { directory, configPath, hasReleaseConfig: true };
  try {
    await writeFile(configPath, 'export default { packages: [{ release: {} }, { release: { tagPrefix: "tools-v" } }] };');
    expect(await findTargetByGitTag([target], "tools-v2")).toEqual(target);
  } finally {
    await unlink(configPath);
    await rmdir(directory);
  }
});
