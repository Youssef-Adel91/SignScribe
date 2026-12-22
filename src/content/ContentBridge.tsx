import { useEffect, useRef } from 'react';
import { Machine, onMachineEvent } from '../state/MachineProvider';
import { useAnnounce } from '../output/announcer';
import type { ContentAction } from './actions';
import { WsContentSender } from './client';
import { contentStore, makeItem, type ContentStore } from './store';
import type { PlaceName } from '../nlp/protocol';

/** turns a hand action from the "My words" panel or the review screen into a change of the store */
export function runAction(store: ContentStore, place: PlaceName, a: ContentAction): void {
  const shown = store.words(place, true);
  const find = (key: string) => shown.find((s) => s.key === key);
  switch (a.kind) {
    case 'toggleHide': {
      const w = find(a.key);
      if (!w || !w.builtin) return;
      store.apply(
        { op: 'hide', place, word: w.word, hidden: !w.hidden },
        w.hidden ? `Showing "${w.word}" again` : `Hid "${w.word}"`,
      );
      return;
    }
    case 'askDelete': {
      const w = find(a.key);
      if (w && !w.builtin) store.askDelete(a.key);
      return;
    }
    case 'cancelDelete':
      store.askDelete(null);
      return;
    case 'confirmDelete': {
      const key = store.get().askingDelete;
      const w = key ? find(key) : undefined;
      if (!w || w.builtin) return;
      store.apply({ op: 'delete', place, id: w.key }, `Deleted "${w.word}"`);
      return;
    }
    case 'moveUp': {
      const visible = store.words(place, true);
      const i = visible.findIndex((s) => s.key === a.key);
      if (i > 0)
        store.apply({ op: 'move', place, key: a.key, to: i - 1 }, `Moved "${visible[i].word}" up`);
      return;
    }
    case 'undo':
      store.undo();
      return;
    case 'saveWords': {
      const have = new Set(store.words(place, true).map((s) => s.word.toLocaleLowerCase()));
      const added: string[] = [];
      for (const raw of a.words) {
        const w = raw.charAt(0).toLocaleUpperCase() + raw.slice(1).toLocaleLowerCase();
        if (have.has(w.toLocaleLowerCase())) continue;
        const m = makeItem(w);
        if ('error' in m) continue;
        if (store.apply({ op: 'add', place, item: m.item }, `Saved "${w}" to ${place}`) === null) {
          added.push(w);
          have.add(w.toLocaleLowerCase());
        }
      }
      if (!added.length) store.askDelete(null);
      return;
    }
  }
}

/**
 * Keeps the store on the right person (Bluetooth user, or 'guest'), connects it to the server when one is given, and
 * carries out the CONTENT events the machine receives.
 */
export function ContentBridge({ url }: { url: string | null }) {
  const userId = Machine.useSelector((s) => s.context.detected?.userId ?? null);
  const place = Machine.useSelector((s) => s.context.place);
  const placeRef = useRef(place);
  placeRef.current = place;
  const announce = useAnnounce();

  useEffect(() => contentStore.setUser(userId), [userId]);
  useEffect(() => {
    if (!url) return;
    const s = new WsContentSender(url, () => void contentStore.sync());
    contentStore.setSender(s);
    return () => {
      contentStore.setSender(null);
      s.close();
    };
  }, [url]);
  useEffect(
    () =>
      onMachineEvent((e) => {
        if (e.type !== 'CONTENT') return;
        runAction(contentStore, placeRef.current, e.action);
        const msg = contentStore.get().message;
        if (msg) announce(msg);
      }),
    [announce],
  );
  return null;
}
