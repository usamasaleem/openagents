import { describe, expect, it } from 'vitest';
import { kitOf, rulesFor } from './kit';

const base = { agentType: 'claude', nodeId: null, serverHost: null, workingDir: null, model: null, enabledSkills: null, runtimeName: null };

describe('kitOf', () => {
  it('reads a bot on a computer with skills and a switched-off browser', () => {
    const k = kitOf({ ...base, nodeId: 'n1', workingDir: '/Users/mac/MuzMesh/sales', model: 'opus', enabledSkills: { browser: false, installed: ['anthropic/pdf', 'lead_research'] } });
    expect(k).toMatchObject({ where: 'computer', place: 'sales', engine: 'Claude Code', model: 'opus', browser: false, files: true, computer: true });
    expect(k.skills).toEqual(['Pdf', 'Lead research']);
  });

  it('a cloud bot has no computer and everything on by default', () => {
    expect(kitOf(base)).toMatchObject({ where: 'cloud', computer: false, browser: true, skills: [] });
  });
});

describe('rulesFor', () => {
  it('links apps to the send and spend rules', () => {
    const rules = [{ kind: 'external_send', label: 'Send email', bucket: 'ask' as const, who: 'any' }, { kind: 'deploy', label: 'Deploy', bucket: 'ask' as const, who: 'admin' }];
    expect(rulesFor('apps', rules).map((r) => r.kind)).toEqual(['external_send']);
  });
});
