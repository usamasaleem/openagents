#!/usr/bin/env python3
"""Load test: 3 people + 6 agents in 3 threads for DURATION seconds (default 60).

Measures latency of posting messages, reading history and uploading files, and
the backend's memory and CPU. Run it against a throwaway backend (see
muzmesh/PHASE15-RELEASE.md), never production: it creates a workspace and
hundreds of messages.

    LOAD_API=http://127.0.0.1:8015 python3 muzmesh/ops/load-test.py <backend pid>
"""
import base64
import json
import os
import random
import statistics
import subprocess
import sys
import threading
import time
import urllib.request

API = os.environ.get("LOAD_API", "http://127.0.0.1:8015")
DURATION = int(os.environ.get("DURATION", "60"))
if "muzmeshcreative.com" in API or ":8480" in API:
    sys.exit("Refusing to load-test production. Start a throwaway backend.")


def req(method, path, body=None, token=None):
    r = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={"Content-Type": "application/json", **({"X-Workspace-Token": token} if token else {})})
    t = time.perf_counter()
    with urllib.request.urlopen(r, timeout=30) as resp:
        data = resp.read()
    return (time.perf_counter() - t) * 1000, json.loads(data)


def main(pid: int) -> None:
    _, ws = req("POST", "/v1/workspaces", {"name": "Load", "agent_name": "agent-0"})
    ws = ws["data"]
    wid, tok = ws["workspaceId"], ws["token"]
    agents = [f"agent-{i}" for i in range(6)]
    for a in agents:
        req("POST", "/v1/join", {"network": wid, "agent_name": a, "token": tok}, tok)
    threads = []
    for i in range(3):
        _, ch = req("POST", "/v1/events", {"network": wid, "type": "network.channel.create", "source": "human:p", "target": "core",
                                           "payload": {"title": f"T{i}", "participants": agents[i * 2:i * 2 + 2]}, "metadata": {}}, tok)
        threads.append((ch["data"].get("metadata") or {}).get("channel_name") or ch["data"]["payload"]["name"])

    lat = {"post_person": [], "post_agent": [], "history": [], "upload": []}
    errors, mem, lock = [], [], threading.Lock()
    stop = time.time() + DURATION

    def rec(kind, f):
        try:
            ms, _ = f()
            with lock:
                lat[kind].append(ms)
        except Exception as e:  # noqa: BLE001
            with lock:
                errors.append(f"{kind}: {e}")

    def person(i):
        ch = threads[i]
        while time.time() < stop:
            rec("post_person", lambda: req("POST", "/v1/events", {"network": wid, "type": "workspace.message.posted", "source": f"human:p{i}",
                "target": f"channel/{ch}", "payload": {"content": f"@agents update {random.random()}"}, "metadata": {}}, tok))
            rec("history", lambda: req("GET", f"/v1/events?network={wid}&channel={ch}&limit=50", token=tok))
            time.sleep(random.uniform(1, 3))

    def agent(j):
        a, ch = agents[j], threads[j // 2]
        while time.time() < stop:
            rec("post_agent", lambda: req("POST", "/v1/events", {"network": wid, "type": "workspace.message.posted", "source": f"openagents:{a}",
                "target": f"channel/{ch}", "payload": {"content": "working... " + "x" * random.randint(50, 2000),
                "message_type": random.choice(["chat", "status"])}, "metadata": {}}, tok))
            if random.random() < 0.15:
                body = ("# notes\n" + "line\n" * random.randint(10, 400)).encode()
                rec("upload", lambda: req("POST", "/v1/files/base64", {"network": wid, "filename": f"{a}-notes.md", "content_type": "text/markdown",
                    "channel_name": ch, "source": f"openagents:{a}", "visibility": "inherit", "content_base64": base64.b64encode(body).decode()}, tok))
            time.sleep(random.uniform(0.3, 1.2))

    def sample():
        while time.time() < stop:
            rss = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
            cpu = subprocess.run(["ps", "-o", "%cpu=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
            if rss:
                mem.append((int(rss) // 1024, float(cpu or 0)))
            time.sleep(2)

    workers = [threading.Thread(target=person, args=(i,)) for i in range(3)]
    workers += [threading.Thread(target=agent, args=(j,)) for j in range(6)] + [threading.Thread(target=sample)]
    for w in workers:
        w.start()
    for w in workers:
        w.join()

    def pct(v, p):
        return round(sorted(v)[min(len(v) - 1, int(len(v) * p))], 1) if v else None

    out = {k: {"n": len(v), "p50_ms": pct(v, .5), "p95_ms": pct(v, .95), "max_ms": round(max(v), 1) if v else None} for k, v in lat.items()}
    out["errors"], out["error_samples"] = len(errors), errors[:3]
    if mem:
        out["backend_rss_mb"] = {"start": mem[0][0], "max": max(m for m, _ in mem), "end": mem[-1][0]}
        out["backend_cpu_pct_avg"] = round(statistics.mean(c for _, c in mem), 1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main(int(sys.argv[1]))
