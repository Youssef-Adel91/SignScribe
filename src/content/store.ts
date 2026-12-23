import { useSyncExternalStore } from 'react';
import contexts from '../data/contexts.json';
import type { PlaceName } from '../nlp/protocol';
import {
  GUEST,
  USER_ID,
  applyOp,
  checkWord,
  cleanWord,
  emptyContent,
  newItemId,
  parseContent,
  shownWords,
  type BuiltinWord,
  type ContentItem,
  type ContentOp,
  type ShownWord,
  type UserContent,
} from './model';

export const BUILTINS = contexts.places as unknown as Record<PlaceName, BuiltinWord[]>;

/**
 * The user's words in the browser. localStorage keeps a copy (and the changes the server has not confirmed yet), so the
 * app works without the server; when the server is there it is the owner and its answer replaces the local copy.
 * See docs/CONTENT.md.
 */
export interface ContentState {
  userId: string;
  content: UserContent;
  /** changes not yet confirmed by the server, oldest first */
  pending: ContentOp[];
  /** the last change, for undo: the op that reverses it and a short text */
  undo: { op: ContentOp; label: string } | null;
  /** key of the word waiting for "really delete?" */
  askingDelete: string | null;
  /** what just happened, shown and read out by the panel */
  message: string;
  online: boolean;
}

export interface Storage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
const memory = new Map<string, string>();
const fallbackStorage: Storage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
};
function browserStorage(): Storage {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* blocked */
  }
  return fallbackStorage;
}

const keyContent = (u: string) => `signscribe.content.v1.${u}`;
const keyPending = (u: string) => `signscribe.content.pending.v1.${u}`;

export interface Sender {
  /** sends one content op for a user; resolves with the server's full content, or rejects (offline / refused) */
  put(userId: string, op: ContentOp): Promise<UserContent>;
  list(userId: string): Promise<UserContent>;
}
/** thrown by a Sender when the server answered "bad_request": the change is dropped, not retried */
export class Refused extends Error {}

export class ContentStore {
  private state: ContentState;
  private readonly listeners = new Set<() => void>();
  private readonly storage: Storage;
  private sender: Sender | null = null;
  private flushing: Promise<void> | null = null;
  private wentOffline = false;
  readonly builtins: Record<PlaceName, readonly BuiltinWord[]>;

  constructor(storage: Storage = browserStorage(), builtins = BUILTINS) {
    this.storage = storage;
    this.builtins = builtins;
    this.state = this.load(GUEST);
  }

  private load(userId: string): ContentState {
    let content = emptyContent();
    let pending: ContentOp[] = [];
    try {
      content = parseContent(JSON.parse(this.storage.getItem(keyContent(userId)) ?? 'null'));
      const p: unknown = JSON.parse(this.storage.getItem(keyPending(userId)) ?? '[]');
      pending = Array.isArray(p) ? (p as ContentOp[]).slice(0, 200) : [];
    } catch {
      /* corrupt: start empty */
    }
    return {
      userId,
      content,
      pending,
      undo: null,
      askingDelete: null,
      message: '',
      online: this.state?.online ?? false,
    };
  }

  private persist(): void {
    try {
      this.storage.setItem(keyContent(this.state.userId), JSON.stringify(this.state.content));
      this.storage.setItem(keyPending(this.state.userId), JSON.stringify(this.state.pending));
    } catch {
      /* storage full or blocked: the app still works for this session */
    }
  }

  private set(patch: Partial<ContentState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  get = (): ContentState => this.state;

  /** the person changed (Bluetooth) or left (null = guest) */
  setUser(userId: string | null): void {
    const u = userId && USER_ID.test(userId) ? userId : GUEST;
    if (u === this.state.userId) return;
    this.state = this.load(u);
    for (const l of this.listeners) l();
    void this.sync();
  }

  getSender = (): Sender | null => this.sender;
  setSender(s: Sender | null): void {
    this.sender = s;
    this.set({ online: false });
    if (s) void this.sync();
  }

  /** words shown for a place: built-ins plus this user's words, in their order */
  words(place: PlaceName, withHidden = false): ShownWord[] {
    return shownWords(this.builtins[place] ?? [], this.state.content[place], withHidden);
  }

  /** one change: applied here at once, kept for the server, and undoable. Returns null or the reason it was refused */
  apply(op: ContentOp, label: string, undoable = true): string | null {
    const before = this.state.content;
    // an add with an id that exists is an update (the same rule as the server)
    const real: ContentOp =
      op.op === 'add' && before[op.place].added.some((a) => a.id === op.item.id)
        ? { ...op, op: 'update' }
        : op;
    const r = applyOp(before, real, this.builtins);
    if (!r.ok) {
      this.set({ message: r.message });
      return r.message;
    }
    const inverse = undoable ? inverseOf(real, before, this) : null;
    this.set({
      content: r.content,
      pending: [...this.state.pending, real],
      undo: inverse ? { op: inverse, label } : this.state.undo,
      askingDelete: null,
      message: label,
    });
    this.persist();
    void this.flush();
    return null;
  }

  undo(): void {
    const u = this.state.undo;
    if (!u) {
      this.set({ message: 'Nothing to undo' });
      return;
    }
    this.apply(u.op, `Undone: ${u.label.toLowerCase()}`, false);
    this.set({ undo: null });
  }

  askDelete(key: string | null): void {
    this.set({
      askingDelete: key,
      message: key ? 'Hold "Yes, delete" to delete, or "Keep it"' : 'Kept',
    });
  }

  /** sends what the server has not seen yet, in order; then takes the server's copy */
  flush(): Promise<void> {
    if (!this.sender) return Promise.resolve();
    // a change made while a send is running is picked up right after it (unless that run found the server gone)
    if (this.flushing)
      return this.flushing.then(() => (this.wentOffline ? undefined : this.flush()));
    this.wentOffline = false;
    const run = async () => {
      const s = this.sender!;
      const user = this.state.userId;
      let last: UserContent | null = null;
      while (this.state.pending.length && this.sender === s && this.state.userId === user) {
        const op = this.state.pending[0];
        try {
          last = await s.put(user, op);
        } catch (e) {
          if (!(e instanceof Refused)) {
            this.wentOffline = true;
            this.set({ online: false });
            return; // offline: keep it for later
          }
          // refused (for example a duplicate that came from another device): drop it, never retry forever
        }
        if (this.state.userId !== user) return;
        this.set({ pending: this.state.pending.slice(1), online: true });
        this.persist();
      }
      if (last && this.state.userId === user && !this.state.pending.length) {
        this.set({ content: last });
        this.persist();
      }
    };
    this.flushing = run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  /** after (re)connecting: send what is waiting, then read the server's copy */
  async sync(): Promise<void> {
    if (!this.sender) return;
    await this.flush();
    if (!this.sender || this.state.pending.length) return;
    const user = this.state.userId;
    try {
      const c = await this.sender.list(user);
      if (this.state.userId === user && !this.state.pending.length) {
        this.set({ content: c, online: true });
        this.persist();
      }
    } catch {
      this.set({ online: false });
    }
  }
}

/** the op that puts things back as they were before `op` */
function inverseOf(op: ContentOp, before: UserContent, store: ContentStore): ContentOp | null {
  const pc = before[op.place];
  switch (op.op) {
    case 'add':
      return { op: 'delete', place: op.place, id: op.item.id };
    case 'update': {
      const old = pc.added.find((a) => a.id === op.item.id);
      return old ? { op: 'update', place: op.place, item: old } : null;
    }
    case 'delete': {
      const old = pc.added.find((a) => a.id === op.id);
      return old ? { op: 'add', place: op.place, item: old } : null;
    }
    case 'hide':
      return { op: 'hide', place: op.place, word: op.word, hidden: !op.hidden };
    case 'move': {
      const keys = shownWords(store.builtins[op.place] ?? [], pc, true).map((s) => s.key);
      const from = keys.indexOf(op.key);
      return from >= 0 ? { op: 'move', place: op.place, key: op.key, to: from } : null;
    }
  }
}

/** a new user word from text (the editor and "save my words"); null + reason when it is not allowed */
export function makeItem(
  word: string,
  icon: ContentItem['icon'] = 'doc',
): { item: ContentItem } | { error: string } {
  const bad = checkWord(word);
  if (bad) return { error: bad };
  return { item: { id: newItemId(), word: cleanWord(word), icon } };
}

export const contentStore = new ContentStore();

export function useContent(): ContentState {
  return useSyncExternalStore(contentStore.subscribe, contentStore.get, contentStore.get);
}

/** the words a screen shows for a place (re-renders when they change) */
export function usePlaceWords(place: PlaceName, withHidden = false): ShownWord[] {
  const s = useContent();
  return shownWords(BUILTINS[place] ?? [], s.content[place], withHidden);
}
