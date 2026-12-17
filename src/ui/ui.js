/**
 * UI-Steuerung: Bildschirme (Laden, Menü, Pause, Einstellungen), HUD-Elemente
 * und Meldungen. Reines DOM, keine Abhängigkeiten.
 */
import './ui.css';
import { settings } from '../settings.js';
import { ITEM_DEFS, INVENTORY_SLOTS } from '../items.js';
import { DIFFICULTY } from '../config.js';
import { HOUSE_LIST, TIER_NAMES } from '../world/layouts.js';

const $ = (sel) => document.querySelector(sel);

/**
 * Häuserwahl (Hauptmenü und Lobby): Karten mit Name, Größe und Etagen.
 * @param {HTMLElement} el  Container
 * @param {string} selected  aktuelle Haus-ID
 * @param {object} opt  { locked, descEl, onPick(id) }
 */
export function renderHousePicker(el, selected, opt = {}) {
  if (!el.dataset.built) {
    el.innerHTML = HOUSE_LIST.map((h) => `<button class="house-card ${h.tier}" data-v="${h.id}" role="radio">
      <span class="tier">${TIER_NAMES[h.tier]}</span><b>${h.name}</b>
      <span>${h.floors === 1 ? '1 Etage' : `${h.floors} Etagen`} · ${h.size} · ${h.fuses} Sicherungen</span></button>`).join('');
    el.dataset.built = '1';
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if (!b.disabled) el._onPick?.(b.dataset.v);
    }));
  }
  el._onPick = opt.onPick;
  el.classList.toggle('locked', !!opt.locked);
  el.querySelectorAll('button').forEach((b) => {
    const on = b.dataset.v === selected;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
    b.disabled = !!opt.locked;
  });
  if (opt.descEl) opt.descEl.textContent = HOUSE_LIST.find((h) => h.id === selected)?.desc ?? '';
}

export const ui = {
  /** Zeigt genau einen der Haupt-Screens (oder keinen bei null). */
  showScreen(id) {
    for (const s of ['loading', 'menu', 'join', 'lobby', 'pause', 'end']) $('#' + s).classList.toggle('hidden', s !== id);
  },

  setProgress(p, label) {
    $('#progress-fill').style.width = `${Math.round(p * 100)}%`;
    if (label) $('#progress-label').textContent = label;
  },

  showHud(v) { $('#hud').classList.toggle('hidden', !v); },

  setHint(text) {
    const el = $('#hud-hint');
    if (text) {
      $('#hint-text').textContent = text;
      el.classList.add('show');
    } else {
      el.classList.remove('show');
    }
    $('#crosshair').classList.toggle('active', !!text);
  },

  setObjective(text) { $('#objective-text').textContent = text; },

  setBattery(v, visible = true) {
    const el = $('#battery-fill');
    el.style.width = `${Math.round(v * 100)}%`;
    el.classList.toggle('low', v < 0.2);
    $('#hud-battery').style.opacity = visible ? 1 : 0.35;
  },

  setStamina(v) { $('#stamina-fill').style.width = `${Math.round(v * 100)}%`; },

  setFps(text) { $('#hud-fps').textContent = text; },

  /** Kurzzeitige Meldung im HUD (z. B. „Die Tür ist verschlossen.“). */
  message(text, ms = 2600) {
    const box = $('#hud-messages');
    // Doppelte Meldungen zusammenfassen
    for (const m of box.children) if (m.textContent === text) return;
    const el = document.createElement('div');
    el.className = 'hud-msg glass';
    el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.style.opacity = '0'; }, ms);
    setTimeout(() => el.remove(), ms + 600);
  },

  /** Toast außerhalb des Spiels (Menü). */
  toast(text, ms = 2800) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => el.classList.add('hidden'), ms);
  },

  /** Hotbar + Inventarliste aus Inventar (Array von {type}|null) zeichnen. */
  setInventory(slots, selected) {
    const key = JSON.stringify([slots.map((x) => x?.type ?? null), selected]);
    if (key === this._invKey) return;
    this._invKey = key;
    $('#hotbar').innerHTML = Array.from({ length: INVENTORY_SLOTS }, (_, i) => {
      const it = slots[i];
      return `<div class="slot ${it ? 'filled' : ''} ${i === selected ? 'sel' : ''}"><span class="num">${i + 1}</span>${it ? ITEM_DEFS[it.type].icon : ''}</div>`;
    }).join('');
    $('#inv-list').innerHTML = slots.map((it, i) => (it
      ? `<div class="inv-row ${i === selected ? 'sel' : ''}">${ITEM_DEFS[it.type].icon}<div><b>${ITEM_DEFS[it.type].name}</b><span>${ITEM_DEFS[it.type].desc}</span></div></div>`
      : `<div class="inv-row empty ${i === selected ? 'sel' : ''}">Slot ${i + 1} – leer</div>`)).join('');
    const sel = slots[selected];
    const lbl = $('#hotbar-label');
    lbl.textContent = sel ? ITEM_DEFS[sel.type].name : '';
  },

  toggleInventory(v) {
    const el = $('#inventory');
    const show = v ?? el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    return show;
  },

  /** Hinweis groß anzeigen (Canvas wird kopiert). */
  openReader(title, caption, srcCanvas) {
    $('#reader-title').textContent = title;
    $('#reader-caption').textContent = caption;
    const c = document.createElement('canvas');
    c.width = srcCanvas.width; c.height = srcCanvas.height;
    c.getContext('2d').drawImage(srcCanvas, 0, 0);
    const box = $('#reader-img');
    box.innerHTML = '';
    box.appendChild(c);
    $('#reader').classList.remove('hidden');
  },
  closeReader() { $('#reader').classList.add('hidden'); },
  readerOpen() { return !$('#reader').classList.contains('hidden'); },

  /** Tastenfeld; onSubmit(code) wird bei 4 Ziffern aufgerufen. */
  openKeypad(onKey) {
    this._keypadCode = '';
    this._onKeypad = onKey;
    this.updateKeypad();
    $('#keypad').classList.remove('hidden');
  },
  closeKeypad() { $('#keypad').classList.add('hidden'); },
  keypadOpen() { return !$('#keypad').classList.contains('hidden'); },
  keypadInput(k) {
    if (k === 'del') this._keypadCode = this._keypadCode.slice(0, -1);
    else if (k === 'ok') { if (this._keypadCode.length === 4) this._onKeypad?.('submit', this._keypadCode); return; }
    else if (this._keypadCode.length < 4) this._keypadCode += k;
    this._onKeypad?.('key', k);
    this.updateKeypad();
  },
  updateKeypad(err = false) {
    const el = $('#keypad-display');
    el.textContent = (this._keypadCode + '____').slice(0, 4);
    el.classList.toggle('err', err);
  },
  keypadError() {
    this.updateKeypad(true);
    setTimeout(() => { this._keypadCode = ''; this.updateKeypad(); }, 700);
  },

  /* ---------- Kreatur-Feedback ---------- */

  /** Roter Rand bei Gefahr (0..1). */
  setDanger(v) {
    const el = $('#fx-danger');
    const q = Math.round(v * 50) / 50;
    if (q !== this._danger) { this._danger = q; el.style.opacity = q; }
  },

  /** Overlay im Versteck: 'wardrobe' | 'bed' | null */
  setHideOverlay(type) {
    const el = $('#fx-hide');
    el.className = `fx-hide ${type ?? 'hidden'}`;
  },

  /** Fortschrittsbalken unter dem Fadenkreuz (z. B. Wiederbeleben), null = aus. */
  setHoldProgress(v) {
    const el = $('#hold-progress');
    el.classList.toggle('hidden', v == null);
    if (v != null) $('#hold-fill').style.width = `${Math.round(v * 100)}%`;
  },

  /** „Am Boden“-Anzeige; null blendet aus. */
  setDowned(info) {
    const el = $('#downed');
    el.classList.toggle('hidden', !info);
    if (!info) return;
    $('#downed-title').textContent = info.title;
    $('#downed-text').textContent = info.text;
    $('#downed-fill').style.width = `${Math.round((info.frac ?? 0) * 100)}%`;
    el.querySelector('.downed-bar').style.display = info.frac == null ? 'none' : '';
  },

  /** Kurzer roter Schreckblitz. */
  scare() {
    const el = $('#fx-flash');
    el.classList.remove('go');
    void el.offsetWidth; // Animation neu starten
    el.classList.add('go');
  },

  showEnd({ eyebrow, title, sub, stats }) {
    $('#end-eyebrow').textContent = eyebrow;
    $('#end-title').textContent = title;
    $('#end-sub').textContent = sub;
    $('#end-stats').innerHTML = stats.map((s) => `<div class="stat ${s.big ? 'big' : ''}"><b>${s.value}</b><span>${s.label}</span></div>`).join('');
    this.showScreen('end');
  },

  openSettings() { $('#settings').classList.remove('hidden'); syncSettings(); },
  closeSettings() { $('#settings').classList.add('hidden'); },
  settingsOpen() { return !$('#settings').classList.contains('hidden'); },

  /** Verbindet alle Buttons mit data-action mit einem Handler. */
  bindActions(handler) {
    document.querySelectorAll('[data-action]').forEach((el) => {
      el.addEventListener('click', (e) => { e.preventDefault(); handler(el.dataset.action, el); });
    });
  },
};

/* ---------- Einstellungen ↔ Formular ---------- */
function syncSettings() {
  const s = settings.get();
  document.querySelectorAll('#set-quality button').forEach((b) => b.classList.toggle('active', b.dataset.v === s.quality));
  $('#set-master').value = s.masterVolume;
  $('#set-sfx').value = s.sfxVolume;
  $('#set-music').value = s.musicVolume;
  $('#set-sens').value = s.sensitivity;
  $('#set-fov').value = s.fov;
  $('#set-invert').checked = s.invertY;
  $('#set-fps').checked = s.showFps;
  $('#set-effects').checked = s.strongEffects;
}

function initSettingsForm() {
  document.querySelectorAll('#set-quality button').forEach((b) => b.addEventListener('click', () => {
    settings.set({ quality: b.dataset.v });
    syncSettings();
  }));
  const bindRange = (id, key) => $(id).addEventListener('input', (e) => settings.set({ [key]: Number(e.target.value) }));
  bindRange('#set-master', 'masterVolume');
  bindRange('#set-sfx', 'sfxVolume');
  bindRange('#set-music', 'musicVolume');
  bindRange('#set-sens', 'sensitivity');
  bindRange('#set-fov', 'fov');
  $('#set-invert').addEventListener('change', (e) => settings.set({ invertY: e.target.checked }));
  $('#set-fps').addEventListener('change', (e) => settings.set({ showFps: e.target.checked }));
  $('#set-effects').addEventListener('change', (e) => settings.set({ strongEffects: e.target.checked }));

  // Schwierigkeit (Solo; im Multiplayer wählt der Host in der Lobby)
  const syncDifficulty = () => {
    const d = settings.get().difficulty;
    document.querySelectorAll('#difficulty button').forEach((b) => {
      b.classList.toggle('active', b.dataset.v === d);
      b.setAttribute('aria-checked', String(b.dataset.v === d));
    });
    $('#difficulty-desc').textContent = DIFFICULTY[d].desc;
  };
  document.querySelectorAll('#difficulty button').forEach((b) => b.addEventListener('click', () => {
    settings.set({ difficulty: b.dataset.v });
    syncDifficulty();
  }));
  syncDifficulty();

  // Haus (Solo und als Host; im Multiplayer wählt der Host in der Lobby)
  const syncHouse = () => renderHousePicker($('#house-pick'), settings.get().house, {
    descEl: $('#house-desc'),
    onPick: (id) => { settings.set({ house: id }); syncHouse(); ui.onHousePick?.(id); },
  });
  syncHouse();

  const name = $('#name-input');
  name.value = settings.get().playerName;
  name.addEventListener('input', () => settings.set({ playerName: name.value.trim() }));

  // Lichtschein der Bento-Kacheln folgt der Maus
  document.querySelectorAll('.tile').forEach((t) => t.addEventListener('pointermove', (e) => {
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', `${e.clientX - r.left}px`);
    t.style.setProperty('--my', `${e.clientY - r.top}px`);
  }));
}

function initKeypad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
  $('#keypad-grid').innerHTML = keys.map((k) => `<button data-k="${k}" class="${k === 'ok' ? 'ok' : ''}">${k === 'del' ? '⌫' : k === 'ok' ? 'OK' : k}</button>`).join('');
  $('#keypad-grid').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) ui.keypadInput(b.dataset.k);
  });
}

initSettingsForm();
initKeypad();
