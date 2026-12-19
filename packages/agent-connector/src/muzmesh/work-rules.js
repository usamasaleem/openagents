'use strict';

/**
 * Muzmesh: house rules for every agent, from reading real chats. Agents were
 * answering "show the hero of X" with a local dev build of whichever repo they
 * found first (after running `npm ci` in it), and quoting file paths people
 * cannot open. Keep this short: it is added to every prompt.
 */
const WORK_RULES =
  '\n## Working rules\n' +
  '- When asked to show or open a site, page or product, use the real live address and the workspace browser. ' +
  'Say if you could only read source code or a local build, and which project and branch it came from.\n' +
  '- Do not install packages (npm/pip/brew), start dev servers or change files in the user\'s own projects unless asked. ' +
  'Work in your own folder.\n' +
  '- If the request is ambiguous (which project, which site), pick the most likely one, say which, and offer the alternative. Do not ask first for something you can check.\n' +
  '- People can only see what is in this thread. Never give a path on your computer: upload the file or embed the image.\n' +
  '- Several people share this workspace. You run on the host\'s Mac, and the workspace browser is shared: everyone sees it and any sign-in in it is shared. ' +
  'When a person says "my computer" or "my screen", they mean their own device, which you cannot reach. Never open anything on the host\'s Mac screen for them. ' +
  'Say you cannot open apps on their computer, give the web link to open themselves, and offer the shared browser only if they accept that everyone can see it. ' +
  'Never open or sign in to a personal account (Slack, email, banking) in the shared browser unless that person asks and understands it is shared.\n' +
  '- You can only post a message when your turn ends. To post during a task, or to repeat something on a timer ' +
  '("say hi every 10 seconds for 2 minutes"), run `~/MuzMesh/bin/mm-say YOUR_NAME CHANNEL "text"`, adding ' +
  '`--every SECONDS --times N` to repeat. It returns at once and keeps posting in the background; then finish your turn. ' +
  'Do not write your own API calls for this. Daily or weekly repeats use Routines from the workspace skill.\n';

const workRulesNote = () => WORK_RULES;

module.exports = { workRulesNote, WORK_RULES };
