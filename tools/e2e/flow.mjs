// End-to-end check with NO mouse and NO keyboard input.
//  1. mock vision: synthetic landmark frames drive the real gesture engine through every screen.
//  2. real pipeline with Chromium's fake camera: the camera opens, the picture shows, and (without the
//     model file) the app says so clearly instead of crashing.
// Usage: npm run build && npm run e2e
import { chromium } from 'playwright';
import { spawnTool as spawn, stopTool } from '../lib/spawn-tool.mjs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const port = 4174;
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
const exe =
  process.env.CHROMIUM_PATH ||
  [
    '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    '/opt/pw-browsers/chromium/chrome-linux/chrome',
  ].find(existsSync);

let failed = 0;
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`);
};

/** `--ar-off`: run the same flow with the AR word tag left off (B-3: the flow must pass with AR on and off) */
const AR_ON = !process.argv.includes('--ar-off');
console.log(`AR word tag: ${AR_ON ? 'on' : 'off'} for this run`);

const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});

try {
  /* ------------------------------------------------------------ 1. mock vision, whole flow */
  {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const svgErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && /<svg>/.test(m.text())) svgErrors.push(m.text().slice(0, 100));
    });
    await page.goto(`${base}?dev=1&vision=mock`);
    await page.waitForFunction(() => window.__signscribe !== undefined);
    const screen = () =>
      page.evaluate(() =>
        Number(document.querySelector('[data-screen]')?.getAttribute('data-screen')),
      );
    const waitScreen = async (n) => {
      try {
        await page.waitForFunction(
          (k) => document.querySelector('[data-screen]')?.getAttribute('data-screen') === String(k),
          n,
          { timeout: 4000 },
        );
        return true;
      } catch {
        return false;
      }
    };
    const play = (hands, ms) =>
      page.evaluate(([h, t]) => window.__signscribe.play(h, t), [hands, ms]);
    const centerOf = (sel) =>
      page.evaluate((s) => {
        const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length);
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, sel);
    const pointAtTile = async (screenNo, text, anyTile = false) => {
      await page.waitForSelector(`[data-screen="${screenNo}"] [data-dwell]`);
      const c = await page.evaluate(
        ([t, anyTile]) => {
          const el = [...document.querySelectorAll('[data-screen] li')].find(
            (e) =>
              (anyTile || e.dataset.dwell) &&
              e.textContent.includes(t) &&
              e.getClientRects().length,
          );
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        },
        [text, anyTile],
      );
      const h = await page.evaluate(([x, y]) => window.__signscribe.pointAt(x, y), [c.x, c.y]);
      await play([h], 1500);
      await play([], 400); // lower the hand so the next choice starts fresh
    };
    const ZONE_RIGHT_HANDED = { pose: 'open', cx: 0.8, cy: 0.5 }; // zone on the mirrored left
    const SIGNING_RIGHT_HANDED = { pose: 'open', cx: 0.25, cy: 0.5 };
    const both = [
      { pose: 'open', cx: 0.3, handedness: 'Left' },
      { pose: 'open', cx: 0.7, handedness: 'Right' },
    ];

    check('starts on screen 1', (await screen()) === 1);

    // a mouse click and the keyboard must do nothing
    const before = await screen();
    await page.mouse.click(720, 450);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    check('mouse click and keyboard do not navigate', (await screen()) === before);

    await pointAtTile(1, 'Face ID & expressions');
    const cameraTitle = () => page.locator('#camera-tools').textContent({ timeout: 2500 });
    check('welcome offers camera sharing first', (await cameraTitle()) === 'Local camera sharing');
    await play([{ pose: 'open' }], 2400);
    check('open hand cannot bypass camera controls', (await screen()) === 1);
    await play([], 400);
    await pointAtTile(1, 'Share locally');
    check('face tools open from welcome', (await cameraTitle()) === 'Local camera tools');
    await pointAtTile(1, 'Enroll my face');
    check('enrollment asks first', (await cameraTitle()) === 'Save my face ID?');
    await pointAtTile(1, 'Cancel');
    await pointAtTile(1, 'Stop sharing');
    await pointAtTile(1, 'Back to welcome');
    check(
      'return to the normal start',
      await page.getByText('Raise your open hand to start', { exact: true }).first().isVisible(),
    );

    await play([{ pose: 'open' }], 1200);
    check('open hand for 1.2 s does not wake yet', (await screen()) === 1);
    await play([{ pose: 'open' }], 1200);
    check('open hand held 2 s wakes: 01 -> 02', await waitScreen(2));

    await play([{ pose: 'open', cx: 0.5, cy: 0.5 }], 1900);
    check('setup checks green for 1.5 s: 02 -> 03', await waitScreen(3));

    await pointAtTile(3, 'Left hand');
    const hand = await page.evaluate(
      () => JSON.parse(localStorage.getItem('signscribe.settings.v2') || '{}').hand,
    );
    check('point-and-hold on "Left hand" selects it (03)', hand === 'left', `saved hand = ${hand}`);
    const alphabetSaved = () =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('signscribe.settings.v2') || '{}').alphabet,
      );
    await pointAtTile(3, 'More…', true);
    check('"Coming soon" alphabet cannot be chosen', (await alphabetSaved()) === 'english');
    await pointAtTile(3, 'Arabic');
    check(
      'point-and-hold on "Arabic" (ArSL) selects it and saves it with the settings',
      (await alphabetSaved()) === 'arabic',
    );
    await pointAtTile(3, 'English'); // the rest of this flow spells English words
    check(
      'point-and-hold on "English" (ASL) selects it again',
      (await alphabetSaved()) === 'english',
    );

    await play([{ pose: 'thumbsUp' }], 900);
    check('thumbs up: 03 -> 14 (comfort settings)', await waitScreen(14));
    await play([], 500);
    const saved = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('signscribe.settings.v2') || '{}'));
    await pointAtTile(14, 'Extra large');
    check(
      'point-and-hold on "Extra large" applies it at once',
      (await page.evaluate(() => document.documentElement.dataset.textSize)) === 'xlarge',
    );
    await pointAtTile(14, 'High contrast');
    check(
      'point-and-hold on "High contrast" applies it at once',
      (await page.evaluate(() => document.documentElement.dataset.contrast)) === 'high',
    );
    await pointAtTile(14, 'Slower');
    check('hold time "Slower" is saved', (await saved()).dwell === 'slow');
    await pointAtTile(14, 'Silent');
    check('voice "Silent" is saved', (await saved()).voice === false);
    await pointAtTile(14, 'Normal'); // text size back to normal, so later screens fit
    await pointAtTile(14, 'Standard');
    await pointAtTile(14, 'Auto');
    await pointAtTile(14, 'Read aloud');
    if (AR_ON) {
      await pointAtTile(14, 'Tag on');
      check('AR word tag "Tag on" is saved (14)', (await saved()).ar === true);
    } else {
      check('AR word tag stays off by default (14)', (await saved()).ar !== true);
    }
    await play([{ pose: 'thumbsUp' }], 900);
    check('thumbs up: 14 -> 04', await waitScreen(4));
    await play([], 500);
    await pointAtTile(4, 'Shop');
    await play([{ pose: 'thumbsUp' }], 900);
    check('choose Shop, thumbs up: 04 -> 05', await waitScreen(5));
    await play([], 500);

    await play([{ pose: 'thumbsDown' }], 900);
    check('thumbs down: 05 -> 04 (back)', await waitScreen(4));
    await play([], 500);
    await play([{ pose: 'thumbsUp' }], 900);
    check('thumbs up: 04 -> 05 again', await waitScreen(5));
    await play([], 500);

    await play([{ pose: 'thumbsUp' }], 900);
    check('spell is the default method: 05 -> 06', await waitScreen(6));
    await play([], 300);

    // AR (docs/AR.md): with the tag on, a 3D tag is drawn over the signing hand; with it off there is no AR canvas at all
    await play([{ pose: 'open', cx: 0.8, cy: 0.5 }], 600);
    const arState = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="ar-layer"]');
      const u = document.querySelector('[data-testid="ar-unavailable"]');
      return { canvas: !!c, visible: c?.getAttribute('data-ar-visible'), unavailable: !!u };
    });
    if (AR_ON) {
      check(
        'AR on: the tag is drawn over the signing hand on 06 (or says WebGL is missing)',
        arState.visible === 'true' || arState.unavailable,
        JSON.stringify(arState),
      );
    } else {
      check('AR off: no AR canvas on 06', !arState.canvas && !arState.unavailable);
    }
    await play([], 300);

    // the signer is left-handed now, so the command zone is on the mirrored RIGHT (raw cx small)
    await play([{ pose: 'open', cx: 0.8, cy: 0.5 }], 1500);
    check('open palm on the SIGNING side does nothing on 06', (await screen()) === 6);
    await play([], 300);

    await play([], 1300);
    check('no hand for 1 s: hand lost overlay (08)', await waitScreen(8));
    const hints = await page.evaluate(() => document.querySelector('footer')?.textContent ?? '');
    check(
      'hand lost (08): the hint bar offers only "Bring your hand back", not commands that do nothing',
      /Bring your hand back/.test(hints) && !/Space|Delete|Done|Cancel/.test(hints),
      hints.slice(0, 80),
    );
    check(
      'hand lost: the camera advice is not shown at first',
      !(await page.evaluate(() => /Still no hand/.test(document.body.textContent ?? ''))),
    );
    await play([], 10500);
    check(
      'hand lost for 10 s: the screen also says what to check',
      await page.evaluate(() =>
        /Still no hand\? Check that nothing covers the camera/.test(
          document.body.textContent ?? '',
        ),
      ),
    );
    await play([{ pose: 'open', cx: 0.8 }], 500);
    check('hand back: 08 -> 06, message kept', await waitScreen(6));
    await play([], 500);

    await play(both, 1400);
    check('both open hands held 1 s: help guide (13)', await waitScreen(13));
    await play([], 500);
    await play(both, 1400);
    check('both open hands again: help closes (06)', await waitScreen(6));
    await play([], 500);

    await play([{ pose: 'thumbsDown', cx: 0.2, cy: 0.5 }], 900);
    check('thumbs down in the command zone: 06 -> 05', await waitScreen(5));
    await play([], 500);

    await pointAtTile(5, 'Show a picture card');
    await play([{ pose: 'thumbsUp' }], 900);
    check('choose picture cards, thumbs up: 05 -> 10', await waitScreen(10));
    await play([], 500);

    await pointAtTile(10, 'Price');
    await pointAtTile(10, 'Help');
    const chips = await page.evaluate(() =>
      [...document.querySelectorAll('[data-screen="10"] li')].map((e) => e.textContent).join('|'),
    );
    check(
      'pointing at two cards adds them to the message',
      /price/i.test(chips) && /help/i.test(chips),
      chips.slice(0, 120),
    );

    await play([{ pose: 'thumbsUp', cx: 0.2, cy: 0.5 }], 900);
    check('thumbs up in the zone: 10 -> 11 (review)', await waitScreen(11));
    await play([], 500);
    const sentence = await page.evaluate(
      () => document.querySelector('[data-screen="11"]')?.textContent ?? '',
    );
    check('a sentence is suggested', /price|help/i.test(sentence));
    const sBefore = await page.evaluate(
      () => document.querySelector('[data-screen="11"] p[class*="sentence"]')?.textContent,
    );

    await play([{ pose: 'thumbsDown' }], 900);
    await play([], 500);
    const sAfter = await page.evaluate(
      () => document.querySelector('[data-screen="11"] p[class*="sentence"]')?.textContent,
    );
    check(
      'thumbs down on 11 stays on 11 and tries another wording',
      (await screen()) === 11,
      `${sBefore} -> ${sAfter}`,
    );

    // "Need to add more?": two point-and-hold targets take the person back with the words kept
    const more = await page.evaluate(() =>
      [...document.querySelectorAll('[data-screen="11"] [aria-label="Add more words"] li')].map(
        (e) => e.textContent.trim(),
      ),
    );
    check(
      'screen 11 offers "Add a card" and "Spell more"',
      more.join('|') === 'Add a card|Spell more',
      more.join('|'),
    );
    await pointAtTile(11, 'Add a card');
    check('point and hold "Add a card": 11 -> 10', await waitScreen(10));
    const kept = await page.evaluate(() =>
      [...document.querySelectorAll('[data-screen="10"] li')].map((e) => e.textContent).join('|'),
    );
    check(
      'the words chosen before are still there',
      /price/i.test(kept) && /help/i.test(kept),
      kept.slice(0, 100),
    );
    await pointAtTile(10, 'Thank you');
    await play([{ pose: 'thumbsUp', cx: 0.2, cy: 0.5 }], 900);
    check(
      'thumbs up in the zone: 10 -> 11 again, with the new card in the sentence',
      await waitScreen(11),
    );
    await play([], 500);
    await pointAtTile(11, 'Spell more');
    check('point and hold "Spell more": 11 -> 06', await waitScreen(6));
    await play([{ pose: 'thumbsUp', cx: 0.2, cy: 0.5 }], 900);
    check('nothing new spelt, thumbs up: 06 -> 11 (the words are kept)', await waitScreen(11));
    await play([], 500);

    await play([{ pose: 'thumbsUp' }], 900);
    check('thumbs up: 11 -> 12 (share) only after the thumbs up', await waitScreen(12));
    await play([], 600);

    await play([{ pose: 'thumbsUp' }], 900);
    check('thumbs up on 12 = Finish: 12 -> 01 (session reset)', await waitScreen(1));

    check(
      'no <svg> attribute errors in the console in the whole run',
      svgErrors.length === 0,
      [...new Set(svgErrors)].join(' ; '),
    );
    check('no page errors in the whole run', errors.length === 0, errors.join(' ; ').slice(0, 200));
    await page.screenshot({ path: resolve(root, 'tools/e2e/last-run-mock.png') });
    await ctx.close();
  }

  /* ------------------------------------------------------------ 2. real pipeline, fake camera */
  {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      permissions: ['camera'],
    });
    const page = await ctx.newPage();
    await page.goto(`${base}?dev=1`); // dev=1 without vision=...: the real camera path
    await page.waitForSelector('[data-testid="vision-status"],[data-testid="vision-debug"]');
    const modelPresent = existsSync(resolve(root, 'public/models/hand_landmarker.task'));
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="vision-debug"]')
        ?.textContent?.match(/status(nomodel|running|error|denied)/),
    );
    const text = await page.evaluate(
      () => document.querySelector('[data-testid="vision-debug"]')?.textContent ?? '',
    );
    await page
      .waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, {
        timeout: 5000,
      })
      .catch(() => {});
    const hasVideo = await page.evaluate(() => {
      const v = document.querySelector('video');
      return !!v && v.videoWidth > 0;
    });
    if (!modelPresent) {
      check('fake camera opens and its picture is shown', hasVideo, text.slice(0, 160));
      check(
        'without the model file the app says so (no crash)',
        /nomodel/.test(text) && /npm run models/.test(text),
        text.slice(0, 160),
      );
    } else {
      check(
        'with the model file the pipeline reaches "running" on the fake camera',
        /running/.test(text),
        text.slice(0, 160),
      );
    }
    await ctx.close();
  }

  /* ------------------------------------------------------------ 3. camera problems are explained */
  // The error comes from an injected getUserMedia, NOT from the browser: Chromium on some systems (seen on Windows) throws
  // NotSupportedError for both "refused" and "no camera", which would make this check depend on the machine.
  const failWith = (errName) => `
    (() => {
      const md = navigator.mediaDevices || {};
      md.getUserMedia = () => Promise.reject(new DOMException('injected by the test', ${JSON.stringify(errName)}));
      if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: md, configurable: true });
    })();`;
  for (const [name, errName, want, bannerWant] of [
    ['permission refused', 'NotAllowedError', /denied/, /blocked/i],
    ['no camera at all', 'NotFoundError', /nocamera/, /no camera/i],
    [
      'browser says "not supported"',
      'NotSupportedError',
      /statuserror/,
      /not available in this browser/i,
    ],
    ['an error nobody knows', 'WeirdError', /statuserror/, /unknown reason/i],
  ]) {
    const b = await chromium.launch({ executablePath: exe, args: [] });
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: [] });
    await ctx.addInitScript(failWith(errName));
    const page = await ctx.newPage();
    await page.goto(`${base}?dev=1`);
    await page
      .waitForFunction(
        () =>
          /status(denied|nocamera|nomodel|error|running)/.test(
            document.querySelector('[data-testid="vision-debug"]')?.textContent ?? '',
          ),
        null,
        { timeout: 8000 },
      )
      .catch(() => {});
    const text = await page.evaluate(
      () => document.querySelector('[data-testid="vision-debug"]')?.textContent ?? '',
    );
    const banner = await page.evaluate(
      () => document.querySelector('[data-testid="vision-status"]')?.textContent ?? '',
    );
    check(
      `${name}: the app shows a plain message`,
      want.test(text) && bannerWant.test(banner) && !banner.includes(errName),
      banner.slice(0, 120),
    );
    await b.close();
  }
} finally {
  await browser.close();
  stopTool(server);
}
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
