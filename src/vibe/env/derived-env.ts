/**
 * Derived env bookkeeping.
 *
 * `defineEnv` writes every validated value back to `process.env` so the
 * process's own children (Vite workers, the Next server, the supervisor) see
 * the same computed state. Those values describe THIS instance: a vibe dev on
 * Atlas writes `IS_PREVIEW_MODE=false`, `NODE_ENV=development`,
 * `VIBE_LOG_FILE=.atlas.log`, and so on.
 *
 * An external program started from a vibe process (a coding agent, an
 * interactive terminal) must not inherit them: its own `vibe` commands would
 * read them as the caller's explicit environment, and caller env wins over the
 * argv-derived defaults. 2026-12-07: a Codex agent launched from Atlas ran
 * `vibe --hermes dev`, inherited `IS_PREVIEW_MODE=false`, booted as Atlas,
 * killed the running Atlas dev and took over `.tmp/.atlas.pid`.
 *
 * `writeEnvToProcess` records every key whose value it changed in
 * `VIBE_DERIVED_ENV_KEYS`; `externalProcessEnv` drops them again, so the
 * external program starts with the environment of the shell that started vibe
 * (plus the unchanged `.env` values, which its own vibe reloads anyway).
 */

import { z } from "zod";

/** Comma-separated names of env keys a vibe process derived and wrote. */
export const DERIVED_ENV_KEYS_VAR = "VIBE_DERIVED_ENV_KEYS";

const processEnvSchema = z.custom<NodeJS.ProcessEnv>(
  (val) => typeof val === "object" && val !== null,
);

type Env = Readonly<Record<string, string | undefined>>;

/** The derived key names recorded in `env`. */
export function readDerivedEnvKeys(env: Env): Set<string> {
  const raw = env[DERIVED_ENV_KEYS_VAR];
  return new Set(
    (raw ?? "")
      .split(",")
      .map((key) => key.trim())
      .filter((key) => key.length > 0),
  );
}

/**
 * Record `keys` as derived in `env` (union with what a parent vibe process
 * already recorded).
 */
export function recordDerivedEnvKeys(
  env: Record<string, string | undefined>,
  keys: Iterable<string>,
): void {
  const all = readDerivedEnvKeys(env);
  for (const key of keys) {
    if (key !== DERIVED_ENV_KEYS_VAR) {
      all.add(key);
    }
  }
  if (all.size > 0) {
    env[DERIVED_ENV_KEYS_VAR] = [...all].toSorted().join(",");
  }
}

/**
 * Environment for an external program started from a vibe process: a copy
 * of `env` without the keys vibe derived for its own instance.
 */
export function externalProcessEnv(env: Env): NodeJS.ProcessEnv {
  const derived = readDerivedEnvKeys(env);
  // Hosts augment `NodeJS.ProcessEnv` with required keys (NODE_ENV); the
  // child gets exactly the keys copied here.
  const entries: [string, string][] = [];
  for (const [key, value] of Object.entries(env)) {
    if (
      value === undefined ||
      key === DERIVED_ENV_KEYS_VAR ||
      derived.has(key)
    ) {
      continue;
    }
    entries.push([key, value]);
  }
  return processEnvSchema.parse(Object.fromEntries(entries));
}
