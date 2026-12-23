import { ACCOUNTS_ENABLED } from '../account/instance';
import { useCtx } from '../state/MachineProvider';
import { Tile } from '../ui/Tile';
import type { FaceChoice, FaceState } from './state';

const hints = {
  first: 'One sample saved in memory. Keep looking at the camera.',
  second: 'Two samples ready. Hold still for the last one.',
  enrolled: 'Enrolled on this computer. Check the ID above.',
  forgotten: 'All local face profiles deleted.',
  multiple: 'Only one person should be in view.',
  noFace: 'No face found. Face the camera in even light.',
  ready: 'Face tool connected.',
  offline: 'No reply. Check the local server and start tools/face/service.py.',
  failed: 'Could not finish. Check the light and try again.',
};

export const faceHint = (status: FaceState['status']): string =>
  status ? hints[status] : 'Waiting for the face tool…';

function Option({ title, choice, on }: { title: string; choice: FaceChoice; on?: boolean }) {
  return (
    <Tile
      size="xs"
      title={on === undefined ? title : title + (on ? ' · On' : ' · Off')}
      selected={on}
      dwell={{ type: 'FACE_OPTION', choice }}
    />
  );
}

export function FaceTools({ backLabel }: { backLabel: string }) {
  const { face } = useCtx();
  const { options, status, prompt, showGuess, guess, offers } = face;
  const hint = faceHint(status);
  if (prompt) {
    const enrolling = prompt === 'enroll';
    const confirm = <Option title={enrolling ? 'I agree' : 'Delete all'} choice="agree" />;
    return (
      <>
        <h1 id="camera-tools">{enrolling ? 'Save my face ID?' : 'Delete every face ID?'}</h1>
        <p>
          {enrolling
            ? 'We’ll take three samples and save a numeric description of your face on this computer. Photos are discarded. Face ID will turn on. You can delete all saved faces here.'
            : 'This permanently removes every face ID and its samples on this computer, including other people’s. Only continue with their permission.'}
        </p>
        <ul>
          {!enrolling && confirm}
          <Option title="Cancel" choice="cancel" />
          {enrolling && confirm}
        </ul>
      </>
    );
  }
  if (options.action !== 'watch')
    return (
      <>
        <h1 id="camera-tools">
          {options.action === 'enroll' ? 'Look at the camera' : 'Deleting face IDs'}
        </h1>
        <p role="status">{hint}</p>
        <ul>
          <Option title="Cancel" choice="cancel" />
        </ul>
      </>
    );
  // with accounts the face, the expressions and the calm offers work by themselves (src/account): nothing to switch
  if (ACCOUNTS_ENABLED)
    return (
      <>
        <h1 id="camera-tools">Camera and saved faces</h1>
        <p>
          Face, expressions and calm offers work by themselves while someone is logged in.
          Expression guesses can be wrong. Only you know how you feel.
        </p>
        <ul>
          <Option title="Forget all faces" choice="forget" />
          <Tile title="Stop sharing" size="xs" dwell={{ type: 'STOP_SHARING' }} />
          <Tile title={backLabel} size="xs" dwell={{ type: 'CAMERA_PANEL' }} />
        </ul>
        {status && <p role="status">{hint}</p>}
      </>
    );
  return (
    <>
      <h1 id="camera-tools">Local camera tools</h1>
      <p>
        Expression guesses can be wrong. Only you know how you feel. Calm mode asks before making
        changes.
      </p>
      <ul>
        <Option title="Face ID" choice="identify" on={options.identify} />
        <Option title="Expressions" choice="expressions" on={options.expressions} />
        <Option title="Enroll my face" choice="enroll" />
        <Option title="Forget all faces" choice="forget" />
        {options.expressions && (
          <>
            <Option title="Show guess" choice="indicator" on={showGuess} />
            <Option title="Calm offers" choice="offers" on={offers} />
          </>
        )}
        <Tile title="Stop sharing" size="xs" dwell={{ type: 'STOP_SHARING' }} />
        <Tile title={backLabel} size="xs" dwell={{ type: 'CAMERA_PANEL' }} />
      </ul>
      <p role="status">
        {options.expressions && showGuess && <strong>Camera guess: {guess ?? 'waiting'} · </strong>}
        {options.expressions || options.identify || status
          ? hint
          : 'Face tools are off. Choose a feature to start.'}
      </p>
    </>
  );
}
