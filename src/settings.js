/**
 * Persistente Einstellungen in localStorage – jeder Zugriff ist mit try/catch
 * abgesichert (Safari-Privatmodus, gesperrter Speicher, kaputtes JSON …).
 */
const KEY = 'ravenhollow.settings.v1';

export const DEFAULTS = Object.freeze({
  playerName: '',
  quality: 'high', // low | medium | high
  masterVolume: 0.8,
  musicVolume: 0.6,
  sfxVolume: 0.9,
  sensitivity: 1.0, // Multiplikator
  invertY: false,
  fov: 75,
  showFps: false,
  strongEffects: true, // Blitze, Filmkorn, Bildflackern (aus = abgeschwächt, z. B. bei Lichtempfindlichkeit)
  difficulty: 'normal', // easy | normal | nightmare
  house: 'ravenhollow', // Haus-ID aus world/layouts.js
});

function sanitize(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return s;
  if (typeof raw.playerName === 'string') s.playerName = raw.playerName.slice(0, 16);
  if (['low', 'medium', 'high'].includes(raw.quality)) s.quality = raw.quality;
  for (const k of ['masterVolume', 'musicVolume', 'sfxVolume']) {
    if (Number.isFinite(raw[k])) s[k] = Math.min(1, Math.max(0, raw[k]));
  }
  if (Number.isFinite(raw.sensitivity)) s.sensitivity = Math.min(3, Math.max(0.2, raw.sensitivity));
  if (Number.isFinite(raw.fov)) s.fov = Math.min(95, Math.max(60, raw.fov));
  s.invertY = !!raw.invertY;
  s.showFps = !!raw.showFps;
  s.strongEffects = raw.strongEffects !== false;
  if (['easy', 'normal', 'nightmare'].includes(raw.difficulty)) s.difficulty = raw.difficulty;
  if (typeof raw.house === 'string' && /^[a-z0-9-]{1,32}$/.test(raw.house)) s.house = raw.house;
  return s;
}

let current = load();
const listeners = new Set();

function load() {
  try {
    const txt = localStorage.getItem(KEY);
    return sanitize(txt ? JSON.parse(txt) : null);
  } catch (err) {
    console.warn('[settings] Laden fehlgeschlagen, nutze Standardwerte.', err);
    return { ...DEFAULTS };
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch (err) {
    console.warn('[settings] Speichern fehlgeschlagen (localStorage gesperrt?).', err);
  }
}

export const settings = {
  get: () => current,
  /** Teil-Update, speichert sofort und informiert Listener. */
  set(patch) {
    current = sanitize({ ...current, ...patch });
    save();
    listeners.forEach((fn) => fn(current));
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
