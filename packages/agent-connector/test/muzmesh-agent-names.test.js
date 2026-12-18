'use strict';
/** Two workspaces on one device can each have an agent of the same name. */
const { describe, it } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
require('./helpers/temp-home').useTempHome();
const { Daemon } = require('../src/daemon');
const { Config } = require('../src/config');
const { EnvManager } = require('../src/env');
const { Registry } = require('../src/registry');
const { parseYaml, serializeYaml } = require('../src/config');
const { workspaceName, localName, newLocalName } = require('../src/muzmesh/agent-names');

const one = { workspace_id: '11111111-aaaa', workspace_slug: 'one' };
const two = { workspace_id: '22222222-bbbb', workspace_slug: 'two' };

describe('agent names per workspace', () => {
  const first = { name: 'claude-3', type: 'claude', network: 'one' };

  it('keeps the typed name when the device has no agent of that name', () => {
    assert.equal(newLocalName([], one, 'claude-3'), 'claude-3');
  });

  it('gives a second workspace its own device entry under the same name', () => {
    const key = newLocalName([first], two, 'claude-3');
    assert.equal(key, 'claude-3-22222222');
    const second = { name: key, as: 'claude-3', type: 'claude', network: 'two' };
    const agents = [first, second];
    assert.equal(localName(agents, one, 'claude-3'), 'claude-3');
    assert.equal(localName(agents, two, 'claude-3'), key);
    assert.equal(workspaceName(second), 'claude-3');
    assert.throws(() => newLocalName(agents, two, 'claude-3'), /already exists/);
    const [, saved] = parseYaml(serializeYaml({ agents, networks: [] })).agents;
    assert.equal(saved.as, 'claude-3');
  });

  it('refuses a name the workspace already has', () => {
    assert.throws(() => newLocalName([first], one, 'claude-3'), /already exists/);
  });

  it("never resolves to another workspace's aliased agent", () => {
    assert.equal(localName([{ name: 'x', as: 'y', network: 'one' }], two, 'y'), 'y');
  });
});

describe('adding a name another workspace already has', () => {
  it('creates it, reports it by the typed name, and removes only that one', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-names-'));
    const config = new Config(dir);
    const daemon = new Daemon(config, new EnvManager(dir), new Registry(dir));
    config.addAgent({ name: 'claude-3', type: 'claude' });
    config.setAgentNetwork('claude-3', 'one');
    const node = { node_id: 'n2', ...two, token: 'tok', endpoint: 'https://ws' };
    daemon._runAgn = async ([verb, name]) => {
      if (verb === 'create') config.addAgent({ name, type: 'claude' });
      if (verb === 'connect') config.setAgentNetwork(name, 'two');
      if (verb === 'remove') config.removeAgent(name);
      return { code: 0, stdout: '', stderr: '' };
    };
    daemon._probeAgent = async () => null;
    daemon._askCliModels = () => {};
    daemon.stopAgent = async () => {};
    let result;
    daemon._nodeClients.set('n2', { nodeCommandResult: async (id, token, res) => { result = res; } });
    const run = (action) => daemon._runNodeCommand(node, {
      commandId: action, action, args: { name: 'claude-3', type: 'claude', workingDir: path.join(dir, 'wd') },
    });

    await run('create_agent');
    assert.equal(result.ok, true, result.message);
    assert.equal(result.message, "Agent 'claude-3' created");
    assert.deepEqual(daemon._buildRoster(node).map((a) => a.name), ['claude-3']);

    await run('remove_agent');
    assert.equal(result.ok, true, result.message);
    assert.deepEqual(config.getAgents().map((a) => [a.name, a.network]), [['claude-3', 'one']]);
  });
});
