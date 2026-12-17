/**
 * Touch-Steuerung für Tablets und Smartphones.
 *
 *  - Linke Bildschirmhälfte: schwebender Joystick (Bewegen, analog)
 *  - Rechte Bildschirmhälfte: Wischen zum Umsehen
 *  - Knöpfe rechts: Benutzen (E, halten möglich), Lampe (F), Rennen und
 *    Schleichen (umschaltbar), Batterie (R), Ablegen (Q), Inventar (Tab)
 *  - Pause-Knopf oben rechts, Hotbar-Slots antippen zum Auswählen
 *
 * Alle Knöpfe erzeugen virtuelle Tastendrücke über Input.pressVirtual – die
 * Spiellogik unterscheidet nicht zwischen Tastatur und Touch.
 */
import './touch.css';

const LOOK_SPEED = 1.35; // Pixel → Blickwinkel (relativ zur Mausempfindlichkeit)
const JOY_RADIUS = 56;

const BUTTONS = [
  { code: 'KeyE', label: 'Benutzen', cls: 'big', hold: true },
  { code: 'KeyF', label: 'Lampe' },
  { code: 'ShiftLeft', label: 'Rennen', toggle: true },
  { code: 'KeyC', label: 'Ducken', toggle: true },
  { code: 'KeyR', label: 'Batterie' },
  { code: 'KeyQ', label: 'Ablegen' },
  { code: 'Tab', label: 'Inventar' },
  // Nur im Koop sichtbar (body.mp)
  { code: 'KeyG', label: 'Ping', cls: 'mp-only' },
  { code: 'TouchCall', label: 'Rufen', cls: 'mp-only' },
];

export class TouchControls {
  /**
   * @param {Input} input
   * @param {{ onPause: Function, onSelectSlot: Function }} hooks
   */
  constructor(input, hooks) {
    this.input = input;
    this.hooks = hooks;
    this.visible = false;
    this.joy = null; // { id, cx, cy }
    this.look = null; // { id, x, y }
    this.build();
  }

  /** Aktiviert den Touch-Modus (beim ersten Berühren oder auf Touch-Geräten). */
  static detect(input, onActivate) {
    const activate = () => {
      if (input.touchMode) return;
      input.touchMode = true;
      document.body.classList.add('touch');
      onActivate?.();
    };
    if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) activate();
    addEventListener('touchstart', activate, { passive: true });
  }

  build() {
    const root = document.createElement('div');
    root.id = 'touch';
    root.className = 'hidden';
    root.innerHTML = `
      <div class="touch-zone" id="touch-zone"></div>
      <div class="joy" id="joy"><div class="joy-knob" id="joy-knob"></div></div>
      <button class="touch-pause glass" id="touch-pause" aria-label="Pause">
        <svg viewBox="0 0 24 24"><rect x="7" y="5" width="3.5" height="14" rx="1"/><rect x="13.5" y="5" width="3.5" height="14" rx="1"/></svg>
      </button>
      <div class="touch-buttons">
        ${BUTTONS.map((b) => `<button class="tbtn glass ${b.cls ?? ''}" data-code="${b.code}" data-toggle="${!!b.toggle}" data-hold="${!!b.hold}">${b.label}</button>`).join('')}
      </div>`;
    document.body.appendChild(root);
    this.root = root;

    // Hinweis für das Hochformat (per CSS nur im Spiel auf Touch-Geräten sichtbar)
    const rotate = document.createElement('div');
    rotate.className = 'rotate-hint';
    rotate.textContent = 'Dreh dein Gerät ins Querformat, um zu spielen.';
    document.body.appendChild(rotate);
    this.joyEl = root.querySelector('#joy');
    this.knob = root.querySelector('#joy-knob');

    // Bewegen/Umsehen
    const zone = root.querySelector('#touch-zone');
    zone.addEventListener('touchstart', (e) => this.onStart(e), { passive: false });
    zone.addEventListener('touchmove', (e) => this.onMove(e), { passive: false });
    zone.addEventListener('touchend', (e) => this.onEnd(e), { passive: false });
    zone.addEventListener('touchcancel', (e) => this.onEnd(e), { passive: false });

    // Knöpfe
    root.querySelectorAll('.tbtn').forEach((btn) => {
      const code = btn.dataset.code;
      const toggle = btn.dataset.toggle === 'true';
      btn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (toggle) {
          const on = !this.input.virtualKeys.has(code);
          // Rennen und Ducken schließen sich aus
          if (on && code === 'ShiftLeft') this.setToggle('KeyC', false);
          if (on && code === 'KeyC') this.setToggle('ShiftLeft', false);
          this.setToggle(code, on);
        } else {
          btn.classList.add('active');
          this.input.pressVirtual(code, true);
        }
      }, { passive: false });
      const up = (e) => {
        e.preventDefault();
        if (toggle) return;
        btn.classList.remove('active');
        this.input.pressVirtual(code, false);
      };
      btn.addEventListener('touchend', up, { passive: false });
      btn.addEventListener('touchcancel', up, { passive: false });
    });
    root.querySelector('#touch-pause').addEventListener('click', () => this.hooks.onPause?.());

    // Hotbar-Slots antippen
    document.getElementById('hotbar').addEventListener('click', (e) => {
      const slot = e.target.closest('.slot');
      if (!slot || !this.input.touchMode) return;
      const idx = [...slot.parentNode.children].indexOf(slot);
      this.hooks.onSelectSlot?.(idx);
    });
  }

  setToggle(code, on) {
    this.input.pressVirtual(code, on);
    this.root.querySelector(`.tbtn[data-code="${code}"]`)?.classList.toggle('active', on);
  }

  show(v) {
    if (v === this.visible) return;
    this.visible = v;
    this.root.classList.toggle('hidden', !v);
    document.body.classList.toggle('playing', v);
    if (!v) {
      this.input.clearVirtual();
      this.root.querySelectorAll('.tbtn').forEach((b) => b.classList.remove('active'));
      this.joy = this.look = null;
      this.joyEl.classList.remove('on');
    }
  }

  onStart(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45 && !this.joy) {
        this.joy = { id: t.identifier, cx: t.clientX, cy: t.clientY };
        this.joyEl.style.left = `${t.clientX}px`;
        this.joyEl.style.top = `${t.clientY}px`;
        this.joyEl.classList.add('on');
        this.setKnob(0, 0);
      } else if (!this.look) {
        this.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    }
  }

  onMove(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.joy?.id === t.identifier) {
        let dx = t.clientX - this.joy.cx, dy = t.clientY - this.joy.cy;
        const d = Math.hypot(dx, dy);
        if (d > JOY_RADIUS) { dx *= JOY_RADIUS / d; dy *= JOY_RADIUS / d; }
        this.setKnob(dx, dy);
        this.input.axis.x = dx / JOY_RADIUS;
        this.input.axis.y = dy / JOY_RADIUS;
      } else if (this.look?.id === t.identifier) {
        this.input.addLook((t.clientX - this.look.x) * LOOK_SPEED, (t.clientY - this.look.y) * LOOK_SPEED);
        this.look.x = t.clientX;
        this.look.y = t.clientY;
      }
    }
  }

  onEnd(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.joy?.id === t.identifier) {
        this.joy = null;
        this.input.axis.x = this.input.axis.y = 0;
        this.joyEl.classList.remove('on');
      } else if (this.look?.id === t.identifier) {
        this.look = null;
      }
    }
  }

  setKnob(dx, dy) {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}
