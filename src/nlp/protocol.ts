/**
 * Messages between the app (or any socket client) and the sentence server. One JSON object per message:
 * a text frame over WebSocket, or one line over a plain TCP socket (like the lab clients). Documented in
 * server/README.md. Free of imports and of syntax Node cannot strip, like validate.ts.
 */
export const PLACES = ['Clinic', 'Shop', 'Work', 'Home'] as const;
export type PlaceName = (typeof PLACES)[number];
/** which sign alphabet the words were spelt in; no field means 'asl' (English) */
export const ALPHABET_IDS = ['asl', 'arsl'] as const;
export type AlphabetId = (typeof ALPHABET_IDS)[number];
/** Arabic letters (with their marks and presentation forms) and spaces: what an ArSL word is made of */
const ARABIC_WORD = /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF ]+$/;

export const LIMITS = {
  /** bytes in one message */
  maxMessage: 4096,
  maxWords: 12,
  maxWordChars: 30,
  maxAvoid: 3,
  maxAvoidChars: 200,
  maxAttempt: 50,
} as const;

export interface SuggestRequest {
  id: string;
  type: 'suggest';
  words: string[];
  place: PlaceName;
  /** 0 for the first suggestion, +1 for every "try another" */
  attempt: number;
  /** left out = 'asl'. With 'arsl' the words are Arabic and the server skips the English-only checks (see validate.ts) */
  alphabet?: AlphabetId;
  /** sentences already shown, so the server can give a different wording */
  avoid?: string[];
}
export interface PingRequest {
  id: string;
  type: 'ping';
}

/** what the Bluetooth scanner reports (tools/bluetooth/scan.py): who is near and where, never a device address */
export const PRESENCE = {
  /** a user id is a short label from the scanner's config file, never a name or an address */
  userIdPattern: /^[A-Za-z0-9_-]{1,32}$/,
  minRssi: -127,
  maxRssi: 0,
  /** the only fields a presence message may carry: anything else (an address, a name) is refused, not stored */
  fields: ['id', 'type', 'userId', 'place', 'rssi', 'demo', 'gender', 'source'],
  /** a person's profile from the scanner's device list: the app's page colours (blue and green / pink) */
  genders: ['male', 'female'],
} as const;
export type ProfileGender = (typeof PRESENCE.genders)[number];
const isGender = (v: unknown): v is ProfileGender =>
  (PRESENCE.genders as readonly unknown[]).includes(v);
export interface PresenceRequest {
  source?: 'bluetooth';
  id: string;
  type: 'presence';
  /** null = no known person found */
  userId: string | null;
  /** null = no known place found */
  place: PlaceName | null;
  /** signal strength in dBm of the device that gave userId (or the place, when there is no user); null when nothing was found */
  rssi: number | null;
  /** true when the device is simulated (scan.py --fake): the app says so */
  demo: boolean;
  /** the found person's profile from the device list (optional; only with a userId) */
  gender: ProfileGender | null;
}

/** a letter recognised by another program (tools/dollarpy/classify_live.py): the app shows it and the person adds it by pointing */
export const LETTER_MSG = {
  /** who recognised it: a short lowercase label such as 'dollarpy' */
  sourcePattern: /^[a-z][a-z0-9_-]{1,23}$/,
  fields: ['id', 'type', 'letter', 'score', 'source', 'demo'],
} as const;
export interface LetterRequest {
  id: string;
  type: 'letter';
  /** exactly one letter of any script; the app checks it against its alphabet */
  letter: string;
  /** match score 0..1 (for $P: (2 - distance) / 2). Not a probability of being right */
  score: number;
  source: string;
  /** true when the input is simulated (tools/dollarpy/classify_live.py --simulate): the app says so */
  demo: boolean;
}
/**
 * A word the person FINISHED in the app (spelt and confirmed with space / done / the word suggestion, or a picture card).
 * The server looks up a picture and a short explanation and pushes both to the clients that subscribed to 'word'
 * (the Unity AR app, unity/README.md). docs/AR.md
 */
export const WORD_MSG = {
  fields: ['id', 'type', 'word', 'place', 'alphabet', 'source'],
  sources: ['spell', 'card'],
} as const;
export type WordSource = (typeof WORD_MSG.sources)[number];
export interface WordRequest {
  id: string;
  type: 'word';
  word: string;
  place: PlaceName;
  alphabet: AlphabetId;
  source: WordSource;
}
/**
 * A TCP or WebSocket client asks to be sent what is published on a topic. 'word' = finished words (above).
 * Other parts of the plan add their own topic here (the frame bridge: 'frame').
 */
export const TOPICS = ['word', 'frame'] as const;
export type Topic = (typeof TOPICS)[number];
export interface SubscribeRequest {
  id: string;
  type: 'subscribe';
  topic: Topic;
  /** only with topic 'frame': the face worker asks for the frames meant for it */
  consumer?: 'face';
}
/**
 * A body or object action recognised by another program (Phase IV: tools/dollarpy for the body, the card tracker for objects).
 * Like a letter it is only OFFERED to the app, which maps a few known names to a function with feedback and a repeat guard.
 */
export const ACTION_MSG = {
  kinds: ['skeleton', 'object'] as const,
  /** a short lowercase name such as 'wave' */
  namePattern: /^[a-z][a-z0-9_]{1,23}$/,
  fields: ['id', 'type', 'kind', 'name', 'score', 'source', 'demo'],
} as const;
export type ActionKind = (typeof ACTION_MSG.kinds)[number];
export interface ActionRequest {
  id: string;
  type: 'action';
  kind: ActionKind;
  name: string;
  /** match score 0..1, not a probability of being right */
  score: number;
  source: string;
  demo: boolean;
}
/**
 * A gaze estimate from another program (Phase IV, tools/gaze/run_gaze.py): where on the screen the eyes are, as parts of the
 * screen (0..1; a little outside is allowed, that is "looking away"). Only passed on to the apps, never stored.
 */
export const GAZE_MSG = {
  fields: ['id', 'type', 'x', 'y', 'source', 'demo'],
  /** estimates further outside than this are refused (a broken number, not a look) */
  range: [-1, 2] as const,
} as const;
export interface GazeRequest {
  id: string;
  type: 'gaze';
  x: number;
  y: number;
  source: string;
  demo: boolean;
}
// Face observations are scoped to a single consenting tab. They never overwrite Bluetooth context.
export const EXPRESSIONS = [
  'neutral',
  'happy',
  'sad',
  'angry',
  'surprise',
  'fear',
  'disgust',
] as const;
export type Expression = (typeof EXPRESSIONS)[number];
export const FACE_STATUS = [
  'ready',
  'noFace',
  'multiple',
  'first',
  'second',
  'enrolled',
  'forgotten',
  'failed',
] as const;
export type FaceStatus = (typeof FACE_STATUS)[number];
export type FacePush =
  | { type: 'faceStatus'; status: FaceStatus }
  | { type: 'presence'; source: 'face'; userId: string | null; demo: false }
  | { type: 'emotion'; label: Expression; confidence: number; t: number };
export type FaceRequest = FacePush & { id: string };
export type ClientMessage =
  | SuggestRequest
  | PingRequest
  | SubscribeRequest
  | PresenceRequest
  | LetterRequest
  | WordRequest
  | ActionRequest
  | GazeRequest
  | FaceRequest;

/** Shared check at both ends. Construct fresh objects so no other fields can be relayed. */
export function parseFacePush(value: unknown): FacePush | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const { type, source, userId, demo, label, confidence, t } = o;
  if (
    type === 'faceStatus' &&
    Object.keys(o).length === 2 &&
    FACE_STATUS.includes(o.status as FaceStatus)
  )
    return { type, status: o.status as FaceStatus };
  if (Object.keys(o).length !== 4) return null;
  if (
    type === 'presence' &&
    source === 'face' &&
    demo === false &&
    (userId === null || (typeof userId === 'string' && PRESENCE.userIdPattern.test(userId)))
  ) {
    return { type, source, userId, demo };
  }
  if (
    type === 'emotion' &&
    EXPRESSIONS.includes(label as Expression) &&
    typeof confidence === 'number' &&
    confidence >= 0 &&
    confidence <= 1 &&
    typeof t === 'number' &&
    Number.isSafeInteger(t) &&
    t >= 0
  ) {
    return { type, label: label as Expression, confidence, t };
  }
  return null;
}

export type Source = 'llm' | 'offline';

export interface SuggestOk {
  id: string;
  ok: true;
  type: 'suggest';
  sentence: string;
  source: Source;
  /** why the offline sentence was used instead of the language model, when it was */
  note?: string;
}
export interface PongOk {
  id: string;
  ok: true;
  type: 'pong';
}
export interface PresenceOk {
  id: string;
  ok: true;
  type: 'presence';
}
export interface LetterOk {
  id: string;
  ok: true;
  type: 'letter';
}
export interface ActionOk {
  id: string;
  ok: true;
  type: 'action';
}
export interface Failure {
  id: string;
  ok: false;
  error: 'bad_request' | 'too_large' | 'rate_limited' | 'server_error';
  message: string;
}
export interface WordOk {
  id: string;
  ok: true;
  type: 'word';
  /** how many subscribers it is sent to (0 = no AR app is listening) */
  subscribers: number;
}
export interface SubscribeOk {
  id: string;
  ok: true;
  type: 'subscribe';
  topic: Topic;
}

/** What the server found about a word. Every field is checked before it is pushed (server/wordInfo.ts). */
export interface WordInfo {
  /** the article or dictionary headword */
  title: string;
  /** one or two plain sentences */
  explanation: string;
  /** https picture on upload.wikimedia.org, or null */
  imageUrl: string | null;
  /** the page the explanation comes from, shown as its source */
  pageUrl: string | null;
  provider: 'wikipedia' | 'dictionary';
}
/** pushed to every subscriber of 'word' (no id: nobody asked for this one) */
export interface WordPush {
  type: 'word';
  word: string;
  place: PlaceName;
  alphabet: AlphabetId;
  source: WordSource;
  /** null = nothing found, the lookup is switched off (WORD_INFO=off) or the internet was not reachable */
  info: WordInfo | null;
  /** why info is null, in plain words, for the AR app to show */
  note: string | null;
}
export interface GazeOk {
  id: string;
  ok: true;
  type: 'gaze';
}
export type ServerMessage =
  | { id: string; ok: true; type: 'subscribe' | 'emotion' | 'faceStatus' }
  | SuggestOk
  | PongOk
  | PresenceOk
  | LetterOk
  | WordOk
  | SubscribeOk
  | ActionOk
  | GazeOk
  | Failure;

/** pushed by the server to every connected app (no id: nobody asked for it) when the Bluetooth presence changes */
export interface ContextPush {
  type: 'context';
  userId: string | null;
  place: PlaceName | null;
  demo: boolean;
  /** the found person's profile from the scanner's device list, or null */
  gender: ProfileGender | null;
}

/** strict check of a pushed message, in the browser: anything that does not fit is ignored */
export function parseContextPush(text: string): ContextPush | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || (raw as { type?: unknown }).type !== 'context')
    return null;
  const o = raw as Record<string, unknown>;
  const userId = o.userId ?? null;
  const place = o.place ?? null;
  if (userId !== null && (typeof userId !== 'string' || !PRESENCE.userIdPattern.test(userId)))
    return null;
  if (place !== null && !PLACES.includes(place as PlaceName)) return null;
  return {
    type: 'context',
    userId: userId as string | null,
    place: place as PlaceName | null,
    demo: o.demo === true,
    // anything that is not one of the two known values is dropped, never guessed
    gender: userId !== null && isGender(o.gender) ? o.gender : null,
  };
}

/** pushed to the apps when another program recognised a letter (not stored: a late app does not get an old letter) */
export interface LetterPush {
  type: 'letter';
  letter: string;
  score: number;
  source: string;
  demo: boolean;
}

export function parseLetterPush(text: string): LetterPush | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || (raw as { type?: unknown }).type !== 'letter') return null;
  const o = raw as Record<string, unknown>;
  const p = parseLetter({ ...o, id: 'x' }, 'x');
  return p.ok && p.msg.type === 'letter'
    ? {
        type: 'letter',
        letter: p.msg.letter,
        score: p.msg.score,
        source: p.msg.source,
        demo: p.msg.demo,
      }
    : null;
}

/** pushed to the apps when another program recognised an action (not stored) */
export interface ActionPush {
  type: 'action';
  kind: ActionKind;
  name: string;
  score: number;
  source: string;
  demo: boolean;
}

export function parseActionPush(text: string): ActionPush | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || (raw as { type?: unknown }).type !== 'action') return null;
  const p = parseAction({ ...(raw as Record<string, unknown>), id: 'x' }, 'x');
  return p.ok && p.msg.type === 'action'
    ? {
        type: 'action',
        kind: p.msg.kind,
        name: p.msg.name,
        score: p.msg.score,
        source: p.msg.source,
        demo: p.msg.demo,
      }
    : null;
}

/** pushed to the apps: a gaze estimate from another program (not stored) */
export interface GazePush {
  type: 'gaze';
  x: number;
  y: number;
  source: string;
  demo: boolean;
}

export function parseGazePush(text: string): GazePush | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || (raw as { type?: unknown }).type !== 'gaze') return null;
  const p = parseGaze({ ...(raw as Record<string, unknown>), id: 'x' }, 'x');
  return p.ok && p.msg.type === 'gaze'
    ? { type: 'gaze', x: p.msg.x, y: p.msg.y, source: p.msg.source, demo: p.msg.demo }
    : null;
}

export type Parsed = { ok: true; msg: ClientMessage } | { ok: false; id: string; message: string };

/** strict parsing of untrusted input: anything that does not fit is refused with a plain reason */
export function parseRequest(text: string): Parsed {
  if (text.length > LIMITS.maxMessage) return { ok: false, id: '', message: 'message too large' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, id: '', message: 'not valid JSON' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { ok: false, id: '', message: 'expected a JSON object' };
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id.length <= 64 ? o.id : '';
  if (!id) return { ok: false, id: '', message: "'id' must be a string of at most 64 characters" };
  if (o.type === 'subscribe') {
    if (!TOPICS.includes(o.topic as Topic))
      return { ok: false, id, message: `'topic' must be one of ${TOPICS.join(', ')}` };
    if (o.topic === 'word') {
      if (Object.keys(o).length !== 3) return { ok: false, id, message: 'invalid word subscription' };
      return { ok: true, msg: { id, type: 'subscribe', topic: 'word' } };
    }
    if (
      (o.consumer !== undefined && o.consumer !== 'face') ||
      Object.keys(o).length !== (o.consumer ? 4 : 3)
    )
      return { ok: false, id, message: 'invalid frame subscription' };
    return {
      ok: true,
      msg: {
        type: 'subscribe',
        id,
        topic: 'frame',
        ...(o.consumer === 'face' ? { consumer: o.consumer } : {}),
      },
    };
  }
  if (o.type === 'ping') return { ok: true, msg: { id, type: 'ping' } };
  if (
    o.type === 'emotion' ||
    o.type === 'faceStatus' ||
    (o.type === 'presence' && o.source === 'face')
  ) {
    const fields = { ...o };
    delete fields.id;
    const push = parseFacePush(fields);
    return push
      ? { ok: true, msg: { id, ...push } }
      : { ok: false, id, message: 'invalid face observation' };
  }
  if (o.type === 'presence') return parsePresence(o, id);
  if (o.type === 'letter') return parseLetter(o, id);
  if (o.type === 'word') return parseWord(o, id);
  if (o.type === 'action') return parseAction(o, id);
  if (o.type === 'gaze') return parseGaze(o, id);
  if (o.type !== 'suggest')
    return {
      ok: false,
      id,
      message:
        "'type' must be 'suggest', 'presence', 'emotion', 'faceStatus', 'letter', 'word', 'action', 'gaze', 'subscribe', 'ping', 'content_list', 'content_put' or 'content_delete'",
    };
  const words = o.words;
  if (!Array.isArray(words) || words.length < 1 || words.length > LIMITS.maxWords)
    return { ok: false, id, message: `'words' must be 1 to ${LIMITS.maxWords} words` };
  if (o.alphabet !== undefined && !ALPHABET_IDS.includes(o.alphabet as AlphabetId))
    return { ok: false, id, message: `'alphabet' must be one of ${ALPHABET_IDS.join(', ')}` };
  const alphabet: AlphabetId = (o.alphabet as AlphabetId | undefined) ?? 'asl';
  for (const w of words) {
    if (
      typeof w !== 'string' ||
      w.length > LIMITS.maxWordChars ||
      !(alphabet === 'arsl' ? ARABIC_WORD : /^[A-Za-z][A-Za-z' ]*$/).test(w.trim())
    )
      return {
        ok: false,
        id,
        message:
          alphabet === 'arsl'
            ? 'each word must be Arabic letters only (spaces allowed)'
            : 'each word must be letters only (spaces and apostrophes allowed)',
      };
  }
  if (!PLACES.includes(o.place as PlaceName))
    return { ok: false, id, message: `'place' must be one of ${PLACES.join(', ')}` };
  const attempt = o.attempt === undefined ? 0 : o.attempt;
  if (
    !Number.isInteger(attempt) ||
    (attempt as number) < 0 ||
    (attempt as number) > LIMITS.maxAttempt
  )
    return {
      ok: false,
      id,
      message: "'attempt' must be a whole number from 0 to " + LIMITS.maxAttempt,
    };
  let avoid: string[] | undefined;
  if (o.avoid !== undefined) {
    if (
      !Array.isArray(o.avoid) ||
      o.avoid.length > LIMITS.maxAvoid ||
      o.avoid.some((a) => typeof a !== 'string' || a.length > LIMITS.maxAvoidChars)
    )
      return { ok: false, id, message: `'avoid' must be at most ${LIMITS.maxAvoid} short strings` };
    avoid = o.avoid as string[];
  }
  return {
    ok: true,
    msg: {
      id,
      type: 'suggest',
      words: (words as string[]).map((w) => w.trim()),
      place: o.place as PlaceName,
      attempt: attempt as number,
      ...(alphabet === 'arsl' ? { alphabet } : {}),
      ...(avoid ? { avoid } : {}),
    },
  };
}

function parsePresence(o: Record<string, unknown>, id: string): Parsed {
  const bad = (message: string): Parsed => ({ ok: false, id, message });
  if (o.source !== undefined && o.source !== 'bluetooth') return bad('unknown presence source');
  // a closed list of fields: a device address or name must not slip into the server's memory or logs
  const extra = Object.keys(o).find((k) => !(PRESENCE.fields as readonly string[]).includes(k));
  if (extra !== undefined)
    return bad(
      `unknown field '${extra.slice(0, 20)}' (device addresses and names must not be sent)`,
    );
  const userId = o.userId ?? null;
  if (userId !== null && (typeof userId !== 'string' || !PRESENCE.userIdPattern.test(userId)))
    return bad("'userId' must be null or 1 to 32 letters, digits, '-' or '_'");
  const place = o.place ?? null;
  if (place !== null && !PLACES.includes(place as PlaceName))
    return bad(`'place' must be null or one of ${PLACES.join(', ')}`);
  const rssi = o.rssi ?? null;
  if (userId === null && place === null) {
    if (rssi !== null) return bad("'rssi' must be null when nothing was found");
  } else if (
    !Number.isInteger(rssi) ||
    (rssi as number) < PRESENCE.minRssi ||
    (rssi as number) > PRESENCE.maxRssi
  )
    return bad(
      `'rssi' must be a whole number of dBm from ${PRESENCE.minRssi} to ${PRESENCE.maxRssi}`,
    );
  if (o.demo !== undefined && typeof o.demo !== 'boolean')
    return bad("'demo' must be true or false");
  const gender = o.gender ?? null;
  if (gender !== null && !isGender(gender))
    return bad(`'gender' must be null or one of ${PRESENCE.genders.join(', ')}`);
  if (gender !== null && userId === null) return bad("'gender' needs a 'userId'");
  return {
    ok: true,
    msg: {
      id,
      type: 'presence',
      ...(o.source === 'bluetooth' ? { source: o.source } : {}),
      userId: userId as string | null,
      place: place as PlaceName | null,
      rssi: rssi as number | null,
      demo: o.demo === true,
      gender,
    },
  };
}

function parseLetter(o: Record<string, unknown>, id: string): Parsed {
  const bad = (message: string): Parsed => ({ ok: false, id, message });
  const extra = Object.keys(o).find((k) => !(LETTER_MSG.fields as readonly string[]).includes(k));
  if (extra !== undefined) return bad(`unknown field '${extra.slice(0, 20)}'`);
  const letter = o.letter;
  if (typeof letter !== 'string' || [...letter].length !== 1 || !/^\p{L}$/u.test(letter))
    return bad("'letter' must be exactly one letter");
  const score = o.score;
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 1)
    return bad("'score' must be a number from 0 to 1");
  const source = o.source;
  if (typeof source !== 'string' || !LETTER_MSG.sourcePattern.test(source))
    return bad("'source' must be a short lowercase label such as 'dollarpy'");
  if (o.demo !== undefined && typeof o.demo !== 'boolean')
    return bad("'demo' must be true or false");
  return { ok: true, msg: { id, type: 'letter', letter, score, source, demo: o.demo === true } };
}

function parseWord(o: Record<string, unknown>, id: string): Parsed {
  const bad = (message: string): Parsed => ({ ok: false, id, message });
  const extra = Object.keys(o).find((k) => !(WORD_MSG.fields as readonly string[]).includes(k));
  if (extra !== undefined) return bad(`unknown field '${extra.slice(0, 20)}'`);
  if (o.alphabet !== undefined && !ALPHABET_IDS.includes(o.alphabet as AlphabetId))
    return bad(`'alphabet' must be one of ${ALPHABET_IDS.join(', ')}`);
  const alphabet: AlphabetId = (o.alphabet as AlphabetId | undefined) ?? 'asl';
  const w = typeof o.word === 'string' ? o.word.trim() : '';
  if (
    !w ||
    w.length > LIMITS.maxWordChars ||
    !(alphabet === 'arsl' ? ARABIC_WORD : /^[A-Za-z][A-Za-z' ]*$/).test(w)
  )
    return bad(
      alphabet === 'arsl'
        ? "'word' must be Arabic letters only (at most 30)"
        : "'word' must be letters only (at most 30)",
    );
  if (!PLACES.includes(o.place as PlaceName))
    return bad(`'place' must be one of ${PLACES.join(', ')}`);
  const source = o.source ?? 'spell';
  if (!(WORD_MSG.sources as readonly unknown[]).includes(source))
    return bad(`'source' must be one of ${WORD_MSG.sources.join(', ')}`);
  return {
    ok: true,
    msg: {
      id,
      type: 'word',
      word: w,
      place: o.place as PlaceName,
      alphabet,
      source: source as WordSource,
    },
  };
}

function parseGaze(o: Record<string, unknown>, id: string): Parsed {
  const bad = (message: string): Parsed => ({ ok: false, id, message });
  const extra = Object.keys(o).find((k) => !(GAZE_MSG.fields as readonly string[]).includes(k));
  if (extra !== undefined) return bad(`unknown field '${extra.slice(0, 20)}'`);
  const [lo, hi] = GAZE_MSG.range;
  for (const k of ['x', 'y'] as const) {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi)
      return bad(`'${k}' must be a number from ${lo} to ${hi} (parts of the screen)`);
  }
  const source = o.source;
  if (typeof source !== 'string' || !LETTER_MSG.sourcePattern.test(source))
    return bad("'source' must be a short lowercase label such as 'run_gaze'");
  if (o.demo !== undefined && typeof o.demo !== 'boolean') return bad("'demo' must be true or false");
  return { ok: true, msg: { id, type: 'gaze', x: o.x as number, y: o.y as number, source, demo: o.demo === true } };
}

function parseAction(o: Record<string, unknown>, id: string): Parsed {
  const bad = (message: string): Parsed => ({ ok: false, id, message });
  const extra = Object.keys(o).find((k) => !(ACTION_MSG.fields as readonly string[]).includes(k));
  if (extra !== undefined) return bad(`unknown field '${extra.slice(0, 20)}'`);
  const kind = o.kind;
  if (!ACTION_MSG.kinds.includes(kind as ActionKind))
    return bad(`'kind' must be one of ${ACTION_MSG.kinds.join(', ')}`);
  const name = o.name;
  if (typeof name !== 'string' || !ACTION_MSG.namePattern.test(name))
    return bad("'name' must be a short lowercase name such as 'wave'");
  const score = o.score;
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 1)
    return bad("'score' must be a number from 0 to 1");
  const source = o.source;
  if (typeof source !== 'string' || !LETTER_MSG.sourcePattern.test(source))
    return bad("'source' must be a short lowercase label such as 'dollarpy'");
  if (o.demo !== undefined && typeof o.demo !== 'boolean') return bad("'demo' must be true or false");
  return {
    ok: true,
    msg: { id, type: 'action', kind: kind as ActionKind, name, score, source, demo: o.demo === true },
  };
}
