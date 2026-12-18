# WORKSPACE GUIDELINE — FULL BLACK AND GLOW GRADIENTS

## GOAL
Add a full black base and a family of glow gradients to the workspace design guideline. Draft for review only.

## CONTEXT
- The guideline lives in this folder and is built by `build.mjs` from the app's own bot colours.
- Three references from the owner: a breath-test app, its activity screen and a sleep score screen. Take the principles. Do not copy their screens, data or marks.

## DESIGN PHILOSOPHY
Black is the room. Light comes from the edge of a card, and the middle stays dark so words stay readable. Challenge any gradient that hurts reading.

## VISUAL DIRECTION
- Page: full black `#000000`. Panels: very dark `#09090B` and `#121214`.
- Rim glow: dark core, colour gathering at the edges, brightest along the top. One per job colour.
- Named glows: Indigo, Magenta, Ember, Graphite.
- Rise: a soft periwinkle light coming up from the bottom of a summary surface.
- Faint dot grid on black. Dot-matrix digits for one big number per card.
- Large soft corners.

## TASTE SKILL 2.6
- One lit card leads each view. Do not light everything.
- Real values. Label sample data and proposals.
- No decorative rules, eyebrows or added badges.
- Check the rendered page on desktop and phone.

## CHAPTERS
Add "Gradients" after Colour. Update Colour, cover, Components, Applications, tokens and downloads to match.

## QUALITY GATE
- Every gradient can be copied as CSS.
- Text on a glow keeps at least 4.5:1 where it sits.
- No sideways scroll at 390px. Reduced motion is respected.

## CONSTRAINTS
- Do not change app code.
- The app screens in the guideline show today's app. Label the new look as proposed.

Build the update now.
