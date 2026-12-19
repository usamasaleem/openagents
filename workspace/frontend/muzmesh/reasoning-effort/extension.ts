import type { MuzmeshExtension } from '../registry';
import { EffortField } from './effort-field';
import { effortLevelsFor } from './levels';

/**
 * Per-agent reasoning effort. Server side (migration 109, PATCH members,
 * model.set event) and the connector adapters stay where they are, because they
 * ride the existing model path. See muzmesh/CUSTOMIZATIONS.md.
 */
export const reasoningEffortExtension: MuzmeshExtension = {
  id: 'reasoning-effort',
  modelFields: [{
    id: 'reasoning-effort',
    component: EffortField,
    // An effort the new model does not take is cleared in the same save.
    onModelChange: (agent, models, modelId): Record<string, string> =>
      agent.reasoningEffort && !effortLevelsFor(models, modelId).includes(agent.reasoningEffort)
        ? { reasoning_effort: '' }
        : {},
  }],
};
