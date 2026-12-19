'use client';

import { useState } from 'react';
import { Plug } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { SettingsCard } from '@/components/settings/settings-card';
import { workspaceApi } from '@/lib/api';
import { getApiBaseUrl } from '@/lib/api-base';

type Kind = 'windows' | 'mac';

const detect = (): Kind => (/Mac|iPhone|iPad/i.test(navigator.userAgent) && !/Windows/i.test(navigator.userAgent) ? 'mac' : 'windows');

/** One button. It works out the computer it is pressed on, downloads a file
 *  that already holds the pairing code and server address, and the person
 *  opens it. Nothing is typed or pasted. */
export function ConnectPcCard() {
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    try {
      const kind = detect();
      const { code } = await workspaceApi.createPairingCode();
      const a = document.createElement('a');
      a.href = `${getApiBaseUrl()}/v1/muzmesh/connect/script?code=${encodeURIComponent(code)}&os=${kind}`;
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
      setBusy(false);
    }
  };

  return (
    <SettingsCard
      title="Connect your computer"
      action={(
        <Button size="sm" onClick={connect} disabled={busy}>
          {busy ? <Spinner data-icon="inline-start" /> : <Plug data-icon="inline-start" />}
          Connect
        </Button>
      )}
    >
      <p className="text-sm text-muted-foreground">
        Press Connect, then open the file it downloads and leave the window open. Your agent then runs on this
        computer. It needs Node.js and Claude Code or Codex signed in.
      </p>
    </SettingsCard>
  );
}
