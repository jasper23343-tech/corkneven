import type { Input } from '../core/Input';

/** On-screen stick (carve/spin + flip) and POP / GRAB buttons for touch devices. */
export class TouchControls {
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly pop: HTMLElement;
  private readonly grab: HTMLElement;
  private pointerId: number | null = null;

  constructor(private readonly input: Input) {
    this.stick = document.querySelector('#touch-stick') as HTMLElement;
    this.knob = document.querySelector('#touch-knob') as HTMLElement;
    this.pop = document.querySelector('#touch-pop') as HTMLElement;
    this.grab = document.querySelector('#touch-grab') as HTMLElement;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
    document.body.classList.toggle('touch', !!coarse);

    this.stick.addEventListener('pointerdown', this.onStickDown);
    window.addEventListener('pointermove', this.onStickMove);
    window.addEventListener('pointerup', this.onStickUp);
    window.addEventListener('pointercancel', this.onStickUp);
    this.bindButton(this.pop, (d) => (this.input.touch.pop = d));
    this.bindButton(this.grab, (d) => (this.input.touch.grab = d));
  }

  setVisible(visible: boolean): void {
    const el = document.querySelector('#touch-controls') as HTMLElement;
    el.style.visibility = visible ? 'visible' : 'hidden';
  }

  private bindButton(el: HTMLElement, set: (down: boolean) => void): void {
    const down = (e: PointerEvent) => {
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      el.classList.add('down');
      set(true);
    };
    const up = () => {
      el.classList.remove('down');
      set(false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  private readonly onStickDown = (e: PointerEvent) => {
    e.preventDefault();
    this.pointerId = e.pointerId;
    this.onStickMove(e);
  };

  private readonly onStickMove = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    const r = this.stick.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2);
    let dy = (e.clientY - cy) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    this.knob.style.transform = `translate(${dx * 45}px, ${dy * 45}px)`;
    this.input.touch.steer = Math.abs(dx) > 0.15 ? dx : 0;
    this.input.touch.flip = Math.abs(dy) > 0.35 ? -dy : 0;
  };

  private readonly onStickUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.knob.style.transform = '';
    this.input.touch.steer = 0;
    this.input.touch.flip = 0;
  };

  dispose(): void {
    window.removeEventListener('pointermove', this.onStickMove);
    window.removeEventListener('pointerup', this.onStickUp);
    window.removeEventListener('pointercancel', this.onStickUp);
  }
}
