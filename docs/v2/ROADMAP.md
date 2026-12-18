# OpenAgents 2.0
## Collaborative Intelligence & Artifact Engine

**Status:** Proposed implementation roadmap | **Baseline:** Phases 1–9 completed, as reported by the owner | **Scope:** Phases 10–15 | **Budget objective:** No new mandatory paid subscriptions

## 1. Executive objective

Evolve the existing OpenAgents application into a shared workspace where human teammates and specialized AI agents communicate, delegate, execute work and collaboratively produce rich, persistent artifacts. Combine the collaborative experience of GrokBot, visual responses of Moonstone, artifact experience of Claude/Orca, and autonomous execution concepts of NuboBot and Hermes. Use OpenBot as a candidate source of reusable open-source components, not as a mandatory runtime or commercial dependency.

The existing application remains the system of record. Do not replace working orchestration, authentication, model routing, shared threads, tools, GitHub integration, deployment or local execution simply to adopt a new framework. Verify each capability in the repository before assuming it exists.

## 2. Product requirements and non-goals

- Multiple human teammates and named AI agents in shared conversations, with private conversations still available.
- Agents have individual instructions, model/reasoning settings, tools, memory scope and execution permissions.
- Humans and agents can mention one another, delegate work, review results and collaborate asynchronously.
- Every model can produce the same rich response types through a model-independent rendering contract.
- Artifacts persist across sessions, can be revised by humans or agents, and can be shared with authorized teammates.
- Preserve execution on each authorized teammate's own computer; keep host execution as an optional separate target if already supported.
- Keep current model/provider configuration and supported authentication flows. Do not assume consumer subscriptions authorize API access, unattended automation or credential sharing.
- No mandatory GrokBot, NuboBot or OpenBot subscription. No mandatory paid sandbox or new hosted database.
- Do not build a second chat application, duplicate existing infrastructure, or introduce unrelated branding work.

## 3. Phase 10 prerequisite: repository and OpenBot audit

Before changing code, inspect the current repository, deployment manifests, schema, auth, event transport, agent runtime, tool adapters, UI, tests and completed phase documentation. Record the current commit and baseline test results. Produce `docs/v2/baseline-audit.md` with file paths, evidence, existing functionality, gaps and migration risks. Confirm which features already exist and which require extensions.

Audit the official OpenBot repository: https://github.com/CopilotKit/OpenBot . Pin the inspected commit. Inspect LICENSE, per-package notices, dependency licenses, backend calls, environment variables and any separately licensed Intelligence service. Do not assume that a root MIT license covers all services, assets or dependencies.

| Candidate | Inspect for | Adoption rule |
|---|---|---|
| Group conversation UI | Threads, participants, message rendering | Reuse only if compatible and independently licensed |
| Bot identities and mentions | Identity models, mention parsing, dispatch | Prefer existing OpenAgents data model; adapt small modules |
| Agent handoffs | Routing, correlation, completion | Reuse only if independent of proprietary runtime |
| Approval and activity UI | Tool events, human decisions | Adapt to existing permission model |
| AG-UI adapters | Event contracts and streaming | Adopt only if useful and compatible |
| Intelligence backend | Runtime and licensing dependencies | Exclude unless separately approved by owner |

For each candidate record source path, commit, license, dependencies, integration effort, maintenance risk and decision: reuse, adapt, reference-only or reject. Preserve required notices. Run a minimal proof of concept with one existing agent before importing substantial code. If OpenBot is incompatible, implement equivalent behavior natively. No phase may depend on obtaining a commercial license without explicit approval.

## 4. Target architecture

```mermaid
flowchart TD
  H[Human teammates] --> W[Existing OpenAgents workspace]
  W --> C[Shared conversation and collaboration layer]
  C --> O[Existing orchestration and model routing]
  O --> M[Supported GPT / Claude / local model adapters]
  O --> E[Authorized local or host execution]
  O --> B[Normalized event stream]
  B --> R[Rich response renderer]
  B --> A[Artifact service and version store]
  R --> W
  A --> W
  C --> P[Permissions and approvals]
  E --> P
  A --> P
```

Use existing database, transport and deployment wherever feasible. Treat AG-UI as an optional interoperability adapter, not the internal source of truth. Separate conversation state, execution state, presentation state and artifact state. All events and actions must be authorized on the server, not merely hidden in the UI.

### Proposed logical entities (map to existing schema first)

| Entity | Essential fields |
|---|---|
| Workspace membership | workspace, user, role, status |
| Agent profile | id, workspace, name, instructions, model, reasoning, allowed tools, execution policy |
| Conversation | id, workspace, visibility, participants, version |
| Message | id, conversation, author type/id, parent, content blocks, timestamp |
| Run | id, conversation, agent, parent run, status, budget, execution target |
| Event | id, run, sequence, type, payload, timestamp, schema version |
| Approval | id, run, action digest, requester, decision, expiry |
| Artifact | id, workspace, conversation, type, title, current revision, access policy |
| Artifact revision | id, artifact, parent revision, author, content reference, checksum |
| Routine | id, owner, agent, trigger, budget, permissions, enabled |

Use additive migrations, indexes for workspace/conversation/time and run/sequence, and unique idempotency keys. Maintain backward compatibility with existing messages and runs. Use existing storage abstractions for larger files.

### Normalized event envelope

```json
{
  "schemaVersion": 1,
  "eventId": "evt_123",
  "workspaceId": "ws_123",
  "conversationId": "conv_123",
  "runId": "run_123",
  "sequence": 12,
  "type": "artifact.updated",
  "payload": {},
  "timestamp": "2026-12-18T00:00:00Z"
}
```

Suggested events: message.started/delta/completed, run.started/progress/completed/failed/cancelled, tool.started/completed, approval.requested/resolved, delegation.created/completed, artifact.created/updated, presence.updated. Persist durable events; keep transient presence and token deltas bounded. Support reconnect, replay, deduplication, cancellation and explicit terminal states. Never stream hidden reasoning or secrets; show user-facing progress summaries and tool status instead.

## 5. Phase 10 — Collaborative workspace

**Goal:** GrokBot-style human and agent collaboration without requiring GrokBot.

### Implementation

1. Complete the prerequisite audit and OpenBot reuse decision.
2. Extend existing shared conversations with participant management, named agents, avatars, presence, threads and replies. Preserve existing visibility defaults where safe; never silently publish private threads.
3. Add a mention picker and canonical participant IDs. Support explicit agent mentions, replies and deliberate team-wide dispatch. Ordinary human messages should not wake every bot.
4. Introduce a delegation contract: task description, parent run, target agent, expected deliverable, allowed tools, deadline/budget, context references and completion status.
5. Implement a bounded dispatcher using existing orchestration. Enforce max depth, fan-out, concurrency, token/time budgets, deduplication and cancellation. Do not allow bots to recursively trigger each other indefinitely.
6. Add shared activity and approvals. Route actions to the authorized user's device or approved host; never silently switch machines or impersonate another member.
7. Implement workspace isolation and agent-specific context retrieval. Agents receive only the information and tools required for the task.

### Example workflow

A human asks @Planner to design a feature. Planner delegates architecture to @Architect and implementation to @Developer after the plan is accepted. Developer posts a pull request reference; @Reviewer reviews it. A human approves the merge through the existing permission system. The entire task tree is visible in the conversation.

### Acceptance criteria

- Three authorized humans and at least two agents can participate in a shared thread.
- Agent mentions route exactly once; duplicate delivery does not start duplicate work.
- Agent-to-agent handoffs complete and return results to the parent task.
- Unauthorized members cannot read or execute another workspace's tasks.
- Cancelled runs stop dispatching new work; offline devices show explicit status.
- Existing private chats, model selection and local execution continue working.

## 6. Phase 11 — Universal rich response engine

**Goal:** Moonstone-style polished inline responses and ChatGPT-style generative UI for every supported model.

### Rendering strategy

Use a versioned structured content contract and a trusted component registry. Prefer the existing frontend design system. Evaluate Vercel JSON Render for React-compatible rendering; evaluate A2UI only if cross-platform declarative UI is needed. Choose one primary schema rather than maintaining two overlapping renderers. AG-UI may carry events but does not replace the renderer.

```json
{
  "version": 1,
  "blocks": [
    {"type": "markdown", "text": "Project status"},
    {"type": "metric", "label": "Completed tasks", "value": 12},
    {"type": "progress", "label": "Implementation", "value": 75},
    {"type": "artifact_ref", "artifactId": "art_123"}
  ]
}
```

### Component catalog

| Priority | Components |
|---|---|
| P0 | Markdown, code, tables, links, file cards, errors, tool activity, progress, approval cards |
| P1 | Metrics, charts, comparisons, timelines, checklists, diagrams, forms, tabs |
| P2 | Interactive calculators, filtered dashboards, expandable layouts, specialized business widgets |

Use Recharts or the existing chart library, Mermaid with strict sanitization for diagrams, and existing UI primitives for layouts. Do not introduce dependencies when equivalent components already exist.

### Agent integration

Provide a structured response tool/schema to capable models. For models without reliable structured output, use a bounded validation/repair path and plain Markdown fallback. Stream text and component events independently. Validate all payloads with a schema library, limit nesting and payload size, and reject unknown component/action types. No arbitrary HTML or JavaScript in ordinary message blocks. Interactive actions use registered action IDs, validated inputs, permission checks and explicit confirmation for consequential changes.

### Design requirements

Consistent typography, spacing, color tokens, dark/light themes, responsive layouts, accessible labels, keyboard navigation, readable loading/error states, and restrained animation. Use inline components for small outputs and an artifact panel for substantial work. Avoid cards for every paragraph. Keep chat scroll stable while streaming.

### Acceptance criteria

- GPT, Claude and a supported local model can render the same fixture schema.
- Charts, tables, diagrams and approval cards render correctly and survive reload.
- Invalid payloads degrade to a readable fallback without crashing.
- Buttons cannot bypass server-side authorization; stale approvals are rejected.
- Existing historical messages render without migration loss.

## 7. Phase 12 — Persistent interactive artifacts

**Goal:** Claude/Orca-style artifacts that can be opened, edited, previewed, exported and revised.

### Artifact types

P0: Markdown documents, source code, structured dashboards, Mermaid diagrams, HTML/CSS/JS previews. P1: React mini-apps, editable rich text, CSV/table views, images and generated files. P2: larger project previews and specialized editors, only after the security and resource model is proven.

### Implementation

- Introduce artifact create/read/update/list/export operations using existing auth and storage.
- Assign stable artifact IDs and immutable revision IDs; store author, parent revision, checksum, MIME type and provenance.
- Add an inline artifact card and a resizable side panel with Preview, Source, History and Export. Mobile uses a full-screen view.
- Agents use typed artifact tools rather than dumping entire applications into chat. Updates specify base revision and patch or replacement content.
- Use Sandpack or an equivalent isolated preview for React when compatible. Use Monaco or existing code editor for source, and Tiptap or existing rich-text editor for documents.
- Run generated executable code on a separate untrusted origin or properly isolated sandbox. Never expose workspace cookies, tokens, filesystem or privileged APIs. Restrict network by default; validate postMessage origins and message shapes. Limit CPU/time/memory and support termination. Dependency installation and external access require explicit policy. Sandpack alone is not a complete security boundary.
- Preserve artifact source independently from preview. Provide downloadable source and readable fallback when preview fails.

### Acceptance criteria

- A bot creates a working interactive calculator and a document from chat.
- A second bot revises the same artifact without creating an unrelated duplicate.
- Revision history, rollback and export work after reload.
- A malicious preview cannot read session credentials or invoke privileged application APIs.
- A failed preview cannot crash the chat or block subsequent tasks.

## 8. Phase 13 — Collaborative artifacts

**Goal:** Humans and agents can work on a shared artifact without overwriting one another.

Start with optimistic concurrency and explicit base revisions. Return conflicts with a diff and allow merge or branch; never silently overwrite newer work. Add comments anchored to revision/selection, reviewer assignments, approvals, and activity history. Add Yjs only for artifact types that truly require simultaneous editing; authorize synchronization channels and persist snapshots. Agent edits must pass through the same permissions and revision checks as human edits. Support draft versus published revisions and explicit acceptance of proposed changes.

### Acceptance criteria

- Two humans can edit a supported document concurrently without data loss.
- An agent working from a stale revision receives a conflict or safely merged result.
- Users can comment, resolve feedback, review changes and restore an earlier revision.
- Private artifacts remain private when referenced in shared chats unless explicitly shared.
- Disconnect/reconnect and concurrent writes pass automated tests.

## 9. Phase 14 — Autonomous AI employees

**Goal:** Persistent agent identities, background work and useful proactive updates, inspired by NuboBot and Hermes.

Extend the existing scheduler and execution runtime rather than replacing them. Define agent responsibilities, scoped memory, routine triggers, quiet hours, budgets, allowed execution targets and escalation policies. Start with manual triggers and scheduled tasks; add webhook triggers after authentication and replay protection. Implement durable job leases, retries with backoff, idempotency, dead-letter handling, cancellation and visible run history. Require human approval for external messages, destructive actions, spending and other consequential operations unless an explicit narrow policy authorizes them. Never allow memory or tool output to grant permissions. Redact secrets and avoid storing sensitive tool results unnecessarily.

For local execution, track device identity, owner, capabilities, online status and job lease. Offline work should queue or fail visibly; optional host fallback must be separately authorized. Use supported provider authentication, respect quotas and do not bypass account restrictions. Add per-agent and workspace usage limits, alerts and a global stop switch.

### Acceptance criteria

- A scheduled agent produces a shared status report while the browser is closed, when the authorized runtime is available.
- Duplicate triggers do not duplicate external actions.
- Offline devices, expired credentials and exhausted budgets produce clear recoverable states.
- Humans can pause a routine, cancel a run and inspect its activity.
- A malicious webpage or tool result cannot expand an agent's permissions.

## 10. Phase 15 — Product polish, reliability and release

Unify the workspace UI: conversation sidebar, agent directory, shared chat, activity inspector and artifact panel. Preserve keyboard shortcuts and current workflows. Optimize streaming with batched updates, virtualized long conversations and lazy artifact previews. Test mobile, desktop and browser clients. Add structured logs, run correlation, error reporting, usage metrics, retention controls and backup/restore procedures using existing infrastructure where possible.

### Release gates

- Existing Phases 1–9 regression suite passes.
- End-to-end shared conversation, delegation, artifact creation/revision, approval and background run tests pass.
- Workspace isolation, preview sandbox, permission checks, prompt injection boundaries and credential handling receive security review.
- Load test three humans and multiple concurrent agents; record measured latency, memory and resource use against baseline.
- Verify backup restore, migration rollback strategy and feature flag disablement in staging.
- Confirm no unapproved commercial dependency or paid infrastructure requirement.
- Update setup, admin, user and troubleshooting documentation.

## 10a. Phase 16 — Muzmesh desktop app (planned, after Phase 15)

**Goal:** One install that gives a teammate the workspace in its own window plus the connector that runs their agents, on macOS and Windows.

Reuse the upstream launcher (`packages/launcher`, Electron, already builds macOS, Windows and Linux) instead of writing a new app. Rebrand it, point it at `https://ai.muzmeshcreative.com` by default (the server address stays changeable), and load the live web app rather than a bundled copy, so UI changes still reach everyone on each deploy with no app release. Sign-in stays Cloudflare Access. Keep the bundled connector so pairing is one step.

Cost rule ($0):
- Build on the office Mac (macOS) and cross-build Windows there, or in GitHub Actions within the free private-repo minutes (2,000 a month; macOS minutes count 10x, Windows 2x, so release builds stay manual).
- No Apple Developer account and no Windows code-signing certificate. Unsigned builds work for the team: macOS needs "Open Anyway" once in System Settings, Windows SmartScreen needs "More info → Run anyway" once. The upstream SignPath signing is for open-source projects and doesn't apply to this private repo.
- Unsigned macOS apps can't auto-update through electron-updater. The app checks for a newer version and links to the download instead. Most changes don't need a new app anyway, because the window loads the live site.
- Host installers as GitHub release assets on the private repo (team members need repo access), or on the office server behind Cloudflare Access.

### Acceptance criteria

- A teammate on macOS and on Windows installs one file, signs in, and sees their agents running from their own computer.
- A web deploy shows up in the desktop app on reload, without a new installer.
- The app never holds credentials beyond what the browser sign-in and connector already hold; nothing runs on another person's computer.
- Total cost stays $0. Paid signing (about $99/year Apple, about $100–400/year Windows) is a later, separate decision for removing the first-run warnings.

## 11. Recommended technology decisions

| Layer | Preferred candidate | Decision constraint |
|---|---|---|
| Core runtime | Existing OpenAgents | Preserve |
| OpenBot | Selected verified reusable modules | Audit first; no proprietary dependency |
| Agent event interoperability | AG-UI | Optional adapter |
| Rich UI | JSON Render or existing registry | Choose one primary contract |
| Cross-platform UI | A2UI | Defer unless justified |
| Chat primitives | Existing UI / assistant-ui | Avoid replacing working chat |
| Charts and diagrams | Recharts / Mermaid | Validate and sanitize |
| Preview | Sandpack or isolated equivalent | Security review mandatory |
| Editing | Existing editor / Monaco / Tiptap | Select per artifact type |
| Collaboration | Optimistic revisions; Yjs where necessary | Start simple |
| Storage, queues, auth | Existing infrastructure | Extend before adding services |

Candidate references (verify current versions, licensing and compatibility during audit):
- https://github.com/CopilotKit/OpenBot
- https://github.com/ag-ui-protocol/ag-ui
- https://github.com/vercel-labs/json-render
- https://github.com/a2ui-project/a2ui
- https://github.com/assistant-ui/assistant-ui
- https://github.com/codesandbox/sandpack
- https://github.com/yjs/yjs
- https://moonstone.chat/
- https://siteglade.com/Nubobot

## 12. Execution schedule and model allocation

These are provisional AI-assisted engineering effort ranges, not elapsed-time promises. Re-estimate after the repository audit; human review, debugging, security testing and deployment may add substantial time. Use currently available supported models rather than changing existing runtime assignments.

| Phase | Suggested coding agent | Effort setting | Initial engineering allowance |
|---|---|---|---|
| 10 | Claude Opus for audit/design; Sonnet or Codex for implementation | High | 6–12 hours |
| 11 | GPT/Codex | High | 5–10 hours |
| 12 | GPT/Codex | High | 8–16 hours |
| 13 | Claude Opus or Codex | High | 6–12 hours |
| 14 | Claude Sonnet or Codex | High | 6–12 hours |
| 15 | GPT/Codex with independent review | High | 8–16 hours |
| Total | | | 39–78 hours provisional |

Prioritize a vertical slice: one shared conversation, two agents, one handoff, one rich response and one persistent artifact. Ship that behind flags before expanding the component catalog. Phases 10–12 deliver the core experience; 13–15 mature it. Do not parallelize conflicting schema changes without coordination.

## 13. Cost and deployment policy

Target zero additional recurring subscription cost. Open-source libraries can reduce licensing expense but do not eliminate inference, storage, network, compute or maintenance costs. Reuse existing deployment and local machines; free-tier cloud capacity is not guaranteed. Measure preview workload and scheduler resource use before enabling them for everyone. Do not purchase services, enable paid APIs or migrate hosting without owner approval. Keep credentials per authorized user/provider and use supported access mechanisms.

## 14. Implementation protocol for Claude Code / Codex

1. Read this document and the existing nine-phase roadmap. Inspect the repository and run baseline checks before edits.
2. Produce the audit and a concrete Phase 10 implementation plan with actual file paths, schema changes, dependency decisions and risks. Identify overlaps with completed work.
3. Stop at the architecture decision gate if reuse requires commercial licensing, a new paid service, major rewrite or changes to authentication. Otherwise implement the approved phase in small reviewable commits.
4. Add tests alongside changes. Use feature flags, additive migrations and backward-compatible APIs. Do not remove existing capabilities.
5. Run lint, type checks, unit/integration tests and relevant end-to-end tests. Report commands and actual outcomes; never claim unrun tests passed.
6. Update `docs/v2/progress.md` with completed work, changed files, evidence, blockers, remaining tasks and next phase recommendation.
7. At each phase boundary, present a working demonstration, known limitations and rollback instructions. Await owner approval before advancing to the next phase.

### Definition of done for every phase

- [ ] Scope and existing implementation audited
- [ ] Architecture and license decisions recorded
- [ ] Implementation complete behind appropriate flags
- [ ] Acceptance criteria demonstrated with evidence
- [ ] Regression and security checks passed or explicitly reported as blocked
- [ ] Documentation and migration/rollback instructions updated
- [ ] Owner review completed

## 15. Final product scenario

A teammate posts a client website brief in a shared channel. The planner creates a task tree and delegates research and design. The research agent replies with a comparison table and citations. The design agent produces a live website artifact. The developer updates the same artifact and executes approved work on the assigned machine. The reviewer posts a test report and requests approval. Teammates comment, revise and approve the final deliverable. A scheduled agent later posts a concise progress report. All work remains traceable to the shared conversation, agent runs and artifact revisions.

## 16. Assumptions and unresolved decisions

This roadmap is based on the owner's confirmation that Phases 1–9 are implemented and the conversation's stated goals. The current repository and OpenBot source have not been inspected for this document. Specific frameworks, schema names, event names and effort estimates are proposals, not verified properties of the existing code. OpenBot component reuse, licensing boundaries, provider authentication, device execution and free-tier capacity must be validated before implementation. The default architectural decision is to retain OpenAgents and selectively reuse independently licensed code, with native implementation as fallback. No external platform integration or code change has been performed by creating this plan.
