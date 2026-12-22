import { useEffect, useState } from 'react';
import { receiveAction } from '../nlp/remoteAction';
import { useSend } from '../state/MachineProvider';
import { visionStore } from '../vision/store';
import { loadPeople } from './storage';
import { WAVE, WaveWatch, recognizerOf } from './guide';
import styles from './BodyActions.module.css';

/**
 * `/?body=1`: the wave opens and closes help in the app itself, with the app's own camera and the recordings of this
 * browser (`/?actions=1`). Only the wave is used: pointing at a tile often looks like "raise hand", which does nothing in the
 * app anyway. The small notice counts the turns, so a person sees that the wave is being followed.
 */
export function BodyActions() {
  const send = useSend();
  const [turns, setTurns] = useState(0);
  const [ready, setReady] = useState(true);
  useEffect(() => {
    const rec = recognizerOf(Object.values(loadPeople()).flat());
    setReady(rec !== null);
    if (!rec) return;
    const watch = new WaveWatch(rec);
    let last = -1;
    return visionStore.subscribe(() => {
      const f = visionStore.state.frame;
      if (!f || f.t === last) return;
      last = f.t;
      const wave = watch.step(f);
      setTurns(watch.turns);
      if (!wave) return;
      const push = {
        type: 'action',
        kind: 'skeleton',
        name: 'wave',
        score: wave.score,
        source: 'app',
        demo: false,
      } as const;
      const e = receiveAction(push, Date.now(), wave.by === 'turns');
      if (e) send(e);
    });
  }, [send]);
  return (
    <p className={styles.note} data-testid="wave-note">
      {ready
        ? `Wave for help: ${'●'.repeat(Math.min(turns, WAVE.turns))}${'○'.repeat(Math.max(0, WAVE.turns - turns))}`
        : 'No recordings in this browser: open /?actions=1 and load them'}
    </p>
  );
}
