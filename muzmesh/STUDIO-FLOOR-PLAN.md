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

## Direction update 2026-12-18 (approved by the user; supersedes the target layout above)

The workspace runs MuzMesh only: its sales, marketing, design and development. Clients get their own workspaces if needed, so there are no per-client brand rooms. The interface must not feel technical: business language on the surface, technical detail one level down. Show the right knowledge at the right time.

Concept (clickable): `muzmesh/design/ops-workspace-concept.html`.

- Sidebar: **Brief the team** (primary), **Today** (everything waiting on a yes, all departments), **Departments** (Sales, Marketing, Design, Development, each with a needs-you count and its people and agents), **Company**: Team, Playbook.
- Department page: a feed of work items. Each item: what it is in plain words, who is on it (round avatars for people, square for agents), one action (Approve, Review, See it, Pick). Below: an ask box scoped to the department with suggested requests and @ to add someone.
- Knowledge column on the right: only what the selected item needs, pulled from the Playbook (offer and guarantees and capacity for a proposal; brand voice, banned words, brand-check result and rubric score for a post; lead facts for a call; a plain-words summary with folded technical details for a website change).
- Renames: Threads → Conversations, Issues → Tasks, PRs/previews → "Website change ready · See it · Publish", Routines → Every day / every week, Workflows → Playbooks, Skills/Knowledge → Playbook, agent models/effort/usage → on the agent's card only.
- Floor, Spaces and Library leave the sidebar; the live agent wall moves into Team; technical pages stay reachable one level down and from ⌘K.
- Carry over what is built on `muzmesh/studio-floor-rail`: New task → Brief the team, Needs you → Today, agent department sections → Departments.

Build order:
1. Sidebar and renames (frontend only), on the existing branch.
2. Today with Approve actions.
3. Department feeds and the knowledge column, Sales and Marketing first.
4. Departments stored on the server (database change: needs the user's explicit approval and a backup first).

## System-wide alignment 2026-12-19 (approved; supersedes the step list below where they differ)

Decisions D1-D8 (approved 2026-12-19): nav Option A "Work first" (Brief the team, Today, Chats, Work = Tasks/Projects/What we owe, Departments, Company = Team/Playbook, More; phone tabs Today/Chats/Work/Team); departments stored on the server (migration 115, backup first, after a frontend org-sync stop-gap); a brief goes to the department thread with its manager bot by default; one white primary per screen (the rail's "Brief the team"); house rules worded as advisory until enforcement exists; machine tokens may not write the org chart; browser-only projects removed; Business and Dev tools stay under More.

Steps: 1 shared foundation, 2 navigation, 3 Today, 4 Departments, 5 Chats, 6 Work, 7 remaining screens, 8 phone pass, 9 final QA.

| Step | State |
|---|---|
| 1 Shared foundation | Done (9573b3c65). Dark only app-wide (phones rendered light before); `muzmesh/theme/app.css` maps shadcn variables to workspace tokens and loads Figtree once; pill buttons; page CTAs secondary so each screen has one white primary; Moonstone hexes replaced by `--ws-*` tokens; theme picker removed from the user menu and ⌘K; unused `bots/ideas-view.tsx` deleted. Checks: tsc clean, affected frontend tests 254/254 with no new failures, 0 low-contrast text and no 390px overflow in the captures |
| 2 Navigation | Done (091cb1b95). ⌘K works in studio mode on desktop and phones, and "Brief the team" in it runs the rail's brief flow; rail is Option A (Today, Chats, Work, Departments, Company: Team incl. Manage agents, Playbook; More: Files, Inbox, Business, Dev tools, Browser, Usage); Work = Tasks / Projects / What we owe as header tabs, remembering the last one; phone tabs Today / Chats / Work / Team. Org sync: no save after a failed load, opening the page never saves, an emptying save is refused, several server leads adopt at once (store fix); D6: `PUT /v1/muzmesh/org` refuses machine and agent credentials (403, "Sign in to change the chain of command"). Tests: affected 260 frontend + 8 backend, 0 new failures |
| 3 Today | Done (2ce750391). "Needs you" at the top of Today: approvals this person can decide (upstream ApprovalCard: approve, deny, note; server checks), tasks waiting on an answer (Answer opens the task thread), late and due-today promises (Open, Mark kept, shared with What we owe), unread inbox. Approvals for someone else are one count line. The rail's Today count is the same number. Task list polling is now one shared feed per workspace (rail, Today, What we owe). Not exercised live: the approval rows (no pending approvals in the dev data); covered by a unit test |
| 4 Departments | Done (2a3b7f15b). Departments live on the server (D2): names, order, members, manager bot and owner are the latest `muzmesh.org.updated` record, which already existed, so no migration or backup was needed. The bots store loads them wherever departments show (rail, drawer, Departments page), imports this browser's departments once if the server has none, saves edits with the revision they were based on (a stale one gets 409 and the other person's version is shown), refreshes every 30 seconds, and undoes an edit the server refuses (403 for a bare token). Collapse state and bot icons stay per browser. The server refuses a bot in two departments. House rules say they are instructions bots follow, not a hard lock (D5). Tests: affected 280 frontend + 11 backend, 0 new failures; live: GET 200, token edit 403 and reverted |
| 5 Chats | Done (3e5d479bd). "Brief the team" with a typed brief now offers each department that has bots, the best match marked Suggested (D3). Choosing one opens that department's shared thread ("Sales department"), led by its manager bot with every bot in the department, and puts the brief in the composer as an unsent draft. The thread is found again by title and bots that joined since are added, so each department keeps one thread. Briefing one bot privately (a DM draft) stays below as the other option. Live: thread created once and reused on the second brief; desktop and phone, no overflow, one white primary |
| 6 Work | Done (2965bca83). Browser-only projects removed (D7): Projects reads and writes only the server, and guests see "Sign in to see and make projects" with the sign-in button. The Team board is merged into Projects and retired (it read the same server projects): a project now shows its tasks (assignee submits, owner approves), recent activity, access and linked chats; "Share older threads" sits on the Projects list. Project chat links are stored on the project on the server (the endpoint already supported them), visible to every member, owner links and unlinks; links a browser kept before are moved over once when the owner opens the project. Team in the rail and the phone's Team tab now open Departments ("Your team"). Live: guest Projects and Team on desktop and phone, no overflow. Signed-in, checked later against a copy of the dev database with a test owner (test backend on :8002, `workspace` host alias for 127.0.0.1 so the session restores): project create, task add, submit and approve, legacy chat link moved to the server, unlink and relink, access panel, and a new department saved to the server (PUT 200, new revision). Two fixes came out of it: the Tasks and Recent activity headings were inheriting the room's large heading size, and a task event read "Tasks" instead of "Task added". Note for new members: someone with no bots of their own sees the short rail (Connect Agent, Welcome, Today, Departments, Company, More) |
| 7 Remaining | Done (5641e97c1). Playbook is one area: Playbooks, Skills, Knowledge and Schedules as header tabs (desktop and phone), with each view's own header actions kept ("New workflow" renamed "New playbook"). A Button used as a menu trigger now also reads as secondary, so Playbooks keeps one white primary. An empty Chats with bots is titled by its thread, not "Onboarding". Today's Needs you says when tasks could not be checked instead of "Nothing needs you". The bot kit's Apps row says apps are set up in the bot's own tools and the workspace does not see them (was "Not reported yet", which implied a report that does not exist). `studio-chat.tsx` moved from upstream `components/chat` to `muzmesh/chats` |
| 8 Phone pass | Done (47ddffb80). On touch screens (pointer: coarse) upstream's small buttons, icon buttons, menu triggers, toggles, tab triggers and the sidebar trigger get a 40px touch area, and the drawer's department toggles, Departments link and add button are 40px; desktop sizes are unchanged. Sweep at 390px (iPhone 13): Today, Chats, Work (Tasks, Projects, What we owe), Team and the drawer have no horizontal overflow and no control under 32px (Tasks had 17, Chats 9, the drawer 8); one white primary at most |
| 9 Final QA | Done. Full sweep, desktop 1440px and phone 390px (Today, Chats, Work tabs, Departments, Playbook tabs, More, brief, ⌘K, four settings pages): no horizontal overflow, at most one white primary per screen, no real low-contrast text (avatar initials on light stones are a metric false positive), no phone control under 32px. ⌘K lists every rail destination plus settings. en-US and zh-CN: the zh catalogue is typed against en, so a clean tsc proves parity. Tests: full frontend suite 1471 passed, 1 failed (`browser-thumbnail`, in the known baseline, untouched); backend Muzmesh 91 passed; `test-affected.sh fa8258ea6` (the whole alignment) 290 frontend + 11 backend, 0 new failures. Follow-up: the "unnamed button" on Settings > General was a metric false positive (three switches labelled with `<label for>`); Playbooks copy (banner, empty state, create/edit dialogs, thread and task pickers) now says playbook in en-US and zh-CN through `muzmesh/messages/overrides.ts` |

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
