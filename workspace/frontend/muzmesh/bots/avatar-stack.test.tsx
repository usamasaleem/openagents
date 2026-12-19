import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentAvatarStack } from './avatar-stack';

describe('AgentAvatarStack', () => {
  it('shows each agent once, side by side', () => {
    const html = renderToStaticMarkup(<AgentAvatarStack names={['a', 'b', 'a']} />);
    expect(html.match(/ring-2/g)).toHaveLength(2);
  });
  it('folds the rest into +N', () => {
    const html = renderToStaticMarkup(<AgentAvatarStack names={['a', 'b', 'c', 'd', 'e', 'f']} max={3} />);
    expect(html).toContain('+3');
  });
});
