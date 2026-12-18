'use strict';

/**
 * Muzmesh: files an agent made on its own computer (screenshots, PDFs, data)
 * must be visible in the thread. The connector can read the agent's disk and
 * the browser cannot, so the connector uploads them and rewrites the link to
 * the workspace file. Upstream only did this for .html/.md links inside the
 * working folder; this adds images (also `![alt](path)`), PDFs and plain data
 * files, and the agent's own folders (working dir, ~/.openagents/agents/<name>). Hidden folders and anything else are still never read.
 */
const os = require('node:os');
const path = require('node:path');

const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', csv: 'text/csv', txt: 'text/plain', json: 'application/json',
  html: 'text/html', htm: 'text/html', md: 'text/markdown', markdown: 'text/markdown',
};
const EXTENSIONS = Object.keys(TYPES).join('|');
const MAX_BYTES = 15 * 1024 * 1024;

function contentTypeOf(filename) {
  const ext = String(filename).split('.').pop().toLowerCase();
  return TYPES[ext] || 'application/octet-stream';
}

/** Folders an agent may publish from: its working dir and its own agent dir. */
function allowedRoots(workingDir, agentName, env = process.env) {
  const roots = [];
  if (workingDir) roots.push(workingDir);
  if (agentName) roots.push(path.join(env.HOME || os.homedir(), '.openagents', 'agents', agentName));
  return roots;
}

/** `~/x.png` -> absolute. */
function expandHome(p, env = process.env) {
  return p.startsWith('~/') ? path.join(env.HOME || os.homedir(), p.slice(2)) : p;
}

module.exports = { TYPES, EXTENSIONS, MAX_BYTES, contentTypeOf, allowedRoots, expandHome };
