import type { TrickResult } from '../player/Tricks';
import type { Terrain } from '../world/Terrain';

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Missing ${sel}`);
  return el;
};

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const SVG = 'http://www.w3.org/2000/svg';

/** Minimap frame: route drawn top (start) to bottom (finish) inside a 60×140 box. */
const MAP_W = 60;
const MAP_H = 140;
const MAP_PAD = 8;

type _Vec = { x: number; y: number; z: number };

export type HudFrame = {
  score: number;
  pending: number;
  lineCount: number;
  speed: number;
  progress: number;
  charge: number;
  live: string;
  nextMedal: string;
  time: number;
  x: number;
  z: number;
  altitude: number;
  metresLeft: number;
};

/** In-run heads-up display. */
export class Hud {
  /** Called when the on-screen MENU pill is pressed. */
  onMenu: (() => void) | null = null;
  /** Called when the on-screen View pill is pressed. */
  onView: (() => void) | null = null;

  private readonly root = $('#hud');
  private readonly parkName = $('#hud-park-name');
  private readonly progress = $('#hud-progress-fill');
  private readonly score = $('#hud-score-value');
  private readonly medalNext = $('#hud-medal-next');
  private readonly live = $('#hud-live');
  private readonly callout = $('#hud-callout');
  private readonly line = $('#hud-line');
  private readonly speed = $('#hud-speed-value');
  private readonly speedUnit = $('#hud-speed-unit');
  private readonly charge = $('#hud-charge-fill');
  private readonly time = $('#hud-time');
  private readonly alt = $('#hud-alt');
  private readonly left = $('#hud-left');
  private readonly hints = $('#hud-hints');
  private readonly map = document.querySelector<SVGSVGElement>('#hud-map')!;
  private dot: SVGCircleElement | null = null;
  private calloutTimer = 0;
  private shownScore = 0;
  private lastHintKey = '';
  private hintClock = 0;
  private mph = false;
  private route = { z0: 0, z1: 1, xMid: 0, xScale: 1 };
  private readonly visor = $('#visor');
  private readonly horizon = document.querySelector<SVGGElement>('.visor-horizon')!;
  private readonly compass = $('.visor-compass-strip');
  private readonly vAlt = $('#visor-alt');
  private readonly vAir = $('#visor-air');
  private readonly vSpd = $('#visor-spd');
  private readonly vPitch = $('#visor-pitch');
  private visorOn = false;
  private lastAlt = 0;
  private lastSpeed = 0;

  constructor() {
    $('#hud-menu').addEventListener('click', (e) => {
      e.stopPropagation();
      (e.currentTarget as HTMLElement).blur();
      this.onMenu?.();
    });
    $('#hud-view').addEventListener('click', (e) => {
      e.stopPropagation();
      (e.currentTarget as HTMLElement).blur();
      this.onView?.();
    });
    // Pitch ladder: horizon plus rungs every 10°, 4 px per degree.
    let ladder = '<line class="hz" x1="-190" y1="0" x2="190" y2="0"/>';
    for (let d = -40; d <= 40; d += 10) {
      if (d === 0) continue;
      const y = -d * 4;
      ladder += `<line x1="-46" y1="${y}" x2="-16" y2="${y}"/><line x1="16" y1="${y}" x2="46" y2="${y}"/><text x="54" y="${y + 4}">${d}</text>`;
    }
    this.horizon.innerHTML = ladder;
    // Compass strip: 0..720° so it can wrap, a tick every 15°.
    let strip = '';
    const names: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    for (let d = 0; d < 720; d += 15) strip += `<span class="${d % 90 === 0 ? 'major' : ''}">${names[d % 360] ?? (d % 45 === 0 ? String(d % 360) : '·')}</span>`;
    this.compass.innerHTML = strip;
  }

  /** Show or hide the first-person visor overlay. */
  setVisor(on: boolean): void {
    if (on === this.visorOn) return;
    this.visorOn = on;
    this.visor.classList.toggle('on', on);
    this.root.classList.toggle('pov', on);
  }

  /** Visor instruments from the camera's attitude. */
  updateVisor(camera: { getWorldDirection(v: _Vec): _Vec; up: _Vec; quaternion: unknown; matrixWorld: { elements: ArrayLike<number> } }, airTime: number): void {
    const e = camera.matrixWorld.elements;
    // Camera axes from the world matrix: x = right, y = up, z = back.
    const fx = -e[8];
    const fy = -e[9];
    const fz = -e[10];
    const pitch = Math.asin(Math.max(-1, Math.min(1, fy))) * (180 / Math.PI);
    const roll = Math.atan2(e[1], e[5]) * (180 / Math.PI);
    const heading = ((Math.atan2(fx, fz) * 180) / Math.PI + 360) % 360;
    this.horizon.setAttribute('transform', `rotate(${(-roll).toFixed(1)}) translate(0 ${(pitch * 4).toFixed(1)})`);
    // 15° per 34 px cell; centre the current heading under the marker.
    this.compass.style.transform = `translateX(${(-(heading + 360) * (34 / 15) + 0).toFixed(1)}px)`;
    this.vAlt.textContent = fmt(this.lastAlt);
    this.vAir.textContent = airTime.toFixed(1);
    this.vSpd.textContent = String(Math.round(this.lastSpeed * (this.mph ? 2.23694 : 3.6)));
    this.vPitch.textContent = `${Math.round(pitch)}°`;
  }

  show(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  setUnits(units: 'kmh' | 'mph'): void {
    this.mph = units === 'mph';
    this.speedUnit.textContent = this.mph ? 'mph' : 'km/h';
  }

  setPark(name: string): void {
    this.parkName.textContent = name;
    this.shownScore = 0;
    this.score.textContent = '0';
    this.callout.className = '';
    this.callout.innerHTML = '';
    this.line.textContent = '';
    this.hintClock = 0;
    this.hints.classList.remove('faded');
  }

  /** Draws the park's route, jumps and rails into the minimap. */
  setRoute(terrain: Terrain): void {
    const z0 = terrain.startZ;
    const z1 = terrain.finishZ;
    const n = 48;
    const xs: number[] = [];
    for (let i = 0; i <= n; i += 1) xs.push(terrain.centerX(z0 + ((z1 - z0) * i) / n));
    const minX = Math.min(...xs) - 14;
    const maxX = Math.max(...xs) + 14;
    // Exaggerate the meander a little so the route reads as a line, not a stick.
    const xScale = Math.min(1.6, (MAP_W - MAP_PAD * 2) / (maxX - minX));
    this.route = { z0, z1, xMid: (minX + maxX) / 2, xScale };
    const pts = xs.map((x, i) => this.mapPoint(x, z0 + ((z1 - z0) * i) / n));
    const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
    let html = `<path class="route-edge" d="${d}"/><path class="route" d="${d}"/>`;
    for (const r of terrain.rails) {
      const a = r.points[0];
      const b = r.points[r.points.length - 1];
      const [ax, ay] = this.mapPoint(a.x, a.z);
      const [bx, by] = this.mapPoint(b.x, b.z);
      html += `<line class="rail" x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}"/>`;
    }
    for (const o of terrain.obstacles) {
      const [ox, oy] = this.mapPoint(o.x, o.z);
      html += `<circle class="obstacle ${o.kind}" cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="${o.kind === 'tree' ? 1.1 : 1.3}"/>`;
    }
    for (const k of terrain.kickers) {
      const [kx, ky] = this.mapPoint(k.cx, k.z0 + k.rampLen);
      html += `<path class="kicker" d="M${(kx - 3.2).toFixed(1)} ${(ky + 1.6).toFixed(1)} L${kx.toFixed(1)} ${(ky - 2.4).toFixed(1)} L${(kx + 3.2).toFixed(1)} ${(ky + 1.6).toFixed(1)} Z"/>`;
    }
    const [sx, sy] = pts[0];
    const [fx, fy] = pts[pts.length - 1];
    html += `<circle class="start" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="1.8"/>`;
    html += `<rect class="finish" x="${(fx - 4).toFixed(1)}" y="${(fy - 1).toFixed(1)}" width="8" height="2"/>`;
    this.map.innerHTML = html;
    this.dot = document.createElementNS(SVG, 'circle');
    this.dot.setAttribute('class', 'rider');
    this.dot.setAttribute('r', '2.6');
    this.map.appendChild(this.dot);
  }

  private mapPoint(x: number, z: number): [number, number] {
    const { z0, z1, xMid, xScale } = this.route;
    const t = Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
    return [MAP_W / 2 + (x - xMid) * xScale, MAP_PAD + t * (MAP_H - MAP_PAD * 2)];
  }

  trick(t: TrickResult, lineCount: number, repeats: number): void {
    const gradeText = t.kind === 'rail' ? 'rail' : t.grade === 'stomp' ? 'stomped' : t.grade === 'sketchy' ? 'sketchy' : 'clean';
    const rep = repeats > 0 ? ` · repeat ×${[1, 0.7, 0.5, 0.3, 0.3][repeats]}` : '';
    this.callout.innerHTML = `<span class="grade">${gradeText}${rep}</span>${escapeHtml(t.name)}<span class="pts">+${fmt(t.points)}${lineCount > 1 ? ` · line ×${(1 + 0.3 * (lineCount - 1)).toFixed(1)}` : ''}</span>`;
    this.callout.className = `show ${t.grade}`;
    this.calloutTimer = 2.4;
  }

  message(text: string, sub = '', cls = ''): void {
    this.callout.innerHTML = `${escapeHtml(text)}${sub ? `<span class="pts">${escapeHtml(sub)}</span>` : ''}`;
    this.callout.className = `show ${cls}`;
    this.calloutTimer = 2.2;
  }

  update(dt: number, s: HudFrame): void {
    this.shownScore += (s.score - this.shownScore) * Math.min(1, dt * 8);
    if (Math.abs(s.score - this.shownScore) < 1) this.shownScore = s.score;
    this.score.textContent = fmt(this.shownScore);
    this.medalNext.textContent = s.nextMedal;
    this.speed.textContent = String(Math.round(s.speed * (this.mph ? 2.23694 : 3.6)));
    this.progress.style.width = `${(s.progress * 100).toFixed(1)}%`;
    this.charge.style.width = `${(s.charge * 100).toFixed(0)}%`;
    this.charge.classList.toggle('full', s.charge > 0.7);
    this.live.textContent = s.live;
    this.line.textContent = s.lineCount > 0 ? `LINE ${s.lineCount} · ${fmt(s.pending)} unbanked` : '';
    const m = Math.floor(s.time / 60);
    const sec = s.time - m * 60;
    this.time.textContent = `${m}:${sec < 10 ? '0' : ''}${sec.toFixed(1)}`;
    this.alt.textContent = fmt(s.altitude);
    this.lastAlt = s.altitude;
    this.lastSpeed = s.speed;
    this.left.textContent = this.mph ? (Math.max(0, s.metresLeft) / 1609.34).toFixed(2) : (Math.max(0, s.metresLeft) / 1000).toFixed(2);
    this.left.nextElementSibling!.textContent = this.mph ? 'mi' : 'km';
    if (this.dot) {
      const [px, py] = this.mapPoint(s.x, s.z);
      this.dot.setAttribute('cx', px.toFixed(1));
      this.dot.setAttribute('cy', py.toFixed(1));
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.callout.classList.remove('show');
    }
    // Control hints fade out once the run is under way; they come back on restart.
    this.hintClock += dt;
    this.hints.classList.toggle('faded', this.hintClock > 14);
  }

  setHints(key: string, html: string): void {
    if (key === this.lastHintKey) return;
    this.lastHintKey = key;
    this.hints.innerHTML = html;
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}
