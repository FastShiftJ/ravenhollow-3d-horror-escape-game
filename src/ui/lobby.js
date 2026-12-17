/**
 * Koop-Bildschirme: „Raum beitreten“ (Code-Eingabe) und die Lobby
 * (Roomcode, Einladungslink, Spielerliste, Bereit-Status, Schwierigkeit, Haus).
 * Reines DOM. Die Logik (wer ist Host, wer darf starten) kommt von außen.
 */
import { DIFFICULTY, MAX_PLAYERS } from '../config.js';
import { normalizeCode, isValidCode } from '../net.js';
import { renderHousePicker } from './ui.js';

const $ = (sel) => document.querySelector(sel);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Einladungslink für einen Roomcode (andere URL-Parameter wie ?peer= bleiben erhalten). */
export function inviteLink(code) {
  const url = new URL(location.href);
  url.hash = '';
  url.searchParams.delete('debug');
  url.searchParams.set('room', code);
  return url.toString();
}

/** Text in die Zwischenablage (mit Fallback für ältere Browser / unsichere Kontexte). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

export const lobbyUi = {
  /* ---------- Beitreten ---------- */

  /** Code-Feld vorbereiten; onSubmit(code) bei Enter oder Button. */
  initJoin(onSubmit) {
    const input = $('#join-code');
    input.addEventListener('input', () => {
      const pos = input.selectionStart;
      input.value = normalizeCode(input.value);
      input.setSelectionRange(pos, pos);
      this.joinError(null);
    });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') onSubmit(input.value);
    });
  },

  openJoin(prefill = '') {
    $('#join-code').value = normalizeCode(prefill);
    this.joinError(null);
    this.joinBusy(false);
    setTimeout(() => $('#join-code').focus(), 50);
  },

  joinCode() { return $('#join-code').value; },
  codeValid(code) { return isValidCode(code); },

  joinError(text, info = false) {
    const el = $('#join-error');
    el.classList.toggle('hidden', !text);
    el.classList.toggle('info', info);
    el.textContent = text ?? '';
  },

  joinBusy(busy) {
    const b = $('#join-submit');
    b.disabled = busy;
    b.textContent = busy ? 'Verbinde …' : 'Beitreten';
  },

  /* ---------- Lobby ---------- */

  /** Lobby in einen „Verbinde …“-Zustand versetzen (vor dem ersten Lobby-Update). */
  pending(title) {
    $('#lobby-title').textContent = title;
    $('#lobby-code').textContent = '······';
    $('#lobby-share').style.visibility = 'hidden';
    $('#lobby-players').innerHTML = '';
    $('#lobby-count').textContent = '';
    $('#lobby-main').disabled = true;
    $('#lobby-hint').textContent = '';
    this.error(null);
  },

  error(text, info = false) {
    const el = $('#lobby-error');
    el.classList.toggle('hidden', !text);
    el.classList.toggle('info', info);
    el.textContent = text ?? '';
  },

  /**
   * Lobby-Zustand darstellen.
   * @param lobby {code, difficulty, players:[{pid,name,color,ready,host}]}
   * @param myPid eigene Spieler-ID
   * @param isHost bin ich Host?
   */
  render(lobby, myPid, isHost) {
    $('#lobby-eyebrow').textContent = isHost ? 'Lobby · Du bist Host' : 'Lobby';
    $('#lobby-title').textContent = isHost ? 'Warte auf Mitspieler' : 'Warte auf den Host';
    $('#lobby-code').textContent = lobby.code;
    $('#lobby-share').style.visibility = 'visible';
    $('#lobby-link').textContent = inviteLink(lobby.code);
    $('#lobby-count').textContent = `${lobby.players.length}/${MAX_PLAYERS}`;

    const rows = lobby.players.map((p) => {
      const badges = [
        p.host ? '<span class="badge host">Host</span>' : '',
        p.pid === myPid ? '<span class="badge">Du</span>' : '',
        !p.host ? (p.ready ? '<span class="badge ready">Bereit</span>' : '<span class="badge">Nicht bereit</span>') : '',
      ].join('');
      return `<li style="--c:${escapeHtml(p.color)}"><span class="dot"></span><span class="nm">${escapeHtml(p.name)}</span>${badges}</li>`;
    });
    for (let i = lobby.players.length; i < MAX_PLAYERS; i++) rows.push('<li class="empty"><span class="nm">Freier Platz</span></li>');
    $('#lobby-players').innerHTML = rows.join('');

    // Schwierigkeit: nur der Host darf wählen
    const seg = $('#lobby-difficulty');
    seg.classList.toggle('locked', !isHost);
    seg.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', b.dataset.v === lobby.difficulty);
      b.disabled = !isHost;
    });
    $('#lobby-difficulty-desc').textContent = DIFFICULTY[lobby.difficulty]?.desc ?? '';
    // Haus: ebenfalls nur der Host
    renderHousePicker($('#lobby-house'), lobby.house, { locked: !isHost, descEl: $('#lobby-house-desc'), onPick: (id) => this.houseCb?.(id) });

    const main = $('#lobby-main');
    const others = lobby.players.filter((p) => !p.host);
    const allReady = others.every((p) => p.ready);
    if (isHost) {
      main.textContent = 'Runde starten';
      main.classList.remove('ready-on');
      main.disabled = !allReady;
      $('#lobby-hint').textContent = others.length === 0
        ? 'Teile den Code oder Link. Du kannst auch allein starten.'
        : allReady ? 'Alle sind bereit.' : 'Warte, bis alle bereit sind.';
    } else {
      const me = lobby.players.find((p) => p.pid === myPid);
      main.disabled = false;
      main.textContent = me?.ready ? 'Bereit ✓' : 'Bereit';
      main.classList.toggle('ready-on', !!me?.ready);
      $('#lobby-hint').textContent = 'Der Host wählt Schwierigkeit und Haus und startet die Runde.';
    }
  },

  /** Auswahl eines Hauses (nur für den Host wirksam). */
  onHouse(cb) { this.houseCb = cb; },

  /** Klicks auf die Schwierigkeits-Buttons (nur für den Host wirksam). */
  onDifficulty(cb) {
    $('#lobby-difficulty').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if (!b.disabled) cb(b.dataset.v);
    }));
  },
};
