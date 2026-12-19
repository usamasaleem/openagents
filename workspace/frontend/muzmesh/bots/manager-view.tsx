'use client';
import * as React from 'react';
import { ChevronRight, Crown } from 'lucide-react';
import { agentLabel } from '@/lib/helpers';
import type { WorkspaceAgent } from '@/lib/types';
import { BotIcon } from './bot-icon';
import { PersonStone } from './person';
import type { Unit } from './org';
import type { useCrew } from './crew-view';
import type { useDirectory } from './directory';
import s from './bots.module.css';

type Crew = ReturnType<typeof useCrew>;
type Directory = ReturnType<typeof useDirectory>;

const nameOfBoss = (crew: Crew, email: string | null) => (email ? crew.people.find((p) => p.email === email.toLowerCase())?.name ?? email.split('@')[0] : null);

/** "2 working · 1 needs a yes", or "All quiet" / "All offline". */
function statusLine(u: Unit<WorkspaceAgent>, t: Directory['t']) {
  const total = u.team.length + (u.manager ? 1 : 0);
  const parts = [
    u.working ? t('bots.workingN', { count: u.working }) : '',
    u.waiting ? t('bots.waitingN', { count: u.waiting }) : '',
  ].filter(Boolean);
  if (parts.length) return parts.join(' · ');
  return total && u.offline === total ? t('bots.mgr.allOffline') : t('bots.mgr.quiet');
}

/** Bosses -> manager bots -> teams, one line per department. */
export function ChainOfCommand({ units, crew, directory }: { units: Unit<WorkspaceAgent>[]; crew: Crew; directory: Directory }) {
  const { t, iconOf, stateOf, bots } = directory;
  if (!units.length) return null;
  return (
    <section className={s.chain} aria-label={t('bots.mgr.chain')}>
      <div className={s.rulesHead}>
        <span className={s.panelName}>{t('bots.mgr.chain')}</span>
        <span className={s.meta}>{t('bots.mgr.chainSub')}</span>
      </div>
      {units.map((u) => {
        const boss = nameOfBoss(crew, u.boss);
        return (
          <button key={u.id} type="button" className={s.chainRow} onClick={() => bots.setOpen(u.id)}>
            <span className={s.chainCell}>
              {boss ? <><PersonStone name={boss} size={30} /><span><strong>{boss}</strong><small>{t('bots.mgr.boss')}</small></span></>
                : <span className={s.chainEmpty}>{t('bots.mgr.noBoss')}</span>}
            </span>
            <ChevronRight className={s.chainArrow} size={16} />
            <span className={s.chainCell}>
              {u.manager ? <><span className={s.crowned}><BotIcon icon={iconOf(u.manager)} state={stateOf(u.manager)} size={34} /><Crown size={12} /></span>
                <span><strong>{agentLabel(u.manager)}</strong><small>{t('bots.mgr.managerOf', { name: u.name })}</small></span></>
                : <span className={s.chainEmpty}>{t('bots.mgr.noManager', { name: u.name })}</span>}
            </span>
            <ChevronRight className={s.chainArrow} size={16} />
            <span className={s.chainCell}>
              <span className={s.chainTeam}>{u.team.slice(0, 5).map((a) => <BotIcon key={a.agentName} icon={iconOf(a)} state={stateOf(a)} size={24} />)}</span>
              <span><strong>{t('bots.count', { count: u.team.length })}</strong><small>{statusLine(u, t)}</small></span>
            </span>
          </button>
        );
      })}
    </section>
  );
}

/** Top of a department panel: who runs it, who owns it, and the pickers to change that. */
export function ManagerSlot({ unit, crew, directory }: { unit: Unit<WorkspaceAgent>; crew: Crew; directory: Directory }) {
  const { t, iconOf, stateOf, chat, bots } = directory;
  const m = unit.manager;
  const all = m ? [m, ...unit.team] : unit.team;
  if (!all.length) return null;
  return (
    <div className={s.mgr} data-empty={!m}>
      {m ? (
        <button type="button" className={s.mgrMain} onClick={() => chat(m)}>
          <span className={s.crowned} data-big><BotIcon icon={iconOf(m)} state={stateOf(m)} size={64} /><Crown size={16} /></span>
          <span>
            <span className={s.mgrEyebrow}><Crown size={12} />{t('bots.mgr.manager')}</span>
            <strong>{agentLabel(m)}</strong>
            <small>{t('bots.mgr.runs', { count: unit.team.length })} · {statusLine(unit, t)}</small>
          </span>
        </button>
      ) : (
        <div className={s.mgrMain}>
          <span className={s.mgrHole}><Crown size={22} /></span>
          <span><strong>{t('bots.mgr.pickTitle')}</strong><small>{t('bots.mgr.pickSub')}</small></span>
        </div>
      )}
      <div className={s.mgrPick}>
        <label>
          <span>{t('bots.mgr.manager')}</span>
          <select value={m?.agentName ?? ''} onChange={(e) => bots.setLead(unit.id, { manager: e.target.value || null })}>
            <option value="">{t('bots.mgr.none')}</option>
            {all.map((a) => <option key={a.agentName} value={a.agentName}>{agentLabel(a)}</option>)}
          </select>
        </label>
        <label>
          <span>{t('bots.mgr.reportsTo')}</span>
          <select value={unit.boss ?? ''} onChange={(e) => bots.setLead(unit.id, { boss: e.target.value || null, bossName: nameOfBoss(crew, e.target.value || null) })}>
            <option value="">{t('bots.mgr.none')}</option>
            {crew.people.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}
