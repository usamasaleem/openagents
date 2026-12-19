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

/** An agent's environment with the shims first on PATH (any agent type, any CLI it runs). */
function guardedEnv(env) {
  if (process.platform === 'win32') return env;
  const dir = path.join(__dirname, 'shims');
  const parts = String(env.PATH || process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (parts[0] === dir) return env;
  return { ...env, PATH: [dir, ...parts.filter((p) => p !== dir)].join(path.delimiter) };
}

module.exports.guardedEnv = guardedEnv;
