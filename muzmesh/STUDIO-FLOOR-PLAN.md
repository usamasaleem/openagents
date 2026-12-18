# Studio Floor: layout redesign build plan

Status: step 1 built on branch `muzmesh/studio-floor-rail` 2026-12-18 (local, not deployed). Later steps not started.

## Goal

Replace the 16 flat sidebar items with one workspace organised around three verbs: ask agents for work, watch them do it, approve the results. Departments, people and agents work together on shared projects.

## Target layout

| Destination | What it holds | Replaces |
|---|---|---|
| Today | Decisions waiting on me, handoffs to me, launch progress, recap | Home, Inbox, unread Issues badge |
| Floor | Live wall of agents: screen snapshot, computer, model, status; Pause all | Agents directory, Monitor grid |
| Spaces | Departments (Studio, Sales, Design, Marketing, Dev) with Board / Threads / Files / Automations tabs, a kit panel, the Team roster and the Flow view | Threads, Issues, Business, Team projects, Development |
| Library | Brand, Files, Knowledge, Skills | Files, Knowledge, Skills, Workflows, Routines (routines also appear per space) |
| Focus | Agent chat beside its live computer, trust level, Take over, Pause | Browser view |
| ⌘K / ⌘J | One input for chat, commands and navigation; Control (Usage, Execution, accounts, server) | Usage, Execution, About in the nav |

Rail footer: usage-limit ring and computer-status dot.

## Principles

- No feature is removed; rarely used ones move one level down.
- Build on existing parts: `components/monitor/`, `components/browser/` takeover, `muzmesh/home/`, `muzmesh/business/`, `muzmesh/team/`, `muzmesh/execution/`, the ⌘K palette.
- Keep upstream edits small: new UI goes through the extension registry (`muzmesh/registry.ts`). Expected upstream touch points: `nav-main.tsx`, `app-sidebar.tsx`, `wrapper.tsx`.
- Brand v2 applies. Ship every step first as a labelled experiment on a branch for review.
- Database changes (steps 4 and 5) need the user's explicit approval before they run on the live server. Take a backup first.

## Steps

Each step ships on its own and is reviewed before the next.

### 1. Rail and ⌘K (QUICK to STANDARD, frontend only)
- Icon rail with Today, Floor, Spaces, Library; existing views grouped under them.
- Usage, Execution, About, Skills, Workflows reachable from ⌘K and Settings → Control.
- Rail footer: usage ring, computer dot, server badge.
- Done when: every old view is reachable in at most two clicks or one ⌘K search; affected tests pass; upstream trial merge still clean.

### 2. Today (STANDARD, frontend only)
- Rebuild Home cards into: Needs you (approvals, PR merges, outreach confirmations), Launches (day X of 5, N of 6 this month), While you were away.
- Inbox notifications merge in.
- Done when: approvals can be acted on from Today; nothing shown is fabricated (empty states when data is missing).

### 3. Floor and Focus (DEEP)
- Extend `MonitorGrid` tiles with browser snapshot, computer (cloud, Mac, VM), model and effort, status ordering (waiting on you first), Pause all.
- Focus: chat left, computer right (Browser / Terminal / Preview), Take over, Pause.
- Trust level per computer: Watch only, Ask before acting, Autonomous. Enforced on the backend, audited, default Ask before acting.
- Done when: takeover and pause work on a real connected Mac; trust level blocks actions server-side (tests); isolation between users holds.

### 4. Departments and Team roster (DEEP, migration)
- New tables: `muzmesh_departments` (name, lead) and `muzmesh_department_members` (department, member type person or agent, member id, role). A person can be in several departments.
- Spaces read their members, agents and kit from here; department membership drives space visibility and whose approvals appear in Today.
- Team view: department columns, person and agent cards (round vs square avatars), person card (departments, current work, agents directed, computer, limits).
- Done when: migration tested on a copy of production data; permissions enforced on the backend; real department list from the user loaded.

### 5. Flow: cross-department projects and handoffs (DEEP, migration)
- New tables: `muzmesh_projects` (client, type e.g. launch, start date, length in days, shared thread id) and `muzmesh_handoffs` (project, from department, to department, item, due, blocks, status).
- Flow view: department rows by day columns, handoff arrows, progress states; "This launch" and "All work" zoom levels.
- A won Sales deal can start a launch project from the Launch Kit template (5 days, standard handoffs).
- Handoffs to me and late handoffs that block work appear in Today.
- Done when: a launch can run end to end in the test workspace; late handoffs flag what they block; migration tested and approved.

### 6. Library and cleanup (STANDARD)
- Library with Brand v2, Files, Knowledge, Skills; per-space Automations tab for routines and workflows.
- Remove the old nav entries once their new homes are verified. Update CODEMAP.md, CUSTOMIZATIONS.md, ROADMAP.md.

## Open questions for the user
- The real department list and who belongs to each (people and agents).
- Who approves what: per department lead, or the owner for everything?
- Default trust level for agents on personal Macs.
- Should Flow cover only Launch Kit projects at first, or all client work?

## Design reference
Interactive mockup: Studio Floor screens 1–6 and the old-to-new map (shared in chat 2026-12-18; to be committed under the Muzmesh-Creative `docs/assets/web/` with the experiment branch).
