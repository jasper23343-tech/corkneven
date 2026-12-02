/** Unified input → gameplay intents (keyboard, gamepad, touch, test injection). */

export type Intents = {
  steer: number; // -1 left .. 1 right (A/D)
  flip: number; // -1 back/brake (S) .. 1 front/tuck (W)
  roll: number; // -1 .. 1 (arrows)
  pop: boolean;
  chill: boolean;
  grabMute: boolean;
  grabTail: boolean;
  grabJapan: boolean;
};

export type InputEdge = 'restart' | 'pause' | 'freecam' | 'camera' | 'confirm' | 'replay';

export const emptyIntents = (): Intents => ({
  steer: 0,
  flip: 0,
  roll: 0,
  pop: false,
  chill: false,
  grabMute: false,
  grabTail: false,
  grabJapan: false,
});

export class Input {
  private readonly keys = new Set<string>();
  private readonly edgeListeners: Array<(edge: InputEdge) => void> = [];
  private injected: Partial<Intents> | null = null;
  private padPrev: boolean[] = [];
  readonly touch = { steer: 0, flip: 0, pop: false, grab: false };
  private smoothedSteer = 0;
  enabled = true;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  onEdge(fn: (edge: InputEdge) => void): void {
    this.edgeListeners.push(fn);
  }

  /** Test hook: override intents until cleared with null. */
  inject(intents: Partial<Intents> | null): void {
    this.injected = intents;
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  private emit(edge: InputEdge): void {
    for (const fn of this.edgeListeners) fn(edge);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'KeyR') this.emit('restart');
      if (e.code === 'Escape' || e.code === 'KeyP') this.emit('pause');
      if (e.code === 'KeyV') this.emit('freecam');
      if (e.code === 'KeyC') this.emit('camera');
      if (e.code === 'Enter') this.emit('confirm');
    }
    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onBlur = () => {
    this.keys.clear();
  };

  /** Sample intents for this simulation tick. */
  sample(dt: number, out: Intents): Intents {
    const k = this.keys;
    let steer = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    let flip = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    let roll = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    let pop = k.has('Space');
    let chill = k.has('ArrowDown');
    let grabMute = k.has('ShiftLeft') || k.has('ShiftRight');
    let grabTail = k.has('KeyQ');
    let grabJapan = k.has('KeyE');

    // Gamepad (standard mapping).
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      const dead = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
      const b = (i: number) => !!pad.buttons[i]?.pressed;
      steer += dead(pad.axes[0] ?? 0);
      flip += -dead(pad.axes[1] ?? 0) + (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
      roll += dead(pad.axes[2] ?? 0);
      pop ||= b(0);
      grabMute ||= b(4);
      grabTail ||= b(2);
      grabJapan ||= b(3);
      chill ||= b(11);
      const edges: Array<[number, InputEdge]> = [
        [9, 'pause'],
        [8, 'restart'],
        [1, 'camera'],
      ];
      for (const [i, edge] of edges) {
        if (b(i) && !this.padPrev[i]) this.emit(edge);
        this.padPrev[i] = b(i);
      }
      break;
    }

    steer += this.touch.steer;
    flip += this.touch.flip;
    pop ||= this.touch.pop;
    grabMute ||= this.touch.grab;

    if (this.injected) {
      const inj = this.injected;
      steer = inj.steer ?? steer;
      flip = inj.flip ?? flip;
      roll = inj.roll ?? roll;
      pop = inj.pop ?? pop;
      chill = inj.chill ?? chill;
      grabMute = inj.grabMute ?? grabMute;
      grabTail = inj.grabTail ?? grabTail;
      grabJapan = inj.grabJapan ?? grabJapan;
    }

    if (!this.enabled) {
      steer = flip = roll = 0;
      pop = chill = grabMute = grabTail = grabJapan = false;
    }

    // Keyboard steering ramps in over ~80 ms so digital keys carve smoothly.
    const target = Math.max(-1, Math.min(1, steer));
    const rate = Math.abs(target) > Math.abs(this.smoothedSteer) ? 14 : 20;
    this.smoothedSteer += (target - this.smoothedSteer) * (1 - Math.exp(-rate * dt));
    out.steer = this.injected?.steer ?? this.smoothedSteer;
    out.flip = Math.max(-1, Math.min(1, flip));
    out.roll = Math.max(-1, Math.min(1, roll));
    out.pop = pop;
    out.chill = chill;
    out.grabMute = grabMute;
    out.grabTail = grabTail;
    out.grabJapan = grabJapan;
    return out;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
