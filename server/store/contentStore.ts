import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlaceName } from '../../src/nlp/protocol.ts';
import {
  CONTENT_LIMITS,
  USER_ID,
  applyOp,
  emptyContent,
  parseContent,
  type BuiltinWord,
  type ContentOp,
  type UserContent,
} from '../../src/content/model.ts';

/** the read-only word list of every place, from the same file the app uses */
export function loadBuiltins(
  file = new URL('../../src/data/contexts.json', import.meta.url),
): Record<PlaceName, BuiltinWord[]> {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as {
    places: Record<PlaceName, BuiltinWord[]>;
  };
  return raw.places;
}

export type StoreResult = { ok: true; content: UserContent } | { ok: false; message: string };

/**
 * Users' own words, one JSON file per user in `dir` (git-ignored: server/data/ by default, CONTENT_DIR to change it).
 * A write goes to a temporary file first and is then renamed over the old one, so a crash never leaves half a file.
 * The user id was checked against USER_ID before it is used as a file name, so it cannot leave the folder.
 */
export class ContentStore {
  private readonly dir: string;
  private readonly builtins: Record<PlaceName, readonly BuiltinWord[]>;
  private readonly cache = new Map<string, UserContent>();
  private readonly log: (line: string) => void;

  constructor(dir: string, builtins = loadBuiltins(), log: (line: string) => void = () => {}) {
    this.dir = dir;
    this.builtins = builtins;
    this.log = log;
    mkdirSync(dir, { recursive: true });
  }

  private file(userId: string): string {
    if (!USER_ID.test(userId)) throw new Error('bad user id');
    return join(this.dir, `${userId}.json`);
  }

  get(userId: string): UserContent {
    const hit = this.cache.get(userId);
    if (hit) return hit;
    let c = emptyContent();
    try {
      c = parseContent(JSON.parse(readFileSync(this.file(userId), 'utf8')));
    } catch {
      /* no file yet, or unreadable: start empty (the bad file is replaced on the next write) */
    }
    this.cache.set(userId, c);
    return c;
  }

  private save(userId: string, c: UserContent): void {
    const target = this.file(userId);
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, ...c }, null, 1), 'utf8');
    renameSync(tmp, target);
    this.cache.set(userId, c);
  }

  apply(userId: string, op: ContentOp): StoreResult {
    if (!USER_ID.test(userId)) return { ok: false, message: 'bad user id' };
    if (
      !this.cache.has(userId) &&
      this.users().length >= CONTENT_LIMITS.maxUsers &&
      !this.users().includes(userId)
    )
      return { ok: false, message: 'too many users stored' };
    const before = this.get(userId);
    // a put with an id that already exists is an update
    const real: ContentOp =
      op.op === 'add' && before[op.place].added.some((a) => a.id === op.item.id)
        ? { ...op, op: 'update' }
        : op;
    const r = applyOp(before, real, this.builtins);
    if (!r.ok) return r;
    this.save(userId, r.content);
    this.log(`content: ${real.op} for user ${userId} in ${real.place}`);
    return r;
  }

  users(): string[] {
    try {
      return readdirSync(this.dir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .filter((u) => USER_ID.test(u));
    } catch {
      return [];
    }
  }
}
