'use client';

import { useId, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { agentLabel } from '@/lib/helpers';
import { moveAgent } from '../rail/sections';
import { BotIcon } from './bot-icon';
import type { useDirectory } from './directory';
import s from './bots.module.css';

export function AssignBots({ id, name, directory }: {
  id: string; name: string; directory: ReturnType<typeof useDirectory>;
}) {
  const { t, bots, unsorted, iconOf, openAddAgent } = directory;
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = unsorted.filter(a => selected.includes(a.agentName));
  function assign() {
    const next = chosen.reduce((state, a) => moveAgent(state, a.agentName, id), bots.sections);
    bots.setSections(next);
    dialog.current?.close();
  }

  return <>
    <button type="button" className={s.face} aria-label={t('bots.addTo', { name })}
      onClick={() => unsorted.length ? dialog.current?.showModal() : openAddAgent()}>
      <span className={s.faceAdd}><Plus size={20} /></span><span>{t('bots.addShort')}</span>
    </button>
    <dialog className={s.picker} ref={dialog} aria-labelledby={title} onClose={() => setSelected([])}>
      <h2 id={title} className={s.panelName}>{t('bots.addTo', { name })}</h2>
      <p className={s.note}>{t('bots.local')}</p>
      <div className={s.options}>
        {unsorted.map(a => {
          const key = a.agentName;
          return <label key={key}>
            <BotIcon icon={iconOf(a)} size={32} />
            <span>{agentLabel(a)}</span>
            <input type="checkbox" checked={selected.includes(key)}
              onChange={() => setSelected(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key])} />
          </label>;
        })}
      </div>
      <div className={s.pills}>
        <button type="button" className={s.pill} onClick={() => dialog.current?.close()}>{t('bots.cancel')}</button>
        <button type="button" className={s.cta} disabled={!chosen.length} onClick={assign}>
          {t('bots.confirm', { count: chosen.length })}
        </button>
      </div>
    </dialog>
  </>;
}
