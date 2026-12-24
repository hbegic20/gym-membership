# Claude Code setup for gym-membership (Članarina)

Copy everything in this folder into the root of the repository (keep the paths), then:

1. **Install tools:** VS Code, Node 22 (`.nvmrc`), pnpm, Docker Desktop, `jq` (the hooks use it) and Claude Code. Open the folder in VS Code and accept "Install recommended extensions".
2. **Make hooks executable** (macOS/Linux): `chmod +x .claude/hooks/*.sh`
3. **Local services:** `cp .env.example .env`, then `docker compose -f docker/docker-compose.yml up -d`. This starts Postgres, Redis and Mailpit and creates the read-only `readonly` database user the agent's MCP server uses (`docker/postgres/init.sql`). Never point `DATABASE_URL_READONLY` at staging or production.
   Then `pnpm install`, `pnpm --filter db migrate` and `pnpm --filter db seed`: an English demo gym (`demo-gym`) with staff logins `owner@demo-gym.test` and `reception@demo-gym.test`, 3 plans and 50 members in every status. It also creates the API's database login from `API_DATABASE_URL`. `pnpm --filter db reset` wipes the local database and runs both again. Seed and reset refuse to run against anything but localhost.
4. **GitHub MCP:** create a fine-grained personal access token for this repo only (issues, pull requests, contents read), then `export GITHUB_PAT=...` in your shell profile. Don't commit it.
5. **Start Claude Code** in the repo root: `claude`. Approve the three MCP servers when asked; check them with `/mcp`.
6. **Try it:**
   - `/new-api-module plans "gym membership plans and prices"`
   - "Use the security-reviewer agent on my branch"
   - "Use the ui-reviewer agent on /admin/plans"
   - "Use the test-writer agent for the payments module"

What each file does:

| File | Purpose |
| --- | --- |
| `CLAUDE.md` | Project rules every session starts with |
| `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md` | Rules for backend and frontend work |
| `.claude/agents/*.md` | security-reviewer, test-writer, ui-reviewer subagents |
| `.claude/skills/new-api-module/` | `/new-api-module` scaffolding skill + code templates |
| `.claude/settings.json` | Hooks (protect files and `.env`, guard git, format + lint after edits), no AI attribution. Claude commits and pushes feature branches; `main`, merge, rebase, reset and force pushes are blocked, and you open and merge the PRs |
| `.claude/hooks/*.sh` | The hook scripts |
| `.mcp.json` | GitHub, Playwright and read-only Postgres MCP servers |
| `.vscode/settings.json`, `.vscode/extensions.json` | Format and lint on save, Tailwind and translation helpers, recommended extensions |
| `.editorconfig`, `.nvmrc`, `.gitignore` | Editor basics, Node version, ignored files (including `.env`) |
| `.env.example` | Every environment variable with a note |
| `docker/docker-compose.yml`, `docker/postgres/init.sql` | Local Postgres, Redis, Mailpit and the read-only user |
| `README.md`, `docs/plan.md`, `docs/architecture.md`, `docs/design-system/` | Project readme, the plan, the architecture and the design system as files the agent can read |
| `docs/adr/0001-…`, `docs/learning/README.md` | First architecture decision, learning notes folder |

Adjust as the project grows: when you correct Claude twice about the same thing, add it to the right CLAUDE.md.
