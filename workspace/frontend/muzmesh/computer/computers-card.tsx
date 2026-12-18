'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAdminSettings, canAdminister } from '@/components/settings/admin-context';
import { SettingsCard, SettingsRow } from '@/components/settings/settings-card';
import { workspaceApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

type Computer = { name: string; agent: string; running: boolean };

const path = (suffix: string) =>
  `/v1/muzmesh/computers${suffix}?network=${encodeURIComponent(workspaceApi.currentWorkspaceId())}`;

const post = (suffix: string, body: object) =>
  workspaceApi.extensionRequest(path(suffix), { method: 'POST', body: JSON.stringify(body) });

/** The live screen: a picture refreshed about once a second, clickable. */
function Screen({ computer }: { computer: Computer }) {
  const t = useT();
  const [image, setImage] = useState('');
  const [text, setText] = useState('');

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      if (!document.hidden) {
        try {
          const data = await workspaceApi.extensionRequest<{ image: string }>(path(`/${computer.name}/screenshot`));
          if (!stopped) setImage(data.image);
        } catch {
          // Still starting or just turned off; keep the last picture.
        }
      }
      if (!stopped) timer = setTimeout(refresh, 1000);
    };
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [computer.name]);

  const send = (body: object) => post(`/${computer.name}/input`, body).catch(() => toast.error(t('mzComputer.failed')));

  return (
    <div className="space-y-2 px-4 pb-4">
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`data:image/png;base64,${image}`}
          alt={t('mzComputer.screen', { agent: computer.agent })}
          className="w-full cursor-crosshair rounded-md border"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            void send({ kind: 'click', x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
          }}
        />
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (text) void send({ kind: 'type', text });
          setText('');
        }}
      >
        <Input value={text} onChange={(event) => setText(event.target.value)} placeholder={t('mzComputer.typeHere')} />
        <Button type="submit" variant="outline">{t('mzComputer.send')}</Button>
      </form>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => send({ kind: 'key', text: 'Return' })}>{t('mzComputer.enter')}</Button>
        <Button size="sm" variant="outline" onClick={() => send({ kind: 'key', text: 'BackSpace' })}>{t('mzComputer.backspace')}</Button>
        <Button size="sm" variant="outline" onClick={() => send({ kind: 'scroll', text: 'up' })}>{t('mzComputer.scrollUp')}</Button>
        <Button size="sm" variant="outline" onClick={() => send({ kind: 'scroll', text: 'down' })}>{t('mzComputer.scrollDown')}</Button>
      </div>
    </div>
  );
}

/** Muzmesh: agents' mini computers. Hidden until one exists. */
export function ComputersCard() {
  const { me } = useAdminSettings();
  const t = useT();
  const [computers, setComputers] = useState<Computer[]>([]);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const allowed = canAdminister(me);

  const load = useCallback(async () => {
    try {
      const data = await workspaceApi.extensionRequest<{ computers: Computer[] }>(path(''));
      setComputers(data.computers);
    } catch {
      setComputers([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const power = async (computer: Computer) => {
    setBusy(true);
    try {
      await post(`/${computer.name}/power`, { on: !computer.running });
    } catch {
      toast.error(t('mzComputer.failed'));
    }
    await load();
    setBusy(false);
  };

  if (!allowed || computers.length === 0) return null;

  return (
    <SettingsCard title={t('mzComputer.title')} description={t('mzComputer.hint')}>
      {computers.map((computer) => (
        <div key={computer.name}>
          <SettingsRow label={computer.running ? computer.agent : `${computer.agent} (${t('mzComputer.off')})`}>
            <div className="flex gap-2">
              {computer.running && (
                <Button size="sm" variant="outline" onClick={() => setOpen(open === computer.name ? '' : computer.name)}>
                  {t(open === computer.name ? 'mzComputer.hide' : 'mzComputer.show')}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => power(computer)}>
                {t(computer.running ? 'mzComputer.stop' : 'mzComputer.start')}
              </Button>
            </div>
          </SettingsRow>
          {computer.running && open === computer.name && <Screen computer={computer} />}
        </div>
      ))}
    </SettingsCard>
  );
}
