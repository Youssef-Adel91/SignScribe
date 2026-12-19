// @vitest-environment node
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import contexts from '../src/data/contexts.json';
import { ICONS } from '../src/ui/iconData';
import {
  CONTENT_ICONS,
  CONTENT_LIMITS,
  applyOp,
  checkWord,
  emptyContent,
  parseContent,
  parseContentRequest,
  shownWords,
  type BuiltinWord,
  type ContentOp,
  type UserContent,
} from '../src/content/model';
import {
  ContentStore as BrowserStore,
  Refused,
  type Sender,
  type Storage,
} from '../src/content/store';
import { runAction } from '../src/content/ContentBridge';
import { opMessage } from '../src/content/client';
import { ContentStore as FileStore, loadBuiltins } from '../server/store/contentStore';
import { RateLimiter, handleMessage } from '../server/handler';
import { SentenceService } from '../server/sentences';
import { signScribeMachine } from '../src/state/machine';
import type { PlaceName } from '../src/nlp/protocol';

const B = contexts.places as unknown as Record<PlaceName, BuiltinWord[]>;
const item = (id: string, word: string, icon = 'doc') => ({ id, word, icon }) as never;
const add = (place: PlaceName, id: string, word: string): ContentOp => ({
  op: 'add',
  place,
  item: item(id, word),
});
const ok = (c: UserContent, op: ContentOp) => {
  const r = applyOp(c, op, B);
  if (!r.ok) throw new Error(r.message);
  return r.content;
};
const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

describe('content rules (E-1)', () => {
  it('create, read, update, delete a word', () => {
    let c = ok(emptyContent(), add('Clinic', 'u1', '  Nurse  '));
    expect(shownWords(B.Clinic, c.Clinic).map((s) => s.word)).toContain('Nurse');
    c = ok(c, { op: 'update', place: 'Clinic', item: item('u1', 'Nurses', 'heart') });
    expect(c.Clinic.added).toEqual([{ id: 'u1', word: 'Nurses', icon: 'heart' }]);
    c = ok(c, { op: 'delete', place: 'Clinic', id: 'u1' });
    expect(c.Clinic.added).toEqual([]);
  });
  it('refuses empty, too long, unsafe characters and duplicates (also against built-ins, any case)', () => {
    expect(checkWord('   ')).toMatch(/empty/);
    expect(checkWord('x'.repeat(CONTENT_LIMITS.maxChars + 1))).toMatch(/longer/);
    expect(checkWord('<script>')).toMatch(/only letters/);
    expect(checkWord("Mrs O'Neil-Smith")).toBeNull();
    expect(checkWord('دكتور')).toBeNull();
    const c = ok(emptyContent(), add('Clinic', 'u1', 'Nurse'));
    expect(applyOp(c, add('Clinic', 'u2', 'nurse'), B)).toMatchObject({
      ok: false,
      message: /already/,
    });
    expect(applyOp(c, add('Clinic', 'u2', 'DOCTOR'), B)).toMatchObject({
      ok: false,
      message: /already/,
    });
    // the same word in another place is fine
    expect(applyOp(c, add('Shop', 'u2', 'Nurse'), B).ok).toBe(true);
  });
  it('built-in words cannot be changed or deleted, only hidden and shown again', () => {
    const c = emptyContent();
    expect(applyOp(c, { op: 'delete', place: 'Clinic', id: 'u1' }, B).ok).toBe(false);
    let d = ok(c, { op: 'hide', place: 'Clinic', word: 'Doctor', hidden: true });
    expect(shownWords(B.Clinic, d.Clinic).map((s) => s.word)).not.toContain('Doctor');
    expect(shownWords(B.Clinic, d.Clinic, true).find((s) => s.word === 'Doctor')?.hidden).toBe(
      true,
    );
    d = ok(d, { op: 'hide', place: 'Clinic', word: 'doctor', hidden: false });
    expect(shownWords(B.Clinic, d.Clinic).map((s) => s.word)).toContain('Doctor');
    expect(applyOp(c, { op: 'hide', place: 'Clinic', word: 'Nurse', hidden: true }, B).ok).toBe(
      false,
    );
  });
  it('reorders, and the input is never changed (undo = keep the old object)', () => {
    const c = ok(emptyContent(), add('Home', 'u1', 'Garden'));
    const before = JSON.stringify(c);
    const d = ok(c, { op: 'move', place: 'Home', key: 'u1', to: 0 });
    expect(shownWords(B.Home, d.Home)[0].word).toBe('Garden');
    expect(JSON.stringify(c)).toBe(before);
  });
  it('limits the words per place', () => {
    let c = emptyContent();
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    for (let i = 0; i < CONTENT_LIMITS.maxItemsPerPlace; i++)
      c = ok(
        c,
        add(
          'Work',
          `u${i}`,
          `w${letters[i % 26]}${letters[Math.floor(i / 26)]}`.replace(/\d/g, ''),
        ),
      );
    expect(applyOp(c, add('Work', 'uzz', 'Another'), B)).toMatchObject({
      ok: false,
      message: /at most/,
    });
  });
  it("per-user and per-place isolation: the context link shows built-ins plus only that user's words for that place (E-5)", () => {
    const a = ok(emptyContent(), add('Shop', 'u1', 'Receipt'));
    const b = emptyContent();
    expect(shownWords(B.Shop, a.Shop).map((s) => s.word)).toEqual([
      ...B.Shop.map((x) => x.word),
      'Receipt',
    ]);
    expect(shownWords(B.Shop, b.Shop).map((s) => s.word)).not.toContain('Receipt');
    expect(shownWords(B.Clinic, a.Clinic).map((s) => s.word)).not.toContain('Receipt');
  });
  it('stored or received data that does not fit is dropped, not guessed', () => {
    const c = parseContent({
      Clinic: {
        added: [item('u1', 'Ok'), item('bad id', 'X'), item('u2', '<b>'), item('u3', 'ok')],
        hidden: ['Doctor', 5],
        order: 'x',
      },
    });
    expect(c.Clinic.added.map((a) => a.word)).toEqual(['Ok']);
    expect(c.Clinic.hidden).toEqual(['doctor']);
    expect(c.Shop).toEqual({ added: [], hidden: [], order: [] });
  });
  it('every allowed icon exists in the icon set', () => {
    for (const i of CONTENT_ICONS) expect(ICONS).toHaveProperty(i);
  });
});

describe('content socket messages', () => {
  it('parses list, put (item / hide / move) and delete, and refuses extra fields or bad values', () => {
    const p = (o: Record<string, unknown>) => parseContentRequest({ id: '1', ...o }, '1');
    expect(p({ type: 'content_list', userId: 'sara' })).toMatchObject({ ok: true });
    expect(
      p({ type: 'content_put', userId: 'sara', place: 'Clinic', item: item('u1', 'Nurse') }),
    ).toMatchObject({ ok: true, msg: { op: { op: 'add' } } });
    expect(
      p({
        type: 'content_put',
        userId: 'sara',
        place: 'Clinic',
        hide: { word: 'Doctor', hidden: true },
      }),
    ).toMatchObject({ ok: true });
    expect(
      p({ type: 'content_put', userId: 'sara', place: 'Clinic', move: { key: 'doctor', to: 2 } }),
    ).toMatchObject({ ok: true });
    expect(
      p({ type: 'content_delete', userId: 'sara', place: 'Clinic', itemId: 'u1' }),
    ).toMatchObject({ ok: true });
    expect(p({ type: 'content_list', userId: '../etc' }).ok).toBe(false);
    expect(p({ type: 'content_list', userId: 'sara', address: 'AA:BB' }).ok).toBe(false);
    expect(
      p({ type: 'content_put', userId: 'sara', place: 'Moon', item: item('u1', 'X') }).ok,
    ).toBe(false);
    expect(p({ type: 'content_put', userId: 'sara', place: 'Clinic' }).ok).toBe(false);
    expect(
      p({ type: 'content_put', userId: 'sara', place: 'Clinic', item: item('u1', '') }).ok,
    ).toBe(false);
  });
  it('the client writes the messages the server reads', () => {
    for (const op of [
      add('Clinic', 'u1', 'Nurse'),
      { op: 'delete', place: 'Clinic', id: 'u1' } as ContentOp,
      { op: 'hide', place: 'Clinic', word: 'Doctor', hidden: true } as ContentOp,
    ]) {
      const m = opMessage('7', 'sara', op);
      expect(parseContentRequest(m, '7').ok).toBe(true);
    }
  });
});

let dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'content-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

describe('server file store (E-2)', () => {
  it('keeps a word after a restart, for that user only, in one file per user', () => {
    const dir = tmp();
    const s1 = new FileStore(dir, loadBuiltins());
    expect(s1.apply('sara', add('Clinic', 'u1', 'Nurse')).ok).toBe(true);
    const s2 = new FileStore(dir, loadBuiltins()); // "restart"
    expect(s2.get('sara').Clinic.added.map((a) => a.word)).toEqual(['Nurse']);
    expect(s2.get('omar').Clinic.added).toEqual([]);
    expect(readdirSync(dir)).toEqual(['sara.json']); // no temporary file left behind
    expect(JSON.parse(readFileSync(join(dir, 'sara.json'), 'utf8')).version).toBe(1);
  });
  it('a put with an existing id updates instead of adding a second copy', () => {
    const s = new FileStore(tmp(), loadBuiltins());
    s.apply('sara', add('Clinic', 'u1', 'Nurse'));
    const r = s.apply('sara', { op: 'add', place: 'Clinic', item: item('u1', 'Nurses') });
    expect(r.ok && r.content.Clinic.added).toEqual([{ id: 'u1', word: 'Nurses', icon: 'doc' }]);
  });
  it('answers content messages through the same handler as every other socket message', async () => {
    const content = new FileStore(tmp(), loadBuiltins());
    const svc = new SentenceService({ provider: null, timeoutMs: 100, log: () => {} });
    const send = (o: Record<string, unknown>) =>
      handleMessage(JSON.stringify(o), svc, new RateLimiter(100), 0, { content });
    expect(
      await send({
        id: 'a',
        type: 'content_put',
        userId: 'sara',
        place: 'Home',
        item: item('u1', 'Garden'),
      }),
    ).toMatchObject({ ok: true, type: 'content' });
    const list = await send({ id: 'b', type: 'content_list', userId: 'sara' });
    expect(list).toMatchObject({ ok: true, content: { Home: { added: [{ word: 'Garden' }] } } });
    expect(
      await send({
        id: 'c',
        type: 'content_put',
        userId: 'sara',
        place: 'Home',
        item: item('u2', 'garden'),
      }),
    ).toMatchObject({ ok: false, error: 'bad_request' });
    expect(
      await handleMessage(
        JSON.stringify({ id: 'd', type: 'content_list', userId: 'sara' }),
        svc,
        new RateLimiter(100),
        0,
        {},
      ),
    ).toMatchObject({ ok: false, message: /not enabled/ });
  });
});

/** a Sender backed by a real server-side file store, that can be switched off */
function fakeServer(store: FileStore) {
  const s = {
    up: true,
    calls: 0,
    put: async (u: string, op: ContentOp) => {
      s.calls++;
      if (!s.up) throw new Error('offline');
      const r = store.apply(u, op);
      if (!r.ok) throw new Refused(r.message);
      return r.content;
    },
    list: async (u: string) => {
      if (!s.up) throw new Error('offline');
      return store.get(u);
    },
  };
  return s as Sender & { up: boolean; calls: number };
}

describe('browser store: offline fallback and sync (E-3)', () => {
  it('a word added while the server is down is sent once when it comes back, with no duplicate', async () => {
    const server = new FileStore(tmp(), loadBuiltins());
    const link = fakeServer(server);
    link.up = false;
    const st = new BrowserStore(mem(), B);
    st.setSender(link);
    st.apply(add('Clinic', 'u1', 'Nurse'), 'Added');
    await st.flush();
    expect(st.get().pending).toHaveLength(1); // kept for later
    expect(st.words('Clinic').map((w) => w.word)).toContain('Nurse'); // still usable offline
    link.up = true;
    await st.sync();
    await st.sync(); // a second reconnect sends nothing again
    expect(st.get().pending).toEqual([]);
    expect(server.get('guest').Clinic.added).toEqual([{ id: 'u1', word: 'Nurse', icon: 'doc' }]);
    expect(st.get().online).toBe(true);
  });
  it('the local copy survives a reload (localStorage)', () => {
    const storage = mem();
    new BrowserStore(storage, B).apply(add('Shop', 'u1', 'Receipt'), 'Added');
    expect(new BrowserStore(storage, B).words('Shop').map((w) => w.word)).toContain('Receipt');
  });
  it("switching user loads that user's words; the server copy wins after a sync", async () => {
    const server = new FileStore(tmp(), loadBuiltins());
    server.apply('omar', add('Work', 'u9', 'Laptop'));
    const st = new BrowserStore(mem(), B);
    st.setSender(fakeServer(server));
    st.setUser('omar');
    await st.sync();
    expect(st.words('Work').map((w) => w.word)).toContain('Laptop');
    st.setUser(null);
    expect(st.get().userId).toBe('guest');
    expect(st.words('Work').map((w) => w.word)).not.toContain('Laptop');
  });
  it('a change the server refuses is dropped, not retried forever', async () => {
    const server = new FileStore(tmp(), loadBuiltins());
    server.apply('guest', add('Home', 'u5', 'Garden'));
    const st = new BrowserStore(mem(), B); // this browser does not know about "Garden" yet
    const link = fakeServer(server);
    st.setSender(link);
    st.apply(add('Home', 'u6', 'garden'), 'Added');
    await st.flush();
    expect(st.get().pending).toEqual([]);
    expect(server.get('guest').Home.added.map((a) => a.word)).toEqual(['Garden']);
  });
});

describe('hand actions in "My words" (E-4 logic)', () => {
  it('delete asks first, then deletes, and undo brings the word back', () => {
    const st = new BrowserStore(mem(), B);
    st.apply(add('Clinic', 'u1', 'Nurse'), 'Added');
    runAction(st, 'Clinic', { kind: 'askDelete', key: 'u1' });
    expect(st.get().askingDelete).toBe('u1');
    expect(st.words('Clinic').map((w) => w.word)).toContain('Nurse'); // nothing deleted yet
    runAction(st, 'Clinic', { kind: 'confirmDelete' });
    expect(st.words('Clinic').map((w) => w.word)).not.toContain('Nurse');
    expect(st.get().message).toMatch(/Deleted "Nurse"/);
    runAction(st, 'Clinic', { kind: 'undo' });
    expect(st.words('Clinic').map((w) => w.word)).toContain('Nurse');
  });
  it('"keep it" cancels; a built-in word cannot be deleted, only hidden (and undone)', () => {
    const st = new BrowserStore(mem(), B);
    st.apply(add('Clinic', 'u1', 'Nurse'), 'Added');
    runAction(st, 'Clinic', { kind: 'askDelete', key: 'u1' });
    runAction(st, 'Clinic', { kind: 'cancelDelete' });
    expect(st.get().askingDelete).toBeNull();
    runAction(st, 'Clinic', { kind: 'askDelete', key: 'doctor' });
    expect(st.get().askingDelete).toBeNull();
    runAction(st, 'Clinic', { kind: 'toggleHide', key: 'doctor' });
    expect(st.words('Clinic').map((w) => w.word)).not.toContain('Doctor');
    runAction(st, 'Clinic', { kind: 'undo' });
    expect(st.words('Clinic').map((w) => w.word)).toContain('Doctor');
  });
  it('move up, and "save my words" adds only new words of the message to the current place', () => {
    const st = new BrowserStore(mem(), B);
    runAction(st, 'Clinic', { kind: 'moveUp', key: 'pain' });
    expect(st.words('Clinic')[0].word).toBe('Pain');
    runAction(st, 'Clinic', { kind: 'saveWords', words: ['NURSE', 'DOCTOR', 'NURSE'] });
    const words = st.words('Clinic').map((w) => w.word);
    expect(words.filter((w) => w === 'Nurse')).toHaveLength(1);
    expect(words.filter((w) => w === 'Doctor')).toHaveLength(1);
    expect(st.words('Shop').map((w) => w.word)).not.toContain('Nurse');
  });
});

describe('"My words" panel in the machine', () => {
  it('opens from the context screen and closes with thumbs up or down, without leaving the screen', () => {
    const a = createActor(signScribeMachine).start();
    for (const e of ['WAKE', 'CHECKS_PASSED', 'YES', 'YES'] as const) a.send({ type: e });
    expect(a.getSnapshot().value).toBe('context');
    a.send({ type: 'WORDS_OPEN' });
    expect(a.getSnapshot().context.overlay).toBe('words');
    a.send({ type: 'YES' }); // closes the panel, does NOT move on to the method screen
    expect(a.getSnapshot().context.overlay).toBe('none');
    expect(a.getSnapshot().value).toBe('context');
    a.send({ type: 'WORDS_OPEN' });
    a.send({ type: 'CHOOSE_CONTEXT', place: 'Shop' }); // blocked while the panel is open
    expect(a.getSnapshot().context.place).toBe('Clinic');
    a.send({ type: 'NO' });
    expect(a.getSnapshot().value).toBe('context');
    expect(a.getSnapshot().context.overlay).toBe('none');
  });
});
