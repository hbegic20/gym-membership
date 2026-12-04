# 002 · Local services: Postgres, Redis and Mailpit in Docker

**In one sentence:** `pnpm services:up` starts the three services the app needs (a database, a job queue store and a fake mail server) in Docker containers, waits until each one reports healthy, and gives the coding agent a database user that can read but never write.

```mermaid
flowchart LR
  subgraph Mac["Your Mac (host ports)"]
    APP["api / worker / psql / redis-cli"]
    MCP["Claude Code db MCP server"]
    BROWSER["browser"]
  end
  subgraph Docker["Docker: compose project gym-membership"]
    PG[("postgres:17<br/>container port 5432")]
    RD[("redis:7.4<br/>container port 6379")]
    MP["mailpit<br/>SMTP 1025 · web 8025"]
    VOL[["volume pgdata"]]
  end
  APP -->|"localhost:5432 as gym"| PG
  MCP -->|"localhost:5432 as readonly"| PG
  APP -->|"localhost:6380"| RD
  APP -->|"SMTP localhost:1025"| MP
  BROWSER -->|"http://localhost:8025"| MP
  PG --- VOL
```

## Terms

- **Image:** a packaged, read-only template (`postgres:17-alpine`). **Container:** a running copy of an image.
- **Port mapping** `"6380:6379"`: host port on the left (your Mac), container port on the right. We use 6380 on the Mac because a Homebrew Redis already holds 6379; inside the container Redis still listens on 6379.
- **Volume:** storage that lives outside the container. `pgdata` keeps the database when containers are stopped or recreated. `docker compose down` keeps it; `docker compose down -v` deletes it.
- **Health check:** a command Docker runs repeatedly (`pg_isready`, `redis-cli ping`). "Started" means the process exists; "healthy" means it answers. `up --wait` returns only when all are healthy.
- **Role:** a Postgres user. **Least privilege:** give each user only the rights it needs.
- **SMTP:** the protocol programs use to send email. **Mail catcher:** Mailpit accepts the email and shows it in a web page instead of delivering it.

## Walk through

1. `package.json` → `services:up` runs `docker compose -f docker/docker-compose.yml up -d --wait`.
2. `docker/docker-compose.yml` defines three services. Postgres gets user `gym`, password `gym`, database `gym_membership`, timezone UTC, and mounts `docker/postgres/init.sql` into `/docker-entrypoint-initdb.d/`.
3. On the **first** start (empty volume), the Postgres image runs every file in that folder. `init.sql` creates the `readonly` role, lets it connect and read, and sets **default privileges** so tables that `gym` creates later are readable too.
4. `.mcp.json` points the agent's database tool at `postgresql://readonly:readonly@localhost:5432/gym_membership`.

What we checked:

| Check | Result |
| --- | --- |
| `docker compose ps` | postgres, redis, mailpit all `healthy` |
| `\du` | roles `gym` (superuser) and `readonly` (no attributes) |
| `gym` creates table `probe`, `readonly` selects from it | 1 row |
| `readonly` inserts into `probe` | `ERROR: permission denied for table probe` |
| `redis-cli -p 6380 ping` | `PONG` |
| email sent with `curl smtp://localhost:1025` | visible at http://localhost:8025 |

## Why this way

- **Docker instead of installing Postgres and Redis on the Mac:** same versions as production, one command to start, no clash with other projects' installs. Trade-off: Docker Desktop uses memory.
- **A separate project port for Redis** instead of stopping Homebrew Redis: nothing to remember when switching projects. Trade-off: the port differs from the Redis default, so `REDIS_URL` must say 6380.
- **A read-only role for the agent:** the agent can inspect data to debug, but a wrong query can't change or delete anything.

## What could go wrong

- **Port already in use:** a container fails to start. `lsof -nP -iTCP:5432 -sTCP:LISTEN` shows who holds the port. Your other projects' Postgres containers also use 5432; run one at a time.
- **Changing `init.sql` later does nothing:** it only runs on an empty volume. To rerun it locally: `pnpm services:down && docker compose -f docker/docker-compose.yml down -v && pnpm services:up`, which deletes all local data.
- **Old `.env`:** if your `.env` was copied before this change, `REDIS_URL` still says 6379 and the app would talk to Homebrew Redis instead. Update it to 6380.
- **`readonly` pointed at staging or production:** never. It's a local-only password; see `SETUP.md`.

## Exercise

Without running anything: why is `GRANT SELECT ON ALL TABLES IN SCHEMA public TO readonly;` alone not enough? When does it run, and which tables exist at that moment? Then prove your answer by checking what `ALTER DEFAULT PRIVILEGES` changed: `docker compose exec postgres psql -U gym -d gym_membership -c '\ddp'`.
