import { AccountGate } from '../account/AccountGate';
import { Machine } from '../state/MachineProvider';
import { Tile } from '../ui/Tile';
import { CameraOptions } from '../vision/CameraOptions';
import { FRAME_URL } from '../vision/FrameBridge';
import { Chip } from '../ui/Chip';
import { CamPill, CameraView } from '../ui/CameraView';
import { HandGlyph } from '../ui/HandGlyph';
import { Hint } from '../ui/HintBar';
import { HoldRing } from '../ui/HoldRing';
import { Icon } from '../ui/Icon';
import { Screen } from '../ui/Screen';
import { useAnnounceOnChange } from '../output/announcer';
import { useStrings } from '../output/strings';
import styles from './S01Welcome.module.css';
import { Demo, useLive } from '../vision/bits';
import { useVision } from '../vision/store';

export default function S01Welcome() {
  const strings = useStrings();
  const live = useLive();
  const cameraPanel = Machine.useSelector((s) => s.context.cameraPanel);
  const accountGate = Machine.useSelector((s) => s.context.accountGate);
  const wake = useVision((s) => s.ui?.wake ?? 0);
  const hands = useVision((s) => s.ui?.hands ?? 0);
  const caption =
    !live || wake > 0
      ? strings.welcomeCaptionDetected
      : hands > 0
        ? strings.welcomeOpenHandFully
        : strings.welcomeRaiseOpenHand;
  useAnnounceOnChange(
    cameraPanel
      ? 'Local camera sharing. Point and hold to choose. Thumbs down to return.'
      : wake > 0 || !live
        ? strings.welcomeCaptionDetected
        : null,
  );
  if (accountGate)
    return (
      <Screen
        chips={<Chip kind="gray">Account</Chip>}
        hints={
          <>
            <Hint gesture="point" label="Point and hold to choose" suggested />
            <Hint gesture="down" label="Back" />
          </>
        }
      >
        <AccountGate />
      </Screen>
    );
  if (cameraPanel) return <CameraOptions backLabel="Back to welcome" />;
  return (
    <Screen
      chips={
        <>
          <Chip kind="green">Camera on</Chip>
          <Chip kind="gray">Both hands up: Help</Chip>
        </>
      }
      hints={
        <>
          <Hint gesture="open" label="Raise open hand: start" suggested />
          <Hint gesture="open" both label="Both hands up: help" />
        </>
      }
    >
      <div className={styles.body}>
        <div className={styles.intro}>
          <p className={styles.badge}>Gesture-controlled. No keyboard or mouse.</p>
          <h1 className={styles.h1}>
            Sign it.
            <br />
            See it written.
          </h1>
          <p className={styles.lede}>
            Spell with your hands or show a picture card. SignScribe writes your message for the
            person in front of you.
          </p>
          <div className={styles.wake}>
            <HandGlyph gesture="open" height="calc(var(--u) * 75)" stroke="var(--teal)" label="" />
            <div className={styles.wakeText}>
              <p className={styles.wakeTitle}>Raise your open hand to start</p>
              <p className={styles.wakeSub}>Hold it up for 2 seconds. Nothing to click or type.</p>
            </div>
          </div>
          {FRAME_URL && (
            <ul className={styles.faceShortcut}>
              <Tile
                title="Face ID & expressions"
                sub="Point and hold to enroll or recognize your face"
                size="xs"
                dwell={{ type: 'CAMERA_PANEL' }}
              />
            </ul>
          )}
          <p className={styles.privacy}>
            <Icon name="shield" size="var(--s-22)" />
            Video is processed on this device. Nothing is recorded.
          </p>
        </div>
        <CameraView label="Camera preview. Raise your open hand and hold it still to start.">
          {wake > 0 && (
            <div className={styles.wakeRing}>
              <HoldRing progress={wake} size="100%" label="Keep holding your hand up to start" />
            </div>
          )}
          <Demo>
            <HandGlyph
              gesture="open"
              height="41.2cqw"
              stroke="var(--teal-soft)"
              dot="#fff"
              label="Open hand detected"
              className={styles.hand}
            />
          </Demo>
          <CamPill style={{ left: '52%', top: 'auto', bottom: '12.5%' }}>{caption}</CamPill>
        </CameraView>
      </div>
    </Screen>
  );
}
