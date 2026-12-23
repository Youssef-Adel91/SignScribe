import { FaceTools } from '../face/FaceTools';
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

export function CameraOptions({ backLabel = 'Back to comfort' }: { backLabel?: string }) {
  const { sharing } = useCtx();
  return (
    <Screen
      steps={['active', 'todo', 'todo', 'todo']}
      chips={<Chip kind="gray">Local camera tools</Chip>}
      hints={
        <>
          <Hint gesture="point" label="Point, hold, then lower your hand" suggested />
          <Hint gesture="down" label={backLabel} />
        </>
      }
    >
      <div className={styles.panel}>
        <div className={styles.preview}>
          <CameraView label="Your current camera view" hideChip />
        </div>
        <section className={styles.options} aria-labelledby="camera-tools">
          {sharing ? (
            <FaceTools backLabel={backLabel} />
          ) : (
            <>
              <h1 id="camera-tools">Local camera sharing</h1>
              <p>
                Send small camera pictures to subscribed Python tools on this computer. Only share
                with people’s permission. The bridge saves no pictures.
              </p>
              <ul>
                <Tile title="Share locally" size="xs" dwell={{ type: 'START_SHARING' }} />
                <Tile title={backLabel} size="xs" dwell={{ type: 'CAMERA_PANEL' }} />
              </ul>
            </>
          )}
        </section>
      </div>
    </Screen>
  );
}
