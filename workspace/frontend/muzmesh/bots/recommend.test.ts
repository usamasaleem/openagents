import { expect, it } from 'vitest';
import { guessIcon } from './jobs';
import { recommend } from './recommend';

const team = ['post-writer', 'sales-outbound', 'site-builder', 'brand-designer', 'qa-reviewer', 'lead-scout'].map(agentName => ({agentName}));
const picks = (text: string) => recommend(text, team, guessIcon, () => '', () => false).map(r => r.agent.agentName);
it('matches briefs by role and name', () => {
  expect(picks('Write a LinkedIn post')[0]).toBe('post-writer');
  expect(picks('Build a landing page')[0]).toBe('site-builder');
  expect(picks('Find leads')[0]).toBe('lead-scout');
  expect(picks('设计品牌图片')[0]).toBe('brand-designer');
  expect(picks('I need help with this')).toEqual([]);
});
it('prefers ready bots for equally relevant briefs', () => {
  const result = recommend('illustration', team, guessIcon, () => 'Illustration', a => a.agentName === 'brand-designer');
  expect(result[0].agent.agentName).toBe('brand-designer');
  expect(result).toHaveLength(3);
});
