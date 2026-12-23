import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { FaceTools } from '../face/FaceTools';
import { useCtx } from '../state/MachineProvider';
import { Tile } from '../ui/Tile';
import { CameraView } from '../ui/CameraView';
import { accountStore } from './instance';
import styles from './AccountGate.module.css';

const act = (action: Parameters<typeof tileEvent>[0]) => tileEvent(action);
function tileEvent(action: 'signup' | 'login' | 'skip' | 'back' | 'faceLogin' | 'faceSetup' | 'signout' | 'continue' | 'fresh') {
  return { type: 'ACCOUNT', action } as const;
}

function Messages({ error, notice }: { error: string; notice: string }) {
  return (
    <>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}
    </>
  );
}

function ThatsMe() {
  const { face } = useCtx();
  if (!face.candidate || face.confirmed) return null;
  return (
    <ul className={styles.row}>
      <Tile
        size="sm"
        title="That's me"
        sub={`Face ID ${face.candidate}`}
        dwell={{ type: 'FACE_CONFIRM', userId: face.candidate }}
      />
      <Tile size="sm" title="Not me" dwell={{ type: 'FACE_REJECT' }} />
    </ul>
  );
}

/** Screen 01 before anything else: two big cards. Sign up and Log in; e-mail and password are the fallback. */
export function AccountGate() {
  const store = accountStore();
  const a = useSyncExternalStore(store.subscribe, store.get);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const busy = a.status === 'busy';
  const submit = (fn: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void fn();
  };

  if (a.status === 'in' && a.panel === 'face')
    return (
      <section className={styles.gate} aria-labelledby="gate-title">
        <h1 id="gate-title">Link your face to this account</h1>
        <p className={styles.lede}>
          Enroll your face (same steps as Face ID), then look at the camera and say "That's me". Next
          time, Log in recognises you. The face data stays on this computer.
        </p>
        <Messages error={a.error} notice={a.notice} />
        <div className={styles.two}>
          <CameraView label="Your current camera view" hideChip />
          <div>
            <FaceTools backLabel="Back" />
            <ThatsMe />
            <ul className={styles.row}>
              <Tile size="xs" title="Done" dwell={act('continue')} />
            </ul>
          </div>
        </div>
      </section>
    );

  if (a.status === 'in')
    return (
      <section className={styles.gate} aria-labelledby="gate-title">
        <h1 id="gate-title">Hello {a.user?.name || 'there'}</h1>
        <Messages error={a.error} notice={a.notice} />
        {a.progress && (
          <p className={styles.lede}>
            Last time you stopped at screen {a.progress.screen} ({a.progress.place}). Your place,
            settings and words are loaded.
          </p>
        )}
        <ul className={styles.cards}>
          <Tile size="lg" title="Continue" sub="Start with your saved settings" dwell={act('continue')} />
          {!a.faceLinked && <Tile size="lg" title="Set up Face ID" sub="Log in with your face next time" dwell={act('faceSetup')} />}
        </ul>
        <ul className={styles.row}>
          <Tile size="xs" title="Sign out" dwell={act('signout')} />
        </ul>
      </section>
    );

  if (a.panel === 'signup')
    return (
      <section className={styles.gate} aria-labelledby="gate-title">
        <h1 id="gate-title">Sign up</h1>
        <p className={styles.lede}>Typing is needed once. After that you can log in with your face.</p>
        <Messages error={a.error} notice={a.notice} />
        <form className={styles.form} onSubmit={submit(() => store.signUp(name, email, password))}>
          <label>
            Your name
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} />
          </label>
          <label>
            E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </label>
          <label>
            Password (6 or more characters)
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <button className={styles.go} type="submit" disabled={busy}>
            {busy ? 'Creating…' : 'Create account'}
          </button>
        </form>
        <ul className={styles.row}>
          <Tile size="xs" title="Back" dwell={act('back')} />
        </ul>
      </section>
    );

  if (a.panel === 'login')
    return (
      <section className={styles.gate} aria-labelledby="gate-title">
        <h1 id="gate-title">Log in</h1>
        <p className={styles.lede}>Look at the camera. If your face is saved, say "That's me". Or use e-mail and password.</p>
        <Messages error={a.error} notice={a.notice} />
        <div className={styles.two}>
          <CameraView label="Your current camera view" hideChip />
          <div>
            <ThatsMe />
            <form className={styles.form} onSubmit={submit(() => store.signIn(email, password))}>
              <label>
                E-mail
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </label>
              <label>
                Password
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </label>
              <button className={styles.go} type="submit" disabled={busy}>
                {busy ? 'Logging in…' : 'Log in'}
              </button>
            </form>
          </div>
        </div>
        <ul className={styles.row}>
          <Tile size="xs" title="Back" dwell={act('back')} />
        </ul>
      </section>
    );

  return (
    <section className={styles.gate} aria-labelledby="gate-title">
      <h1 id="gate-title">Welcome to SignScribe</h1>
      <p className={styles.lede}>Choose one. Point and hold to pick.</p>
      <Messages error={a.error} notice={a.notice} />
      <ul className={styles.cards}>
        <Tile size="lg" title="Sign up" sub="New here? Make an account and save your face ID" dwell={act('signup')} />
        <Tile size="lg" title="Log in" sub="Your face is your key. E-mail works too" dwell={act('login')} />
      </ul>
      <ul className={styles.row}>
        <Tile size="xs" title="Continue without an account" dwell={act('skip')} />
      </ul>
    </section>
  );
}
