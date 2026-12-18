# Phase 12: artifacts with history

The workspace already had the artifact side panel (preview, source, share, download), sandboxed HTML and web-project previews, and in-place Markdown editing. Phase 12 adds versions.

## What changed

- **Revisions.** Every change to a file keeps an immutable copy: number, parent, author, SHA-256, size, type, note. Table `muzmesh_artifact_revisions` (migration 115, additive). The first change also saves the original.
- **Revise, don't duplicate.** An agent writing a name that already exists in the same thread (same type) updates that file and returns `revised: true`. A different thread, a different type, or no `act` permission still creates a new file. Works with installed connectors. `MUZMESH_ARTIFACT_REVISE=0` restores the old behaviour.
- **History in the panel.** The clock button beside Download lists versions, downloads any of them, and restores. Restore adds a new version and refuses if the file changed since you opened the list (409). The panel reloads when another agent adds a version (checked every 15 s while visible).
- **Agents are told** (in the Phase 11 hint) to rewrite the same filename to revise, and to make interactive tools one self-contained `.html` file.
- **Downloads** of non-image files now also carry `Content-Security-Policy: sandbox`.

API: `GET /v1/muzmesh/artifacts/files/{id}/revisions`, `GET .../revisions/{rev}`, `POST .../restore`. Read needs `read` on the file; restore needs `act`.

## Isolation

HTML previews render in `sandbox="allow-scripts"` without `allow-same-origin`. A test page tried to read cookies, local storage, the parent page and the workspace API; all four were blocked (local check, 2026-12-18). The sandbox doesn't block outbound network requests; such a page just can't act as the viewer.

## Not done (roadmap items left out)

- No Sandpack/React mini-app runtime, Monaco or rich-text editor (no new dependencies). React-style tools are written as single HTML files.
- No per-preview CPU or memory limit beyond the browser's own; a runaway page can be closed with the panel.
- Revision bytes stay in storage after a file is purged from the trash (rows go with the file).

## Inline in chat (2026-12-18)

An HTML file linked or attached in a message now runs inside the message (`muzmesh/artifacts/inline-html.tsx`), sized to its content up to 720 px and resizable. Same sandbox as the panel (`allow-scripts allow-forms`, no `allow-same-origin`); the only message it can send is its height. Files over 1 MB and public share pages keep the card only.
