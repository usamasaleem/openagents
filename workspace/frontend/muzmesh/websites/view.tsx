'use client';
import * as React from 'react';
import { ArrowUpRight, MessageSquare, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useWorkspace } from '@/lib/workspace-context';
import { useDirectory } from '../bots/directory';
import { health, shortUrl, websitesApi, type Site, type SiteFields, type SiteList, type SiteStatus } from './api';
import { words, type Words } from './words';
import s from './websites.module.css';

const EMPTY: SiteFields = { name: '', liveUrl: '', testUrl: '', repo: '', owner: '', notes: '' };

function problemOf(err: unknown, fallback: string) {
  try { return JSON.parse((err as { body?: string }).body ?? '').message || fallback; } catch { return fallback; }
}

/**
 * Websites: the company's sites in plain words. For each one: is the live site
 * up, is there a test version to check first, who on the team looks after it,
 * and what changed lately. People add and edit sites; agents can read the list.
 */
export function WebsitesView() {
  const { locale } = useI18n();
  const w = words(locale);
  const [list, setList] = React.useState<SiteList>();
  const [failed, setFailed] = React.useState(false);
  const [editing, setEditing] = React.useState<Site | 'new' | null>(null);
  const load = React.useCallback(() => {
    setFailed(false);
    websitesApi.list().then(setList).catch(() => setFailed(true));
  }, []);
  React.useEffect(load, [load]);

  return (
    <div id="mm-sites" className={s.mm}>
      <div className={s.wrap}>
        <div className={s.top}>
          <div>
            <h1 className={s.h}><span>{w.titleSetup}</span>{w.titlePayoff}</h1>
            <p className={s.sub}>{w.sub}</p>
          </div>
          {list?.canEdit && list.enabled && <button className={s.cta} onClick={() => setEditing('new')}><Plus size={16} />{w.add}</button>}
        </div>
        {failed ? <p role="alert" className={s.note}>{w.loadFailed}</p>
          : !list ? <p className={s.note}>{w.loading}</p>
          : !list.enabled ? <p className={s.note}>{w.off}</p>
          : <>
            {editing && <SiteForm w={w} site={editing === 'new' ? null : editing}
              onDone={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} />}
            {list.sites.length === 0 && !editing && <div className={s.empty}><p>{w.empty}</p>
              {list.canEdit && <button className={s.cta} onClick={() => setEditing('new')}><Plus size={16} />{w.addFirst}</button>}</div>}
            <div className={s.grid}>
              {list.sites.map(site => <SiteCard key={site.id} w={w} site={site} canEdit={list.canEdit}
                onEdit={() => setEditing(site)} onRemoved={load} />)}
            </div>
          </>}
      </div>
    </div>
  );
}

function SiteCard({ w, site, canEdit, onEdit, onRemoved }: { w: Words; site: Site; canEdit: boolean; onEdit: () => void; onRemoved: () => void }) {
  const { agents } = useWorkspace();
  const { chat } = useDirectory();
  const { locale } = useI18n();
  const [status, setStatus] = React.useState<SiteStatus>();
  const [statusFailed, setStatusFailed] = React.useState(false);
  const [attempt, retry] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setStatus(undefined); setStatusFailed(false);
    websitesApi.status(site.id).then(r => { if (active) setStatus(r); }).catch(() => { if (active) setStatusFailed(true); });
    return () => { active = false; };
  }, [site.id, site.liveUrl, site.testUrl, site.repo, attempt]);

  const owner = agents.find(a => a.agentName === site.owner);
  const ownerName = owner ? owner.displayName || owner.agentName : site.owner;
  const dot = (h: 'up' | 'down' | 'none') => <span className={s.dot} data-h={status ? h : 'wait'} aria-hidden />;
  const label = (h: 'up' | 'down' | 'none') => !status ? (statusFailed ? w.unknown : w.checking) : h === 'up' ? w.up : w.down;
  const when = (at: string | null) => at ? new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : '';

  const remove = async () => {
    if (!window.confirm(w.removeConfirm(site.name))) return;
    await websitesApi.remove(site.id).catch(() => undefined);
    onRemoved();
  };

  return (
    <article className={s.card}>
      <div className={s.cardHead}>
        <h2 className={s.name}>{site.name}</h2>
        <div className={s.tools}>
          <button aria-label={w.refresh} title={w.refresh} onClick={() => retry(n => n + 1)}><RefreshCw size={15} /></button>
          {canEdit && <button aria-label={w.edit} title={w.edit} onClick={onEdit}><Pencil size={15} /></button>}
          {canEdit && <button aria-label={w.remove} title={w.remove} onClick={remove}><Trash2 size={15} /></button>}
        </div>
      </div>
      {site.notes && <p className={s.notes}>{site.notes}</p>}

      <div className={s.rows}>
        <a className={s.row} href={site.liveUrl} target="_blank" rel="noreferrer">
          {dot(health(status?.live))}
          <span className={s.rowLabel}>{w.live}</span>
          <span className={s.rowUrl}>{shortUrl(site.liveUrl)}</span>
          <span className={s.rowState}>{label(health(status?.live))}</span>
          <ArrowUpRight size={15} />
        </a>
        {site.testUrl ? <a className={s.row} href={site.testUrl} target="_blank" rel="noreferrer">
          {dot(health(status?.test))}
          <span className={s.rowLabel}>{w.test}</span>
          <span className={s.rowUrl}>{shortUrl(site.testUrl)}</span>
          <span className={s.rowState}>{label(health(status?.test))}</span>
          <ArrowUpRight size={15} />
        </a> : <div className={s.row} data-muted><span className={s.dot} data-h="none" aria-hidden />
          <span className={s.rowLabel}>{w.test}</span><span className={s.rowUrl}>{w.noTest}</span></div>}
      </div>

      <div className={s.owner}>
        <span>{w.lookedAfter}</span>
        <strong>{ownerName || w.nobody}</strong>
        {owner && <button className={s.pill} onClick={() => chat(owner)}><MessageSquare size={14} />{w.ask}</button>}
      </div>

      <div className={s.changes}>
        <h3>{w.recent}</h3>
        {!site.repo ? <p className={s.faint}>{w.noRepo}</p>
          : !status ? <p className={s.faint}>{statusFailed ? w.unknown : w.checking}</p>
          : !status.changes?.ok ? <p className={s.faint}>{status.changes?.problem === 'not readable' ? w.privateRepo : w.changesFailed}</p>
          : status.changes.items.length === 0 ? <p className={s.faint}>{w.noChanges}</p>
          : <ul>{status.changes.items.map((c, i) => <li key={c.url ?? i}>
              <a href={c.url ?? undefined} target="_blank" rel="noreferrer">{c.message}</a>
              <span>{[c.author, when(c.at)].filter(Boolean).join(' · ')}</span>
            </li>)}</ul>}
      </div>
    </article>
  );
}

function SiteForm({ w, site, onDone, onCancel }: { w: Words; site: Site | null; onDone: () => void; onCancel: () => void }) {
  const { agents } = useWorkspace();
  const [fields, setFields] = React.useState<SiteFields>(site ? { ...EMPTY, ...site } : EMPTY);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState('');
  const set = (k: keyof SiteFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setFields(f => ({ ...f, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setProblem('');
    try {
      if (site) await websitesApi.edit(site.id, fields); else await websitesApi.add(fields);
      onDone();
    } catch (err) { setProblem(problemOf(err, w.saveFailed)); } finally { setBusy(false); }
  };

  const field = (k: keyof SiteFields, label: string, hint: string, placeholder = '') =>
    <label className={s.field}><span>{label}</span>
      <input value={fields[k] ?? ''} onChange={set(k)} placeholder={placeholder} />
      <small>{hint}</small></label>;

  return (
    <form className={s.form} onSubmit={save}>
      <h2 className={s.name}>{site ? w.editTitle : w.addTitle}</h2>
      <div className={s.fields}>
        {field('name', w.fName, w.hName, 'MuzMesh Creative')}
        {field('liveUrl', w.fLive, w.hLive, 'muzmeshcreative.com')}
        {field('testUrl', w.fTest, w.hTest)}
        {field('repo', w.fRepo, w.hRepo, 'owner/name')}
        <label className={s.field}><span>{w.fOwner}</span>
          <select value={fields.owner ?? ''} onChange={set('owner')}>
            <option value="">{w.nobody}</option>
            {agents.map(a => <option key={a.agentName} value={a.agentName}>{a.displayName || a.agentName}</option>)}
          </select>
          <small>{w.hOwner}</small></label>
        <label className={s.field} data-wide><span>{w.fNotes}</span>
          <textarea rows={2} value={fields.notes ?? ''} onChange={set('notes')} />
          <small>{w.hNotes}</small></label>
      </div>
      {problem && <p role="alert" className={s.problem}>{problem}</p>}
      <div className={s.formActions}>
        <button type="submit" className={s.cta} disabled={busy}>{busy ? w.saving : w.save}</button>
        <button type="button" className={s.pill} onClick={onCancel}>{w.cancel}</button>
      </div>
    </form>
  );
}
