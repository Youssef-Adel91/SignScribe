import type { Socket } from 'node:net';
import type { WebSocket } from 'ws';
import { parseFrame } from '../src/nlp/frames.ts';
import type { Limiter } from './handler.ts';

/** Each publisher owns a short-lived channel. No replay and no queue for slow readers. */
export class FrameBridge {
  private readers = new Set<Socket>();
  private publishers = new Map<string, WebSocket>();

  subscribe(reader: Socket) {
    if (this.readers.has(reader)) return;
    this.readers.add(reader);
    reader.once('close', () => this.readers.delete(reader));
  }

  publish(socket: WebSocket, limiter: Limiter) {
    let session: string | undefined;
    socket.on('error', () => {});
    socket.once('close', () => {
      if (session) this.publishers.delete(session);
    });
    socket.on('message', (data, binary) => {
      if (binary || !limiter.allow(Date.now())) return socket.close(1008, 'invalid stream');
      const frame = parseFrame(data.toString());
      if (!frame || (session ? session !== frame.id : this.publishers.has(frame.id))) {
        socket.close(1008, 'invalid frame');
        return;
      }
      if (!session) {
        session = frame.id;
        this.publishers.set(session, socket);
      }
      const line = JSON.stringify(frame) + '\n';
      let subscribers = 0;
      for (const reader of this.readers) {
        if (!reader.writable || reader.writableLength || reader.writableNeedDrain) continue;
        reader.write(line);
        subscribers++;
      }
      socket.send(JSON.stringify({ type: 'frame', ok: true, id: session, subscribers }));
    });
  }
}
