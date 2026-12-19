'use client';
import * as React from 'react';
import { ArrowUpRight, Check, Inbox, MessageSquareReply } from 'lucide-react';
import { ApprovalCard } from '@/components/chat/approval-card';
import { useLayout } from '@/components/layout/layout-context';
import { useMe } from '@/hooks/use-me';
import { canActOnApproval } from '@/lib/approvals';
import { useT } from '@/lib/i18n';
import { issueLinkId, resourcePath } from '@/lib/resource-link';
import { useWorkspace } from '@/lib/workspace-context';
import { isIdea } from '../bots/ideas';
import { byUrgency, toPromise, type Promise_ } from '../promises/promise';
import { keepPromise, useTasks } from '../promises/tasks';
import s from './needs-you.module.css';

/** Promises shown on Today: late or due today. "At risk" stays on What we owe. */
const urgent = (p: Promise_) => p.state === 'late' || p.state === 'today';
const SHOWN = 5;

/** The light half of Needs you (no task list fetch), shared with the rail's Today count. */
export function useNeedsYouBasics() {
  const { workspace, pendingApprovals = [], tasks = [], unreadNotificationCount = 0 } = useWorkspace();
  const me = useMe(workspace?.slug || workspace?.workspaceId);
  const requireLogin = Boolean(workspace?.requireLogin);
  const mine = pendingApprovals.filter((a) => canActOnApproval(me, a, requireLogin));
  return {
    approvals: mine,
    othersWaiting: pendingApprovals.length - mine.length,
    asking: tasks.filter((task) => task.status === 'need_input'),
    unread: unreadNotificationCount,
  };
}

/** Late and due-today promises, most urgent first (shared task feed). */
export function useUrgentPromises() {
  const { issues, error, reload } = useTasks();
  const promises = (issues ?? []).filter((i) => !isIdea(i)).map((i) => toPromise(i)).filter(urgent).sort(byUrgency);
  return { promises, reload, failed: !!error && !issues };
}

/**
 * Today's "Needs you" (alignment step 3): every decision waiting on this
 * person, with the action on the row. Approvals use upstream's ApprovalCard,
 * so permissions and live status stay the server's; promises use What we
 * owe's own "Mark kept". Nothing here is stored.
 */
export function NeedsYou() {
  const t = useT();
  const { openView, openMobileDetail } = useLayout();
  const { workspace, currentUser, setCurrentSessionId } = useWorkspace();
  const { approvals, othersWaiting, asking, unread } = useNeedsYouBasics();
  const { promises, reload, failed } = useUrgentPromises();
  const [busy, setBusy] = React.useState<string | null>(null);
  const wsPath = workspace?.slug || workspace?.workspaceId || '';
  const total = approvals.length + asking.length + promises.length + unread; // same number as the rail's Today

  const openTask = (channel: string | null) => {
    if (channel) { setCurrentSessionId(channel); openView('threads'); openMobileDetail(); } else openView('issues');
  };
  const keep = async (p: Promise_) => {
    setBusy(p.issue.id);
    try { await keepPromise(p.issue.id, currentUser); reload(); } finally { setBusy(null); }
  };

  return (
    <section id="mm-needs" className={s.needs} aria-labelledby="mm-needs-title">
      <h2 id="mm-needs-title" className={s.title}>
        {t('needsYou.title')}{total > 0 && <span className={s.count}>{total}</span>}
      </h2>
      {failed && <p className={s.empty} role="status">{t('needsYou.tasksFailed')}</p>}
      {total === 0 && !failed && <p className={s.empty}>{t('needsYou.empty')}{othersWaiting > 0 && <> {t('needsYou.othersWaiting', { count: othersWaiting })}</>}</p>}

      {approvals.length > 0 && <div className={s.approvals}>
        {approvals.slice(0, SHOWN).map((a) => <ApprovalCard key={a.id} approval={a} />)}
        {approvals.length > SHOWN && <button type="button" className={s.more} onClick={() => openView('inbox')}>{t('needsYou.moreApprovals', { count: approvals.length - SHOWN })}</button>}
      </div>}

      {(asking.length > 0 || promises.length > 0 || unread > 0) && <ul className={s.list}>
        {asking.slice(0, SHOWN).map((task) => (
          <li key={task.id} className={s.row}>
            <MessageSquareReply className={s.icon} aria-hidden />
            <div className={s.text}><b>{task.title}</b><span>{t('needsYou.asking', { name: task.assignee ?? t('needsYou.aBot') })}</span></div>
            <button type="button" className={s.act} onClick={() => openTask(task.channelName)}>{t('needsYou.answer')}<ArrowUpRight /></button>
          </li>
        ))}
        {promises.slice(0, SHOWN).map((p) => (
          <li key={p.issue.id} className={s.row}>
            <span className={s.state} data-state={p.state}>{t(`promises.state.${p.state}`)}</span>
            <div className={s.text}><b>{p.issue.title}</b><span>{t('needsYou.owedTo', { name: p.forWhom })}</span></div>
            <a className={s.act} href={resourcePath(wsPath, 'issues', issueLinkId(p.issue))}>{t('needsYou.open')}<ArrowUpRight /></a>
            <button type="button" className={s.act} disabled={busy === p.issue.id} onClick={() => keep(p)}><Check />{t('needsYou.keep')}</button>
          </li>
        ))}
        {unread > 0 && <li className={s.row}>
          <Inbox className={s.icon} aria-hidden />
          <div className={s.text}><b>{t('needsYou.unread', { count: unread })}</b></div>
          <button type="button" className={s.act} onClick={() => openView('inbox')}>{t('needsYou.openInbox')}<ArrowUpRight /></button>
        </li>}
      </ul>}
      {total > 0 && othersWaiting > 0 && <p className={s.note}>{t('needsYou.othersWaiting', { count: othersWaiting })}</p>}
    </section>
  );
}
