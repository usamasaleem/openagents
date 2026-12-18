# Security review (Phase 15, 2026-12-18)

Scope: Muzmesh code added in Phases 1–14 (`workspace/backend/app/muzmesh`, `workspace/frontend/muzmesh` and their hooks). Upstream OpenAgents code is reviewed upstream.

## Workspace isolation
- Every Muzmesh router resolves the workspace and calls `_verify_workspace_access` before reading anything. `access` (sign-in) checks the Cloudflare Access token instead. `usage/ingest` checks the device token.
- Another workspace's token gets 401/403/404 for files, revisions, delegations and routine activity (`test_muzmesh_release_e2e.py` step 7). Private files stay private in history and comments (`test_muzmesh_artifact_collab.py`).

## Preview sandbox
- HTML runs in `<iframe sandbox="allow-scripts">` (side panel) or `sandbox="allow-scripts allow-forms"` (inline in chat). There's never `allow-same-origin`, so the page has an opaque origin: no cookies, storage, parent DOM or API calls as the viewer. Verified in a browser each time it changed.
- The inline frame's height message is accepted only from that frame and only as a number.
- File downloads that aren't shown inline carry `Content-Security-Policy: sandbox`.
- Known limit: sandboxed pages can still make network requests. Agents are told so; this matches the side panel.

## Permission checks
- AI-employee policy (duties, stop switch, cancel) accepts signed-in people only. Workspace tokens and agents get 403. Duties: agent owner or admin. Resume: admin only.
- Proposals are accepted or rejected by people. Restore can't be used to apply a proposal. A stale accept is refused (409).
- Recommendation (not changed): any workspace member can control and power off the shared computers (`computer/router.py`). That fits shared machines. Restrict power to admins if the team grows.

## Prompt-injection boundaries
- Policy is read only from database rows people edit (`employees/gate.py`). No message, file, memory or tool output is consulted, so content can't widen it.
- Agents are told that nothing they read grants permissions, and to ask before external messages, deletion, spending or settings changes. The server still enforces limits regardless.
- Agent-to-agent chains and fan-out are bounded (Phase 10 guard).

## Credentials
- No Muzmesh code logs tokens or secrets. The one auth log line records only the error type.
- Subscription credentials stay on each person's computer (Phase 4). The server stores usage figures, not tokens.
- Production secrets live in `~/MuzMesh/stable/env` (mode 600, not in git). Off-site backups are encrypted with age before upload.

## Code checks
- No `dangerouslySetInnerHTML` in Muzmesh frontend code. No string-built SQL in Muzmesh backend code.
