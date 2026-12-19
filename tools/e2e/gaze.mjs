// Gaze mode and body actions in a browser, with NO face model and NO camera: the app with ?gaze=1 in the mock vision mode,
// the real server, a real TCP "action" message. Checks the parts around the face model (panel, comfort toggles, heatmap layer,
// the calm note, the action notice and help). It proves the logic and the screens, NOT the gaze accuracy (that needs a real
// face: docs/GAZE.md, "How to measure it").
// Usage: npm run build && npm run e2e:gaze
import { chromium } from 'playwright';
import { spawnTool as spawn, spawnToolSync, stopTool } from '../lib/spawn-tool.mjs';
import { resolvePython, pythonEnv } from '../lib/python.mjs';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const previewPort = 4186;
const wsPort = 8797;
const tcpPort = 8798;
const base = `http://localhost:${previewPort}/`;
const preview = spawn('npx', ['vite', 'preview', '--port', String(previewPort), '--strictPort'], {
  cwd: root,
  stdio: 'ignore',
});
const server = spawn('node', ['server/index.ts'], {
  cwd: root,
  env: {
    ...process.env,
    SENTENCE_PROVIDER: 'offline',
    WS_PORT: String(wsPort),
    TCP_PORT: String(tcpPort),
    ALLOWED_ORIGINS: base.slice(0, -1),
  },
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
    s.write(
      JSON.stringify({
        id: 'a1',
        type: 'action',
        kind: 'skeleton',
        name: 'wave',
        score: 0.9,
        source: 'dollarpy',
        demo: true,
        ...over,
      }) + '\n',
    );
  });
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
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?dev=1&vision=mock&gaze=1&server=ws://localhost:${wsPort}#14`);
  await page.waitForSelector('[data-screen="14"]');
  await page.waitForFunction(
    () => window.__gaze !== undefined && window.__signscribe !== undefined,
  );

  check(
    'the gaze panel is there and says it is waiting for a camera (mock mode has none)',
    /Gaze · waiting/.test((await page.textContent('[data-testid="gaze-panel"]')) ?? ''),
  );
  check(
    'the comfort screen shows the eye helpers, every one off by default',
    await page.evaluate(() => {
      const g = document.querySelector('#q-gaze')?.closest('section');
      const tiles = g ? [...g.querySelectorAll('li')] : [];
      return tiles.length === 6 && !tiles.some((l) => /selected/.test(l.textContent ?? ''));
    }),
  );

  // switch helpers on by pointing and holding, like a person: Outline, Still there?, Where I look
  const hold = async (re) => {
    const box = await page.evaluate((src) => {
      const li = [...document.querySelectorAll('#q-gaze ~ ul li, #q-gaze + ul li')].find((l) =>
        new RegExp(src).test(l.textContent),
      );
      const r = li?.getBoundingClientRect();
      return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, re.source);
    if (box)
      await page.evaluate(
        ({ x, y }) => window.__signscribe.play([window.__signscribe.pointAt(x, y)], 2500),
        box,
      );
    await page.evaluate(() => window.__signscribe.play([], 300)); // hand away between holds
    return !!box;
  };
  check(
    'the helper tiles can be found',
    (await hold(/^Outline/)) && (await hold(/^Still there/)) && (await hold(/^Where I look/)),
  );
  let saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}'),
  );
  check(
    'each tile switches its own helper on and it is saved',
    saved.gazeHints === true &&
      saved.gazeAway === true &&
      saved.gazeHighlight === true &&
      saved.gazeAdapt === false,
    JSON.stringify(saved),
  );
  await hold(/^Wait \d+ s/);
  saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}'),
  );
  check(
    'the "wait N s" tile moves the still-there delay on (6 -> 10 s)',
    saved.gazeAwaySec === 10,
    JSON.stringify(saved),
  );
  check(
    'the still-there tile says the delay',
    /On: after 10 s away/.test((await page.textContent('#q-gaze + ul, #q-gaze ~ ul')) ?? ''),
  );

  // heatmap layer from points in memory (generated points, not a person's gaze)
  await page.evaluate(() => {
    for (let i = 0; i < 200; i++)
      window.__gaze.log.record(
        14,
        0.5 + (Math.random() - 0.5) * 0.02,
        0.5 + (Math.random() - 0.5) * 0.02,
        i,
      );
    window.__gaze.set({ showHeat: true, logSize: 200 });
  });
  await page.waitForSelector('[data-testid="gaze-heat"]');
  await page.waitForTimeout(700);
  const alpha = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="gaze-heat"]');
    const px = (x, y) => c.getContext('2d').getImageData(x, y, 1, 1).data[3];
    return { centre: px(c.width / 2, c.height / 2), corner: px(5, 5) };
  });
  check(
    'the heatmap is drawn where the points are and transparent elsewhere',
    alpha.centre > 100 && alpha.corner === 0,
    JSON.stringify(alpha),
  );
  check(
    'the heatmap layer never takes a click',
    (await page.evaluate(
      () => getComputedStyle(document.querySelector('[data-testid="gaze-heat"]')).pointerEvents,
    )) === 'none',
  );
  await page.evaluate(() => window.__gaze.set({ showHeat: false }));
  check(
    'turning the heatmap off removes the layer',
    (await page.$('[data-testid="gaze-heat"]')) === null,
  );

  await page.evaluate(() => window.__gaze.set({ awayNote: true }));
  check(
    'the calm "still there?" note shows and says nothing alarming',
    /Still there\?/.test((await page.textContent('[data-testid="gaze-away-note"]')) ?? ''),
  );
  await page.evaluate(() => window.__gaze.set({ awayNote: false }));

  // calibration size: 9, 16, 25 or 36 dots, the button says which, the model line says what the last calibration used
  const sizes = await page.$$eval('[data-testid="gaze-dots"] option', (o) => o.map((x) => x.value));
  check('the panel offers 9, 16, 25 and 36 calibration dots', sizes.join(',') === '9,16,25,36');
  await page.selectOption('[data-testid="gaze-dots"]', '25');
  check(
    'the Calibrate button says how many dots',
    /Calibrate \(25 dots\)/.test((await page.textContent('body')) ?? ''),
  );
  await page.selectOption('[data-testid="gaze-dots"]', '9');
  await page.evaluate(() => window.__gaze.set({ modelInfo: { dots: 16, kept: 410, dropped: 22 } }));
  check(
    'the panel says what the last calibration was made of',
    /Calibrated with 16 dots: 410 camera rows kept, 22 thrown away/.test(
      (await page.textContent('[data-testid="gaze-model-info"]')) ?? '',
    ),
  );
  await page.evaluate(() => window.__gaze.set({ modelInfo: null }));

  // the live mark is a tick box, not a button
  check(
    '"show my marks live" is a tick box (no button to press)',
    (await page.$('input[data-testid="gaze-marks"]')) !== null,
  );
  await page.evaluate(() => document.querySelector('[data-testid="gaze-marks"]').click()); // another dev panel covers it
  check(
    'ticking it turns the live mark on',
    await page.evaluate(() => window.__gaze.state.marks === true),
  );
  await page.evaluate(() => document.querySelector('[data-testid="gaze-marks"]').click());
  check(
    'unticking turns it off and clears the mark',
    await page.evaluate(
      () => window.__gaze.state.marks === false && window.__gaze.state.spot === null,
    ),
  );

  // distance correction: the panel says how far the head is from the calibration, and keeps quiet when it is too far
  check(
    'the distance correction is OFF by default (on one person it made the far case worse)',
    await page.evaluate(() => window.__gaze.state.correct === false),
  );
  await page.evaluate(() => window.__gaze.set({ hasModel: true, ratio: 0.5 }));
  check(
    'the panel says the head is closer than at the calibration, with the percentage',
    /distance now 50% of the calibration \(closer\)/.test(
      (await page.textContent('[data-testid="gaze-ratio"]')) ?? '',
    ),
  );
  await page.evaluate(() => window.__gaze.set({ moved: true }));
  check(
    'when the head is too far from the calibration the panel says the gaze is off for now and what to do',
    /switched off for now[\s\S]*Calibrate again/.test(
      (await page.textContent('[data-testid="gaze-moved"]')) ?? '',
    ),
  );
  await page.evaluate(() => window.__gaze.set({ moved: false, ratio: 1 }));
  check(
    'the warning goes away when the head is back',
    (await page.$('[data-testid="gaze-moved"]')) === null,
  );
  await page.evaluate(() =>
    window.__gaze.set({
      phase: 'report',
      report: {
        n: 100,
        meanPx: 400,
        medianPx: 380,
        meanDeg: 8,
        width: 1536,
        height: 791,
        screenCm: 34,
        distanceCm: 60,
        person: 'P1',
        corrected: { meanPx: 150, medianPx: 140, meanDeg: 3 },
        ratio: 0.55,
      },
    }),
  );
  const rep = (await page.textContent('[data-testid="gaze-report"]')) ?? '';
  check(
    'the test report shows both numbers side by side and the distance during the test',
    /Test \(P1\): 100 samples, mean error 400 px/.test(rep) &&
      /With the distance correction: mean 150 px/.test(rep) &&
      /55% of the/.test(rep),
    rep,
  );
  await page.evaluate(() =>
    window.__gaze.set({ report: null, phase: 'idle', hasModel: false, ratio: null }),
  );

  // live highlight: the spot appears where the eyes rested most and the button under it lights up; it never takes a click
  const spotTarget = await page.evaluate(() => {
    const li = document.querySelector('#q-text + ul li, #q-text ~ ul li');
    const r = li.getBoundingClientRect();
    return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
  });
  await page.evaluate(
    (p) => window.__gaze.set({ spot: { ...p, targetId: null, until: performance.now() + 4000 } }),
    spotTarget,
  );
  await page.waitForSelector('[data-testid="gaze-spot"]');
  check(
    'the "you look here most" spot shows at the place given and never takes a click',
    /You look here most/.test((await page.textContent('[data-testid="gaze-spot"]')) ?? '') &&
      (await page.evaluate(
        () => getComputedStyle(document.querySelector('[data-testid="gaze-spot"]')).pointerEvents,
      )) === 'none',
  );
  await page.evaluate(() => window.__gaze.set({ spot: null }));

  // a body action from another program: a wave opens help, the same wave again is ignored
  const ack = await sendAction();
  check('the server accepts a body action', ack.ok === true, JSON.stringify(ack));
  await page.waitForSelector('[data-testid="action-notice"]', { timeout: 5000 });
  check(
    'the app says what it saw and that it acted',
    /Demo Body action: wave \(done\)/.test(
      (await page.textContent('[data-testid="action-notice"]')) ?? '',
    ),
  );
  check(
    'a wave opens the help screen',
    await page.evaluate(() => !!document.querySelector('[data-screen="13"]')),
  );
  await sendAction({ id: 'a2' });
  await page.waitForTimeout(400);
  check(
    'the same wave again right away is ignored (help stays open, no flip back)',
    (await page.evaluate(() => !!document.querySelector('[data-screen="13"]'))) &&
      /ignored/.test((await page.textContent('[data-testid="action-notice"]')) ?? ''),
  );

  // a gaze estimate from Python (tools/gaze/run_gaze.py --simulate): server -> app -> the same heatmap log
  const pyBin = resolvePython(root);
  if (spawnToolSync(pyBin, ['-c', 'import numpy'], { stdio: 'ignore' }).status !== 0) {
    console.log(
      `SKIP  run_gaze.py -> app (no numpy for ${pyBin}: pip install -r tools/gaze/requirements.txt)`,
    );
  } else {
    const remote = await ctx.newPage();
    remote.on('pageerror', (e) => errors.push(String(e)));
    await remote.goto(`${base}?dev=1&vision=mock&gaze=1&server=ws://localhost:${wsPort}#6`);
    await remote.waitForSelector('[data-screen="6"]');
    await remote.waitForTimeout(800); // the app's WebSocket connects
    const py = spawn(
      pyBin,
      [
        'tools/gaze/run_gaze.py',
        '--simulate',
        '--send',
        '--port',
        String(tcpPort),
        '--seconds',
        '3',
      ],
      {
        cwd: root,
        env: pythonEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let pyOut = '';
    py.stdout?.on('data', (d) => (pyOut += d));
    py.stderr?.on('data', (d) => (pyOut += d));
    const got = await remote
      .waitForFunction(() => window.__gaze.log.size > 10, null, { timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    check(
      'estimates sent by run_gaze.py reach the app and fill the heatmap log (simulated path, no face)',
      got,
      `${await remote.evaluate(() => window.__gaze.log.size)} points; python: ${pyOut.trim().split('\n').slice(-2).join(' | ')}`,
    );
    check(
      'the python tool says its gaze is simulated',
      /SIMULATED GAZE/.test(pyOut),
      pyOut.slice(0, 80),
    );
    stopTool(py);
    await remote.close();
  }

  // eye pointer: resting the (estimated) eyes on a button chooses it after the ring fills; the eye dot shows where the eyes are.
  // The estimate is put in the store as if it came from run_gaze.py (no face model here).
  // the live mark in an EMPTY place: estimates rest in the bottom right corner where there is no button
  const marks = await ctx.newPage();
  marks.on('pageerror', (e) => errors.push(String(e)));
  await marks.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await marks.waitForSelector('[data-screen="4"]');
  const empty = await marks.evaluate(() => {
    const x = 0.93;
    const y = 0.93;
    const el = document.elementFromPoint(x * innerWidth, y * innerHeight);
    return { x, y, button: !!el?.closest('[data-dwell], button, a') };
  });
  check('the corner used for the empty-place test has no button under it', empty.button === false);
  await marks.evaluate((p) => {
    window.__gaze.set({ marks: true });
    window.__marksFeed = setInterval(
      () => (window.__gaze.remote = { x: p.x, y: p.y, at: performance.now(), demo: true }),
      40,
    );
  }, empty);
  const shown = await marks
    .waitForSelector('[data-testid="gaze-spot"]', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  check('with the tick box on, the live mark appears with no button pressed', shown);
  if (shown) {
    const at = await marks.evaluate(() => {
      const r = document.querySelector('[data-testid="gaze-spot"]').getBoundingClientRect();
      return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
    });
    check(
      'the mark sits where the eyes rest, on an empty part of the page',
      Math.abs(at.x - empty.x) < 0.08 && Math.abs(at.y - empty.y) < 0.08,
      JSON.stringify(at),
    );
  }
  await marks.evaluate(() => clearInterval(window.__marksFeed));
  await marks.close();

  const eyes = await ctx.newPage();
  eyes.on('pageerror', (e) => errors.push(String(e)));
  await eyes.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await eyes.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem(
      'signscribe.settings.v2',
      JSON.stringify({ ...s, gazePointer: true, gazeCursor: true, gazeAdapt: false }),
    );
    localStorage.removeItem('signscribe.gaze-attention.v1');
  });
  await eyes.reload();
  await eyes.waitForSelector('[data-screen="4"]');
  const tile = await eyes.evaluate(() => {
    const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
      /Work/.test(l.textContent),
    );
    const r = li.getBoundingClientRect();
    return {
      x: (r.left + r.width / 2) / innerWidth,
      y: (r.top + r.height / 2) / innerHeight,
      before: /selected/.test(li.textContent),
    };
  });
  await eyes.evaluate((p) => {
    window.__eyeFeed = setInterval(
      () => (window.__gaze.remote = { x: p.x, y: p.y, at: performance.now(), demo: true }),
      40,
    );
  }, tile);
  await eyes.waitForSelector('[data-testid="gaze-cursor"]', { timeout: 3000 }).catch(() => null);
  check('the eye dot follows the estimate', (await eyes.$('[data-testid="gaze-cursor"]')) !== null);
  const tinted = await eyes
    .waitForSelector('[data-dwell][data-gaze-heat]', { timeout: 800 })
    .then(() => true)
    .catch(() => false);
  check('the button the eyes are on gets a tint that grows before it is chosen', tinted);
  const chosen = await eyes
    .waitForFunction(
      () =>
        /selected/.test(
          [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
            /Work/.test(l.textContent),
          )?.textContent ?? '',
        ),
      null,
      { timeout: 4000 },
    )
    .then(() => true)
    .catch(() => false);
  check(
    'resting the eyes on "Work" for the hold time chooses it (it was not chosen before)',
    !tile.before && chosen,
  );
  await eyes.evaluate(() => clearInterval(window.__eyeFeed));
  await eyes.close();

  // ask when unsure: the eyes cannot tell two neighbouring tiles apart -> numbers, then big choices, then a pick by looking
  const ask = await ctx.newPage();
  ask.on('pageerror', (e) => errors.push(String(e)));
  await ask.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await ask.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem(
      'signscribe.settings.v2',
      JSON.stringify({ ...s, gazePointer: true, gazeCursor: true, gazeAdapt: false }),
    );
    localStorage.removeItem('signscribe.gaze-attention.v1');
  });
  await ask.reload();
  await ask.waitForSelector('[data-screen="4"]');
  check(
    'the panel has the "ask when unsure" tick box, on by default',
    await ask.evaluate(() => document.querySelector('[data-testid="gaze-ask"]')?.checked === true),
  );
  const pair = await ask.evaluate(() => {
    const lis = [...document.querySelectorAll('[aria-label="Places"] > li')].map((l) => {
      const r = l.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom };
    });
    const [a, b] = lis.filter((q) => Math.abs(q.t - lis[0].t) < 4).sort((p, q) => p.l - q.l);
    return {
      x: (a.r + b.l) / 2 / innerWidth,
      y: (a.t + a.b) / 2 / innerHeight,
      gap: b.l - a.r,
    };
  });
  const feed = (p) =>
    ask.evaluate((q) => {
      clearInterval(window.__askFeed);
      window.__askFeed = setInterval(
        () => (window.__gaze.remote = { x: q.x, y: q.y, at: performance.now(), demo: true }),
        40,
      );
    }, p);
  const selectedBefore = await ask.evaluate(() =>
    [...document.querySelectorAll('[aria-label="Places"] > li')]
      .filter((l) => /selected/.test(l.textContent))
      .map((l) => l.textContent.slice(0, 12))
      .join('|'),
  );
  await feed(pair);
  const numbers = await ask
    .waitForSelector('[data-testid="gaze-ask-numbers"]', { timeout: 6000, state: 'attached' })
    .then(() => true)
    .catch(() => false);
  check(
    'looking between two neighbouring tiles puts numbers on them instead of guessing',
    numbers,
    `gap ${Math.round(pair.gap)} px`,
  );
  const zoomed = await ask
    .waitForSelector('[data-testid="gaze-ask-zoom"]', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  check('then the same choices come up big, side by side', zoomed);
  const second = await ask.evaluate(() => {
    const it = window.__gaze.state.zoom?.items?.[1];
    if (!it) return null;
    return {
      x: (it.big.x + it.big.w / 2) / innerWidth,
      y: (it.big.y + it.big.h / 2) / innerHeight,
      ox: it.orig.x,
      oy: it.orig.y,
      n: window.__gaze.state.zoom.items.length,
      big: it.big.w,
    };
  });
  check(
    'there are two numbered big choices, each far wider than the guess is off',
    second !== null && second.n === 2 && second.big > 300,
    JSON.stringify(second),
  );
  const selectedNow = await ask.evaluate(() =>
    [...document.querySelectorAll('[aria-label="Places"] > li')]
      .filter((l) => /selected/.test(l.textContent))
      .map((l) => l.textContent.slice(0, 12))
      .join('|'),
  );
  check(
    'nothing was chosen by guessing while it was unsure',
    selectedNow === selectedBefore,
    `${selectedBefore} -> ${selectedNow}`,
  );
  if (second) {
    await feed(second);
    const picked = await ask
      .waitForFunction(
        (o) => {
          const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find(
            (l) =>
              Math.abs(l.getBoundingClientRect().left - o.ox) < 3 &&
              Math.abs(l.getBoundingClientRect().top - o.oy) < 3,
          );
          return !!li && /selected/.test(li.textContent);
        },
        second,
        { timeout: 6000 },
      )
      .then(() => true)
      .catch(() => false);
    check('looking at the second big choice chooses the second tile', picked);
    const closed = await ask.evaluate(
      () =>
        document.querySelector('[data-testid="gaze-ask-zoom"]') === null &&
        window.__gaze.state.askStats.picked === 1,
    );
    check('the big choices close after the pick and the panel counts it', closed);
  }
  await ask.evaluate(() => clearInterval(window.__askFeed));
  await ask.close();

  // adaptive layout: what the eyes rested on in an EARLIER visit changes the next visit; the note is the way back
  const adapt = await ctx.newPage();
  adapt.on('pageerror', (e) => errors.push(String(e)));
  await adapt.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await adapt.evaluate(() => {
    const k = (place) => JSON.stringify({ type: 'CHOOSE_CONTEXT', place });
    localStorage.setItem(
      'signscribe.gaze-attention.v1',
      JSON.stringify({
        v: 1,
        sessions: 1,
        screens: { 4: { [k('Home')]: 9000, [k('Shop')]: 4000, [k('Clinic')]: 300 } },
      }),
    );
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem('signscribe.settings.v2', JSON.stringify({ ...s, gazeAdapt: true }));
  });
  await adapt.reload();
  await adapt.waitForSelector('[data-screen="4"]');
  await adapt.waitForSelector('[data-testid="gaze-adapt-note"]', { timeout: 5000 });
  const order = await adapt.evaluate(() =>
    [...document.querySelectorAll('[aria-label="Places"] > li')]
      .map((l) => ({
        t: ['Clinic', 'Shop', 'Work', 'Home'].find((n) => l.textContent.includes(n)),
        x: l.getBoundingClientRect().left,
        a: l.dataset.adapt ?? '',
      }))
      .sort((p, q) => p.x - q.x)
      .map((p) => `${p.t}${p.a ? '*' + p.a : ''}`)
      .join(' '),
  );
  check(
    'on the next visit the places looked at most are marked and come first (Home, then Shop)',
    /^Home\*1 Shop\*2 /.test(order) && !/Clinic\*/.test(order),
    order,
  );
  const scaled = await adapt.evaluate(
    () => getComputedStyle(document.querySelector('[data-adapt="1"]')).transform,
  );
  check('the marked buttons are bigger (easier to point at)', scaled !== 'none', scaled);
  check(
    'a note says why the screen looks different',
    /bigger because your eyes rested there/.test(
      (await adapt.textContent('[data-testid="gaze-adapt-note"]')) ?? '',
    ),
  );
  const nb = await adapt.evaluate(() => {
    const r = document.querySelector('[data-testid="gaze-adapt-note"]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await adapt.evaluate(
    ({ x, y }) => window.__signscribe.play([window.__signscribe.pointAt(x, y)], 2500),
    nb,
  );
  await adapt.waitForTimeout(600);
  const after = await adapt.evaluate(() => ({
    marks: document.querySelectorAll('[data-adapt]').length,
    note: !!document.querySelector('[data-testid="gaze-adapt-note"]'),
    stored: localStorage.getItem('signscribe.gaze-attention.v1'),
    setting: JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}').gazeAdapt,
  }));
  check(
    'pointing and holding on the note switches it off, puts the screen back and forgets what was remembered',
    after.marks === 0 && !after.note && after.stored === null && after.setting === false,
    JSON.stringify(after),
  );
  await adapt.close();

  // live growth: resting the eyes on a button makes it grow while the app is open (nothing moves around it)
  const grow = await ctx.newPage();
  grow.on('pageerror', (e) => errors.push(String(e)));
  await grow.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await grow.evaluate(() => {
    localStorage.removeItem('signscribe.gaze-attention.v1');
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem(
      'signscribe.settings.v2',
      JSON.stringify({ ...s, gazeAdapt: true, gazePointer: false }),
    );
  });
  await grow.reload();
  await grow.waitForSelector('[data-screen="4"]');
  const target = await grow.evaluate(() => {
    const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
      l.textContent.includes('Shop'),
    );
    const r = li.getBoundingClientRect();
    return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
  });
  await grow.evaluate((q) => {
    window.__growFeed = setInterval(
      () => (window.__gaze.remote = { x: q.x, y: q.y, at: performance.now(), demo: true }),
      40,
    );
  }, target);
  const early = await grow.evaluate(() => {
    const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
      l.textContent.includes('Shop'),
    );
    return li.dataset.grow ?? null;
  });
  await grow.waitForFunction(
    () => {
      const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
        l.textContent.includes('Shop'),
      );
      return li?.dataset.grow === 'true';
    },
    null,
    { timeout: 15000 },
  );
  const s1 = await grow.evaluate(() => {
    const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
      l.textContent.includes('Shop'),
    );
    return +li.style.getPropertyValue('--adapt-scale');
  });
  await grow.waitForTimeout(6000);
  const s2 = await grow.evaluate(() => {
    const li = [...document.querySelectorAll('[aria-label="Places"] > li')].find((l) =>
      l.textContent.includes('Shop'),
    );
    return {
      scale: +li.style.getPropertyValue('--adapt-scale'),
      transform: getComputedStyle(li).transform,
      others: [...document.querySelectorAll('[aria-label="Places"] > li')].filter(
        (l) => l !== li && l.dataset.grow,
      ).length,
    };
  });
  check('a button the eyes have not rested on yet is not bigger', early === null);
  check(
    'after the eyes rest on it the button grows (no waiting for the next visit)',
    s1 > 1 && s1 <= 1.18,
    `scale ${s1}`,
  );
  check(
    'and never past the top size, never shrinks while they rest, only that button',
    s2.scale >= s1 && s2.scale <= 1.18 && s2.transform !== 'none' && s2.others === 0,
    JSON.stringify(s2),
  );
  // the growth limit: a grown button never sticks to the next one and never leaves the window
  const gaps = await grow.evaluate(() => {
    const lis = [...document.querySelectorAll('[aria-label="Places"] > li')];
    const li = lis.find((l) => l.textContent.includes('Shop'));
    const me = li.getBoundingClientRect();
    const sc = +li.style.getPropertyValue('--adapt-scale') || 1;
    const w = li.offsetWidth;
    const h = li.offsetHeight;
    const cx = me.left + me.width / 2;
    const cy = me.top + me.height / 2;
    const base = { l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 };
    const out = [];
    for (const o of lis) {
      if (o === li) continue;
      const r = o.getBoundingClientRect();
      const ox = r.left < me.right && r.right > me.left;
      const oy = r.top < me.bottom && r.bottom > me.top;
      if (oy && !ox) {
        const before = r.left >= base.r ? r.left - base.r : base.l - r.right;
        const now = r.left >= me.right ? r.left - me.right : me.left - r.right;
        out.push({ before, now });
      } else if (ox && !oy) {
        const before = r.top >= base.b ? r.top - base.b : base.t - r.bottom;
        const now = r.top >= me.bottom ? r.top - me.bottom : me.top - r.bottom;
        out.push({ before, now });
      }
    }
    return {
      out,
      sc,
      inside: me.left >= 0 && me.top >= 0 && me.right <= innerWidth && me.bottom <= innerHeight,
    };
  });
  check(
    'a grown button keeps a gap to its neighbours (at least 8 px, or the gap it had) and stays inside the window',
    gaps.inside &&
      gaps.out.every((g) => g.now >= Math.min(g.before, 8) - 1) &&
      gaps.out.every((g) => g.now <= g.before + 1),
    JSON.stringify(gaps),
  );
  check(
    'the panel says how many buttons are bigger now',
    /adapt layout: [1-9] buttons? bigger now/.test(
      (await grow.textContent('[data-testid="gaze-adapt-info"]')) ?? '',
    ),
  );
  await grow.evaluate(() => clearInterval(window.__growFeed));
  await grow.close();

  // empty places: a part of the screen with no button that took a lot of the looking gets a shortcut on the next visit
  const sc = await ctx.newPage();
  sc.on('pageerror', (e) => errors.push(String(e)));
  await sc.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await sc.evaluate(() => {
    const k = (place) => JSON.stringify({ type: 'CHOOSE_CONTEXT', place });
    // the empty corner used above (0.93, 0.93): about 9 s of resting with no button near, against 5 s on buttons
    const cell = `${Math.floor(0.93 * 16)},${Math.floor(0.93 * 9)}`;
    localStorage.setItem(
      'signscribe.gaze-attention.v1',
      JSON.stringify({
        v: 1,
        sessions: 1,
        screens: { 4: { [k('Home')]: 5000 } },
        cells: { 4: { [cell]: 9000 } },
      }),
    );
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem(
      'signscribe.settings.v2',
      JSON.stringify({ ...s, gazeAdapt: true, gazePointer: false }),
    );
  });
  await sc.reload();
  await sc.waitForSelector('[data-screen="4"]');
  const chipThere = await sc
    .waitForSelector('[data-testid="gaze-shortcut"]', { timeout: 6000 })
    .then(() => true)
    .catch(() => false);
  check('on the next visit a shortcut appears where the eyes rested on an empty place', chipThere);
  const geo = await sc.evaluate(() => {
    const c = document.querySelector('[data-testid="gaze-shortcut"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const hit = [...document.querySelectorAll('[data-dwell]:not([data-shortcut])')].some((b) => {
      const q = b.getBoundingClientRect();
      return !(r.right <= q.left || q.right <= r.left || r.bottom <= q.top || q.bottom <= r.top);
    });
    return {
      text: c.textContent,
      cx: (r.left + r.width / 2) / innerWidth,
      cy: (r.top + r.height / 2) / innerHeight,
      covers: hit,
      inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      height: r.height,
    };
  });
  check(
    'it shows the action looked at most (Home), is inside the window, covers no button and is big enough to hit',
    geo !== null && /Home/.test(geo.text) && geo.inside && !geo.covers && geo.height >= 96,
    JSON.stringify(geo),
  );
  check(
    'it sits near the empty place (right-bottom part of the screen)',
    geo !== null && geo.cx > 0.6 && geo.cy > 0.5,
    JSON.stringify(geo),
  );
  check(
    'the note says a shortcut was added, and the panel names it',
    /shortcut was added where your eyes rest most/.test(
      (await sc.textContent('[data-testid="gaze-adapt-note"]')) ?? '',
    ) && /shortcut "Home"/.test((await sc.textContent('[data-testid="gaze-adapt-info"]')) ?? ''),
  );
  const cb = await sc.evaluate(() => {
    const r = document.querySelector('[data-testid="gaze-shortcut"]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await sc.evaluate(
    ({ x, y }) => window.__signscribe.play([window.__signscribe.pointAt(x, y)], 2500),
    cb,
  );
  const chose = await sc
    .waitForFunction(
      () =>
        [...document.querySelectorAll('[aria-label="Places"] > li')].some(
          (l) => l.textContent.includes('Home') && /selected/.test(l.textContent),
        ),
      null,
      { timeout: 6000 },
    )
    .then(() => true)
    .catch(() => false);
  check('pointing and holding on the shortcut does what the button does (chooses Home)', chose);
  await sc.close();

  // the shortcut also appears live: resting the eyes ~10 s on an empty place of a screen that has a looked-at button is enough
  const live = await ctx.newPage();
  live.on('pageerror', (e) => errors.push(String(e)));
  await live.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await live.evaluate(() => {
    const k = (place) => JSON.stringify({ type: 'CHOOSE_CONTEXT', place });
    localStorage.setItem(
      'signscribe.gaze-attention.v1',
      JSON.stringify({ v: 1, sessions: 1, screens: { 4: { [k('Home')]: 3000 } }, cells: {} }),
    );
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem(
      'signscribe.settings.v2',
      JSON.stringify({ ...s, gazeAdapt: true, gazePointer: false }),
    );
  });
  await live.reload();
  await live.waitForSelector('[data-screen="4"]');
  const before = await live.$('[data-testid="gaze-shortcut"]');
  await live.evaluate(() => {
    window.__liveFeed = setInterval(
      () => (window.__gaze.remote = { x: 0.93, y: 0.93, at: performance.now(), demo: true }),
      40,
    );
  });
  const liveChip = await live
    .waitForSelector('[data-testid="gaze-shortcut"]', { timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  check('no shortcut before the eyes rested on an empty place', before === null);
  check(
    'a shortcut appears live after resting on an empty place (no need to leave the screen)',
    liveChip,
  );
  await live.evaluate(() => clearInterval(window.__liveFeed));
  await live.close();

  // the undo note is for the hand: eyes resting on it (or near it) must never switch "adapt layout" off, and the often badge shows
  const keep = await ctx.newPage();
  keep.on('pageerror', (e) => errors.push(String(e)));
  await keep.goto(`${base}?dev=1&vision=mock&gaze=1#4`);
  await keep.evaluate(() => {
    const k = (place) => JSON.stringify({ type: 'CHOOSE_CONTEXT', place });
    localStorage.setItem(
      'signscribe.gaze-attention.v1',
      JSON.stringify({
        v: 1,
        sessions: 1,
        screens: { 4: { [k('Home')]: 6000, [k('Shop')]: 3000 } },
        cells: {},
      }),
    );
    const s = JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}');
    localStorage.setItem(
      'signscribe.settings.v2',
      JSON.stringify({ ...s, gazeAdapt: true, gazePointer: true, gazeCursor: true }),
    );
  });
  await keep.reload();
  await keep.waitForSelector('[data-testid="gaze-adapt-note"]', { timeout: 6000 });
  await keep
    .waitForSelector('[data-testid="gaze-often-mark"]', { timeout: 3000 })
    .catch(() => null);
  const badges = await keep.$$eval('[data-testid="gaze-often-mark"]', (n) => n.length);
  check('a button looked at often carries the "often" badge', badges >= 1, `badges ${badges}`);
  const ranks = await keep.$$eval('[data-testid="gaze-often-mark"]', (n) =>
    n.map((m) => m.textContent.trim()),
  );
  check(
    'the badges are numbered from the most looked at to the least',
    ranks.length >= 2 && ranks[0].startsWith('#1') && ranks[1].startsWith('#2'),
    JSON.stringify(ranks),
  );
  const heavyChip = await keep
    .waitForSelector('[data-testid="gaze-shortcut"]', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  check(
    'one card with most of the looking gets a shortcut even with no empty place looked at yet',
    heavyChip,
  );
  const note = await keep.evaluate(() => {
    const r = document.querySelector('[data-testid="gaze-adapt-note"]').getBoundingClientRect();
    return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
  });
  await keep.evaluate((q) => {
    window.__noteFeed = setInterval(
      () => (window.__gaze.remote = { x: q.x, y: q.y, at: performance.now(), demo: true }),
      40,
    );
  }, note);
  await keep.waitForTimeout(8000);
  const stillOn = await keep.evaluate(() => ({
    note: !!document.querySelector('[data-testid="gaze-adapt-note"]'),
    on: JSON.parse(localStorage.getItem('signscribe.settings.v2') ?? '{}').gazeAdapt,
  }));
  check(
    'eyes resting on the note do not switch adapt layout off',
    stillOn.note && stillOn.on !== false,
    JSON.stringify(stillOn),
  );
  await keep.evaluate(() => clearInterval(window.__noteFeed));
  await keep.close();

  // without ?gaze=1 nothing of this exists
  const plain = await ctx.newPage();
  await plain.goto(`${base}?dev=1&vision=mock#14`);
  await plain.waitForSelector('[data-screen="14"]');
  check(
    'without ?gaze=1 there is no gaze panel and no eye helpers on the comfort screen',
    (await plain.$('[data-testid="gaze-panel"]')) === null && (await plain.$('#q-gaze')) === null,
  );

  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  stopTool(server);
  stopTool(preview);
}
console.log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);
