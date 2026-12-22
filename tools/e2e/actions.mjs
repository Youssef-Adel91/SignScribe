// End-to-end check of the body-actions page (?actions=1): two (synthetic) people record 5 repeats of each action, the page
// compares them, and the live test counts hits. Hands are GENERATED: this proves the page, not the recognition of people.
// Usage: npm run build && npm run e2e:actions
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const port = 4183;
const base = `http://localhost:${port}/`;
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?dev=1&vision=mock&actions=1`);
  await page.waitForFunction(() => window.__signscribe !== undefined);
  /** one repeat: still, move, still, hand down */
  const repeat = (kind, k = 1) =>
    page.evaluate(
      async ([kind, k]) => {
        const e = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
        const at = {
          wave: (u) => [0.3 + 0.07 * k * Math.sin(2 * Math.PI * 2.5 * u), 0.5],
          hand_on_chest: (u) => [0.28 + 0.2 * e(u), 0.45 + 0.27 * k * e(u)],
          raise_hand: (u) => [0.45 - 0.05 * e(u), 0.72 - 0.45 * k * e(u)],
        }[kind];
        const hand = (u) => [{ pose: 'open', cx: at(u)[0], cy: at(u)[1], size: 0.16 }];
        const s = window.__signscribe;
        await s.play(hand(0), 1300);
        for (let i = 0; i <= 42; i++) await s.play(hand(i / 42), 33);
        await s.play(hand(1), 600);
        await s.play([], 900);
      },
      [kind, k],
    );
  const kinds = ['wave', 'hand_on_chest', 'raise_hand'];
  const rec = (k) => page.getByTestId(`rec-${k}`);
  const note = () => page.getByTestId('note').innerText();
  for (const [who, size] of [
    ['anna', 1],
    ['ben', 0.85],
  ]) {
    await page.getByLabel('Person', { exact: true }).fill(who);
    for (const k of kinds) {
      await rec(k).getByRole('button').click();
      if (who === 'anna' && k === 'wave') {
        check(
          'the page asks for the hand',
          /Show your hand/.test(await page.getByTestId('guide').innerText()),
        );
        if (process.env.SHOT) {
          await page.evaluate(() =>
            window.__signscribe.play([{ pose: 'open', cx: 0.3, cy: 0.5, size: 0.16 }], 1300),
          );
          await page.screenshot({ path: process.env.SHOT });
          await page.evaluate(() => window.__signscribe.play([], 900));
        }
        await repeat('raise_hand');
        check(
          'a wrong movement is not saved, with the reason',
          /Not saved.*wave/.test(await note()),
          await note(),
        );
      }
      for (let i = 0; i < 5; i++) await repeat(k, size);
      check(`${who}: five of ${k}`, /●●●●●/.test(await rec(k).innerText()));
    }
  }
  const [d] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download ben_actions.json' }).click(),
  ]);
  check('one file per person', d.suggestedFilename() === 'ben_actions.json');
  if (process.env.OUT) await d.saveAs(`${process.env.OUT}/ben_actions.json`);
  const cells = await page.getByTestId('confusion').locator('td').allInnerTexts();
  check(
    'the comparison counts all 30 movements',
    cells.reduce((a, b) => a + Number(b), 0) === 30,
    cells.join(' '),
  );
  const t = page.getByTestId('test-wave');
  await t.getByRole('button').click();
  for (let i = 0; i < 9; i++) await repeat('wave');
  await repeat('raise_hand');
  check(
    'live test: 9 waves and one other movement are 9 of 10',
    /9 of 10/.test(await t.innerText()),
    await t.innerText(),
  );
  await page.reload();
  await page.waitForFunction(() => window.__signscribe !== undefined);
  check('the recordings survive a reload', (await page.getByTestId('confusion').count()) === 1);
  // the app itself: a wave opens help, a second one closes it, pointing does nothing
  await page.goto(`${base}?dev=1&vision=mock&body=1#4`);
  await page.waitForSelector('[data-screen="4"]');
  const help = () => page.locator('[data-screen="13"]').count();
  await page.evaluate(async () => {
    const s = window.__signscribe;
    const a = s.pointAt(900, 500);
    const b = s.pointAt(300, 300);
    await s.play([a], 700);
    for (let i = 0; i <= 25; i++)
      await s.play(
        [{ ...a, cx: a.cx + ((b.cx - a.cx) * i) / 25, cy: a.cy + ((b.cy - a.cy) * i) / 25 }],
        33,
      );
    await s.play([b], 600);
    await s.play([], 900);
  });
  check('app: a pointing hand does not open help', (await help()) === 0);
  await repeat('wave');
  check('app: a wave opens help', (await help()) === 1);
  check('app: and says so', /Body action: wave/.test(await page.locator('body').innerText()));
  await page.waitForTimeout(2600);
  await repeat('wave');
  check('app: a second wave closes it', (await help()) === 0);
  await page.waitForTimeout(2600);
  await page.evaluate(async () => {
    const s = window.__signscribe;
    for (let i = 0; i <= 64; i++)
      await s.play(
        [
          {
            pose: 'open',
            cx: 0.3 + 0.07 * Math.sin((2 * Math.PI * 3 * i) / 64),
            cy: 0.5,
            size: 0.16,
          },
        ],
        50,
      );
    await s.play([], 900);
  });
  check('app: a 3 s wave without a hold opens help, once', (await help()) === 1);
  // the moving letters: record J and Z, then write a Z on the spelling screen with these recordings
  await page.goto(`${base}?dev=1&vision=mock&actions=1&letters=1`);
  await page.waitForFunction(() => window.__signscribe !== undefined);
  const draw = (letter, k = 1, before = 1300, after = 600) =>
    page.evaluate(
      async ([letter, k, before, after]) => {
        const s = window.__signscribe;
        const at = (u) => {
          if (letter === 'J') {
            const a = Math.PI * Math.max(0, (u - 0.6) / 0.4);
            return [
              0.4 - 0.05 * k * (1 - Math.cos(a)),
              0.4 + 0.25 * k * Math.min(1, u / 0.6) + 0.04 * Math.sin(a),
            ];
          }
          const c = [
            [0.2, 0.4],
            [0.2 + 0.15 * k, 0.4],
            [0.2, 0.4 + 0.25 * k],
            [0.2 + 0.15 * k, 0.4 + 0.25 * k],
          ];
          const i = Math.min(2, Math.floor(u * 3));
          const v = u * 3 - i;
          return [c[i][0] + (c[i + 1][0] - c[i][0]) * v, c[i][1] + (c[i + 1][1] - c[i][1]) * v];
        };
        const hand = (u) => [{ pose: 'point', cx: at(u)[0], cy: at(u)[1], size: 0.16 }];
        await s.play(hand(0), before);
        for (let i = 0; i <= 42; i++) await s.play(hand(i / 42), 33);
        await s.play(hand(1), after);
        await s.play([], 900);
      },
      [letter, k, before, after],
    );
  for (const l of ['J', 'Z']) {
    await rec(l).getByRole('button').click();
    for (let i = 0; i < 5; i++) await draw(l, 1 - i * 0.05);
    check(`letters: five of ${l}`, /●●●●●/.test(await rec(l).innerText()), await note());
  }
  const tz = page.getByTestId('test-Z');
  await tz.getByRole('button').click();
  for (let i = 0; i < 2; i++) await draw('Z', 0.9);
  check('letters: the live test counts', /2 of 2/.test(await tz.innerText()), await tz.innerText());
  await page.goto(`${base}?dev=1&vision=mock&jz=1#6`);
  await page.waitForSelector('[data-screen="6"]');
  await page.waitForTimeout(1500);
  // a short hold: one finger held up for longer is written as the letter D
  await draw('Z', 0.9, 800, 400);
  const spelt = await page.locator('main').first().innerText();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-z.png') });
  check(
    'app: the drawn Z is written while spelling',
    /\bZ\b/.test(spelt),
    spelt.slice(0, 160).replace(/\n/g, ' '),
  );
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  await stopTool(server);
}
console.log(failed ? `${failed} check(s) FAILED` : 'all body-action checks passed');
process.exit(failed ? 1 : 0);
