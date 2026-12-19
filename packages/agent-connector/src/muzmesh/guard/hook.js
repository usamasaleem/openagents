#!/usr/bin/env node
'use strict';

/**
 * Muzmesh: a Claude Code PreToolUse hook for the Bash tool. Agents run on the
 * host's Mac and share a workspace with other people. Opening an app or a page
 * on that Mac's own screen is never what a teammate meant, so it is refused
 * here, whatever the prompt says. Set MUZMESH_ALLOW_GUI=1 on an agent to allow it.
 */
const GUI = /(?:^|[;&|(`\n]\s*|\bsudo\s+|\bxargs\s+)(?:open|osascript|xdg-open|gio\s+open|start|gnome-open)(?=\s|$)|\bpython3?\s+-m\s+webbrowser\b|\bwebbrowser\.open\b|\blaunchctl\s+asuser\b|\bcua-driver\b/;

function verdict(command) {
  return GUI.test(String(command || ''));
}

const REASON = 'Muzmesh: this would open something on the host Mac\'s own screen, which is not the person\'s computer. '
  + 'Do not open apps or pages on this Mac. Tell the person you cannot open apps on their computer, '
  + 'give them the link to open themselves, or use the shared workspace browser only if they accept that everyone sees it.';

function main() {
  let raw = '';
  process.stdin.on('data', (d) => { raw += d; });
  process.stdin.on('end', () => {
    try {
      if (process.env.MUZMESH_ALLOW_GUI === '1') return;
      const input = JSON.parse(raw);
      if (input.tool_name === 'Bash' && verdict(input.tool_input && input.tool_input.command)) {
        process.stdout.write(JSON.stringify({
          hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON },
        }));
      }
    } catch {
      // A broken hook must never block normal work.
    }
  });
}

if (require.main === module) main();
module.exports = { verdict };
