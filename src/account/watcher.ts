import type { FaceState } from '../face/state';

/** What the face tool sees now, compared with the person whose account is open. */
export type Seen = 'me' | 'other' | 'unknown' | 'nobody' | 'several' | 'offline' | 'failed';

export function seenNow(
  face: FaceState,
  myAccount: string | null,
  accountOf: (id: string) => string | null,
): Seen {
  if (face.status === 'offline' || face.status === 'failed') return face.status;
  if (face.status === 'multiple') return 'several';
  if (face.status !== 'ready' || !face.options.identify) return 'nobody';
  if (!face.candidate) return 'unknown';
  return accountOf(face.candidate) === myAccount ? 'me' : 'other';
}

/** evidence needed to change the person (ms of another known face). A design choice, not measured. */
export const SWITCH_AT = 3000;
/** an unknown face counts half: a hand before the face or a turned head can look unknown too (so 6 s) */
const WEIGHT: Partial<Record<Seen, number>> = { other: 1, unknown: 0.5 };

/**
 * Adds up how long someone else has been there. Real readings jump between "known", "unknown" and "no face", so a
 * gap keeps what was collected; only seeing the owner again clears it.
 */
export function evidence(sum: number, seen: Seen, dt: number): number {
  return seen === 'me' ? 0 : Math.min(SWITCH_AT, sum + (WEIGHT[seen] ?? 0) * dt);
}
