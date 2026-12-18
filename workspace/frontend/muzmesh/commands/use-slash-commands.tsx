'use client';
/**
 * Slash commands in the chat composer. One hook, three one-line calls from
 * components/chat/chat-input.tsx (see muzmesh/CUSTOMIZATIONS.md):
 *   const slash = useSlashCommands({...});  slash.onKeyDown(e);  slash.trySubmit(text);  {slash.overlay}
 *
 * A draft is a command only when it starts with `/` (or `@agent /`) AND names a
 * command in the agent's published list. Everything else is sent as a normal
 * message, so a pasted path like "/usr/bin" still works. The server re-checks
 * everything (role, ownership, the agent's list, destructive confirm); this file
 * only shows what the server will accept.
 *
 * With several agents and no `@agent`, commands show at once for the agent that
 * answered last, with a tab for each of the others. `$` lists a Codex agent's skills; the draft is then sent as a normal message, which is
 * how Codex reads `$skill`.
 */
import * as React from 'react';
import { toast } from 'sonner';
import { useT } from '@/lib/i18n';
import type { WorkspaceAgent } from '@/lib/types';
import { commandsApi, ConfirmationRequired } from './api';
import { filterCommands, findCommand, parseSlash } from './parse';
import { SlashMenu } from './slash-menu';
import { SlashConfirmDialog, SlashResultDialog, type ShownResult } from './slash-dialogs';
import type { CommandCatalog, CommandSpec } from './types';

const CATALOG_TTL_MS = 60_000;
const POLL_MS = 1500;
/** When to look again after asking an agent for its command list. */
const REPUBLISH_CHECKS_MS = [4000, 12000, 30000];
const asked = new Set<string>();
const catalogCache = new Map<string, { at: number; catalog: CommandCatalog }>();

interface Options {
  channel: string | null;
  /** Every workspace agent, so an explicit `@agent` resolves. */
  agents: WorkspaceAgent[];
  /** The agents in this thread; only these are offered without an `@agent`. */
  threadAgentNames?: string[];
  /** The agent that answered last in this thread. */
  replyAgent?: string;
  message: string;
  setMessage: (text: string) => void;
  /** Clears the draft after a command was accepted. */
  clear: () => void;
  focus: () => void;
}

const isCodex = (a: WorkspaceAgent) => a.agentType === 'codex';

/** Agents to offer when the draft does not say which one it is for. `$` is Codex only. */
export function pickerAgents(agents: WorkspaceAgent[], skill: boolean): WorkspaceAgent[] {
  const real = agents.filter((a) => !a.builtin);
  return skill ? real.filter(isCodex) : real;
}

/** The agent a command goes to: `@agent` if given, otherwise the only agent that can take commands. */
export function resolveTarget(agents: WorkspaceAgent[], mentioned: string | null): WorkspaceAgent | null {
  if (mentioned) return agents.find((a) => a.agentName.toLowerCase() === mentioned.toLowerCase()) ?? null;
  if (agents.length === 1) return agents[0];
  const real = agents.filter((a) => !a.builtin);
  return real.length === 1 ? real[0] : null;
}

export function useSlashCommands({ channel, agents, threadAgentNames, replyAgent, message, setMessage, clear, focus }: Options) {
  const t = useT();
  const parsed = React.useMemo(() => parseSlash(message), [message]);
  const skill = !!parsed?.skill;
  const inThread = threadAgentNames ? agents.filter((a) => threadAgentNames.includes(a.agentName)) : agents;
  const choices = pickerAgents(inThread, skill);
  const [tab, setTab] = React.useState<{ channel: string | null; agent: string } | null>(null);
  const named = (name?: string) => choices.find((a) => a.agentName === name);
  const target = !parsed ? null
    : parsed.agent ? resolveTarget(agents, parsed.agent)
    : named(tab?.channel === channel ? tab?.agent : undefined) ?? named(replyAgent) ?? choices[0]
      ?? (skill ? null : resolveTarget(inThread, null));
  const targetName = target?.agentName ?? null;
  const [catalog, setCatalog] = React.useState<CommandCatalog | null>(null);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const [dismissed, setDismissed] = React.useState(false);
  const [confirm, setConfirm] = React.useState<{ agent: string; command: string; args: string } | null>(null);
  const [shown, setShown] = React.useState<ShownResult | null>(null);

  // Load the agent's command list when the person starts typing a slash.
  React.useEffect(() => {
    if (!parsed || !targetName || !channel) { setCatalog(null); return; }
    const key = `${channel}:${targetName}`;
    const hit = catalogCache.get(key);
    setCatalog(hit?.catalog ?? null); // never show one agent's commands under another's name
    if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return;
    let live = true;
    setLoadFailed(false);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const load = () => commandsApi.getCatalog(targetName, channel).then((c) => {
      catalogCache.set(key, { at: Date.now(), catalog: c });
      if (live) setCatalog(c);
      return c;
    });
    load().then((c) => {
      // No list published yet: ask the agent's computer for it, once, so its own commands and skills appear.
      if (!c.stale || !c.canRun || c.agentOnline === false || asked.has(targetName)) return;
      asked.add(targetName);
      commandsApi.refreshCatalog(targetName, channel).then(() => {
        for (const ms of REPUBLISH_CHECKS_MS) timers.push(setTimeout(() => { load().catch(() => {}); }, ms));
      }).catch(() => { asked.delete(targetName); });
    }).catch(() => { if (live) setLoadFailed(true); });
    return () => { live = false; timers.forEach(clearTimeout); };
  }, [parsed !== null, targetName, channel]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => { setIndex(0); setDismissed(false); }, [parsed?.name, parsed?.agent, parsed?.skill]);

  const supported = React.useMemo(
    () => (catalog?.commands ?? []).filter((c) => c.supported !== false), [catalog]);
  const typingName = !!parsed && parsed.args === null;
  const matches = typingName && target
    ? filterCommands(skill ? supported.filter((c) => c.source === 'skill') : supported, parsed!.name)
    : [];
  const tabs = parsed && !parsed.agent && choices.length > 1 ? choices.map((a) => a.agentName) : [];
  // `$` stays quiet unless there is a skill to offer, so ordinary text is never interrupted.
  const menuOpen = !!parsed && !dismissed && typingName && !!target
    && (matches.length > 0 || (!skill && (!catalog || !catalog.canRun || loadFailed || tabs.length > 0)));

  const pick = (cmd: CommandSpec) => {
    const pre = parsed?.prefix ?? '';
    const sigil = skill ? '$' : '/';
    // With several agents the draft names the one whose command this is.
    const mention = !pre && target && pickerAgents(inThread, false).length > 1 ? `@${target.agentName} ` : pre;
    setMessage(`${mention}${sigil}${cmd.name} `);
    setDismissed(true);
    focus();
  };

  const poll = React.useCallback(async (agent: string, requestId: string, command: string, toastId: string | number) => {
    const started = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      try {
        const o = await commandsApi.result(agent, requestId);
        if (o.state === 'done') {
          const ok = o.status === 'ok';
          const text = o.message || (ok ? t('commands.done', { command }) : t('commands.failed', { command }));
          if (ok) toast.success(text, { id: toastId }); else toast.error(text, { id: toastId });
          if (o.data != null && ok) setShown({ command, agent, message: o.message ?? '', data: o.data });
          return;
        }
        if (o.timedOut || Date.now() - started > 6 * 60_000) {
          toast.error(t('commands.noReply', { agent, command }), { id: toastId });
          return;
        }
      } catch (e) {
        toast.error(commandsApi.errorMessage(e), { id: toastId });
        return;
      }
    }
  }, [t]);

  const send = React.useCallback(async (agent: string, command: string, args: string, confirmed: boolean) => {
    if (!channel) return;
    const toastId = toast.loading(t('commands.running', { command, agent }));
    try {
      const r = await commandsApi.run({ agent, channel, command, args, confirm: confirmed });
      void poll(agent, r.requestId, r.command, toastId);
    } catch (e) {
      if (e instanceof ConfirmationRequired) {
        toast.dismiss(toastId);
        setConfirm({ agent, command, args });
        return;
      }
      toast.error(commandsApi.errorMessage(e), { id: toastId });
    }
  }, [channel, poll, t]);

  /** Returns true when the draft was a command and was handled (so the caller must not send it as a message). */
  const trySubmit = (text: string): boolean => {
    const p = parseSlash(text);
    if (!p || !p.name || p.skill) return false;
    const agent = target;
    if (!agent || !catalog || !catalog.canRun) return false;
    const spec = findCommand(supported, p.name);
    if (!spec) return false;
    void send(agent.agentName, spec.name, p.args ?? '', false);
    clear();
    return true;
  };

  /** Keyboard for the menu; returns true when the key was used. */
  const onKeyDown = (e: React.KeyboardEvent): boolean => {
    if (!menuOpen || matches.length === 0) return false;
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => (i + 1) % matches.length); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => (i - 1 + matches.length) % matches.length); return true; }
    if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); pick(matches[index]); return true; }
    if (e.key === 'Escape') { e.preventDefault(); setDismissed(true); return true; }
    return false;
  };

  const refresh = () => {
    if (!targetName || !channel) return;
    catalogCache.delete(`${channel}:${targetName}`);
    commandsApi.refreshCatalog(targetName, channel)
      .then(() => toast.message(t('commands.refreshing', { agent: targetName })))
      .catch((e) => toast.error(commandsApi.errorMessage(e)));
  };

  const overlay = (
    <>
      {menuOpen && target && (
        <SlashMenu
          agent={target.agentName}
          agents={tabs}
          onAgent={(agent) => setTab({ channel, agent })}
          sigil={skill ? '$' : '/'}
          catalog={catalog}
          loadFailed={loadFailed}
          matches={matches}
          activeIndex={index}
          onPick={pick}
          onRefresh={refresh}
        />
      )}
      <SlashConfirmDialog
        pending={confirm}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          if (c) void send(c.agent, c.command, c.args, true);
        }}
      />
      <SlashResultDialog result={shown} onClose={() => setShown(null)} />
    </>
  );

  return { overlay, onKeyDown, trySubmit, menuOpen };
}

/** The agent a draft is for, so per-agent widgets (usage) match the conversation: the @mentioned agent, else the only one. */
export function composerAgent(agents: WorkspaceAgent[], message: string): string | null {
  const m = /(?:^|\s)@([^\s@]+)/.exec(message);
  const picked = resolveTarget(agents, m ? m[1] : null);
  return picked ? picked.agentName : null;
}
