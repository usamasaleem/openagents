'use client';
import * as React from 'react';
import { Brain, Cloud, FolderOpen, Globe, Mail, MessageSquare, Monitor, Sparkles } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { agentLabel } from '@/lib/helpers';
import type { WorkspaceAgent } from '@/lib/types';
import { BotIcon, ICON_LABELS } from './bot-icon';
import { kitOf, rulesFor, type Kit } from './kit';
import type { HouseRule } from './crew';
import type { useDirectory } from './directory';
import s from './kit.module.css';

type Directory = ReturnType<typeof useDirectory>;

/** Three quiet icons on a bot's row: where it works, browser, skills. Click opens the kit. */
export function KitIcons({ agent, t, onOpen }: { agent: WorkspaceAgent; t: Directory['t']; onOpen: () => void }) {
  const k = kitOf(agent);
  return (
    <button type="button" className={s.icons} onClick={(e) => { e.stopPropagation(); onOpen(); }} aria-label={t('bots.kit.open', { name: agentLabel(agent) })}>
      {k.where === 'computer' ? <Monitor size={13} /> : <Cloud size={13} />}
      <Globe size={13} data-off={!k.browser} />
      <Sparkles size={13} />{k.skills.length > 0 && <span>{k.skills.length}</span>}
    </button>
  );
}

function Rule({ rules, t }: { rules: HouseRule[]; t: Directory['t'] }) {
  if (!rules.length) return <small className={s.rule}>{t('bots.kit.freeHand')}</small>;
  return (
    <small className={s.rule}>
      {rules.map((r) => `${r.label}: ${r.bucket === 'own' ? t('bots.crew.own') : r.bucket === 'never' ? t('bots.crew.never') : t('bots.crew.ask')}`).join(' · ')}
    </small>
  );
}

function Item({ icon, title, value, on = true, children }: { icon: React.ReactNode; title: string; value: string; on?: boolean; children?: React.ReactNode }) {
  return (
    <div className={s.item} data-off={!on}>
      <span className={s.itemIcon}>{icon}</span>
      <span className={s.itemText}><strong>{title}</strong><span>{value}</span>{children}</span>
    </div>
  );
}

type BodyProps = {
  agent: WorkspaceAgent; directory: Directory; rules: HouseRule[]; onClose?: () => void; inline?: boolean;
  managerOf: (a: WorkspaceAgent) => string | null; bossOf: (a: WorkspaceAgent) => string | null; children?: React.ReactNode;
};

/** A bot's record: who it is, what it works with, the house rule over each. */
export function KitBody({ agent, directory, rules, onClose, inline, managerOf, bossOf, children }: BodyProps) {
  const { t, iconOf, stateOf, chat, setSelectedAgentName, openMobileDetail } = directory;
  const k: Kit = kitOf(agent);
  const Title = inline ? 'h2' : SheetTitle;
  return (
    <div id={inline ? undefined : 'mm-kit'} className={inline ? s.record : s.kit}>
      <div className={s.head}>
        <BotIcon icon={iconOf(agent)} state={stateOf(agent)} size={inline ? 56 : 72} />
        <div className={s.headText}>
          <Title className={s.name}>{agentLabel(agent)}</Title>
          <span className={s.job}>{[ICON_LABELS[iconOf(agent)], managerOf(agent), bossOf(agent) ? t('bots.kit.reportsTo', { name: bossOf(agent)! }) : null].filter(Boolean).join(' · ')}</span>
          {agent.description && <p className={s.desc}>{agent.description}</p>}
        </div>
      </div>
      <div className={s.foot}>
        <button type="button" className={s.go} onClick={() => { onClose?.(); chat(agent); }}><MessageSquare size={15} />{t('bots.chat')}</button>
        <button type="button" className={s.ghost} onClick={() => { onClose?.(); setSelectedAgentName(agent.agentName); openMobileDetail(); }}>{t('bots.kit.change')}</button>
      </div>
      {children}

      <div className={s.group}>
        <h3 className={s.label}>{t('bots.kit.use')}</h3>
        <Item icon={<Globe size={16} />} title={t('bots.kit.browser')} value={k.browser ? t('bots.kit.yes') : t('bots.kit.off')} on={k.browser}>
          {k.browser && <Rule rules={rulesFor('browser', rules)} t={t} />}
        </Item>
        <Item icon={<Monitor size={16} />} title={t('bots.kit.computer')} value={k.computer ? t('bots.kit.computerYes') : t('bots.kit.computerNo')} on={k.computer}>
          {k.computer && <Rule rules={rulesFor('computer', rules)} t={t} />}
        </Item>
        <Item icon={<FolderOpen size={16} />} title={t('bots.kit.files')} value={k.files ? t('bots.kit.yes') : t('bots.kit.off')} on={k.files}>
          {k.files && <Rule rules={rulesFor('files', rules)} t={t} />}
        </Item>
        <Item icon={<Mail size={16} />} title={t('bots.kit.apps')} value={t('bots.kit.appsUnknown')} on={false}>
          <Rule rules={rulesFor('apps', rules)} t={t} />
        </Item>
      </div>

      <div className={s.group}>
        <h3 className={s.label}>{t('bots.kit.knows')}</h3>
        {k.skills.length
          ? <div className={s.tags}>{k.skills.map((x) => <span key={x}>{x}</span>)}</div>
          : <p className={s.muted}>{t('bots.kit.noSkills')}</p>}
      </div>

      <div className={s.group}>
        <h3 className={s.label}>{t('bots.kit.works')}</h3>
        <Item icon={k.where === 'computer' ? <Monitor size={16} /> : <Cloud size={16} />}
          title={k.where === 'computer' ? t('bots.kit.onComputer') : t('bots.kit.inCloud')}
          value={[k.place, t(`bots.state.${stateOf(agent) === 'needs-yes' ? 'needsYes' : stateOf(agent)}` as 'bots.state.ready')].filter(Boolean).join(' · ')} />
        <Item icon={<Brain size={16} />} title={t('bots.kit.thinks')} value={[k.engine, k.model || t('bots.kit.defaultModel')].filter(Boolean).join(' · ')} />
      </div>
    </div>
  );
}

/** The same record in a side sheet, for the Org tab. */
export function KitSheet({ agent, onClose, ...rest }: Omit<BodyProps, 'agent' | 'inline' | 'children'> & { agent: WorkspaceAgent | null; onClose: () => void }) {
  return (
    <Sheet open={!!agent} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="p-0 border-0 bg-transparent sm:max-w-md">
        {agent && <KitBody agent={agent} onClose={onClose} {...rest} />}
      </SheetContent>
    </Sheet>
  );
}
