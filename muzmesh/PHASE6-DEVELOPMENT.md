# Phase 6 · Development workspace

## Audit and plan

OpenAgents already has device-owner checks and private command results in nodes.py, a daemon command loop, per-agent working directories, and sandboxed live previews with thread ACLs. No general Git/worktree command bridge was found. Do not add a remote shell or run Git on the workspace host.

1. Local connector companion for local Git and GitHub, branch/worktree isolation, terminal, changed files, diffs, parallel agents, review and tests. Require local interactive approval for publishing a branch, PR creation, merge and deployment.
2. Let the signed-in device owner retrieve a deliberately exported summary. No remote paths, commands, patch contents or arbitrary URLs. Build the Development view with local preview and PR navigation.
3. Exercise disposable repositories, concurrency, permission denials, approval gates, frontend rendering and regressions. Do not merge or deploy to test.

## M2 · Device and workspace integration

The Development view lists the current person's devices through execution/mine. The existing node command queue accepts development_report from the signed-in owner only, with no arguments. A connector reads its own one-hour export on request. The application stores the returned summary in private command history, including file and branch names. Expiry stops new reads from the device. It does not erase previous results. Export again for updated state.

Patches are separate. Inspect a trusted .patch or .diff up to 500 KB locally in the view. The viewer renders plain text without submitting patch data to the report API. Preview links target the browser computer's loopback address only. For a remote dev server use the existing private live preview with an approved reachable URL. No new tunnel is opened.

## M3 · Operating guide and validation

Use the updated connector on a developer computer. With a source checkout, run `node /absolute/path/to/packages/agent-connector/bin/mm-dev.js help` or use `mm-dev` from the installed connector package. The backend and frontend release alone does not update installed connectors. No provider configuration or sign-in files are needed by this extension. Use trusted projects only. The local tools use your existing Git, GitHub CLI and provider sessions. Review usage and billing before running any provider or CI workflow.

- Open a local repository or use `mm-dev clone OWNER/REPO` and enter the resulting folder. `mm-dev fetch` fetches origin. `mm-dev status` shows branches, worktrees and changes. The report caps branches at 100, worktrees at 50 and files at 200. `mm-dev diff [file]` compares tracked changes against HEAD. Untracked files appear only in status.
- From the intended base commit create two different branches with `mm-dev worktree feature/a ../a` and `mm-dev worktree feature/b ../b`. Enter each in a separate terminal. Run `mm-dev agent claude` or `mm-dev agent codex` in each linked worktree. Each session holds its worktree lock until exit. Close a session before running another locked operation there.
- `mm-dev terminal` opens the local shell at the repository root. Exit the shell before starting another locked command. Run the project's dev server yourself and use `mm-dev preview 3000` for an existing server. Run `mm-dev test` in the relevant package for its test script, or run other test runners in the terminal. Use `mm-dev review` for uncommitted changes or `mm-dev review main` for a local Codex review against main.
- In Development, select your computer. Run the displayed export locally from the target repo. Optionally append `OWNER/REPO 3000` for GitHub and preview links. Review the summary before typing approval. Choose Read exported report. The snapshot is explicitly refreshed, not streamed. Only export non-sensitive metadata.
- Use `mm-dev prs OWNER/REPO` to list PRs. After committing locally, `mm-dev pr OWNER/REPO main` publishes a new feature branch only after confirmation and opens GitHub to finish PR creation. The empty expected ref in the push lease prevents overwriting a branch created concurrently. For an existing branch use the repository's normal PR flow.
- `mm-dev merge OWNER/REPO 42` requires a clean checkout of the PR head, checks the base and head again after approval and uses GitHub's head-match check. `mm-dev deploy OWNER/REPO deploy.yml v1.2.3` requests an existing dispatchable workflow at a verified release tag. Use protected immutable tags and a reviewed workflow honoring that ref. The CLI confirms dispatch only. Check the workflow and live application before reporting deployment success. GitHub permissions, reviews, protected environments and branch rules still apply.
- Locks are cooperative within one local Git common directory. Independent checkouts, direct shell commands, agent subprocesses and external automation are outside this mechanism. Never use it as a replacement for repository or production access controls. After an abnormal exit, inspect active processes and the Git common directory before manually clearing a stale empty lock. No automatic takeover.

### Local verification

171 connector/daemon tests, 62 backend tests, TypeScript and 14 targeted frontend tests passed. Full Vitest had 1332 passes and 13 failures in the same five files previously reproduced at 1681c2993. Disposable repositories exercised local fetch, status, diffs, linked worktrees, parallel lock exclusion and package tests. Terminal approval and cancellation used simulated GitHub commands. Agent, terminal, review and preview launches used stand-ins. Live GitHub mutations, AI provider calls, Windows, and other devices were outside the local tests. No package publication.

## Production verification 2026-12-18

Pinned release e9e826138 deployed from fefb26cf9 with a pre-release backup. Health OK and Cloudflare Access redirected all four anonymous probes. The existing local source-based daemon restarted with six agents running. The mm-dev command on this Mac links to the connector in the seaslug worktree. Keep the checkout available. In the signed-in production Development view, an explicit export of a disposable repository returned the matching branch, commit, worktree and one fictional changed file. The summary remains in private command history. No production GitHub workflow, PR, merge, AI review or other member device was used for this test.
