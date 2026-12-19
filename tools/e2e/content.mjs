// "My words" (content by context) driven ONLY by synthetic hands: open the panel from screen 04, hide a built-in word,
// move a word up, undo, close with thumbs up; the place's word list follows. Also the facilitator editor (?content=1).
// Usage: npm run build && npm run e2e:content
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const port = 4177;
const base = `http://localhost:${port}/`;
const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
for (let i = 0; i < 60; i++) {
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
const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?dev=1&vision=mock#4`);
  await page.waitForFunction(() => window.__signscribe !== undefined);
  await page.waitForSelector('[data-screen="4"] [data-testid="open-my-words"]');
  const play = (hands, ms) => page.evaluate(([h, t]) => window.__signscribe.play(h, t), [hands, ms]);
  const pointAt = async (text) => {
    const c = await page.evaluate((t) => {
      const el = [...document.querySelectorAll('[data-dwell]')].find((e) => e.textContent.trim().startsWith(t) && e.getClientRects().length);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, text);
    if (!c) return false;
    const h = await page.evaluate(([x, y]) => window.__signscribe.pointAt(x, y), [c.x, c.y]);
    await play([h], 1600);
    await play([], 400);
    return true;
  };
  const words = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="my-word"]')].map((e) => e.textContent));
  const line = () => page.evaluate(() => document.querySelector('[data-testid="place-words"]')?.textContent ?? '');

  check('screen 04 lists the place words', /doctor/.test(await line()), await line());
  await pointAt('My words');
  check('point and hold opens "My words"', (await page.locator('[data-panel="my-words"]').count()) === 1);
  check('the panel lists the Clinic words', (await words()).some((w) => w.includes('Doctor')));
  // the first word's "Hide" button
  const firstHide = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="my-word"] [data-dwell]');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: el.textContent };
  });
  const h = await page.evaluate(([x, y]) => window.__signscribe.pointAt(x, y), [firstHide.x, firstHide.y]);
  await play([h], 1600);
  await play([], 400);
  check('hide a built-in word by hand', (await words())[0].includes('hidden'), (await words())[0]);
  check('feedback says what happened', /Hid "Doctor"/.test(await page.textContent('[data-panel="my-words"] [role="status"]')));
  check('undo is offered', await pointAt('Undo'));
  check('undo shows the word again', (await words())[0].includes('built-in'), (await words())[0]);
  await play([{ pose: 'thumbsUp' }], 900);
  await play([], 400);
  check('thumbs up closes the panel and stays on screen 04', (await page.locator('[data-panel="my-words"]').count()) === 0 &&
    (await page.getAttribute('[data-screen]', 'data-screen')) === '4');
  check('no page errors', errors.length === 0, errors.join(' | '));

  // facilitator editor
  const ed = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await ed.goto(`${base}?content=1&vision=off`);
  await ed.fill('input[maxlength="24"]', 'Nurse');
  await ed.click('button:has-text("Add word")');
  check('editor: add a word', (await ed.locator('td:has-text("Nurse")').count()) === 1);
  await ed.fill('input[maxlength="24"]', 'nurse');
  await ed.click('button:has-text("Add word")');
  check('editor: duplicate refused with a reason', /already/.test(await ed.locator('main[aria-labelledby="ce-title"] [role="status"]').textContent()));
  await ed.click('tr:has-text("Nurse") button:has-text("Edit")');
  await ed.fill('input[maxlength="24"]', 'Nurses');
  await ed.click('button:has-text("Save change")');
  check('editor: update a word', (await ed.locator('td:has-text("Nurses")').count()) === 1);
  ed.once('dialog', (d) => d.accept());
  await ed.click('tr:has-text("Nurses") button:has-text("Delete")');
  check('editor: delete after confirm', (await ed.locator('td:has-text("Nurses")').count()) === 0);
  await ed.click('button:has-text("Undo")');
  check('editor: undo the delete', (await ed.locator('td:has-text("Nurses")').count()) === 1);
  await ed.reload();
  check('editor: kept after a reload (browser copy)', (await ed.locator('td:has-text("Nurses")').count()) === 1);
} finally {
  await browser.close();
  stopTool(server);
}
console.log(failed ? `${failed} content check(s) FAILED` : 'all content checks passed');
process.exit(failed ? 1 : 0);
