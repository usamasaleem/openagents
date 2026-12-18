'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAdminSettings, canAdminister } from '@/components/settings/admin-context';
import { SettingsCard, SettingsRow } from '@/components/settings/settings-card';
import { workspaceApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

type Lesson = { id: string; text: string; agent: string | null; status: 'pending' | 'approved' | 'rejected'; source: string; kind?: 'rule' | 'fact' | 'recipe' };
type Listed = { lessons: Lesson[]; enabled: boolean; canDecide?: boolean; waiting?: number };

const SOURCE = {
  agent: 'mzLessons.source.agent', learned: 'mzLessons.source.learned',
  person: 'mzLessons.source.person', audit: 'mzLessons.source.audit',
} as const;

const path = (suffix = '') =>
  `/v1/muzmesh/lessons${suffix}?network=${encodeURIComponent(workspaceApi.currentWorkspaceId())}`;

/** Muzmesh: what the agents have learned. It applies on its own; only risky items wait here. */
export function LessonsCard() {
  const { me } = useAdminSettings();
  const t = useT();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [enabled, setEnabled] = useState(true);
  // Deciding needs a signed-in person: on the local address there is none.
  const [canDecide, setCanDecide] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [draft, setDraft] = useState('');
  const allowed = canAdminister(me);

  const load = useCallback(async () => {
    try {
      const data = await workspaceApi.extensionRequest<Listed>(path());
      setLessons(data.lessons);
      setEnabled(data.enabled);
      setCanDecide(!!data.canDecide);
      setWaiting(data.waiting ?? 0);
    } catch {
      setLessons([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (suffix: string, init: RequestInit) => {
    try {
      await workspaceApi.extensionRequest(path(suffix), init);
    } catch {
      toast.error(t('mzLessons.failed'));
    }
    await load();
  };

  if (!allowed || !enabled) return null;
  const pending = lessons.filter((l) => l.status === 'pending');
  const approved = lessons.filter((l) => l.status === 'approved');

  const row = (lesson: Lesson, buttons: React.ReactNode) => (
    <SettingsRow key={lesson.id} label={lesson.text} description={`${lesson.kind === 'fact' || lesson.kind === 'recipe' ? `${t(lesson.kind === 'fact' ? 'mzLessons.fact' : 'mzLessons.recipe')} · ` : ''}${lesson.agent ?? t('mzLessons.everyone')} · ${t(SOURCE[lesson.source as keyof typeof SOURCE] ?? SOURCE.agent)}`}>
      {canDecide && <div className="flex gap-2">{buttons}</div>}
    </SettingsRow>
  );

  return (
    <SettingsCard title={t('mzLessons.title')} description={t('mzLessons.hint')}>
      {pending.map((l) => row(l, <>
        <Button size="sm" onClick={() => act(`/${l.id}/approve`, { method: 'POST' })}>{t('mzLessons.approve')}</Button>
        <Button size="sm" variant="outline" onClick={() => act(`/${l.id}/reject`, { method: 'POST' })}>{t('mzLessons.reject')}</Button>
      </>))}
      {approved.map((l) => row(l,
        <Button size="sm" variant="outline" onClick={() => act(`/${l.id}/reject`, { method: 'POST' })}>{t('mzLessons.remove')}</Button>))}
      {canDecide ? (
        <SettingsRow label={t('mzLessons.add')}>
          <form
            className="flex gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!draft.trim()) return;
              await act('', { method: 'POST', body: JSON.stringify({ text: draft, source: 'person' }) });
              setDraft('');
            }}
          >
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('mzLessons.placeholder')} className="w-72" />
            <Button size="sm" variant="outline" type="submit" disabled={!draft.trim()}>{t('mzLessons.addButton')}</Button>
          </form>
        </SettingsRow>
      ) : (
        <SettingsRow label={t('mzLessons.signIn')}>
          {waiting ? <span className="text-xs text-muted-foreground">{t('mzLessons.waiting', { count: waiting })}</span> : null}
        </SettingsRow>
      )}
    </SettingsCard>
  );
}
