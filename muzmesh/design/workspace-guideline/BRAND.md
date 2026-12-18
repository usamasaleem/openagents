# Workspace brand (saved 2026-12-19)

The look of the team workspace app. It is separate from the MuzMesh agency brand: do not use that brand's orange, fonts, wordmark or voice here.

Visual guide: `index.html` (serve this folder), built by `node build.mjs`. Values: `tokens.css`. Brief: `prompt.md`.

## Rules
- **Black:** page `#000000`, panels `#09090B`, raised `#121214`, hairline `rgba(255,255,255,.07)`.
- **Text:** `#F5F5F7`, muted `#A1A1A6`. Faint `#6E6E73` is for large second lines only; it is too weak for small text.
- **Type:** Figtree. Large tight headlines, second line in grey.
- **Shape:** pill actions, 24px cards, 28px panels, 40px glow cards, 12px gaps.
- **Actions:** one white primary button per view.
- **Bots:** glossy stone faces, one colour per job (`bot-icon.tsx`).
- **Rim glow:** black middle, colour at the edge, brightest on top. Indigo, Magenta, Ember, Graphite, or a job colour. One lit card leads each view.
- **Rise:** periwinkle light from the bottom, one per screen, words above the brightest part.
- **Dots:** faint grid on black; dot-matrix digits for one big number per card.
- **Voice:** plain words that name the next step: "Needs you", "Yes, do it", "Not now".

## Status
- The app does not use the new black, glows or dot digits yet.
- Light mode is a proposal, not approved.
