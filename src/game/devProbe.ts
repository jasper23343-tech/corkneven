/**
 * Dev/test-only scripted riders. Exposed on window in dev builds and used by the
 * Playwright suite: `probe(park, seconds, plan)` drives the deterministic sim
 * with a per-tick intent function and returns a compact log.
 */
type Snapshot = {
  state: string;
  skier: { mode: string; pos: number[]; speedKmh: number; heightAboveSnow: number; airTime: number };
  events: string[];
  line: { tricks: string[] };
  score: number;
  lastLanding: string;
};
type Plan = (t: number, s: Snapshot) => Record<string, unknown> | null;
type Api = {
  start(id: string): void;
  setManualClock(on: boolean): void;
  inject(i: Record<string, unknown> | null): void;
  renderFrame(): void;
};

declare global {
  interface Window {
    probe?: (park: string, secs: number, plan: Plan | null, opts?: { every?: number; fromZ?: number }) => { log: string; final: Snapshot; landings: string[]; tricks: string[] };
    plans?: Record<string, (...args: never[]) => Plan>;
  }
}

export function installDevProbe(): void {
  const w = window as unknown as Window & { __CORKNEVEN__: Api; advanceTime(ms: number, render?: boolean): void; render_game_to_text(): string };
  const snap = () => JSON.parse(w.render_game_to_text()) as Snapshot;

  w.probe = (park, secs, plan, opts = {}) => {
    const api = w.__CORKNEVEN__;
    api.start(park);
    api.setManualClock(true);
    const out: string[] = [];
    const landings: string[] = [];
    const tricks = new Set<string>();
    let lastLanding = '';
    let s = snap();
    const every = opts.every ?? 8;
    for (let i = 0; i < secs * 8; i += 1) {
      const t = i / 8;
      api.inject(plan ? plan(t, s) : null);
      w.advanceTime(125, false);
      s = snap();
      if (s.lastLanding && s.lastLanding !== lastLanding) {
        lastLanding = s.lastLanding;
        landings.push(`z=${s.skier.pos[2].toFixed(0)} ${s.lastLanding}`);
      }
      s.line.tricks.forEach((x) => tricks.add(x));
      if (s.skier.pos[2] >= (opts.fromZ ?? -1e9) && (i % every === every - 1 || s.skier.mode !== 'ground')) {
        out.push([(t + 0.125).toFixed(2), s.skier.mode, s.skier.pos.map((v) => v.toFixed(1)).join(','), `${s.skier.speedKmh}kmh`, `h=${s.skier.heightAboveSnow}`, s.score].join(' | '));
      }
      if (s.state !== 'playing') {
        out.push(`STATE ${s.state}`);
        break;
      }
    }
    api.inject(null);
    api.renderFrame();
    return { log: out.join('\n'), final: s, landings, tricks: [...tricks] };
  };

  /**
   * Trick plan: pop over the lip between zMin..zLip, then hold the given inputs for
   * `hold` seconds of airtime, optional grab, then release to land.
   */
  const trick = (zMin: number, zLip: number, hold: number, inputs: Record<string, number | boolean>, grab?: string, steerX?: number): Plan => {
    let air = 0;
    let takeoffZ = -1e9;
    return (_t, s) => {
      const z = s.skier.pos[2];
      if (s.skier.mode === 'air') {
        if (air === 0) takeoffZ = z;
        air += 0.125;
      } else air = 0;
      const ours = takeoffZ > zMin && takeoffZ < zLip + 6;
      if (s.skier.mode !== 'air' || z < zMin || !ours) {
        // Optionally steer toward a target x on the approach.
        let steer = 0;
        if (steerX !== undefined && z < zMin) steer = Math.max(-1, Math.min(1, (s.skier.pos[0] - steerX) * 0.4));
        return { pop: z > zMin && z < zLip, steer, flip: 0 };
      }
      const on = air <= hold;
      const r: Record<string, unknown> = { pop: false, steer: 0, flip: 0, roll: 0 };
      if (on) Object.assign(r, inputs);
      if (grab && air > 0.25 && air < 1.1) r[grab] = true;
      return r;
    };
  };
  w.plans = { trick } as unknown as Record<string, (...args: never[]) => Plan>;
}
