'use client';
import { ArrowRight } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { BotIcon } from '../bots/bot-icon';
import { useProjects, navigate, type Route } from './data';
import { active, questions, ready, spec, stages } from './model';
import c from './projects.module.css';

export function ProjectQueue({ department }: { department?: string }) {
  const { openView } = useLayout();
  const { data } = useProjects();
  if (!data) return null;
  const rows = data.projects.filter(active).flatMap((p) => {
    const assignments = stages
      .filter(
        (k) =>
          ready(p.work, k) &&
          (department
            ? department === (k === 'development' ? 'dev' : k)
            : p.role !== 'viewer' && p.work.steps[k].owner === data.email),
      )
      .map((k) => ({
        id: p.id,
        stage: k,
        title: p.name,
        discuss: false,
        label: spec[k].title + (p.work.steps[k].feedback ? ' · Changes requested' : ''),
      }));
    const asks =
      department || p.role === 'viewer'
        ? []
        : questions(p.work, data.email).map((e) => ({
            id: p.id,
            stage: e.stage,
            title: p.name,
            discuss: true,
            label: e.actor.split('@')[0] + ' asked · ' + e.text,
          }));
    return [...asks, ...assignments];
  });
  if (!rows.length) return null;
  const open = ({ id, stage, discuss }: Route) => {
    navigate({ id, stage, discuss });
    openView('ext:projects');
  };
  return (
    <section className={department ? c.queue : `${c.queue} ws-rim`} data-glow="ember" aria-label="Project handoffs">
      <strong>
        {department ? 'Ready in this department' : 'Waiting on you'} · {rows.length}
      </strong>
      {rows.map((r, i) => (
        <button key={r.id + r.stage + i} onClick={() => open(r)}>
          <BotIcon icon={spec[r.stage].icon} size={26} />
          <span>
            {r.title} · {r.label}
          </span>
          <ArrowRight size={15} />
        </button>
      ))}
    </section>
  );
}
