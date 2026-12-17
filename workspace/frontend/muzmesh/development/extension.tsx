'use client';

import { useEffect, useState } from 'react';
import { GitBranch, ExternalLink } from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { useLayout } from '@/components/layout/layout-context';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n';
import type { MuzmeshExtension } from '../registry';
import { executionApi, type DeviceInfo } from '../execution/api';
import { readReport, type Report } from './api';

export const developmentExtension: MuzmeshExtension = {
  id: 'development',
  views: [{ id: 'development', label: { 'en-US': 'Development', 'zh-CN': '开发' }, icon: GitBranch, component: Development }],
};

function Development() {
  const { currentUser, workspace } = useWorkspace();
  const { viewMode } = useLayout();
  return viewMode === 'ext:development'
    ? <Devices key={JSON.stringify([currentUser.id, workspace?.workspaceId])}/> : null;
}

const panel = 'rounded-xl border p-4 space-y-3 min-w-0';
const code = 'overflow-x-auto rounded-md bg-muted p-3 text-xs font-mono leading-6';
function Devices() {
  const t = useT();
  const [devices, setDevices] = useState<DeviceInfo[]>();
  const [selected, setSelected] = useState('');
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    fail(false);
    executionApi.mine().then(r => { if (active) setDevices(r.devices); }).catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [attempt]);
  const device = devices?.find(d => d.nodeId === selected) ?? devices?.[0];
  return <div className="h-full overflow-auto">
    <main className="mx-auto max-w-5xl space-y-5 p-4 text-sm sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('development.title')}</h1>
        <Button variant="outline" onClick={() => { setDevices(undefined); retry(n => n + 1); }}>{t('development.refresh')}</Button>
      </header>
      <p className="text-muted-foreground">{t('development.scope')}</p>
      {failed ? <p role="alert">{t('development.error')}</p> : !devices ? <p>{t('development.loading')}</p> : !device ?
        <p>{t('development.empty')}</p> : <>
        <select aria-label={t('development.device')} className="max-w-full rounded-md border bg-background p-2"
          value={device.nodeId} onChange={e => setSelected(e.target.value)}>
          {devices.map(d => <option key={d.nodeId} value={d.nodeId}>{d.name ?? d.nodeId}</option>)}
        </select>
        <Reader key={device.nodeId} device={device}/>
      </>}
      <Patch/>
      <section className={panel}>
        <h2 className="font-semibold">{t('development.terminal')}</h2>
        <p>{t('development.local')}</p>
        <pre className={code}>{['mm-dev clone OWNER/REPO', 'mm-dev fetch', 'mm-dev worktree feature/a ../feature-a',
          'cd ../feature-a', 'mm-dev terminal', 'mm-dev agent codex', 'mm-dev agent claude', 'mm-dev diff',
          'mm-dev test', 'mm-dev review main', 'mm-dev preview 3000', 'mm-dev prs OWNER/REPO',
          'mm-dev pr OWNER/REPO main', 'mm-dev merge OWNER/REPO PR_NUMBER', 'mm-dev deploy OWNER/REPO WORKFLOW.yml TAG'].join('\n')}</pre>
      </section>
    </main>
  </div>;
}

export function Reader({ device }: { device: DeviceInfo }) {
  const t = useT();
  const [report, setReport] = useState<Report>();
  const [state, setState] = useState<'idle' | 'waiting' | 'error'>('idle');
  async function load() {
    setState('waiting');
    setReport(undefined);
    try { setReport(await readReport(device.nodeId)); setState('idle'); }
    catch { setState('error'); }
  }
  return <>
    <section className={panel}>
      <h2 className="font-semibold">{t('development.export')}</h2>
      <p>{t('development.privacy')}</p>
      <pre className={code}>mm-dev export {device.nodeId}</pre>
      <Button disabled={!device.online || state === 'waiting'} onClick={load}>
        {t(!device.online ? 'development.offline' : state === 'waiting' ? 'development.loading' : 'development.read')}
      </Button>
      {state === 'error' && <p role="alert">{t('development.error')}</p>}
    </section>
    {report && <Summary report={report}/>}
  </>;
}

export function Summary({ report: r }: { report: Report }) {
  const t = useT();
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="break-all font-semibold">{r.name} · {r.branch} · {r.head.slice(0, 9)}</h2>
      <time className="text-muted-foreground">{new Date(r.observedAt).toLocaleString()}</time>
    </div>
    <div className="flex flex-wrap gap-4">
      {r.repo && <a target="_blank" rel="noreferrer" href={'https://github.com/' + r.repo + '/pulls'} className="flex items-center gap-1 underline">
        {r.repo} · {t('development.prs')} <ExternalLink size={14}/></a>}
      {r.port && <a target="_blank" rel="noreferrer" href={'http://127.0.0.1:' + r.port} className="underline">{t('development.preview')} · {r.port}</a>}
    </div>
    <h3>{t('development.files')} ({r.files.length}/{r.total})</h3>
    <pre className={code}>{r.files.map(f => f.status + '  ' + f.file).join('\n') || t('development.clean')}</pre>
    <h3>{t('development.worktrees')}</h3>
    <pre className={code}>{r.worktrees.map(w => w.head.slice(0, 9) + '  ' + w.branch).join('\n')}</pre>
    <details><summary className="cursor-pointer">{t('development.branches')}</summary><pre className={code}>{r.branches.join('\n')}</pre></details>
  </section>;
}

export function Patch() {
  const t = useT();
  const [patch, setPatch] = useState('');
  return <section className={panel}>
    <h2 className="font-semibold">{t('development.patch')}</h2>
    <p>{t('development.patchHelp')}</p>
    <pre className={code}>mm-dev diff &gt; ../review.patch</pre>
    <input type="file" accept=".patch,.diff" className="max-w-full" aria-label={t('development.patch')} onChange={async e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try { setPatch(file.size <= 512000 ? await file.text() : t('development.large')); }
      catch { setPatch(t('development.large')); }
    }}/>
    {patch && <><Button variant="outline" onClick={() => setPatch('')}>{t('development.close')}</Button>
      <pre className={code + ' max-h-96'}>{patch.split('\n').map((line, i) =>
        <span key={i} className={line.startsWith('+') ? 'text-emerald-600' : line.startsWith('-') ? 'text-red-500' : ''}>{line}{'\n'}</span>)}</pre></>}
  </section>;
}
