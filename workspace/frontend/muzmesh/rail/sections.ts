/**
 * Agent sections in the rail, like Grok's Bots sections: named, collapsible
 * groups the user sorts agents into. Kept per workspace in this browser until
 * departments are stored on the server (Studio Floor step 4).
 */
export interface Section { id: string; name: string; collapsed?: boolean }
export interface SectionState { sections: Section[]; assign: Record<string, string> }

export const UNSORTED = 'unsorted';

export const DEFAULT_SECTIONS: SectionState = {
  sections: [
    { id: 'studio', name: 'Studio' }, { id: 'sales', name: 'Sales' }, { id: 'design', name: 'Design' },
    { id: 'marketing', name: 'Marketing' }, { id: 'dev', name: 'Dev' },
  ],
  assign: {},
};

const key = (workspaceId: string) => `muzmesh.rail.sections.${workspaceId}`;

export function loadSections(workspaceId: string, storage: Pick<Storage, 'getItem'> = localStorage): SectionState {
  try {
    const raw = storage.getItem(key(workspaceId));
    if (!raw) return DEFAULT_SECTIONS;
    const parsed = JSON.parse(raw) as SectionState;
    if (!Array.isArray(parsed.sections) || typeof parsed.assign !== 'object' || !parsed.assign) return DEFAULT_SECTIONS;
    return parsed;
  } catch { return DEFAULT_SECTIONS; }
}

export function saveSections(workspaceId: string, state: SectionState, storage: Pick<Storage, 'setItem'> = localStorage) {
  try { storage.setItem(key(workspaceId), JSON.stringify(state)); } catch { /* storage full or blocked */ }
}

/** Agents by section, in section order; agents without a known section go to Unsorted (last). */
export function arrange<T extends { agentName: string }>(state: SectionState, agents: T[]) {
  const ids = new Set(state.sections.map((s) => s.id));
  const out = state.sections.map((s) => ({ section: s, agents: [] as T[] }));
  const unsorted: T[] = [];
  for (const a of agents) {
    const sid = state.assign[a.agentName];
    if (sid && ids.has(sid)) out.find((o) => o.section.id === sid)!.agents.push(a);
    else unsorted.push(a);
  }
  return { sections: out, unsorted };
}

export function moveAgent(state: SectionState, agentName: string, sectionId: string): SectionState {
  const assign = { ...state.assign };
  if (sectionId === UNSORTED) delete assign[agentName]; else assign[agentName] = sectionId;
  return { ...state, assign };
}

export function addSection(state: SectionState, name: string): SectionState {
  const clean = name.trim().slice(0, 40);
  if (!clean) return state;
  const base = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
  let id = base; let n = 2;
  while (state.sections.some((s) => s.id === id) || id === UNSORTED) id = `${base}-${n++}`;
  return { ...state, sections: [...state.sections, { id, name: clean }] };
}

export function toggleSection(state: SectionState, id: string): SectionState {
  return { ...state, sections: state.sections.map((s) => s.id === id ? { ...s, collapsed: !s.collapsed } : s) };
}
