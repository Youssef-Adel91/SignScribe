import { useEffect } from 'react';
import { FRAME, parseFrameAck, type Frame } from '../nlp/frames';
import { resolveSentenceUrl } from '../nlp/sentenceClient';
import { Machine, useSend } from '../state/MachineProvider';
import type { ShareStatus } from '../state/machine';
import { useVision } from './store';

export function frameUrl(page: URL, configured?: string): string | null {
  const local = (name: string) => ['localhost', '127.0.0.1', '[::1]'].includes(name);
  if (!local(page.hostname) || ['study', 'collect'].some((k) => page.searchParams.get(k) === '1'))
    return null;
  const server = resolveSentenceUrl(page.search, configured);
  if (!server && page.searchParams.has('server')) return null;
  try {
    const base = new URL(server ?? 'ws://127.0.0.1:8787');
    if (!local(base.hostname) || base.username || base.password) return null;
    return new URL('/frames', base.origin).href;
  } catch {
    return null;
  }
}

export const FRAME_URL = frameUrl(new URL(window.location.href), import.meta.env.VITE_SENTENCE_URL);

/** Letterbox the unmirrored camera image so a detector sees the original proportions. */
function capture(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, id: string): Frame {
  const { width: w, height: h } = FRAME;
  const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
  const width = video.videoWidth * scale;
  const height = video.videoHeight * scale;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(video, (w - width) / 2, (h - height) / 2, width, height);
  const jpegBase64 = ctx.canvas.toDataURL('image/jpeg', 0.75).split(',')[1];
  return { type: 'frame', id, jpegBase64, w, h, t: Date.now() };
}

/** A second view of the same stream, with its own slow timer. Never opens the webcam. */
export function FrameBridge() {
  const actor = Machine.useActorRef();
  const send = useSend();
  const sharing = Machine.useSelector((s) => s.context.sharing);
  const stream = useVision((s) => (s.status === 'running' ? s.stream : null));
  useEffect(() => {
    const url = FRAME_URL;
    if (!url || !sharing) return;
    const stop = () => send({ type: 'STOP_SHARING' });
    const hide = () => {
      if (document.hidden) stop();
    };
    if (!stream || document.hidden) {
      send({ type: 'SHARE_STATUS', status: 'noCamera' });
      return;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    const canvas = document.createElement('canvas');
    canvas.width = FRAME.width;
    canvas.height = FRAME.height;
    const ctx = canvas.getContext('2d');
    let socket: WebSocket | null = null;
    let timer = 0;
    let disposed = false;
    const enabled = () => !disposed && !document.hidden && actor.getSnapshot().context.sharing;
    const report = (status: ShareStatus) => {
      if (enabled() && actor.getSnapshot().context.shareStatus !== status)
        send({ type: 'SHARE_STATUS', status });
    };
    function connect() {
      if (!enabled() || !url) return;
      const id = crypto.randomUUID().replace(/-/g, '');
      const ws = new WebSocket(url);
      socket = ws;
      report('connecting');
      let lastReply = Date.now();
      ws.onmessage = (e) => {
        if (!enabled() || socket !== ws) return;
        const n = parseFrameAck(String(e.data), id);
        if (n !== null) {
          lastReply = Date.now();
          report(n ? 'live' : 'waiting');
        }
      };
      ws.onclose = () => {
        clearInterval(timer);
        if (!enabled()) return;
        report('offline');
        timer = window.setTimeout(connect, 2000);
      };
      timer = window.setInterval(() => {
        if (!enabled()) return;
        if (Date.now() - lastReply > 5000) return ws.close();
        if (
          !ctx ||
          ws.readyState !== WebSocket.OPEN ||
          ws.bufferedAmount ||
          video.readyState < 2 ||
          !video.videoWidth
        )
          return;
        ws.send(JSON.stringify(capture(ctx, video, id)));
      }, FRAME.interval);
    }
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', stop);
    void video.play().then(connect, () => report('noCamera'));
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', stop);
      clearTimeout(timer);
      socket?.close();
      video.srcObject = null;
    };
  }, [sharing, stream, actor, send]);
  return null;
}
