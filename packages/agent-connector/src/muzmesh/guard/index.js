'use strict';

const path = require('path');

/** The --settings JSON that wires hook.js in as a Bash PreToolUse hook. */
function settingsJson() {
  const hook = path.join(__dirname, 'hook.js');
  return JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `"${process.execPath}" "${hook}"` }] }] },
  });
}

module.exports = { settingsJson, ...require('./hook') };
