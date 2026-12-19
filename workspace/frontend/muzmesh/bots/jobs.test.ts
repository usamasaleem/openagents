import { describe, expect, it } from 'vitest';
import { botState, guessIcon, jobLine, loadIcons, sortBots } from './jobs';

describe('bot jobs', () => {
  it('guesses a job icon from what the agent says, then its department', () => {
    expect(guessIcon({ agentName: 'copy-bot' })).toBe('writer');
    expect(guessIcon({ agentName: 'x1', role: 'Sales outbound' })).toBe('sales');
    expect(guessIcon({ agentName: 'x2', description: 'Builds and deploys the website' })).toBe('builder');
    expect(guessIcon({ agentName: 'x3' }, 'design')).toBe('designer');
    expect(guessIcon({ agentName: 'x4' })).toBe('assistant');
  });
  it('keeps the first sentence of the description as the job line', () => {
    expect(jobLine({ agentName: 'a', description: 'Drafts posts in our voice. Also edits.' })).toBe('Drafts posts in our voice.');
    expect(jobLine({ agentName: 'a', purpose: 'Finds leads', description: 'ignored' })).toBe('Finds leads');
    expect(jobLine({ agentName: 'a' })).toBeNull();
    expect(jobLine({ agentName: 'a', description: 'x'.repeat(120) })!.length).toBe(90);
  });
  it('maps availability to business states and sorts waiting first', () => {
    expect(['busy', 'waiting', 'online', 'checking', 'device_offline'].map(botState)).toEqual(['working', 'needs-yes', 'ready', 'checking', 'offline']);
    const s: Record<string, string> = { a: 'online', b: 'waiting', c: 'busy', d: 'offline' };
    expect(sortBots([{ agentName: 'a' }, { agentName: 'b' }, { agentName: 'c' }, { agentName: 'd' }], (x) => botState(s[x.agentName])).map((x) => x.agentName)).toEqual(['b', 'c', 'a', 'd']);
  });
  it('ignores unknown or broken saved icons', () => {
    expect(loadIcons('w', { getItem: () => '{"a":"writer","b":"robot"}' })).toEqual({ a: 'writer' });
    expect(loadIcons('w', { getItem: () => '{bad' })).toEqual({});
  });
});
