import { useCtx } from '../state/MachineProvider';
import { Screen } from '../ui/Screen';
import { Chip } from '../ui/Chip';
import { Hint } from '../ui/HintBar';
import { Tile } from '../ui/Tile';
import { CameraView } from '../ui/CameraView';
import { FRAME_URL } from './FrameBridge';
import { useDwellTarget } from './targets';
import styles from './CameraOptions.module.css';

export function CameraChoice() {
  const ref = useDwellTarget(FRAME_URL ? { type: 'CAMERA_PANEL' } : null);
  return FRAME_URL ? (
    <div ref={ref} className={styles.choice}>
      Camera tools
    </div>
  ) : null;
}

export function CameraOptions() {
  const { sharing } = useCtx();
  return (
    <Screen
      steps={['active', 'todo', 'todo', 'todo']}
      chips={<Chip kind="gray">Local camera tools</Chip>}
      hints={
        <>
          <Hint gesture="point" label="Point and hold to choose" suggested />
          <Hint gesture="down" label="Back to comfort" />
        </>
      }
    >
      <div className={styles.panel}>
        <div className={styles.preview}>
          <CameraView label="Your current camera view" hideChip />
        </div>
        <section className={styles.options} aria-labelledby="camera-tools">
          <h1 id="camera-tools">Local camera sharing</h1>
          <p>
            Send small camera pictures to subscribed Python tools on this computer. Only share with
            people’s permission. The bridge saves no pictures.
          </p>
          <ul>
            <Tile
              title={sharing ? 'Stop sharing' : 'Share locally'}
              size="xs"
              selected={sharing}
              dwell={sharing ? { type: 'STOP_SHARING' } : { type: 'START_SHARING' }}
            />
            <Tile title="Back to comfort" size="xs" dwell={{ type: 'CAMERA_PANEL' }} />
          </ul>
        </section>
      </div>
    </Screen>
  );
}
