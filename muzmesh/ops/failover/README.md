# Standby failover to AWS

The Mac is primary. The VM `muzmesh-failover` stays stopped until the Mac stops checking in.

| Piece | Where it runs | What it does |
|---|---|---|
| `agent.sh` | Mac, every 3 min (`com.muzmesh.stable.failover`) | heartbeat; yields the tunnel during a failover; snapshot every 15 min |
| `worker/` | Cloudflare `muzmesh-failover-watcher` (cron, 1 min) | starts the VM after 10 min without a heartbeat (each heartbeat is a KV write; free plan allows 1,000 a day) |
| `vm-boot.sh` | VM, `muzmesh-failover.service` | if a failover is active: restore the snapshot, join the `muzmesh-stable` tunnel |
| `return.sh` | Mac, by hand | copy AWS data back, make the Mac primary, stop the VM |
| `sync-vm.sh` | Mac, by hand after `muzmesh update` | put the current release on the VM |

Live copies and keys are in `~/MuzMesh/failover` (mode 700, never in git). The VM-only compose override, tunnel config and
systemd unit are the `vm-*` files and `muzmesh-failover.service`.

Before stopping the Mac app or tunnel on purpose for more than a few minutes, disarm the watcher:

    cd ~/MuzMesh/failover && . ./watcher.env && curl -X POST -H @auth.header $WATCHER_URL/disarm   # /reset arms it again

Limits: up to 15 minutes of data can be lost in a takeover; uploaded files are not copied; agents running on the Mac
are down while the Mac is down; the Mac does not take the site back until `return.sh` runs.
