# Phase 5 · Team collaboration

## Audit

- Channels and threads share Channel storage. The New Thread dialog uses a channel toggle and defaults to private. workspace_mod defaults identified human threads to private and other sources to public. Public means workspace visibility here.
- workspace_mod parses mentions and routes messages. Membership changes check thread settings and agent use. A mention is not consent to run work. Keep node control separate from AgentGrant and resource grants.
- access.py ranks owner, admin, member and viewer (also guest). access_model resolves participants, visibility and grants. Admins can see private metadata and force ownership transfers via thread_access. Admin status alone does not grant private content reads. Test each operation separately, including viewer writes.
- use-thread-projects and personal_settings sync organization per person. Existing project names and assignments are private. Shared projects need separate membership and filtered thread lists.

## Plan

1. Reject private resumes into workspace-visible threads. The existing participant check misses readers outside the invite list.
2. Test role and grant boundaries across reads, writes, mentions and agent dispatch before defaulting fresh team threads to shared. Keep private choice, resumes and personal contexts separate.
3. Add server-synced shared projects with backend project permissions. Reuse knowledge, task assignment, activity and workflows incrementally with access tests.
4. Offer explicit bulk sharing with a preview and per-thread authorization. Never change old visibility by default.

## Phase 5 M2 team defaults and dispatch

Fresh New Thread dialog defaults to workspace visibility, with private choice and private reset on resume. API omissions unchanged. Human chat requires an explicit mention for a teammate’s paired device plus existing permission checks. Verified locally with 96 backend and 7 dialog tests.

## Phase 5 M3 shared projects

Implemented explicit project membership, workspace thread links, shared knowledge, human task assignment, owner review and recent activity. Refresh reads server state. Workspace role caps project rights. Local checks passed for API, three UI roles, types and migration 112 shape. Migration not applied to live data.

### Implementation boundaries

- Open Team projects and create a project. The creator manages access by workspace email. An invited editor can update shared notes and assign human tasks. The assignee submits for review and the owner approves. Workspace admins receive no implicit project access. Viewers can read only invited projects. Activity retains the last 50 changes.
- Refresh or reopen to sync. A revision mismatch rejects the edit. Project links point to active workspace-visible threads only. Agent grants, approval settings and native thread workflows remain in the existing thread controls. Project membership does not authorize execution.
- The fresh New Thread dialog shares with the entire workspace, including guests. Select Private for an invited audience. Legacy API callers retain their defaults. Personal folders are never imported.
- Deployment and migration approved 2026-12-18. Verify with two signed-in browsers on the release candidate: invite, refresh, assign, submit, approve, revoke, verify denial. Use disposable private threads for the sharing test. Never test on real private history. Real-device work remains under Phase 4.

### Local regression record

TypeScript passed. 11 focused frontend tests passed. Full Vitest on Node 25 had 1329 passes and 13 failures. The same five files reproduced all 13 failures on the pre-phase revision 1681c2993. On Node 22 the suite had 1327 passes and 15 failures in the repository baseline areas. Backend selection had 249 passes and the existing InsForge schema snapshot failure. Alembic has one head, 112. The new table matches the model and the upgrade ran in isolated SQLite with JSONB mapped to JSON. See deployment checks below.

## Phase 5 M4 explicit bulk sharing

M1–M4 implemented. Owners review up to 50 eligible private threads and confirm workspace visibility. Server rechecks ownership, title and last activity before a single commit. Local tests only. Migration 112 and deployment pending approval.

### Production 2026-12-18

Updated 0e3eeea4d to fefb26cf9 using muzmesh update. The pre-update backup already contained muzmesh_team_projects. Migration step completed, health OK, four Cloudflare Access redirects verified, both team reads denied anonymous access. Signed-in Dia loaded Team projects and the empty sharing picker with review disabled. No production test records or visibility changes. Only one member available. Cross-account writes, revocation, task review and sharing were tested with isolated fixtures only. Rerun passed 249 targeted backend and 11 frontend tests. Phase 4 device checks remain separate.
