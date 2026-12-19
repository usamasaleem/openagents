# Fallback production on any always-on host (free options)

Use this only if Workers Paid cannot be activated at $0. It runs the same images as the Cloudflare Worker: Postgres, backend, frontend, a Caddy router and `cloudflared`. Nothing is exposed to the internet except through Cloudflare Tunnel and Access.

Free host that fits (verify current terms before signing up; sign-up and any card check are the owner's): Oracle Cloud Always Free Ampere A1 (up to 4 OCPU, 24 GB RAM, 200 GB disk). A small VM is enough: backend 1-2 GB, Postgres 1 GB, frontend 512 MB.

1. Create the VM (Ubuntu 24.04, arm64 or amd64), install Docker, clone `Muzmesh-Creative/muzmesh-workspace`.
2. `cd muzmesh/cloud/vm && cp env.example .env`, fill the secrets, put the tunnel token in `TUNNEL_TOKEN`.
3. `docker compose up -d --build`. A one-shot `migrate` service runs `alembic upgrade head` before the backend starts.
4. In Zero Trust, point the tunnel's public hostname `ai.muzmeshcreative.com` at `http://edge:80`.
5. Nightly backup: `0 2 * * * docker compose exec -T postgres pg_dump -U muzmesh -Fc muzmesh | age -r <AGE_PUBLIC_KEY> > /tmp/b.age && rclone copyto /tmp/b.age R2:muzmesh-backups/db/$(date +\%F).age`.
6. Cutover = moving the tunnel hostname; rollback = moving it back to the Mac tunnel.

Limits: one host is a single point of failure (the same as the one-instance Container design), and free-tier capacity can be unavailable in a region.
