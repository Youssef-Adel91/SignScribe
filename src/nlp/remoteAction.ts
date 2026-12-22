import type { Ev } from '../state/machine';
import type { ActionPush } from './protocol';

/**
 * Actions recognised by another program (Phase IV): a body movement ($P on the skeleton, tools/dollarpy) or an object
 * movement (the card tracker). Only the names below do anything; everything else is shown and ignored.
 *   skeleton "wave"  ->  help (the same as both hands up), so a person who cannot make the two-hand sign can still ask
 *   object "swipe_right" -> next (review), "circle" -> add the held card now, "shake" -> take the last word back (undo on 10)
 * The same action cannot fire twice within REPEAT_MS, and a weak match is shown but not acted on.
 */
export const ACTION_MAP: Record<string, Ev> = {
  'skeleton:wave': { type: 'HELP_TOGGLE' },
  // object actions: the path of a picture card on screen 10 (src/cards/trackActions.ts); the machine ignores them elsewhere
  'object:swipe_right': { type: 'YES' },
  'object:circle': { type: 'CARD_CONFIRM' },
  'object:shake': { type: 'CARD_REMOVE_LAST' },
};

/** below this a match is only shown, never acted on */
export const ACTION_MIN_SCORE = 0.6;
/** the same action again within this time is a repeat of one movement, not a new one */
export const REPEAT_MS = 2500;

export interface RemoteAction {
  kind: string;
  name: string;
  score: number;
  demo: boolean;
  /** true when it was turned into an app event */
  acted: boolean;
  /** a repeat or a weak match, shown but ignored */
  note: '' | 'repeat' | 'weak' | 'unmapped';
  at: number;
}

type Listener = (a: RemoteAction | null) => void;
const listeners = new Set<Listener>();
let current: RemoteAction | null = null;
const lastFired = new Map<string, number>();

/**
 * The app event for an action, or null; also tells listeners (the notice) what happened and why.
 * `confirmed`: another rule already decided (the turns of a long wave, src/actions/guide.ts), so a low score does not stop it.
 */
export function receiveAction(p: ActionPush, now = Date.now(), confirmed = false): Ev | null {
  const key = `${p.kind}:${p.name}`;
  const ev = ACTION_MAP[key] ?? null;
  let note: RemoteAction['note'] = '';
  if (!ev) note = 'unmapped';
  else if (!confirmed && p.score < ACTION_MIN_SCORE) note = 'weak';
  else if (now - (lastFired.get(key) ?? -Infinity) < REPEAT_MS) note = 'repeat';
  const acted = ev !== null && note === '';
  if (acted) lastFired.set(key, now);
  set({ kind: p.kind, name: p.name, score: p.score, demo: p.demo, acted, note, at: now });
  return acted ? ev : null;
}

function set(a: RemoteAction | null): void {
  current = a;
  for (const f of listeners) f(a);
}

export function subscribeAction(f: Listener): () => void {
  listeners.add(f);
  f(current);
  return () => listeners.delete(f);
}

/** for tests */
export function resetActions(): void {
  lastFired.clear();
  set(null);
}
