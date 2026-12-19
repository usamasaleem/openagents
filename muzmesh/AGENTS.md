# Muzmesh notes for coding agents

Read before exploring unrelated code. The upstream rules in `/AGENTS.md` and `workspace/AGENTS.md` still apply.

1. `CODEMAP.md`: where things live. Start here instead of searching.
2. `ARCHITECTURE.md`: how the parts connect and where custom code attaches.
3. `ROADMAP.md`: phase status and what is next.
4. `CUSTOMIZATIONS.md`: what differs from upstream and where the WIP lives.
5. `DEVELOPMENT.md`: start the app and run only the affected tests.
6. `UPSTREAM.md`: how to merge official updates without losing custom work.
7. `BENCHMARKS.md`: measured numbers and the largest remaining bottleneck.
8. `DEPLOYMENT.md`: the stable team environment and its commands.
9. `DECISIONS.md`: why things are the way they are, and when each deferred capability should be built.

Work on branches off `muzmesh/workspace`. Push to `fork`, never `origin`. No production deploys, data migrations or destructive Git operations without the user's approval.

Workspace app UI work follows `design/workspace-guideline/BRAND.md`, not the MuzMesh agency brand.
