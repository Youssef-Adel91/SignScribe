// Gaze mode and body actions in a browser, with NO face model and NO camera: the app with ?gaze=1 in the mock vision mode,
// the real server, a real TCP "action" message. Checks the parts around the face model (panel, comfort toggles, heatmap layer,
// the calm note, the action notice and help). It proves the logic and the screens, NOT the gaze accuracy (that needs a real
// face: docs/GAZE.md, "How to measure it").
// Usage: npm run build && npm run e2e:gaze
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const previewPort = 4186;
const wsPort = 8797;
const tcpPort = 8798;
const base = `http://localhost:${previewPort}/`;
const preview = spawn('npx', ['vite', 'preview', '--port', String(previewPort), '--strictPort'], { cwd: root, stdio: 'ignore' });
const server = spawn('node', ['server/index.ts'], {
  cwd: root,
  env: { ...process.env, SENTENCE_PROVIDER: 'offline', WS_PORT: String(wsPort), TCP_PORT: String(tcpPort), ALLOWED_ORIGINS: base.slice(0, -1) },
  stdio: 'ignore',
});
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(base)).ok && (await fetch(`http://127.0.0.1:${wsPort}/health`)).ok) break;
  } catch {
    /* starting */
  }
  await new Promise((r) => setTimeout(r, 200));
}
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`);
};
const sendAction = (over = {}) =>
  new Promise((res, rej) => {
    const s = net.createConnection(tcpPort, '127.0.0.1');
    s.setEncoding('utf8');
    s.on('data', (d) => (s.end(), res(JSON.parse(d.trim()))));
    s.on('error', rej);
    s.write(JSON.stringify({ id: 'a1', type: 'action', kind: 'skeleton', name: 'wave', score: 0.9, source: 'dollarpy', demo: true, ...over }) + '\n');
  });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome', '/opt/pw-browsers/chromium/chrome-linux/chrome'].find(existsSync),
});
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?dev=1&vision=mock&gaze=1&server=ws://localhost:${wsPort}#14`);
  await page.waitForSelector('[data-screen="14"]');
  await page.waitForFunction(() => window.__gaze !== undefined && window.__signscribe !== undefined);

  check('the gaze panel is there and says it is waiting for a camera (mock mode has none)',
    /Gaze · waiting/.test((await page.textContent('[data-testid="gaze-panel"]')) ?? ''));
  check('the comfort screen shows the eye helpers, with "Off" selected by default',
    await page.evaluate(() => {
      const g = document.querySelector('#q-gaze')?.closest('section');
      return !!g && /selected/.test([...g.querySelectorAll('li')].find((l) => /Hand only/.test(l.textContent))?.textContent ?? '');
    }));

  // choose "Both" by pointing and holding, like a person
  const box = await page.evaluate(() => {
    const li = [...document.querySelectorAll('#q-gaze ~ ul li, #q-gaze + ul li')].find((l) => /Both/.test(l.textContent));
    const r = li?.getBoundingClientRect();
    return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  check('the "Both" tile can be found', !!box);
  await page.evaluate(({ x, y }) => window.__signscribe.play([window.__signscribe.pointAt(x, y)], 2500), box);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}'));
  check('choosing it by point-and-hold turns both helpers on and saves them', saved.gazeHints === true && saved.gazeAway === true, JSON.stringify(saved));

  // heatmap layer from points in memory (generated points, not a person's gaze)
  await page.evaluate(() => {
    for (let i = 0; i < 200; i++) window.__gaze.log.record(14, 0.5 + (Math.random() - 0.5) * 0.02, 0.5 + (Math.random() - 0.5) * 0.02, i);
    window.__gaze.set({ showHeat: true, logSize: 200 });
  });
  await page.waitForSelector('[data-testid="gaze-heat"]');
  await page.waitForTimeout(700);
  const alpha = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="gaze-heat"]');
    const px = (x, y) => c.getContext('2d').getImageData(x, y, 1, 1).data[3];
    return { centre: px(c.width / 2, c.height / 2), corner: px(5, 5) };
  });
  check('the heatmap is drawn where the points are and transparent elsewhere', alpha.centre > 100 && alpha.corner === 0, JSON.stringify(alpha));
  check('the heatmap layer never takes a click', (await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="gaze-heat"]')).pointerEvents)) === 'none');
  await page.evaluate(() => window.__gaze.set({ showHeat: false }));
  check('turning the heatmap off removes the layer', (await page.$('[data-testid="gaze-heat"]')) === null);

  await page.evaluate(() => window.__gaze.set({ awayNote: true }));
  check('the calm "still there?" note shows and says nothing alarming', /Still there\?/.test((await page.textContent('[data-testid="gaze-away-note"]')) ?? ''));
  await page.evaluate(() => window.__gaze.set({ awayNote: false }));

  // distance correction: the panel says how far the head is from the calibration, and keeps quiet when it is too far
  check('the distance correction is on by default', await page.evaluate(() => window.__gaze.state.correct === true));
  await page.evaluate(() => window.__gaze.set({ hasModel: true, ratio: 0.5 }));
  check('the panel says the head is closer than at the calibration, with the percentage',
    /distance now 50% of the calibration \(closer\)/.test((await page.textContent('[data-testid="gaze-ratio"]')) ?? ''));
  await page.evaluate(() => window.__gaze.set({ moved: true }));
  check('when the head is too far from the calibration the panel says the gaze is off for now and what to do',
    /switched off for now[\s\S]*Calibrate again/.test((await page.textContent('[data-testid="gaze-moved"]')) ?? ''));
  await page.evaluate(() => window.__gaze.set({ moved: false, ratio: 1 }));
  check('the warning goes away when the head is back', (await page.$('[data-testid="gaze-moved"]')) === null);
  await page.evaluate(() =>
    window.__gaze.set({
      phase: 'report',
      report: { n: 100, meanPx: 400, medianPx: 380, meanDeg: 8, width: 1536, height: 791, screenCm: 34, distanceCm: 60,
        corrected: { meanPx: 150, medianPx: 140, meanDeg: 3 }, ratio: 0.55 },
    }));
  const rep = (await page.textContent('[data-testid="gaze-report"]')) ?? '';
  check('the test report shows both numbers side by side and the distance during the test',
    /mean error 400 px/.test(rep) && /With the distance correction: mean 150 px/.test(rep) && /55% of the/.test(rep), rep);
  await page.evaluate(() => window.__gaze.set({ report: null, phase: 'idle', hasModel: false, ratio: null }));

  // a body action from another program: a wave opens help, the same wave again is ignored
  const ack = await sendAction();
  check('the server accepts a body action', ack.ok === true, JSON.stringify(ack));
  await page.waitForSelector('[data-testid="action-notice"]', { timeout: 5000 });
  check('the app says what it saw and that it acted', /Demo Body action: wave \(done\)/.test((await page.textContent('[data-testid="action-notice"]')) ?? ''));
  check('a wave opens the help screen', await page.evaluate(() => !!document.querySelector('[data-screen="13"]')));
  await sendAction({ id: 'a2' });
  await page.waitForTimeout(400);
  check('the same wave again right away is ignored (help stays open, no flip back)', await page.evaluate(() => !!document.querySelector('[data-screen="13"]')) && /ignored/.test((await page.textContent('[data-testid="action-notice"]')) ?? ''));

  // without ?gaze=1 nothing of this exists
  const plain = await ctx.newPage();
  await plain.goto(`${base}?dev=1&vision=mock#14`);
  await plain.waitForSelector('[data-screen="14"]');
  check('without ?gaze=1 there is no gaze panel and no eye helpers on the comfort screen',
    (await plain.$('[data-testid="gaze-panel"]')) === null && (await plain.$('#q-gaze')) === null);

  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  stopTool(server);
  stopTool(preview);
}
console.log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);
