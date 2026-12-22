import type { Socket } from 'node:net';
import type { WebSocket } from 'ws';
import type { FaceRequest } from '../src/nlp/protocol.ts';
import { parseFrame, type FaceOptions } from '../src/nlp/frames.ts';
import type { Limiter } from './handler.ts';

/** Each publisher owns a short-lived channel. No replay and no queue for slow readers. */
export class FrameBridge {
  private readers = new Map<Socket, boolean>();
  private publishers = new Map<string, { socket: WebSocket; options?: FaceOptions }>();

  /** Results go only to the publisher that requested this analysis. No identity history. */
  reply({ id, ...event }: FaceRequest): boolean {
    const channel = this.publishers.get(id);
    if (!channel?.options) return false;
    const { socket, options } = channel;
    if (event.type === 'presence' && !options.identify && options.action !== 'enroll') return false;
    if (event.type === 'emotion' && !options.expressions) return false;
    if (socket.readyState !== socket.OPEN || socket.bufferedAmount > 4096) return false;
    socket.send(JSON.stringify(event));
    return true;
  }

  subscribe(reader: Socket, face: boolean) {
    if (this.readers.has(reader)) return;
    this.readers.set(reader, face);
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
      session = frame.id;
      const { face, ...picture } = frame;
      this.publishers.set(session, { socket, options: face });
      const line = JSON.stringify(picture) + '\n';
      const faceLine = face ? JSON.stringify(frame) + '\n' : null;
      let subscribers = 0;
      for (const [reader, forFace] of this.readers) {
        if (forFace && !faceLine) continue;
        if (!reader.writable || reader.writableLength || reader.writableNeedDrain) continue;
        reader.write(forFace && faceLine ? faceLine : line);
        subscribers++;
      }
      socket.send(JSON.stringify({ type: 'frame', ok: true, id: session, subscribers }));
    });
  }
}
