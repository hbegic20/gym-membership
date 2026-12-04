# 001 · The monorepo: pnpm workspaces, Turborepo, shared config

**In one sentence:** the repo is one pnpm workspace where every app and package is a folder, Turborepo runs tasks (lint, typecheck, test, build) across them in the right order and skips work that hasn't changed, and `@gym/config` holds the TypeScript and ESLint rules everyone shares.

```mermaid
flowchart LR
  ROOT["pnpm lint (root package.json)"] --> TURBO["turbo run lint"]
  TURBO --> HASH{"inputs changed<br/>since last run?"}
  HASH -->|no| CACHE[("replay from .turbo cache<br/>FULL TURBO")]
  HASH -->|yes| RUN["run each package's own<br/>lint script"]
  RUN -. extends .-> CFG["@gym/config<br/>eslint/base.mjs · tsconfig/base.json"]
  RUN --> SAVE[("save result to cache")]
```

## Terms

- **Monorepo:** several apps and libraries in one Git repository, so one change can touch the API and the web app together.
- **Workspace:** pnpm's name for that. `pnpm-workspace.yaml` lists the folders (`apps/*`, `packages/*`). A dependency written as `"@gym/config": "workspace:*"` is a link to the local folder, not a download from npm.
- **Task graph:** Turborepo's map of which task must run before which. `"dependsOn": ["^build"]` means "first build every package I depend on" (the `^` means dependencies, not this package).
- **Cache:** Turborepo hashes a task's inputs (files, dependencies, env). Same hash as last time, so it replays the saved output instead of running again.
- **Flat config:** ESLint's config format, one array of objects in `eslint.config.mjs`; later objects override earlier ones.

## Walk through the files

1. `package.json` (root): pins `pnpm@12.8.1` and Node 22, and every script just calls `turbo run <task>`. The root never holds app code.
2. `pnpm-workspace.yaml`: tells pnpm where the packages live.
3. `turbo.json`: `build` depends on `^build` and caches `dist/` and `.next/`. `dev` is `persistent` (keeps running) and never cached. `lint` and `typecheck` produce no files, so `outputs: []`.
4. `packages/config/tsconfig/base.json`: strict TypeScript. `noUncheckedIndexedAccess` makes `list[0]` typed as `T | undefined`, which forces you to handle the empty list. `exactOptionalPropertyTypes` stops `{ note: undefined }` passing as "no note".
5. `packages/config/eslint/base.mjs`: recommended JS rules, `typescript-eslint` strict, Prettier last so the two tools don't fight, and two `no-restricted-imports` rules that turn our architecture into errors:
   - `@gym/shared/src/money` → error: import a package only from its index.
   - `@gym/db` inside `apps/web` → error: the web app talks to the API, never the database.
6. `eslint.config.mjs` (root): re-exports the shared config so the format hook and your editor lint any file from the root.

## Why this way

- **pnpm + Turborepo** vs Nx: Nx can do more (generators, project graph UI), but it brings its own concepts. Turborepo is one JSON file on top of normal `package.json` scripts.
- **TypeScript 6.0.3, not 7:** TypeScript 7 is out, but `typescript-eslint` and `eslint-config-next` only support `<6.1`. A newer compiler that breaks the linter is a bad trade.
- **Packages export TypeScript source** (no build step for `@gym/shared` and friends): fewer moving parts, no "forgot to rebuild" bugs. The cost appears when the API runs as plain Node in production; we handle it when we set up `apps/api`.
- **Prettier skips Markdown and `.claude/`:** those are hand-written docs; reformatting them would create noise in every diff.

## What could go wrong

- Someone imports a package's internals or `@gym/db` from the web app. ESLint fails (checked with a probe file in both apps).
- A stale cache hides a failure. Turborepo includes the lockfile and config files in its hash; `turbo run lint --force` ignores the cache if you ever doubt it.
- Two TypeScript versions in one repo give confusing errors. The root pins one version, and `@gym/config` declares `typescript: >=6.0 <6.1` as a peer dependency so pnpm warns on a mismatch.

## Exercise

Add a `clean` task that deletes `dist`, `.next` and `.turbo` in every package, run through Turbo with `pnpm clean`. Then answer: why must it have `"cache": false`?
