'use client';

import { useState } from 'react';
import { Apple, Monitor } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { SettingsCard } from '@/components/settings/settings-card';
import { workspaceApi } from '@/lib/api';
import { getApiBaseUrl } from '@/lib/api-base';

type Kind = 'windows' | 'mac';

/** The simple way to put a teammate's own computer on the team: one button,
 *  one file to open. The file already holds the pairing code and the server
 *  address, so nothing is typed or pasted. */
export function ConnectPcCard() {
  const [busy, setBusy] = useState<Kind | null>(null);

  const download = async (kind: Kind) => {
    setBusy(kind);
    try {
      const { code } = await workspaceApi.createPairingCode();
      const url = `${getApiBaseUrl()}/v1/muzmesh/connect/script?code=${encodeURIComponent(code)}&os=${kind}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(kind === 'windows'
        ? 'Downloaded. Right-click the file, then Run with PowerShell.'
        : 'Downloaded. Open the zip, then double-click muzmesh-connect (if Mac blocks it: right-click, Open).');
    } catch {
      toast.error('Could not start. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsCard title="Connect your computer">
      <p className="mb-3 text-sm text-muted-foreground">
        Your own agents run on your own computer. Press the button for your computer, open the file it downloads
        and leave the window open. It needs Node.js and Claude Code or Codex signed in on that computer.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => download('windows')} disabled={busy !== null}>
          {busy === 'windows' ? <Spinner data-icon="inline-start" /> : <Monitor data-icon="inline-start" />}
          Connect a Windows PC
        </Button>
        <Button size="sm" variant="outline" onClick={() => download('mac')} disabled={busy !== null}>
          {busy === 'mac' ? <Spinner data-icon="inline-start" /> : <Apple data-icon="inline-start" />}
          Connect a Mac
        </Button>
      </div>
    </SettingsCard>
  );
}
