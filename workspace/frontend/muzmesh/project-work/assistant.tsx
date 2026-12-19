'use client';
import { useRef, useState } from 'react';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { workspaceApi } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace-context';
import { newIdempotencyKey } from '@/lib/send-retry';
import { myAddress } from '@/lib/dm';
import { useDirectory } from '../bots/directory';
import { botBrief, spec, type Active, type Stage } from './model';
import s from '../project-demo/room.module.css';
import c from './projects.module.css';

export function Assistant({
  project,
  stage,
  insert,
}: {
  project: Active;
  stage: Stage;
  insert: (value: string) => void;
}) {
  const { roster, iconOf, stateOf, chat, bots } = useDirectory();
  const { currentUser } = useWorkspace();
  const fav = project.work.steps[stage].bot;
  const suggested =
    roster.find((a) => bots.sections.assign[a.agentName] === (stage === 'development' ? 'dev' : stage)) ??
    roster.find((a) => iconOf(a) === spec[stage].icon || (stage === 'marketing' && iconOf(a) === 'writer'));
  const [name, choose] = useState(fav || suggested?.agentName || '');
  const bot = roster.find((a) => a.agentName === name);
  const [prompt, edit] = useState(() => botBrief(project, stage));
  const [sent, setSent] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [response, setResponse] = useState('');
  const attempt = useRef<{ input: string; key: string } | null>(null);
  const addr = 'openagents:' + name;
  const me = myAddress(currentUser);
  async function ask() {
    if (!bot || busy || !prompt.trim() || stateOf(bot) !== 'ready') return;
    setBusy(true);
    setNotice('');
    const input = JSON.stringify([addr, prompt]);
    if (attempt.current?.input !== input) attempt.current = { input, key: newIdempotencyKey() };
    try {
      const request = await workspaceApi.sendDirectMessage(
        addr,
        prompt,
        currentUser.name,
        currentUser.id,
        me,
        undefined,
        undefined,
        undefined,
        attempt.current.key,
      );
      setSent(request.id);
      setNotice('Request sent. Check for an answer here or open the chat.');
    } catch {
      setNotice('Could not confirm delivery. Check the chat before retrying.');
    } finally {
      setBusy(false);
    }
  }
  async function check() {
    setBusy(true);
    try {
      const result = await workspaceApi.pollConversation(me, addr, {
        after: sent,
        sort: 'asc',
        limit: 50,
        excludeMessageTypes: ['thinking', 'status', 'todos'],
      });
      const reply = result.events.find(
        (e) =>
          e.source === addr &&
          e.target === me &&
          [e.metadata?.in_reply_to, e.payload?.in_reply_to, e.payload?.reply_to].includes(sent) &&
          typeof e.payload?.content === 'string',
      );
      setResponse(String(reply?.payload?.content || ''));
      setNotice(
        reply
          ? 'Review the answer before adding it to your draft.'
          : 'No linked answer yet. Replies without a reference are available in chat.',
      );
    } catch {
      setNotice('Could not check for an answer. Open the conversation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className={c.box}>
      <summary>
        <MessageCircle size={16} /> Ask a bot {bot && '· ' + bot.agentName}
      </summary>
      <div className={c.fields}>
        <p>
          Review the exact text below. Sending it starts a separate bot conversation. Only the work you save
          comes back to the project.
        </p>
        <select
          aria-label="Bot to ask"
          value={name}
          disabled={busy || !!sent}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Choose a bot</option>
          {roster.map((a) => (
            <option key={a.agentName} value={a.agentName}>
              {a.agentName} · {stateOf(a)}
            </option>
          ))}
        </select>
        <textarea
          aria-label="Message to bot"
          value={prompt}
          rows={6}
          disabled={busy || !!sent}
          onChange={(e) => edit(e.target.value)}
        />
        {!currentUser.isAuthenticated && (
          <p>Guests share one chat identity. Sign in before sending project details to a bot.</p>
        )}
        {bot && stateOf(bot) !== 'ready' && !sent && (
          <p>This bot is {stateOf(bot)}. Choose another bot or write the draft yourself.</p>
        )}
        <div className={s.actions}>
          {sent ? (
            <button className={s.primary} disabled={busy} onClick={check}>
              Check reply
            </button>
          ) : (
            <button
              className={s.primary}
              disabled={
                !currentUser.isAuthenticated || !bot || busy || !prompt.trim() || stateOf(bot) !== 'ready'
              }
              onClick={ask}
            >
              Send to bot <ArrowRight size={15} />
            </button>
          )}
          {bot && (
            <button className={s.quiet} onClick={() => chat(bot)}>
              Open chat
            </button>
          )}
        </div>
        {notice && <p role="status">{notice}</p>}
        {response && (
          <>
            <p className={c.output}>{response}</p>
            {stage !== 'launch' && (
              <button className={s.quiet} onClick={() => insert(response)}>
                Append to draft
              </button>
            )}
          </>
        )}
      </div>
    </details>
  );
}
