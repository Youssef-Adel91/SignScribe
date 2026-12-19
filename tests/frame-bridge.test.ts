// @vitest-environment node
import { once } from 'node:events';
import net from 'node:net';
import { WebSocket } from 'ws';
import { describe, expect, it } from 'vitest';
import { start } from '../server/index';
import { loadConfig } from '../server/config';
import { parseFrame, parseFrameAck, FRAME } from '../src/nlp/frames';
import { parseRequest } from '../src/nlp/protocol';

const frame = {
  type: 'frame',
  id: 'ac'.repeat(16),
  jpegBase64: '/9j/AAAA/9k=',
  w: 320,
  h: 240,
  t: 100,
};
const sub = { type: 'subscribe', topic: 'frame', id: 'python' };
const origin = 'http://localhost:5173';

describe('local camera bridge', () => {
  it('strictly limits frames and subscriptions, preserving the original text budget', () => {
    expect(parseFrame(JSON.stringify(frame))).toEqual(frame);
    for (const extra of [
      { id: '' },
      { w: 1280 },
      { jpegBase64: 'not jpeg' },
      { t: -1 },
      { address: 'x' },
      { type: 'suggest' },
    ]) {
      expect(parseFrame(JSON.stringify({ ...frame, ...extra }))).toBeNull();
    }
    expect(parseFrame(' '.repeat(FRAME.maxBytes + 1))).toBeNull();
    expect(parseRequest(JSON.stringify(frame)).ok).toBe(false);
    expect(parseRequest(JSON.stringify(sub)).ok).toBe(true);
    expect(parseRequest(JSON.stringify({ ...sub, topic: 'other' })).ok).toBe(false);
    expect(parseRequest(JSON.stringify({ ...sub, extra: 1 })).ok).toBe(false);
    expect(parseFrameAck('{}', frame.id)).toBeNull();
  });
  it('sends only to subscribed TCP sockets, drops old frames and does not log the image', async () => {
    const log: string[] = [];
    const srv = await start({ ...loadConfig({}), wsPort: 0, tcpPort: 0 }, (s) => log.push(s));
    const reader = net.createConnection(srv.tcpPort, '127.0.0.1');
    const observer = net.createConnection(srv.tcpPort, '127.0.0.1');
    const camera = new WebSocket('ws://127.0.0.1:' + srv.wsPort + '/frames', { origin });
    const seen: string[] = [];
    observer.on('data', (d) => seen.push(String(d)));
    try {
      await once(camera, 'open');
      async function publish() {
        camera.send(JSON.stringify(frame));
        const [data] = await once(camera, 'message');
        return parseFrameAck(String(data), frame.id);
      }
      expect(await publish()).toBe(0);
      reader.write(JSON.stringify(sub) + '\n');
      const [ack] = await once(reader, 'data');
      expect(JSON.parse(String(ack))).toEqual({ id: 'python', type: 'subscribe', ok: true });
      const next = once(reader, 'data');
      expect(await publish()).toBe(1);
      expect(JSON.parse(String((await next)[0]))).toEqual(frame);
      expect(seen).toEqual([]);
      expect(log.join('')).not.toContain(frame.jpegBase64);
      camera.send('bad input');
      expect((await once(camera, 'close'))[0]).toBe(1008);
    } finally {
      reader.destroy();
      observer.destroy();
      camera.terminate();
      await srv.close();
    }
  });
  it('will not use a wildcard origin for camera sharing', async () => {
    const srv = await start({ ...loadConfig({}), origins: ['*'], wsPort: 0, tcpPort: 0 }, () => {});
    try {
      const ws = new WebSocket('ws://127.0.0.1:' + srv.wsPort + '/frames', { origin });
      await expect(once(ws, 'open')).rejects.toThrow();
    } finally {
      await srv.close();
    }
  });
});
