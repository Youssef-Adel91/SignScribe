import { useEffect, useState } from 'react';
import { subscribeAction, type RemoteAction } from './remoteAction';

const SHOW_MS = 2500;

/** One line of feedback for every recognised action: what was seen and whether the app acted on it. */
export function ActionNotice() {
  const [a, setA] = useState<RemoteAction | null>(null);
  useEffect(() => subscribeAction(setA), []);
  useEffect(() => {
    if (!a) return;
    const id = window.setTimeout(() => setA(null), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [a]);
  if (!a) return null;
  const what = a.acted
    ? 'done'
    : a.note === 'repeat'
      ? 'ignored: the same movement again'
      : a.note === 'weak'
        ? 'ignored: not sure enough'
        : 'seen, no function';
  return (
    <div
      role="status"
      data-testid="action-notice"
      style={{
        position: 'fixed', top: 12, right: 12, zIndex: 900, background: 'var(--surface, #fff)', color: 'var(--ink, #111)',
        border: '2px solid var(--teal, #0d9488)', borderRadius: 12, padding: '8px 14px', fontSize: 18,
      }}
    >
      {a.demo ? 'Demo ' : ''}
      {a.kind === 'skeleton' ? 'Body' : 'Object'} action: {a.name} ({what})
    </div>
  );
}
