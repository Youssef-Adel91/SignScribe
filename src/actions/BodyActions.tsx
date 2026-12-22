import { useEffect } from 'react';
import { receiveAction } from '../nlp/remoteAction';
import { useSend } from '../state/MachineProvider';
import { visionStore } from '../vision/store';
import { loadPeople } from './storage';
import { FreeWatch, classify, recognizerOf } from './guide';

/**
 * `/?body=1`: the wave opens and closes help in the app itself, with the app's own camera and the recordings of this
 * browser (`/?actions=1`). Same rules as a wave sent by tools/dollarpy/classify_live.py (src/nlp/remoteAction.ts). Only the
 * wave is used: pointing at a tile often looks like "raise hand", which does nothing in the app anyway.
 */
export function BodyActions() {
  const send = useSend();
  useEffect(() => {
    const rec = recognizerOf(Object.values(loadPeople()).flat());
    if (!rec) return;
    const watch = new FreeWatch();
    let last = -1;
    return visionStore.subscribe(() => {
      const f = visionStore.state.frame;
      if (!f || f.t === last) return;
      last = f.t;
      const path = watch.step(f);
      if (!path) return;
      const c = classify(rec, path);
      if (c.accepted !== 'wave') return;
      const e = receiveAction({
        type: 'action',
        kind: 'skeleton',
        name: 'wave',
        score: c.score,
        source: 'app',
        demo: false,
      });
      if (e) send(e);
    });
  }, [send]);
  return null;
}
