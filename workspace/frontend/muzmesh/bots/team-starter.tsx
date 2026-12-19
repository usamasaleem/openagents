'use client';
import { navigate } from '../project-work/data';

import { useState } from 'react';
import { ArrowUpRight, Plus, Search, Sparkles, X } from 'lucide-react';
import { agentLabel } from '@/lib/helpers';
import { BotIcon, ICON_LABELS, JOB_COLORS } from './bot-icon';
import { useDirectory } from './directory';
import { jobLine, sortBots } from './jobs';
import { useWorkspace } from '@/lib/workspace-context';
import { workspaceApi } from '@/lib/api';
import { dmSessionId, myAddress } from '@/lib/dm';
import { addDraft, briefDepartment, deptTarget, type DeptTarget } from './dept-brief';
import { useLocale } from '../hooks';
import { recommend } from './recommend';
import d from './delegate.module.css';
import s from './bots.module.css';

export function TeamStarter({ onNewThread }: { onNewThread: () => void }) {
  const { t, roster, openView, sections, bots, nameOf, stateOf, iconOf, chat, openMobileDetail } = useDirectory();
  const [query, setQuery] = useState('');
  const { delegating = false, setDelegating } = bots;
  const task = bots.briefDraft ?? '';
  const setTask = bots.setBriefDraft;
  const { currentUser, sessions, createSession, setCurrentSessionId } = useWorkspace();
  const [sending, setSending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const zh = useLocale().startsWith('zh');
  const hint = zh ? '描述任务，例如写一篇 LinkedIn 帖子' : 'Describe a task, e.g. Write a LinkedIn post';
  const department = (key: string) => {
    const group = sections.find(g => g.section.id === bots.sections.assign[key]);
    return group ? nameOf(group.section) : '';
  };
  const search = query.trim().toLowerCase();
  const matches = sortBots(roster.filter(a =>
    [agentLabel(a), a.agentName, a.role, a.description, a.purpose, ICON_LABELS[iconOf(a)], department(a.agentName)]
      .join(' ').toLowerCase().includes(search)), stateOf);

  const brief = delegating ? task.trim() : '';
  const picks = brief ? recommend(brief, roster, iconOf, a => department(a.agentName), a => stateOf(a) === 'ready') : [];
  const visible = !delegating ? matches : picks.length ? picks.map(p => p.agent) : sortBots(roster, stateOf);

  // D3: the department of the best-matching bot is suggested first.
  const targets = sections.map(g => deptTarget(g.section.id, nameOf(g.section), bots.sections, bots.leads, roster)).filter((x): x is DeptTarget => !!x);
  const suggested = picks.length ? bots.sections.assign[picks[0].agent.agentName] : targets[0]?.id;
  const ordered = [...targets].sort((x, y) => Number(y.id === suggested) - Number(x.id === suggested));
  const sendTo = async (target: DeptTarget) => {
    setSending(target.id); setFailed(false);
    try {
      await briefDepartment(target, brief, sessions, createSession, (c, a) => workspaceApi.addChannelParticipant(c, a), (id) => {
        setCurrentSessionId(id); setTask(undefined); setDelegating(false); openView('threads'); openMobileDetail();
      });
    } catch { setFailed(true); } finally { setSending(null); }
  };

  return <div id="mm-bots" className={s.mm}>
    <div className={s.starter}>
      <button className={s.eyebrow} onClick={() => { bots.setOpen(null); openView('ext:departments'); }}>
        <BotIcon icon="assistant" size={20} />{t('rail.departments')}<ArrowUpRight size={14} />
      </button>
      <h1 className={s.h}>{t('bots.start')}<span>{t('bots.prompt')}</span></h1>
      <div className={d.modes}>
        <button aria-pressed={!delegating} onClick={() => setDelegating(false)}>
          <Search size={14} />{zh ? '查找机器人' : 'Find a bot'}
        </button>
        <button aria-pressed={delegating} onClick={() => setDelegating(true)}>
          <Sparkles size={14} />{zh ? '描述任务' : 'Describe a task'}
        </button>
      </div>
      {delegating ? <div className={d.brief}>
        <textarea rows={2} value={task} autoFocus placeholder={hint} aria-label={hint}
          onChange={e => setTask(e.target.value)} />
        <p role="status">{!brief ? (zh ? '输入任务即可根据技能推荐机器人。' : 'Type a brief to match bots by role and skills.')
          : picks.length ? (zh ? '推荐机器人。' : 'Suggested bots.') : (zh ? '没有匹配项，请自行选择。' : 'No close match. Choose a bot below.')}
          {brief && (zh ? ' 点击机器人以打开草稿。' : ' Pick one to open an unsent draft.')}</p>
        {brief && <div className={d.depts} role="group" aria-label={t('bots.brief.toDept')}>
          <span className={d.label}>{t('bots.brief.toDept')}</span>
          {ordered.length ? ordered.map(target => (
            <button key={target.id} type="button" className={target.id === suggested ? `${s.pill} ${s.pillGo}` : s.pill}
              disabled={!!sending} aria-busy={sending === target.id} onClick={() => void sendTo(target)}>
              {target.name}<small>{t('bots.brief.lead', { manager: target.manager })}</small>
              {target.id === suggested && <em>{t('bots.brief.suggested')}</em>}
            </button>
          )) : <p>{t('bots.brief.noDepts')}</p>}
          {ordered.length > 0 && <p>{t('bots.brief.hint')}</p>}
          {failed && <p role="alert">{t('bots.brief.failed')}</p>}
        </div>}
        <button className={s.pill} onClick={() => { navigate({ brief }); openView('ext:projects'); }}>
          {zh ? '创建跨部门项目' : 'Start a team project'} ↗
        </button>
        {brief && <p className={d.label}>{t('bots.brief.orPrivate')}</p>}
      </div> : <div className={s.tools}>
        <div className={s.search}>
          <Search size={17} />
          <input value={query} placeholder={t('bots.find')} aria-label={t('bots.find')}
            onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }}
            onChange={e => setQuery(e.target.value)} />
          {query && <button aria-label={t('bots.clear')} onClick={() => setQuery('')}><X size={16} /></button>}
        </div>
        <button className={s.cta} onClick={onNewThread}><Plus size={16} />{t('bots.group')}</button>
      </div>}
      <div className={s.grid}>
        {visible.map((a, index) => {
          const icon = iconOf(a);
          const state = stateOf(a);
          const detail = picks[index]?.matches.join(' · ') || jobLine(a) || department(a.agentName) || ICON_LABELS[icon];
          return <button key={a.agentName} className={s.person} onClick={() => {
            if (brief) {
              addDraft(dmSessionId(myAddress(currentUser), `openagents:${a.agentName}`), brief);
              setTask(undefined);
              setDelegating(false);
            }
            chat(a);
          }}
            style={{ '--tint': JOB_COLORS[icon][1] } as React.CSSProperties}>
            <BotIcon icon={icon} size={46} state={state} badge />
            <span className={s.status} data-state={state}>{t(`bots.state.${state === 'needs-yes' ? 'needsYes' : state}`)}</span>
            <strong>{agentLabel(a)}</strong>
            <small title={detail}>{detail}</small>
          </button>;
        })}
      </div>
      {!visible.length && <p role="status" className={s.note}>{t(search ? 'bots.noResults' : 'bots.none')}</p>}
    </div>
  </div>;
}
