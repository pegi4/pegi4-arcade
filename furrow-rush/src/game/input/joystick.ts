// Floating virtual joystick (copied from back-stack input.ts): touch/drag anywhere
// that isn't UI. Mouse drag and WASD/arrow keys on desktop.

export class Joystick {
  /** Screen-space direction, x right / y down, magnitude 0..1. */
  x = 0;
  y = 0;
  active = false;
  /** Combined output of read() (no allocation). */
  readonly out = { x: 0, y: 0 };
  private pointerId: number | null = null;
  private ox = 0;
  private oy = 0;
  private readonly radius = 62;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private keys = new Set<string>();
  private el: HTMLElement;
  onFirstInput: (() => void) | null = null;

  constructor(el: HTMLElement) {
    this.el = el;
    this.base = document.createElement('div');
    this.base.className = 'joy-base';
    this.knob = document.createElement('div');
    this.knob.className = 'joy-knob';
    this.base.appendChild(this.knob);
    el.appendChild(this.base);

    el.addEventListener('pointerdown', this.down, { passive: false });
    el.addEventListener('contextmenu', this.noMenu);
    window.addEventListener('pointermove', this.move, { passive: false });
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    window.addEventListener('blur', this.reset);
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
  }

  private isUi(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest('[data-ui]');
  }

  private down = (e: PointerEvent) => {
    this.onFirstInput?.();
    if (this.pointerId !== null || this.isUi(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    this.ox = e.clientX;
    this.oy = e.clientY;
    this.active = true;
    this.x = this.y = 0;
    this.base.style.display = 'block';
    this.base.style.transform = `translate3d(${this.ox}px, ${this.oy}px, 0) translate(-50%, -50%)`;
    this.knob.style.transform = 'translate(-50%, -50%)';
  };

  private move = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      this.release();
      return;
    }
    e.preventDefault();
    let dx = e.clientX - this.ox;
    let dy = e.clientY - this.oy;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) {
      // drag the base along so the stick never "sticks" at the rim
      const over = len - this.radius;
      this.ox += (dx / len) * over;
      this.oy += (dy / len) * over;
      dx = e.clientX - this.ox;
      dy = e.clientY - this.oy;
      this.base.style.transform = `translate3d(${this.ox}px, ${this.oy}px, 0) translate(-50%, -50%)`;
    }
    const l2 = Math.hypot(dx, dy);
    const dead = 6;
    const mag = l2 < dead ? 0 : Math.min(1, (l2 - dead) / (this.radius - dead));
    this.x = l2 > 0 ? (dx / l2) * mag : 0;
    this.y = l2 > 0 ? (dy / l2) * mag : 0;
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return;
    this.release();
  };

  private noMenu = (e: Event) => e.preventDefault();

  cancel(): void {
    this.reset();
  }

  private release(): void {
    this.pointerId = null;
    this.active = false;
    this.x = this.y = 0;
    this.base.style.display = 'none';
  }

  private reset = () => {
    this.release();
    this.keys.clear();
  };

  private keydown = (e: KeyboardEvent) => {
    // typing into a text field must never steer
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const k = e.key.toLowerCase();
    if (k === 'w' || k === 'a' || k === 's' || k === 'd' || k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') {
      this.onFirstInput?.();
      this.keys.add(k);
      e.preventDefault();
    }
  };
  private keyup = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  /** Combined input vector (touch takes priority over keys), written to `out`. */
  read(): { x: number; y: number } {
    const o = this.out;
    if (this.active) {
      o.x = this.x;
      o.y = this.y;
      return o;
    }
    let x = 0;
    let y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    const l = Math.hypot(x, y);
    o.x = l > 0 ? x / l : 0;
    o.y = l > 0 ? y / l : 0;
    return o;
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.down);
    this.el.removeEventListener('contextmenu', this.noMenu);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    window.removeEventListener('blur', this.reset);
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    this.base.remove();
  }
}
