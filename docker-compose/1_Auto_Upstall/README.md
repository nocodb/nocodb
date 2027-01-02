# NocoDB Auto-Upstall

Interactive installer for NocoDB on a Linux server. Auto-installs Docker if missing, asks three or four questions, and generates a working docker-compose stack with optional Traefik plus Let's Encrypt SSL.

## Run it

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh)
```

Or, if you've cloned the repo:

```bash
cd nocodb/docker-compose && ./setup.sh
```

## Quick install

No questions asked, bundled Postgres and Redis, local port 8080:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick
```

With HTTPS on your own domain:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --quick \
  --domain=nocodb.example.com --acme-email=ops@example.com
```

## What it asks

| Prompt | Default | Notes |
|---|---|---|
| Domain | detected public IP | Blank or `localhost` selects local mode (port 8080, no SSL). A valid hostname selects production mode (Traefik + Let's Encrypt). An IP selects production-ip mode (port 80, no SSL). |
| Postgres | Bundled | Choose Bundled or Existing. If existing, asks host, port, database, user, password, and SSL mode. |
| Redis | Bundled | Choose Bundled or Existing (URL). |
| Let's Encrypt email | — | Asked only in production mode. |

## What it generates

```
./nocodb/
├── docker-compose.yml      # nocodb + worker + (bundled db/redis) + (optional traefik)
├── docker.env              # NC_DB_JSON_FILE, NC_REDIS_URL, NC_SECURE_ATTACHMENTS, ...
├── nocodb/db.json          # knex-format DB connection, supports custom CA inline
├── update.sh               # docker compose pull && up -d && image prune
└── .gitignore              # excludes secrets and runtime data
```

Postgres, Redis, and NocoDB application data live in Docker-managed named volumes (`nocodb_data`, `postgres_data`, `redis_data`), not in this directory. The generated `nocodb/db.json` is bind-mounted into the container on top of the `nocodb_data` volume so config and data stay separate.

The script chmods `docker.env` and `nocodb/db.json` to `600`. It detects SELinux Enforcing on RHEL-family hosts and applies the `:Z` suffix to bind mounts. A healthcheck on `GET /api/v1/health` is wired into the nocodb service so the worker waits for it to become healthy.

## Backup, restore, and migration

Before running `./update.sh` or moving hosts, back up the database **and** the
files in `nocodb_data`. Run these commands from the generated `nocodb/`
directory. The `db` commands assume bundled Postgres. If you use external
Postgres, replace those commands with your provider's backup and restore steps.

### Back up

Stop the app and worker to keep database records and attachments in sync.
Leave Postgres running. This example restarts both services even if the dump
or archive fails. For the final backup before a move, omit the `trap` line
so the source stays stopped until cutover. Check that each step succeeds.

```bash
(
  set -eu
  umask 077
  backup=$(mktemp -d "$PWD/../nocodb-backup.XXXXXXXX")
  cp -R docker-compose.yml docker.env nocodb "$backup/"
  trap 'docker compose start nocodb worker' EXIT
  docker compose stop nocodb worker
  docker compose exec -T db sh -c \
    'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup/db.sql"
  docker compose run --rm -T --no-deps --entrypoint tar nocodb \
    -C /usr/app/data --exclude=./db.json -czf - . > "$backup/data.tar.gz"
  echo "Backup saved to $backup"
)
```

Copy the backup off the host and keep it private. The Compose file and
`nocodb/db.json` contain credentials. The archive excludes `db.json`
because the first step saves that bind-mounted file separately.

### Restore into a fresh stack

Test the backup on an isolated host before upgrading. Copy `docker-compose.yml`,
`docker.env` and the `nocodb/` subdirectory from the backup into a new
deployment directory. Use [the same NocoDB version](#pin-the-image-tag) and
**empty volumes**. In that directory, set `backup` to the absolute path of the
backup before running these commands.

```bash
(
  set -eu
  : "${backup:?Set backup to the backup directory}"
  docker compose up -d --wait db
  docker compose exec -T db sh -c \
    'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$backup/db.sql"
  docker compose run --rm -T --no-deps --entrypoint tar nocodb \
    -C /usr/app/data -xzf - < "$backup/data.tar.gz"
  docker compose up -d
)
```

Check a record and an attachment in an existing base before switching traffic.

### Moving the directory on the same host

Compose normally prefixes volume names with the directory name. Renaming
`nocodb/` can make the app appear empty because Compose creates new volumes.
Check `docker volume ls` and `docker compose ls` before moving. Preserve the
[project name](https://docs.docker.com/compose/how-tos/project-name/) by
setting `COMPOSE_PROJECT_NAME=nocodb` in the new directory's `.env` if the
original volumes were `nocodb_postgres_data` and `nocodb_nocodb_data`.
Run `docker compose config` locally to verify the resolved volume names
before starting. A project name alone cannot move data to a different host.

## Non-interactive mode

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) \
  --non-interactive \
  --domain=nocodb.example.com \
  --acme-email=ops@example.com \
  --pg=bundled --redis=bundled
```

Run `bash noco.sh --help` for the full flag list. Missing required flags fail fast instead of hanging on a prompt. `--non-interactive` is implied by `--domain=`.

## Pin the image tag

The generated compose uses `nocodb/nocodb:latest`. For production, pin a tag:

```bash
bash <(curl -sSL https://install.nocodb.com/noco.sh) --image-tag=0.264.6 ...
```

You can also edit `docker-compose.yml` after the install.
