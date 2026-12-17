'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { SelectGroup, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AgentModelOptions } from '@/components/agents/use-agent-model-options';
import { workspaceApi } from '@/lib/api';
import { localize } from '../registry';
import { useLocale } from '../hooks';
import { effortLevelsFor } from './levels';
import { LEVELS, MESSAGES } from './messages';

/** "Provider default", as a value a Select can hold. */
const DEFAULT_EFFORT = '__default__';
const HINT = 'text-xs leading-relaxed text-muted-foreground';

/**
 * Offered only when both ends support it: the server returns the field, and the
 * agent's launcher reports levels for at least one of its CLI's models.
 */
export function effortApplies(m: AgentModelOptions): boolean {
  return !m.isCloud && m.modelApplies && m.agent?.reasoningEffort !== undefined
    && Boolean(m.accountModels?.some((model) => model.efforts?.length));
}

/** Reasoning effort, under the model it belongs to, and what the next reply runs on. */
export function EffortField({ m }: { m: AgentModelOptions }) {
  const locale = useLocale();
  const [saving, setSaving] = useState(false);
  if (!effortApplies(m) || !m.agent) return null;
  const agent = m.agent;

  const text = (key: keyof typeof MESSAGES, params: Record<string, string> = {}) =>
    localize(MESSAGES[key], locale).replace(/\{(\w+)\}/g, (_, k: string) => params[k] ?? '');
  // A level the CLI has not heard of yet is shown by its own name.
  const label = (level: string) => (LEVELS[level] ? localize(LEVELS[level], locale) : level);

  const currentEffort = agent.reasoningEffort || '';
  const levels = effortLevelsFor(m.accountModels, m.currentModel);
  // A saved level the list lacks stays listed, as an unlisted model does.
  const options = currentEffort && !levels.includes(currentEffort) ? [currentEffort, ...levels] : levels;
  const model = m.currentModel
    ? m.pickerOptions?.find((o) => o.id === m.currentModel)?.label || m.currentModel
    : m.pickerOptions?.find((o) => o.cliDefault)?.label || text('defaultModel');

  const save = async (value: string) => {
    setSaving(true);
    try {
      await workspaceApi.updateMember(agent.agentName, { reasoning_effort: value });
      await m.refreshWorkspace();
      toast.success(text('saved'));
    } catch {
      toast.error(text('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <span className="pt-1 text-xs font-medium text-foreground/80">{text('field')}</span>
      <Select
        value={currentEffort || DEFAULT_EFFORT}
        onValueChange={(v) => void save(v === DEFAULT_EFFORT ? '' : v)}
        disabled={saving || m.savingModel || options.length === 0}
      >
        <SelectTrigger className="w-full" aria-label={text('field')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value={DEFAULT_EFFORT}>{text('default')}</SelectItem>
            {options.map((level) => (
              <SelectItem key={level} value={level}>{label(level)}</SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {options.length === 0 && <p className={HINT}>{text('unsupported')}</p>}
      <p className={HINT} data-effective-model>
        {currentEffort ? text('effective', { model, effort: label(currentEffort) }) : text('effectiveDefault', { model })}
      </p>
    </>
  );
}
