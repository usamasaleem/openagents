'use client';
import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/lib/workspace-context';
import { useLocale } from '../hooks';
import { openExtensionView } from '../navigation';
import { briefingApi, percent, skipWords, when, type Briefing } from './api';
import s from '../home/today.module.css';

const REFRESH_MS = 5 * 60 * 1000;
const muted = 'text-muted-foreground';
const sub = 'mb-1 text-sm font-medium text-muted-foreground';

/** The daily briefing: what needs a decision, how goals and leads are moving,
 *  what the team ran or didn't, and what is due. Read-only; actions open the page that owns them. */
export function BriefingPanel() {
  const t = useT();
  const locale = useLocale();
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const { workspace } = useWorkspace();
  const [data, setData] = useState<Briefing | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => Promise.resolve().then(briefingApi.read).then(d => { if (live) { setData(d); setFailed(false); } })
      .catch(() => { if (live) setFailed(true); });
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { live = false; clearInterval(timer); };
  }, [workspace?.workspaceId]);
  if (failed && !data) return null;  // extension off or offline: Today still works without it
  if (!data) return <section className={s.panel} aria-label="Briefing"><p className={`text-sm ${muted}`}>Loading the briefing…</p></section>;

  const down = data.sites.filter(x => x.down.length);
  return <section className={s.panel} aria-label="Briefing" data-card="briefing">
    <div className="flex items-center justify-between gap-2">
      <h2 className={s.heading}>Briefing</h2>
      <small className={muted}>Updated {when(data.generatedAt)}</small>
    </div>
    <div className="grid grid-cols-1 gap-5 text-sm md:grid-cols-2">
      <div>
        <h3 className={sub}>Decide {data.openRecommendations > 0 && `· ${data.openRecommendations} open`}</h3>
        {data.decide.length === 0
          ? <p className={muted}>Nothing waiting for a decision.</p>
          : <ul className="space-y-2">{data.decide.map(r => <li key={r.id}>
              <p className="font-medium">{r.title}</p>
              <p className={`truncate ${muted}`}>{r.department} · {r.urgency} urgency{r.supported ? '' : ' · no evidence'} · {r.nextAction}</p>
            </li>)}</ul>}
        {data.decide.length > 0 && <Button className="mt-2" size="sm" variant="outline" onClick={() => openExtensionView('company')}>
          Review recommendations<ArrowUpRight /></Button>}
      </div>

      <div>
        <h3 className={sub}>Numbers</h3>
        <ul className="space-y-1">
          <li>{data.leads.board
            ? <>{data.leads.new} new lead{data.leads.new === 1 ? '' : 's'} this week · {data.leads.open} open</>
            : <span className={muted}>No Sales leads board yet</span>}</li>
          {data.goals.map(g => { const p = percent(g); return <li key={g.id}>
            {g.title}: {g.progress}{g.target ? ` of ${g.target}` : ''} {g.unit}{p !== null ? ` (${p}%)` : ''}{g.deadline ? ` · by ${g.deadline}` : ''}
          </li>; })}
          {data.goals.length === 0 && <li className={muted}>No active goals. Add them on the Company brain page.</li>}
          <li>{down.length
            ? <span className="font-medium">Down: {down.map(x => x.name).join(', ')}</span>
            : <span className={muted}>{data.sites.length ? `All ${data.sites.length} website${data.sites.length === 1 ? '' : 's'} up` : 'No websites added'}</span>}</li>
        </ul>
      </div>

      <div>
        <h3 className={sub}>What ran (24h)</h3>
        {data.ran.length === 0 && data.skipped.length === 0 && <p className={muted}>No scheduled work ran.</p>}
        <ul className="space-y-1">
          {data.ran.map((r, i) => <li key={`r${i}`}>{r.name} <small className={muted}>· {r.agent} · {when(r.at)}</small></li>)}
          {data.skipped.map((r, i) => <li key={`s${i}`}>Didn&apos;t run: {r.name} <small className={muted}>· {skipWords(r.reason)} · {when(r.at)}</small></li>)}
        </ul>
      </div>

      {data.weekly && <div>
        <h3 className={sub}>{t('briefing.weekly')}</h3>
        <ul className="space-y-1">
          <li>{t('briefing.dispatches', { count: data.weekly.dispatches })}</li>
          <li>{t('briefing.skips', { count: data.weekly.skips })}</li>
        </ul>
        {typeof data.weeklyDelivery === 'boolean' && <div className="mt-2">
          <Button size="sm" variant="outline" disabled={saving} aria-pressed={data.weeklyDelivery}
            onClick={async () => {
              setSaving(true);
              setSaveFailed(false);
              try {
                const result = await briefingApi.setWeeklyDelivery(!data.weeklyDelivery, locale);
                setData(current => current && { ...current, weeklyDelivery: result.enabled });
              } catch { setSaveFailed(true); }
              finally { setSaving(false); }
            }}>{t('briefing.weeklyDelivery')}</Button>
          <p className={muted}>{t('briefing.weeklyTime')}</p>
          {saveFailed && <p role="alert">{t('briefing.weeklyError')}</p>}
        </div>}
      </div>}

      <div>
        <h3 className={sub}>Coming up</h3>
        <ul className="space-y-1">
          {data.due.map(d => <li key={d.id}>{d.overdue ? <span className="font-medium">Overdue: </span> : null}{d.title}
            <small className={muted}> · due {d.due}{d.assignee ? ` · ${d.assignee.replace(/^openagents:/, '')}` : ''}</small></li>)}
          {data.nextRuns.slice(0, 3).map((r, i) => <li key={`n${i}`}>{r.name}
            <small className={muted}> · {r.paused ? 'paused' : when(r.at)}</small></li>)}
          {data.due.length === 0 && data.nextRuns.length === 0 && <li className={muted}>Nothing due this week.</li>}
        </ul>
      </div>
    </div>
  </section>;
}
