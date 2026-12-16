// Finished words: web app (browser) -> sentence server -> a subscriber standing in for the Unity AR app (plain TCP, the
// same subscribe line and JSON lines the Unity client uses). WORD_INFO=off, so nothing goes to the internet: the
// picture and explanation lookup is tested in tests/word-relay.test.ts with a fake Wikipedia.
// Usage: npm run build && npm run e2e:words
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const webPort = 4183;
const wsPort = 8803;
const tcpPort = 8804;
const exe =
  process.env.CHROMIUM_PATH ||
  [
    '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    '/opt/pw-browsers/chromium/chrome-linux/chrome',
  ].find(existsSync);

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', ['server/index.ts'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    WS_PORT: String(wsPort),
    TCP_PORT: String(tcpPort),
    SENTENCE_PROVIDER: 'offline',
    WORD_INFO: 'off',
    ALLOWED_ORIGINS: `http://localhost:${webPort}`,
  },
});
let serverOut = '';
server.stdout.on('data', (d) => (serverOut += d));
server.stderr.on('data', (d) => (serverOut += d));
const web = spawn('npx', ['vite', 'preview', '--port', String(webPort), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
const base = `http://localhost:${webPort}/`;
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(base)).ok && serverOut.includes('sentence server:')) break;
  } catch {
    /* starting */
  }
  await wait(200);
}

const lines = [];
const ar = net.createConnection(tcpPort, '127.0.0.1');
ar.setEncoding('utf8');
let buf = '';
ar.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    lines.push(JSON.parse(buf.slice(0, i)));
    buf = buf.slice(i + 1);
  }
});
ar.on('error', () => {});
await new Promise((r) => ar.on('connect', r));
ar.write('{"id":"unity-1","type":"subscribe","topic":"word"}\n');
await wait(200);

const browser = await chromium.launch({ executablePath: exe });
try {
  check(
    'the AR subscriber is acknowledged',
    lines[0]?.ok === true && lines[0]?.topic === 'word',
    JSON.stringify(lines[0]),
  );
  const page = await browser.newPage();
  // the dev replay to screen 11 adds four picture cards (HELLO, I, NEED, DOCTOR) right after the page loads, often
  // before the app's socket is open: none of them may be lost
  await page.goto(`${base}?dev=1&vision=off&server=ws://localhost:${wsPort}#11`);
  for (let i = 0; i < 25 && lines.filter((l) => l.type === 'word').length < 4; i++) await wait(200);
  const got = lines.filter((l) => l.type === 'word');
  check(
    'every finished word reaches the AR app once, in order',
    JSON.stringify(got.map((l) => l.word)) === '["HELLO","I","NEED","DOCTOR"]',
    got.map((l) => l.word).join(' '),
  );
  check(
    'each carries the place and how it was made; with WORD_INFO=off a plain note instead of a picture',
    got.every(
      (l) =>
        l.place === 'Clinic' &&
        l.source === 'card' &&
        l.alphabet === 'asl' &&
        l.info === null &&
        /switched off/.test(l.note),
    ),
  );
  check(
    'the server log has counts, never the words',
    /word #4 sent to 1 subscriber/.test(serverOut) && !/DOCTOR|HELLO/i.test(serverOut),
  );
  ar.destroy();
  await wait(200);
  check('the AR app leaving is noticed', /word subscriber left \(0 now\)/.test(serverOut));
} finally {
  await browser.close();
  stopTool(web);
  stopTool(server);
}
console.log(failed ? `${failed} check(s) FAILED` : 'all word checks passed');
process.exit(failed ? 1 : 0);
