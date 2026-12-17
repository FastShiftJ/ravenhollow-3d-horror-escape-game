/**
 * Netzwerkschicht – WebRTC über PeerJS (Stern-Topologie: alle Clients ↔ Host).
 *
 * Bewusst schmale, transportunabhängige Schnittstelle, damit sie später z. B.
 * durch Cloudflare Workers + Durable Objects (WebSocket) ersetzt werden kann:
 *
 *   const net = createNet();
 *   const code = await net.createRoom();        // Host: Raum öffnen → Roomcode
 *   await net.joinRoom('K7XQ2M');               // Client: Raum beitreten
 *   net.send(msg [, to]);                       // Host: an alle / an einen; Client: an Host
 *   net.onMessage((msg, from) => …);            // eingehende Nachrichten (JSON-Objekte)
 *   net.onPeerJoin(id => …); net.onPeerLeave(id => …);   // nur Host
 *   net.onClose(reason => …);                   // Verbindung endgültig weg
 *   net.close();
 *
 * Nachrichten sind einfache JSON-Objekte. Fehler werden als NetError mit
 * verständlicher deutscher Meldung (err.message) und Code (err.code) geworfen.
 */

/** Zeichen für Roomcodes – ohne verwechselbare O/0 und I/1. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const PEER_PREFIX = 'ravenhollow-';

/** Wie lange ein Verbindungsaufbau dauern darf, bevor er als blockiert gilt. */
const CONNECT_TIMEOUT = 15000;

/**
 * Vermittlungsserver (Signaling). Standard: öffentlicher PeerJS-Server.
 * Für die Entwicklung oder einen eigenen Server per URL überschreibbar:
 *   ?peer=localhost:9000        (http, Pfad /)
 *   ?peer=https://example.com/peerjs
 */
/**
 * Eigene STUN/TURN-Server, z. B. [{ urls: 'stun:stun.cloudflare.com:3478' },
 * { urls: 'turn:…', username: '…', credential: '…' }]. null = PeerJS-Standard
 * (Google-STUN + öffentlicher PeerJS-TURN).
 */
export const ICE_SERVERS = null;

function peerOptions() {
  const opts = { debug: 0 };
  if (ICE_SERVERS) opts.config = { iceServers: ICE_SERVERS };
  let custom = null;
  try { custom = new URLSearchParams(location.search).get('peer'); } catch { /* ignorieren */ }
  if (custom) {
    const u = new URL(custom.includes('://') ? custom : `http://${custom}`);
    opts.host = u.hostname;
    opts.port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    opts.path = u.pathname || '/';
    opts.secure = u.protocol === 'https:';
  }
  return opts;
}

export function randomCode() {
  const buf = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(buf);
  return Array.from(buf, (v) => CODE_ALPHABET[v % CODE_ALPHABET.length]).join('');
}

/** Bereinigt eine Eingabe zu einem gültigen Code (Großbuchstaben, erlaubte Zeichen). */
export function normalizeCode(input) {
  return String(input ?? '').toUpperCase()
    .split('').filter((c) => CODE_ALPHABET.includes(c)).join('').slice(0, CODE_LENGTH);
}

export function isValidCode(code) {
  return typeof code === 'string' && code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
}

export class NetError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Übersetzt PeerJS-Fehlertypen in verständliche Meldungen. */
function translate(err, joining) {
  const type = err?.type ?? err?.code ?? 'unknown';
  switch (type) {
    case 'peer-unavailable':
      return new NetError('not-found', 'Raum nicht gefunden. Prüfe den Code – vielleicht hat der Host den Raum schon geschlossen.');
    case 'browser-incompatible':
      return new NetError('unsupported', 'Dein Browser unterstützt keine WebRTC-Verbindungen.');
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return new NetError('signaling', 'Keine Verbindung zum Vermittlungsserver. Bist du online? Manche Firmen- oder Schulnetze blockieren ihn.');
    case 'webrtc':
    case 'timeout':
      return new NetError('blocked', joining
        ? 'Die direkte Verbindung zum Host ist blockiert (Firewall, VPN oder Netzwerk-Richtlinie).'
        : 'Die direkte Verbindung wurde blockiert (Firewall, VPN oder Netzwerk-Richtlinie).');
    case 'unavailable-id':
      return new NetError('taken', 'Dieser Roomcode ist schon vergeben.');
    default:
      return new NetError('unknown', `Verbindungsfehler (${type}).`);
  }
}

/** Lädt PeerJS erst bei Bedarf (hält den Start-Download klein). */
let peerModule = null;
async function loadPeer() {
  if (!peerModule) peerModule = import('peerjs');
  const mod = await peerModule;
  return mod.Peer ?? mod.default?.Peer ?? mod.default;
}

class PeerNet {
  constructor() {
    this.peer = null;
    this.isHost = false;
    this.code = null;
    this.conns = new Map(); // Peer-ID → DataConnection (Host); beim Client nur der Host
    this.handlers = { message: [], join: [], leave: [], close: [] };
    this.closed = false;
  }

  onMessage(fn) { this.handlers.message.push(fn); }
  onPeerJoin(fn) { this.handlers.join.push(fn); }
  onPeerLeave(fn) { this.handlers.leave.push(fn); }
  onClose(fn) { this.handlers.close.push(fn); }
  fire(kind, ...args) { for (const fn of this.handlers[kind]) fn(...args); }

  /** Eigene Peer-Instanz anlegen (Host: mit fester ID aus dem Roomcode). */
  async openPeer(id) {
    const Peer = await loadPeer();
    if (typeof RTCPeerConnection === 'undefined') throw new NetError('unsupported', 'Dein Browser unterstützt keine WebRTC-Verbindungen.');
    return new Promise((resolve, reject) => {
      const peer = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
      const timer = setTimeout(() => { peer.destroy(); reject(translate({ type: 'network' })); }, CONNECT_TIMEOUT);
      peer.once('open', () => { clearTimeout(timer); resolve(peer); });
      peer.once('error', (err) => { clearTimeout(timer); peer.destroy(); reject(err); });
    });
  }

  /** Host: Raum mit zufälligem Code öffnen (bei Kollision neuer Code). */
  async createRoom() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode();
      try {
        this.peer = await this.openPeer(PEER_PREFIX + code);
      } catch (err) {
        if (err?.type === 'unavailable-id') continue;
        throw err instanceof NetError ? err : translate(err, false);
      }
      this.isHost = true;
      this.code = code;
      this.attachHostHandlers();
      return code;
    }
    throw new NetError('taken', 'Es konnte kein freier Roomcode gefunden werden. Bitte erneut versuchen.');
  }

  attachHostHandlers() {
    const peer = this.peer;
    peer.on('connection', (conn) => {
      conn.on('open', () => {
        this.conns.set(conn.peer, conn);
        this.fire('join', conn.peer);
      });
      conn.on('data', (msg) => this.fire('message', msg, conn.peer));
      const gone = () => {
        if (!this.conns.has(conn.peer)) return;
        this.conns.delete(conn.peer);
        this.fire('leave', conn.peer);
      };
      conn.on('close', gone);
      conn.on('error', gone);
      // Verbindungsabbruch auf ICE-Ebene schneller erkennen als über Timeouts
      conn.on('iceStateChanged', (st) => { if (st === 'failed' || st === 'closed') gone(); });
    });
    // Verbindung zum Vermittlungsserver verloren: bestehende Spieler bleiben
    // verbunden, neue können aber nicht beitreten → neu verbinden
    peer.on('disconnected', () => {
      if (!this.closed) setTimeout(() => { if (!this.closed && !peer.destroyed) peer.reconnect(); }, 1500);
    });
    peer.on('error', (err) => {
      if (err?.type === 'peer-unavailable') return; // betrifft nur einzelne Verbindungen
      console.warn('[net] Host-Fehler', err?.type ?? err);
    });
  }

  /** Client: einem Raum beitreten. Löst auf, sobald die Datenverbindung steht. */
  async joinRoom(code) {
    if (!isValidCode(code)) throw new NetError('invalid', 'Ein Roomcode hat 6 Zeichen (A–Z ohne O/I, 2–9).');
    try {
      this.peer = await this.openPeer(null);
    } catch (err) {
      throw err instanceof NetError ? err : translate(err, true);
    }
    this.code = code;
    return new Promise((resolve, reject) => {
      const conn = this.peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
      let opened = false;
      const timer = setTimeout(() => {
        if (opened) return;
        this.destroyPeer();
        reject(translate({ type: 'timeout' }, true));
      }, CONNECT_TIMEOUT);
      this.peer.on('error', (err) => {
        if (opened) { console.warn('[net] Fehler', err?.type ?? err); return; }
        clearTimeout(timer);
        this.destroyPeer();
        reject(translate(err, true));
      });
      conn.on('open', () => {
        opened = true;
        clearTimeout(timer);
        this.conns.set(conn.peer, conn);
        resolve();
      });
      conn.on('data', (msg) => this.fire('message', msg, conn.peer));
      const lost = () => {
        if (!opened || this.closed) return;
        this.close('host-left');
      };
      conn.on('close', lost);
      conn.on('error', lost);
      conn.on('iceStateChanged', (st) => { if (st === 'failed' || st === 'closed') lost(); });
    });
  }

  /**
   * Nachricht senden. Host: an alle (to = null), an einen (to = Peer-ID) oder an
   * alle außer einem ({ except }). Client: immer an den Host.
   */
  send(msg, to = null) {
    if (this.closed) return;
    if (to && typeof to === 'string') {
      const c = this.conns.get(to);
      if (c?.open) c.send(msg);
      return;
    }
    const except = to?.except;
    for (const [id, c] of this.conns) if (c.open && id !== except) c.send(msg);
  }

  /** Einen Client trennen (Host), z. B. wenn der Raum voll ist. */
  kick(id) {
    const c = this.conns.get(id);
    this.conns.delete(id);
    setTimeout(() => c?.close(), 300); // kurze Gnadenfrist, damit die Absage ankommt
  }

  destroyPeer() {
    try { this.peer?.destroy(); } catch { /* ignorieren */ }
  }

  close(reason = 'closed') {
    if (this.closed) return;
    this.closed = true;
    for (const c of this.conns.values()) { try { c.close(); } catch { /* ignorieren */ } }
    this.conns.clear();
    this.destroyPeer();
    this.fire('close', reason);
  }
}

/** Fabrik – hier ließe sich später ein anderer Transport (z. B. WebSocket) einsetzen. */
export function createNet() {
  return new PeerNet();
}
