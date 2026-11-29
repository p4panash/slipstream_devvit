// Plays a live race in real time using only what a person sees in the HUD (dev tool, not shipped):
// the corner callout (BRAKE), toasts ("Held behind", "is alongside") and the slingshot prompt.
// Reaction time ~180 ms. Records a video. Needs playwright@1.57.0 outside the repo:
//   PW=/path/to/scratch node tools/play.mjs <outDir> <name> "<query>" [style]
// style: "cues" (default) reacts to HUD cues only (blind to the road);
//        "sighted" also reads car positions through the ?debug=1 hook, like eyes on the road, and
//        drives on simple human rules: brake on the cue, pull out of a hold into the clearest lane,
//        fire a full slingshot well before a corner, take the inside at hairpins, dodge hazards.
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.env.PW}/`)('playwright');
const exe = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const [outDir, name, q, style = 'cues', racesArg = '1'] = process.argv.slice(2);
const races = Number(racesArg);
const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, recordVideo: { dir: outDir, size: { width: 390, height: 844 } } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
await page.goto(`http://localhost:5320/?${q}`);
await page.waitForTimeout(1500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REACT = 180;
for (let race = 1; race <= races; race++) {
if (race > 1) {
  await page.getByRole('button', { name: 'Race again' }).click();
  await page.waitForTimeout(800);
}
await page.getByRole('button', { name: 'Start' }).click();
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
  const eye = style === 'sighted' ? await page.evaluate(() => {
    const r = window.__slip;
    if (!r) return null;
    const me = r.me;
    const tr = r.track;
    const M = 60000;
    const lane = me.lc >= 0 ? me.to : me.lane;
    const occ = (x, l) => Math.abs(x - l * 100) < 75;
    const lanes = [0, 1, 2, 3].map((l) => {
      let ahead = 80 * M;
      let side = false;
      for (const p of r.pos) {
        if (p.done || p.s >= tr.raceLen || !occ(p.x, l)) continue;
        const d = p.s - me.s;
        if (Math.abs(d) < 5.5 * M) side = true;
        if (d > 0 && d - 4.5 * M < ahead) ahead = d - 4.5 * M;
      }
      let hz = 999;
      const lap = Math.floor(me.s / tr.lapLen);
      for (const h of tr.hazards) if (h.lane === l) { const d = (lap * tr.lapLen + h.at - me.s) / M; if (d > 0 && d < hz) hz = d; }
      return { ahead: ahead / M, side, hz };
    });
    const p = ((me.s % tr.lapLen) + tr.lapLen) % tr.lapLen;
    let corner = null;
    for (const g of [...tr.segments, ...tr.segments.map((x) => ({ ...x, start: x.start + tr.lapLen }))]) {
      if (g.kind === 'corner' && g.start + g.len > p) { corner = { type: g.type, inside: g.dir === 'R' ? 3 : 0, dist: (g.start - p) / M }; break; }
    }
    return { lane, lc: me.lc, blocked: me.blockedBy >= 0, meter: me.meter, lanes, corner };
  }) : null;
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
  } else if (eye && !braking && eye.lc < 0 && now - lastSwipe > 450) {
    const L = eye.lane;
    const opts = [L - 1, L + 1].filter((l) => l >= 0 && l <= 3 && !eye.lanes[l].side);
    const best = opts.sort((a, b) => eye.lanes[b].ahead - eye.lanes[a].ahead)[0];
    const c = eye.corner;
    let want = null;
    let why = '';
    if (eye.lanes[L].hz < 45 && best !== undefined && eye.lanes[best].hz > 45) { want = best; why = 'hazard'; }
    else if (eye.blocked && best !== undefined && eye.lanes[best].ahead > 8) { want = best; why = 'held'; }
    else if (eye.meter >= 800 && c && c.dist > 55 && best !== undefined && eye.lanes[best].ahead > 12) { want = best; why = 'slingshot'; }
    else if (c && c.type === 'hairpin' && c.dist < 110 && c.dist > 25 && L !== c.inside) {
      const step = c.inside > L ? L + 1 : L - 1;
      if (opts.includes(step) && eye.lanes[step].ahead > 10) { want = step; why = 'inside for the hairpin'; }
    }
    if (want !== null) {
      await sleep(REACT);
      const key = want < L ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.press(key);
      inputs++;
      lastSwipe = Date.now();
      log.push(`${((now - t0) / 1000).toFixed(1)} ${key === 'ArrowLeft' ? 'left' : 'right'} (${why})`);
    }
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
await page.screenshot({ path: `${outDir}/${name}-end${race}.png` });
const res = await page.evaluate(() => document.querySelector('.results')?.innerText ?? 'no results');
console.log(`--- race ${race}`);
console.log(log.splice(0).join('\n'));
console.log('inputs', inputs);
inputs = 0;
console.log(res.split('\n').filter((l) => l && !/^(BOT|bot|Race again|Race of Champions)$/.test(l)).join(' | '));
}
const video = page.video();
await ctx.close();
await video.saveAs(`${outDir}/${name}.webm`);
await video.delete();
await browser.close();
console.log(errs.length ? 'ERRORS ' + errs.join('|') : 'no page errors');
