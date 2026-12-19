# Phase 8 · Product experience

## Audit (what already existed, so it was not rebuilt)

- Command palette: upstream ⌘K palette over threads, files, agents, pages (including Muzmesh views) and settings.
- Light, dark and system themes: upstream `next-themes`, in the user menu.
- Usage and limits: Muzmesh usage card in the sidebar, composer and agent profiles (Phase 4).
- Computer status: Muzmesh composer chip (Phase 4).
- Muzmesh views already use the shared UI kit and theme tokens: no hard-coded colours, and every icon button is labelled (scanned).

Gaps: no single place showing my agents, models, limits, computer and work together; the palette could only go places, not do things; every Muzmesh view shipped inside the workspace's main bundle.

## What changed

1. **Home** (`muzmesh/home/`): a personal dashboard and the first Muzmesh nav item. Cards: My work (approvals waiting on me, my open business items, my team tasks), Agents and models (status, model, effort; the built-in assistant is left out), Subscription limits (the existing usage card), My computer (the existing chip) and Recent activity. Customize: reorder, hide, show or reset cards. Each person's layout is saved per workspace in their own browser (no server data). New cards appear automatically after a saved layout.
2. **Palette actions** (`muzmesh/palette.tsx`, one line in `search-menu.tsx`): an Actions group with New thread, Open Home and Theme: Light, Dark or System.
3. **Faster first load** (`muzmesh/lazy.ts`): Usage, Team projects, Business, Development and Home load only when first opened. Their nav entries moved to small `meta.ts` files. The workspace page's first-load JavaScript went from 2,645,323 B (770,158 B gzipped) in the deployed Phase 7 build to 2,594,643 B (764,723 B gzipped), even with Home and palette actions added. It was measured from the `[workspaceId]` page's entry files in each production build.
4. **Accessibility**: Business tabs and selected cards report their pressed state.

## Verification

TypeScript clean. New Home tests (layout merge, reorder, hide, saved per person, agent list) pass. Full Vitest: 1341 passed, 13 failed, in the same five baseline files (`browser-thumbnail`, `chat-header`, `use-landing-note`, `handle-prompt`, `cloudflare-login`). Production build passes. Not checked in a signed-in browser, because the local app needs Google sign-in. No backend or database changes.

## Production 2026-12-18

Deployed c9c3f4de6 → 36eb9457f with `muzmesh update` after approval (backup taken; no migration ran). `/wsapi/ready` 200, anonymous public request redirected to Cloudflare Access (302). The live build's workspace first-load JS is 2,594,532 B (764,697 B gzipped), matching the local measurement. Pending: signed-in look at Home, Customize and the ⌘K Actions group.
