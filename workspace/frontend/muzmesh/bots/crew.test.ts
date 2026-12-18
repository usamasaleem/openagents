import { describe, expect, it } from 'vitest';
import type { ApprovalPolicy, ApprovalRequest, WorkspaceAgent, WorkspaceIssue, WorkspaceSession } from '@/lib/types';
import { deciders, houseRules, workOf } from './crew';

const issue = (over: Partial<WorkspaceIssue>): WorkspaceIssue => ({ id: 'i', title: 't', description: '', status: 'open', created_by: 'x', created_at: '', updated_at: '', ...over });

describe('deciders', () => {
  it('lists members, then people who made or hold open tasks, once each', () => {
    const list = deciders(
      [{ email: 'Usama@x.co', displayName: 'Usama', avatarUrl: null, role: 'owner', joinedAt: null }],
      [issue({ created_by: 'human:malek@x.co', created_by_name: 'Malek' }), issue({ created_by: 'human:usama@x.co' }),
        issue({ created_by: 'openagents:scout' }), issue({ created_by: 'human:gone@x.co', status: 'closed' })],
    );
    expect(list.map((d) => d.name)).toEqual(['Usama', 'Malek']);
  });
});

describe('houseRules', () => {
  it('puts each rule in own / ask / never, and skips untouched defaults', () => {
    const policy = { scope: '*', workspaceRules: [], channelRules: [], policies: [], rules: [
      { kind: 'deploy', label: 'Deploy', policy: 'admin', source: 'workspace' },
      { kind: 'repo_read', label: 'Read code', policy: 'allow', source: 'workspace' },
      { kind: 'data_delete', label: 'Delete data', policy: 'block', source: 'workspace' },
      { kind: 'shell', label: 'Run commands', policy: 'allow', source: 'default' },
    ] } as ApprovalPolicy;
    expect(houseRules(policy).map((r) => [r.label, r.bucket])).toEqual([['Deploy', 'ask'], ['Read code', 'own'], ['Delete data', 'never']]);
    expect(houseRules(null)).toEqual([]);
  });
});

describe('workOf', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('names the promise behind a busy chat and counts this week\'s asks', () => {
    const bot = { agentName: 'writer', busyChannels: ['c1', 'c2'], queueDepth: 2, ownerEmail: 'Malek@x.co' } as WorkspaceAgent;
    const work = workOf(bot, {
      sessions: [{ sessionId: 'c2', title: 'Brainstorm' } as WorkspaceSession],
      issues: [issue({ title: 'Halden proposal', linked_channels: ['c1'] })],
      approvals: [
        { requestedBy: 'writer', status: 'approved', createdAt: '2026-12-17T10:00:00Z' },
        { requestedBy: 'writer', status: 'rejected', createdAt: '2026-12-16T10:00:00Z' },
        { requestedBy: 'writer', status: 'approved', createdAt: '2026-12-01T10:00:00Z' },
        { requestedBy: 'other', status: 'approved', createdAt: '2026-12-17T10:00:00Z' },
      ] as ApprovalRequest[],
      pendingByAgent: { writer: 1 },
      nameOf: (e) => (e === 'malek@x.co' ? 'Malek' : null),
    }, now);
    expect(work).toEqual({ on: [{ title: 'Halden proposal', promise: true }, { title: 'Brainstorm', promise: false }], queued: 2, waiting: 1, asked: 2, approved: 1, answersTo: 'Malek' });
  });
});
