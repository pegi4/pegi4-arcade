// Floating virtual joystick (copied from back-stack input.ts): touch/drag anywhere
// that isn't UI. Mouse drag and WASD/arrow keys on desktop.

/** HUD buttons where a thumb rests: a drag that starts on one drives (a tap still taps). */
const DRAG_THROUGH = '.slot-bottomDock [data-ui], .slot-aboveDock [data-ui], .slot-rightEdge [data-ui], .meta-dock [data-ui]';
/** A press that moves this far (px) is a drag. */
const DRAG_PX = 8;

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
  /** Eased key direction (screen angle, rad) and whether keys steered last frame. */
  private keyAng = 0;
  private keyOn = false;
  /** The key direction being held (and for how long), and the settled one a tap returns to. */
  private keyTarget = 0;
  private keyHeld = 0;
  private keyBase = 0;
  /** How long the settled direction has been held (a nudge off a long cruise eases; manoeuvring does not). */
  private keyBaseRun = 0;
  /** Seconds the keys have pointed off the settled direction. */
  private keyOff = 0;
  private el: HTMLElement;
  /** A press on a HUD button in the thumb zone: a tap stays a tap, a drag past DRAG_PX becomes the stick. */
  private press: { id: number; x: number; y: number } | null = null;
  /** The press turned into a drag: swallow the click its release would send to the button. */
  private eatClick = false;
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
    window.addEventListener('pointerdown', this.downUi, true);
    window.addEventListener('click', this.click, true);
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
    this.begin(e.pointerId, e.clientX, e.clientY);
  };

  /** Pointer down on a HUD button where the thumb rests (the dock, the side gauges). */
  private downUi = (e: PointerEvent) => {
    this.eatClick = false;
    if (this.pointerId !== null || !(e.target instanceof Element) || !e.target.closest(DRAG_THROUGH)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  private click = (e: MouseEvent) => {
    if (!this.eatClick) return;
    this.eatClick = false;
    e.stopPropagation();
    e.preventDefault();
  };

  /** Start the stick at (x, y) for this pointer. */
  private begin(id: number, x: number, y: number): void {
    this.pointerId = id;
    this.ox = x;
    this.oy = y;
    this.active = true;
    this.x = this.y = 0;
    this.base.style.display = 'block';
    this.base.style.transform = `translate3d(${this.ox}px, ${this.oy}px, 0) translate(-50%, -50%)`;
    this.knob.style.transform = 'translate(-50%, -50%)';
  }

  private move = (e: PointerEvent) => {
    const pr = this.press;
    if (pr && e.pointerId === pr.id && this.pointerId === null) {
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        this.press = null;
        return;
      }
      // dragged off a dock button: that is the stick, not a tap
      if (Math.hypot(e.clientX - pr.x, e.clientY - pr.y) < DRAG_PX) return;
      this.press = null;
      this.eatClick = true;
      this.onFirstInput?.();
      this.begin(pr.id, pr.x, pr.y);
    }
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
    if (this.press && e.pointerId === this.press.id) this.press = null;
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
    this.press = null;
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

  /**
   * Combined input vector (touch takes priority over keys), written to `out`. Keys
   * only give 45° steps, so a new direction eases in (~0.15 s) and a tap snaps back to
   * the settled one: a quick tap of a side key is a small correction, not a 45° swerve.
   * Anything past 45° turns at once.
   */
  read(dt = 0): { x: number; y: number } {
    const o = this.out;
    if (this.active) {
      this.keyOn = false;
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
    if (x === 0 && y === 0) {
      this.keyOn = false;
      o.x = o.y = 0;
      return o;
    }
    const target = Math.atan2(y, x);
    const wrap = (v: number) => v - Math.round(v / (Math.PI * 2)) * Math.PI * 2;
    if (!this.keyOn) {
      this.keyAng = this.keyBase = this.keyTarget = target;
      this.keyHeld = this.keyBaseRun = this.keyOff = 0;
    } else {
      if (target !== this.keyTarget) {
        this.keyTarget = target;
        this.keyHeld = 0;
      }
      this.keyHeld += dt;
      if (target === this.keyBase) {
        this.keyBaseRun += dt;
        this.keyOff = 0;
      } else {
        this.keyOff += dt;
        if (this.keyHeld >= Joystick.keySettle) {
          this.keyBase = target;
          this.keyBaseRun = this.keyHeld;
          this.keyOff = 0;
        }
      }
      const d = wrap(target - this.keyAng);
      // a nudge: one 45° step off a direction cruised for a while, for a moment. It eases
      // in, and snaps back when the key is let go: a quick tap is a small correction.
      // Anything else (manoeuvring, turning round) is taken at once, like the stick.
      const nudge = target !== this.keyBase && this.keyBaseRun >= Joystick.keyCruise && this.keyOff < Joystick.keySettle && Math.abs(wrap(target - this.keyBase)) < Math.PI / 4 + 0.01;
      if (target === this.keyBase) this.keyAng += d * (1 - Math.exp(-dt / Joystick.keyBack));
      else if (nudge) this.keyAng += d * (1 - Math.exp(-dt / Joystick.keyEase));
      else this.keyAng = target;
      this.keyAng = wrap(this.keyAng);
    }
    this.keyOn = true;
    o.x = Math.cos(this.keyAng);
    o.y = Math.sin(this.keyAng);
    return o;
  }

  /** Key nudges: ease-in (s), snap back (s), how long a direction is held to be the settled one (s), and cruised before a nudge off it eases (s). */
  static readonly keyEase = 0.12;
  static readonly keyBack = 0.03;
  static readonly keySettle = 0.3;
  static readonly keyCruise = 0.6;

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointerdown', this.downUi, true);
    window.removeEventListener('click', this.click, true);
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
