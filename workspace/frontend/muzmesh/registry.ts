/**
 * Muzmesh extension registry: the one place custom frontend features attach.
 *
 * Upstream files only call the helpers below (one line each, listed in
 * muzmesh/CUSTOMIZATIONS.md). To add a feature, write it under `muzmesh/` and
 * add it to `EXTENSIONS` in `extensions.ts`. See muzmesh/ARCHITECTURE.md.
 */
import type { ComponentType, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { AgentModelOptions } from '@/components/agents/use-agent-model-options';
import type { AgentCatalogModel, WorkspaceAgent } from '@/lib/types';

/** Extension views live beside the core `ViewMode`s under an `ext:` prefix. */
export type ExtensionViewMode = `ext:${string}`;

/** Extension strings carry their own translations; en-US is the fallback. */
export type LocalizedText = { 'en-US': string } & Partial<Record<string, string>>;

export interface ViewExtension {
  /** Unique id; the view mode becomes `ext:<id>`. */
  id: string;
  label: LocalizedText;
  icon: LucideIcon;
  component: ComponentType;
  /** Hide the nav item unless this returns true. Defaults to visible. */
  isVisible?: (ctx: { hasAgents: boolean }) => boolean;
}

export interface SettingsExtension {
  /** URL slug: /<workspace>/settings/<slug>. Must not clash with a core section. */
  slug: string;
  label: LocalizedText;
  icon: LucideIcon;
  component: ComponentType<{ workspaceId: string }>;
  group: 'personal' | 'workspace';
  /** `member`: every member; `admin`: owners and admins (the backend must enforce it too). */
  access: 'member' | 'admin';
}

/** A field under Model in an agent's settings (agent-profile-model-card.tsx). */
export interface ModelFieldExtension {
  id: string;
  component: ComponentType<{ m: AgentModelOptions }>;
  /** Extra member fields to send in the same PATCH when the model changes. */
  onModelChange?: (agent: WorkspaceAgent, models: AgentCatalogModel[] | null, modelId: string) => Record<string, string>;
}

/** Named places in upstream components where extensions render widgets. */
export interface SlotProps {
  /** Chat composer toolbar (components/chat/chat-input.tsx). */
  composer: { className?: string; /** The agent this draft is for (the thread's only agent, or the @mentioned one). */ agent?: string | null; /** The thread, so a multi-agent thread can show each agent's limits. */ channel?: string | null };
  /** Bottom of the icon rail (components/layout/nav-rail.tsx). */
  'nav-rail-footer': { showLabels: boolean };
  /** Invisible background work (reporters, heartbeats), mounted once in both the desktop and phone layouts (components/layout/wrapper.tsx). */
  'app-background': Record<string, never>;
  /** Agent profile usage card; `fallback` is upstream's own content. */
  'agent-usage': { agent: string; fallback?: ReactNode };
  /** Thread header actions (components/chat/chat-view-header.tsx). */
  'thread-header': { channel: string; agents: number };
  /** Under a handoff card (components/chat/agent-message-row.tsx). */
  'handoff-status': { channel: string; messageId: string; to: string };
  /** File actions in the artifact side panel (components/artifacts/artifact-panel.tsx). `onChanged` reloads the preview. */
  'artifact-actions': { fileId: string; onChanged: () => void };
  /** Top of the agent directory (components/agents/service-directory.tsx). */
  'agent-directory': Record<string, never>;
  /** A section in an agent's settings (components/agents/agent-profile-panel.tsx). */
  'agent-settings': { agent: string };
  /** Under Run now / Pause in a routine's details (components/routines/routine-details.tsx). */
  'routine-details': { routineId: string; agent: string };
  /** Beside "New routine" on the Routines page (components/routines/routine-list.tsx). */
  'routines-header': Record<string, never>;
}
export type SlotName = keyof SlotProps;
export type SlotWidgets = { [K in SlotName]?: ComponentType<SlotProps[K]> };

export interface MuzmeshExtension {
  id: string;
  views?: ViewExtension[];
  settings?: SettingsExtension[];
  modelFields?: ModelFieldExtension[];
  slots?: SlotWidgets;
}

/** Core settings slugs (app/[workspaceId]/settings/*). Extensions may not reuse them. */
export const CORE_SETTINGS_SLUGS = [
  'profile', 'preferences', 'connected-apps', 'general', 'members', 'security',
  'approvals', 'private-threads', 'devices', 'model-access', 'integrations',
] as const;

export function localize(text: LocalizedText, locale: string): string {
  return text[locale] ?? text['en-US'];
}

export function viewModeFor(id: string): ExtensionViewMode {
  return `ext:${id}`;
}

export function isExtensionViewMode(mode: string): mode is ExtensionViewMode {
  return mode.startsWith('ext:');
}

/** Throws on duplicate ids or slugs, or a slug that shadows a core section. */
export function validateExtensions(extensions: MuzmeshExtension[]): void {
  const ids = new Set<string>();
  const views = new Set<string>();
  const slugs = new Set<string>(CORE_SETTINGS_SLUGS);
  for (const ext of extensions) {
    if (ids.has(ext.id)) throw new Error(`duplicate Muzmesh extension id: ${ext.id}`);
    ids.add(ext.id);
    for (const view of ext.views ?? []) {
      if (views.has(view.id)) throw new Error(`duplicate Muzmesh view id: ${view.id}`);
      views.add(view.id);
    }
    for (const section of ext.settings ?? []) {
      if (!/^[a-z0-9-]+$/.test(section.slug)) throw new Error(`invalid settings slug: ${section.slug}`);
      if (slugs.has(section.slug)) throw new Error(`settings slug already taken: ${section.slug}`);
      slugs.add(section.slug);
    }
  }
}

export function createRegistry(extensions: MuzmeshExtension[]) {
  validateExtensions(extensions);
  const views = extensions.flatMap((ext) => ext.views ?? []);
  const settings = extensions.flatMap((ext) => ext.settings ?? []);
  const modelFields = extensions.flatMap((ext) => ext.modelFields ?? []);
  const slotWidgets = <K extends SlotName>(name: K) =>
    extensions.flatMap((ext) => (ext.slots?.[name] ? [{ id: ext.id, component: ext.slots[name] as ComponentType<SlotProps[K]> }] : []));
  return {
    extensionIds: extensions.map((ext) => ext.id),
    views,
    settings,
    modelFields,
    slotWidgets,
    findView: (mode: string) =>
      isExtensionViewMode(mode) ? views.find((view) => viewModeFor(view.id) === mode) : undefined,
    findSettings: (slug: string) => settings.find((section) => section.slug === slug),
  };
}
