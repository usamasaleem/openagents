import { describe, expect, it } from 'vitest';
import { filterCommands, findCommand, parseSlash } from './parse';
import { pickerAgents, resolveTarget } from './use-slash-commands';
import type { CommandSpec } from './types';
import type { WorkspaceAgent } from '@/lib/types';

const cmd = (name: string, extra: Partial<CommandSpec> = {}): CommandSpec => ({ name, destructive: false, ...extra });
const agent = (agentName: string, builtin = false) => ({ agentName, builtin }) as WorkspaceAgent;

describe('parseSlash', () => {
  it('reads a command being typed', () => {
    expect(parseSlash('/mo')).toEqual({ agent: null, prefix: '', name: 'mo', args: null });
  });
  it('reads arguments once a space follows the name', () => {
    expect(parseSlash('/model opus')).toMatchObject({ name: 'model', args: 'opus' });
    expect(parseSlash('/clear ')).toMatchObject({ name: 'clear', args: '' });
  });
  it('reads an @agent prefix', () => {
    expect(parseSlash('@claude /status')).toMatchObject({ agent: 'claude', prefix: '@claude ', name: 'status', args: null });
  });
  it('leaves ordinary messages alone', () => {
    expect(parseSlash('hello /model')).toBeNull();
    expect(parseSlash('')).toBeNull();
    expect(parseSlash('@claude hello')).toBeNull();
  });
  it('does not treat a pasted path as a command name', () => {
    expect(parseSlash('/usr/bin/env')).toBeNull();
  });
});

describe('commands lookup', () => {
  const list = [cmd('model', { aliases: ['m'] }), cmd('status', { description: 'show state' }), cmd('clear', { destructive: true })];
  it('finds by name or alias, case-insensitively', () => {
    expect(findCommand(list, 'MODEL')?.name).toBe('model');
    expect(findCommand(list, 'm')?.name).toBe('model');
    expect(findCommand(list, 'nope')).toBeNull();
  });
  it('filters prefix matches first, then description', () => {
    expect(filterCommands(list, 'st').map((c) => c.name)).toEqual(['status']);
    expect(filterCommands(list, 'state').map((c) => c.name)).toEqual(['status']);
    expect(filterCommands(list, '')).toHaveLength(3);
  });
});

describe('resolveTarget', () => {
  it('uses the mentioned agent', () => {
    expect(resolveTarget([agent('a'), agent('b')], 'B')?.agentName).toBe('b');
    expect(resolveTarget([agent('a')], 'zzz')).toBeNull();
  });
  it('uses the only agent, ignoring the built-in assistant', () => {
    expect(resolveTarget([agent('a')], null)?.agentName).toBe('a');
    expect(resolveTarget([agent('yumi', true), agent('claude')], null)?.agentName).toBe('claude');
  });
  it('refuses to guess between several agents', () => {
    expect(resolveTarget([agent('a'), agent('b')], null)).toBeNull();
  });
});

describe('$ skills', () => {
  it('reads a skill being typed, with or without an @agent', () => {
    expect(parseSlash('$dep')).toMatchObject({ name: 'dep', args: null, skill: true });
    expect(parseSlash('@codex $deploy now')).toMatchObject({ agent: 'codex', name: 'deploy', args: 'now', skill: true });
  });
  it('leaves prices and shell variables alone', () => {
    expect(parseSlash('$500 per month')).toBeNull();
    expect(parseSlash('$HOME/bin')).toBeNull();
  });
  it('offers only Codex agents for $, and every real agent for /', () => {
    const list = [{ agentName: 'c', agentType: 'codex' }, { agentName: 'a', agentType: 'claude' }, { agentName: 'y', builtin: true }] as WorkspaceAgent[];
    expect(pickerAgents(list, true).map((a) => a.agentName)).toEqual(['c']);
    expect(pickerAgents(list, false).map((a) => a.agentName)).toEqual(['c', 'a']);
  });
});
