import { useCallback, useEffect, useRef } from 'react';
import type { Ev } from '../state/machine';
import type { Target } from './dwell';

/**
 * Things the pointer can choose. A component registers its element and the machine event that
 * choosing it should send; the dwell engine reads the live rectangles every frame, so nothing here
 * depends on layout, scrolling or window size.
 */
interface Entry {
  el: HTMLElement;
  event: Ev;
}
const registry = new Map<string, Entry>();
let counter = 0;

export function getTargets(): Target[] {
  const out: Target[] = [];
  for (const [id, { el, event }] of registry) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    out.push({ id, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, event });
  }
  return out;
}

/** which element is highlighted as "about to be chosen" */
export function setHot(id: string | null): void {
  for (const [key, { el }] of registry) {
    if (key === id) el.dataset.hot = 'true';
    else if (el.dataset.hot) delete el.dataset.hot;
  }
}

/** Phase IV gaze hint: which element gets the stronger outline because the eyes rest on it (feedback only) */
export function setGazeHint(id: string | null): void {
  for (const [key, { el }] of registry) {
    if (key === id) el.dataset.gazeHint = 'true';
    else if (el.dataset.gazeHint) delete el.dataset.gazeHint;
  }
}

/** Phase IV eye pointer: the button the eyes are filling (choosing) */
export function setGazeHold(id: string | null): void {
  for (const [key, { el }] of registry) {
    if (key === id) el.dataset.gazeHold = 'true';
    else if (el.dataset.gazeHold) delete el.dataset.gazeHold;
  }
}

/** Phase IV evidence tint: how much evidence each button has (0..1) that the eyes are on it; an empty map clears it */
export function setGazeHeat(heat: Readonly<Record<string, number>>): void {
  for (const [key, { el }] of registry) {
    const v = heat[key] ?? 0;
    if (v > 0) {
      const r = (Math.round(v * 10) / 10).toString();
      if (el.dataset.gazeHeat !== r) {
        el.dataset.gazeHeat = r;
        el.style.setProperty('--gaze-heat', r);
      }
    } else if (el.dataset.gazeHeat) {
      delete el.dataset.gazeHeat;
      el.style.removeProperty('--gaze-heat');
    }
  }
}

/** the words on a registered element (its aria-label, else its text), for the big "which one do you mean?" choices */
export function targetLabel(id: string): string {
  const el = registry.get(id)?.el;
  if (!el) return '';
  const raw = el.getAttribute('aria-label') || el.innerText || el.textContent || '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** only the first line of the words on a registered element (its title, not the small print under it) */
export function targetTitle(id: string): string {
  const el = registry.get(id)?.el;
  if (!el) return '';
  const first = (el.innerText || el.textContent || '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  return (first ?? el.getAttribute('aria-label') ?? '').slice(0, 40);
}

/** Phase IV live highlight: the button the eyes rested on most lights up for a moment */
export function setGazeFocus(id: string | null): void {
  for (const [key, { el }] of registry) {
    if (key === id) el.dataset.gazeFocus = 'true';
    else if (el.dataset.gazeFocus) delete el.dataset.gazeFocus;
  }
}

/**
 * Phase IV adaptive layout: `keys` = the buttons (by their action) made easier to choose for this visit (rank = their place in the
 * list, drives ring and order); `scales` = how much bigger each looked-at button is now (button action -> scale, grows live).
 * A shortcut chip (data-shortcut) is never marked. Returns how many buttons are marked.
 */
export function setAdaptMarks(
  keys: ReadonlyArray<string>,
  scales: ReadonlyMap<string, number> = new Map(),
): number {
  let n = 0;
  for (const { el, event } of registry.values()) {
    if (el.dataset.shortcut) continue;
    const key = JSON.stringify(event);
    const rank = keys.indexOf(key);
    const scale = scales.get(key) ?? (rank >= 0 ? 1.06 : null);
    if (rank >= 0) {
      if (el.dataset.adapt !== String(rank + 1)) el.dataset.adapt = String(rank + 1);
    } else if (el.dataset.adapt) delete el.dataset.adapt;
    if (scale !== null) {
      if (el.dataset.grow !== 'true') el.dataset.grow = 'true';
      const v = String(scale);
      if (el.style.getPropertyValue('--adapt-scale') !== v)
        el.style.setProperty('--adapt-scale', v);
      n++;
    } else if (el.dataset.grow) {
      delete el.dataset.grow;
      el.style.removeProperty('--adapt-scale');
    }
  }
  return n;
}

export const targetCount = (): number => registry.size;

/**
 * Make an element a point-and-hold target. Returns a ref callback to put on the element.
 * `event` null/undefined = not a target (for example an option that is "Coming soon").
 */
export function useDwellTarget(event: Ev | null | undefined): (el: HTMLElement | null) => void {
  const id = useRef(`t${++counter}`);
  const evRef = useRef<Ev | null>(event ?? null);
  const elRef = useRef<HTMLElement | null>(null);
  evRef.current = event ?? null;
  const key = event ? JSON.stringify(event) : '';

  useEffect(() => {
    const el = elRef.current;
    const myId = id.current;
    if (!el || !evRef.current) return;
    el.dataset.dwell = 'true';
    registry.set(myId, { el, event: evRef.current });
    return () => {
      registry.delete(myId);
      delete el.dataset.dwell;
      delete el.dataset.hot;
    };
  }, [key]);

  return useCallback((el: HTMLElement | null) => {
    elRef.current = el;
  }, []);
}
