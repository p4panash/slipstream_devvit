// Screenshots with headless Chromium (dev tool, not shipped). Needs playwright@1.57.0 installed
// outside the repo; run with PW pointing at that folder while `npm run dev` is up:
//   PW=/path/to/scratch node tools/shoot.mjs <outDir> '[["name","query",390,844,1500,"step;step"]]'
// SCHEME=dark shoots in dark mode (prefers-color-scheme), as Reddit's dark theme would.
// Steps: "click:Text" clicks a button by name, "wait:ms", "key:ArrowLeft", "hold:ms" holds Space.
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.env.PW}/`)('playwright');
const exe = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const [outDir, spec] = process.argv.slice(2);
const shots = JSON.parse(spec);
const browser = await chromium.launch({ executablePath: exe });
for (const [name, q, w, h, wait, steps = ''] of shots) {
  const page = await browser.newPage({
    viewport: { width: w, height: h },
    deviceScaleFactor: w > 900 ? 1 : 2,
    colorScheme: process.env.SCHEME === 'dark' ? 'dark' : 'light',
  });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  // A query starting with '/' is a path (e.g. '/garage.html?angle=side'), else the game's query.
  await page.goto(`http://localhost:5320${q.startsWith('/') ? q : `/?${q}`}`);
  await page.waitForTimeout(wait);
  for (const s of steps.split(';').filter(Boolean)) {
    const [k, v] = [s.slice(0, s.indexOf(':')), s.slice(s.indexOf(':') + 1)];
    if (k === 'click') await page.getByRole('button', { name: v }).first().click();
    else if (k === 'wait') await page.waitForTimeout(Number(v));
    else if (k === 'key') await page.keyboard.press(v);
    else if (k === 'hold') { await page.keyboard.down(' '); await page.waitForTimeout(Number(v)); await page.keyboard.up(' '); }
  }
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log(name, errs.length ? 'ERRORS ' + errs.join(' | ') : 'ok');
  await page.close();
}
await browser.close();
