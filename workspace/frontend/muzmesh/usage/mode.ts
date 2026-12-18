'use client';
/** "Used" or "Left" display for quota percentages, remembered in the browser and shared by every widget. */
import { useSyncExternalStore } from 'react';

export type QuotaMode = 'left' | 'used';
const KEY = 'muzmesh.usage.mode';
const listeners = new Set<() => void>();

function read(): QuotaMode {
  try { return window.localStorage.getItem(KEY) === 'used' ? 'used' : 'left'; } catch { return 'left'; }
}
let current: QuotaMode | null = null;

export function setQuotaMode(mode: QuotaMode) {
  current = mode;
  try { window.localStorage.setItem(KEY, mode); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}

export function useQuotaMode(): [QuotaMode, () => void] {
  const mode = useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => (current ??= read()),
    () => 'left' as QuotaMode,
  );
  return [mode, () => setQuotaMode(mode === 'left' ? 'used' : 'left')];
}

/** The number to show and the fill for the bar: with "left" both describe what remains. */
export function shownPercent(used: number, mode: QuotaMode): number {
  const u = Math.max(0, Math.min(100, used));
  return mode === 'left' ? 100 - u : u;
}

/** How much of the sidebar card to show, remembered in the browser. */
export type CardState = 'open' | 'collapsed' | 'hidden';
const CARD_KEY = 'muzmesh.usage.card';
const cardListeners = new Set<() => void>();
let card: CardState | null = null;

function readCard(): CardState {
  try {
    const v = window.localStorage.getItem(CARD_KEY);
    return v === 'collapsed' || v === 'hidden' ? v : 'open';
  } catch { return 'open'; }
}

function setCardState(next: CardState) {
  card = next;
  try { window.localStorage.setItem(CARD_KEY, next); } catch { /* private mode */ }
  cardListeners.forEach((l) => l());
}

export function useCardState(): [CardState, (next: CardState) => void] {
  const state = useSyncExternalStore(
    (l) => { cardListeners.add(l); return () => { cardListeners.delete(l); }; },
    () => (card ??= readCard()),
    () => 'open' as CardState,
  );
  return [state, setCardState];
}
