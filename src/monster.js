/**
 * „Der Hausherr“ – die Kreatur.
 *
 * MonsterAI   läuft nur beim Host (bzw. solo im eigenen Browser) als Teil der
 *             Simulation und schreibt ihren Zustand nach state.monster (JSON).
 * MonsterView stellt diesen Zustand auf jedem Client dar: prozedurales Modell,
 *             Laufanimation, Schritte und Laute als räumlicher Klang.
 *
 * Verhalten (Zustandsautomat):
 *   dormant      Zu Rundenbeginn regungslos in einem Schlafraum (Schonfrist je Schwierigkeit).
 *                Wer ihr zu nahe kommt oder ins Gesicht leuchtet, weckt sie sofort.
 *   patrol       Läuft Wegpunkte ab, zieht je nach Schwierigkeit in die Nähe der Spieler.
 *   suspicious   „Misstrauisch“: hat etwas gehört oder kurz gesehen und sieht nach.
 *   chase        „Jagd“: verfolgt einen Spieler, öffnet Türen, fängt ihn bei Berührung.
 *   search       „Suche“: Spur verloren – durchkämmt die Umgebung und öffnet Verstecke.
 *   retreat      Nach einem Fang zieht sie sich kurz zurück.
 *
 * Sinne: Sichtlinie (Sichtkegel, Licht/Dunkelheit, Schleichen), Taschenlampenlicht,
 * das ihr in die Augen fällt, Geräusche (Rennen, Türen, fallende Gegenstände,
 * Spieluhr …) mit Dämpfung über Stockwerke hinweg.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DIFFICULTY, CATCH_RANGE, DOWN_TIME } from './config.js';
import { levelOf, roomAt, POWERED_ROOMS } from './world/house.js';
import { createRng } from './util/rng.js';
import { audio } from './audio.js';

const SENSE_TICK = 0.1; // Sinne werden 10× pro Sekunde ausgewertet
const EYE_HEIGHT = 1.85;
const FOV_COS = 0.42; // ~130° Sichtkegel
const LOST_TRACK = 1.6; // so lange „ahnt“ sie die Position nach Sichtverlust

/** Erstellt eine sortierbare Kopie eines Punkts. */
const P = (a) => [a[0], a[1], a[2]];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const distXZ = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

export class MonsterAI {
  /**
   * @param {object} house  buildHouse-Ergebnis (Kollisionswelt, Verstecke)
   * @param {import('./world/nav.js').NavGraph} nav
   * @param {(ev:object)=>void} emit Ereignisse an die Simulation
   */
  constructor(house, nav, emit) {
    this.house = house;
    this.world = house.world;
    this.nav = nav;
    this.emit = emit;
    this.state = null;
    this.canPass = (e) => {
      const s = this.state;
      if (e.hatch) return s.flags.hatchOpen;
      if (e.door) {
        const d = s.doors[e.door];
        return !!d && (d.open || !d.locked);
      }
      return true;
    };
  }

  /** Neue Runde: Kreatur an einen zufälligen Ort im Obergeschoss setzen. */
  reset(state) {
    this.state = state;
    this.p = (DIFFICULTY[state.difficulty] ?? DIFFICULTY.normal).monster;
    this.rng = createRng((state.seed ^ 0x5bd1e995) >>> 0);
    const lair = this.house.def?.lair ?? ['bedroom', 'sewing', 'kids'];
    const cands = this.nav.nodes.filter((n) => lair.includes(n.room));
    const start = this.rng.pick(cands.length ? cands : this.nav.nodes);
    state.monster = {
      pos: [start.x, start.y, start.z], yaw: this.rng.range(0, Math.PI * 2),
      mode: 'dormant', anim: 'idle', speed: 0, target: null,
    };
    this.cur = start.id;
    this.path = [];
    this.timer = this.p.grace; // Zeit bis zum Erwachen
    this.aw = {}; // Aufmerksamkeit je Spieler (0..1+)
    this.lastSeen = {}; // Zeit seit letzter Sichtung je Spieler
    this.senseAcc = 0;
    this.waitT = 0;
    this.doorT = 0;
    this.replanT = 0;
    this.noPathT = 0;
    this.goal = null; // Zielknoten
    this.direct = null; // direkter Zielpunkt (letzter Meter zum Spieler)
    this.chaseId = null;
    this.lastKnown = null;
    this.lostT = 0;
    this.searchCenter = null;
    this.searchT = 0;
    this.checked = new Set();
    this.hideTarget = null;
    this.checkHide = null; // { hide, t }
    this.lookT = 0;
  }

  get m() { return this.state.monster; }

  /* ---------------- Hilfen ---------------- */

  /** Aktive Spieler (nicht am Boden, nicht entkommen, nicht ausgestiegen) mit Pose. */
  activePlayers() {
    return Object.entries(this.state.players).filter(([, p]) => p.pose && !p.left && !p.escaped && !p.down && !p.dead);
  }

  /** Ist der Raum an dieser Position beleuchtet (Strom da und Raum hat Licht)? */
  lit(pos) {
    if (!this.state.flags.power) return false;
    const r = roomAt(pos[0], pos[1] + 0.1, pos[2]);
    return !!r && POWERED_ROOMS.includes(r.id);
  }

  eye() {
    const m = this.m;
    return [m.pos[0], m.pos[1] + EYE_HEIGHT, m.pos[2]];
  }

  los(a, b) {
    return !this.world.segmentBlocked(a[0], a[1], a[2], b[0], b[1], b[2], false);
  }

  setMode(mode) {
    if (this.m.mode === mode) return;
    this.m.mode = mode;
    if (mode !== 'chase') this.m.target = null;
  }

  /** Neuen Weg zu einem Knoten planen. Gibt false zurück, wenn unerreichbar. */
  planTo(nodeId) {
    if (nodeId == null) return false;
    const path = this.nav.findPath(this.cur, nodeId, this.canPass);
    if (!path) return false;
    // Steht sie mitten auf einer Kante, erst den angefangenen Knoten erreichen
    const first = this.path[0];
    if (first != null && path[0] !== first && this.midEdge()) {
      const rest = this.nav.findPath(first, nodeId, this.canPass);
      if (rest) { this.path = [first, ...rest]; this.goal = nodeId; return true; }
    }
    this.path = path;
    this.goal = nodeId;
    return true;
  }

  midEdge() {
    const n = this.nav.nodes[this.cur];
    return dist3(this.m.pos, [n.x, n.y, n.z]) > 0.05;
  }

  nodeNear(pos) {
    return this.nav.nearest(pos[0], pos[1], pos[2], this.world)?.id ?? null;
  }

  /** Alle Knoten, die von einem Knoten aus gerade erreichbar sind (Türen/Luke beachtet). */
  reachable(fromId = this.cur) {
    return this.nav.within(fromId, Infinity, this.canPass);
  }

  /**
   * Zufälliger Knoten aus einer Auswahl (Standard: von hier aus erreichbar),
   * der den Filter erfüllt – sonst irgendein Knoten der Auswahl.
   */
  randomNode(filter = () => true, pool = this.reachable()) {
    const N = this.nav.nodes;
    for (let i = 0; i < 40; i++) {
      const id = pool[Math.floor(this.rng.next() * pool.length)];
      if (filter(N[id])) return id;
    }
    return pool[Math.floor(this.rng.next() * pool.length)];
  }

  /* ---------------- Wahrnehmung ---------------- */

  /**
   * Ein Geräusch in der Welt.
   * @param {number[]} pos
   * @param {number} loud 0..2 (Gehen 0,2 · Tür knallen 1 · Spieluhr 1,6)
   * @param {string|null} pid Verursacher (für Aufmerksamkeit)
   */
  hear(pos, loud, pid = null) {
    if (!this.state || this.state.flags.ended || this.disabled) return;
    const m = this.m;
    if (m.mode === 'retreat') return;
    let range = 18 * loud * this.p.hearing;
    const levels = Math.abs(levelOf(pos[1] + 0.1) - levelOf(m.pos[1] + 0.1)) / 3;
    range *= 0.45 ** levels; // Decken und Böden dämpfen
    const d = dist3(pos, m.pos);
    if (d > range) return;
    const strength = 1 - d / range;
    if (m.mode === 'dormant') {
      if (loud * strength < 0.25) return;
      this.wake();
    }
    if (pid && strength > 0.5) this.aw[pid] = Math.min(1.2, (this.aw[pid] ?? 0) + 0.12 * loud);
    if (m.mode === 'chase') return;
    this.investigate(pos, strength > 0.45 || loud >= 1);
  }

  wake() {
    if (this.m.mode !== 'dormant') return;
    this.setMode('patrol');
    this.timer = 0;
    this.emit({ type: 'sound', name: 'groan', pos: P(this.m.pos) });
    this.emit({ type: 'msg', text: 'Irgendwo im Haus knarren die Dielen. Du bist nicht allein.' });
  }

  investigate(pos, hurry) {
    const node = this.nodeNear(pos);
    if (node == null) return;
    // Schon unterwegs dorthin? Dann nicht ständig neu planen
    if (this.m.mode === 'suspicious' && node === this.searchCenter && this.path.length) {
      this.hurry = this.hurry || hurry;
      return;
    }
    this.setMode('suspicious');
    this.hurry = hurry;
    this.searchCenter = node;
    this.waitT = 0;
    if (!this.planTo(node)) this.noPathT += 0.5;
  }

  startChase(pid) {
    const pl = this.state.players[pid];
    const first = this.m.mode !== 'chase';
    this.setMode('chase');
    this.chaseId = pid;
    this.m.target = pid;
    this.lastKnown = P(pl.pose.p);
    this.lostT = 0;
    this.hideTarget = null;
    this.replanT = 0;
    this.waitT = 0;
    if (first) {
      this.emit({ type: 'sound', name: 'growl', pos: P(this.m.pos) });
      this.emit({ type: 'chase', pid });
      pl.chased = (pl.chased ?? 0) + 1;
    }
  }

  /** Sinne auswerten (Sicht, Licht, Schritte) – alle SENSE_TICK Sekunden. */
  sense() {
    const m = this.m;
    const eye = this.eye();
    const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw);
    const dormant = m.mode === 'dormant';
    let best = null, bestA = 0;
    for (const [pid, pl] of this.activePlayers()) {
      const pose = pl.pose;
      const cam = pose.cam ?? [pose.p[0], pose.p[1] + 1.6, pose.p[2]];
      const dx = cam[0] - eye[0], dy = cam[1] - eye[1], dz = cam[2] - eye[2];
      const d = Math.hypot(dx, dy, dz);
      const hd = Math.hypot(dx, dz) || 1e-3;
      const hidden = pl.hide != null;
      let a = this.aw[pid] ?? 0;
      let seen = false, glare = false;

      // --- Sicht ---
      if (!hidden) {
        let range = this.p.sight;
        if (!pose.f) range = this.lit(pose.p) ? this.p.sight * 0.7 : 5;
        if (pose.c) range *= 0.75;
        if (dormant) range = Math.min(range, 2.4);
        const inFov = (dx * fx + dz * fz) / hd > FOV_COS || d < 2.2;
        if (d < range && inFov && this.los(eye, cam)) {
          seen = true;
          // Nah = sofort klar, fern = erst misstrauisch (Zeit, um aus dem Blick zu verschwinden)
          const near = 1 - d / range;
          a += SENSE_TICK * (0.35 + 2.2 * near * near) * (pose.f ? 1.35 : 1) * (m.mode === 'search' || m.mode === 'suspicious' ? 1.3 : 1);
          if (d < 1.8) a = Math.max(a, 1); // direkt vor ihr: sofort entdeckt
        }
      }
      // --- Taschenlampe in ihre Richtung (auch aus einem Versteck heraus!) ---
      if (pose.f && d < this.p.sight * 1.1) {
        const cp = Math.cos(pose.pitch ?? 0);
        const lx = -Math.sin(pose.yaw) * cp, ly = Math.sin(pose.pitch ?? 0), lz = -Math.cos(pose.yaw) * cp;
        const dot = (-dx * lx - dy * ly - dz * lz) / (d || 1);
        if (dot > 0.9 && this.los(eye, cam)) {
          glare = true;
          a += SENSE_TICK * (dormant ? 3 : 2.2);
        }
      }
      // --- Schritte hören ---
      if (!hidden && pose.n > 0.05) {
        const before = m.mode;
        this.hear(pose.p, pose.n * 0.75, pid);
        if (before === 'dormant' && m.mode !== 'dormant') a = Math.max(a, 0.4);
      }

      if (seen || glare) this.lastSeen[pid] = 0;
      else {
        this.lastSeen[pid] = (this.lastSeen[pid] ?? 99) + SENSE_TICK;
        a -= SENSE_TICK * 0.22;
      }
      a = Math.max(0, Math.min(1.2, a));
      this.aw[pid] = a;
      if ((seen || glare) && a > bestA) { bestA = a; best = pid; }
    }

    if (dormant) {
      if (bestA >= 0.35) this.wake();
      else return;
    }
    if (m.mode === 'retreat') return;
    if (m.mode !== 'chase') {
      if (best && bestA >= 1) this.startChase(best);
      else if (best && bestA >= 0.3) {
        // Kurz etwas gesehen → nachsehen
        const pl = this.state.players[best];
        if (m.mode !== 'suspicious' || this.goal !== this.nodeNear(pl.pose.p)) this.investigate(pl.pose.p, bestA > 0.6);
      }
    } else if (best && best !== this.chaseId && bestA > (this.aw[this.chaseId] ?? 0) + 0.3) {
      // Ein anderer Spieler ist näher/auffälliger
      this.startChase(best);
    }
  }

  /* ---------------- Hauptschleife ---------------- */

  update(dt) {
    const s = this.state;
    // disabled: nur für automatisierte Tests (window.__RH.sim.monster.disabled mit ?debug)
    if (!s || s.flags.ended || this.disabled) return;
    const m = this.m;
    this.senseAcc += dt;
    while (this.senseAcc >= SENSE_TICK) {
      this.senseAcc -= SENSE_TICK;
      this.sense();
    }

    m.anim = 'walk';
    let speed = 0;
    switch (m.mode) {
      case 'dormant':
        this.timer -= dt;
        m.anim = 'idle';
        if (this.timer <= 0) this.wake();
        break;
      case 'patrol': speed = this.updatePatrol(dt); break;
      case 'suspicious': speed = this.updateSuspicious(dt); break;
      case 'chase': speed = this.updateChase(dt); break;
      case 'search': speed = this.updateSearch(dt); break;
      case 'retreat': speed = this.updateRetreat(dt); break;
      default: break;
    }
    if (m.anim === 'door' || m.anim === 'check') speed = 0;
    m.speed = speed;
    if (speed === 0 && m.anim === 'walk') m.anim = 'idle';
    if (m.mode === 'chase' && speed > 0) m.anim = 'run';

    // Nirgendwohin ein Weg (z. B. Gitter zu, Luke zu): unbemerkt an einen anderen Ort
    if (this.noPathT > 3) this.relocate();
  }

  /** Bewegt die Kreatur entlang des Pfads. Gibt true zurück, wenn der Pfad zu Ende ist. */
  moveAlong(dt, speed) {
    const m = this.m;
    if (!this.path.length) return true;
    const nextId = this.path[0];
    const from = this.nav.nodes[this.cur];
    const to = this.nav.nodes[nextId];
    const edge = from.edges.find((e) => e.to === nextId);
    if (!edge || !this.canPass(edge)) {
      // Weg versperrt (Gitter zugefallen, Tür abgeschlossen): neu planen
      const goal = this.goal;
      this.path = [];
      if (goal != null && !this.planTo(goal)) this.noPathT += dt + 0.3;
      return false;
    }
    if (edge.door) {
      const d = this.state.doors[edge.door];
      if (!d.open) {
        // Vor der Tür kurz innehalten, dann aufreißen
        this.doorT += dt;
        m.anim = 'door';
        this.faceTo(to.x, to.z, dt);
        if (this.doorT > (m.mode === 'chase' ? 0.35 : 0.9)) {
          d.open = true;
          this.doorT = 0;
          const dp = [(from.x + to.x) / 2, from.y + 1.1, (from.z + to.z) / 2];
          this.emit({ type: 'sound', name: m.mode === 'chase' ? 'doorBang' : 'doorOpen', pos: dp });
        }
        return false;
      }
    }
    this.doorT = 0;
    const mul = edge.hatch ? 0.45 : edge.stairs ? 0.8 : 1;
    const step = speed * mul * dt;
    const dx = to.x - m.pos[0], dy = to.y - m.pos[1], dz = to.z - m.pos[2];
    const len = Math.hypot(dx, dz) || Math.abs(dy);
    this.faceTo(to.x, to.z, dt);
    if (len <= step || len < 1e-4) {
      m.pos = [to.x, to.y, to.z];
      this.cur = nextId;
      this.path.shift();
      return !this.path.length;
    }
    const f = step / len;
    m.pos = [m.pos[0] + dx * f, m.pos[1] + dy * f, m.pos[2] + dz * f];
    return false;
  }

  faceTo(x, z, dt, rate = 8) {
    const m = this.m;
    const want = Math.atan2(x - m.pos[0], z - m.pos[2]);
    let d = want - m.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    m.yaw += d * Math.min(1, dt * rate);
  }

  /** Langsam umsehen, wenn sie steht. */
  lookAround(dt) {
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT = 0.8 + this.rng.next() * 1.6;
      this.lookYaw = this.m.yaw + (this.rng.next() - 0.5) * 2.4;
    }
    let d = this.lookYaw - this.m.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.m.yaw += d * Math.min(1, dt * 2.5);
  }

  updatePatrol(dt) {
    if (this.path.length) {
      this.moveAlong(dt, this.p.walk);
      return this.p.walk;
    }
    // Am Ziel: kurz stehen bleiben und horchen
    if (this.waitT > 0) {
      this.waitT -= dt;
      this.lookAround(dt);
      return 0;
    }
    this.waitT = 1.5 + this.rng.next() * 3;
    const players = this.activePlayers();
    let target;
    if (players.length && this.rng.next() < this.p.pressure) {
      // In die Nähe eines Spielers ziehen – aber nicht direkt zu ihm
      const [, pl] = players[Math.floor(this.rng.next() * players.length)];
      const pp = pl.pose.p;
      target = this.randomNode((n) => Math.hypot(n.x - pp[0], n.z - pp[2]) < 7 && n.level === levelOf(pp[1] + 0.1));
    } else {
      target = this.randomNode((n) => dist3([n.x, n.y, n.z], this.m.pos) > 5);
    }
    if (this.planTo(target)) this.noPathT = 0;
    else this.noPathT += 1;
    return 0;
  }

  updateSuspicious(dt) {
    const speed = this.p.walk * (this.hurry ? 1.6 : 1.15);
    if (this.path.length) {
      this.moveAlong(dt, speed);
      return speed;
    }
    // Angekommen: umsehen, dann die Umgebung absuchen
    this.waitT += dt;
    this.lookAround(dt);
    if (this.waitT > 2.2) {
      this.waitT = 0;
      this.beginSearch(this.searchCenter ?? this.cur, this.p.searchTime * 0.5);
    }
    return 0;
  }

  beginSearch(center, time) {
    this.setMode('search');
    this.searchCenter = center;
    this.searchT = time;
    this.checked.clear();
    this.path = [];
    this.waitT = 0;
  }

  updateChase(dt) {
    const s = this.state;
    const pl = s.players[this.chaseId];
    const m = this.m;
    if (!pl || !pl.pose || pl.left || pl.escaped || pl.down || pl.dead) {
      // Ziel verloren → Umgebung absuchen
      this.beginSearch(this.cur, this.p.searchTime * 0.5);
      return 0;
    }
    const seenAgo = this.lastSeen[this.chaseId] ?? 99;
    if (seenAgo < LOST_TRACK) {
      if (pl.hide != null) {
        // Sie hat gesehen, wie der Spieler sich versteckt hat
        this.hideTarget = pl.hide;
        this.lastKnown = P(this.house.hides[pl.hide].exit.toArray());
      } else {
        this.lastKnown = P(pl.pose.p);
      }
      this.lostT = 0;
    } else {
      this.lostT += dt;
    }

    // Fangen
    if (pl.hide == null && distXZ(m.pos, pl.pose.p) < CATCH_RANGE && Math.abs(m.pos[1] - pl.pose.p[1]) < 1.2
      && !this.world.segmentBlocked(m.pos[0], m.pos[1] + 0.9, m.pos[2], pl.pose.p[0], pl.pose.p[1] + 0.9, pl.pose.p[2], true)) {
      this.catchPlayer(this.chaseId);
      return 0;
    }

    // Weg neu planen (regelmäßig, da sich das Ziel bewegt)
    this.replanT -= dt;
    if (this.replanT <= 0) {
      this.replanT = 0.4;
      const goal = this.nodeNear(this.lastKnown);
      if (goal != null && goal !== this.goal) {
        if (this.planTo(goal)) this.noPathT = 0;
        else this.noPathT += 0.4;
      }
    }
    const speed = this.p.chase;
    if (this.path.length) {
      this.moveAlong(dt, speed);
      return speed;
    }
    // Letzte Meter direkt auf den Spieler/die letzte bekannte Position zu
    const target = this.lastKnown;
    const dxz = distXZ(m.pos, target);
    const sameLevel = levelOf(m.pos[1] + 0.1) === levelOf(target[1] + 0.1);
    if (sameLevel && dxz > 0.3 && dxz < 4
      && !this.world.segmentBlocked(m.pos[0], m.pos[1] + 0.6, m.pos[2], target[0], target[1] + 0.6, target[2], false)) {
      const f = Math.min(1, (speed * dt) / dxz);
      this.faceTo(target[0], target[2], dt, 12);
      m.pos = [m.pos[0] + (target[0] - m.pos[0]) * f, m.pos[1], m.pos[2] + (target[2] - m.pos[2]) * f];
      // Wieder an einen Knoten „andocken“, damit spätere Wege stimmen
      const n = this.nav.nearest(m.pos[0], m.pos[1], m.pos[2], this.world);
      if (n) this.cur = n.id;
      return speed;
    }
    // An der letzten bekannten Position, Spieler weg → Suche
    if (this.lostT > LOST_TRACK) {
      this.beginSearch(this.cur, this.p.searchTime);
      if (this.hideTarget != null) this.goCheckHide(this.house.hides[this.hideTarget]);
    }
    return 0;
  }

  goCheckHide(hide) {
    const node = this.nodeNear(hide.exit.toArray());
    if (node != null && this.planTo(node)) this.pendingHide = hide;
  }

  updateSearch(dt) {
    this.searchT -= dt;
    const m = this.m;
    // Versteck öffnen und hineinsehen
    if (this.checkHide) {
      const c = this.checkHide;
      c.t += dt;
      m.anim = 'check';
      this.faceTo(c.hide.inside.x, c.hide.inside.z, dt, 6);
      if (c.t > 1.7 && !c.done) {
        c.done = true;
        this.emit({ type: 'sound', name: c.hide.type === 'wardrobe' ? 'wardrobeOpen' : 'bedCheck', pos: c.hide.inside.toArray() });
        const inside = Object.entries(this.state.players).find(([, p]) => p.hide === c.hide.idx && !p.down && !p.dead);
        if (inside) {
          const [pid, pl] = inside;
          let chance = c.hide.discoverChance * this.p.discover;
          if (this.hideTarget === c.hide.idx) chance = Math.max(chance, 0.85);
          if (pl.pose?.f) chance = 1; // Licht im Schrank verrät
          if (this.rng.next() < chance) {
            this.catchPlayer(pid);
            this.checkHide = null;
            return 0;
          }
        }
        if (this.hideTarget === c.hide.idx) this.hideTarget = null;
      }
      if (c.t > 2.6) this.checkHide = null;
      return 0;
    }
    if (this.path.length) {
      const arrived = this.moveAlong(dt, this.p.walk * 1.1);
      if (arrived && this.pendingHide) {
        this.checkHide = { hide: this.pendingHide, t: 0 };
        this.checked.add(this.pendingHide.idx);
        this.pendingHide = null;
      }
      return this.p.walk * 1.1;
    }
    if (this.searchT <= 0) {
      this.hideTarget = null;
      this.setMode('patrol');
      this.waitT = 1;
      return 0;
    }
    if (this.waitT > 0) {
      this.waitT -= dt;
      this.lookAround(dt);
      return 0;
    }
    this.waitT = 0.6 + this.rng.next() * 1.4;
    // Gezielt ein gesehenes Versteck prüfen, sonst manchmal ein nahes Versteck öffnen
    const center = this.nav.nodes[this.searchCenter ?? this.cur];
    const near = this.house.hides.filter((h) => !this.checked.has(h.idx)
      && Math.hypot(h.exit.x - center.x, h.exit.z - center.z) < 7 && levelOf(h.exit.y + 0.1) === center.level);
    const target = this.hideTarget != null && !this.checked.has(this.hideTarget)
      ? this.house.hides[this.hideTarget]
      : (near.length && this.rng.next() < 0.55 ? near[Math.floor(this.rng.next() * near.length)] : null);
    if (target) {
      this.goCheckHide(target);
      if (!this.path.length && this.pendingHide) {
        // Steht schon davor
        this.checkHide = { hide: target, t: 0 };
        this.checked.add(target.idx);
        this.pendingHide = null;
      }
      return 0;
    }
    const around = this.nav.within(this.searchCenter ?? this.cur, 9, this.canPass);
    const node = around[Math.floor(this.rng.next() * around.length)];
    if (!this.planTo(node)) this.noPathT += 0.5;
    return 0;
  }

  updateRetreat(dt) {
    this.timer -= dt;
    if (this.path.length) this.moveAlong(dt, this.p.walk);
    if (this.timer <= 0) {
      this.setMode('patrol');
      this.waitT = 2;
    }
    return this.path.length ? this.p.walk : 0;
  }

  /** Spieler fangen: liegt am Boden, Kreatur zieht sich zurück. */
  catchPlayer(pid) {
    const s = this.state;
    const pl = s.players[pid];
    pl.down = true;
    pl.downT = DOWN_TIME;
    pl.reviveT = 0;
    pl.hide = null;
    pl.caught = (pl.caught ?? 0) + 1;
    this.emit({ type: 'sound', name: 'scream', pos: P(this.m.pos) });
    this.emit({ type: 'caught', pid, pos: P(this.m.pos) });
    this.aw = {};
    this.hideTarget = null;
    this.setMode('retreat');
    this.timer = 7;
    // Weit weg von allen anderen Spielern gehen
    const others = this.activePlayers().map(([, p]) => p.pose.p);
    const far = this.randomNode((n) => others.every((p) => dist3(p, [n.x, n.y, n.z]) > 9));
    this.path = [];
    this.planTo(far);
  }

  /** Teleport an einen unbeobachteten Ort fern der Spieler (wenn sie feststeckt). */
  relocate() {
    this.noPathT = 0;
    const players = this.activePlayers().map(([, p]) => p.pose.p);
    // Nur Orte, die mit dem Bereich der Spieler verbunden sind
    const hub = players.length ? this.nodeNear(players[0]) : this.nav.nearest(8, 0, 6)?.id;
    const pool = this.reachable(hub ?? this.cur);
    const id = this.randomNode((n) => players.every((p) => dist3(p, [n.x, n.y, n.z]) > 11), pool);
    const n = this.nav.nodes[id];
    this.m.pos = [n.x, n.y, n.z];
    this.cur = id;
    this.path = [];
    this.checkHide = null;
    if (this.m.mode !== 'dormant') this.setMode('patrol');
    this.waitT = 1;
  }
}

/* ===================================================================
 * Darstellung
 * =================================================================== */

/**
 * Optionales eigenes Modell: Pfad zu einer GLB-Datei. Bleibt es null, wird
 * die prozedurale Kreatur gebaut. Ein GLB sollte nach +z schauen, Füße bei y = 0.
 */
export const MONSTER_MODEL = null;

function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.castShadow = true;
  return m;
}

/** Hängendes Glied: Pivot oben, Capsule darunter. */
function limb(parent, x, y, z, r, len, mat) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  const mesh = capsule(r, len, mat);
  mesh.position.y = -len / 2 - r * 0.5;
  pivot.add(mesh);
  parent.add(pivot);
  return pivot;
}

/** Baut die prozedurale Kreatur: hager, über 2 m, lange Arme, zerfetzter Mantel. */
function buildCreature() {
  const skin = new THREE.MeshStandardMaterial({ color: 0x241d19, roughness: 0.7, metalness: 0.02 });
  const face = new THREE.MeshStandardMaterial({ color: 0x463d34, roughness: 0.6 });
  const coat = new THREE.MeshStandardMaterial({ color: 0x0c0a0a, roughness: 1, side: THREE.DoubleSide });
  const hollow = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const glint = new THREE.MeshBasicMaterial({ color: 0xfff0d0 });

  const root = new THREE.Group();
  root.name = 'monster';
  const rig = {};

  const hips = new THREE.Group();
  hips.position.y = 1.07;
  root.add(hips);
  rig.hips = hips;

  // Oberkörper (vorgebeugt)
  const torso = new THREE.Group();
  hips.add(torso);
  rig.torso = torso;
  const chest = capsule(0.15, 0.55, skin);
  chest.position.y = 0.42;
  chest.scale.set(1.1, 1, 0.75);
  torso.add(chest);
  // Rippen-/Wirbelandeutung
  for (let i = 0; i < 5; i++) {
    const v = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), skin);
    v.position.set(0, 0.2 + i * 0.12, -0.1);
    torso.add(v);
  }

  // Zerfetzter Mantel: offener Zylinder mit ausgefranstem Saum
  const coatGeo = new THREE.CylinderGeometry(0.21, 0.36, 1.25, 14, 5, true, 0.5, Math.PI * 2 - 1.0);
  const pos = coatGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < -0.5) pos.setY(i, y - Math.random() * 0.28);
    pos.setX(i, pos.getX(i) * (1 + (Math.random() - 0.5) * 0.08));
  }
  coatGeo.computeVertexNormals();
  const coatMesh = new THREE.Mesh(coatGeo, coat);
  coatMesh.position.y = 0.2;
  coatMesh.rotation.y = Math.PI; // Öffnung nach vorn
  coatMesh.castShadow = true;
  torso.add(coatMesh);
  rig.coat = coatMesh;

  // Kopf
  const neck = new THREE.Group();
  neck.position.set(0, 0.82, 0.04);
  torso.add(neck);
  rig.neck = neck;
  const neckMesh = capsule(0.045, 0.14, skin);
  neckMesh.position.y = 0.06;
  neck.add(neckMesh);
  const head = new THREE.Group();
  head.position.set(0, 0.2, 0.04);
  neck.add(head);
  rig.head = head;
  // Ausgemergelter, langgezogener Schädel mit eingefallenen Wangen
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), face);
  skull.scale.set(0.78, 1.38, 0.92);
  skull.castShadow = true;
  head.add(skull);
  for (const sx of [-1, 1]) {
    // Wangenknochen und tief liegende Augenhöhlen
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), face);
    cheek.position.set(sx * 0.07, -0.02, 0.07);
    cheek.scale.set(1, 0.6, 0.8);
    head.add(cheek);
    const socket = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), hollow);
    socket.position.set(sx * 0.042, 0.05, 0.098);
    socket.scale.set(1.2, 0.8, 0.5);
    head.add(socket);
    const g = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 6, 4), glint);
    g.position.set(sx * 0.042, 0.05, 0.112);
    head.add(g);
  }
  // Nasenloch-Höhle
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), hollow);
  nose.position.set(0, 0.0, 0.118);
  nose.scale.set(1.4, 1, 0.5);
  head.add(nose);
  // Strähniges Haar, das ins Gesicht hängt
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 1 });
  for (let i = 0; i < 9; i++) {
    const len = 0.18 + Math.random() * 0.22;
    const strand = new THREE.Mesh(new THREE.BoxGeometry(0.008, len, 0.008), hairMat);
    const a = (i / 8 - 0.5) * 2.4;
    strand.position.set(Math.sin(a) * 0.1, 0.12 - len / 2, Math.cos(a) * 0.08);
    strand.rotation.z = Math.sin(a) * 0.15;
    head.add(strand);
  }
  // Breiter, schmaler Mund mit Zahnreihen; der Unterkiefer klappt auf
  const teethMat = new THREE.MeshStandardMaterial({ color: 0x6b604c, roughness: 0.5 });
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.03), hollow);
  mouth.position.set(0, -0.085, 0.1);
  head.add(mouth);
  rig.mouth = mouth;
  for (let i = 0; i < 7; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.016, 0.008), teethMat);
    tooth.position.set((i - 3) * 0.013, -0.078, 0.112 - Math.abs(i - 3) * 0.004);
    head.add(tooth);
  }
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.09, 0.02);
  head.add(jaw);
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), face);
  chin.scale.set(1, 0.55, 1.2);
  chin.position.set(0, -0.035, 0.04);
  jaw.add(chin);
  for (let i = 0; i < 6; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.008), teethMat);
    tooth.position.set((i - 2.5) * 0.013, -0.002, 0.088 - Math.abs(i - 2.5) * 0.004);
    jaw.add(tooth);
  }
  rig.jaw = jaw;

  // Arme (sehr lang)
  rig.arms = [-1, 1].map((sx) => {
    const shoulder = limb(torso, sx * 0.2, 0.74, 0, 0.045, 0.46, skin);
    const elbow = limb(shoulder, 0, -0.55, 0, 0.038, 0.5, skin);
    const hand = new THREE.Group();
    hand.position.y = -0.6;
    elbow.add(hand);
    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.2, 0.014), skin);
      finger.position.set((f - 1.5) * 0.02, -0.1, 0.01);
      finger.rotation.z = (f - 1.5) * 0.08;
      finger.castShadow = true;
      hand.add(finger);
    }
    shoulder.rotation.z = sx * 0.12;
    return { shoulder, elbow, hand, sx };
  });

  // Beine
  rig.legs = [-1, 1].map((sx) => {
    const hip = limb(hips, sx * 0.1, 0, 0, 0.065, 0.42, skin);
    const knee = limb(hip, 0, -0.52, 0, 0.052, 0.42, skin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.22), skin);
    foot.position.set(0, -0.5, 0.06);
    foot.castShadow = true;
    knee.add(foot);
    return { hip, knee, sx };
  });

  return { root, rig };
}

/**
 * Darstellung der Kreatur auf jedem Client. Interpoliert den Zustand, animiert
 * Gang und Haltung und spielt Schritte und Laute räumlich ab.
 */
export class MonsterView {
  constructor(scene) {
    const { root, rig } = buildCreature();
    this.root = root;
    this.rig = rig;
    scene.add(root);
    this.mixer = null;
    if (MONSTER_MODEL) this.loadModel(MONSTER_MODEL);
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.phase = 0;
    this.speed = 0;
    this.lean = 0.3;
    this.twitchT = 0;
    this.twitch = 0;
    this.headYaw = 0;
    this.groanT = 6;
    this.breathT = 1;
    this.initialized = false;
    this._lastStepSign = 1;
    this.visible = true;
  }

  /**
   * Ersetzt die prozedurale Kreatur durch ein GLB-Modell. Enthält es Animationen
   * namens idle / walk / run / check, werden sie passend zum Zustand abgespielt.
   */
  loadModel(url) {
    new GLTFLoader().loadAsync(url).then((res) => {
      for (const c of [...this.root.children]) c.visible = false;
      res.scene.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.root.add(res.scene);
      if (res.animations.length) {
        this.mixer = new THREE.AnimationMixer(res.scene);
        this.clips = Object.fromEntries(res.animations.map((c) => [c.name.toLowerCase(), this.mixer.clipAction(c)]));
        this.fallbackClip = this.mixer.clipAction(res.animations[0]);
      }
      this.customModel = true;
    }).catch((err) => console.warn('[monster] GLB konnte nicht geladen werden:', url, err));
  }

  /** Spielt im GLB-Modell die Animation zum aktuellen Zustand. */
  animateModel(dt, m) {
    this.phase += dt * this.speed * (m.anim === 'run' ? 2.3 : 3.1); // Takt für Schrittgeräusche
    if (!this.mixer) return;
    const name = m.anim === 'door' ? 'check' : m.anim;
    const action = this.clips[name] ?? this.clips.walk ?? this.fallbackClip;
    if (action !== this.action) {
      action.reset().fadeIn(0.25).play();
      this.action?.fadeOut(0.25);
      this.action = action;
    }
    this.mixer.update(dt);
  }

  /** Sofort auf den Zustand setzen (neue Runde / Teleport). */
  snap(m) {
    this.pos.set(...m.pos);
    this.yaw = m.yaw;
    this.initialized = true;
  }

  /**
   * @param {number} dt
   * @param {object} m   state.monster
   * @param {THREE.Camera} camera  für Kopfdrehung zum Spieler
   * @param {object} world Kollisionswelt (Bodenhöhe)
   */
  update(dt, m, camera, world) {
    if (!m) { this.root.visible = false; return; }
    this.root.visible = this.visible;
    if (!this.initialized || this.pos.distanceTo(_v.set(...m.pos)) > 3) this.snap(m);
    // Weiche Interpolation (im Multiplayer kommt der Zustand mit ~20 Hz)
    const k = 1 - Math.exp(-dt * 12);
    this.pos.lerp(_v.set(...m.pos), k);
    let dy = m.yaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 10);
    this.speed += ((m.speed ?? 0) - this.speed) * Math.min(1, dt * 6);

    // Bodenhöhe (Treppenstufen) – kleine Korrektur der Pfad-Interpolation
    let y = this.pos.y;
    const g = world.groundHeight(this.pos.x, this.pos.z, 0.15, y + 0.45);
    if (Number.isFinite(g) && Math.abs(g - y) < 0.45) y = g;
    this.root.position.set(this.pos.x, y, this.pos.z);
    this.root.rotation.y = this.yaw;

    if (this.customModel) this.animateModel(dt, m);
    else this.animate(dt, m, camera);
    this.sounds(dt, m, y);
  }

  animate(dt, m, camera) {
    const r = this.rig;
    const run = m.anim === 'run';
    const moving = this.speed > 0.15;
    const amp = Math.min(1, this.speed / 1.6);
    this.phase += dt * (this.speed * (run ? 2.3 : 3.1) + (moving ? 0 : 0));
    const s = Math.sin(this.phase);

    // Haltung
    const leanTarget = run ? 0.55 : m.anim === 'check' || m.anim === 'door' ? 0.45 : m.mode === 'dormant' ? 0.12 : 0.3;
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 4);
    r.torso.rotation.x = this.lean + Math.abs(s) * 0.05 * amp;
    r.hips.position.y = 1.07 - Math.abs(Math.cos(this.phase)) * 0.05 * amp;
    r.torso.rotation.z = Math.sin(this.phase) * 0.06 * amp;

    // Beine
    for (const leg of r.legs) {
      const ph = leg.sx > 0 ? s : -s;
      leg.hip.rotation.x = -ph * 0.6 * amp - (run ? 0.15 : 0);
      leg.knee.rotation.x = Math.max(0, (leg.sx > 0 ? -Math.cos(this.phase) : Math.cos(this.phase))) * 0.9 * amp + 0.1;
    }
    // Arme: beim Gehen hängend schwingend, beim Rennen nach vorn greifend, beim Prüfen ausgestreckt
    for (const arm of r.arms) {
      const ph = arm.sx > 0 ? -s : s;
      let shoulderX = ph * 0.35 * amp;
      let elbowX = -0.25 - Math.max(0, ph) * 0.3 * amp;
      if (run) { shoulderX = -1.1 + ph * 0.35; elbowX = -0.5 + ph * 0.2; }
      if (m.anim === 'check' || m.anim === 'door') { shoulderX = -1.35 + Math.sin(this.phase * 0.3 + arm.sx) * 0.1; elbowX = -0.2; }
      if (m.mode === 'dormant') { shoulderX = 0.05; elbowX = -0.05; }
      arm.shoulder.rotation.x += (shoulderX - arm.shoulder.rotation.x) * Math.min(1, dt * 10);
      arm.elbow.rotation.x += (elbowX - arm.elbow.rotation.x) * Math.min(1, dt * 10);
    }

    // Kopf: ruckartige Zuckungen, schaut zum Spieler, wenn er nah ist
    this.twitchT -= dt;
    if (this.twitchT <= 0) {
      this.twitchT = 0.4 + Math.random() * (m.mode === 'dormant' ? 4 : 2);
      this.twitch = (Math.random() - 0.5) * (m.mode === 'dormant' ? 0.5 : 0.9);
    }
    let want = this.twitch;
    const toCam = _v.copy(camera.position).sub(this.root.position);
    const camYaw = Math.atan2(toCam.x, toCam.z) - this.yaw;
    const rel = Math.atan2(Math.sin(camYaw), Math.cos(camYaw));
    if (toCam.length() < 9 && Math.abs(rel) < 1.3 && m.mode !== 'dormant') want = rel;
    this.headYaw += (want - this.headYaw) * Math.min(1, dt * (Math.abs(want - this.headYaw) > 0.3 ? 14 : 5));
    r.neck.rotation.y = this.headYaw * 0.6;
    r.head.rotation.y = this.headYaw * 0.4;
    r.head.rotation.z = m.mode === 'dormant' ? 0.5 : Math.sin(this.phase * 0.5) * 0.1 + 0.18;
    r.neck.rotation.x = -this.lean * 0.7 + (run ? -0.2 : 0);
    // Kiefer: beim Jagen weit offen
    const jawOpen = run ? 0.45 + Math.sin(this.phase * 2) * 0.1 : 0.08;
    r.jaw.rotation.x += (jawOpen - r.jaw.rotation.x) * Math.min(1, dt * 8);
    r.mouth.scale.y = 1 + r.jaw.rotation.x * 5;
    r.coat.rotation.x = -this.lean * 0.5 + Math.sin(this.phase) * 0.04 * amp;
  }

  sounds(dt, m, y) {
    const p = [this.pos.x, y + 0.1, this.pos.z];
    // Schwere Schritte bei jedem Fußaufsetzen
    const s = Math.sin(this.phase);
    if (this.speed > 0.3 && Math.sign(s) !== this._lastStepSign) {
      this._lastStepSign = Math.sign(s);
      audio.play('monsterStep', p, m.anim === 'run' ? 1.1 : 0.75);
    }
    if (m.mode === 'dormant') return;
    // Röcheln / Stöhnen
    const head = [this.pos.x, y + 2, this.pos.z];
    if (m.mode === 'chase') {
      this.breathT -= dt;
      if (this.breathT <= 0) {
        this.breathT = 1.2 + Math.random() * 1.3;
        audio.play('breath', head, 1);
      }
    } else {
      this.groanT -= dt;
      if (this.groanT <= 0) {
        this.groanT = 7 + Math.random() * 9;
        audio.play('groan', head, 0.55);
      }
    }
  }
}

const _v = new THREE.Vector3();
