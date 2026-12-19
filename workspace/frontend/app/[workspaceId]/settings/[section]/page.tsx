'use client';

/**
 * Muzmesh extension settings sections (muzmesh/registry.ts). Core sections have
 * their own folders, which Next and the desktop router both match first.
 */
import { createElement } from 'react';
import { usePathname } from 'next/navigation';
import { useAdminSettings } from '@/components/settings/admin-context';
import { muzmesh } from '@/muzmesh';

export default function ExtensionSettingsPage() {
  const { workspaceId } = useAdminSettings();
  const slug = usePathname()?.split('/settings/')[1]?.split(/[/?#]/)[0] ?? '';
  const section = muzmesh.findSettings(slug);
  if (!section) return <p className="text-sm text-muted-foreground">This settings section does not exist.</p>;
  return createElement(section.component, { workspaceId });
}
