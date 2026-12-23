import type { FaceOptions } from '../nlp/frames';
import type { Expression, FacePush, FaceStatus } from '../nlp/protocol';

type Prompt = 'enroll' | 'forget';
export type FaceChoice =
  'identify' | 'expressions' | 'indicator' | 'offers' | Prompt | 'agree' | 'cancel';
type Calm = {
  phase: 'idle' | 'offer' | 'active' | 'dismissed';
  last: number | null;
  since: number | null;
  recovered: number | null;
  miss: number | null;
};
export type FaceState = {
  options: FaceOptions;
  prompt: Prompt | null;
  status: FaceStatus | 'offline' | null;
  candidate: string | null;
  confirmed: string | null;
  rejected: string | null;
  guess: Expression | null;
  showGuess: boolean;
  offers: boolean;
  calm: Calm;
};
const idle: Calm = { phase: 'idle', last: null, since: null, recovered: null, miss: null };
export const FACE_OFF: FaceState = {
  options: { identify: false, expressions: false, action: 'watch' },
  prompt: null,
  status: null,
  candidate: null,
  confirmed: null,
  rejected: null,
  guess: null,
  showGuess: true,
  offers: false,
  calm: idle,
};

export function configure(f: FaceState, choice: FaceChoice): FaceState {
  if (choice === 'cancel') {
    if (f.options.action === 'watch') return f.prompt ? { ...f, prompt: null } : f;
    return {
      ...f,
      options: { ...f.options, action: 'watch' },
      prompt: null,
      status: null,
      candidate: null,
    };
  }
  if (f.options.action !== 'watch') return f;
  if (choice === 'agree') {
    if (!f.prompt) return f;
    return {
      ...f,
      options: { ...f.options, action: f.prompt },
      prompt: null,
      status: null,
      candidate: null,
      guess: null,
      calm: idle,
    };
  }
  if (f.prompt) return f;
  switch (choice) {
    case 'enroll':
    case 'forget':
      return { ...f, prompt: choice };
    case 'identify':
      return {
        ...f,
        options: { ...f.options, identify: !f.options.identify },
        candidate: null,
        confirmed: null,
        rejected: null,
        status: null,
      };
    case 'expressions':
      return {
        ...f,
        options: { ...f.options, expressions: !f.options.expressions },
        guess: null,
        offers: false,
        calm: idle,
        status: null,
      };
    case 'indicator':
      return { ...f, showGuess: !f.showGuess };
    case 'offers':
      return f.options.expressions ? { ...f, offers: !f.offers, calm: idle } : f;
  }
}

/** Accounts: recognition always on, expressions and calm offers on with them. Unchanged = the same object (no reconnect). */
export function watchFace(f: FaceState, expressions: boolean): FaceState {
  if (f.options.identify && f.options.expressions === expressions && f.offers === expressions)
    return f;
  const base = f.options.identify ? f : configure(f, 'identify');
  return {
    ...base,
    options: { ...base.options, expressions },
    offers: expressions,
    guess: null,
    calm: idle,
  };
}

export function miss(f: FaceState, now: number): FaceState {
  return f.offers ? { ...f, calm: { ...f.calm, miss: now } } : f;
}

export function respond(f: FaceState, accept: boolean): FaceState {
  const phase = f.calm.phase;
  if (phase !== 'offer' && !(phase === 'active' && !accept)) return f;
  return { ...f, calm: { ...f.calm, phase: accept ? 'active' : 'dismissed', miss: null } };
}

function estimate(c: Calm, label: Expression, now: number, holding: boolean): Calm {
  if (c.last !== null && (now - c.last > 2500 || now <= c.last)) c = { ...idle, phase: c.phase };
  const next = { ...c, last: now };
  if (['angry', 'sad', 'fear'].includes(label)) {
    next.recovered = null;
    next.since ??= now;
    if (
      c.phase === 'idle' &&
      !holding &&
      now - next.since >= 6000 &&
      c.miss !== null &&
      c.miss >= next.since &&
      c.miss <= now &&
      now - c.miss <= 8000
    )
      next.phase = 'offer';
  } else {
    next.since = null;
    next.miss = null;
    next.recovered ??= now;
    if (now - next.recovered >= 8000 && !holding) return idle;
  }
  return next;
}

export function unavailable(f: FaceState): FaceState {
  return {
    ...configure(f, 'cancel'),
    candidate: null,
    guess: null,
    status: 'offline',
    calm: { ...idle, phase: f.calm.phase === 'active' ? 'active' : 'idle' },
  };
}

export function receive(
  f: FaceState,
  p: FacePush,
  now: number,
  spelling: boolean,
  holding: boolean,
): FaceState {
  const { identify, expressions, action } = f.options;
  if (action === 'watch' && !identify && !expressions) return f;
  if (p.type === 'presence') {
    if (!identify && action !== 'enroll') return f;
    const candidate = p.userId === f.rejected ? null : p.userId;
    return {
      ...f,
      candidate,
      status: 'ready',
      ...(candidate !== f.candidate ? { guess: null, calm: { ...idle, phase: f.calm.phase } } : {}),
    };
  }
  if (p.type === 'emotion') {
    if (
      !expressions ||
      action !== 'watch' ||
      p.confidence < 0.55 ||
      Math.abs(now - p.t) > 2500 ||
      (f.calm.last !== null && p.t <= f.calm.last)
    )
      return f;
    return {
      ...f,
      status: 'ready',
      guess: p.label,
      calm: f.offers && spelling ? estimate(f.calm, p.label, p.t, holding) : idle,
    };
  }
  const status = p.status;
  if (status === 'forgotten') return action === 'forget' ? { ...FACE_OFF, status } : f;
  if (status === 'enrolled')
    return action === 'enroll'
      ? {
          ...f,
          status,
          options: { ...f.options, identify: true, action: 'watch' },
          rejected: null,
          confirmed: null,
        }
      : f;
  if (status === 'failed') return { ...unavailable(f), status };
  if (status === 'noFace' || status === 'multiple')
    return { ...f, status, candidate: null, guess: null, calm: { ...idle, phase: f.calm.phase } };
  return { ...f, status, guess: null };
}
