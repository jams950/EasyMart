# Deploying StockSync: Supabase + GitHub

| Piece | Runs on |
|---|---|
| PostgreSQL | **Supabase** (managed) |
| Source, tests, image builds, deploys | **GitHub** + **GitHub Actions** + **GitHub Container Registry** |
| 5 API services, 4 Celery workers, beat, nginx gateway, Redis, RabbitMQ | **One Linux server** with Docker (any VPS; 2 vCPU / 4 GB RAM is enough for a demo) |

GitHub Pages cannot run the backend (it serves static files only), so the server runs the containers. The website and the API share one address through the nginx gateway, so login cookies and WebSockets need no extra setup.

## 1. Supabase

1. Create a project and note the database password.
2. **Connect** → copy two connection strings:
   - **Transaction pooler** (port **6543**) → `DATABASE_URL`, with `DB_POOL_MODE=transaction`
   - **Session pooler** (port **5432**) or the direct connection → `MIGRATION_DATABASE_URL`
   Add `?sslmode=require` to both. Plain `postgres://` URLs are fine; StockSync converts them.
3. Use only the database. StockSync keeps its tables in its own schemas (`identity`, `catalog`, `inventory`, `orders`, `analytics`, `platform`), which Supabase's auto-generated Data API does not expose. Do not add them to the exposed schemas.
4. On the Free plan, a project with too little activity for a week is paused. Resume it from the dashboard a day before any demo.

Why transaction mode: every service process, search worker and Celery worker would otherwise keep its own pool of idle connections, more than a small Supabase project allows. In transaction mode StockSync keeps no pool (`NullPool`) and disables prepared statements, which the transaction pooler requires. The full test suite passes in this mode.

## 2. GitHub

1. Push the repository to GitHub (`main` branch).
2. **CI** (`.github/workflows/ci.yml`) runs on every push and pull request: migrations + `alembic check` + seed + `pytest` against PostgreSQL 16 and Redis, then the frontend build, then both Docker image builds.
3. **Deploy** (`.github/workflows/deploy.yml`) runs on every push to `main`: builds and pushes `ghcr.io/<owner>/stocksync-backend` and `ghcr.io/<owner>/stocksync-gateway` (tags `latest` and the commit SHA).
4. To let it also update the server: Settings → Secrets and variables → Actions:
   - secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (a private key whose public key is in the server's `~/.ssh/authorized_keys`), optional `DEPLOY_PATH` (default `~/stocksync`)
   - variable `DEPLOY_ENABLED` = `true`
5. If the repository is private, the server must log in once to pull images: `echo <token> | docker login ghcr.io -u <user> --password-stdin` (a token with `read:packages`), or make the two packages public.

## 3. The server

```bash
git clone https://github.com/<you>/stocksync.git ~/stocksync && cd ~/stocksync
cp .env.cloud.example .env      # fill in GHCR_OWNER, the two Supabase URLs, secrets
docker compose -f docker-compose.cloud.yml up -d
docker compose -f docker-compose.cloud.yml logs -f migrate   # migrations + one-time demo seed
```

Open `http://<server-ip>`. For HTTPS, put the server behind a domain with a TLS proxy (for example Caddy, or Cloudflare in front), then set `COOKIE_SECURE=true` and `CORS_ORIGINS=https://<domain>`.

After that, every `git push` to `main` tests, builds, publishes and redeploys automatically.

## 4. Benchmarks

Run the parallel-search and load benchmarks against a **local** Docker stack, not the cloud one: network latency to Supabase would be mixed into the search timings and hide the effect of parallelism. The cloud deployment demonstrates distribution and availability; the local runs measure speedup.
