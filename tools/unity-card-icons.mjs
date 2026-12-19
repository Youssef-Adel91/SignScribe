// Draws the app's own picture-card icons (src/ui/iconData.ts, one per card word in src/data/contexts.json) as PNG
// files for the Unity AR app, which shows them when Wikipedia has no picture for a word or there is no internet.
// Output: unity/SignScribeAR/Assets/SignScribe/Resources/CardIcons/<word>.png (lower case, spaces as '-').
// Usage: node tools/unity-card-icons.mjs   (needs Playwright's Chromium, like the e2e checks)
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ICONS } from '../src/ui/iconData.ts';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'unity/SignScribeAR/Assets/SignScribe/Resources/CardIcons');
mkdirSync(out, { recursive: true });
const contexts = JSON.parse(readFileSync(resolve(root, 'src/data/contexts.json'), 'utf8'));
const cards = new Map();
for (const pack of Object.values(contexts.places)) for (const c of pack) cards.set(c.word, c.icon);

export const fileName = (word) => word.trim().toLowerCase().replace(/\s+/g, '-');

const exe =
  process.env.CHROMIUM_PATH ||
  ['/opt/pw-browsers/chromium-1194/chrome-linux/chrome'].find(existsSync);
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
try {
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
  for (const [word, icon] of cards) {
    const def = ICONS[icon];
    if (!def) throw new Error(`no icon '${icon}' for card '${word}'`);
    const paths = def.d.map((d) => `<path d="${d}"/>`).join('');
    // the app's colours: dark tile (#0f172a), teal ring (#5eead4), white line icon
    await page.setContent(`<html><body style="margin:0;background:transparent">
      <div style="width:256px;height:256px;border-radius:44px;background:#0f172a;box-sizing:border-box;
                  border:10px solid #5eead4;display:flex;align-items:center;justify-content:center">
        <svg viewBox="0 0 ${def.vb} ${def.vb}" width="150" height="150" fill="none" stroke="#ffffff"
             stroke-width="${def.sw}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>
      </div></body></html>`);
    const file = resolve(out, `${fileName(word)}.png`);
    await page.screenshot({ path: file, omitBackground: true });
    console.log(`${word} -> ${icon} -> ${file.slice(root.length + 1)}`);
  }
} finally {
  await browser.close();
}
