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
