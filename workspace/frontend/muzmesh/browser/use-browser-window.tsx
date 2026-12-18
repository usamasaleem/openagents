'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

/**
 * Muzmesh: the thread's floating browser can be resized, or docked as a
 * column beside the conversation. The choice is remembered on this device.
 *
 * Floating, it hangs from the top right, so it grows from its left edge, bottom
 * edge and bottom-left corner. Docked, only its left edge moves, and the
 * conversation gets the same width taken off (`onDockWidth`).
 */
type Saved = { width?: number; height?: number; dockWidth?: number; docked?: boolean };

const KEY = 'muzmesh:browser-window';
export const MIN_WIDTH = 280;
export const MIN_HEIGHT = 220;
const MIN_CONVERSATION = 360;
const DEFAULT_DOCK = 520;

const clamp = (value: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, value)));

function read(): Saved {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}

export function useBrowserWindow(panel: RefObject<HTMLElement | null>, { shown, onDockWidth }: { shown: boolean; onDockWidth?: (width: number) => void }) {
  const [saved, setSaved] = useState<Saved>({});
  const [room, setRoom] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  useEffect(() => { setSaved(read()); }, []);

  const update = (changes: Saved) => setSaved(previous => {
    const next = { ...previous, ...changes };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: this page only */ }
    return next;
  });

  // How wide the thread area is, so neither shape can push the other off screen.
  useEffect(() => {
    const parent = panel.current?.parentElement;
    if (!shown || !parent || typeof ResizeObserver === 'undefined') return;
    const measure = () => setRoom(parent.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [shown, panel]);

  // A narrow window has no space for two columns: float there instead.
  const canDock = !!onDockWidth && (!room || room >= MIN_CONVERSATION + MIN_WIDTH);
  const docked = !!saved.docked && canDock;
  const widest = room ? Math.max(MIN_WIDTH, room - (docked ? MIN_CONVERSATION : 24)) : 4000;
  const dockWidth = clamp(saved.dockWidth ?? DEFAULT_DOCK, MIN_WIDTH, widest);
  const takes = shown && docked ? dockWidth : 0;

  useEffect(() => {
    onDockWidth?.(takes);
    return () => onDockWidth?.(0);
  }, [takes, onDockWidth]);

  const handle = (edges: { x?: boolean; y?: boolean }) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !panel.current) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const box = panel.current.getBoundingClientRect();
      start.current = { x: event.clientX, y: event.clientY, width: box.width, height: box.height };
      setDragging(true);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const from = start.current;
      if (!from) return;
      const tallest = Math.max(MIN_HEIGHT, (panel.current?.parentElement?.clientHeight || 4000) - 24);
      const changes: Saved = {};
      if (edges.x) changes[docked ? 'dockWidth' : 'width'] = clamp(from.width + from.x - event.clientX, MIN_WIDTH, widest);
      if (edges.y) changes.height = clamp(from.height + event.clientY - from.y, MIN_HEIGHT, tallest);
      update(changes);
    },
    onPointerUp: () => { start.current = null; setDragging(false); },
    onPointerCancel: () => { start.current = null; setDragging(false); },
    onLostPointerCapture: () => { start.current = null; setDragging(false); },
  });

  /** Keyboard: arrows resize, so the handles work without a mouse. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 80 : 20;
    const box = panel.current?.getBoundingClientRect();
    if (!box) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      update({ [docked ? 'dockWidth' : 'width']: clamp(box.width + (event.key === 'ArrowLeft' ? step : -step), MIN_WIDTH, widest) });
    } else if (!docked && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      update({ height: clamp(box.height + (event.key === 'ArrowDown' ? step : -step), MIN_HEIGHT, 4000) });
    }
  };

  /** Inline size, or nothing while the person has never resized the float. */
  const style = docked
    ? { width: dockWidth }
    : { ...(saved.width ? { width: clamp(saved.width, MIN_WIDTH, widest) } : {}), ...(saved.height ? { height: saved.height, maxHeight: 'calc(100% - 1.5rem)' } : {}) };

  return {
    docked, canDock, dragging, style, handle, onKeyDown,
    /** The person chose a size, so show the full browser rather than the thumbnail. */
    sized: docked || !!saved.width || !!saved.height,
    tall: !!saved.height,
    toggleDock: () => update({ docked: !docked }),
    reset: () => update({ width: undefined, height: undefined, dockWidth: undefined }),
  };
}
