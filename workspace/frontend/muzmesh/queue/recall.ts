/** Muzmesh: ArrowUp in an empty chat box takes the newest waiting message back to edit. */
type Recall = () => boolean;
let handler: Recall | null = null;

export function setQueueRecall(next: Recall | null): void { handler = next; }

export function recallOnArrowUp(e: { key: string; shiftKey: boolean; preventDefault: () => void }, draft: string): boolean {
  if (e.key !== 'ArrowUp' || e.shiftKey || draft.trim() || !handler) return false;
  if (!handler()) return false;
  e.preventDefault();
  return true;
}
