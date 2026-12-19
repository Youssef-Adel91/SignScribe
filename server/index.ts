import { createServer } from 'node:http';
import { createServer as createTcp } from 'node:net';
import { WebSocketServer } from 'ws';
import { LIMITS, type ContextPush } from '../src/nlp/protocol.ts';
import { loadConfig, type Config } from './config.ts';
import { RateLimiter, both, handleMessage } from './handler.ts';
import { AnthropicProvider, FakeProvider, type SentenceProvider } from './llm.ts';
import { ActionRelay } from './actions.ts';
import { GazeRelay } from './gaze.ts';
import { FRAME } from '../src/nlp/frames.ts';
import { FrameBridge } from './frames.ts';
import { LetterRelay } from './letters.ts';
import { PresenceStore } from './presence.ts';
import { ContentStore } from './store/contentStore.ts';
import { SentenceService } from './sentences.ts';
import { WordInfoService, type FetchLike } from './wordInfo.ts';
import { WordRelay } from './words.ts';
import { selfTest, type SelfTest } from './selftest.ts';

export function makeProvider(c: Config): SentenceProvider | null {
  if (c.provider === 'anthropic') return new AnthropicProvider(c.apiKey, c.model);
  if (c.provider === 'fake') return new FakeProvider();
  return null;
}

export interface Running {
  wsPort: number;
  tcpPort: number;
  close(): Promise<void>;
}

/**
 * Two doors to one service: WebSocket for the browser app (browsers cannot open raw sockets) and a plain
 * TCP socket with one JSON message per line, for clients written like the lab's Python socket client.
 * It listens on 127.0.0.1 unless HOST says otherwise.
 */
export async function start(
  config: Config = loadConfig(),
  log: (line: string) => void = (l) => console.log(l),
  deps: { selfTest?: () => Promise<SelfTest>; fetch?: FetchLike } = {},
): Promise<Running> {
  // with a key, ask the API once now: a wrong model name or key must be loud, not a silent fallback
  let llm: SelfTest | null = null;
  if (config.provider === 'anthropic') {
    llm = await (deps.selfTest ?? (() => selfTest(config.apiKey, config.model)))();
    if (llm.ok) log(`language model check: ok (${config.model})`);
    else {
      log(`!!! WARNING: the language model does not work (${llm.kind}): ${llm.message}`);
      log('!!! Every sentence will come from the offline rules until this is fixed.');
    }
  }
  const service = new SentenceService({
    provider: makeProvider(config),
    timeoutMs: config.llmTimeoutMs,
    log,
  });

  const presence = new PresenceStore(config.presenceTtlMs, config.presenceRateLimit, log);
  const letters = new LetterRelay(config.letterRateLimit, config.letterHoldMs, log);
  const words = new WordRelay(
    new WordInfoService({
      mode: config.wordInfo,
      timeoutMs: config.wordInfoTimeoutMs,
      fetch: deps.fetch,
    }),
    config.wordRateLimit,
    log,
  );
  if (config.wordInfo === 'off')
    log('word pictures and explanations: off (WORD_INFO=off); the AR app shows the word only');
  const content = config.contentDir
    ? new ContentStore(config.contentDir, undefined, log)
    : undefined;
  if (content) log(`users' words: ${config.contentDir} (git-ignored)`);
  const actions = new ActionRelay(config.actionRateLimit, log);
  const gaze = new GazeRelay(config.gazeRateLimit, log);

  // ---- WebSocket (+ /health)
  const http = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          provider: config.provider,
          languageModel: llm === null ? 'not used' : llm.ok ? 'ok' : `failed: ${llm.kind}`,
          // counts only: lets a test or a launcher wait until the app's WebSocket is really connected
          webSocketClients: wss.clients.size,
          lettersRelayed: letters.relayed,
          wordSubscribers: words.subscriberCount,
        }),
      );
    } else {
      res.writeHead(404).end();
    }
  });
  // limits for the whole server: one busy or hostile client must not use up the API budget or the sockets
  const globalLimiter = new RateLimiter(config.globalRateLimit);
  const sockets = new Set<import('node:net').Socket>();
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(config.host);
  const bridge = new FrameBridge();
  const cameras = new WebSocketServer({ noServer: true, maxPayload: FRAME.maxBytes });
  const open = () => wss.clients.size + cameras.clients.size + sockets.size;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: LIMITS.maxMessage,
    verifyClient: ({ origin }: { origin?: string }) =>
      config.origins.includes('*') || (!!origin && config.origins.includes(origin)),
  });
  // Keep the larger JPEG budget away from the text endpoint. Never allow a network
  // server or a wildcard origin to opt a browser into camera sharing.
  http.on('upgrade', (request, socket, head) => {
    if (request.url !== '/frames') {
      wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
      return;
    }
    const origin = request.headers.origin;
    if (
      !loopback ||
      !origin ||
      !config.origins.includes(origin) ||
      !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin) ||
      open() >= config.maxConnections
    ) {
      socket.destroy();
      return;
    }
    cameras.handleUpgrade(request, socket, head, (ws) => {
      bridge.publish(ws, both(new RateLimiter(24), globalLimiter));
    });
  });
  const pushContext = (socket: import('ws').WebSocket, p = presence.current()) => {
    if (socket.readyState !== socket.OPEN) return;
    const msg: ContextPush = {
      type: 'context',
      userId: p.userId,
      place: p.place,
      demo: p.demo,
      gender: p.gender,
    };
    socket.send(JSON.stringify(msg));
  };
  // every connected app hears about a change at once; a new app hears the current state when it connects
  presence.subscribe((p) => {
    for (const c of wss.clients) pushContext(c, p);
  });
  letters.subscribe((l) => {
    let sent = 0;
    for (const c of wss.clients)
      if (c.readyState === c.OPEN) {
        c.send(JSON.stringify(l));
        sent++;
      }
    return sent;
  });
  actions.subscribe((a) => {
    let sent = 0;
    for (const c of wss.clients)
      if (c.readyState === c.OPEN) {
        c.send(JSON.stringify(a));
        sent++;
      }
    return sent;
  });
  gaze.subscribe((g) => {
    let sent = 0;
    for (const c of wss.clients)
      if (c.readyState === c.OPEN) {
        c.send(JSON.stringify(g));
        sent++;
      }
    return sent;
  });
  const expiry = setInterval(() => presence.tick(), 1000);
  expiry.unref();
  wss.on('connection', (socket) => {
    if (open() > config.maxConnections) {
      socket.close(1013, 'server busy'); // 1013: try again later
      return;
    }
    if (presence.current().userId || presence.current().place) pushContext(socket);
    const late = letters.takeHeld();
    if (late) socket.send(JSON.stringify(late));
    const limiter = both(new RateLimiter(config.rateLimit), globalLimiter);
    let unsubscribe: (() => void) | null = null;
    const subscribe = () => {
      unsubscribe ??= words.subscribe(
        (w) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(w)),
      );
      return true;
    };
    socket.on('message', (data) => {
      void handleMessage(data.toString(), service, limiter, Date.now(), {
        presence,
        letters,
        words,
        subscribe,
        content,
        actions,
        gaze,
      }).then((out) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(out)));
    });
    socket.on('close', () => unsubscribe?.());
    socket.on('error', () => {});
  });

  // ---- plain TCP, one JSON message per line
  const tcp = createTcp((socket) => {
    if (open() >= config.maxConnections) {
      socket.end(
        JSON.stringify({
          id: '',
          ok: false,
          error: 'rate_limited',
          message: 'server busy, try again later',
        }) + '\n',
      );
      return;
    }
    sockets.add(socket);
    socket.setEncoding('utf8');
    const limiter = both(new RateLimiter(config.rateLimit), globalLimiter);
    let unsubscribe: (() => void) | null = null;
    // the Unity AR app (unity/) subscribes to 'word' over this socket: one JSON line per finished word
    const subscribe = () => {
      unsubscribe ??= words.subscribe(
        (w) => !socket.destroyed && socket.write(JSON.stringify(w) + '\n'),
      );
      return true;
    };
    let buf = '';
    socket.on('data', (chunk: string) => {
      buf += chunk;
      if (buf.length > LIMITS.maxMessage * 2 && !buf.includes('\n')) {
        socket.end(
          JSON.stringify({ id: '', ok: false, error: 'too_large', message: 'message too large' }) +
            '\n',
        );
        return;
      }
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line)
          void handleMessage(line, service, limiter, Date.now(), {
            presence,
            letters,
            words,
            subscribe,
            content,
            actions,
            gaze,
            subscribeFrames: loopback ? (face) => bridge.subscribe(socket, face) : undefined,
            face: loopback ? (msg) => bridge.reply(msg) : undefined,
          }).then((out) => !socket.destroyed && socket.write(JSON.stringify(out) + '\n'));
      }
    });
    socket.on('close', () => {
      sockets.delete(socket);
      unsubscribe?.();
    });
    socket.on('error', () => {});
  });

  await new Promise<void>((r) => http.listen(config.wsPort, config.host, r));
  await new Promise<void>((r) => tcp.listen(config.tcpPort, config.host, r));
  const wsPort = (http.address() as import('node:net').AddressInfo).port;
  const tcpPort = (tcp.address() as import('node:net').AddressInfo).port;
  if (!loopback && config.provider === 'anthropic')
    log(
      `!!! WARNING: HOST=${config.host} makes the server reachable from the network while it holds your API key. Anyone who can connect spends your quota. Use 127.0.0.1, or put it behind a proxy that checks who is calling (server/README.md).`,
    );
  if (config.origins.includes('*') && config.provider === 'anthropic')
    log(
      '!!! WARNING: ALLOWED_ORIGINS=* lets any web page use your API key through this server (and the plain TCP socket has no origin check at all).',
    );
  log(
    `sentence server: WebSocket ws://${config.host}:${wsPort}, TCP ${config.host}:${tcpPort}, provider ${config.provider}`,
  );

  return {
    wsPort,
    tcpPort,
    async close() {
      clearInterval(expiry);
      for (const c of wss.clients) c.terminate();
      for (const c of cameras.clients) c.terminate();
      for (const s of sockets) s.destroy();
      await new Promise<void>((r) => cameras.close(() => r()));
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => http.close(() => r()));
      await new Promise<void>((r) => tcp.close(() => r()));
    },
  };
}

// run directly: node server/index.ts
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const config = loadConfig();
  if (config.provider === 'offline')
    console.log(
      'No ANTHROPIC_API_KEY: answering with the offline rules only (set it in .env to use the language model).',
    );
  start(config).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
