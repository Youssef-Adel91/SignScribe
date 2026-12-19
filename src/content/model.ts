/**
 * Content by context (Phase IV, rubric row "CRUD Content based on the Context").
 *
 * Every place has a built-in word list (read only, src/data/contexts.json). On top of it each user has their own
 * changes per place: words they added, built-in words they hid, and an order. This file holds the rules only:
 * no imports with code, no DOM, no Node, so the browser app and the server (node --experimental-strip-types) both
 * use exactly the same validation. Documented in docs/CONTENT.md.
 */
import type { PlaceName } from '../nlp/protocol';

export const CONTENT_PLACES = ['Clinic', 'Shop', 'Work', 'Home'] as const;
/** icons a word may use (a subset of src/ui/iconData.ts; tests/content.test.ts checks they all exist) */
export const CONTENT_ICONS = [
  'doc',
  'cross',
  'bolt',
  'clip',
  'drop',
  'help',
  'heart',
  'bag',
  'move',
  'briefcase',
  'home',
  'hand',
  'speaker',
  'sun',
  'shield',
  'sparkle',
  'warn',
  'check',
] as const;
export type ContentIcon = (typeof CONTENT_ICONS)[number];

export const CONTENT_LIMITS = {
  minChars: 1,
  maxChars: 24,
  /** user words per place */
  maxItemsPerPlace: 40,
  maxUsers: 200,
} as const;

/** a user id is the same short label the Bluetooth scanner uses, or 'guest' when nobody is recognised */
export const USER_ID = /^[A-Za-z0-9_-]{1,32}$/;
export const GUEST = 'guest';
/** letters (any script, with marks), spaces, apostrophe and hyphen: what a word on a card or chip may be */
const SAFE_WORD = /^[\p{L}\p{M}][\p{L}\p{M}' -]*$/u;
const ITEM_ID = /^u[a-z0-9]{1,23}$/;

export interface ContentItem {
  /** 'u' + base36; built-in words have no id, they are named by their word */
  id: string;
  word: string;
  icon: ContentIcon;
}
export interface PlaceContent {
  added: ContentItem[];
  /** built-in words this user does not want to see (lower case) */
  hidden: string[];
  /** display order: ids of added items and lower-case built-in words; anything not listed goes at the end */
  order: string[];
}
export type UserContent = Record<PlaceName, PlaceContent>;

export interface BuiltinWord {
  word: string;
  icon: string;
}
/** one entry of the list a screen shows */
export interface ShownWord {
  key: string;
  word: string;
  icon: string;
  builtin: boolean;
  hidden: boolean;
}

export type ContentOp =
  | { op: 'add'; place: PlaceName; item: ContentItem }
  | { op: 'update'; place: PlaceName; item: ContentItem }
  | { op: 'delete'; place: PlaceName; id: string }
  | { op: 'hide'; place: PlaceName; word: string; hidden: boolean }
  | { op: 'move'; place: PlaceName; key: string; to: number };

export const emptyPlace = (): PlaceContent => ({ added: [], hidden: [], order: [] });
export const emptyContent = (): UserContent => ({
  Clinic: emptyPlace(),
  Shop: emptyPlace(),
  Work: emptyPlace(),
  Home: emptyPlace(),
});

export const isPlace = (v: unknown): v is PlaceName =>
  (CONTENT_PLACES as readonly unknown[]).includes(v);
export const isIcon = (v: unknown): v is ContentIcon =>
  (CONTENT_ICONS as readonly unknown[]).includes(v);

/** trims and joins inner spaces; the checks are done on this form */
export const cleanWord = (w: string): string => w.trim().replace(/\s+/g, ' ');

/** null = fine; otherwise a short reason a person can read */
export function checkWord(word: unknown): string | null {
  if (typeof word !== 'string') return 'the word must be text';
  const w = cleanWord(word);
  if (w.length < CONTENT_LIMITS.minChars) return 'the word is empty';
  if ([...w].length > CONTENT_LIMITS.maxChars)
    return `the word is longer than ${CONTENT_LIMITS.maxChars} letters`;
  if (!SAFE_WORD.test(w)) return 'only letters, spaces, apostrophes and hyphens are allowed';
  return null;
}

export const newItemId = (now = Date.now(), rand = Math.random()): string =>
  `u${now.toString(36)}${Math.floor(rand * 1296).toString(36)}`.slice(0, 24);

export function checkItem(item: unknown): string | null {
  if (!item || typeof item !== 'object') return 'item must be an object';
  const o = item as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ITEM_ID.test(o.id)) return "'id' is not a valid item id";
  if (!isIcon(o.icon)) return `'icon' must be one of ${CONTENT_ICONS.join(', ')}`;
  return checkWord(o.word);
}

const lc = (s: string) => cleanWord(s).toLocaleLowerCase();

/** every word already in the place for this user (built-ins that are not hidden count too) */
function takenWords(builtins: readonly BuiltinWord[], pc: PlaceContent, exceptId?: string) {
  const s = new Set<string>();
  for (const b of builtins) s.add(lc(b.word));
  for (const a of pc.added) if (a.id !== exceptId) s.add(lc(a.word));
  return s;
}

export type ApplyResult = { ok: true; content: UserContent } | { ok: false; message: string };

/**
 * Applies one change and returns a NEW object (the input is never changed, so undo is "keep the old one").
 * `builtins` is the read-only list for each place.
 */
export function applyOp(
  content: UserContent,
  op: ContentOp,
  builtins: Record<PlaceName, readonly BuiltinWord[]>,
): ApplyResult {
  if (!isPlace(op.place)) return { ok: false, message: 'unknown place' };
  const pc = content[op.place] ?? emptyPlace();
  const base = builtins[op.place] ?? [];
  const put = (next: PlaceContent): ApplyResult => ({
    ok: true,
    content: { ...content, [op.place]: next },
  });
  switch (op.op) {
    case 'add': {
      const bad = checkItem(op.item);
      if (bad) return { ok: false, message: bad };
      if (pc.added.some((a) => a.id === op.item.id))
        return { ok: false, message: 'this item already exists' };
      if (pc.added.length >= CONTENT_LIMITS.maxItemsPerPlace)
        return { ok: false, message: `at most ${CONTENT_LIMITS.maxItemsPerPlace} words per place` };
      if (takenWords(base, pc).has(lc(op.item.word)))
        return { ok: false, message: `"${cleanWord(op.item.word)}" is already in ${op.place}` };
      const item = { ...op.item, word: cleanWord(op.item.word) };
      return put({ ...pc, added: [...pc.added, item] });
    }
    case 'update': {
      const bad = checkItem(op.item);
      if (bad) return { ok: false, message: bad };
      if (!pc.added.some((a) => a.id === op.item.id))
        return {
          ok: false,
          message: 'no such word (built-in words cannot be changed, only hidden)',
        };
      if (takenWords(base, pc, op.item.id).has(lc(op.item.word)))
        return { ok: false, message: `"${cleanWord(op.item.word)}" is already in ${op.place}` };
      const item = { ...op.item, word: cleanWord(op.item.word) };
      return put({ ...pc, added: pc.added.map((a) => (a.id === item.id ? item : a)) });
    }
    case 'delete': {
      if (!pc.added.some((a) => a.id === op.id))
        return {
          ok: false,
          message: 'no such word (built-in words cannot be deleted, only hidden)',
        };
      return put({
        ...pc,
        added: pc.added.filter((a) => a.id !== op.id),
        order: pc.order.filter((k) => k !== op.id),
      });
    }
    case 'hide': {
      const w = lc(op.word);
      if (!base.some((b) => lc(b.word) === w))
        return { ok: false, message: 'only built-in words can be hidden' };
      const hidden = pc.hidden.filter((h) => h !== w);
      return put({ ...pc, hidden: op.hidden ? [...hidden, w] : hidden });
    }
    case 'move': {
      const keys = shownWords(base, pc, true).map((s) => s.key);
      const from = keys.indexOf(op.key);
      if (from < 0) return { ok: false, message: 'no such word' };
      if (!Number.isInteger(op.to)) return { ok: false, message: "'to' must be a whole number" };
      const to = Math.max(0, Math.min(keys.length - 1, op.to));
      keys.splice(from, 1);
      keys.splice(to, 0, op.key);
      return put({ ...pc, order: keys });
    }
  }
}

/**
 * The words a screen shows for a place: built-ins plus this user's words, in this user's order. Hidden built-ins are
 * left out unless `withHidden` (the editor shows them greyed so they can be shown again).
 */
export function shownWords(
  builtins: readonly BuiltinWord[],
  pc: PlaceContent | undefined,
  withHidden = false,
): ShownWord[] {
  const p = pc ?? emptyPlace();
  const hidden = new Set(p.hidden);
  const all: ShownWord[] = [
    ...builtins.map((b) => ({
      key: lc(b.word),
      word: b.word,
      icon: b.icon,
      builtin: true,
      hidden: hidden.has(lc(b.word)),
    })),
    ...p.added.map((a) => ({
      key: a.id,
      word: a.word,
      icon: a.icon,
      builtin: false,
      hidden: false,
    })),
  ];
  const rank = new Map(p.order.map((k, i) => [k, i]));
  const ordered = all
    .map((s, i) => ({ s, r: rank.has(s.key) ? rank.get(s.key)! : p.order.length + i }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.s);
  return withHidden ? ordered : ordered.filter((s) => !s.hidden);
}

/** strict reading of stored or received content: anything that does not fit is dropped, never guessed */
export function parseContent(raw: unknown): UserContent {
  const out = emptyContent();
  if (!raw || typeof raw !== 'object') return out;
  const o = raw as Record<string, unknown>;
  for (const place of CONTENT_PLACES) {
    const p = o[place] as Record<string, unknown> | undefined;
    if (!p || typeof p !== 'object') continue;
    const seen = new Set<string>();
    const added: ContentItem[] = [];
    for (const it of Array.isArray(p.added) ? p.added : []) {
      if (checkItem(it) !== null) continue;
      const item = it as ContentItem;
      const w = lc(item.word);
      if (seen.has(w) || added.length >= CONTENT_LIMITS.maxItemsPerPlace) continue;
      seen.add(w);
      added.push({ id: item.id, word: cleanWord(item.word), icon: item.icon });
    }
    const strs = (v: unknown) =>
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === 'string' && x.length <= 40).slice(0, 200)
        : [];
    out[place] = { added, hidden: strs(p.hidden).map(lc), order: strs(p.order) };
  }
  return out;
}

/* ---------- socket messages (server/README.md): content_list, content_put, content_delete ---------- */

export const CONTENT_MSG_TYPES = ['content_list', 'content_put', 'content_delete'] as const;
export type ContentMsgType = (typeof CONTENT_MSG_TYPES)[number];
export interface ContentRequest {
  id: string;
  type: ContentMsgType;
  userId: string;
  /** for put / delete: the change; for list: null */
  op: ContentOp | null;
}
/** the answer to every content message: the user's whole content after the change, so a client simply replaces its copy */
export interface ContentOk {
  id: string;
  ok: true;
  type: 'content';
  userId: string;
  content: UserContent;
}
const CONTENT_FIELDS: Record<ContentMsgType, readonly string[]> = {
  content_list: ['id', 'type', 'userId'],
  content_put: ['id', 'type', 'userId', 'place', 'item', 'hide', 'move'],
  content_delete: ['id', 'type', 'userId', 'place', 'itemId'],
};

export type ContentParsed =
  { ok: true; msg: ContentRequest } | { ok: false; id: string; message: string };

/** strict parsing of an untrusted content message (already JSON-decoded, id already checked) */
export function parseContentRequest(o: Record<string, unknown>, id: string): ContentParsed {
  const bad = (message: string): ContentParsed => ({ ok: false, id, message });
  const type = o.type as ContentMsgType;
  if (!(CONTENT_MSG_TYPES as readonly unknown[]).includes(type))
    return bad('not a content message');
  const extra = Object.keys(o).find((k) => !CONTENT_FIELDS[type].includes(k));
  if (extra !== undefined) return bad(`unknown field '${extra.slice(0, 20)}'`);
  const userId = o.userId;
  if (typeof userId !== 'string' || !USER_ID.test(userId))
    return bad("'userId' must be 1 to 32 letters, digits, '-' or '_'");
  if (type === 'content_list') return { ok: true, msg: { id, type, userId, op: null } };
  const place = o.place;
  if (!isPlace(place)) return bad(`'place' must be one of ${CONTENT_PLACES.join(', ')}`);
  if (type === 'content_delete') {
    if (typeof o.itemId !== 'string' || !ITEM_ID.test(o.itemId))
      return bad("'itemId' is not a valid item id");
    return { ok: true, msg: { id, type, userId, op: { op: 'delete', place, id: o.itemId } } };
  }
  const given = ['item', 'hide', 'move'].filter((k) => o[k] !== undefined);
  if (given.length !== 1) return bad("content_put needs exactly one of 'item', 'hide' or 'move'");
  if (o.item !== undefined) {
    const why = checkItem(o.item);
    if (why) return bad(why);
    const it = o.item as ContentItem;
    // add or update is decided by the server from whether the id exists
    return {
      ok: true,
      msg: {
        id,
        type,
        userId,
        op: { op: 'add', place, item: { id: it.id, word: it.word, icon: it.icon } },
      },
    };
  }
  if (o.hide !== undefined) {
    const h = o.hide as Record<string, unknown>;
    if (
      !h ||
      typeof h !== 'object' ||
      typeof h.word !== 'string' ||
      typeof h.hidden !== 'boolean' ||
      h.word.length > 40
    )
      return bad("'hide' must be {word, hidden}");
    return {
      ok: true,
      msg: { id, type, userId, op: { op: 'hide', place, word: h.word, hidden: h.hidden } },
    };
  }
  const m = o.move as Record<string, unknown>;
  if (
    !m ||
    typeof m !== 'object' ||
    typeof m.key !== 'string' ||
    m.key.length > 40 ||
    !Number.isInteger(m.to)
  )
    return bad("'move' must be {key, to}");
  return {
    ok: true,
    msg: { id, type, userId, op: { op: 'move', place, key: m.key, to: m.to as number } },
  };
}

export function parseContentOk(text: string): ContentOk | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    o.ok !== true ||
    o.type !== 'content' ||
    typeof o.id !== 'string' ||
    typeof o.userId !== 'string' ||
    !USER_ID.test(o.userId)
  )
    return null;
  return {
    id: o.id,
    ok: true,
    type: 'content',
    userId: o.userId,
    content: parseContent(o.content),
  };
}
