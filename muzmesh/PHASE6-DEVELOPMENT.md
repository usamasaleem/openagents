# Phase 6 · Development workspace

## Audit and plan

OpenAgents already has device-owner checks and private command results in nodes.py, a daemon command loop, per-agent working directories, and sandboxed live previews with thread ACLs. No general Git/worktree command bridge was found. Do not add a remote shell or run Git on the workspace host.

1. Local connector companion for local Git and GitHub, branch/worktree isolation, terminal, changed files, diffs, parallel agents, review and tests. Require local interactive approval for publishing a branch, PR creation, merge and deployment.
2. Let the signed-in device owner retrieve a deliberately exported summary. No remote paths, commands, patch contents or arbitrary URLs. Build the Development view with local preview and PR navigation.
3. Exercise disposable repositories, concurrency, permission denials, approval gates, frontend rendering and regressions. Do not merge or deploy to test.
