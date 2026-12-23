// Accounts with the face only: Sign up, Log in, Back, a face without an account. Synthetic hands, a fake face worker
// and a fake Supabase inside the browser: this proves the steps, not face recognition and not the real service.
// Runs on the dev server, because the test puts a test-pattern camera stream into the vision store. Usage: npm run e2e:account
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const port = 4181;
const base = `http://localhost:${port}/`;
const API = 'https://accounts.test';
const server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
  env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' },
});
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(base)).ok) break;
  } catch {
    /* starting */
  }
  await new Promise((r) => setTimeout(r, 200));
}
const exe =
  process.env.CHROMIUM_PATH ||
  ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome', '/opt/pw-browsers/chromium/chrome-linux/chrome'].find(existsSync);
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`);
};

/* the fake service: anonymous sign up, token refresh, one row per person and table */
const tables = {};
const sent = [];
let users = 0;
const token = (sub) => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, exp: Math.floor(Date.now() / 1000) + 3600, is_anonymous: true })}.c2ln`;
};
const user = (id) => ({ id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
async function service(route) {
  const req = route.request();
  const url = new URL(req.url());
  const json = (body, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  sent.push(`${req.method()} ${url.pathname} ${req.postData() ?? ''}`);
  if (url.pathname === '/auth/v1/signup') {
    const id = `00000000-0000-4000-8000-00000000000${++users}`;
    return json({ access_token: token(id), refresh_token: `r-${id}`, token_type: 'bearer', expires_in: 3600, user: user(id) });
  }
  const id = JSON.parse(Buffer.from((req.headers().authorization ?? '').split('.')[1] ?? 'e30', 'base64url')).sub;
  if (url.pathname === '/auth/v1/user') return json(user(id));
  const rows = (tables[url.pathname] ??= {});
  if (req.method() === 'POST') {
    const row = JSON.parse(req.postData());
    rows[row.user_id] = { ...rows[row.user_id], ...row };
    return route.fulfill({ status: 201, headers: cors });
  }
  return json(rows[id] ? [rows[id]] : []);
}

/* the fake face worker: `faces.seen` is the ID it recognises (null = unknown) */
const faces = { seen: null, next: 'P-aaaaaa' };
function worker(ws) {
  let shots = 0;
  ws.onMessage((m) => {
    const f = JSON.parse(String(m));
    const push = (o) => ws.send(JSON.stringify(o));
    push({ type: 'frame', ok: true, id: f.id, subscribers: 1 });
    if (!f.face) return;
    const presence = () => push({ type: 'presence', source: 'face', demo: false, userId: faces.seen });
    if (f.face.action === 'enroll') {
      shots++;
      if (shots < 3) return push({ type: 'faceStatus', status: shots === 1 ? 'first' : 'second' });
      if (shots > 3) return;
      faces.seen = faces.next;
      presence();
      return push({ type: 'faceStatus', status: 'enrolled' });
    }
    presence();
    push({ type: 'faceStatus', status: 'ready' });
  });
}

const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await ctx.route(`${API}/**`, service);
  await ctx.routeWebSocket(/\/frames$/, worker);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const play = (hands, ms) => page.evaluate(([h, t]) => window.__signscribe.play(h, t), [hands, ms]);
  const open = async () => {
    await page.goto(`${base}?dev=1&vision=mock`);
    await page.waitForFunction(() => window.__signscribe !== undefined);
    await page.evaluate(async () => {
      const { visionStore } = await import('/src/vision/store.ts');
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      visionStore.set({ status: 'running', stream });
    });
    await page.getByText('Welcome to SignScribe').waitFor();
  };
  const choose = async (text) => {
    const box = page.locator('main [data-dwell]', { hasText: text }).first();
    await box.waitFor({ timeout: 15000 });
    const r = await box.boundingBox();
    const h = await page.evaluate(([x, y]) => window.__signscribe.pointAt(x, y), [r.x + r.width / 2, r.y + r.height / 2]);
    await play([h], 1600);
    await play([], 400);
  };
  const seen = async (text) => {
    try {
      await page.locator('main').getByText(text).first().waitFor({ timeout: 15000 });
      return true;
    } catch {
      return false;
    }
  };
  const shot = (n) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/account-${n}.png` });

  await open();
  await shot('1-cards');
  check('no e-mail or password box anywhere', (await page.locator('input').count()) === 0);

  await choose('Log in');
  check('log in: an unknown face is told to sign up', await seen('We don’t know this face yet'));
  await shot('2-login-unknown');
  await play([{ pose: 'thumbsDown' }], 1500);
  await play([], 400);
  check('thumbs down goes back to the two cards', await seen('Welcome to SignScribe'));

  await choose('Sign up');
  check('sign up: asks before saving the face', await seen('Save my face ID?'));
  await shot('3-consent');
  await choose('I agree');
  check('sign up: after three samples asks "Is this you?"', await seen('Is this you?'));
  await shot('4-is-this-you');
  check('nothing was sent to the service before "That’s me"', sent.length === 0, sent.join(' | '));
  await choose('That’s me');
  check('the account is ready', await seen('Your account is ready'));
  await page.fill('input', 'Sara');
  await shot('5-ready');
  await choose('Continue');
  check('continue opens the normal welcome screen', await seen('Raise your open hand to start'));
  await page.waitForTimeout(1200);
  check('the name is saved', Object.values(tables['/rest/v1/profiles'] ?? {})[0]?.display_name === 'Sara');
  check('the settings are saved', Object.values(tables['/rest/v1/user_settings'] ?? {})[0]?.settings?.hand === 'right');

  // the person changed something on the account and comes back later
  const id = Object.keys(tables['/rest/v1/user_settings'] ?? {})[0];
  tables['/rest/v1/user_settings'][id].settings.textSize = 'xlarge';
  tables['/rest/v1/user_progress'] = { [id]: { user_id: id, screen: 6, place: 'Shop' } };
  await open();
  await choose('Log in');
  check('log in: the face is recognised', await seen('Is this you?'));
  await choose('That’s me');
  check('log in: greeted by name', await seen('Welcome back, Sara'));
  check('log in: told where they stopped', await seen(/Spelling · Shop/));
  check('log in: saved settings applied', (await page.evaluate(() => document.documentElement.dataset.textSize)) === 'xlarge');
  await shot('6-back');
  check('log in made no second account', users === 1);
  await choose('Sign out');
  check('sign out returns to the two cards', await seen('Welcome to SignScribe'));
  await choose('Log in');
  await choose('That’s me');
  check('the face still opens the account after a sign out', await seen('Welcome back, Sara'));

  // a face saved with the face tool before accounts existed
  faces.seen = 'P-bbbbbb';
  await open();
  await choose('Log in');
  await choose('That’s me');
  check('a known face without an account is offered one', await seen('Make my account'));
  await shot('7-no-account');
  await choose('Make my account');
  check('and gets it without saving the face again', await seen('Your account is ready'));

  check('no face ID was ever sent to the service', !sent.some((s) => /P-[ab]{6}/.test(s)));
  check('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('the run finished', false, String(e));
} finally {
  await browser.close();
  stopTool(server);
}
console.log(failed ? `${failed} account check(s) FAILED` : 'all account checks passed');
process.exit(failed ? 1 : 0);
