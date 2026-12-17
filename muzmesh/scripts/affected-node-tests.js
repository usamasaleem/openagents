#!/usr/bin/env node
/**
 * Dependency-aware test selection for packages/agent-connector.
 *
 *   node affected-node-tests.js <package dir> <changed file>...   (paths relative to the package)
 *
 * Prints the test files that (transitively) require a changed file, one per
 * line, or ALL when a change can't be traced (package.json, fixtures, non-JS).
 * The full suite takes ~40s; a change to one adapter usually needs a few files.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const [pkg, ...changed] = process.argv.slice(2);
if (!pkg || !changed.length) { console.error('usage: affected-node-tests.js <pkg> <file>...'); process.exit(2); }
const root = path.resolve(pkg);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : walk(p);
    return /\.(c|m)?js$/.test(e.name) ? [p] : [];
  });
}

function resolveDep(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [base, `${base}.js`, `${base}.cjs`, `${base}.mjs`, path.join(base, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const files = ['src', 'bin', 'test'].flatMap((d) => (fs.existsSync(path.join(root, d)) ? walk(path.join(root, d)) : []));
const dependents = new Map(); // file -> files that require it
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const dep = resolveDep(file, m[1] || m[2]);
    if (!dep) continue;
    if (!dependents.has(dep)) dependents.set(dep, new Set());
    dependents.get(dep).add(file);
  }
}

// Tests that load src files by path (spawn, path.join(__dirname, '..', 'src', 'x.js'))
// don't show up as requires. Link them by quoted file name; over-selecting is safe.
const byBasename = new Map();
for (const f of files) if (!f.startsWith(path.join(root, 'test') + path.sep)) {
  const b = path.basename(f);
  if (!byBasename.has(b)) byBasename.set(b, []);
  byBasename.get(b).push(f);
}
for (const file of files) {
  if (!file.endsWith('.test.js')) continue;
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/['"`]([\w./-]*?([\w.-]+\.(?:c|m)?js))['"`]/g)) {
    for (const dep of byBasename.get(m[2]) || []) {
      if (!dependents.has(dep)) dependents.set(dep, new Set());
      dependents.get(dep).add(file);
    }
  }
}

const isTest = (f) => f.startsWith(path.join(root, 'test') + path.sep) && f.endsWith('.test.js');
const tests = new Set();
for (const rel of changed) {
  const abs = path.resolve(root, rel);
  const traceable = /\.(c|m)?js$/.test(abs) && fs.existsSync(abs)
    && ['src', 'bin', 'test'].some((d) => abs.startsWith(path.join(root, d) + path.sep));
  if (!traceable) {
    console.log('ALL');
    process.exit(0);
  }
  const seen = new Set([abs]);
  const queue = [abs];
  while (queue.length) {
    const f = queue.shift();
    if (isTest(f)) tests.add(f);
    for (const d of dependents.get(f) || []) if (!seen.has(d)) { seen.add(d); queue.push(d); }
  }
}
for (const t of [...tests].sort()) console.log(path.relative(root, t));
