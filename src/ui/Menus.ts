import { OUTFITS, OUTFIT_SLOTS, type Outfit } from '../player/SkierRig';
import type { SaveStore, Settings } from '../save/SaveStore';
import { PARKS, type ParkDef } from '../world/parks';
import { escapeHtml } from './Hud';

export type MenuActions = {
  ride: (parkId: string) => void;
  openParks: () => void;
  openSettings: (from: 'title' | 'pause') => void;
  openControls: (from: 'title' | 'pause') => void;
  openPage: (kind: 'locker' | 'credits') => void;
  lookChanged: (look: Settings['look']) => void;
  back: () => void;
  resume: () => void;
  restart: () => void;
  quitToParks: () => void;
  watchReplay: () => void;
  watchSavedReplay: (parkId: string) => void;
  saveReplay: () => boolean;
  settingsChanged: (s: Settings) => void;
  resetSave: () => void;
  replayCommand: (cmd: 'toggle' | 'seek' | 'speed' | 'cam' | 'exit', value?: number | string) => void;
  uiSound: (kind: 'move' | 'select' | 'back') => void;
};

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

function medalDots(level: number): string {
  return `<span class="medals">${[1, 2, 3].map((i) => `<span class="medal m${i} ${level >= i ? 'on' : ''}"></span>`).join('')}</span>`;
}

export const CONTROLS_HTML = `
<div class="controls-table">
  <kbd>A / D</kbd><span>Carve on snow · spin in the air</span>
  <kbd>W</kbd><span>Tuck for speed · frontflip in the air</span>
  <kbd>S</kbd><span>Brake · backflip in the air (with A/D = cork)</span>
  <kbd>← / →</kbd><span>Air roll (with A/D = flatspin)</span>
  <kbd>Space</kbd><span>Hold to load, release to pop</span>
  <kbd>↓</kbd><span>Hold at the lip: chill, half-speed style rotation</span>
  <kbd>Shift / Q / E</kbd><span>Mute / Tail / Japan grab (hold 0.3 s)</span>
  <kbd>On rails</kbd><span>A / D rotate the slide · Space pops off</span>
  <kbd>R</kbd><span>Restart run</span>
  <kbd>C</kbd><span>Switch view: chase camera / first-person visor</span>
  <kbd>V</kbd><span>Free camera (pauses) — WASD/QE move, drag to look</span>
  <kbd>Esc / P</kbd><span>Pause</span>
  <kbd>Gamepad</kbd><span>LS carve/flip · RS roll · A pop · LB/X/Y grabs · Start pause</span>
</div>`;

function outfitFigure(o: Outfit): string {
  return `<span class="outfit-fig" aria-hidden="true"><i style="background:${o.helmet}"></i><b style="background:linear-gradient(180deg, ${o.jacket} 45%, ${o.jacketLow} 55%)"></b><u style="background:${o.pants}"></u><s style="background:${o.skis}"></s></span>`;
}

const svgIcon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  home: svgIcon('M3 20 L9.5 9 L13 14 L15.5 10.5 L21 20 Z'),
  locker: svgIcon('M8 3 L5 5 L3 10 L6 11 L6 21 L18 21 L18 11 L21 10 L19 5 L16 3 Q12 6 8 3 Z'),
  controls: svgIcon('M6 8 H18 A4 4 0 0 1 18 18 L16 16 H8 L6 18 A4 4 0 0 1 6 8 Z M8 11 V14 M6.5 12.5 H9.5 M15.5 12 h.01 M17.5 13.5 h.01'),
  settings: svgIcon('M12 8.5 A3.5 3.5 0 1 0 12 15.5 A3.5 3.5 0 1 0 12 8.5 Z M12 2.5 V5 M12 19 V21.5 M2.5 12 H5 M19 12 H21.5 M5.3 5.3 L7 7 M17 17 L18.7 18.7 M5.3 18.7 L7 17 M17 7 L18.7 5.3'),
  back: svgIcon('M15 5 L8 12 L15 19'),
  lock: '<svg class="lock" viewBox="0 0 24 24" aria-label="Locked"><path d="M7 11 V8 A5 5 0 0 1 17 8 V11 M5 11 H19 V21 H5 Z"/></svg>',
};

/** Pin spots on the drawn mountain, in park order. */
const PIN_SPOTS: Array<[number, number]> = [
  [300, 420],
  [520, 250],
  [770, 350],
  [410, 330],
  [650, 450],
  [560, 380],
];

/** Original illustrated massif with one pin per park. */
function parkMap(parks: Array<{ id: string; name: string; open: boolean; medal: number }>): string {
  const ridge = (seed: number, baseY: number, amp: number, step: number) => {
    let d = `M0 600 L0 ${baseY}`;
    let r = seed;
    for (let x = 0; x <= 1000; x += step) {
      r = (r * 9301 + 49297) % 233280;
      const peak = Math.sin((x / 1000) * Math.PI) * amp;
      d += ` L${x} ${(baseY - peak - (r / 233280) * amp * 0.35).toFixed(0)}`;
    }
    return `${d} L1000 600 Z`;
  };
  const trees = Array.from({ length: 46 }, (_, i) => {
    const x = (i * 97) % 1000;
    const y = 530 + ((i * 53) % 70);
    const s = 7 + ((i * 31) % 6);
    return `<path class="map-tree" d="M${x} ${y - s * 2.2} L${x - s} ${y} L${x + s} ${y} Z"/>`;
  }).join('');
  const pins = parks
    .map((p, i) => {
      const [x, y] = PIN_SPOTS[i] ?? [150 + ((i * 170) % 700), 300 + ((i * 90) % 200)];
      const run = `M${x} ${y + 6} C ${x - 30} ${y + 60}, ${x + 40} ${y + 90}, ${x + 5} ${y + 150}`;
      return `<path class="map-run ${p.open ? '' : 'locked'}" d="${run}"/>
        <g class="map-pin ${p.open ? '' : 'locked'}" data-park="${p.id}" data-action="${p.open ? 'ride' : 'locked'}" role="button" aria-label="${escapeHtml(p.name)}" transform="translate(${x} ${y})">
          <circle class="pin-halo" r="24" cy="-16"/>
          <path class="pin-body" d="M0 4 C -10 -6, -12 -14, -12 -20 A12 12 0 1 1 12 -20 C 12 -14, 10 -6, 0 4 Z"/>
          <text class="pin-num" y="-15">${i + 1}</text>
          <text class="pin-label" y="28">${escapeHtml(p.name)}</text>
          ${p.medal ? `<circle class="pin-medal m${p.medal}" cx="11" cy="-31" r="5"/>` : ''}
        </g>`;
    })
    .join('');
  return `<svg class="park-map" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="pm-far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fb4d6"/><stop offset="1" stop-color="#6c82a8"/></linearGradient>
      <linearGradient id="pm-snow" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#e8eef7"/><stop offset="1" stop-color="#b8c6dd"/></linearGradient>
      <linearGradient id="pm-base" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe7f2"/><stop offset="1" stop-color="#c9d5e6"/></linearGradient>
    </defs>
    <path d="${ridge(7, 300, 120, 50)}" fill="url(#pm-far)" opacity="0.7"/>
    <path d="M60 600 L300 260 L380 300 L520 140 L600 210 L690 170 L860 360 L960 600 Z" fill="url(#pm-snow)"/>
    <path d="M520 140 L560 250 L530 360 L600 600 L960 600 L860 360 L690 170 L600 210 Z" fill="#9fb0cb" opacity="0.35"/>
    <path d="M300 260 L330 330 L290 420 M520 140 L505 230 L540 300 M690 170 L700 260 L750 330" class="map-ridge"/>
    <path d="${ridge(3, 530, 40, 40)}" fill="url(#pm-base)"/>
    ${trees}
    ${pins}
  </svg>`;
}

export class Menus {
  private readonly root: HTMLElement;
  private replayEls: { scrub: HTMLInputElement; time: HTMLElement; play: HTMLButtonElement; label: HTMLElement } | null = null;

  constructor(
    private readonly save: SaveStore,
    private readonly actions: MenuActions,
  ) {
    const el = document.querySelector<HTMLElement>('#screen');
    if (!el) throw new Error('Missing #screen');
    this.root = el;
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.root.addEventListener('keydown', (e) => {
      const el = e.target as HTMLElement;
      if ((e.key === 'Enter' || e.key === ' ') && el.classList.contains('park-card')) {
        e.preventDefault();
        el.click();
      }
    });
  }

  clear(): void {
    this.root.innerHTML = '';
    this.replayEls = null;
  }

  private topbar(active: 'home' | 'locker'): string {
    const tab = (id: string, action: string, label: string, icon: string) =>
      `<button class="tab ${active === id ? 'on' : ''}" data-action="${action}">${icon}<span>${label}</span></button>`;
    return `<nav class="topbar">
      ${tab('home', active === 'home' ? 'noop' : 'back', 'Home', ICONS.home)}
      ${tab('locker', active === 'locker' ? 'noop' : 'locker', 'Locker', ICONS.locker)}
      ${tab('controls', 'controls-title', 'Controls', ICONS.controls)}
      ${tab('settings', 'settings-title', 'Settings', ICONS.settings)}
    </nav>`;
  }

  title(): void {
    const bests = PARKS.map((p) => {
      const rec = this.save.record(p.id);
      const open = this.save.isUnlocked(p);
      return `<div class="best-row ${open ? '' : 'locked'}"><span class="best-name">${escapeHtml(p.name)}</span><span class="best-score">${open ? (rec.best ? fmt(rec.best) : '—') : 'Locked'}</span>${medalDots(rec.medal)}</div>`;
    }).join('');
    this.root.innerHTML = `
      <div class="home" data-screen="title">
        ${this.topbar('home')}
        <div class="home-col">
          <div class="logo">Cork<span>Neven</span></div>
          <div class="sub">Freestyle skiing. Carve, pop, cork, stomp — link it all into one line.</div>
          <div class="home-card ride-card">
            <div class="card-kicker">Solo</div>
            <div class="card-title">Freeride session</div>
            <div class="card-text">Drop into a park, score lines and earn medals to unlock the next one.</div>
            <button class="btn primary big" data-action="parks" autofocus>Ride <span class="key-chip">Enter</span></button>
          </div>
          <div class="home-card">
            <div class="card-kicker">Your bests</div>
            ${bests}
          </div>
          <div class="home-links">
            <button class="link" data-action="controls-title">How to play</button>
            <button class="link" data-action="credits">Credits</button>
          </div>
        </div>
      </div>`;
    this.focusFirst();
  }

  parks(): void {
    const cards = PARKS.map((p) => this.parkCard(p)).join('');
    const pins = PARKS.map((p) => ({ id: p.id, name: p.name, open: this.save.isUnlocked(p), medal: this.save.record(p.id).medal }));
    this.root.innerHTML = `
      <div class="park-select" data-screen="parks">
        <div class="map-wrap">${parkMap(pins)}</div>
        <aside class="park-panel">
          <div class="panel-head">
            <button class="icon-btn" data-action="back" aria-label="Back">${ICONS.back}</button>
            <div><h2>Choose a park</h2><div class="sub">Medals unlock the next park. Bests and replays stay in this browser.</div></div>
          </div>
          <div class="parks">${cards}</div>
        </aside>
      </div>`;
    const select = (id: string | undefined) =>
      this.root.querySelectorAll<Element>('.park-card, .map-pin').forEach((el) => el.classList.toggle('hot', !!id && (el as HTMLElement).dataset.park === id));
    this.root.querySelectorAll<HTMLElement>('.park-card, .map-pin').forEach((el) => {
      el.addEventListener('pointerenter', () => select(el.dataset.park));
      el.addEventListener('focus', () => select(el.dataset.park));
    });
    this.focusFirst();
    select((document.activeElement as HTMLElement | null)?.dataset?.park);
  }

  private parkCard(p: ParkDef): string {
    const rec = this.save.record(p.id);
    const unlocked = this.save.isUnlocked(p);
    const req = p.unlock ? PARKS.find((x) => x.id === p.unlock?.park) : null;
    const medalName = ['', 'bronze', 'silver', 'gold'][p.unlock?.medal ?? 0];
    const hasReplay = unlocked && rec.best > 0;
    const jumps = p.features.filter((f) => f.type === 'kicker').length;
    const rails = p.features.filter((f) => f.type === 'rail').length;
    return `
      <div class="park-card ${unlocked ? '' : 'locked'}" role="button" tabindex="0" data-action="${unlocked ? 'ride' : 'locked'}" data-park="${p.id}">
        <div class="swatch" style="background: linear-gradient(180deg, ${p.palette.skyTop}, ${p.palette.skyHorizon} 70%, ${p.palette.snowTint})"></div>
        <div class="park-info">
          <div class="name">${escapeHtml(p.name)}</div>
          <div class="desc">${unlocked ? escapeHtml(p.subtitle) : `Locked — earn ${medalName} at ${escapeHtml(req?.name ?? '')}`}</div>
          <div class="facts">${jumps} jump${jumps === 1 ? '' : 's'} · ${rails} rail${rails === 1 ? '' : 's'} · ${(p.length / 1000).toFixed(2)} km</div>
          <div class="meta"><span>${rec.best ? `Best ${fmt(rec.best)}` : 'No runs yet'}</span>${medalDots(rec.medal)}<span class="medal-goals">${p.medals.map((m) => fmt(m / 1000) + 'k').join(' / ')}</span></div>
        </div>
        <div class="park-go">
          ${unlocked ? '<span class="go">Ride ↗</span>' : ICONS.lock}
          ${hasReplay ? `<button class="mini" data-action="saved-replay" data-park="${p.id}">Replay</button>` : ''}
        </div>
      </div>`;
  }

  locker(): void {
    const look = this.save.data.settings.look;
    const o = look.outfit;
    const presets = Object.entries(OUTFITS)
      .map(
        ([id, p]) => `<button class="outfit ${look.preset === id ? 'on' : ''}" data-action="look-preset" data-value="${id}">
          ${outfitFigure(p)}<span class="outfit-name">${id[0].toUpperCase() + id.slice(1)}</span>
        </button>`,
      )
      .join('');
    const swatches = OUTFIT_SLOTS.map(
      ([key, label]) => `<label class="swatch-row"><span>${label}</span><input type="color" value="${o[key]}" data-look="${key}" aria-label="${label} colour" /></label>`,
    ).join('');
    const fitSeg = [
      ['0', 'Slim'],
      ['0.5', 'Regular'],
      ['1', 'Baggy'],
    ]
      .map(([v, l]) => `<button data-action="look-fit" data-value="${v}" class="${Math.abs(o.fit - Number(v)) < 0.26 ? 'on' : ''}">${l}</button>`)
      .join('');
    const bodySeg = (['rider', 'snowman'] as const)
      .map((b) => `<button data-action="look-body" data-value="${b}" class="${look.body === b ? 'on' : ''}">${b === 'rider' ? 'Rider' : 'Snowman'}</button>`)
      .join('');
    this.root.innerHTML = `
      <div class="home locker" data-screen="locker">
        ${this.topbar('locker')}
        <div class="home-col">
          <div class="home-card">
            <div class="card-kicker">Locker</div>
            <div class="card-title">Your rider</div>
            <div class="settings-row"><span>Body</span><span class="seg">${bodySeg}</span></div>
            <div class="settings-row"><span>Fit</span><span class="seg">${fitSeg}</span></div>
            <div class="sub" style="margin-top:12px">Kits</div>
            <div class="outfits">${presets}</div>
            <div class="sub" style="margin-top:12px">Colours ${look.preset === 'custom' ? '<span class="badge">CUSTOM</span>' : ''}</div>
            <div class="swatches">${swatches}</div>
          </div>
          <div class="btn-row"><button class="btn" data-action="back">Done</button></div>
        </div>
      </div>`;
    this.focusFirst();
  }

  private setLook(change: Partial<Settings['look']>, outfit?: Partial<Outfit>): void {
    const cur = this.save.data.settings.look;
    this.actions.lookChanged({ ...cur, ...change, outfit: { ...cur.outfit, ...(change.outfit ?? {}), ...(outfit ?? {}) } });
  }

  credits(): void {
    this.root.innerHTML = `
      <div class="backdrop"></div>
      <div class="screen-card" data-screen="credits">
        <h2>Credits</h2>
        <div class="credits">
          <p>Game code, physics, terrain, parks, audio and UI are original work for CorkNeven.</p>
          <p><b>Rider body</b> — “Animated Base Character” by <a href="https://quaternius.com" target="_blank" rel="noopener">Quaternius</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> via <a href="https://poly.pizza/m/cwYvO5UauX" target="_blank" rel="noopener">Poly Pizza</a>. Re-posed and re-coloured in code.</p>
          <p><b>Snowy pine</b> — “Pine Tree with Snow” by Chris Lee, <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a> via <a href="https://poly.pizza/m/3pWKPFASEn-" target="_blank" rel="noopener">Poly Pizza</a>. Merged and rescaled.</p>
          <p><b>Snowman on Skis</b> (optional import) — by marsmicro, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> via <a href="https://sketchfab.com/3d-models/snowman-on-skis-ff2da874e91b445cbe54a512176c2610" target="_blank" rel="noopener">Sketchfab</a>. The built-in snowman is original.</p>
          <p class="muted">Inspired by browser freestyle ski games. No assets from other games are used.</p>
        </div>
        <div class="btn-row"><button class="btn" data-action="back">Back</button></div>
      </div>`;
    this.focusFirst();
  }

  pause(): void {
    this.root.innerHTML = `
      <div class="backdrop"></div>
      <div class="side-menu" data-screen="pause">
        <div class="card-kicker">Paused</div>
        <button class="menu-item primary" data-action="resume">Resume <span class="key-chip">Esc</span></button>
        <button class="menu-item" data-action="restart">Restart run <span class="key-chip">R</span></button>
        <button class="menu-item" data-action="controls-pause">Controls</button>
        <button class="menu-item" data-action="settings-pause">Settings</button>
        <button class="menu-item" data-action="quit">Exit to parks</button>
      </div>`;
    this.focusFirst();
  }

  controls(): void {
    this.root.innerHTML = `
      <div class="backdrop"></div>
      <div class="screen-card" data-screen="controls">
        <h2>Controls</h2>
        ${CONTROLS_HTML}
        <div class="btn-row"><button class="btn" data-action="back">Back</button></div>
      </div>`;
    this.focusFirst();
  }

  settings(): void {
    const s = this.save.data.settings;
    const seg = (key: string, options: Array<[string, string]>, value: string) =>
      `<span class="seg">${options.map(([v, l]) => `<button data-action="set" data-key="${key}" data-value="${v}" class="${v === value ? 'on' : ''}">${l}</button>`).join('')}</span>`;
    const range = (key: keyof Settings, value: number) =>
      `<input type="range" min="0" max="1" step="0.05" value="${value}" data-setting="${key}" aria-label="${key}" />`;
    this.root.innerHTML = `
      <div class="backdrop"></div>
      <div class="screen-card" data-screen="settings">
        <h2>Settings</h2>
        <div class="settings-row"><span>Graphics</span>${seg('quality', [['high', 'High'], ['low', 'Performance']], s.quality)}</div>
        <div class="settings-row"><span>Speed units</span>${seg('units', [['kmh', 'km/h'], ['mph', 'mph']], s.units)}</div>
        <div class="settings-row"><span>Control hints</span>${seg('hints', [['true', 'On'], ['false', 'Off']], String(s.hints))}</div>
        <div class="settings-row"><span>Master volume</span>${range('master', s.master)}</div>
        <div class="settings-row"><span>Effects</span>${range('sfx', s.sfx)}</div>
        <div class="settings-row"><span>Music</span>${range('music', s.music)}</div>
        <div class="btn-row">
          <button class="btn" data-action="back">Done</button>
          <button class="btn ghost" data-action="reset-save">Reset progress</button>
        </div>
      </div>`;
    this.focusFirst();
  }

  results(r: { park: ParkDef; score: number; bestTrick: string; tricks: number; medal: number; pb: boolean; newMedal: boolean; unlocked: string[]; time: number; crashes: number }): void {
    const medalName = ['No medal', 'Bronze', 'Silver', 'Gold'][r.medal];
    const unlockedNames = r.unlocked.map((id) => PARKS.find((p) => p.id === id)?.name ?? id);
    const next = r.park.medals.find((m) => m > r.score);
    this.root.innerHTML = `
      <div class="backdrop"></div>
      <div class="screen-card" data-screen="results">
        <div class="card-kicker">Run complete</div>
        <h2>${escapeHtml(r.park.name)} ${r.pb ? '<span class="badge">PERSONAL BEST</span>' : ''}</h2>
        <div class="results-score">${fmt(r.score)}</div>
        <div class="sub">${medalDots(r.medal)} &nbsp;${medalName}${r.newMedal ? ' — new!' : ''}${next ? ` · next medal at ${fmt(next)}` : ''}</div>
        <div class="results-grid">
          <div><span>Best trick</span>${escapeHtml(r.bestTrick || '—')}</div>
          <div><span>Tricks landed</span>${r.tricks}</div>
          <div><span>Run time</span>${Math.floor(r.time / 60)}:${(r.time % 60).toFixed(1).padStart(4, '0')}</div>
          <div><span>Crashes</span>${r.crashes}</div>
        </div>
        ${unlockedNames.length ? `<div class="sub" style="color:var(--gold);font-weight:700">Unlocked: ${escapeHtml(unlockedNames.join(', '))}</div>` : ''}
        <div class="btn-row">
          <button class="btn primary" data-action="restart">Ride again</button>
          <button class="btn" data-action="replay">Watch replay</button>
          <button class="btn ghost" data-action="save-replay">Save replay</button>
          <button class="btn ghost" data-action="quit">Parks</button>
        </div>
      </div>`;
    this.focusFirst();
  }

  replayBar(duration: number): void {
    this.root.innerHTML = `
      <div class="replay-tag">REPLAY</div>
      <div class="replay-label" data-el="label"></div>
      <div class="replay-bar" data-screen="replay">
        <button data-action="rp-toggle" data-el="play">Pause</button>
        <input type="range" min="0" max="${duration.toFixed(2)}" step="0.01" value="0" data-el="scrub" aria-label="Replay position" />
        <span data-el="time" style="font-variant-numeric:tabular-nums;font-size:13px;min-width:44px">0.0</span>
        <button data-action="rp-speed" data-value="0.25">¼×</button>
        <button data-action="rp-speed" data-value="1" class="on">1×</button>
        <button data-action="rp-cam">Camera</button>
        <button data-action="rp-exit">Exit</button>
      </div>`;
    this.replayEls = {
      scrub: this.root.querySelector('[data-el="scrub"]') as HTMLInputElement,
      time: this.root.querySelector('[data-el="time"]') as HTMLElement,
      play: this.root.querySelector('[data-el="play"]') as HTMLButtonElement,
      label: this.root.querySelector('[data-el="label"]') as HTMLElement,
    };
  }

  updateReplay(t: number, playing: boolean, label: string, cam: string): void {
    if (!this.replayEls) return;
    if (document.activeElement !== this.replayEls.scrub) this.replayEls.scrub.value = t.toFixed(2);
    this.replayEls.time.textContent = `${t.toFixed(1)}s`;
    this.replayEls.play.textContent = playing ? 'Pause' : 'Play';
    this.replayEls.label.textContent = label;
    const camBtn = this.root.querySelector('[data-action="rp-cam"]');
    if (camBtn) camBtn.textContent = `Cam: ${cam}`;
  }

  freecam(): void {
    this.root.innerHTML = `<div class="freecam-tag">FREE CAMERA — WASD / Q E move · Shift fast · drag or arrows look · V to return</div>`;
  }

  toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'freecam-tag';
    el.style.top = 'auto';
    el.style.bottom = '90px';
    el.textContent = text;
    this.root.appendChild(el);
    setTimeout(() => el.remove(), 1800);
  }

  private focusFirst(): void {
    const el = this.root.querySelector<HTMLElement>('[autofocus], .btn.primary, .menu-item.primary, .park-card:not(.locked), .btn');
    el?.focus({ preventScroll: true });
  }

  private readonly onClick = (e: MouseEvent) => {
    const target = (e.target as Element).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const a = target.dataset.action;
    const park = target.dataset.park ?? '';
    e.stopPropagation();
    if (a === 'noop') return;
    this.actions.uiSound(a === 'back' ? 'back' : 'select');
    switch (a) {
      case 'parks':
        this.actions.openParks();
        break;
      case 'ride':
        this.actions.ride(park);
        break;
      case 'locked':
        this.actions.uiSound('back');
        break;
      case 'locker':
        this.actions.openPage('locker');
        break;
      case 'credits':
        this.actions.openPage('credits');
        break;
      case 'saved-replay':
        this.actions.watchSavedReplay(park);
        break;
      case 'controls-title':
        this.actions.openControls('title');
        break;
      case 'controls-pause':
        this.actions.openControls('pause');
        break;
      case 'settings-title':
        this.actions.openSettings('title');
        break;
      case 'settings-pause':
        this.actions.openSettings('pause');
        break;
      case 'back':
        this.actions.back();
        break;
      case 'resume':
        this.actions.resume();
        break;
      case 'restart':
        this.actions.restart();
        break;
      case 'quit':
        this.actions.quitToParks();
        break;
      case 'replay':
        this.actions.watchReplay();
        break;
      case 'save-replay': {
        const ok = this.actions.saveReplay();
        target.textContent = ok ? 'Saved ✓' : 'Storage full';
        (target as HTMLButtonElement).disabled = true;
        break;
      }
      case 'reset-save':
        if (target.dataset.confirm === '1') {
          this.actions.resetSave();
          target.textContent = 'Progress reset';
        } else {
          target.dataset.confirm = '1';
          target.textContent = 'Click again to confirm';
        }
        break;
      case 'look-preset': {
        const id = target.dataset.value ?? 'freeride';
        this.setLook({ preset: id, outfit: { ...(OUTFITS[id] ?? OUTFITS.freeride) } });
        this.locker();
        break;
      }
      case 'look-body':
        this.setLook({ body: target.dataset.value === 'snowman' ? 'snowman' : 'rider' });
        this.locker();
        break;
      case 'look-fit':
        this.setLook({}, { fit: Number(target.dataset.value) });
        this.locker();
        break;
      case 'set': {
        const s = { ...this.save.data.settings } as Record<string, unknown>;
        const key = target.dataset.key ?? '';
        const v = target.dataset.value ?? '';
        s[key] = v === 'true' ? true : v === 'false' ? false : v;
        this.actions.settingsChanged(s as Settings);
        target.parentElement?.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === target));
        break;
      }
      case 'rp-toggle':
        this.actions.replayCommand('toggle');
        break;
      case 'rp-speed':
        this.actions.replayCommand('speed', Number(target.dataset.value));
        target.parentElement?.querySelectorAll('[data-action="rp-speed"]').forEach((b) => b.classList.toggle('on', b === target));
        break;
      case 'rp-cam':
        this.actions.replayCommand('cam');
        break;
      case 'rp-exit':
        this.actions.replayCommand('exit');
        break;
    }
  };

  private readonly onInput = (e: Event) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.look) {
      const key = el.dataset.look as keyof Outfit;
      this.setLook({ preset: 'custom' }, { [key]: el.value } as Partial<Outfit>);
      this.root.querySelector('.outfit.on')?.classList.remove('on');
    } else if (el.dataset.setting) {
      const s = { ...this.save.data.settings, [el.dataset.setting]: Number(el.value) };
      this.actions.settingsChanged(s);
    } else if (el.dataset.el === 'scrub') {
      this.actions.replayCommand('seek', Number(el.value));
    }
  };
}
