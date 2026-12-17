/**
 * Eingabeverwaltung: Tastatur (physische Tastencodes, layoutunabhängig),
 * Mausbewegung im Pointer-Lock und Maustasten.
 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.enabled = false; // nur im Spiel aktiv
    this.listeners = { keydown: [], keyup: [], mousedown: [], wheel: [], lockchange: [] };

    window.addEventListener('keydown', (e) => {
      // Text-Eingaben (Chat, Namensfeld) nicht abfangen
      if (isTyping(e.target)) return;
      if (this.enabled && GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.listeners.keydown.forEach((fn) => fn(e.code, e));
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (!isTyping(e.target)) this.listeners.keyup.forEach((fn) => fn(e.code, e));
    });
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Ausreißer mancher Browser beim Lock-Wechsel filtern
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault(); // Mittelklick-Autoscroll verhindern
      this.listeners.mousedown.forEach((fn) => fn(e.button, e));
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.listeners.wheel.forEach((fn) => fn(Math.sign(e.deltaY)));
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      this.listeners.lockchange.forEach((fn) => fn(this.locked));
    });
    document.addEventListener('pointerlockerror', () => {
      this.locked = false;
      this.listeners.lockchange.forEach((fn) => fn(false));
    });
  }

  on(type, fn) { this.listeners[type].push(fn); }

  down(code) { return this.enabled && this.keys.has(code); }

  /** Pointer-Lock anfordern (muss aus einer Nutzeraktion heraus erfolgen). */
  lock() {
    try {
      const p = this.canvas.requestPointerLock?.({ unadjustedMovement: true });
      // Manche Browser kennen unadjustedMovement nicht → ohne Option erneut versuchen
      if (p && typeof p.catch === 'function') p.catch(() => { try { this.canvas.requestPointerLock(); } catch { /* ignorieren */ } });
    } catch {
      try { this.canvas.requestPointerLock(); } catch { /* Headless / nicht unterstützt */ }
    }
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Liest die gesammelte Mausbewegung und setzt sie zurück. */
  consumeMouse() {
    const d = [this.mouseDX, this.mouseDY];
    this.mouseDX = this.mouseDY = 0;
    return d;
  }
}

const GAME_KEYS = new Set(['Tab', 'Space', 'ControlLeft', 'ControlRight', 'KeyF', 'KeyQ', 'KeyE', 'KeyR', 'ShiftLeft', 'ArrowUp', 'ArrowDown']);

export function isTyping(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
