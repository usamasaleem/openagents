import { describe, expect, it } from 'vitest';
import type { AgentModelOptions } from '@/components/agents/use-agent-model-options';
import type { WorkspaceAgent } from '@/lib/types';
import { muzmesh } from '../index';
import { modelChangeExtras } from '../model-fields';
import { effortApplies } from './effort-field';

const models = [
  { id: 'opus', label: 'Opus', efforts: ['low', 'high', 'max'], cliDefault: true },
  { id: 'haiku', label: 'Haiku' },
];
const agent = (reasoningEffort?: string | null) => ({ agentName: 'a', reasoningEffort }) as WorkspaceAgent;
const opts = (over: Partial<AgentModelOptions>) =>
  ({ isCloud: false, modelApplies: true, agent: agent(null), accountModels: models, ...over }) as AgentModelOptions;

describe('reasoning effort extension', () => {
  it('is registered as a model field', () => {
    expect(muzmesh.modelFields.map((f) => f.id)).toContain('reasoning-effort');
  });

  it('clears an effort the new model does not take, in the same save', () => {
    expect(modelChangeExtras(agent('max'), models, 'haiku')).toEqual({ reasoning_effort: '' });
    expect(modelChangeExtras(agent('max'), models, 'opus')).toEqual({});
    expect(modelChangeExtras(agent(null), models, 'haiku')).toEqual({});
  });

  it('applies only when the server and the launcher both support it', () => {
    expect(effortApplies(opts({}))).toBe(true);
    expect(effortApplies(opts({ isCloud: true }))).toBe(false);
    expect(effortApplies(opts({ agent: agent(undefined) }))).toBe(false); // old server
    expect(effortApplies(opts({ accountModels: [{ id: 'x', label: 'X' }] }))).toBe(false); // old launcher
  });
});
