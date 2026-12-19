'use client';

import { ListChecks, Lightbulb, ScanEye } from 'lucide-react';
import { useAgentAvailability } from '@/hooks/use-agent-availability';
import { agentLabel } from '@/lib/helpers';
import { useI18n } from '@/lib/i18n';
import type { WorkspaceAgent } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace-context';
import { BotIcon, JOB_COLORS } from '@/muzmesh/bots/bot-icon';
import { botState, guessIcon, jobLine } from '@/muzmesh/bots/jobs';
import { useBots } from '@/muzmesh/bots/store';
import s from './studio-chat.module.css';

function useIdentity(agent: WorkspaceAgent) {
  const { workspace } = useWorkspace();
  const bots = useBots(workspace?.workspaceId || '');
  const availability = useAgentAvailability();
  const icon = bots.icons[agent.agentName] ?? guessIcon(agent, bots.sections.assign[agent.agentName]);
  return { icon, state: botState(availability(agent)) };
}

export function ChatStone({ agent }: { agent: WorkspaceAgent }) {
  const { icon, state } = useIdentity(agent);
  return <BotIcon icon={icon} state={state} size={24} />;
}

export function BotWelcome({ agent, onDraft }: { agent: WorkspaceAgent; onDraft?: (text: string) => void }) {
  const { locale, t } = useI18n();
  const { icon, state } = useIdentity(agent);
  const zh = locale === 'zh-CN';
  const suggestions = [
    { Icon: Lightbulb, label: zh ? '探索创意' : 'Explore ideas', draft: zh ? '给我三个不同的创意方向，主题是' : 'Give me three distinct ideas for ' },
    { Icon: ListChecks, label: zh ? '制定计划' : 'Make a plan', draft: zh ? '帮我把这个目标分解成具体步骤：' : 'Break this goal into steps and flag any missing information. My goal is ' },
    { Icon: ScanEye, label: zh ? '审核内容' : 'Review work', draft: zh ? '请审核以下内容，并列出最重要的三项改进：' : 'Review this and suggest the three most important improvements. Here is the work:\n' },
  ];
  return (
    <section className={s.intro} style={{ '--bot-color': JOB_COLORS[icon][1] } as React.CSSProperties}>
      <div>
        <BotIcon icon={icon} state={state} size={76} badge />
        <h2>{agentLabel(agent)}</h2>
        <p>{t(`bots.state.${state === 'needs-yes' ? 'needsYes' : state}`)}</p>
        <p>{jobLine(agent) || t('onboarding.allSetBody')}</p>
        {onDraft && <div className={s.actions}>
          {suggestions.map(({ Icon, label, draft }) => (
            <button key={label} type="button" onClick={() => onDraft(draft)}>
              <Icon size={15} />{label}
            </button>
          ))}
        </div>}
      </div>
    </section>
  );
}
