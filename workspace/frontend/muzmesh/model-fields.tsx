'use client';

/** Glue for the Model section of agent settings. See registry `modelFields`. */
import { createElement } from 'react';
import type { AgentModelOptions } from '@/components/agents/use-agent-model-options';
import type { AgentCatalogModel, WorkspaceAgent } from '@/lib/types';
import { muzmesh } from './index';

export function ModelFieldExtensions({ m }: { m: AgentModelOptions }) {
  return <>{muzmesh.modelFields.map((field) => createElement(field.component, { key: field.id, m }))}</>;
}

/** Merged extra PATCH fields for a model change (e.g. clearing an effort the new model lacks). */
export function modelChangeExtras(agent: WorkspaceAgent, models: AgentCatalogModel[] | null, modelId: string): Record<string, string> {
  return Object.assign({}, ...muzmesh.modelFields.map((field) => field.onModelChange?.(agent, models, modelId) ?? {}));
}
