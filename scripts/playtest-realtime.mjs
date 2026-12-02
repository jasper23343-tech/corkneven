// Real-time playtest with real keyboard input (no manual clock). Logs a timeline.
import { chromium } from '@playwright/test';
const url = process.argv[2] ?? 'http://127.0.0.1:5188/';
const park = process.argv[3] ?? 'larchwood';
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
await page.goto(url); await page.waitForFunction(() => !!window.__CORKNEVEN__);
await page.locator('[data-action="parks"]').click();
await page.locator(`.park-card[data-park="${park}"]`).click();
const kickers = await page.evaluate(() => window.__CORKNEVEN__.kickers());
console.log('kickers', JSON.stringify(kickers.map(k => ({ z: Math.round(k.lipZ ?? k.z), x: Math.round(k.x ?? 0) }))));
const st = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
let last = '', t0 = Date.now(), held = false, spun = 0, shots = 0, prevMode = 'ground', prevY = 0;
const lips = kickers.map(k => k.lipZ ?? k.z);
while (Date.now() - t0 < 45000) {
  const s = await st(); const [x, y, z] = s.skier.pos; const t = ((Date.now() - t0) / 1000).toFixed(2);
  const mode = s.skier.mode;
  if (mode !== prevMode) console.log(t, `MODE ${prevMode}->${mode}`, `z=${z.toFixed(1)} v=${s.skier.speedKmh} h=${s.skier.heightAboveSnow}`, s.lastLanding || '');
  prevMode = mode;
  const next = lips.find(l => l > z - 1);
  if (mode === 'ground' && next !== undefined && next - z < 9 && next - z > 0 && !held) { await page.keyboard.down('Space'); held = true; }
  if (held && (next === undefined || next - z < 0.6 || mode !== 'ground')) { await page.keyboard.up('Space'); held = false; spun = Date.now(); await page.keyboard.down('KeyA'); }
  if (spun && Date.now() - spun > 700) { await page.keyboard.up('KeyA'); spun = 0; }
  if ((Date.now() - t0) % 4000 < 60 && shots < 12) { await page.screenshot({ path: `artifacts/screens/rt-${park}-${shots++}.png` }); }
  const line = `${t} ${mode} x=${x.toFixed(1)} y=${y.toFixed(1)} z=${z.toFixed(1)} ${s.skier.speedKmh}kmh h=${s.skier.heightAboveSnow} ${s.state}`;
  if (Math.floor(Number(t) * 2) !== Math.floor(Number(last) * 2)) console.log(line);
  last = t;
  if (s.state !== 'playing') { console.log('STATE', s.state); break; }
  await page.waitForTimeout(30);
}
const perf = await page.evaluate(() => window.__CORKNEVEN__.perf());
console.log('perf', JSON.stringify(perf), 'errors', errs);
await browser.close();
