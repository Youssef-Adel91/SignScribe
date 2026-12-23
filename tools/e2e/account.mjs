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
const asked = { expressions: false, without: false };
const faces = { seen: null, next: 'P-aaaaaa' };
function worker(ws) {
  let shots = 0;
  let count = 0;
  ws.onMessage((m) => {
    const f = JSON.parse(String(m));
    const push = (o) => ws.send(JSON.stringify(o));
    push({ type: 'frame', ok: true, id: f.id, subscribers: 1 });
    if (!f.face) return;
    if (faces.several) return push({ type: 'faceStatus', status: 'multiple' });
    if (faces.flicker) {
      faces.seen = faces.flicker[count++ % faces.flicker.length];
      if (faces.seen === 'none') return push({ type: 'faceStatus', status: 'noFace' });
    }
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
    if (f.face.expressions) asked.expressions = true;
    else asked.without = true;
    if (f.face.expressions && faces.mood && faces.seen)
      return push({ type: 'emotion', label: faces.mood, confidence: 0.9, t: Date.now() });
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
  await choose('Save and log in');
  check('after sign up: Log in sees the face and says Welcome with the name', await seen('Welcome, Sara'));
  check('the name is saved', Object.values(tables['/rest/v1/profiles'] ?? {})[0]?.display_name === 'Sara');
  const sara = Object.keys(tables['/rest/v1/profiles'] ?? {})[0];

  // Sara changes her settings
  check('expressions are not read before someone is logged in', asked.without);
  const size = () => page.evaluate(() => document.documentElement.dataset.textSize);
  const settings = (id) => tables['/rest/v1/user_settings']?.[id]?.settings;
  await choose('Continue');
  check('continue opens the normal welcome screen', await seen('Raise your open hand to start'));
  await page.locator('header').getByText('Sara').waitFor();
  const sim = async (...names) => {
    for (const name of names) await page.getByRole('button', { name, exact: true }).click();
    await page.waitForTimeout(300);
  };
  await sim('Wake (open hand 2 s)', 'Checks passed', 'Thumbs up', 'Text extra large');
  check('Sara picked extra large text', (await size()) === 'xlarge', await size());

  await sim('Thumbs down', 'Thumbs down');
  check('expressions work without being chosen', asked.expressions);
  faces.mood = 'happy';
  check('the chip shows the guess', await page.locator('header').getByText('camera guess: happy').waitFor({ timeout: 8000 }).then(() => true, () => false));
  await sim('Checks passed', 'Thumbs up');
  await choose('Camera tools');
  check('settings: no switches for face, expressions or calm', await seen('Camera and saved faces') && (await page.locator('main [data-dwell]').allTextContents()).join('|') === 'Forget all faces|Stop sharing|Back to comfort');
  await shot('8-settings');
  await choose('Back to comfort');
  await sim('Thumbs up', 'Thumbs up', 'Thumbs up');
  faces.mood = 'sad';
  await page.waitForTimeout(4000);
  check('a sad guess alone offers nothing', !(await page.locator('main').getByText('Try it').isVisible()));
  await sim('Hand lost', 'Hand back');
  check('with a spelling problem the calm card appears by itself and asks', await seen('Try it'));
  await shot('9-calm');
  await choose('Try it');
  check('and changes the screen only after "Try it"', await seen('Undo calm mode'));
  faces.mood = null;
  await sim('Thumbs down', 'Thumbs down', 'Thumbs down', 'Thumbs down', 'Thumbs down');
  faces.several = true;
  check('the chip says when there is more than one face', await page.locator('header').getByText('more than one face').waitFor({ timeout: 8000 }).then(() => true, () => false));
  faces.several = false;

  // her friend, who has no account, sits down: no reload
  faces.seen = null;
  check('an unknown face closes Sara’s account', await seen('We don’t know this face yet'));
  check('and does not get her settings', (await size()) === 'normal', await size());
  check('her last change was saved first', settings(sara)?.textSize === 'xlarge');
  faces.next = 'P-bbbbbb';
  await choose('Sign up');
  await choose('I agree');
  await seen('Is this you?');
  await choose('That’s me');
  await seen('Your account is ready');
  await page.fill('input', 'Omar');
  await choose('Save and log in');
  check('the friend is greeted by his own name', await seen('Welcome, Omar'));
  check('and starts with the default settings', (await size()) === 'normal');
  await choose('Continue');
  await seen('Raise your open hand to start');

  // Sara comes back, still no reload
  // the readings jump, as on a real camera: known, unknown, no face
  faces.flicker = ['P-aaaaaa', null, 'none'];
  check('Sara is back: Welcome with her name', await seen('Welcome, Sara'));
  check('with her own settings', (await size()) === 'xlarge', await size());
  faces.flicker = null;
  faces.seen = 'P-aaaaaa';
  await shot('6-back');
  await choose('Continue');
  await seen('Raise your open hand to start');

  // someone else looks while she is writing a message (a reader does that all the time)
  await sim('Wake (open hand 2 s)', 'Checks passed', 'Thumbs up', 'Thumbs up', 'Thumbs up', 'Thumbs up', 'H');
  faces.seen = 'P-bbbbbb';
  await page.waitForTimeout(5000);
  const at = () => page.getAttribute('[data-screen]', 'data-screen');
  check('the chip says the change waits', await page.locator('header').getByText('Sara · another person, after this message').isVisible());
  check('nobody takes over during a message', (await size()) === 'xlarge' && (await at()) === '6', await at());
  await sim('Fist: Delete');
  check('after the message the other person gets in', await seen('Welcome, Omar'));
  check('Sara’s last screen was saved', tables['/rest/v1/user_progress']?.[sara]?.screen === 6);
  faces.seen = 'P-aaaaaa';

  // a new visit, and where she stopped
  tables['/rest/v1/user_progress'] = { ...tables['/rest/v1/user_progress'], [sara]: { user_id: sara, screen: 6, place: 'Shop' } };
  await open();
  await choose('Log in');
  check('a new visit: the face alone opens the account', await seen('Welcome, Sara'));
  check('and says where she stopped', await seen(/Spelling · Shop/));
  check('two people, two accounts', users === 2, String(users));
  await choose('Not me');
  check('"Not me" returns to the two cards', await seen('Welcome to SignScribe'));

  // a face saved with the face tool before accounts existed
  faces.seen = 'P-cccccc';
  await open();
  await choose('Log in');
  check('a known face without an account is offered one', await seen('Make my account'));
  await shot('7-no-account');
  await choose('Make my account');
  check('and gets it without saving the face again', await seen('Your account is ready'));

  check('no face ID was ever sent to the service', !sent.some((s) => /P-[abc]{6}/.test(s)));
  check('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('the run finished', false, String(e));
} finally {
  await browser.close();
  stopTool(server);
}
console.log(failed ? `${failed} account check(s) FAILED` : 'all account checks passed');
process.exit(failed ? 1 : 0);
