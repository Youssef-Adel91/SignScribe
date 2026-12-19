// @vitest-environment node
import { once } from 'node:events';
import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { loadConfig } from '../server/config';
import { start } from '../server/index';
import { parseFacePush, parseRequest } from '../src/nlp/protocol';

const id = 'ab'.repeat(16);
const face = { type: 'presence', source: 'face', userId: 'p1', demo: false };
const emotion = { type: 'emotion', label: 'sad', confidence: 0.83, t: 100 };
const parse = (fields: object) => parseRequest(JSON.stringify({ id, ...fields }));

describe('face observations', () => {
  it('accepts a face without RSSI, loss of identity, and smoothed expressions', () => {
    for (const fields of [face, { ...face, userId: null }, emotion]) {
      expect(parse(fields)).toEqual({ ok: true, msg: { id, ...fields } });
      expect(parseFacePush(fields)).toEqual(fields);
    }
    expect(parse({ ...face, source: 'bluetooth', rssi: -61 }).ok).toBe(true);
    expect(parse({ ...face, source: 'bluetooth' }).ok).toBe(false);
  });
  it.each([
    { ...face, source: 'other' },
    { ...face, demo: true },
    { ...face, place: 'Work' },
    { ...face, rssi: -42 },
    { ...face, gender: 'male' },
    { ...face, userId: 'a b' },
    { ...face, userId: undefined },
    { ...emotion, label: 'frustrated' },
    { ...emotion, confidence: 1.01 },
    { ...emotion, confidence: -0.1 },
    { ...emotion, confidence: '0.5' },
    { ...emotion, t: -1 },
    { ...emotion, t: 1.5 },
    { ...emotion, photo: 'oops' },
    { type: 'faceStatus', status: 'bogus' },
  ])('rejects invalid input %j', (fields) => {
    expect(parse(fields).ok).toBe(false);
    expect(parseFacePush(fields)).toBeNull();
  });
  it('routes TCP observations only to the opted-in WebSocket, without logging or changing Bluetooth', async () => {
    const logs: string[] = [];
    const srv = await start({ ...loadConfig({}), wsPort: 0, tcpPort: 0 }, (l) => logs.push(l));
    async function connect(path = '') {
      const socket = new WebSocket('ws://127.0.0.1:' + srv.wsPort + path, {
        origin: 'http://localhost:5173',
      });
      await once(socket, 'open');
      return socket;
    }
    const tcp = net.createConnection(srv.tcpPort, '127.0.0.1');
    try {
      await once(tcp, 'connect');
      const tab = await connect('/frames');
      const other = await connect('/frames');
      const publish = async (ws: WebSocket, id: string, options: unknown) => {
        ws.send(
          JSON.stringify({
            type: 'frame',
            id,
            jpegBase64: '/9j/AAAA/9k=',
            w: 320,
            h: 240,
            t: 100,
            face: options,
          }),
        );
        const [ack] = await once(ws, 'message');
        return JSON.parse(String(ack));
      };
      const opts = { identify: true, expressions: true, action: 'watch' };
      const worker = net.createConnection(srv.tcpPort, '127.0.0.1');
      await once(worker, 'connect');
      worker.write(
        JSON.stringify({ id: 'sub', type: 'subscribe', topic: 'frame', consumer: 'face' }) + '\n',
      );
      expect(JSON.parse(String((await once(worker, 'data'))[0])).ok).toBe(true);
      expect((await publish(tab, id, undefined)).subscribers).toBe(0);
      const first = once(worker, 'data');
      expect((await publish(tab, id, opts)).subscribers).toBe(1);
      expect(JSON.parse(String((await first)[0])).face).toEqual(opts);
      worker.destroy();
      await publish(other, 'cd'.repeat(16), opts);
      const browser = await connect();
      const received: string[] = [];
      other.on('message', (d) => received.push(String(d)));
      browser.on('message', (d) => received.push(String(d)));
      async function send(fields: object) {
        tcp.write(JSON.stringify({ id, ...fields }) + '\n');
        const [data] = await once(tcp, 'data');
        return JSON.parse(String(data));
      }
      for (const event of [face, emotion]) {
        const next = once(tab, 'message');
        expect(await send(event)).toEqual({ ok: true, id, type: event.type });
        expect(JSON.parse(String((await next)[0]))).toEqual(event);
      }
      const next = once(browser, 'message');
      await send({ type: 'presence', userId: 'bt', place: 'Clinic', rssi: -50 });
      await next;
      expect(received.map((d) => JSON.parse(d).userId)).toEqual(['bt']);
      await publish(tab, id, { ...opts, expressions: false });
      expect((await send(emotion)).ok).toBe(false);
      await publish(tab, id, undefined);
      expect((await send(face)).ok).toBe(false);
      expect(logs.join(' ')).not.toMatch(/p1|sad/);
      expect((await send({ ...face, id: 'ef'.repeat(16) })).ok).toBe(false);
    } finally {
      tcp.destroy();
      await srv.close();
    }
  });
});
