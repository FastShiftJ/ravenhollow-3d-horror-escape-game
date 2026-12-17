/**
 * UI-Steuerung: Bildschirme (Laden, Menü, Pause, Einstellungen), HUD-Elemente
 * und Meldungen. Reines DOM, keine Abhängigkeiten.
 */
import './ui.css';
import { settings } from '../settings.js';

const $ = (sel) => document.querySelector(sel);

export const ui = {
  /** Zeigt genau einen der Haupt-Screens (oder keinen bei null). */
  showScreen(id) {
    for (const s of ['loading', 'menu', 'pause']) $('#' + s).classList.toggle('hidden', s !== id);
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

initSettingsForm();
