'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lessons = require('../src/muzmesh/lessons');

function store(items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-'));
  fs.writeFileSync(path.join(dir, 'ws-1.json'), JSON.stringify({ lessons: items }));
  process.env.MUZMESH_LESSONS_DIR = dir;
  return dir;
}

describe('muzmesh lessons', () => {
  it('shows only approved lessons, for this agent or everyone', () => {
    store([
      { id: 'a', status: 'approved', text: 'landbook means land-book.com', agent: null },
      { id: 'b', status: 'pending', text: 'not approved yet, must not appear' },
      { id: 'c', status: 'approved', text: 'only for claude-3', agent: 'claude-3' },
      { id: 'd', status: 'rejected', text: 'rejected one' },
    ]);
    const note = lessons.lessonsNote('claude-2', 'ws-1');
    assert.match(note, /landbook means land-book\.com/);
    assert.doesNotMatch(note, /not approved|only for claude-3|rejected one/);
    assert.equal(lessons.lessonsNote('claude-2', 'other-ws'), '');
    assert.equal(lessons.lessonsNote('claude-2', '../etc'), '');
  });

  it('prints nothing without lessons', () => {
    process.env.MUZMESH_LESSONS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-empty-'));
    assert.equal(lessons.lessonsNote('claude-2', 'ws-1'), '');
  });

  it('builds a transcript from final answers and people, hiding keys and emails', () => {
    const now = Date.now();
    const ev = (source, content, kind, sender = 'agent') => ({ timestamp: now, source, payload: { content, sender_type: sender, channel: 'c1' }, metadata: { status_kind: kind } });
    const { text, people } = lessons.transcriptOf([
      ev('human:u@example.com', 'open landbook, mail me at u@example.com', undefined, 'human'),
      ev('openagents:claude-2', 'Bash › ls', undefined),
      ev('openagents:claude-2', 'Could not open it. key abcdefghijklmnopqrstuvwxyz0123456789', 'completed'),
    ], now - 1000);
    assert.equal(people, 1);
    assert.match(text, /PERSON: open landbook/);
    assert.match(text, /AGENT claude-2: Could not open/);
    assert.doesNotMatch(text, /Bash ›|u@example\.com|abcdefghijklmnopqrstuvwxyz0123456789/);
  });

  it('reads the model answer as up to three real sentences', () => {
    assert.deepEqual(lessons.parseLessons('Here: ["Use the live site, not a local build.", "x", "Never run npm install in the person\'s repos."]'),
      ['Use the live site, not a local build.', "Never run npm install in the person's repos."]);
    assert.deepEqual(lessons.parseLessons('[]'), []);
    assert.deepEqual(lessons.parseLessons('no json'), []);
  });

  it('is part of every agent prompt', () => {
    store([{ id: 'a', status: 'approved', text: 'Always say which project you used.' }]);
    const { buildWorkspaceIdentity } = require('../src/adapters/workspace-prompt');
    assert.match(buildWorkspaceIdentity('claude-2', 'ws-1', 'general'), /Always say which project you used\./);
  });
});
