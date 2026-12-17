/**
 * Kommunikation im Koop: Schnellchat, vordefinierte Rufe und Ping-Markierungen.
 *
 *  T          Chat öffnen (Enter senden, Esc abbrechen)
 *  7 8 9 0    Rufe „Hier!“, „Lauf!“, „Gefunden!“, „Hilfe!“ (laut – die Kreatur hört mit;
 *             Ziffern, weil sie auf QWERTZ und QWERTY an derselben Stelle liegen)
 *  Mittelklick / G   Ort oder Gegenstand für alle markieren
 *
 * Reines DOM; die 3D-Positionen der Pings werden jedes Bild auf den Bildschirm projiziert.
 */
import * as THREE from 'three';

export const CALLS = [
  { key: 'Digit7', text: 'Hier!' },
  { key: 'Digit8', text: 'Lauf!' },
  { key: 'Digit9', text: 'Gefunden!' },
  { key: 'Digit0', text: 'Hilfe!' },
];

const PING_TIME = 9; // Sekunden
const CHAT_TIME = 9000; // ms sichtbar
const $ = (sel) => document.querySelector(sel);

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const social = {
  pings: [],
  _v: new THREE.Vector3(),

  /** Chatzeile anzeigen. call = Ruf (größer, mit Symbol). */
  addChat(name, color, text, call = false) {
    const log = $('#chat-log');
    const el = document.createElement('div');
    el.className = `chat-line glass ${call ? 'call' : ''}`;
    el.innerHTML = `<b style="color:${escapeHtml(color)}">${escapeHtml(name)}</b> ${call ? '📢 ' : ''}${escapeHtml(text)}`;
    log.appendChild(el);
    while (log.children.length > 6) log.firstChild.remove();
    setTimeout(() => el.classList.add('fade'), CHAT_TIME);
    setTimeout(() => el.remove(), CHAT_TIME + 800);
  },

  /** Chat-Eingabe öffnen; onSend(text) beim Absenden. */
  openChat(onSend, onClose) {
    const box = $('#chat-input-wrap');
    const input = $('#chat-input');
    box.classList.remove('hidden');
    input.value = '';
    input.focus();
    const finish = (send) => {
      input.removeEventListener('keydown', onKey);
      box.classList.add('hidden');
      input.blur();
      const text = input.value.trim().slice(0, 80);
      if (send && text) onSend(text);
      onClose?.();
    };
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    };
    input.addEventListener('keydown', onKey);
    this._closeChat = () => finish(false);
  },
  chatOpen() { return !$('#chat-input-wrap').classList.contains('hidden'); },
  closeChat() { this._closeChat?.(); },

  /** Ping an einer Weltposition anzeigen. */
  addPing(pos, label, color, name) {
    const el = document.createElement('div');
    el.className = 'ping';
    el.style.setProperty('--c', color);
    el.innerHTML = `<span class="ping-dot"></span><span class="ping-label"><b>${escapeHtml(label)}</b><i></i></span>`;
    el.title = name;
    $('#pings').appendChild(el);
    // Ältere Pings desselben Spielers ersetzen
    this.pings = this.pings.filter((p) => {
      if (p.name === name) { p.el.remove(); return false; }
      return true;
    });
    this.pings.push({ pos: new THREE.Vector3(...pos), el, t: PING_TIME, name, dist: el.querySelector('i') });
  },

  clearPings() {
    for (const p of this.pings) p.el.remove();
    this.pings = [];
  },

  /** Pings auf den Bildschirm projizieren (am Rand festhalten, wenn außerhalb). */
  update(dt, camera) {
    const w = innerWidth, h = innerHeight;
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.t -= dt;
      if (p.t <= 0) { p.el.remove(); this.pings.splice(i, 1); continue; }
      const v = this._v.copy(p.pos).project(camera);
      const behind = v.z > 1;
      let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      if (behind) { x = w - x; y = h - 24; }
      const m = 28;
      const clamped = behind || x < m || x > w - m || y < m || y > h - m;
      x = Math.max(m, Math.min(w - m, x));
      y = Math.max(m, Math.min(h - m, y));
      p.el.style.transform = `translate(${x}px, ${y}px)`;
      p.el.classList.toggle('edge', clamped);
      p.el.style.opacity = Math.min(1, p.t / 1.2);
      p.dist.textContent = ` ${Math.round(camera.position.distanceTo(p.pos))} m`;
    }
  },

  /** Ruf-Leiste für Touch (Knopf „Rufen“). onPick(index | 'chat') */
  toggleCallPanel(onPick) {
    const el = $('#call-panel');
    const show = el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    if (!show) return;
    el.innerHTML = [...CALLS.map((c, i) => `<button data-i="${i}">${c.text}</button>`), '<button data-i="chat">Text …</button>'].join('');
    el.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      el.classList.add('hidden');
      onPick(b.dataset.i === 'chat' ? 'chat' : Number(b.dataset.i));
    };
  },
};
