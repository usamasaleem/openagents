'use strict';

/** Muzmesh: people name sites loosely ("landbook", "open the linear docs"). */
const SITE_HINT =
  '\n**Tools may be hidden until you load them:** if `mcp__openagents-workspace__workspace_browser_*` or ' +
  '`workspace_fetch_url` are not in your tool list, load them first with `ToolSearch` (query ' +
  '`select:mcp__openagents-workspace__workspace_browser_open,mcp__openagents-workspace__workspace_browser_navigate,' +
  'mcp__openagents-workspace__workspace_browser_screenshot,mcp__openagents-workspace__workspace_fetch_url`). ' +
  'If they still do not load, use the `curl` calls to `/v1/browser/tabs` from the workspace skill. ' +
  'Never tell the user you have no browser: you do, and a direct `curl` timing out does not mean the site is down.\n' +
  '\n**Finding the site (people rarely give exact URLs):** when the user names a site, product or ' +
  'company ("open landbook", "check the stripe pricing page"), work out the real address yourself; ' +
  'do not ask them for the URL.\n' +
  '1. Run `WebSearch` for the name and take the official site from the results (spaces, missing or extra hyphens, ' +
  'and different endings like .com / .io / .co / .app are common: "landbook" is land-book.com).\n' +
  '2. If you have no search, try likely forms: the bare name, with www., hyphenated, other endings.\n' +
  '3. If a page fails to connect (ERR_TUNNEL_CONNECTION_FAILED, DNS errors), treat it as a wrong address ' +
  'and search again before saying the site is down. Open one tab, not several.\n' +
  '4. Say which address you chose so the user can correct you. Ask only if several different sites fit equally well.\n' +
  '5. A "Just a moment" or human-check page is not an error: ask the user to take over the tab and pass it, then continue.\n';

/** Muzmesh: with the workspace browser off, never open pages on the user's own computer. */
const BROWSER_OFF_NOTE =
  '\n## Browser\nNever open web pages on the user\'s computer (no `open`, `xdg-open`, `osascript` or ' +
  'launching a browser app). To read a page, fetch it. If the task needs a real browser, say the ' +
  'workspace browser is switched off and can be turned on in workspace settings.\n';

module.exports = { SITE_HINT, BROWSER_OFF_NOTE };
