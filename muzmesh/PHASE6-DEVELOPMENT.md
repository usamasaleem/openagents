# Phase 6 · Development workspace

## Audit and plan

OpenAgents already has device-owner checks and private command results in nodes.py, a daemon command loop, per-agent working directories, and sandboxed live previews with thread ACLs. No general Git/worktree command bridge was found. Do not add a remote shell or run Git on the workspace host.

1. Local connector companion for local Git and GitHub, branch/worktree isolation, terminal, changed files, diffs, parallel agents, review and tests. Require local interactive approval for publishing a branch, PR creation, merge and deployment.
2. Let the signed-in device owner retrieve a deliberately exported summary. No remote paths, commands, patch contents or arbitrary URLs. Build the Development view with local preview and PR navigation.
3. Exercise disposable repositories, concurrency, permission denials, approval gates, frontend rendering and regressions. Do not merge or deploy to test.

## M2 · Device and workspace integration

The Development view lists the current person's devices through execution/mine. The existing node command queue accepts development_report from the signed-in owner only, with no arguments. A connector reads its own one-hour export on request. The application stores the returned summary in private command history, including file and branch names. Expiry stops new reads from the device. It does not erase previous results. Export again for updated state.

Patches are separate. Inspect a trusted .patch or .diff up to 500 KB locally in the view. The viewer renders plain text without submitting patch data to the report API. Preview links target the browser computer's loopback address only. For a remote dev server use the existing private live preview with an approved reachable URL. No new tunnel is opened.
