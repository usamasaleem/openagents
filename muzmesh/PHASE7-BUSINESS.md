# Phase 7 · Business operations

One modular extension, `business` (backend `app/muzmesh/business/`, frontend `muzmesh/business/`). No upstream files touched; registered in `ROUTERS`, `app/muzmesh/models.py` and `muzmesh/extensions.ts`. Migration 113 adds `muzmesh_business_records`.

## Design

- Every record belongs to a Phase 5 team project. Project membership decides access: owner and members write, viewers read, workspace admins outside the project see nothing. The workspace role still caps rights (a workspace viewer is a viewer everywhere).
- Three pipelines, defined once on the server (`MODULES`) and sent to the UI:
  - Sales: lead, research, outreach draft, review, contacted, proposal, won, lost.
  - Design: brief, exploring, review, approved, delivered.
  - Marketing: idea, drafting, review, scheduled, published.
- Approval: only the project owner can move a record past `review` (or skip over it). `lost` is always open to members.
- A record holds a title, assignee (project member), due date, details, up to 10 http(s) links (assets, Figma, drafts), notes or client feedback (last 100), linked threads (last 20) and history (last 20). Edits carry a revision, so a stale edit gets 409.
- Linked threads are shown only to people who can already see that thread. Linking needs read access to it.
- Delete is owner-only, needs the current revision and asks for confirmation in the UI.
- Management tab: progress by project (records by stage plus team tasks), open work per person, items waiting on your approval, overdue records and recent activity. It covers only the projects you belong to.
- Draft with an agent: pick an online agent, review the prompt, then start a private thread with that agent. The prompt is sent as you and the thread is linked to the record. Prompts tell the agent to draft only. The workspace never sends email, posts, schedules or proposals; people do that themselves. Existing dispatch and device-consent checks still apply.

## Not built (by design, to avoid scope creep)

No import from the MuzMesh Supabase sales records (it would be a data migration, which needs approval), no email or social sending, no file uploads (links only), no deal values or forecasts, no custom stages.

## Verification

Local: 3 new backend tests (membership, admin with no implicit access, approval gate, stale revision, link validation, thread visibility, report scope, owner delete) and 64 Muzmesh backend tests passing; 4 new frontend tests (role controls, approval gating, draft flow, report) and 40 Muzmesh frontend tests passing. The 2 failures are the existing `cloudflare-login` ones. TypeScript is clean and alembic has a single head (113). The schema snapshot test fails as it did before (InsForge snapshot pinned at `015`). Not rendered in a signed-in browser yet, because the local dev app needs Google sign-in.

## Production 2026-12-18

Deployed 93a79be7b → c9c3f4de6 with `muzmesh update` after approval. Pre-update backup taken (local and encrypted off-site). Migration 112 → 113 ran; the table is empty. `/wsapi/ready` 200. Anonymous API call refused (403 locally, Access redirect 302 publicly). Frontend bundle contains the Business view. Pending: a signed-in check with two accounts (create a record, move it to review, owner approves, member denied, draft thread, management tab).
