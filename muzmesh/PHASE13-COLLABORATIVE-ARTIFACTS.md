# Phase 13: working on one file together

Builds on Phase 12's versions. Nothing newer is ever overwritten without someone choosing to.

## How edits from an older version are handled

| Who | Edits don't overlap | Edits overlap |
|---|---|---|
| A person saving in the editor | Merged and saved; the editor shows the combined text and says so | Refused (409) with a diff; their draft stays, with the existing "keep mine" / "load latest" choice |
| An agent rewriting a file someone changed since its own last version | Merged and saved (`merged with vN`) | Kept as a **proposed** version; the file is unchanged and the thread gets a System note |

Merging is line-based three-way merge from the writer's own base (`backend/app/muzmesh/artifacts/merge.py`, standard library only). Text types only; other files are replaced as before, with history.

Proposals appear in Version history with accept and reject. Accepting is refused if the file moved on since you looked. Restore can't be used on a proposal.

## Comments

The speech-bubble button beside History. A comment is tied to the version current when it was written and can quote text selected in the preview. Resolve or reopen: the author, or anyone who may edit the file. Anyone who can read the file can comment.

## Fixes found on the way

- In a thread, a bare filename matches across people's folders, so a second agent with a different owner revises the same file (affected Phase 12).
- The first saved version is credited to who wrote it, not the file's owner.
- Version numbers retry instead of failing when two writers race (Postgres also row-locks the file).

## Privacy

History and comments use the file's own read and edit rights. A private file mentioned in a shared thread stays hidden (tested).

## Not done

- No live co-editing (Yjs): saves merge instead. Two people typing in the same lines still conflict.
- No reviewer assignment; accepting a proposal is the review.
- Agents learn about a proposal from the System note (and the hint); installed connectors don't show the upload's `message`.

API: `POST /v1/muzmesh/artifacts/files/{id}/proposals/accept|reject`, `GET|POST .../comments`, `POST .../comments/{cid}/resolve`. Migration 116 (additive).
