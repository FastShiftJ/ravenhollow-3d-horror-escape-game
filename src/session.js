/**
 * Multiplayer-Sitzung: Lobby-Protokoll und Synchronisation (host-autoritativ).
 *
 * Host   – simuliert alles (Kreatur, Gegenstände, Türen, Rätsel, Seed), bestätigt
 *          Aktionen und sendet den Spielzustand mit 20 Hz an alle.
 * Client – sendet seine Pose (20 Hz) und Aktionsanfragen; stellt den Zustand des
 *          Hosts dar. Die eigene Bewegung bleibt lokal (keine Eingabeverzögerung).
 *
 * Nachrichten (Feld t):
 *  Beide:         hb (Lebenszeichen, 1 Hz)
 *  Client → Host: hello{name,v} · ready{v} · pose{p} · act{id,a} · chat{text,call} · ping{pos,label} · leave
 *  Host → Client: welcome{pid} · reject{reason} · lobby{lobby} · start{state} · state{s}
 *                 · ev{ev} · res{id,r} · chat{…} · ping{…} · back · bye
 */
import { createNet, isValidCode, NetError } from './net.js';
import { settings } from './settings.js';
import { MAX_PLAYERS, PLAYER_COLORS } from './config.js';

const PROTOCOL = 2; // 2: Häuserwahl
const SEND_RATE = 1 / 20; // Sekunden zwischen Zustands-/Posen-Paketen
const REQUEST_TIMEOUT = 6000;
const HEARTBEAT = 1000; // ms – Lebenszeichen, auch in der Lobby
// Ohne Nachricht so lange → Verbindung gilt als tot. Nötig, weil WebRTC das harte
// Schließen eines Tabs (Absturz, WLAN weg) oft erst nach sehr langer Zeit meldet.
const PEER_TIMEOUT = 10000;

const REJECT_TEXT = {
  full: 'Der Raum ist voll (maximal 4 Spieler).',
  running: 'In diesem Raum läuft gerade eine Runde. Warte, bis sie vorbei ist.',
  version: 'Der Host nutzt eine andere Spielversion. Bitte beide die Seite neu laden.',
};

/** Namen bereinigen (Länge, Steuerzeichen). */
const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
const cleanText = (s) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);

export class Session {
  /**
   * @param {object} game  Spielinstanz (main.js) mit den Rückrufen
   *   onLobby(lobby) · startNetRound(state) · onNetState(s) · onSimEvent(ev)
   *   onChat(msg) · onPing(msg) · onSessionClosed(text) · backToLobby()
   */
  constructor(game) {
    this.game = game;
    this.net = null;
    this.role = null; // 'host' | 'client'
    this.pid = null;
    this.lobby = null;
    this.inGame = false;
    this.peers = new Map(); // Host: Peer-ID → pid
    this.pending = new Map(); // Client: Anfrage-ID → resolve
    this.reqId = 0;
    this.sendT = 0;
    this.closing = false;
    this.lastSeen = new Map(); // Host: Peer-ID → Zeitpunkt der letzten Nachricht
    this.lastHost = 0; // Client: letzte Nachricht vom Host
    this.lastBeat = 0;
  }

  get isHost() { return this.role === 'host'; }
  get code() { return this.lobby?.code ?? null; }

  myName() {
    return cleanName(settings.get().playerName) || (this.isHost ? 'Host' : 'Spieler');
  }

  info(pid) {
    return this.lobby?.players.find((p) => p.pid === pid) ?? null;
  }

  /* ================= Host ================= */

  async host() {
    this.role = 'host';
    this.net = createNet();
    const code = await this.net.createRoom();
    this.pid = 'p0';
    this.lobby = {
      code,
      difficulty: settings.get().difficulty,
      house: settings.get().house,
      players: [{ pid: 'p0', name: this.myName(), color: PLAYER_COLORS[0], ready: true, host: true }],
    };
    this.net.onPeerJoin((peer) => {
      this.lastSeen.set(peer, performance.now());
      // Wer sich nicht binnen 8 s vorstellt, fliegt raus
      setTimeout(() => { if (!this.peers.has(peer) && this.net?.conns.has(peer)) this.net.kick(peer); }, 8000);
    });
    this.net.onMessage((m, from) => {
      this.lastSeen.set(from, performance.now());
      this.hostMessage(m, from);
    });
    this.net.onPeerLeave((peer) => this.peerLeft(peer));
    this.net.onClose(() => {});
    this.broadcastLobby();
    return code;
  }

  hostMessage(m, from) {
    if (!m || typeof m !== 'object') return;
    const pid = this.peers.get(from);
    switch (m.t) {
      case 'hello': {
        if (pid) return;
        let reason = null;
        if (m.v !== PROTOCOL) reason = 'version';
        else if (this.inGame) reason = 'running';
        else if (this.lobby.players.length >= MAX_PLAYERS) reason = 'full';
        if (reason) {
          this.net.send({ t: 'reject', reason }, from);
          this.net.kick(from);
          return;
        }
        const used = new Set(this.lobby.players.map((p) => p.pid));
        const slot = [1, 2, 3].find((i) => !used.has(`p${i}`));
        const newPid = `p${slot}`;
        this.peers.set(from, newPid);
        this.lobby.players.push({
          pid: newPid, name: cleanName(m.name) || `Spieler ${slot + 1}`,
          color: PLAYER_COLORS[slot], ready: false, host: false,
        });
        this.net.send({ t: 'welcome', pid: newPid }, from);
        this.broadcastLobby();
        break;
      }
      case 'ready': {
        const p = this.info(pid);
        if (p && !this.inGame) { p.ready = !!m.v; this.broadcastLobby(); }
        break;
      }
      case 'pose':
        if (pid && this.inGame && m.p && Array.isArray(m.p.p)) {
          this.game.sim.setPose(pid, m.p);
          this.game.remote.push(pid, m.p, this.info(pid));
        }
        break;
      case 'act': {
        if (!pid || !this.inGame || !m.a) return;
        const r = this.game.sim.handle(pid, m.a) ?? { ok: false };
        this.net.send({ t: 'res', id: m.id, r }, from);
        break;
      }
      case 'chat': this.relayChat(pid, m.text, !!m.call); break;
      case 'ping':
        if (pid && Array.isArray(m.pos)) this.relayPing(pid, m.pos, m.label);
        break;
      case 'leave': this.net.kick(from); this.peerLeft(from); break;
      default: break;
    }
  }

  /** Spieler weg (Verbindung getrennt): Gegenstände fallen zu Boden. */
  peerLeft(peer) {
    this.lastSeen.delete(peer);
    const pid = this.peers.get(peer);
    if (!pid) return;
    this.peers.delete(peer);
    const info = this.info(pid);
    this.lobby.players = this.lobby.players.filter((p) => p.pid !== pid);
    if (this.inGame) {
      const pose = this.game.sim.state?.players[pid]?.pose;
      this.game.sim.removePlayer(pid, pose?.p);
      this.game.remote.remove(pid);
      const text = `${info?.name ?? 'Ein Spieler'} hat das Spiel verlassen.`;
      this.game.onSimEvent({ type: 'msg', text });
      this.net.send({ t: 'ev', ev: { type: 'msg', text } });
    }
    this.broadcastLobby();
  }

  broadcastLobby() {
    this.net?.send({ t: 'lobby', lobby: this.lobby });
    this.game.onLobby(this.lobby);
  }

  setDifficulty(d) {
    if (!this.isHost || this.inGame) return;
    this.lobby.difficulty = d;
    this.broadcastLobby();
  }

  setHouse(id) {
    if (!this.isHost || this.inGame) return;
    this.lobby.house = id;
    this.broadcastLobby();
  }

  allReady() {
    return this.lobby.players.every((p) => p.ready);
  }

  /** Host startet die Runde: Seed + Zustand erzeugen und an alle verteilen. */
  startRound() {
    if (!this.isHost || this.inGame) return false;
    this.inGame = true;
    const ids = this.lobby.players.map((p) => p.pid);
    const state = this.game.createNetRound(ids, this.lobby.difficulty, this.lobby.house);
    this.net.send({ t: 'start', state, lobby: this.lobby });
    this.game.startNetRound(state);
    return true;
  }

  /** Ereignisse der Host-Simulation an alle Clients weitergeben. */
  hostEvent(ev) {
    if (!this.isHost || !this.inGame || ev.type === 'noise') return;
    this.net.send({ t: 'ev', ev });
    if (ev.type === 'end') {
      // Endzustand sofort hinterher, damit alle die gleiche Statistik sehen
      this.net.send({ t: 'state', s: this.game.sim.state });
    }
  }

  /** Nach Rundenende: alle zurück in die Lobby, Bereit-Status zurücksetzen. */
  returnToLobby() {
    if (this.isHost) {
      this.inGame = false;
      for (const p of this.lobby.players) p.ready = p.host;
      this.net.send({ t: 'back' });
      this.game.backToLobby();
      this.broadcastLobby();
    }
  }

  relayChat(pid, text, call) {
    const info = this.info(pid);
    const t = cleanText(text);
    if (!info || !t) return;
    const msg = { t: 'chat', pid, name: info.name, color: info.color, text: t, call };
    this.net.send(msg);
    this.game.onChat(msg);
    // Rufe sind laut: die Kreatur hört mit
    if (call && this.inGame) {
      const pose = this.game.sim.state?.players[pid]?.pose;
      if (pose) this.game.sim.emit({ type: 'noise', pos: pose.p, loud: 0.55, pid });
    }
  }

  relayPing(pid, pos, label) {
    const info = this.info(pid);
    if (!info) return;
    const msg = { t: 'ping', pid, name: info.name, color: info.color, pos: pos.slice(0, 3).map(Number), label: cleanText(label) || 'Hier' };
    this.net.send(msg);
    this.game.onPing(msg);
  }

  /* ================= Client ================= */

  async join(code) {
    if (!isValidCode(code)) throw new NetError('invalid', 'Ein Roomcode hat 6 Zeichen (A–Z ohne O/I, 2–9).');
    this.role = 'client';
    this.net = createNet();
    this.net.onMessage((m) => {
      this.lastHost = performance.now();
      this.clientMessage(m);
    });
    this.net.onClose((reason) => {
      if (this.closing) return;
      this.game.onSessionClosed(reason === 'host-left' ? 'Host hat das Spiel verlassen.' : 'Die Verbindung wurde getrennt.');
    });
    await this.net.joinRoom(code);
    // Auf Begrüßung oder Absage warten
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new NetError('timeout', 'Der Host antwortet nicht.')), 8000);
      this._welcome = (ok, reason) => {
        clearTimeout(timer);
        this._welcome = null;
        if (ok) resolve();
        else reject(new NetError(reason, REJECT_TEXT[reason] ?? 'Der Host hat die Verbindung abgelehnt.'));
      };
      this.net.send({ t: 'hello', name: this.myName(), v: PROTOCOL });
    });
  }

  clientMessage(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'welcome': this.pid = m.pid; this._welcome?.(true); break;
      case 'reject':
        this.closing = true;
        this._welcome?.(false, m.reason);
        this.net.close('rejected');
        break;
      case 'lobby': this.lobby = m.lobby; this.game.onLobby(m.lobby); break;
      case 'start':
        this.lobby = m.lobby ?? this.lobby;
        this.inGame = true;
        this.game.startNetRound(m.state);
        break;
      case 'state':
        if (!this.inGame) return;
        for (const [pid, p] of Object.entries(m.s.players)) {
          if (pid !== this.pid && p.pose) this.game.remote.push(pid, p.pose, this.info(pid));
        }
        this.game.onNetState(m.s);
        break;
      case 'ev': this.game.onSimEvent(m.ev); break;
      case 'res': {
        const cb = this.pending.get(m.id);
        if (cb) { this.pending.delete(m.id); cb(m.r ?? { ok: false }); }
        break;
      }
      case 'chat': this.game.onChat(m); break;
      case 'ping': this.game.onPing(m); break;
      case 'back': this.inGame = false; this.game.backToLobby(); break;
      case 'bye':
        this.closing = true;
        this.net.close('host-left');
        this.game.onSessionClosed('Host hat das Spiel verlassen.');
        break;
      default: break;
    }
  }

  /** Aktion beim Host anfragen; Antwort kommt asynchron. */
  request(action) {
    return new Promise((resolve) => {
      const id = ++this.reqId;
      this.pending.set(id, resolve);
      this.net.send({ t: 'act', id, a: action });
      setTimeout(() => {
        if (this.pending.delete(id)) resolve({ ok: false, msg: 'Keine Antwort vom Host.' });
      }, REQUEST_TIMEOUT);
    });
  }

  setReady(v) {
    if (this.role === 'client') this.net.send({ t: 'ready', v });
  }

  /* ================= Beide ================= */

  /**
   * Lebenszeichen senden und stumme Gegenstellen erkennen. Wird vom Spiel
   * laufend aufgerufen (Bild für Bild bzw. vom Hintergrund-Takt).
   */
  pulse() {
    if (!this.net || this.closing || !this.role) return;
    const now = performance.now();
    if (now - this.lastBeat < HEARTBEAT) return;
    this.lastBeat = now;
    if (this.isHost) {
      this.net.send({ t: 'hb' });
      for (const [peer, seen] of [...this.lastSeen]) {
        if (now - seen > PEER_TIMEOUT) {
          this.net.kick(peer);
          this.peerLeft(peer);
        }
      }
    } else if (this.pid) {
      this.net.send({ t: 'hb' });
      if (this.lastHost && now - this.lastHost > PEER_TIMEOUT) {
        this.closing = true;
        this.net.close('host-left');
        this.game.onSessionClosed('Host hat das Spiel verlassen (Verbindung abgebrochen).');
      }
    }
  }

  /** Jedes Bild: Pakete im festen Takt senden. */
  tick(dt, pose) {
    if (!this.inGame || !this.net) return;
    this.sendT += dt;
    if (this.sendT < SEND_RATE) return;
    this.sendT %= SEND_RATE;
    if (this.isHost) this.net.send({ t: 'state', s: this.game.sim.state });
    else if (pose) this.net.send({ t: 'pose', p: pose });
  }

  chat(text, call = false) {
    if (this.isHost) this.relayChat(this.pid, text, call);
    else this.net.send({ t: 'chat', text, call });
  }

  ping(pos, label) {
    if (this.isHost) this.relayPing(this.pid, pos, label);
    else this.net.send({ t: 'ping', pos, label });
  }

  /** Sitzung verlassen (Raum schließen bzw. austreten). */
  leave() {
    if (!this.net) return;
    this.closing = true;
    if (this.isHost) this.net.send({ t: 'bye' });
    else this.net.send({ t: 'leave' });
    const net = this.net;
    this.net = null;
    setTimeout(() => net.close('left'), 150);
    for (const cb of this.pending.values()) cb({ ok: false });
    this.pending.clear();
  }
}
