import { useSyncExternalStore } from 'react';
import { FaceTools, faceHint } from '../face/FaceTools';
import type { Ev } from '../state/machine';
import { useCtx } from '../state/MachineProvider';
import { CameraView } from '../ui/CameraView';
import { Tile } from '../ui/Tile';
import { accountStore } from './instance';
import { NAME_MAX } from './store';
import styles from './AccountGate.module.css';

type Action = Extract<Ev, { type: 'ACCOUNT' }>['action'];
const act = (action: Action): Ev => ({ type: 'ACCOUNT', action });

const SCREENS: Record<number, string> = {
  2: 'Camera check',
  3: 'Preferences',
  4: 'Choosing the place',
  5: 'Letters or cards',
  6: 'Spelling',
  7: 'Spelling',
  8: 'Spelling',
  9: 'Spelling',
  10: 'Picture cards',
  11: 'Review',
  12: 'The finished message',
  13: 'Help',
  14: 'Comfort settings',
};

function Problem({ error }: { error: string }) {
  return error ? (
    <p role="alert" className={styles.error}>
      {error}
    </p>
  ) : null;
}

/** Sign up and Log in: only the face, with the same steps as "Face ID" (docs/FACE.md) */
function FacePanel({ signup }: { signup: boolean }) {
  const store = accountStore();
  const { status, error, canCreate } = useSyncExternalStore(store.subscribe, store.get);
  const { face } = useCtx();
  const enrolling = face.prompt !== null || face.options.action !== 'watch';
  return (
    <div className={styles.two}>
      <div className={styles.preview}>
        <CameraView label="Your current camera view" hideChip />
      </div>
      <section className={styles.side} aria-label={signup ? 'Sign up' : 'Log in'}>
        <p className={styles.step}>{signup ? 'Sign up' : 'Log in'}</p>
        {enrolling ? (
          <FaceTools backLabel="Back" />
        ) : (
          <>
            <h1>{signup && face.candidate ? 'Is this you?' : 'Look at the camera'}</h1>
            <p role="status" className={styles.lede}>
              {status === 'busy'
                ? 'Opening your account…'
                : face.candidate
                  ? signup
                    ? `Face ID ${face.candidate}`
                    : 'Hold still…'
                  : !signup && face.status === 'ready'
                    ? 'We don’t know this face yet. New here? Choose Sign up.'
                    : faceHint(face.status)}
            </p>
            <Problem error={error} />
            <ul className={styles.row}>
              {status === 'out' && face.candidate && !canCreate && (signup || error) && (
                <Tile
                  size="sm"
                  title={error ? 'Try again' : 'That’s me'}
                  dwell={{ type: 'FACE_CONFIRM', userId: face.candidate }}
                />
              )}
              {status === 'out' && canCreate && (
                <Tile size="sm" title="Make my account" dwell={act('create')} />
              )}
              {status === 'out' && !signup && !face.candidate && face.status === 'ready' && (
                <Tile size="sm" title="Sign up" dwell={act('signup')} />
              )}
              {status === 'out' && signup && face.candidate && (
                <Tile size="sm" title="Not me" dwell={{ type: 'FACE_REJECT' }} />
              )}
              {status === 'out' && <Tile size="sm" title="Back" dwell={act('back')} />}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/** Screen 01 before anything else: two big cards, Sign up and Log in. */
export function AccountGate() {
  const store = accountStore();
  const a = useSyncExternalStore(store.subscribe, store.get);

  if (a.status === 'in')
    return (
      <section className={styles.gate} aria-labelledby="gate-title">
        <h1 id="gate-title">
          {a.isNew ? 'Your account is ready' : `Welcome${a.name ? `, ${a.name}` : ' back'}`}
        </h1>
        <Problem error={a.error} />
        {a.isNew && (
          <label className={styles.name}>
            Your name
            <input
              value={a.name}
              maxLength={NAME_MAX}
              autoComplete="off"
              onChange={(e) => store.setName(e.target.value)}
            />
          </label>
        )}
        {a.progress && (
          <p className={styles.lede}>
            Last time you stopped at: {SCREENS[a.progress.screen] ?? 'Welcome'} · {a.progress.place}
            . Your settings and words are ready.
          </p>
        )}
        <ul className={styles.cards}>
          {a.isNew ? (
            <Tile
              size="lg"
              title="Save and log in"
              sub="Then your face opens it"
              dwell={act('saved')}
            />
          ) : (
            <>
              <Tile size="lg" title="Continue" dwell={act('continue')} />
              <Tile size="lg" title="Not me" dwell={act('signout')} />
            </>
          )}
        </ul>
      </section>
    );

  if (a.panel === 'signup' || a.panel === 'login')
    return <FacePanel signup={a.panel === 'signup'} />;

  return (
    <section className={styles.gate} aria-labelledby="gate-title">
      <h1 id="gate-title">Welcome to SignScribe</h1>
      <p className={styles.lede}>
        Your face is your key. While you are logged in, the camera also guesses your expression to
        offer help when spelling is hard. The guess can be wrong. It all stays on this computer.
      </p>
      <Problem error={a.error} />
      <ul className={styles.cards}>
        <Tile
          size="lg"
          className={styles.big}
          title="Sign up"
          sub="New here? Save your face ID"
          dwell={act('signup')}
        />
        <Tile
          size="lg"
          className={styles.big}
          title="Log in"
          sub="Look at the camera"
          dwell={act('login')}
        />
      </ul>
      <ul className={styles.row}>
        <Tile size="xs" title="Continue without an account" dwell={act('skip')} />
      </ul>
    </section>
  );
}
