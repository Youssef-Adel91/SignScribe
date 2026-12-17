import { useEffect, useState } from 'react';
import { useAnnounceOnChange } from '../output/announcer';
import { useCtx } from '../state/MachineProvider';
import { FrameBridge, type BridgeState } from './frameBridge';
import styles from './FrameBridgeHost.module.css';
import { getCurrentVideo } from './videoSource';

/** ?bridge=1 shows the sharing choice on screen 14 (docs/FRAME_BRIDGE.md). Sharing itself is still off until chosen. */
export const BRIDGE_UI = new URLSearchParams(window.location.search).get('bridge') === '1';

const TEXT: Record<BridgeState['status'], string> = {
  off: '',
  connecting: 'Camera sharing on: connecting to the server…',
  sending: 'Camera sharing on: small pictures go to helper programs (about 2 a second)',
  'no-camera': 'Camera sharing on: waiting for the camera picture',
  'no-server': 'Camera sharing on: the server cannot be reached, nothing is sent',
};

/**
 * Runs the frame bridge while the person has switched sharing on (screen 14), and shows a red-dot notice on every
 * screen for as long as it is on. With no server address it never starts. Pictures are not kept anywhere.
 */
export function FrameBridgeHost({ url }: { url: string | null }) {
  const { frameSharing } = useCtx();
  const [state, setState] = useState<BridgeState>({ status: 'off', sent: 0, skipped: 0 });
  useEffect(() => {
    if (!frameSharing || !url) return;
    const bridge = new FrameBridge(url, getCurrentVideo, setState);
    bridge.start();
    return () => bridge.stop();
  }, [frameSharing, url]);

  const on = frameSharing;
  const text = !on
    ? null
    : !url
      ? 'Camera sharing on, but no server address is set (?server=ws://localhost:8787): nothing is sent'
      : TEXT[state.status === 'off' ? 'connecting' : state.status];
  // the status word only, so a screen reader is not told every counter change
  useAnnounceOnChange(on ? (text ?? null) : null);
  if (!on || !text) return null;
  return (
    <div className={styles.indicator} role="status" data-testid="frame-bridge-indicator">
      <span className={styles.dot} aria-hidden="true" />
      <span>
        {text}
        {state.status === 'sending' ? ` · ${state.sent} sent` : ''}. Turn off on screen 14.
      </span>
    </div>
  );
}
