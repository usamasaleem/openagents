'use client';

/**
 * React glue between the registry and upstream components. Each upstream file
 * that shows extensions makes a single call into this file.
 */
import { Activity, createElement, useSyncExternalStore, type ReactNode } from 'react';
import type { ComponentType } from 'react';
import { muzmesh, localize, viewModeFor, type ExtensionViewMode, type SettingsExtension, type SlotName, type SlotProps } from './index';

/**
 * The active locale, read from `<html lang>` (kept in step by I18nProvider).
 * Deliberately not `useI18n()`: upstream tests mock `@/lib/i18n` with only
 * `useT`, and the extension hooks must not break them.
 */
function subscribeLang(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  return () => observer.disconnect();
}
export function useLocale(): string {
  return useSyncExternalStore(subscribeLang, () => document.documentElement.lang || 'en-US', () => 'en-US');
}

export interface ExtensionNavItem {
  mode: ExtensionViewMode;
  label: string;
  icon: ReactNode;
}

/** Nav items for nav-main / nav-rail, appended after the core items. */
export function useExtensionNavItems(ctx: { hasAgents: boolean }): ExtensionNavItem[] {
  const locale = useLocale();
  return muzmesh.views
    .filter((view) => view.isVisible?.(ctx) ?? true)
    .map((view) => ({ mode: viewModeFor(view.id), label: localize(view.label, locale), icon: createElement(view.icon) }));
}

/** Header title for an extension view, or null for core views. */
export function useExtensionViewTitle(viewMode: string): string | null {
  const locale = useLocale();
  const view = muzmesh.findView(viewMode);
  return view ? localize(view.label, locale) : null;
}

/** Desktop shell: keeps visited extension views mounted, like the core views. */
export function ExtensionViews({ viewMode, visited }: { viewMode: string; visited: ReadonlySet<string> }) {
  return (
    <>
      {muzmesh.views.map((view) => {
        const mode = viewModeFor(view.id);
        if (!visited.has(mode)) return null;
        return (
          <Activity key={mode} mode={viewMode === mode ? 'visible' : 'hidden'}>
            <div className="h-full overflow-hidden bg-background">{createElement(view.component)}</div>
          </Activity>
        );
      })}
    </>
  );
}

/** Mobile shell: the active extension view, or null when the mode is not one. */
export function ExtensionView({ viewMode }: { viewMode: string }) {
  const view = muzmesh.findView(viewMode);
  return view ? <div className="h-full overflow-hidden bg-background">{createElement(view.component)}</div> : null;
}

export interface ExtensionSettingsSection {
  slug: string;
  label: string;
  icon: SettingsExtension['icon'];
  group: SettingsExtension['group'];
}

/** Settings nav entries for extensions, filtered by access. */
export function useExtensionSettingsSections(canAdminister: boolean): ExtensionSettingsSection[] {
  const locale = useLocale();
  return muzmesh.settings
    .filter((section) => section.access === 'member' || canAdminister)
    .map(({ slug, label, icon, group }) => ({ slug, label: localize(label, locale), icon, group }));
}

/**
 * Renders every extension widget registered for `name`. With none, renders
 * `fallback` (upstream's own content). A slot that receives `fallback` as a prop
 * (agent-usage) decides itself whether to show it.
 */
export function ExtensionSlot<K extends SlotName>({ name, props, fallback = null }: {
  name: K;
  props: Omit<SlotProps[K], 'fallback'>;
  fallback?: ReactNode;
}) {
  const widgets = muzmesh.slotWidgets(name);
  if (!widgets.length) return <>{fallback}</>;
  return (
    <>
      {widgets.map(({ id, component }) =>
        createElement(component as ComponentType<SlotProps[K]>, { key: id, ...(props as SlotProps[K]), fallback } as SlotProps[K] & { key: string }))}
    </>
  );
}
