import { useEffect } from 'react';
import { useAnnounce } from '../output/announcer';
import { shouldAnnounceDetected } from './detectedAnnounce';
import { useCtx, useScreenNumber } from '../state/MachineProvider';
import { useDwellTarget } from '../vision/targets';
import { Chip } from './Chip';
import styles from './DetectedChip.module.css';

/** screens before the message starts: here a wrong detection can be overridden */
const SETUP = new Set([1, 2, 3, 4, 5, 14]);

/**
 * Shows who and where Bluetooth found, on every screen, and (on the setup screens) a point-and-hold way to say
 * "this is wrong". Renders nothing when nothing is detected, so without Bluetooth the screens are unchanged.
 */
function BluetoothChip() {
  const { detected, detectedIgnored } = useCtx();
  const screen = useScreenNumber();
  const ignoreRef = useDwellTarget(
    detected && SETUP.has(screen) ? { type: 'CONTEXT_IGNORE' } : null,
  );
  const text = detected
    ? `Bluetooth found ${detected.userId ?? 'someone'}${detected.place ? ` at ${detected.place}` : ''}${detected.demo ? ' (demo device)' : ''}`
    : null;
  const announce = useAnnounce();
  useEffect(() => {
    // once per detection: this chip is rebuilt with every screen, so the memory lives outside it (detectedAnnounce.ts)
    if (shouldAnnounceDetected(text) && text) announce(text);
  }, [text, announce]);
  if (detected) {
    return (
      <>
        <Chip kind="green">
          Bluetooth: {detected.userId ?? 'someone'}
          {detected.place ? ` · ${detected.place}` : ''}
          {detected.demo ? ' (demo device)' : ''}
        </Chip>
        {SETUP.has(screen) && (
          <li ref={ignoreRef} className={styles.ignore} data-testid="ignore-detected">
            Wrong? Point and hold here to ignore
          </li>
        )}
      </>
    );
  }
  if (detectedIgnored) return <Chip kind="gray">Bluetooth ignored</Chip>;
  return null;
}

function FaceChip() {
  const { face, detected, words, word } = useCtx();
  const screen = useScreenNumber();
  const { candidate, confirmed, rejected, options } = face;
  const visible = options.identify && options.action === 'watch' && !face.prompt;
  const conflict = !!(candidate && detected?.userId && candidate !== detected.userId);
  const canConfirm =
    visible &&
    SETUP.has(screen) &&
    !word &&
    !words.length &&
    !conflict &&
    candidate &&
    candidate !== confirmed;
  const accept = useDwellTarget(canConfirm ? { type: 'FACE_CONFIRM', userId: candidate } : null);
  const reject = useDwellTarget(
    visible && (candidate || confirmed) ? { type: 'FACE_REJECT' } : null,
  );
  const ignore = useDwellTarget(visible ? { type: 'FACE_IGNORE' } : null);
  if (!visible) return null;
  const current = candidate && confirmed === candidate;
  const label =
    candidate ?? (rejected ? 'dismissed' : face.status === 'offline' ? 'offline' : 'unknown');
  return (
    <>
      <Chip kind={conflict ? 'amber' : current ? 'green' : 'gray'}>
        Face: {label}
        {current ? ' ✓' : ''}
        {conflict ? ' · Different device. Ignore Bluetooth?' : ''}
      </Chip>
      {canConfirm && (
        <li className={styles.ignore} ref={accept}>
          That’s me
        </li>
      )}
      {(candidate || confirmed) && (
        <li className={styles.ignore} ref={reject}>
          Not me
        </li>
      )}
      <li className={styles.ignore} ref={ignore}>
        Ignore face
      </li>
    </>
  );
}

export function DetectedChip() {
  return (
    <>
      <BluetoothChip />
      <FaceChip />
    </>
  );
}
