import { AccountChip } from '../account/AccountChip';
import { useEffect } from 'react';
import { useAnnounce } from '../output/announcer';
import { shouldAnnounceDetected } from './detectedAnnounce';
import { useCtx, useScreenNumber } from '../state/MachineProvider';
import type { Ev } from '../state/machine';
import { useDwellTarget } from '../vision/targets';
import { Chip } from './Chip';
import styles from './DetectedChip.module.css';

/** screens before the message starts: here a wrong detection can be overridden */
const SETUP = new Set([1, 2, 3, 4, 5, 14]);
/**
 * screens while the message is being built: a newly detected place is only ASKED about here (never switched silently),
 * and an accepted switch can be taken back. Not on 09 (the person is answering the word suggestion there) nor 12.
 */
export const ASK_SCREENS: ReadonlySet<number> = new Set([6, 7, 10, 11]);

/** The text of the question; also what is announced. Exported for tests. */
export const switchQuestion = (detected: string, now: string) =>
  `Bluetooth says you are at ${detected}. Switch from ${now}?`;

/** One point-and-hold choice in the top bar (the same look as "Wrong? ignore"). */
function Choice({ ev, testId, children }: { ev: Ev | null; testId: string; children: string }) {
  const ref = useDwellTarget(ev);
  return (
    <li ref={ref} className={styles.ignore} data-testid={testId}>
      {children}
    </li>
  );
}

/**
 * Shows who and where Bluetooth found, on every screen, and (on the setup screens) a point-and-hold way to say
 * "this is wrong". During the message a new place is a question with two answers, never a silent switch.
 * Renders nothing when nothing is detected, so without Bluetooth the screens are unchanged.
 */
function BluetoothChip() {
  const { detected, detectedIgnored, pendingPlace, switchedFrom, place } = useCtx();
  const screen = useScreenNumber();
  const ignoreRef = useDwellTarget(
    detected && SETUP.has(screen) ? { type: 'CONTEXT_IGNORE' } : null,
  );
  const asking = pendingPlace !== null && ASK_SCREENS.has(screen);
  const canUndo = !asking && switchedFrom !== null && ASK_SCREENS.has(screen);
  const text = detected
    ? `Bluetooth found ${detected.userId ?? 'someone'}${detected.place ? ` at ${detected.place}` : ''}${detected.demo ? ' (demo device)' : ''}`
    : null;
  const announce = useAnnounce();
  useEffect(() => {
    // once per detection: this chip is rebuilt with every screen, so the memory lives outside it (detectedAnnounce.ts)
    if (shouldAnnounceDetected(text) && text) announce(text);
  }, [text, announce]);
  useEffect(() => {
    // the question is said once when it appears (immediate feedback without looking up)
    if (asking && pendingPlace) announce(switchQuestion(pendingPlace, place));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new question is announced, not a re-render
  }, [asking, pendingPlace]);
  if (detected) {
    return (
      <>
        <Chip kind={asking ? 'amber' : 'green'}>
          Bluetooth: {detected.userId ?? 'someone'}
          {detected.place ? ` · ${detected.place}` : ''}
          {detected.demo ? ' (demo device)' : ''}
        </Chip>
        {SETUP.has(screen) && (
          <li ref={ignoreRef} className={styles.ignore} data-testid="ignore-detected">
            Wrong? Point and hold here to ignore
          </li>
        )}
        {asking && pendingPlace && (
          <>
            <li className={styles.question} data-testid="switch-question" role="status">
              {switchQuestion(pendingPlace, place)}
            </li>
            <Choice ev={{ type: 'CONTEXT_SWITCH_ACCEPT' }} testId="switch-accept">
              {`Switch to ${pendingPlace}`}
            </Choice>
            <Choice ev={{ type: 'CONTEXT_SWITCH_REFUSE' }} testId="switch-refuse">
              {`Stay at ${place}`}
            </Choice>
          </>
        )}
        {canUndo && switchedFrom && (
          <Choice ev={{ type: 'CONTEXT_SWITCH_UNDO' }} testId="switch-undo">
            {`Back to ${switchedFrom}`}
          </Choice>
        )}
      </>
    );
  }
  if (detectedIgnored) return <Chip kind="gray">Bluetooth ignored</Chip>;
  return null;
}

function FaceChip() {
  const { face, detected, words, word, account, accountGate } = useCtx();
  const screen = useScreenNumber();
  const { candidate, confirmed, rejected, options } = face;
  // with an account the face opens it by itself (src/account); the choices here would only be in the way
  const visible =
    account === null &&
    !accountGate &&
    options.identify &&
    options.action === 'watch' &&
    !face.prompt;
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
  if (account !== null && !accountGate) return <AccountChip />;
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
