import { expect, test, type Page } from '@playwright/test';

/**
 * Gameplay verification: drives the deterministic simulation through the
 * scripted-rider probe (src/game/devProbe.ts) and asserts real outcomes —
 * speed, airtime, landing grades, trick names, rails, crashes, saves, replay.
 */

type ProbeResult = { log: string; final: Snap; landings: string[]; tricks: string[] };
type Snap = {
  state: string;
  score: number;
  crashes: number;
  runTime: number;
  skier: { mode: string; pos: number[]; speedKmh: number; heading: number; airTime: number };
};

const errors: string[] = [];

async function boot(page: Page): Promise<void> {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('./');
  await page.waitForFunction(() => !!(window as unknown as { probe?: unknown }).probe && !!window.__THREE_GAME_DIAGNOSTICS__, null, { timeout: 20_000 });
}

async function probe(page: Page, park: string, secs: number, plan: string | null): Promise<ProbeResult> {
  return page.evaluate(
    ([p, s, planSrc]) => {
      const w = window as unknown as {
        probe: (a: string, b: number, c: unknown, d?: unknown) => ProbeResult;
        plans: Record<string, (...a: unknown[]) => unknown>;
        __CORKNEVEN__: { start(id: string): void; kickers(): Array<{ lipZ: number; x: number }> };
      };
      w.__CORKNEVEN__.start(p as string);
      const K = w.__CORKNEVEN__.kickers();
      // eslint-disable-next-line no-new-func
      const plan = planSrc ? new Function('plans', 'K', `return ${planSrc}`)(w.plans, K) : null;
      return w.probe(p as string, s as number, plan, { fromZ: 1e9 });
    },
    [park, secs, plan] as const,
  );
}

const text = (page: Page) => page.evaluate(() => JSON.parse((window as unknown as { render_game_to_text(): string }).render_game_to_text()) as Snap);
const shot = (page: Page, name: string) => page.screenshot({ path: `artifacts/screens/${name}.png` });

test.describe('CorkNeven gameplay', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('cn-cleared')) {
        localStorage.clear();
        sessionStorage.setItem('cn-cleared', '1');
      }
    });
    await boot(page);
  });

  test('boots to the title screen with a rendered scene and no errors', async ({ page }) => {
    await expect(page.locator('[data-screen="title"]')).toBeVisible();
    await expect(page.locator('.logo').first()).toContainText('Cork');
    await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.renderer.calls ?? 0) > 5);
    await shot(page, '01-title');
    expect(errors).toEqual([]);
  });

  test('momentum: gravity builds speed and drag caps it', async ({ page }) => {
    const r = await probe(page, 'larchwood', 9, null);
    const s = r.final.skier;
    // The steep drop-in gets the rider moving fast; drag still caps it.
    expect(s.speedKmh).toBeGreaterThan(45);
    expect(s.speedKmh).toBeLessThan(100);
    expect(s.pos[2]).toBeGreaterThan(20);
  });

  test('carving: A/D turns the skis and changes the line', async ({ page }) => {
    const left = await probe(page, 'larchwood', 4, `() => ({ steer: -1 })`);
    const right = await probe(page, 'larchwood', 4, `() => ({ steer: 1 })`);
    expect(left.final.skier.heading).toBeGreaterThan(0.3);
    expect(right.final.skier.heading).toBeLessThan(-0.3);
    expect(left.final.skier.pos[0]).toBeGreaterThan(right.final.skier.pos[0] + 2);
  });

  test('kicker: pop off Table 1 gives real airtime and a clean landing', async ({ page }) => {
    const r = await probe(page, 'larchwood', 20, `plans.trick(K[0].lipZ - 10, K[0].lipZ - 0.3, 0, {})`);
    const big = r.landings.find((l) => /air=(1\.[5-9]|[2-9])/.test(l));
    expect(big, r.landings.join('\n')).toBeTruthy();
    expect(big).toMatch(/stomp|clean/);
    await shot(page, '02-after-table1');
  });

  test('tricks: cork, backflip and spin are named and scored', async ({ page }) => {
    const cork = await probe(page, 'larchwood', 20, `plans.trick(K[0].lipZ - 10, K[0].lipZ - 0.3, 0.6, { steer: 1, flip: -1 }, 'grabMute')`);
    expect(cork.tricks.join()).toMatch(/Cork \d+ Mute/);
    const back = await probe(page, 'larchwood', 20, `plans.trick(K[0].lipZ - 10, K[0].lipZ - 0.3, 0.35, { flip: -1 })`);
    expect(back.tricks.join()).toMatch(/Backflip/);
    const spin = await probe(page, 'larchwood', 20, `plans.trick(K[0].lipZ - 10, K[0].lipZ - 0.3, 0.5, { steer: -1 }, 'grabTail')`);
    expect(spin.tricks.join()).toMatch(/Left (360|540) Tail/);
    const pts = (s: string) => Number(/\((\d+)\)/.exec(s)?.[1] ?? 0);
    expect(pts(cork.tricks.find((t) => t.includes('Cork')) ?? '')).toBeGreaterThan(pts(spin.tricks.find((t) => t.includes('Tail')) ?? ''));
  });

  test('landing detection: holding a flip into the snow crashes and drops the line', async ({ page }) => {
    const r = await probe(page, 'larchwood', 20, `plans.trick(K[0].lipZ - 10, K[0].lipZ - 0.3, 9, { flip: -1, steer: 1 })`);
    expect(r.landings.some((l) => l.includes('crash')), r.landings.join('\n')).toBe(true);
    expect(r.final.crashes).toBeGreaterThan(0);
  });

  test('crash recovery: holding W after getting up does not crash again', async ({ page }) => {
    // Arrange: over-rotate off Table 1 so the crash ends on its steep landing, then hold W.
    // (Getting up on a steep slope used to launch the rider; W then threw a frontflip and crashed again.)
    const r = await probe(
      page,
      'larchwood',
      22,
      `(() => { let crashed = false, prev = '', firstUp = -1; const crashes = []; window.__crashTimes = crashes;
        return (t, s) => { const m = s.skier.mode; if (m === 'crash' && prev !== 'crash') crashes.push(t); if (prev === 'crash' && m !== 'crash' && firstUp < 0) firstUp = t; prev = m;
          if (m === 'crash') crashed = true;
          if (crashed) return { flip: 1 };
          if (m === 'air') return s.skier.pos[2] > K[0].lipZ - 1 ? { flip: -1, steer: 1 } : {};
          const z = s.skier.pos[2]; return { pop: z > K[0].lipZ - 9 && z < K[0].lipZ - 0.3 }; }; })()`,
    );
    const times = await page.evaluate(() => (window as unknown as { __crashTimes: number[] }).__crashTimes);
    // Act happened in the probe; Assert: one crash, then at least 3 s of riding with W held.
    expect(r.final.crashes).toBeGreaterThan(0);
    expect(times.length).toBeGreaterThan(0);
    const second = times[1] ?? Infinity;
    expect(second - times[0]).toBeGreaterThan(4);
  });

  test('bumps: carving with tuck held over rollers and banks never crashes', async ({ page }) => {
    // Arrange: hold W (tuck) and weave across the centre lane, never popping. Rollers and
    // banked turns throw the rider into small unplanned airs. (Held W/A/D used to become a
    // flip/spin in those airs and the rider landed upside down or sideways and crashed.)
    const weave = `(() => (t, s) => { const [x,,z] = s.skier.pos; const dx = x - window.__CORKNEVEN__.centerX(z);
      const target = Math.sin(t * 1.3) * 5; const head = JSON.parse(render_game_to_text()).skier.heading;
      const desired = Math.max(-0.4, Math.min(0.4, (target - dx) * 0.2)) + Math.atan2(window.__CORKNEVEN__.centerX(z + 1) - window.__CORKNEVEN__.centerX(z - 1), 2);
      return { flip: 1, steer: Math.max(-1, Math.min(1, -(desired - head) * 3)) }; })()`;
    // Act
    const larch = await probe(page, 'larchwood', 32, weave);
    const bends = await probe(page, 'bends', 25, weave); // ends before the centre rail at z≈905
    // Assert: the fixture really left the snow, and nothing crashed.
    expect(larch.landings.length + bends.landings.length).toBeGreaterThan(0);
    expect(larch.final.crashes, larch.landings.join('\n')).toBe(0);
    expect(bends.final.crashes, bends.landings.join('\n')).toBe(0);
  });

  test('rails: riding onto the box and the rail scores a slide', async ({ page }) => {
    const rails = await page.evaluate(() => (window as unknown as { __CORKNEVEN__: { rails(): Array<{ x: number; z: number }> } }).__CORKNEVEN__.rails());
    const steerTo = (x: number) => `(() => (t, s) => { const [px,,z] = s.skier.pos; if (s.skier.mode !== 'ground' || z < ${rails[0].z - 40} || z > ${rails[0].z - 1}) return { steer: 0 };
      const head = JSON.parse(render_game_to_text()).skier.heading; const desired = Math.max(-0.5, Math.min(0.5, (${x} - px) * 0.25));
      return { steer: Math.max(-1, Math.min(1, -(desired - head) * 3)) }; })()`;
    const box = await probe(page, 'larchwood', 24, steerTo(rails[0].x));
    expect(box.tricks.join()).toMatch(/Box/);
    const rail = await probe(page, 'larchwood', 24, steerTo(rails[1].x));
    expect(rail.tricks.join()).toMatch(/Rail/);
  });

  test('full run: finish, results, medal persistence and replay', async ({ page }) => {
    const r = await probe(page, 'larchwood', 110, `plans.trick(K[0].lipZ - 10, K[0].lipZ - 0.3, 0.6, { steer: 1, flip: -1 }, 'grabMute')`); // 1.4 km course
    expect(r.final.state).toBe('results');
    await expect(page.locator('[data-screen="results"]')).toBeVisible();
    await shot(page, '03-results');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('corkneven.save.v1') ?? '{}'));
    expect(saved.parks.larchwood.runs).toBe(1);
    expect(saved.parks.larchwood.best).toBeGreaterThan(0);
    expect(await page.evaluate(() => !!localStorage.getItem('corkneven.replay.v1.larchwood'))).toBe(true);

    // Replay: plays forward in real time, camera cycles.
    await page.evaluate(() => (window as unknown as { __CORKNEVEN__: { setManualClock(b: boolean): void } }).__CORKNEVEN__.setManualClock(false));
    await page.locator('[data-action="replay"]').click();
    await expect(page.locator('[data-screen="replay"]')).toBeVisible();
    const t0 = Number(await page.locator('[data-el="scrub"]').inputValue());
    await page.waitForTimeout(1200);
    const t1 = Number(await page.locator('[data-el="scrub"]').inputValue());
    expect(t1).toBeGreaterThan(t0);
    await page.locator('[data-action="rp-cam"]').click();
    await expect(page.locator('[data-action="rp-cam"]')).toContainText('orbit');
    await page.waitForTimeout(400);
    await shot(page, '04-replay-orbit');

    // Free camera from replay.
    await page.keyboard.press('KeyV');
    await expect(page.locator('.freecam-tag')).toBeVisible();
    const before = await page.evaluate(() => (window as unknown as { __CORKNEVEN__: unknown }) && 0);
    void before;
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyW');
    await shot(page, '05-freecam');
    await page.keyboard.press('KeyV');
    await expect(page.locator('[data-screen="replay"]')).toBeVisible();

    // Persistence across reload.
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { probe?: unknown }).probe);
    await page.locator('[data-action="parks"]').click();
    await expect(page.locator('.park-card[data-park="larchwood"]')).toContainText('Best');
    expect(errors).toEqual([]);
  });

  test('progression: medals unlock the next park', async ({ page }) => {
    await page.locator('[data-action="parks"]').click();
    await expect(page.locator('.park-card[data-park="glacier"]')).toHaveClass(/locked/);
    await page.evaluate(() => {
      localStorage.setItem('corkneven.save.v1', JSON.stringify({ version: 1, settings: {}, parks: { larchwood: { best: 16000, medal: 2, bestTrick: '', runs: 1 } }, totalRuns: 1 }));
    });
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { probe?: unknown }).probe);
    await page.locator('[data-action="parks"]').click();
    await expect(page.locator('.park-card[data-park="glacier"]')).not.toHaveClass(/locked/);
    await expect(page.locator('.park-card[data-park="bigair"]')).toHaveClass(/locked/);
    await shot(page, '06-parks');
  });

  test('real keyboard input: hold Space to load, pop and ride', async ({ page }) => {
    await page.locator('[data-action="parks"]').click();
    await page.locator('.park-card[data-park="larchwood"]').click();
    await expect(page.locator('#hud')).toBeVisible();
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(600);
    await page.keyboard.up('KeyD');
    await page.keyboard.down('Space');
    await page.waitForTimeout(400);
    const charge = await page.locator('#hud-charge-fill').evaluate((el) => parseFloat((el as HTMLElement).style.width));
    expect(charge).toBeGreaterThan(20);
    await page.keyboard.up('Space');
    await page.waitForTimeout(150);
    const s = await text(page);
    expect(s.skier.speedKmh).toBeGreaterThan(5);
    await shot(page, '07-riding');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen="pause"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen="pause"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('performance budget: draw calls and triangles stay in range', async ({ page }) => {
    // Arrange + act: ride 6 s into Glacier (mid-run view: forest, banks, features, shadows, post passes).
    await probe(page, 'glacier', 6, null);
    const perf = await page.evaluate(() => {
      const w = window as unknown as { advanceTime(ms: number): void; __CORKNEVEN__: { perf(): { calls: number; triangles: number; frameMs: number } } };
      w.advanceTime(16);
      return w.__CORKNEVEN__.perf();
    });
    console.log('perf', JSON.stringify(perf));
    // Assert: budget covers every pass of a frame (shadow + main + post-processing).
    expect(perf.calls).toBeLessThan(240);
    expect(perf.triangles).toBeLessThan(500_000);
  });
});
