# Phase 11: rich replies

An agent can answer with a ` ```openagents-ui ` block of JSON. The web app draws it; anywhere else it reads as a code block.

## Contract, version 1

`{"version": 1, "blocks": [...]}`. The validator is `workspace/frontend/muzmesh/rich/schema.ts`; `fixture.json` beside it uses every block type.

| Type | Draws |
|---|---|
| `markdown` | ordinary Markdown |
| `metric`, `progress` | figure tiles, progress bars |
| `chart` | grouped bar or line chart, with a table view |
| `table`, `comparison`, `timeline`, `checklist` | as named (checklists are read-only) |
| `diagram` | Mermaid (strict mode) |
| `tabs` | blocks behind tabs; tabs don't nest |
| `callout` | info, success, warning, error |
| `form`, `actions` | draft a reply |

Links, code, files, tool activity and approval cards are the product's existing ones.

## Safety

- Values are rendered as text. No HTML, scripts or remote frames.
- Limits: 40,000 characters, 50 blocks, fixed caps per list and string.
- An unreadable fence stays a code block. One bad or unknown block shows a fallback and the rest still render.
- The only action is `reply`. Buttons and forms fill the message box, starting with `@agent`; the person sends it. They work only under an agent's message.
- There is deliberately no approval block: approvals stay server records, so an agent can't draw one that looks real.

## How agents learn it

The server adds a short format hint to `thread_agent_instructions` for each woken agent (`backend/app/muzmesh/rich/hint.py`). Installed connectors already read that field, so nothing needs updating. `MUZMESH_RICH_UI=0` in the server env stops sending it.

The hint is about 250 tokens per agent turn.

## Verified, 2026-12-18

- `muzmesh/rich/rich.test.ts`, `tests/test_muzmesh_rich.py`; stale approvals are covered by `tests/test_approvals.py`.
- Local screenshots in light, dark and at 390 px.
- Given only the hint, Claude (Haiku, headless CLI) and Codex each returned a chart, comparison and buttons that passed the validator.

## Not covered

- No local model was available to test.
- Calculators and dashboards (P2) are not built. A dashboard is several blocks in one message.
- Previews (sidebar, notifications, search) show the raw text, so the hint asks for a plain sentence first.
