/**
 * Eingabeverwaltung: Tastatur (physische Tastencodes, layoutunabhängig),
 * Mausbewegung im Pointer-Lock, Umsehen durch Ziehen (Fallback, falls der
 * Browser/Rahmen keinen Pointer-Lock erlaubt) und virtuelle Eingaben der
 * Touch-Steuerung (Joystick-Achse + virtuelle Tasten).
 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.locked = false;
    this.enabled = false; // nur im Spiel aktiv
    this.listeners = { keydown: [], keyup: [], mousedown: [], wheel: [], lockchange: [], lockerror: [] };
    this.virtualKeys = new Set(); // von der Touch-Steuerung gehaltene „Tasten“
    this.axis = { x: 0, y: 0 }; // Joystick: x rechts, y nach hinten (wie S), Betrag 0..1
    this.touchMode = false; // true, sobald per Touch gespielt wird
    this.dragging = false;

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
    window.addEventListener('mouseup', () => { this.dragging = false; });
    window.addEventListener('blur', () => { this.keys.clear(); this.dragging = false; });
    document.addEventListener('mousemove', (e) => {
      // Ohne Pointer-Lock: Umsehen bei gedrückter linker Maustaste
      if (!this.locked) {
        if (this.dragging && this.enabled && (e.buttons & 1)) {
          this.mouseDX += e.movementX;
          this.mouseDY += e.movementY;
        }
        return;
      }
      // Ausreißer mancher Browser beim Lock-Wechsel filtern
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault(); // Mittelklick-Autoscroll verhindern
      if (e.button === 0) this.dragging = true;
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
      this.listeners.lockerror.forEach((fn) => fn());
      this.listeners.lockchange.forEach((fn) => fn(false));
    });
  }

  on(type, fn) { this.listeners[type].push(fn); }

  down(code) { return this.enabled && (this.keys.has(code) || this.virtualKeys.has(code)); }

  /** Virtuelle Taste drücken/loslassen (Touch-Knöpfe) – löst dieselben Ereignisse aus wie die Tastatur. */
  pressVirtual(code, isDown) {
    if (isDown) {
      if (this.virtualKeys.has(code)) return;
      this.virtualKeys.add(code);
      this.listeners.keydown.forEach((fn) => fn(code, null));
    } else {
      if (!this.virtualKeys.delete(code)) return;
      this.listeners.keyup.forEach((fn) => fn(code, null));
    }
  }

  /** Umsehen per Touch (Pixel-Delta). */
  addLook(dx, dy) {
    if (!this.enabled) return;
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  clearVirtual() {
    for (const k of [...this.virtualKeys]) this.pressVirtual(k, false);
    this.axis.x = this.axis.y = 0;
  }

  /** Pointer-Lock anfordern (muss aus einer Nutzeraktion heraus erfolgen). */
  lock() {
    if (this.touchMode) return; // Touch braucht keinen Pointer-Lock
    // requestPointerLock liefert in neueren Browsern ein Promise, das bei Ablehnung
    // (z. B. in eingebetteten Frames) verworfen wird → immer abfangen, sonst
    // landet ein „Uncaught (in promise)" in der Konsole.
    const request = (opts) => {
      try {
        const p = opts ? this.canvas.requestPointerLock?.(opts) : this.canvas.requestPointerLock?.();
        return p && typeof p.catch === 'function' ? p : Promise.resolve();
      } catch (err) {
        return Promise.reject(err);
      }
    };
    // Manche Browser kennen unadjustedMovement nicht → ohne Option erneut versuchen
    request({ unadjustedMovement: true }).catch(() => request().catch(() => { /* Ziehen-Modus bleibt aktiv */ }));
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

const GAME_KEYS = new Set(['Tab', 'Space', 'KeyT', 'KeyG', 'ControlLeft', 'ControlRight', 'KeyF', 'KeyQ', 'KeyE', 'KeyR', 'ShiftLeft', 'ArrowUp', 'ArrowDown']);

export function isTyping(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
