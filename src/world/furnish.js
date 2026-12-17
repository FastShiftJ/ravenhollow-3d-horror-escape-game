/**
 * Automatische Einrichtung für generierte Häuser.
 *
 * Jeder Raum bekommt ein Möbel-Set (KITS) passend zu seinem Typ. Die Möbel
 * werden deterministisch (Seed = Haus + Raum) an die Wände gestellt:
 *  - nie vor Türen oder in deren Schwenkbereich
 *  - hohe Möbel nie vor Fenster
 *  - mit Freiraum davor (Schranktüren, Schubladen, Ausstieg aus Verstecken)
 *  - nie auf Treppen, Luke oder deren Zugänge (def.reserved)
 * Tische mit Stühlen stehen frei im Raum mit einem Gang rundherum.
 *
 * Pflicht-Objekte (Standuhr, Tresor, Kalender, Kinderzeichnung, Spieluhr,
 * Heizkessel) werden zuerst gesetzt und notfalls mit gelockerten Regeln.
 */
import * as THREE from 'three';
import * as P from './props.js';
import { createRng } from '../util/rng.js';

const FACE = 0.1; // halbe Wandstärke: Abstand Raumgrenze → Wandoberfläche

/* ---------- Möbel-Vorlagen: Breite entlang der Wand, Tiefe hinten/vorne, Höhe ---------- */
// clear.front: Freiraum vor dem Möbel, clear.right: Freiraum rechts (lokal +x, z. B. Ausstieg Bett)
const T = {
  wardrobe: { w: 1.2, back: 0.3, front: 0.3, h: 2.1, clear: { front: 0.9 }, fn: (c, x, y, z, r) => P.wardrobe(c, x, y, z, r) },
  bed: { w: 1.0, back: 1.025, front: 1.025, h: 0.7, clear: { right: 0.9, front: 0.25 }, fn: (c, x, y, z, r) => P.bed(c, x, y, z, r, false) },
  bedDouble: { w: 1.6, back: 1.025, front: 1.025, h: 0.7, clear: { right: 0.9, front: 0.3 }, fn: (c, x, y, z, r) => P.bed(c, x, y, z, r, true) },
  dresser: { w: 1.0, back: 0.225, front: 0.225, h: 0.9, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.dresser(c, x, y, z, r) },
  dresserWide: { w: 1.4, back: 0.225, front: 0.225, h: 0.9, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.dresser(c, x, y, z, r, '', 1.4) },
  dresserSmall: { w: 0.8, back: 0.225, front: 0.225, h: 0.9, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.dresser(c, x, y, z, r, '', 0.8) },
  shelf: { w: 1.2, back: 0.175, front: 0.175, h: 1.9, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.shelf(c, x, y, z, r) },
  shelfSmall: { w: 0.8, back: 0.175, front: 0.175, h: 1.6, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.shelf(c, x, y, z, r, 0.8, 1.6) },
  shelfJars: { w: 1.2, back: 0.175, front: 0.175, h: 1.9, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.shelf(c, x, y, z, r, 1.2, 1.9, 'planks', '', true) },
  fireplace: { w: 2.1, back: 0.38, front: 0.6, h: 1.3, clear: { front: 0.4 }, fn: (c, x, y, z, r) => P.fireplace(c, x, y, z, r) },
  clock: { w: 0.56, back: 0.2, front: 0.2, h: 2.15, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.grandfatherClock(c, x, y, z, r) },
  counter: { w: 2.4, back: 0.3, front: 0.33, h: 0.92, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.counter(c, x, y, z, r, 2.4) },
  stove: { w: 0.7, back: 0.3, front: 0.3, h: 0.92, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.stove(c, x, y, z, r) },
  fridge: { w: 0.7, back: 0.33, front: 0.33, h: 1.75, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.fridge(c, x, y, z, r) },
  bathtub: { w: 1.7, back: 0.38, front: 0.38, h: 0.6, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.bathtub(c, x, y, z, r) },
  toilet: { w: 0.44, back: 0.25, front: 0.32, h: 0.8, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.toilet(c, x, y, z, r) },
  sink: { w: 0.6, back: 0.25, front: 0.2, h: 0.9, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.sink(c, x, y, z, r) },
  boiler: { w: 1.2, back: 0.5, front: 0.5, h: 1.8, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.boiler(c, x, y, z, r) },
  workbench: { w: 2.0, back: 0.37, front: 0.35, h: 0.92, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.workbench(c, x, y, z, r) },
  trunk: { w: 1.04, back: 0.32, front: 0.32, h: 0.5, clear: { front: 0.6 }, fn: (c, x, y, z, r) => P.trunk(c, x, y, z, r) },
  rocking: { w: 0.5, back: 0.4, front: 0.4, h: 1.0, clear: { front: 0.3 }, fn: (c, x, y, z, r) => P.rockingChair(c, x, y, z, r) },
  toyBox: { w: 0.8, back: 0.25, front: 0.25, h: 0.45, clear: { front: 0.5 }, fn: (c, x, y, z, r) => P.toyBox(c, x, y, z, r) },
  sofa: { w: 2.0, back: 0.45, front: 0.45, h: 0.9, clear: { front: 0.7 }, fn: (c, x, y, z, r) => P.sofa(c, x, y, z, r, 2.0) },
  chair: { w: 0.44, back: 0.22, front: 0.22, h: 1.0, clear: { front: 0.4 }, fn: (c, x, y, z, r) => P.chair(c, x, y, z, r) },
  crate: { w: 0.6, back: 0.3, front: 0.3, h: 0.6, clear: { front: 0.5 }, fn: (c, x, y, z) => P.crate(c, x, y, z, 0.6) },
  crateBig: { w: 0.7, back: 0.35, front: 0.35, h: 0.7, clear: { front: 0.5 }, fn: (c, x, y, z) => P.crate(c, x, y, z, 0.7) },
  coatRack: { w: 0.3, back: 0.15, front: 0.15, h: 1.8, clear: { front: 0.3 }, fn: (c, x, y, z) => P.coatRack(c, x, y, z) },
  // Abgedeckte Möbel (Klavier, Statuen, Kommoden): Laken-Quader, achsenparallel
  sheet: { w: 1.4, back: 0.4, front: 0.4, h: 1.0, clear: { front: 0.5 }, sheet: true },
  sheetTall: { w: 0.8, back: 0.4, front: 0.4, h: 1.8, clear: { front: 0.5 }, sheet: true },
  piano: { w: 1.5, back: 0.4, front: 0.4, h: 1.25, clear: { front: 0.7 }, sheet: true },
  // Schreibtisch mit Stuhl davor
  desk: { w: 1.6, back: 0.4, front: 0.4, h: 0.76, clear: { front: 1.1 }, desk: { w: 1.6, d: 0.8, h: 0.76 } },
  // Kindertisch mit Stuhl – darauf liegt die Kinderzeichnung
  kidsDesk: { w: 0.9, back: 0.3, front: 0.3, h: 0.6, clear: { front: 1.0 }, desk: { w: 0.9, d: 0.6, h: 0.6 }, anchor: 'drawing' },
  // Beistelltisch für die Spieluhr (Dachboden)
  musicTable: { w: 0.7, back: 0.25, front: 0.25, h: 0.7, clear: { front: 0.8 }, table: { w: 0.7, d: 0.5, h: 0.7 }, anchor: 'musicBox' },
  // Tresor (Anker für fixtures.js) und Wandkalender (hängt an der Wand)
  safe: { w: 0.66, back: 0.3, front: 0.3, h: 0.8, clear: { front: 1.0 }, anchor: 'safe' },
  calendar: { w: 0.6, back: 0, front: 0.02, h: 2.0, wallOnly: true, anchor: 'calendar' },
};

/* ---------- Tische frei im Raum ---------- */
const CENTER = {
  coffee: { w: 1.0, d: 0.6, h: 0.45, chairs: 0 },
  kitchenTable: { w: 1.2, d: 0.8, h: 0.76, chairs: 2 },
  dining: { w: 2.0, d: 1.0, h: 0.76, chairs: 4 },
  bigDining: { w: 2.6, d: 1.1, h: 0.76, chairs: 6 },
  work: { w: 1.4, d: 0.8, h: 0.76, chairs: 1 },
  read: { w: 1.6, d: 0.9, h: 0.76, chairs: 2 },
  small: { w: 0.9, d: 0.6, h: 0.6, chairs: 1 },
  billiard: { w: 2.4, d: 1.3, h: 0.85, chairs: 0, sheet: true },
};

/**
 * Möbel-Sets je Raumtyp. Einträge: 'name' (Wandmöbel), '!name' (Pflicht),
 * '@name' (Tisch in der Raummitte). Große Räume bekommen mehr davon.
 */
const KITS = {
  living: (big) => ['!clock', 'fireplace', 'sofa', '@coffee', 'shelf', 'dresser', 'chair', 'rocking', ...(big ? ['shelf', 'dresserWide', 'chair', 'sheetTall'] : [])],
  study: (big) => ['!safe', 'desk', 'shelf', 'shelf', 'dresser', 'wardrobe', ...(big ? ['shelf', 'chair'] : [])],
  kitchen: (big) => ['!calendar', 'counter', 'stove', 'fridge', '@kitchenTable', 'dresserSmall', 'wardrobe', ...(big ? ['shelfJars', 'counter'] : [])],
  dining: (big) => [big ? '@bigDining' : '@dining', 'dresserWide', 'shelfJars', 'chair', ...(big ? ['dresser', 'wardrobe'] : [])],
  kids: () => ['bed', '!kidsDesk', 'wardrobe', 'toyBox', 'rocking'],
  nursery: () => ['bed', 'toyBox', 'rocking', 'wardrobe', 'dresserSmall'],
  bedroom: (big) => ['bedDouble', 'wardrobe', 'dresser', 'dresserSmall', ...(big ? ['wardrobe', 'chair'] : [])],
  guest: () => ['bed', 'wardrobe', 'dresser', 'chair'],
  bath: () => ['bathtub', 'toilet', 'sink', 'shelfSmall'],
  sewing: (big) => ['shelf', 'shelf', '@work', 'wardrobe', 'crate', 'crate', ...(big ? ['sheet'] : [])],
  library: (big) => ['shelf', 'shelf', 'shelf', 'shelf', '@read', 'dresser', 'shelf', 'shelf', ...(big ? ['shelf', 'wardrobe', 'chair'] : [])],
  salon: (big) => ['sofa', '@coffee', 'piano', 'shelf', 'chair', 'chair', 'dresser', ...(big ? ['sheetTall', 'wardrobe'] : [])],
  billiard: () => ['@billiard', 'shelf', 'chair', 'chair', 'dresser', 'wardrobe'],
  scullery: () => ['counter', 'shelfJars', 'sink', 'wardrobe', 'crate'],
  laundry: () => ['shelfJars', 'sink', 'crate', 'crate', 'wardrobe', 'sheet'],
  playroom: () => ['toyBox', 'toyBox', 'rocking', '@small', 'shelf', 'wardrobe'],
  dressing: () => ['wardrobe', 'wardrobe', 'dresser', 'dresser', 'chair'],
  servant: () => ['bed', 'dresserSmall', 'crate', 'wardrobe'],
  storage: (big) => ['shelfJars', 'shelf', 'crate', 'crateBig', 'sheet', 'sheetTall', 'wardrobe', ...(big ? ['crate', 'sheet', 'shelfJars'] : [])],
  gallery: (big) => ['sheetTall', 'sheetTall', 'chair', 'dresser', 'sheet', 'wardrobe', ...(big ? ['sheetTall', 'chair'] : [])],
  hall: () => ['dresserSmall', 'coatRack', 'chair'],
  cellar: (big) => ['workbench', 'shelfJars', 'shelfJars', 'crate', 'crateBig', 'crate', 'sheet', 'sheetTall', 'wardrobe',
    ...(big ? ['shelfJars', 'crate', 'crateBig', 'sheet', 'wardrobe', 'shelfJars'] : [])],
  pantry: (big) => ['shelfJars', 'shelfJars', 'shelfJars', 'crate', ...(big ? ['shelfJars', 'crateBig'] : [])],
  boiler: () => ['!boiler', '!workbench', 'crate', 'shelfJars'],
  attic: (big) => ['!musicTable', 'trunk', 'rocking', 'crateBig', 'crate', 'sheet', 'crate', 'trunk', ...(big ? ['sheet', 'crateBig', 'trunk', 'crate'] : [])],
};

/**
 * Füllmöbel: große Räume bekommen je angefangene ~11 m² über 24 m² ein weiteres
 * Stück aus dieser Liste (reihum), damit sie nicht leer wirken.
 */
const FILLER = {
  living: ['chair', 'shelf', 'sheetTall', 'dresserSmall', 'rocking', 'sheet'],
  study: ['shelf', 'chair', 'crate', 'dresserSmall'],
  kitchen: ['shelfJars', 'crate', 'dresserSmall'],
  dining: ['chair', 'shelfJars', 'dresserSmall', 'sheetTall'],
  bedroom: ['chair', 'dresserSmall', 'sheet', 'trunk'],
  guest: ['dresserSmall', 'trunk', 'chair'],
  library: ['shelf', 'shelf', 'chair', 'sheetTall'],
  salon: ['chair', 'sheetTall', 'dresserSmall', 'sheet', 'rocking'],
  billiard: ['chair', 'shelf', 'sheetTall'],
  gallery: ['sheetTall', 'sheet', 'chair', 'sheetTall'],
  storage: ['crate', 'sheet', 'crateBig', 'shelfJars', 'sheetTall'],
  servant: ['crate', 'trunk'],
  sewing: ['crate', 'sheet', 'shelf'],
  playroom: ['toyBox', 'rocking', 'sheet'],
  laundry: ['crate', 'shelfJars', 'sheet'],
  cellar: ['crate', 'crateBig', 'sheet', 'shelfJars', 'sheetTall', 'crate', 'trunk'],
  pantry: ['shelfJars', 'crate'],
  boiler: ['crate', 'crateBig'],
  attic: ['crate', 'sheet', 'trunk', 'crateBig', 'sheetTall', 'rocking'],
};

/* ---------- Geometrie-Helfer ---------- */
const overlap = (a, b, m = 0) => a.x0 < b.x1 - m && a.x1 > b.x0 + m && a.z0 < b.z1 - m && a.z1 > b.z0 + m;
const inside = (a, r) => a.x0 >= r.x0 - 1e-3 && a.x1 <= r.x1 + 1e-3 && a.z0 >= r.z0 - 1e-3 && a.z1 <= r.z1 + 1e-3;

/** Lokales Rechteck (Möbelkoordinaten, +z = vorne) → Welt-AABB, wie placer() in builder.js */
function localToWorld(ox, oz, rot, lx0, lx1, lz0, lz1) {
  const tf = (lx, lz) => {
    switch (rot) {
      case 0: return [ox + lx, oz + lz];
      case 1: return [ox + lz, oz - lx];
      case 2: return [ox - lx, oz - lz];
      default: return [ox - lz, oz + lx];
    }
  };
  const [ax, az] = tf(lx0, lz0), [bx, bz] = tf(lx1, lz1);
  return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
}

/**
 * Raum-Einrichter: kennt die Wände eines Raums, Türen, Fenster und belegte Flächen.
 */
class RoomPlacer {
  constructor(ctx, def, room) {
    this.ctx = ctx;
    this.def = def;
    this.room = room;
    this.y = room.level;
    this.rng = createRng(`${def.id}:${room.id}`);
    // Innenfläche (Wandoberflächen)
    const inner = { x0: room.x0 + FACE, x1: room.x1 - FACE, z0: room.z0 + FACE, z1: room.z1 - FACE };
    this.inner = inner;
    this.bodies = []; // belegte Grundflächen (auch Treppen, Türschwenkbereiche)
    this.doorLines = []; // Türblätter: auch Freiräume (z. B. Ausstieg aus dem Schrank) dürfen dort nicht liegen
    this.full = []; // Grundflächen inkl. Freiraum
    this.bodiesOnly = []; // Grundflächen der Möbel selbst
    this.wallBans = { N: [], S: [], W: [], E: [] }; // [a, b, nurHoch]
    // Seiten: N (z0, Blick +z, rot 0) · S (z1, rot 2) · W (x0, rot 1) · E (x1, rot 3)
    this.sides = {
      N: { rot: 0, along: 'x', a: inner.x0, b: inner.x1, line: room.z0 },
      S: { rot: 2, along: 'x', a: inner.x0, b: inner.x1, line: room.z1 },
      W: { rot: 1, along: 'z', a: inner.z0, b: inner.z1, line: room.x0 },
      E: { rot: 3, along: 'z', a: inner.z0, b: inner.z1, line: room.x1 },
    };
    this.collectObstacles();
  }

  sideOfLine(axis, fixed) {
    const r = this.room;
    if (axis === 'x') return Math.abs(fixed - r.z0) < 0.02 ? 'N' : Math.abs(fixed - r.z1) < 0.02 ? 'S' : null;
    return Math.abs(fixed - r.x0) < 0.02 ? 'W' : Math.abs(fixed - r.x1) < 0.02 ? 'E' : null;
  }

  collectObstacles() {
    const r = this.room, def = this.def, lv = r.level;
    // Türen: Durchgang + Schwenkbereich auf beiden Seiten freihalten
    for (const d of def.doors) {
      if (d.level !== lv) continue;
      const side = this.sideOfLine(d.axis, d.fixed);
      const w = d.w ?? 0.9;
      const a = d.c - w / 2 - 0.25, b = d.c + w / 2 + 0.25;
      const depth = 1.15;
      this.bodies.push(d.axis === 'x'
        ? { x0: a, x1: b, z0: d.fixed - depth, z1: d.fixed + depth }
        : { x0: d.fixed - depth, x1: d.fixed + depth, z0: a, z1: b });
      if (side) this.wallBans[side].push([a, b, false]);
      // Türblatt im geschlossenen und geöffneten Zustand
      this.doorLines.push(d.axis === 'x'
        ? { x0: a, x1: b, z0: d.fixed - w - 0.2, z1: d.fixed + w + 0.2 }
        : { x0: d.fixed - w - 0.2, x1: d.fixed + w + 0.2, z0: a, z1: b });
    }
    // Fenster: hohe Möbel nicht davor
    const keyToLine = { z0: ['x', 0], zD: ['x', def.D], x0: ['z', 0], xW: ['z', def.W] };
    for (const [key, list] of Object.entries(def.windows[lv] ?? {})) {
      const [axis, fixed] = keyToLine[key];
      const side = this.sideOfLine(axis, fixed);
      if (!side) continue;
      for (const wdef of list) {
        const c = typeof wdef === 'number' ? wdef : wdef.c;
        const w = (typeof wdef === 'number' ? (lv === -3 ? 0.8 : 1.0) : wdef.w) + 0.3;
        this.wallBans[side].push([c - w / 2, c + w / 2, true]);
      }
    }
    // Treppen, Luke, Zugänge
    for (const rr of def.reserved[lv] ?? []) this.bodies.push(rr);
  }

  /** Grundfläche eines Wandmöbels an Seite s, Mitte u entlang der Wand */
  wallPlacement(t, s, u) {
    const sd = this.sides[s];
    const off = FACE + t.back;
    let ox, oz;
    if (s === 'N') { ox = u; oz = sd.line + off; }
    else if (s === 'S') { ox = u; oz = sd.line - off; }
    else if (s === 'W') { ox = sd.line + off; oz = u; }
    else { ox = sd.line - off; oz = u; }
    const body = localToWorld(ox, oz, sd.rot, -t.w / 2, t.w / 2, -t.back, t.front);
    const c = t.clear ?? {};
    const full = localToWorld(ox, oz, sd.rot, -t.w / 2, t.w / 2 + (c.right ?? 0), -t.back, t.front + (c.front ?? 0));
    return { ox, oz, rot: sd.rot, body, full };
  }

  fits(pl, t, s, u, relaxed) {
    const { body, full } = pl;
    if (!inside(body, this.inner) || !inside(full, this.inner)) return false;
    const a = u - t.w / 2, b = u + t.w / 2;
    for (const [p, q, tallOnly] of this.wallBans[s]) {
      if (a < q && b > p && (!tallOnly || (t.h > 0.95 && !relaxed) || t.wallOnly)) return false;
    }
    if (t.wallOnly) return true; // Wandkalender braucht nur freie Wand
    if (t.clear && !relaxed) for (const o of this.doorLines) if (overlap(full, o, 0.01)) return false;
    for (const o of this.bodies) if (overlap(body, o, 0.01)) return false;
    for (const o of this.full) if (overlap(body, o, 0.01)) return false;
    if (!relaxed) for (const o of this.bodiesOnly ?? []) if (overlap(full, o, 0.01)) return false;
    return true;
  }

  /** Wandmöbel platzieren. relaxed: Fensterregel aufheben (für Pflicht-Objekte) */
  placeWall(name, relaxed = false) {
    const t = T[name];
    const sides = this.rng.shuffle(['N', 'S', 'W', 'E']);
    for (const s of sides) {
      const sd = this.sides[s];
      const span = sd.b - sd.a - t.w;
      if (span < 0) continue;
      const steps = Math.floor(span / 0.2);
      const order = this.rng.shuffle(Array.from({ length: steps + 1 }, (_, i) => i));
      for (const i of order) {
        const u = sd.a + t.w / 2 + i * 0.2;
        const pl = this.wallPlacement(t, s, u);
        if (!this.fits(pl, t, s, u, relaxed)) continue;
        this.commit(name, t, pl, s, u);
        return true;
      }
    }
    return false;
  }

  commit(name, t, pl, s, u) {
    const ctx = this.ctx, y = this.y;
    const { ox, oz, rot } = pl;
    if (t.wallOnly) {
      this.wallBans[s].push([u - t.w / 2, u + t.w / 2, true]);
      const n = { N: [0, 1], S: [0, -1], W: [1, 0], E: [-1, 0] }[s];
      const sd = this.sides[s];
      const base = sd.line + (s === 'N' || s === 'W' ? 1 : -1) * (FACE + 0.01);
      const pos = sd.along === 'x' ? new THREE.Vector3(u, y + 1.5, base) : new THREE.Vector3(base, y + 1.5, u);
      ctx.anchors[t.anchor] = { pos, normal: new THREE.Vector3(n[0], 0, n[1]) };
      return;
    }
    this.full.push(pl.full);
    (this.bodiesOnly ??= []).push(pl.body);
    if (t.fn) t.fn(ctx, ox, y, oz, rot);
    else if (t.sheet) {
      const odd = rot % 2 === 1;
      P.sheetCovered(ctx, ox, y, oz, odd ? t.back + t.front : t.w, t.h, odd ? t.w : t.back + t.front);
    } else if (t.desk) {
      const dk = t.desk;
      P.table(ctx, ox, y, oz, rot, dk.w, dk.d, dk.h);
      const fwd = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot];
      P.chair(ctx, ox + fwd[0] * (dk.d / 2 + 0.38), y, oz + fwd[1] * (dk.d / 2 + 0.38), rot + 2);
      if (t.anchor) ctx.anchors[t.anchor] = { pos: new THREE.Vector3(ox, y + dk.h + 0.01, oz) };
    } else if (t.table) {
      const tb = t.table;
      P.table(ctx, ox, y, oz, rot, tb.w, tb.d, tb.h);
      if (t.anchor) ctx.anchors[t.anchor] = { pos: new THREE.Vector3(ox, y + tb.h, oz) };
    } else if (t.anchor === 'safe') {
      ctx.anchors.safe = { pos: new THREE.Vector3(ox, y, oz), yaw: rot * Math.PI / 2 };
    }
  }

  /**
   * Tragende Ziegelpfeiler in großen Kellerräumen (Raster ca. 4,5 m),
   * nur dort, wo nichts anderes steht und Wege frei bleiben.
   */
  placePillars() {
    const r = this.inner, s = 0.45, gap = 0.9;
    const nx = Math.floor((r.x1 - r.x0) / 4.5), nz = Math.floor((r.z1 - r.z0) / 4.5);
    for (let i = 1; i < nx; i++) {
      for (let j = 1; j < nz; j++) {
        const cx = r.x0 + (r.x1 - r.x0) * i / nx, cz = r.z0 + (r.z1 - r.z0) * j / nz;
        const body = { x0: cx - s / 2, x1: cx + s / 2, z0: cz - s / 2, z1: cz + s / 2 };
        const full = { x0: body.x0 - gap, x1: body.x1 + gap, z0: body.z0 - gap, z1: body.z1 + gap };
        if ([...this.bodies, ...this.full, ...(this.bodiesOnly ?? [])].some((o) => overlap(full, o, 0.01))) continue;
        this.ctx.b.box('brick', body.x0, this.y, body.z0, body.x1, this.y + 2.82, body.z1, true);
        this.bodiesOnly.push(body);
        this.full.push(full);
      }
    }
  }

  /** Tisch frei im Raum (mit Stühlen und Gang rundherum) */
  placeCenter(name) {
    const c = CENTER[name];
    const r = this.inner;
    const rw = r.x1 - r.x0, rd = r.z1 - r.z0;
    // Lange Seite des Tisches entlang der längeren Raumseite
    const alongX = rw >= rd;
    const tw = alongX ? c.w : c.d, td = alongX ? c.d : c.w;
    const chairPad = c.chairs ? 0.75 : 0.25;
    const bodyW = tw + (alongX ? 0.3 : chairPad * 2), bodyD = td + (alongX ? chairPad * 2 : 0.3);
    const gap = 0.85;
    const cx0 = (r.x0 + r.x1) / 2, cz0 = (r.z0 + r.z1) / 2;
    const cands = [];
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) cands.push([cx0 + i * 0.25, cz0 + j * 0.25, i * i + j * j]);
    cands.sort((a, b) => a[2] - b[2] + (this.rng.next() - 0.5) * 3);
    for (const [cx, cz] of cands) {
      const body = { x0: cx - bodyW / 2, x1: cx + bodyW / 2, z0: cz - bodyD / 2, z1: cz + bodyD / 2 };
      const full = { x0: body.x0 - gap, x1: body.x1 + gap, z0: body.z0 - gap, z1: body.z1 + gap };
      if (!inside(full, r)) continue;
      if (this.bodies.some((o) => overlap(full, o, 0.01))) continue;
      if (this.full.some((o) => overlap(body, o, 0.01))) continue;
      if ((this.bodiesOnly ?? []).some((o) => overlap(full, o, 0.01))) continue;
      this.full.push(full);
      (this.bodiesOnly ??= []).push(body);
      const ctx = this.ctx, y = this.y;
      if (c.sheet) {
        P.sheetCovered(ctx, cx, y, cz, tw, c.h, td);
        return true;
      }
      P.table(ctx, cx, y, cz, alongX ? 0 : 1, c.w, c.d, c.h);
      // Stühle an den langen Seiten (rot zeigt zum Tisch)
      const n = c.chairs;
      const perSide = Math.ceil(n / 2);
      for (let k = 0; k < n; k++) {
        const sideSign = k % 2 === 0 ? -1 : 1;
        const idx = Math.floor(k / 2);
        const t = perSide > 1 ? (idx / (perSide - 1) - 0.5) * (c.w - 0.6) : 0;
        const off = (alongX ? td : tw) / 2 + 0.38;
        if (alongX) P.chair(ctx, cx + t, y, cz + sideSign * off, sideSign < 0 ? 0 : 2);
        else P.chair(ctx, cx + sideSign * off, y, cz + t, sideSign < 0 ? 1 : 3);
      }
      return true;
    }
    return false;
  }
}

/**
 * Richtet alle Räume eines generierten Hauses ein.
 * @param {object} ctx  Bau-Kontext aus house.js (b, slots, hides, drawers, anchors, props)
 * @param {object} def  aufgelöste Hausdefinition
 */
export function autoFurnish(ctx, def) {
  const report = [];
  for (const room of def.rooms) {
    const kit = KITS[room.kit] ?? KITS.storage;
    const area = (room.x1 - room.x0) * (room.z1 - room.z0);
    const big = area > (room.kit === 'cellar' ? 80 : 34);
    const rp = new RoomPlacer(ctx, def, room);
    ctx.room = room.id;
    const list = kit(big);
    const fill = FILLER[room.kit] ?? [];
    const extra = fill.length ? Math.max(0, Math.ceil((area - 24) / 11)) : 0;
    for (let i = 0; i < extra; i++) list.push(fill[i % fill.length]);
    // Pflicht-Objekte zuerst, dann Tische in der Mitte, dann der Rest
    const ordered = [
      ...list.filter((n) => n.startsWith('!')),
      ...list.filter((n) => n.startsWith('@')),
      ...list.filter((n) => !n.startsWith('!') && !n.startsWith('@')),
    ];
    for (const entry of ordered) {
      const must = entry.startsWith('!');
      const name = entry.replace(/^[!@]/, '');
      let ok = entry.startsWith('@') ? rp.placeCenter(name) : rp.placeWall(name);
      if (!ok && must) ok = rp.placeWall(name, true);
      if (!ok && must) report.push(`${room.id}: ${name}`);
    }
    if (room.kit === 'cellar' && area > 80) rp.placePillars();
  }
  ctx.room = '';
  if (report.length) console.warn('[furnish] Pflicht-Objekte ohne Platz:', report.join(', '));
  return report;
}
