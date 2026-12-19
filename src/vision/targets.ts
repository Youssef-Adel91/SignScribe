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
 * The biggest scale a grown button may have so it never spoils the design: it adds at most `maxPx` on each side (a long tile and a
 * small button both stay close to their own size) and never reaches past the edge of the window. Never below 1.
 */
export function limitScale(
  scale: number,
  box: { w: number; h: number; cx: number; cy: number },
  view: { w: number; h: number },
  maxPx: number,
): number {
  const w = Math.max(1, box.w);
  const h = Math.max(1, box.h);
  const byPx = 1 + (2 * maxPx) / Math.max(w, h);
  const byX = (2 * Math.min(box.cx, view.w - box.cx)) / w;
  const byY = (2 * Math.min(box.cy, view.h - box.cy)) / h;
  return Math.max(1, Math.min(scale, byPx, byX, byY));
}

/** An unscaled box on screen (left/top/right/bottom, px). */
export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
  /** false: this one does not grow, so the whole free gap beside it can be used (default true: the gap is shared) */
  grows?: boolean;
}

/**
 * The biggest scale a grown button may have without touching its neighbours: for every other button that sits beside it (or above or
 * below it) it may use what is free beyond `minGap` (the button is scaled on both sides, so that is half of it on each side when the
 * neighbour also grows: two growing neighbours share the gap and never meet).
 * Buttons that are only diagonal to it do not limit it. Never below 1.
 */
export function limitByNeighbours(
  scale: number,
  me: Box,
  others: ReadonlyArray<Box>,
  minGap: number,
): number {
  const w = Math.max(1, me.r - me.l);
  const h = Math.max(1, me.b - me.t);
  let s = scale;
  for (const o of others) {
    const overlapY = o.t < me.b && o.b > me.t;
    const overlapX = o.l < me.r && o.r > me.l;
    if (overlapY && !overlapX) {
      const gap = o.l >= me.r ? o.l - me.r : me.l - o.r;
      s = Math.min(s, 1 + (o.grows === false ? 2 : 1) * (Math.max(0, gap - minGap) / w));
    } else if (overlapX && !overlapY) {
      const gap = o.t >= me.b ? o.t - me.b : me.t - o.b;
      s = Math.min(s, 1 + (o.grows === false ? 2 : 1) * (Math.max(0, gap - minGap) / h));
    }
  }
  return Math.max(1, s);
}

/**
 * Phase IV adaptive layout: `keys` = the buttons (by their action) made easier to choose for this visit (rank = their place in the
 * list, drives ring and order); `scales` = how much bigger each looked-at button is now (button action -> scale, grows live).
 * A shortcut chip (data-shortcut) is never marked. Returns how many buttons are marked.
 */
export function setAdaptMarks(
  keys: ReadonlyArray<string>,
  scales: ReadonlyMap<string, number> = new Map(),
  maxPx = 20,
  minGap = 14,
  ranking: ReadonlyArray<string> = [],
): number {
  let n = 0;
  // every button's own (unscaled) box: the size and centre do not change when it is scaled, so a grown button is not mistaken for a wide one
  const boxes = new Map<HTMLElement, Box>();
  for (const { el, event } of registry.values()) {
    const r = el.getBoundingClientRect();
    const k = JSON.stringify(event);
    const grows = !el.dataset.shortcut && (scales.has(k) || keys.includes(k));
    const w = el.offsetWidth || r.width;
    const h = el.offsetHeight || r.height;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    boxes.set(el, { l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2, grows });
  }
  for (const { el, event } of registry.values()) {
    if (el.dataset.shortcut) continue;
    const key = JSON.stringify(event);
    const rank = keys.indexOf(key);
    const want = scales.get(key) ?? (rank >= 0 ? 1.06 : null);
    // 1 = the one the eyes rested on most (for the "often" badges); only marked buttons get a number
    const order = want !== null ? ranking.indexOf(key) : -1;
    if (order >= 0) {
      if (el.dataset.often !== String(order + 1)) el.dataset.often = String(order + 1);
    } else if (el.dataset.often) delete el.dataset.often;
    let scale = want;
    if (want !== null) {
      const r = el.getBoundingClientRect();
      scale = limitScale(
        want,
        {
          w: el.offsetWidth,
          h: el.offsetHeight,
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        },
        { w: window.innerWidth, h: window.innerHeight },
        maxPx,
      );
      const me = boxes.get(el);
      if (me) {
        const others = [...boxes.entries()]
          .filter(([o]) => o !== el && !o.contains(el) && !el.contains(o))
          .map(([, b]) => b);
        scale = limitByNeighbours(scale, me, others, minGap);
      }
      scale = +scale.toFixed(3);
    }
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
