'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, spawnSync } = require('node:child_process');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function capture(program, args, cwd) {
  return execFileSync(program, args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024,
    timeout: 30000, windowsHide: true,
  }).trimEnd();
}
function run(program, args, cwd) {
  const result = spawnSync(program, args, { cwd, stdio: 'inherit', shell: false });
  check(result.status === 0, 'Command failed or was interrupted');
}

function repository(name) {
  check(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name || ''), 'Expected GitHub OWNER/REPO');
  return name;
}

function branch(name) {
  check(/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(name || ''), 'Invalid branch');
  capture('git', ['check-ref-format', 'refs/heads/' + name]);
  return name;
}

function snapshot(root, repo, preview) {
  const git = (...args) => capture('git', args, root);
  const status = git('status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=normal');
  const files = status.split('\0').filter(Boolean);
  const trees = git('worktree', 'list', '--porcelain', '-z').split('\0\0').filter(Boolean);
  const port = preview ? Number(preview) : null;
  check(port === null || (Number.isInteger(port) && port >= 1024 && port <= 65535), 'Expected local preview port');
  return {
    observedAt: new Date().toISOString(),
    repo: repo ? repository(repo) : null, port,
    name: path.basename(root), head: git('rev-parse', 'HEAD'),
    branch: git('branch', '--show-current') || 'HEAD',
    branches: git('for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes').split('\n').filter(Boolean).slice(0, 100),
    worktrees: trees.slice(0, 50).map(tree => {
      const rows = tree.split('\0');
      return { branch: (rows.find(s => s.startsWith('branch ')) || 'HEAD').replace(/^branch refs\/heads\//, ''),
        head: (rows.find(s => s.startsWith('HEAD ')) || '').slice(5) };
    }),
    total: files.length,
    files: files.slice(0, 200).map(s => ({ status: s.slice(0, 2), file: s.slice(3) })),
  };
}

// The daemon only reads an explicitly exported file for its own pairing.
// No repository operation or user-provided command is reachable here.
function reportPath(id, home = os.homedir()) {
  check(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id), 'Expected device UUID');
  return path.join(home, '.openagents', 'development', id + '.json');
}
function readReport(id, home) {
  const file = reportPath(id, home);
  const info = fs.lstatSync(file);
  check(info.isFile() && info.size <= 128 * 1024, 'Invalid report');
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  const age = Date.now() - Date.parse(report.observedAt);
  check(age >= 0 && age < 3600000, 'Report expired');
  return report;
}
function writeReport(id, report, home) {
  const file = reportPath(id, home);
  const data = JSON.stringify(report);
  check(Buffer.byteLength(data) <= 128 * 1024, 'Report too large');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + process.pid;
  fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Atomic directory creation. Never steal locks left by interrupted processes.
async function locked(root, exclusive, work) {
  const gitPath = flag => capture('git', ['rev-parse', '--path-format=absolute', flag], root);
  const common = gitPath('--git-common-dir');
  const dir = path.join(common, 'muzmesh-active');
  fs.mkdirSync(dir, { recursive: true });
  const gate = path.join(common, 'muzmesh-release.lock');
  const own = exclusive ? gate : path.join(dir, path.basename(gitPath('--git-dir')));
  try { fs.mkdirSync(own); } catch { throw new Error('Worktree or release already locked'); }
  try {
    check(exclusive ? fs.readdirSync(dir).length === 0 : !fs.existsSync(gate), 'Concurrent work in progress');
    return await work();
  } finally { fs.rmdirSync(own); }
}

async function approve(label) {
  check(process.stdin.isTTY && process.stdout.isTTY, 'Interactive approval required');
  const rl = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
  try {
    const expected = 'APPROVE ' + label;
    check(await rl.question('Type ' + expected + ' to continue: ') === expected, 'Cancelled');
  } finally { rl.close(); }
}

async function main([action, a, b, c]) {
  if (!action || action === 'help') {
    console.log('mm-dev clone OWNER/REPO | status | diff [file] | fetch | worktree NEW_BRANCH DIR | terminal | agent claude|codex | review [BASE] | test | preview PORT | export DEVICE_UUID [OWNER/REPO|-] [PORT] | pr OWNER/REPO BASE | prs OWNER/REPO | merge OWNER/REPO PR | deploy OWNER/REPO WORKFLOW TAG');
    return;
  }
  if (action === 'clone') return run('gh', ['repo', 'clone', repository(a)]);
  const root = capture('git', ['rev-parse', '--show-toplevel']);
  const git = (...args) => capture('git', args, root);
  const head = git('rev-parse', 'HEAD');
  if (action === 'status') return console.log(JSON.stringify(snapshot(root), null, 2));
  if (action === 'diff') {
    const paths = a ? [a] : [];
    return run('git', ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', ...paths], root);
  }
  if (action === 'prs') return run('gh', ['pr', 'list', '--repo', repository(a)], root);
  if (action === 'export') {
    reportPath(a);
    const report = snapshot(root, b === '-' ? null : b, c);
    console.log(JSON.stringify(report, null, 2));
    await approve('EXPORT ' + a);
    return writeReport(a, report);
  }
  if (action === 'preview') {
    const port = snapshot(root, null, a).port;
    check(port, 'Provide a port');
    return run(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open',
      ['http://127.0.0.1:' + port], root);
  }
  await locked(root, ['merge', 'deploy', 'pr', 'fetch', 'worktree'].includes(action), async () => {
    if (action === 'fetch') return run('git', ['fetch', 'origin'], root);
    if (action === 'worktree') {
      check(b && !fs.existsSync(b), 'Specify a new directory');
      return run('git', ['worktree', 'add', '-b', branch(a), path.resolve(b), head], root);
    }
    if (action === 'terminal') return run(process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || '/bin/sh'), [], root);
    if (action === 'agent') {
      check(['claude', 'codex'].includes(a), 'Expected claude or codex');
      check(git('rev-parse', '--git-dir') !== '.git' && git('branch', '--show-current'), 'Use a linked branch worktree');
      return run(a, [], root);
    }
    if (action === 'review') return run('codex', ['--sandbox', 'read-only', 'review', ...(a ? ['--base', branch(a)] : ['--uncommitted'])], root);
    if (action === 'test') {
      const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
      check(pkg.scripts && pkg.scripts.test, 'Run this from a package with a test script');
      if (Number(process.versions.node.split('.')[0]) < 22) {
        return run(process.platform === 'win32' ? 'cmd.exe' : 'npm',
          process.platform === 'win32' ? ['/d', '/c', 'npm test'] : ['test'], process.cwd());
      }
      return run(process.execPath, ['--run', 'test'], process.cwd());
    }
    const repo = repository(a);
    const remote = 'https://github.com/' + repo + '.git';
    const gh = (...args) => capture('gh', [...args, '--repo', repo], root);
    const clean = () => check(git('rev-parse', 'HEAD') === head && !git('status', '--porcelain'), 'Require clean unchanged HEAD');
    clean();
    if (action === 'pr') {
      const current = branch(git('branch', '--show-current'));
      check(branch(b) !== current && !/^(main|master|develop|release|openagents-release)$/i.test(current), 'Use a feature branch');
      check(!git('ls-remote', '--heads', remote, 'refs/heads/' + current), 'Remote branch already exists');
      await approve('PUBLISH ' + repo + ' ' + current + ' ' + head + ' INTO ' + b);
      clean();
      run('git', ['push', '--force-with-lease=refs/heads/' + current + ':', remote, head + ':refs/heads/' + current], root);
      return run('gh', ['pr', 'create', '--repo', repo, '--head', current, '--base', b, '--web'], root);
    }
    if (action === 'merge') {
      check(/^[1-9][0-9]*$/.test(b), 'Expected PR number');
      const view = () => gh('pr', 'view', b, '--json', 'headRefOid,baseRefName,state,isDraft');
      const original = view();
      const pr = JSON.parse(original);
      check(pr.state === 'OPEN' && !pr.isDraft && pr.headRefOid === head, 'Check out the exact open PR head');
      await approve('MERGE ' + repo + '#' + b + ' INTO ' + branch(pr.baseRefName) + ' ' + head);
      clean();
      check(view() === original, 'PR changed');
      return run('gh', ['pr', 'merge', b, '--repo', repo, '--merge', '--match-head-commit', head], root);
    }
    if (action === 'deploy') {
      check(/^[A-Za-z0-9_][A-Za-z0-9_.-]*\.ya?ml$/.test(b || ''), 'Expected workflow filename');
      const ref = 'refs/tags/' + branch(c);
      const verify = () => {
        const refs = git('ls-remote', remote, ref, ref + '^{}', 'refs/heads/' + c).split('\n');
        check(!refs.some(line => line.endsWith('refs/heads/' + c)) && refs.some(line => line === head + '\t' + ref + '^{}' ||
          line === head + '\t' + ref), 'Require an unambiguous release tag at HEAD');
      };
      verify();
      await approve('DEPLOY ' + repo + ' ' + b + ' ' + c + ' ' + head);
      clean();
      verify();
      return run('gh', ['workflow', 'run', b, '--repo', repo, '--ref', c], root);
    }
    throw new Error('Unknown command. Run mm-dev help');
  });
}
module.exports = { main, snapshot, readReport, writeReport, locked, approve, repository, branch };
