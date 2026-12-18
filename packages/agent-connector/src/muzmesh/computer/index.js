'use strict';

/**
 * Muzmesh mini computers: tell an agent about the small Linux desktop it owns.
 *
 * Computers are made with `muzmesh/computer/mm-computer`, one JSON file each.
 * An agent with none gets no extra text.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function computersDir() {
  return process.env.MUZMESH_COMPUTERS_DIR || path.join(os.homedir(), 'MuzMesh', 'computers');
}

function findComputer(agentName, workspaceId) {
  let files;
  try {
    files = fs.readdirSync(computersDir());
  } catch {
    return null;
  }
  for (const file of files) {
    if (!file.startsWith('mm-computer-') || !file.endsWith('.json')) continue;
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(computersDir(), file), 'utf8'));
      if (entry.agent === agentName && entry.workspace_id === workspaceId
          && /^mm-computer-[a-z0-9-]+$/.test(entry.name)) return entry;
    } catch {
      // A half-written or damaged file is not a computer.
    }
  }
  return null;
}

function computerNote(agentName, workspaceId) {
  const computer = findComputer(agentName, workspaceId);
  if (!computer) return '';
  const tool = `~/MuzMesh/bin/mm-computer ${computer.name}`;
  return (
    '\n\n## Your computer\n' +
    'You have your own small Linux desktop (1280x800) with a browser, a terminal and a file manager. ' +
    'People can watch and click its screen in the workspace settings. ' +
    'Use it when a task needs a desktop or a browser of your own; it is separate from the Mac you run on.\n' +
    `- See the screen: \`${tool} screenshot\` prints an image file path; open that image to look.\n` +
    `- Act: \`${tool} click X Y\`, \`double X Y\`, \`type "text"\`, \`key Return\`, \`scroll down\`, \`browser https://...\`\n` +
    `- Shell inside it: \`${tool} run "command"\`\n` +
    `- If it is off: \`~/MuzMesh/bin/mm-computer start ${computer.name}\`\n` +
    'Look at the screen again after each action. Ask a person to sign in for you; never type passwords.\n'
  );
}

module.exports = { computerNote, findComputer };
