export interface Config {
  host: string;
  wsPort: number;
  tcpPort: number;
  apiKey: string;
  model: string;
  /** exact origins allowed to open a WebSocket; '*' = any */
  origins: string[];
  llmTimeoutMs: number;
  /** requests allowed per connection in a 10 s window */
  rateLimit: number;
  /** requests allowed from ALL connections together in a 10 s window (protects the API budget) */
  globalRateLimit: number;
  /** WebSocket + TCP connections open at the same time; more are refused */
  maxConnections: number;
  /** presence messages (Bluetooth scanner) accepted from everyone together in a 10 s window */
  presenceRateLimit: number;
  /** letters from the dollarpy client accepted from everyone together in a 10 s window */
  letterRateLimit: number;
  /** actions (body or object) from other programs accepted from everyone together in a 10 s window */
  actionRateLimit: number;
  /** gaze estimates from other programs (tools/gaze/run_gaze.py) accepted in a 10 s window (about 15 a second is normal) */
  gazeRateLimit: number;
  /** a letter that reached no app is kept this long for the next app that connects (0 = never) */
  letterHoldMs: number;
  /** folder for users' own words (content by context), one JSON file per user; git-ignored. Empty = content off */
  contentDir: string;
  /** a presence that is not refreshed for this long is forgotten (the scanner sends a heartbeat) */
  presenceTtlMs: number;
  /** finished words from the apps, everyone together in a 10 s window */
  wordRateLimit: number;
  /** picture and explanation of a finished word for the AR app: 'wikipedia' (default) or 'off' (never online) */
  wordInfo: 'wikipedia' | 'off';
  wordInfoTimeoutMs: number;
  /** 'anthropic' (needs a key), 'offline' (rules only) or 'fake' (deterministic, for tests) */
  provider: 'anthropic' | 'offline' | 'fake';
}

const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d;
};

/** Reads the environment (.env is loaded by `node --env-file-if-exists`). Nothing here is ever sent to a client. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const apiKey = (env.ANTHROPIC_API_KEY ?? '').trim();
  const asked = (env.SENTENCE_PROVIDER ?? '').trim();
  const provider =
    asked === 'fake' ? 'fake' : asked === 'offline' ? 'offline' : apiKey ? 'anthropic' : 'offline';
  return {
    host: env.HOST?.trim() || '127.0.0.1',
    wsPort: num(env.WS_PORT, 8787),
    tcpPort: num(env.TCP_PORT, 8788),
    apiKey,
    model: env.SENTENCE_MODEL?.trim() || 'claude-haiku-4-5-20251001',
    origins: (
      env.ALLOWED_ORIGINS ??
      'http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173,http://127.0.0.1:4173'
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    llmTimeoutMs: num(env.LLM_TIMEOUT_MS, 4000),
    rateLimit: num(env.RATE_LIMIT, 20),
    globalRateLimit: num(env.GLOBAL_RATE_LIMIT, 100),
    maxConnections: num(env.MAX_CONNECTIONS, 30),
    presenceRateLimit: num(env.PRESENCE_RATE_LIMIT, 10),
    presenceTtlMs: num(env.PRESENCE_TTL_MS, 15000),
    letterRateLimit: num(env.LETTER_RATE_LIMIT, 10),
    actionRateLimit: num(env.ACTION_RATE_LIMIT, 10),
    gazeRateLimit: num(env.GAZE_RATE_LIMIT, 300),
    letterHoldMs: num(env.LETTER_HOLD_MS, 5000),
    wordRateLimit: num(env.WORD_RATE_LIMIT, 20),
    wordInfo: (env.WORD_INFO ?? '').trim().toLowerCase() === 'off' ? 'off' : 'wikipedia',
    wordInfoTimeoutMs: num(env.WORD_INFO_TIMEOUT_MS, 4000),
    contentDir: env.CONTENT_DIR === undefined ? 'server/data/content' : env.CONTENT_DIR.trim(),
    provider,
  };
}
