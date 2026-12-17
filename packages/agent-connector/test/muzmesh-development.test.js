const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const dev = require('../src/muzmesh/development');
const cli = path.resolve(__dirname, '../bin/mm-dev.js');
const device = '11111111-2222-3333-4444-555555555555';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-dev-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cwd = path.join(dir, 'repo');
  fs.mkdirSync(cwd);
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(cwd, 'file name'), 'before\n');
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { test: 'node --version' } }));
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
  return { dir, cwd, run, git };
}

test('reports status and keeps patches local', t => {
  const { cwd, run } = fixture(t);
  fs.writeFileSync(path.join(cwd, 'file name'), 'after\n');
  fs.writeFileSync(path.join(cwd, 'untracked'), 'local only');
  const data = JSON.parse(run('status'));
  assert.equal(data.total, 2);
  assert.equal(data.branch, 'main');
  assert.ok(!JSON.stringify(data).includes('after'));
  assert.match(run('diff', 'file name'), /\+after/);
  assert.match(run('test'), /v\d+/);
});

test('parallel branches exclude overlapping writers and releases', async t => {
  const { cwd, dir, run } = fixture(t);
  const second = path.join(dir, 'other');
  run('worktree', 'feature/a', second);
  assert.equal(dev.snapshot(cwd).worktrees.length, 2);
  await dev.locked(cwd, false, async () => {
    await assert.rejects(dev.locked(cwd, false, () => {}));
    await assert.rejects(dev.locked(second, true, () => {}));
    await dev.locked(second, false, () => {});
  });
  await dev.locked(second, true, async () => {
    await assert.rejects(dev.locked(cwd, false, () => {}));
  });
});

test('only a fresh device-specific export is available', t => {
  const { cwd, dir } = fixture(t);
  const report = dev.snapshot(cwd, 'org/repo', '3000');
  dev.writeReport(device, report, dir);
  assert.deepEqual(dev.readReport(device, dir), report);
  assert.throws(() => dev.readReport(device.replace('1','2'), dir));
  assert.throws(() => dev.readReport('../repo', dir));
  dev.writeReport(device, { ...report, observedAt: new Date(0).toISOString() }, dir);
  assert.throws(() => dev.readReport(device, dir));
  assert.throws(() => dev.snapshot(cwd, null, '3000;echo'));
  assert.throws(() => dev.branch('--force'));
  assert.throws(() => dev.repository('https://github.com/a/b'));
});

test('merge, deploy, export and push fail closed without interactive approval', t => {
  const { cwd, dir, git } = fixture(t);
  const sha = git('rev-parse', 'HEAD');
  git('switch', '-qc', 'feature');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const stub = (name, code) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + code, { mode: 0o700 });
  stub('git', 'case "$1" in ls-remote) case "$3" in refs/tags/*) printf "%s\\t%s\\n" "'+sha+'" "$3";; esac;; push) touch sent;; *) exec "'+real+'" "$@";; esac');
  stub('gh', 'if [ "$2" = view ]; then echo \'{"state":"OPEN","baseRefName":"main","headRefOid":"'+sha+'"}\'; else touch sent; fi');
  for (const args of [['merge','org/repo','1'], ['deploy','org/repo','deploy.yml','v1'], ['pr','org/repo','main'], ['export',device]]) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH } });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Interactive approval required/);
    assert.ok(!fs.existsSync(path.join(cwd, 'sent')));
  }
});

test('daemon returns exports only to the requesting pairing and refuses supplied paths', async t => {
  const { Daemon } = require('../src/daemon');
  const { dir, cwd } = fixture(t);
  const report = dev.snapshot(cwd);
  dev.writeReport(device, report, dir);
  const read = dev.readReport;
  t.mock.method(dev, 'readReport', id => read(id, dir));
  const results = [];
  const daemon = { config: {}, _nodeClientFor: n => ({
    nodeCommandResult: async (cmd, _, result) => results.push({ id: n.node_id, result }),
  }) };
  for (const [id, args] of [[device, {}], [device.replace('1', '2'), {}], [device, { path: cwd }]]) {
    await Daemon.prototype._runNodeCommand.call(daemon, { node_id: id }, { action: 'development_report', args });
  }
  assert.deepEqual(results[0].result.data, report);
  assert.equal(results[1].result.ok, false);
  assert.equal(results[2].result.ok, false);
  assert.equal(dev.readReport.mock.callCount(), 2);
});
