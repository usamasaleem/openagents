'use strict';

/**
 * Agent names belong to a workspace, not to the device (Muzmesh).
 *
 * The device keeps every agent under one unique `name` (its processes, folders
 * and logs hang off it). When another workspace already has that name, the new
 * agent gets a device name with a suffix and keeps what its owner typed in
 * `as`, which is the only name its workspace ever sees.
 */

const workspaceName = (entry) => entry.as || entry.name;

const inWorkspace = (entry, node) => Boolean(entry.network)
  && (entry.network === node.workspace_slug || entry.network === node.workspace_id);

/** The device name of the agent this workspace calls `name`. */
function localName(agents, node, name) {
  const entry = agents.find((a) => inWorkspace(a, node) && workspaceName(a) === name);
  return entry ? entry.name : name;
}

/** A free device name for a new agent; throws when the workspace has one. */
function newLocalName(agents, node, name) {
  if (agents.some((a) => inWorkspace(a, node) && workspaceName(a) === name)) {
    throw new Error(`Agent '${name}' already exists`);
  }
  const taken = new Set(agents.map((a) => a.name));
  if (!taken.has(name)) return name;
  const base = `${name}-${String(node.workspace_id || node.workspace_slug).slice(0, 8)}`;
  let free = base;
  for (let i = 2; taken.has(free); i++) free = `${base}-${i}`;
  return free;
}

module.exports = { workspaceName, localName, newLocalName };
