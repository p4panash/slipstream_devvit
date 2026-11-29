// Plays a live race in real time using only what a person sees in the HUD (dev tool, not shipped):
// the corner callout (BRAKE), toasts ("Held behind", "is alongside") and the slingshot prompt.
// Reaction time ~180 ms. Records a video. Needs playwright@1.57.0 outside the repo:
//   PW=/path/to/scratch node tools/play.mjs <outDir> <name> "<query>" [style]
// style: "cues" (default) reacts to every cue; "lazy" only brakes on BRAKE and never changes lane.
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.env.PW}/`)('playwright');
const exe = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const [outDir, name, q, style = 'cues'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, recordVideo: { dir: outDir, size: { width: 390, height: 844 } } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(`http://localhost:5320/?${q}`);
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Start' }).click();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REACT = 180;
let braking = false;
let lastSwipe = 0;
let side = 'ArrowLeft';
let inputs = 0;
const log = [];
const t0 = Date.now();
while (Date.now() - t0 < 120_000) {
  const s = await page.evaluate(() => ({
    co: document.querySelector('.callout')?.getAttribute('data-state') ?? '',
    dist: document.querySelector('.co-dist')?.textContent ?? '',
    toast: document.querySelector('.toast.show')?.textContent ?? '',
    ready: document.querySelector('.meter-label')?.getAttribute('data-ready') === '1',
    results: !!document.querySelector('.results'),
    lap: document.querySelector('.hud-top span')?.textContent ?? '',
  }));
  if (s.results) break;
  const now = Date.now();
  const distM = parseInt(s.dist, 10);
  if (!braking && s.co === 'brake') {
    await sleep(REACT);
    await page.keyboard.down(' ');
    braking = true;
    inputs++;
    log.push(`${((now - t0) / 1000).toFixed(1)} brake (${s.dist})`);
  } else if (braking && (s.co === 'ok' || s.co === 'in')) {
    await page.keyboard.up(' ');
    braking = false;
  } else if (style === 'cues' && !braking && now - lastSwipe > 900) {
    let key = null;
    if (/Held behind/.test(s.toast)) key = side;
    else if (/alongside/.test(s.toast)) key = side = side === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    else if (s.ready && (Number.isNaN(distM) || distM > 50)) key = side;
    if (key) {
      await sleep(REACT);
      await page.keyboard.press(key);
      inputs++;
      lastSwipe = Date.now();
      log.push(`${((now - t0) / 1000).toFixed(1)} ${key === 'ArrowLeft' ? 'left' : 'right'} (${s.toast || (s.ready ? 'slingshot ready' : '')})`);
      // Next time try the other way round, like a person weaving.
      side = side === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    }
  }
  await sleep(30);
}
await page.waitForTimeout(2500);
await page.screenshot({ path: `${outDir}/${name}-end.png` });
const res = await page.evaluate(() => document.querySelector('.results')?.innerText ?? 'no results');
const video = page.video();
await ctx.close();
await video.saveAs(`${outDir}/${name}.webm`);
await video.delete();
await browser.close();
console.log(log.join('\n'));
console.log('inputs', inputs, errs.length ? 'ERRORS ' + errs.join('|') : 'ok');
console.log(res);
