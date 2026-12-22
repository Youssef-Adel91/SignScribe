// End-to-end check of the study with the eye pointer as the second technique (?study=1&second=eyes): participant 2 does
// the hand block and then the eye block. The estimates of the eyes are GENERATED (they rest on the right button), so this
// proves the logic of the study, not that a real person can choose by looking.
// Usage: npm run build && npm run e2e:study-eyes
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const port = 4181;
const base = `http://localhost:${port}/`;
const out = process.env.STUDY_OUT; // optional: keep the exported CSV files here (test data!)
const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(base)).ok) break;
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
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    [
      '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
      '/opt/pw-browsers/chromium/chrome-linux/chrome',
    ].find(existsSync),
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 640 },
    reducedMotion: 'reduce',
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  // the three words without a picture card, as the facilitator adds them (docs/STUDY_SCRIPT.md)
  await page.goto(`${base}?content=1`);
  const editor = page.getByLabel('Words by place (facilitator)');
  for (const [place, word] of [
    ['Shop', 'Bag'],
    ['Home', 'Water'],
    ['Home', 'Food'],
  ]) {
    await page.getByRole('tab', { name: place }).click();
    await editor.locator('form').nth(1).locator('input').first().fill(word);
    await editor.locator('form').nth(1).locator('button[type=submit]').click();
  }

  await page.evaluate(() => {
    const k = 'signscribe.settings.v2';
    const old = JSON.parse(localStorage.getItem(k) ?? '{}');
    localStorage.setItem(k, JSON.stringify({ ...old, alphabet: 'arabic' }));
  });
  await page.goto(`${base}?dev=1&study=1&second=eyes&vision=mock`);
  await page.waitForFunction(
    () => window.__signscribe !== undefined && window.__gaze !== undefined,
  );
  const screen = () =>
    page.evaluate(() => document.querySelector('[data-screen]')?.getAttribute('data-screen'));
  const waitScreen = (n) =>
    page
      .waitForFunction(
        (k) => document.querySelector('[data-screen]')?.getAttribute('data-screen') === String(k),
        n,
        { timeout: 5000 },
      )
      .then(() => true)
      .catch(() => false);
  const play = (hands, ms) =>
    page.evaluate(([h, t]) => window.__signscribe.play(h, t), [hands, ms]);
  const centre = (text) =>
    page.evaluate((t) => {
      const el = [...document.querySelectorAll('[data-screen] li')].find(
        (e) => e.dataset.dwell && e.textContent.includes(t) && e.getClientRects().length,
      );
      const r = el?.getBoundingClientRect();
      return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, text);
  const point = async (text) => {
    const c = await centre(text);
    const h = await page.evaluate(({ x, y }) => window.__signscribe.pointAt(x, y), c);
    await play([h], 1500);
    await play([], 400);
  };
  /**
   * generated estimates that behave like a person: rest on the button; when the app is unsure and shows the candidates big,
   * look at the right big one; then look away from every button
   */
  const look = async (text) => {
    const c = await centre(text);
    await page.evaluate(
      ({ x, y, text }) =>
        new Promise((done) => {
          const t0 = performance.now();
          let away = null;
          const id = setInterval(() => {
            const t = performance.now();
            const zoom = window.__gaze.state.zoom;
            const it = zoom?.phase === 'zoom' && zoom.items.find((i) => i.label.includes(text));
            if (!zoom && t - t0 > 3200) away ??= t;
            const p = it
              ? { x: it.big.x + it.big.w / 2, y: it.big.y + it.big.h / 2 }
              : away === null
                ? { x, y }
                : { x: -0.5 * innerWidth, y: -0.5 * innerHeight };
            window.__gaze.remote = { x: p.x / innerWidth, y: p.y / innerHeight, at: t, demo: true };
            if ((away !== null && t - away > 1200) || t - t0 > 14000) {
              clearInterval(id);
              done();
            }
          }, 60);
        }),
      { ...c, text },
    );
  };
  const panel = page.locator('[data-testid="study-panel"]');
  const clickPanel = (name) => panel.getByRole('button', { name }).click();
  const words = () =>
    page.evaluate(
      () =>
        document.querySelector(
          '[data-screen="10"] section[class*=card] ul, [data-screen="10"] [class*=msg]',
        )?.innerText ?? '',
    );
  const radios = async () => {
    const n = await page.locator('form fieldset').count();
    for (let i = 0; i < n; i++)
      await page
        .locator('form fieldset')
        .nth(i)
        .locator('input[type=radio]')
        .nth(i % 3)
        .check();
  };
  const yes = async (cx) => {
    await play([cx ? { pose: 'thumbsUp', cx, cy: 0.5 } : { pose: 'thumbsUp' }], 900);
    await play([], 500);
  };
  const task = async (choose, place, a, b) => {
    await clickPanel('Start task');
    await waitScreen(4);
    await choose(place);
    await yes();
    await waitScreen(5);
    await choose('Show a picture card');
    await yes();
    if (!(await waitScreen(10))) return false;
    if (/Move the card|Waiting for a card/.test(await words())) return false;
    if ((await page.getByTestId('card-notice').count()) > 0) return false;
    await choose(a);
    await choose(b);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    const cut = await page.evaluate(() => {
      const b = document.querySelector('[data-testid=take-back]')?.getBoundingClientRect();
      const f = document.querySelector('footer')?.getBoundingClientRect();
      return !b || b.bottom > (f ? f.top : innerHeight) + 1;
    });
    if (cut) return false; // the delete tile must fit on a 1280x640 page
    await yes(0.5); // not in the command zone
    await waitScreen(11);
    await yes();
    await page.waitForTimeout(500);
    return !(await panel.count()) || !/Time:/.test(await panel.textContent());
  };

  await panel.locator('input[type=number]').fill('2');
  await clickPanel('Start session');
  await page.waitForSelector('form');
  await radios();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  check('participant 2 starts with hand pointing', /Hand pointing/.test(await panel.textContent()));
  check(
    'the gaze panel of the developers is not shown',
    (await page.getByTestId('gaze-panel').count()) === 0,
  );

  // ---- hand block: the eyes choose nothing
  await clickPanel('Start task');
  await waitScreen(4);
  await page.evaluate(() => window.__gaze.set({ hasModel: true }));
  const selected = (t) =>
    page.evaluate((text) => {
      const el = [...document.querySelectorAll('[data-screen="4"] li')].find((e) =>
        e.textContent.includes(text),
      );
      return /selected/i.test(el?.textContent ?? '');
    }, t);
  if (process.env.SHOT)
    await page.screenshot({ path: process.env.SHOT.replace('.png', '-04.png') });
  const before = await selected('Work');
  await look('Work');
  check('hand block: looking at a place does not choose it', !before && !(await selected('Work')));
  await clickPanel('Participant gave up');
  await page.evaluate(() => window.__gaze.set({ hasModel: false }));
  check('hand task B2', await task(point, 'Shop', 'Size', 'Pay'));
  check('hand task B3', await task(point, 'Work', 'Meeting', 'Break'));
  await page.waitForSelector('form');
  check('the survey names the technique', /Hand pointing/.test(await page.textContent('form')));
  await radios();
  await page.locator('form button[type=submit]').click();

  // ---- eye block
  check('eye block follows', /Eye pointing/.test(await panel.textContent()));
  check(
    'no task can start before the calibration',
    await panel.getByRole('button', { name: 'Start task' }).isDisabled(),
  );
  await page.evaluate(() =>
    window.__gaze.set({ hasModel: true, status: 'running', report: { medianPx: 187.4 } }),
  );
  await clickPanel('Start task');
  await waitScreen(4);
  await point('Work');
  check('eye block: a pointing hand chooses nothing', !(await selected('Work')));
  await look('Work');
  check('eye block: looking at a place chooses it', await selected('Work'));
  await clickPanel('Participant gave up');
  check(
    'eye task A2, with a word added by the facilitator',
    await task(look, 'Shop', 'Price', 'Bag'),
  );
  await clickPanel('Start task');
  await waitScreen(4);
  await look('Home');
  await yes();
  await waitScreen(5);
  await look('Show a picture card');
  await yes();
  await waitScreen(10);
  await page.waitForTimeout(2500);
  check('eye block: a resting hand is not "hand lost"', (await screen()) === '10', await screen());
  await look('Water');
  await look('Medicine');
  check(
    'both words were chosen by looking',
    /water/i.test(await words()) && /medicine/i.test(await words()),
  );
  await yes(0.8);
  await waitScreen(11);
  await yes();
  await page.waitForSelector('form');
  await radios();
  await page.locator('form button[type=submit]').click();
  await page.waitForSelector('form');
  const cmp = await page.textContent('form');
  check(
    'the comparison is hand against eyes',
    /Hand pointing/.test(cmp) && /Eye pointing/.test(cmp) && !/Keyboard/.test(cmp),
  );
  await radios();
  await page.locator('form button[type=submit]').click();

  if (out) mkdirSync(out, { recursive: true });
  let csv = '';
  for (const n of [
    'Trials CSV',
    'Survey CSV',
    'Comparison CSV',
    'Scores CSV',
    'Profile CSV',
    'Session CSV',
  ]) {
    const [d] = await Promise.all([
      page.waitForEvent('download'),
      panel.getByRole('button', { name: n }).click(),
    ]);
    if (n === 'Trials CSV') {
      const chunks = [];
      for await (const c of await d.createReadStream()) chunks.push(c);
      csv = Buffer.concat(chunks).toString();
    }
    if (out) await d.saveAs(`${out}/${d.suggestedFilename()}`);
  }
  const rows = csv
    .trim()
    .split('\n')
    .map((l) => l.split(','));
  const col = (n) => rows[0].indexOf(n);
  const eyes = rows.filter((r) => r[col('mode')] === 'eyes');
  check('six trials, three of them with the eyes', rows.length === 7 && eyes.length === 3);
  check(
    'the eye tasks succeeded and carry the accuracy-test error',
    eyes.slice(1).every((r) => r[col('success')] === 'true' && r[col('gaze_error_px')] === '187'),
    eyes
      .map(
        (r) =>
          `${r[col('task')]} ${r[col('success')]} ${r[col('ended_by')]} "${r.slice(col('final_text')).join(',')}"`,
      )
      .join('; '),
  );
  check(
    'the app is in English, also when it was left in Arabic',
    rows.slice(1).every((r) => r[col('alphabet')] === 'asl'),
    [...new Set(rows.slice(1).map((r) => r[col('alphabet')]))].join(),
  );
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  await stopTool(server);
}
console.log(failed ? `${failed} check(s) FAILED` : 'all eye-study checks passed');
process.exit(failed ? 1 : 0);
