import { describe, expect, it, vi } from 'vitest';
import { recallOnArrowUp, setQueueRecall } from './recall';

const key = (k: string, shiftKey = false) => ({ key: k, shiftKey, preventDefault: vi.fn() });

describe('recallOnArrowUp', () => {
  it('takes the waiting message back only from an empty box', () => {
    const recall = vi.fn(() => true);
    setQueueRecall(recall);
    expect(recallOnArrowUp(key('ArrowUp'), 'half typed')).toBe(false);
    expect(recallOnArrowUp(key('ArrowDown'), '')).toBe(false);
    const e = key('ArrowUp');
    expect(recallOnArrowUp(e, '  ')).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(recall).toHaveBeenCalledTimes(1);
    setQueueRecall(null);
    expect(recallOnArrowUp(key('ArrowUp'), '')).toBe(false);
  });
});
