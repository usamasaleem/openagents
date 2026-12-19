'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { verdict, settingsJson } = require('../src/muzmesh/guard');

test('refuses commands that open things on the host screen', () => {
  for (const c of ['open -a /Applications/Slack.app', 'cd x; open https://a.com', 'osascript -e "tell app"',
    'xdg-open http://x', 'ls && open -a Safari', 'sudo open x', 'python3 -m webbrowser http://x']) {
    assert.equal(verdict(c), true, c);
  }
});

test('lets ordinary commands through', () => {
  for (const c of ['git log --oneline', 'cat reopen.txt', 'npm run open-docs', 'echo open', 'curl -s http://127.0.0.1/open',
    '~/MuzMesh/bin/mm-computer c browser https://x', 'ls ~/Documents']) {
    assert.equal(verdict(c), false, c);
  }
});

test('settings json wires one Bash hook', () => {
  const s = JSON.parse(settingsJson());
  assert.equal(s.hooks.PreToolUse[0].matcher, 'Bash');
  assert.match(s.hooks.PreToolUse[0].hooks[0].command, /hook\.js/);
});

test('shims refuse, and every agent env gets them first on PATH', () => {
  const { guardedEnv } = require('../src/muzmesh/guard');
  const { spawnSync } = require('node:child_process');
  const env = guardedEnv({ PATH: '/usr/bin:/bin' });
  assert.match(env.PATH, /guard[\\/]shims/);
  const r = spawnSync('sh', ['-c', 'open -a Slack'], { env, encoding: 'utf8' });
  assert.equal(r.status, 126);
  assert.match(r.stderr, /blocked/);
  const ok = spawnSync('sh', ['-c', 'echo fine'], { env, encoding: 'utf8' });
  assert.equal(ok.stdout.trim(), 'fine');
});
