/**
 * Rätsel und Spielregeln – die autoritative Simulation.
 *
 * Der Host (bzw. im Solo-Modus der eigene Browser) besitzt genau eine Instanz
 * von Simulation. Alle Zustandsänderungen laufen über handle(playerId, action):
 * so kann z. B. kein Gegenstand doppelt aufgehoben werden. Der Zustand ist
 * reines JSON und lässt sich direkt an Clients übertragen.
 *
 * Escape-Kette (pro Runde zufällig verteilt über einen Seed):
 *  1. Taschenlampe hat jeder von Anfang an, Batterien als Verbrauchsgut
 *  2. Kellerschlüssel in einer Schublade (EG/OG)
 *  3. Sicherungen im Haus (2–4, je nach Hausgröße) → Sicherungskasten im Keller → Strom
 *  4. Tresor im Arbeitszimmer (Tastenfeld braucht Strom), 4-stelliger Code:
 *     Kalender (Küche) · Kinderzeichnung · Standuhr (Wohnzimmer) · Zettel
 *  5. Brecheisen im Tresor → Bretter vor der Dachbodenluke abreißen
 *  6. Spieluhr auf dem Dachboden aufziehen (laut!) → Haustürschlüssel
 *  7. Hebel im Keller hält das Eisengitter zum Heizungsraum offen
 *     (2 Spieler: einer hält, einer geht durch · Solo: Gewicht an den Hebel)
 *     → Bolzenschneider im Heizungsraum
 *  8. Haustür: Bretter (Brecheisen) · Ketten (Bolzenschneider) · Schloss (Schlüssel)
 *     → Flucht, Endbildschirm mit Zeit und Statistik
 *
 * Außerdem verwaltet die Simulation die Kreatur (monster.js), Verstecke,
 * gefangene Spieler („am Boden“, Wiederbeleben, Zuschauer) und das Rundenende.
 */
import { createRng } from './util/rng.js';
import { DIFFICULTY, MUSICBOX_DURATION, REVIVE_TIME } from './config.js';
import { ITEM_DEFS, INVENTORY_SLOTS } from './items.js';
import { DOOR_DEFS, LAYOUT, ROOMS } from './world/house.js';
import { buildNav } from './world/nav.js';
import { MonsterAI } from './monster.js';

/**
 * Raumgruppen des aktuellen Hauses:
 *  early  – Wohnetagen (vor Keller und Dachboden erreichbar)
 *  cellar – Keller ohne Heizungsraum (nach dem Kellerschlüssel)
 */
function roomGroups() {
  const early = ROOMS.filter((r) => r.level >= 0 && r.id !== 'attic').map((r) => r.id);
  const cellar = ROOMS.filter((r) => r.level === -3 && r.id !== 'boiler').map((r) => r.id);
  return { early, cellar };
}

const round3 = (v) => Math.round(v * 1000) / 1000;
const v3 = (p) => [round3(p.x), round3(p.y), round3(p.z)];

/**
 * Erzeugt die Startbelegung einer Runde aus Seed und Hausdaten.
 * @param {number} seed
 * @param {string} difficulty easy|normal|nightmare
 * @param {object} house  Ergebnis von buildHouse (nur Metadaten werden genutzt)
 * @param {string[]} playerIds
 */
export function setupRound(seed, difficulty, house, playerIds) {
  const rng = createRng(seed);
  const diff = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
  const { early: EARLY_ROOMS, cellar: CELLAR_ROOMS } = roomGroups();
  const FUSES = house.def.fuses;

  const state = {
    seed, difficulty: diff.id, house: house.def.id, fusesNeeded: FUSES,
    time: 0, // Rundenzeit in Sekunden (vom Host hochgezählt)
    items: {},
    inventories: {},
    doors: {},
    drawers: house.drawers.map(() => ({ open: false })),
    code: '',
    hints: {},
    notePos: null,
    flags: {
      fuses: 0, power: false, safeOpen: false, hatchBoarded: true, hatchOpen: false,
      music: 'idle', musicT: 0, leverHolders: [], leverWeight: false, grateEverOpen: false,
      frontBoards: true, frontChains: true, frontLocked: true, frontOpen: false,
      ended: false, result: null,
    },
    players: {},
    stats: { safeAttempts: 0 },
  };
  for (const d of DOOR_DEFS) state.doors[d.id] = { open: false, locked: !!d.locked };
  for (const pid of playerIds) addPlayerState(state, pid);

  // --- Freie Ablageorte, nach Raum gruppiert ---
  const used = new Set();
  const slotsIn = (rooms, kinds = ['surface', 'shelf']) => house.slots
    .map((s, i) => ({ ...s, i }))
    .filter((s) => rooms.includes(s.room) && kinds.includes(s.kind) && !used.has(s.i));
  const take = (rooms, preferDistinct = null) => {
    let cands = slotsIn(rooms);
    if (preferDistinct) {
      const fresh = cands.filter((s) => !preferDistinct.has(s.room));
      if (fresh.length) cands = fresh;
    }
    if (!cands.length) cands = slotsIn(EARLY_ROOMS);
    const s = rng.pick(cands);
    used.add(s.i);
    preferDistinct?.add(s.room);
    const jitter = () => (rng.next() - 0.5) * 0.12;
    return { kind: 'slot', pos: [round3(s.pos.x + jitter()), round3(s.pos.y + 0.002), round3(s.pos.z + jitter())], yaw: round3(rng.range(0, Math.PI * 2)) };
  };
  const freeDrawers = house.drawers.map((d, i) => ({ ...d, i }));
  const takeDrawer = (rooms) => {
    const cands = freeDrawers.filter((d) => rooms.includes(d.room) && !d.taken);
    const d = rng.pick(cands.length ? cands : freeDrawers.filter((x) => !x.taken));
    d.taken = true;
    return { kind: 'drawer', idx: d.i };
  };

  let n = 0;
  const add = (type, at) => {
    const id = `${type}${++n}`;
    state.items[id] = { id, type, holder: null, at };
    return id;
  };

  // 1. Jeder Spieler startet mit einer eigenen Taschenlampe in Slot 1
  for (const pid of playerIds) {
    const id = add('flashlight', null);
    state.items[id].holder = pid;
    state.inventories[pid][0] = id;
  }
  // Ohne Spieler (Menü-Kulisse) liegt eine im Wohnzimmer
  if (!playerIds.length) add('flashlight', take(['living']));
  // Batterien (Anzahl je Schwierigkeit), eine davon gern in einer Schublade
  for (let i = 0; i < diff.batteries + house.def.extraBatteries; i++) {
    add('battery', i === 0 ? takeDrawer(EARLY_ROOMS) : take([...EARLY_ROOMS, ...CELLAR_ROOMS]));
  }
  // 2. Kellerschlüssel in einer Schublade im EG/OG
  add('cellarKey', takeDrawer(EARLY_ROOMS.filter((r) => r !== 'living')));
  // 3. Sicherungen in drei verschiedenen Räumen (nicht Heizungsraum/Dachboden)
  const fuseRooms = new Set();
  for (let i = 0; i < FUSES; i++) {
    const rooms = i === FUSES - 1 ? [...EARLY_ROOMS, ...CELLAR_ROOMS] : EARLY_ROOMS.filter((r) => r !== 'living');
    add('fuse', rng.next() < 0.25 ? takeDrawer(rooms) : take(rooms, fuseRooms));
  }
  // 5. Brecheisen im Tresor, 6. Haustürschlüssel in der Spieluhr
  add('crowbar', { kind: 'safe' });
  add('frontKey', { kind: 'musicbox' });
  // 7. Gewicht (Solo-Lösung) irgendwo vor dem Heizungsraum, Bolzenschneider dahinter
  add('weight', take([...CELLAR_ROOMS, ...['kitchen', 'sewing', 'dining', 'bath', 'laundry', 'scullery', 'storage'].filter((r) => EARLY_ROOMS.includes(r))]));
  add('boltCutter', take(['boiler']));

  // 4. Tresorcode + Hinweise
  const digits = [rng.int(1, 9), rng.int(2, 9), rng.int(1, 9), rng.int(1, 9)];
  state.code = digits.join('');
  state.hints = { calendar: digits[0], drawing: digits[1], clock: digits[2], note: digits[3] };
  const note = take(EARLY_ROOMS.filter((r) => r !== 'study'));
  state.notePos = { pos: note.pos, yaw: note.yaw };
  return state;
}

function addPlayerState(state, pid) {
  state.inventories[pid] = Array(INVENTORY_SLOTS).fill(null);
  state.players[pid] = {
    escaped: false, pickups: 0, batteriesUsed: 0, distance: 0,
    // Kreatur-Mechanik
    pose: null, // { p:[x,y,z] Füße, cam:[x,y,z], yaw, pitch, n: Geräusch 0..1, f: Lampe an, c: geduckt }
    hide: null, // Index des Verstecks oder null
    down: false, downT: 0, reviveT: 0, reviver: null, dead: false,
    caught: 0, hides: 0, chased: 0,
  };
}

/** Steht der Spieler noch (nicht gefangen, nicht entkommen, nicht ausgestiegen)? */
export function isActive(p) {
  return !!p && !p.left && !p.escaped && !p.down && !p.dead;
}

/** Prüft, ob ein Gegenstand gerade sichtbar/greifbar ist (Container offen?). */
export function itemAccessible(state, item) {
  if (item.holder) return false;
  const at = item.at;
  if (!at) return false;
  if (at.kind === 'drawer') return state.drawers[at.idx]?.open;
  if (at.kind === 'safe') return state.flags.safeOpen;
  if (at.kind === 'musicbox') return state.flags.music === 'open';
  return true;
}

/** Hält irgendein Spieler (oder der angegebene) einen Gegenstand dieses Typs? */
export function holdsType(state, pid, type) {
  return (state.inventories[pid] ?? []).some((id) => id && state.items[id]?.type === type);
}
export function teamHasType(state, type) {
  return Object.keys(state.inventories).some((pid) => holdsType(state, pid, type));
}

/**
 * Die autoritative Simulation. emit(event) wird für Folgeereignisse aufgerufen:
 *  { type:'sound', name, pos:[x,y,z] }  – Geräusch für alle
 *  { type:'noise', pos, loud }          – Geräusch, das die Kreatur hört
 *  { type:'chase', pid }                – Kreatur beginnt eine Jagd
 *  { type:'caught', pid, pos }          – Spieler wurde gefangen
 *  { type:'msg', to?, text }            – Meldung (to = Spieler-ID, sonst alle)
 *  { type:'battery', to }               – Spieler hat Batterie gewechselt
 *  { type:'power' }                     – Strom ist wieder da
 *  { type:'end', result }               – Runde vorbei
 */
export class Simulation {
  constructor(house, emit) {
    this.house = house;
    // Orte für Geräusche (Gitter, Luke, Haustür) aus dem Hausplan
    const H = house.def.hatch;
    const grate = DOOR_DEFS.find((d) => d.id === 'boiler');
    const front = DOOR_DEFS.find((d) => d.id === 'front');
    this.spots = {
      grate: [grate.fixed, -2, grate.c],
      hatch: [H.cx, H.y + 2.6, H.cz],
      front: [front.c, 1.2, 0.2],
    };
    this.state = null;
    // Geräusche gehen zusätzlich an die Kreatur
    this.emit = (ev) => {
      if (ev.type === 'noise') this.monster.hear(ev.pos, ev.loud, ev.pid ?? null);
      emit(ev);
    };
    this.nav = buildNav(house);
    this.monster = new MonsterAI(house, this.nav, this.emit);
  }

  newRound(seed, difficulty, playerIds) {
    this.state = setupRound(seed, difficulty, this.house, playerIds);
    this.monster.reset(this.state);
    return this.state;
  }

  /** Position/Blick/Lautstärke eines Spielers (vom Client, ca. 20 Hz; solo jedes Bild). */
  setPose(pid, pose) {
    const p = this.state?.players[pid];
    if (p) p.pose = pose;
  }

  addPlayer(pid) {
    if (!this.state.inventories[pid]) addPlayerState(this.state, pid);
  }

  /** Spieler verlässt das Spiel: seine Gegenstände fallen zu Boden. */
  removePlayer(pid, pos) {
    const s = this.state;
    const inv = s.inventories[pid] ?? [];
    inv.forEach((id, i) => {
      if (!id) return;
      const it = s.items[id];
      const a = (i / INVENTORY_SLOTS) * Math.PI * 2;
      const sp = this.house.spawnPoints[0];
      const p = pos ?? [sp.x, sp.y, sp.z];
      it.holder = null;
      it.at = { kind: 'floor', pos: [round3(p[0] + Math.cos(a) * 0.35), this.floorY(p), round3(p[2] + Math.sin(a) * 0.35)], yaw: a };
    });
    delete s.inventories[pid];
    s.flags.leverHolders = s.flags.leverHolders.filter((h) => h !== pid);
    if (s.players[pid]) {
      s.players[pid].left = true;
      s.players[pid].hide = null;
    }
    for (const p of Object.values(s.players)) if (p.reviver === pid) p.reviver = null;
    this.checkEnd();
  }

  floorY(p) {
    const g = this.house.world.groundHeight(p[0], p[2], 0.05, p[1] + 0.5);
    return round3(Number.isFinite(g) ? g : p[1]);
  }

  /** Zeitabhängige Logik (Spieluhr, Gitter). */
  update(dt) {
    const s = this.state;
    if (!s || s.flags.ended) return;
    s.time += dt;
    const f = s.flags;
    if (f.music === 'playing') {
      const before = f.musicT;
      f.musicT += dt;
      // Die Melodie ist laut – alle 2 s ein Geräusch für die Kreatur
      if (Math.floor(before / 2) !== Math.floor(f.musicT / 2)) {
        this.emit({ type: 'noise', pos: v3(this.house.anchors.musicBox.pos), loud: 1.6 });
      }
      if (f.musicT >= MUSICBOX_DURATION) {
        f.music = 'open';
        this.emit({ type: 'sound', name: 'click', pos: v3(this.house.anchors.musicBox.pos) });
        this.emit({ type: 'msg', text: 'Die Melodie bricht ab. Ein Geheimfach in der Spieluhr springt auf.' });
      }
    }
    const grateOpen = f.leverWeight || f.leverHolders.length > 0;
    if (grateOpen !== s.doors.boiler.open) {
      s.doors.boiler.open = grateOpen;
      if (grateOpen) f.grateEverOpen = true;
      this.emit({ type: 'sound', name: 'grate', pos: this.spots.grate });
      this.emit({ type: 'noise', pos: this.spots.grate, loud: 0.6 });
    }

    this.monster.update(dt);
    this.updateDowned(dt);
    this.checkEnd();
  }

  /** Gefangene Spieler: Wiederbeleben durch Teammitglieder oder nach 30 s Zuschauer. */
  updateDowned(dt) {
    const s = this.state;
    for (const [pid, p] of Object.entries(s.players)) {
      if (!p.down) continue;
      const r = p.reviver ? s.players[p.reviver] : null;
      const near = r && isActive(r) && r.pose && p.pose
        && Math.hypot(r.pose.p[0] - p.pose.p[0], r.pose.p[2] - p.pose.p[2]) < 2.0
        && Math.abs(r.pose.p[1] - p.pose.p[1]) < 1.2;
      if (near) {
        p.reviveT += dt;
        if (p.reviveT >= REVIVE_TIME) {
          p.down = false;
          p.reviveT = 0;
          p.reviver = null;
          this.emit({ type: 'sound', name: 'revive', pos: p.pose.p });
          this.emit({ type: 'msg', to: pid, text: 'Jemand zieht dich hoch. Weiter!' });
          this.emit({ type: 'revived', pid });
        }
        continue;
      }
      p.reviver = null;
      p.reviveT = Math.max(0, p.reviveT - dt * 2);
      p.downT -= dt;
      if (p.downT <= 0) {
        p.down = false;
        p.dead = true;
        this.emit({ type: 'msg', to: pid, text: 'Zu spät. Du siehst nur noch zu.' });
        this.emit({ type: 'died', pid });
      }
    }
  }

  /** Inventar-Helfer */
  freeSlot(pid, prefer = -1) {
    const inv = this.state.inventories[pid];
    if (!inv) return -1;
    if (prefer >= 0 && !inv[prefer]) return prefer;
    return inv.indexOf(null);
  }
  findType(pid, type) {
    const inv = this.state.inventories[pid] ?? [];
    return inv.findIndex((id) => id && this.state.items[id]?.type === type);
  }
  consume(pid, slot) {
    const s = this.state;
    const id = s.inventories[pid][slot];
    s.inventories[pid][slot] = null;
    delete s.items[id];
  }

  /**
   * Verarbeitet eine Aktion eines Spielers.
   * @returns {{ok:boolean, msg?:string}}
   */
  handle(pid, a) {
    const s = this.state;
    if (!s || s.flags.ended || !s.inventories[pid]) return { ok: false };
    const me = s.players[pid];
    // Gefangene und Zuschauer können nichts mehr tun
    if (!isActive(me) && a.type !== 'stats') return { ok: false };
    // Im Versteck nur verlassen, Batterie wechseln oder ablegen erlaubt
    if (me.hide != null && !['unhide', 'battery', 'stats'].includes(a.type)) return { ok: false, msg: 'Erst das Versteck verlassen.' };
    const f = s.flags;
    const say = (text, ok = false) => ({ ok, msg: text });
    switch (a.type) {
      case 'pickup': {
        const it = s.items[a.itemId];
        if (!it || !itemAccessible(s, it)) return say('Zu spät – jemand war schneller.');
        const slot = this.freeSlot(pid, a.prefer ?? -1);
        if (slot < 0) return say('Dein Inventar ist voll. [Q] legt einen Gegenstand ab.');
        it.holder = pid;
        it.at = null;
        s.inventories[pid][slot] = it.id;
        s.players[pid].pickups++;
        this.emit({ type: 'sound', name: 'pickup', pos: a.pos });
        return { ok: true, msg: `${ITEM_DEFS[it.type].name} aufgehoben.`, slot };
      }
      case 'drop': {
        const id = s.inventories[pid][a.slot];
        if (!id) return { ok: false };
        const it = s.items[id];
        s.inventories[pid][a.slot] = null;
        it.holder = null;
        it.at = { kind: 'floor', pos: [round3(a.pos[0]), this.floorY(a.pos), round3(a.pos[2])], yaw: round3(a.yaw ?? 0) };
        this.emit({ type: 'sound', name: 'drop', pos: a.pos });
        // Fallenlassen schwerer Dinge ist laut
        this.emit({ type: 'noise', pos: a.pos, loud: it.type === 'weight' || it.type === 'crowbar' || it.type === 'boltCutter' ? 0.9 : 0.35 });
        return { ok: true };
      }
      case 'give': {
        const id = s.inventories[pid][a.slot];
        const target = s.inventories[a.to];
        if (!id || !target) return { ok: false };
        const slot = target.indexOf(null);
        if (slot < 0) return say('Das Inventar deines Mitspielers ist voll.');
        s.inventories[pid][a.slot] = null;
        target[slot] = id;
        s.items[id].holder = a.to;
        this.emit({ type: 'msg', to: a.to, text: `Du hast ${ITEM_DEFS[s.items[id].type].name} bekommen.` });
        return { ok: true, msg: `${ITEM_DEFS[s.items[id].type].name} übergeben.` };
      }
      case 'battery': {
        const slot = this.findType(pid, 'battery');
        if (slot < 0) return say('Du hast keine Ersatzbatterie.');
        this.consume(pid, slot);
        s.players[pid].batteriesUsed++;
        this.emit({ type: 'battery', to: pid });
        this.emit({ type: 'sound', name: 'battery', pos: a.pos });
        return { ok: true, msg: 'Batterie gewechselt.' };
      }
      case 'door': {
        const d = s.doors[a.id];
        const def = DOOR_DEFS.find((x) => x.id === a.id);
        if (!d || !def || def.grate || def.front) return { ok: false };
        if (d.locked) {
          const slot = def.keyItem ? this.findType(pid, def.keyItem) : -1;
          if (slot < 0) {
            this.emit({ type: 'sound', name: 'locked', pos: a.pos });
            return say(`${def.name} ist verschlossen.`);
          }
          this.consume(pid, slot);
          d.locked = false;
          this.emit({ type: 'sound', name: 'unlock', pos: a.pos });
          this.emit({ type: 'msg', to: pid, text: `${def.name} aufgeschlossen.` });
        }
        d.open = !d.open;
        this.emit({ type: 'sound', name: d.open ? 'doorOpen' : 'doorClose', pos: a.pos });
        // Schnelles Zuschlagen (beim Rennen) ist laut
        this.emit({ type: 'noise', pos: a.pos, loud: a.running && !d.open ? 1.0 : 0.25 });
        return { ok: true };
      }
      case 'hatch': {
        if (f.hatchBoarded) {
          if (this.findType(pid, 'crowbar') < 0) return say('Die Luke ist mit Brettern zugenagelt. Du brauchst Werkzeug.');
          f.hatchBoarded = false;
          this.emit({ type: 'sound', name: 'boards', pos: this.spots.hatch });
          this.emit({ type: 'noise', pos: this.spots.hatch, loud: 1.1 });
          return say('Mit dem Brecheisen reißt du die Bretter ab.', true);
        }
        f.hatchOpen = !f.hatchOpen;
        this.emit({ type: 'sound', name: 'hatch', pos: this.spots.hatch });
        return { ok: true };
      }
      case 'drawer': {
        const d = s.drawers[a.idx];
        if (!d) return { ok: false };
        d.open = !d.open;
        this.emit({ type: 'sound', name: 'drawer', pos: a.pos });
        if (d.open) {
          const has = Object.values(s.items).some((it) => it.at?.kind === 'drawer' && it.at.idx === a.idx);
          if (!has) return { ok: true, msg: 'Leer.' };
        }
        return { ok: true };
      }
      case 'fusebox': {
        if (f.power) return say('Der Strom läuft. Die Sicherungen brummen leise.');
        let inserted = 0;
        let slot;
        const FUSES_NEEDED = s.fusesNeeded;
        while ((slot = this.findType(pid, 'fuse')) >= 0 && f.fuses < FUSES_NEEDED) {
          this.consume(pid, slot);
          f.fuses++;
          inserted++;
        }
        if (!inserted) return say(`Im Sicherungskasten fehlen ${FUSES_NEEDED - f.fuses} Sicherungen.`);
        this.emit({ type: 'sound', name: 'fuse', pos: v3(this.house.anchors.fuseBox.pos) });
        if (f.fuses >= FUSES_NEEDED) {
          f.power = true;
          this.emit({ type: 'power' });
          this.emit({ type: 'noise', pos: v3(this.house.anchors.fuseBox.pos), loud: 0.8 });
          this.emit({ type: 'msg', text: 'Mit einem Knall springt der Strom an – zumindest teilweise.' });
          return { ok: true };
        }
        return say(`Sicherung eingesetzt (${f.fuses}/${FUSES_NEEDED}).`, true);
      }
      case 'safeCode': {
        if (f.safeOpen) return { ok: true };
        if (!f.power) return say('Das Tastenfeld ist tot. Kein Strom.');
        s.stats.safeAttempts++;
        if (String(a.code) === s.code) {
          f.safeOpen = true;
          this.emit({ type: 'sound', name: 'safeOpen', pos: v3(this.house.anchors.safe.pos) });
          return say('Der Tresor springt auf.', true);
        }
        this.emit({ type: 'sound', name: 'error', pos: v3(this.house.anchors.safe.pos) });
        this.emit({ type: 'noise', pos: v3(this.house.anchors.safe.pos), loud: 0.3 });
        return say('Falscher Code.');
      }
      case 'musicbox': {
        if (f.music === 'playing') return say('Die Spieluhr spielt … sie ist unerträglich laut.');
        if (f.music === 'open') return say('Das Geheimfach ist offen.');
        f.music = 'playing';
        f.musicT = 0;
        this.emit({ type: 'sound', name: 'musicbox', pos: v3(this.house.anchors.musicBox.pos) });
        this.emit({ type: 'noise', pos: v3(this.house.anchors.musicBox.pos), loud: 1.6 });
        return say('Du ziehst die Spieluhr auf. Eine schiefe Melodie erfüllt das Haus …', true);
      }
      case 'lever': {
        if (a.on && !f.leverHolders.includes(pid)) f.leverHolders.push(pid);
        if (!a.on) f.leverHolders = f.leverHolders.filter((h) => h !== pid);
        if (a.on) this.emit({ type: 'sound', name: 'lever', pos: a.pos });
        return { ok: true };
      }
      case 'leverWeight': {
        if (f.leverWeight) return say('Das Gewicht hängt bereits am Hebel.');
        const slot = this.findType(pid, 'weight');
        if (slot < 0) return { ok: false };
        this.consume(pid, slot);
        f.leverWeight = true;
        this.emit({ type: 'sound', name: 'lever', pos: a.pos });
        return say('Du hängst das Gewicht an den Hebel. Er bleibt unten.', true);
      }
      case 'front': {
        if (f.frontBoards) {
          if (this.findType(pid, 'crowbar') < 0) return say('Die Haustür ist von innen mit Brettern vernagelt. Du brauchst ein Brecheisen.');
          f.frontBoards = false;
          this.emit({ type: 'sound', name: 'boards', pos: this.spots.front });
          this.emit({ type: 'noise', pos: this.spots.front, loud: 1.2 });
          return say('Die Bretter sind ab. Dahinter: schwere Ketten.', true);
        }
        if (f.frontChains) {
          if (this.findType(pid, 'boltCutter') < 0) return say('Schwere Ketten sichern die Tür. Du brauchst einen Bolzenschneider.');
          f.frontChains = false;
          this.emit({ type: 'sound', name: 'chains', pos: this.spots.front });
          this.emit({ type: 'noise', pos: this.spots.front, loud: 1.0 });
          return say('Die Ketten fallen klirrend zu Boden.', true);
        }
        if (f.frontLocked) {
          const slot = this.findType(pid, 'frontKey');
          if (slot < 0) return say('Die Tür ist abgeschlossen. Der Haustürschlüssel muss irgendwo im Haus sein.');
          this.consume(pid, slot);
          f.frontLocked = false;
          this.emit({ type: 'sound', name: 'unlock', pos: this.spots.front });
          return say('Das Schloss gibt nach.', true);
        }
        if (!f.frontOpen) {
          f.frontOpen = true;
          s.doors.front.open = true;
          this.emit({ type: 'sound', name: 'doorOpen', pos: this.spots.front });
          return say('Die Haustür schwingt auf. Kalte Nachtluft. LAUF!', true);
        }
        return { ok: true };
      }
      case 'escape': {
        if (!f.frontOpen || s.players[pid].escaped) return { ok: false };
        s.players[pid].escaped = true;
        s.players[pid].escapeTime = s.time;
        this.checkEnd();
        return { ok: true };
      }
      case 'hide': {
        const h = this.house.hides[a.idx];
        if (!h) return { ok: false };
        const taken = Object.entries(s.players).some(([id, p]) => id !== pid && p.hide === a.idx && !p.left);
        if (taken) return say('Hier ist schon jemand.');
        if (me.pose && Math.hypot(me.pose.p[0] - h.exit.x, me.pose.p[2] - h.exit.z) > 2.6) return { ok: false };
        me.hide = a.idx;
        me.hides++;
        this.emit({ type: 'sound', name: h.type === 'wardrobe' ? 'wardrobeOpen' : 'bedCheck', pos: h.inside.toArray() });
        this.emit({ type: 'noise', pos: h.inside.toArray(), loud: 0.2 });
        return { ok: true };
      }
      case 'unhide': {
        if (me.hide == null) return { ok: false };
        const h = this.house.hides[me.hide];
        me.hide = null;
        this.emit({ type: 'sound', name: h.type === 'wardrobe' ? 'wardrobeOpen' : 'bedCheck', pos: h.inside.toArray() });
        this.emit({ type: 'noise', pos: h.inside.toArray(), loud: 0.2 });
        return { ok: true, exit: h.exit.toArray() };
      }
      case 'revive': {
        const t = s.players[a.target];
        if (!t || !t.down) return { ok: false };
        if (a.on) t.reviver = pid;
        else if (t.reviver === pid) t.reviver = null;
        return { ok: true };
      }
      case 'stats': {
        // Client meldet seine zurückgelegte Strecke (nur Statistik)
        if (Number.isFinite(a.distance)) s.players[pid].distance = a.distance;
        return { ok: true };
      }
      default:
        return { ok: false };
    }
  }

  /**
   * Runde endet, sobald niemand mehr im Haus steht: alle entkommen, gefangen
   * oder Zuschauer. Ergebnis „escaped“, wenn mindestens einer entkommen ist.
   */
  checkEnd() {
    const s = this.state;
    if (!s || s.flags.ended) return;
    const present = Object.values(s.players).filter((p) => !p.left);
    if (!present.length || present.some(isActive)) return;
    s.flags.ended = true;
    s.flags.result = present.some((p) => p.escaped) ? 'escaped' : 'caught';
    this.emit({ type: 'end', result: s.flags.result });
  }
}

/**
 * Aktuelles Ziel für die HUD-Notiz (aus Sicht eines Spielers).
 */
export function objectiveFor(state, pid) {
  const f = state.flags;
  const me = state.players[pid];
  if (me?.down) {
    return Object.keys(state.players).length > 1
      ? 'Du liegst am Boden. Nur ein Mitspieler kann dir jetzt noch helfen.'
      : 'Der Hausherr hat dich erwischt.';
  }
  if (me?.dead) return 'Zuschauer – hoffe, dass die anderen es schaffen.';
  if (me?.hide != null) return 'Versteckt. Warte, bis die Schritte verklingen.';
  const count = (type) => Object.values(state.items).filter((i) => i.type === type).length;
  if (!holdsType(state, pid, 'flashlight') && !state.players[pid]?.escaped) {
    const lying = Object.values(state.items).some((i) => i.type === 'flashlight' && !i.holder);
    if (lying) return 'Du hast deine Taschenlampe verloren. Heb eine auf.';
  }
  if (!f.power) {
    if (state.doors.cellar.locked) return 'Der Keller ist verschlossen. Durchsuche Schubladen nach dem Kellerschlüssel.';
    const found = f.fuses + Object.values(state.items).filter((i) => i.type === 'fuse' && i.holder).length;
    return `Finde die Sicherungen (${found}/${state.fusesNeeded}) und setze sie im Keller ein.`;
  }
  if (!f.safeOpen) return 'Strom ist da. Öffne den Tresor im Arbeitszimmer – der Code ist im Haus verteilt.';
  if (f.hatchBoarded) {
    return teamHasType(state, 'crowbar')
      ? `Reiß mit dem Brecheisen die Bretter vor der Dachbodenluke ab (${LAYOUT?.hatchWhere ?? 'oben'}).`
      : 'Nimm das Brecheisen aus dem Tresor.';
  }
  if (f.music === 'idle' && count('frontKey')) return 'Durchsuche den Dachboden.';
  if (f.music === 'playing') return 'Die Spieluhr spielt … halte durch.';
  if (count('frontKey') && !teamHasType(state, 'frontKey') && f.frontLocked) return 'Nimm den Haustürschlüssel aus der Spieluhr.';
  if (f.frontBoards) return 'Reiß die Bretter von der Haustür ab.';
  if (f.frontChains) {
    if (teamHasType(state, 'boltCutter')) return 'Durchtrenne die Ketten an der Haustür.';
    return f.grateEverOpen
      ? 'Hol den Bolzenschneider aus dem Heizungsraum.'
      : 'Die Ketten brauchen einen Bolzenschneider. Das Eisengitter zum Heizungsraum hängt an einem Hebel …';
  }
  if (f.frontLocked) return 'Schließ die Haustür mit dem Haustürschlüssel auf.';
  return 'Die Tür ist offen. Flieh!';
}
