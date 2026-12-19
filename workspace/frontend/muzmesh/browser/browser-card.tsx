'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { useAdminSettings, canAdminister } from '@/components/settings/admin-context';
import { SettingsCard, SettingsRow } from '@/components/settings/settings-card';
import { workspaceApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

/** Muzmesh: lets agents use the workspace browser. Saves on toggle. */
export function BrowserCard() {
  const { workspace, me, refreshWorkspace } = useAdminSettings();
  const t = useT();
  const [saving, setSaving] = useState(false);
  const enabled = workspace.settings?.browser_enabled === true;

  const save = async (next: boolean) => {
    setSaving(true);
    try {
      await workspaceApi.updateWorkspace({ settings: { browser_enabled: next } });
      await refreshWorkspace();
      toast.success(t('settings.saved'));
    } catch {
      toast.error(t('settings.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsCard title={t('mzBrowser.title')} description={t('mzBrowser.hint')}>
      <SettingsRow label={t('mzBrowser.enable')} htmlFor="general-workspace-browser">
        <Switch
          id="general-workspace-browser"
          checked={enabled}
          onCheckedChange={save}
          disabled={saving || !canAdminister(me)}
        />
      </SettingsRow>
    </SettingsCard>
  );
}
