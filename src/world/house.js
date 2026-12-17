/**
 * RAVENHOLLOW – prozedurales Haus.
 *
 * Koordinaten (Meter): x 0..16 (West→Ost), z 0..12 (Straße/Vorderseite → Garten).
 * Ebenen (Fußbodenoberkante): Keller -3, Erdgeschoss 0, Obergeschoss 3, Dachboden 6.
 *
 * Das Haus besteht aus:
 *  - statischer, nach Material verschmolzener Geometrie (StaticBuilder)
 *  - dynamischen Objekten: Türen, Dachbodenluke + Klappleiter
 *  - Metadaten: Räume, Ablageorte (slots), Verstecke (hides), Schubladen, Anker
 *    für Rätsel-Objekte (Uhr, Kalender, Sicherungskasten …) und Lichter.
 */
import * as THREE from 'three';
import { CollisionWorld } from '../engine/physics.js';
import { StaticBuilder } from './builder.js';
import * as P from './props.js';

/** Räume, in denen nach Wiederherstellung des Stroms Licht angeht („teilweise“). */
export const POWERED_ROOMS = ['hall', 'kitchen', 'study', 'cellar', 'boiler', 'upperhall'];

export const LEVELS = { basement: -3, ground: 0, upper: 3, attic: 6 };
const WALL_H = 2.8; // lichte Raumhöhe
const T = 0.2; // Wandstärke

/** Raumliste – auch für KI, Ziele und zufällige Gegenstandsverteilung. */
export const ROOMS = [
  { id: 'living', name: 'Wohnzimmer', level: 0, x0: 0, x1: 6, z0: 0, z1: 7, floor: 'woodFloor' },
  { id: 'study', name: 'Arbeitszimmer', level: 0, x0: 0, x1: 6, z0: 7, z1: 12, floor: 'woodFloor' },
  { id: 'hall', name: 'Flur', level: 0, x0: 6, x1: 10, z0: 0, z1: 12, floor: 'woodFloor' },
  { id: 'dining', name: 'Esszimmer', level: 0, x0: 10, x1: 16, z0: 0, z1: 6, floor: 'woodFloor' },
  { id: 'kitchen', name: 'Küche', level: 0, x0: 10, x1: 16, z0: 6, z1: 12, floor: 'tiles' },
  { id: 'kids', name: 'Kinderzimmer', level: 3, x0: 0, x1: 6, z0: 0, z1: 7, floor: 'woodFloor' },
  { id: 'bedroom', name: 'Schlafzimmer', level: 3, x0: 0, x1: 6, z0: 7, z1: 12, floor: 'woodFloor' },
  { id: 'upperhall', name: 'Flur (OG)', level: 3, x0: 6, x1: 10, z0: 0, z1: 12, floor: 'woodFloor' },
  { id: 'bath', name: 'Bad', level: 3, x0: 10, x1: 16, z0: 0, z1: 5, floor: 'tiles' },
  { id: 'sewing', name: 'Nähzimmer', level: 3, x0: 10, x1: 16, z0: 5, z1: 12, floor: 'woodFloor' },
  { id: 'cellar', name: 'Keller', level: -3, x0: 0, x1: 10, z0: 0, z1: 12, floor: 'concrete' },
  { id: 'pantry', name: 'Vorratsraum', level: -3, x0: 10, x1: 16, z0: 0, z1: 6, floor: 'concrete' },
  { id: 'boiler', name: 'Heizungsraum', level: -3, x0: 10, x1: 16, z0: 6, z1: 12, floor: 'concrete' },
  { id: 'attic', name: 'Dachboden', level: 6, x0: 0, x1: 16, z0: 3.2, z1: 8.8, floor: 'planks' },
];

/** Ebene aus Höhe bestimmen */
export function levelOf(y) {
  if (y < -0.5) return -3;
  if (y < 2.5) return 0;
  if (y < 5.5) return 3;
  return 6;
}

export function roomAt(x, y, z) {
  const lv = levelOf(y);
  for (const r of ROOMS) {
    if (r.level === lv && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  }
  return null;
}

/* Öffnungen in Bodenplatten (Treppen / Luke) */
const HOLES = {
  0: [{ x0: 6, x1: 7.1, z0: 4, z1: 9 }], // Kellertreppe
  3: [{ x0: 8.9, x1: 10, z0: 3, z1: 8 }], // Haupttreppe
  6: [{ x0: 6.3, x1: 7.3, z0: 5.6, z1: 8.0 }], // Dachbodenluke
};

/**
 * Türen. axis = Verlaufsrichtung der Wand ('x' = Wand läuft entlang x bei z = fixed,
 * 'z' = Wand läuft entlang z bei x = fixed). into = Seite, in die die Tür aufschwingt.
 */
export const DOOR_DEFS = [
  { id: 'front', name: 'Haustür', level: 0, axis: 'x', fixed: 0, c: 8, w: 1.1, h: 2.2, into: 1, locked: true, front: true },
  { id: 'living', name: 'Wohnzimmertür', level: 0, axis: 'z', fixed: 6, c: 2, into: -1 },
  { id: 'study', name: 'Arbeitszimmertür', level: 0, axis: 'z', fixed: 6, c: 10.5, into: -1 },
  { id: 'livstudy', name: 'Verbindungstür', level: 0, axis: 'x', fixed: 7, c: 4.5, into: 1 },
  { id: 'dining', name: 'Esszimmertür', level: 0, axis: 'z', fixed: 10, c: 1.5, into: 1 },
  { id: 'kitchen', name: 'Küchentür', level: 0, axis: 'z', fixed: 10, c: 10.5, into: 1 },
  { id: 'dinkit', name: 'Durchgang', level: 0, axis: 'x', fixed: 6, c: 13, into: 1 },
  { id: 'cellar', name: 'Kellertür', level: 0, axis: 'x', fixed: 9, c: 6.55, w: 0.86, into: 1, locked: true, keyItem: 'cellarKey' },
  { id: 'kids', name: 'Kinderzimmertür', level: 3, axis: 'z', fixed: 6, c: 2, into: -1 },
  { id: 'bedroom', name: 'Schlafzimmertür', level: 3, axis: 'z', fixed: 6, c: 10.8, into: -1 },
  { id: 'bath', name: 'Badezimmertür', level: 3, axis: 'z', fixed: 10, c: 1.5, into: 1 },
  { id: 'sewing', name: 'Nähzimmertür', level: 3, axis: 'z', fixed: 10, c: 10.5, into: 1 },
  { id: 'pantry', name: 'Vorratsraumtür', level: -3, axis: 'z', fixed: 10, c: 3, into: 1 },
  { id: 'boiler', name: 'Eisengitter', level: -3, axis: 'z', fixed: 10, c: 9, into: 1, grate: true, locked: true },
];

/** Fenster (Brüstung sill, Höhe h ab Fußboden). */
const WINDOWS = {
  0: { z0: [2, 4.5, 12, 14.5], z12: [3, 8, 14.5], x0: [3.5, 9.5], x16: [3, 9] },
  3: { z0: [2, 4.5, 8, 12.5], z12: [3, 13], x0: [3.5, 9.5], x16: [2.5, 9] },
  [-3]: { z0: [3, 13], z12: [4], x0: [6], x16: [] },
};

/** Innenwände je Ebene: [axis, fixed, from, to, dicke?] */
const INNER_WALLS = {
  0: [['z', 6, 0, 12], ['x', 7, 0, 6], ['z', 10, 0, 12], ['x', 6, 10, 16]],
  3: [['z', 6, 0, 12], ['x', 7, 0, 6], ['z', 10, 0, 12], ['x', 5, 10, 16]],
  [-3]: [['z', 10, 0, 12], ['x', 6, 10, 16]],
};

/** Rechteck minus Loch → bis zu 4 Rechtecke */
function subtract(r, h) {
  if (h.x1 <= r.x0 || h.x0 >= r.x1 || h.z1 <= r.z0 || h.z0 >= r.z1) return [r];
  const out = [];
  if (h.z0 > r.z0) out.push({ x0: r.x0, x1: r.x1, z0: r.z0, z1: h.z0 });
  if (h.z1 < r.z1) out.push({ x0: r.x0, x1: r.x1, z0: h.z1, z1: r.z1 });
  const zz0 = Math.max(r.z0, h.z0), zz1 = Math.min(r.z1, h.z1);
  if (h.x0 > r.x0) out.push({ x0: r.x0, x1: h.x0, z0: zz0, z1: zz1 });
  if (h.x1 < r.x1) out.push({ x0: h.x1, x1: r.x1, z0: zz0, z1: zz1 });
  return out;
}
function subtractAll(rects, holes) {
  let cur = rects;
  for (const h of holes) cur = cur.flatMap((r) => subtract(r, h));
  return cur;
}

/**
 * Baut ein Wandstück mit Öffnungen.
 * openings: [{c, w, sill, h, kind}] entlang der Wandrichtung.
 */
function wall(b, mat, axis, fixed, from, to, y0, height, openings = [], thick = T, collide = true) {
  const segs = [];
  const ops = openings.filter((o) => o.c + o.w / 2 > from && o.c - o.w / 2 < to).sort((a, c) => a.c - c.c);
  let cur = from;
  for (const o of ops) {
    const a = o.c - o.w / 2, e = o.c + o.w / 2;
    if (a > cur) segs.push([cur, a, y0, y0 + height]);
    if (o.sill > 0) segs.push([a, e, y0, y0 + o.sill]);
    if (o.sill + o.h < height) segs.push([a, e, y0 + o.sill + o.h, y0 + height]);
    cur = e;
  }
  if (cur < to) segs.push([cur, to, y0, y0 + height]);
  const t = thick / 2;
  for (const [a, e, ya, yb] of segs) {
    if (axis === 'x') b.box(mat, a, ya, fixed - t, e, yb, fixed + t, collide);
    else b.box(mat, fixed - t, ya, a, fixed + t, yb, e, collide);
  }
}

/** Zierrahmen um eine Öffnung (ohne Kollision). */
function frame(b, axis, fixed, o, y0, thick = T) {
  const t = thick / 2 + 0.025, fw = 0.07;
  const a = o.c - o.w / 2, e = o.c + o.w / 2;
  const top = y0 + o.sill + o.h;
  const boxes = [
    [a - fw, y0 + o.sill, a, top + fw],
    [e, y0 + o.sill, e + fw, top + fw],
    [a - fw, top, e + fw, top + fw],
  ];
  if (o.sill > 0) boxes.push([a - fw, y0 + o.sill - 0.05, e + fw, y0 + o.sill]);
  for (const [p0, ya, p1, yb] of boxes) {
    if (axis === 'x') b.box('darkWood', p0, ya, fixed - t, p1, yb, fixed + t, false);
    else b.box('darkWood', fixed - t, ya, p0, fixed + t, yb, p1, false);
  }
}

/**
 * Hauptfunktion: baut das gesamte Haus.
 * @returns {object} house – siehe Rückgabe unten
 */
export function buildHouse(scene, materials) {
  const world = new CollisionWorld();
  const b = new StaticBuilder(world);
  const group = new THREE.Group();
  group.name = 'house';
  scene.add(group);

  const ctx = { b, slots: [], hides: [], drawers: [], anchors: {}, props: [], room: '' };

  /* ---------- Bodenplatten + Bodenbeläge ---------- */
  for (const lvStr of ['-3', '0', '3', '6']) {
    const lv = Number(lvStr);
    const holes = HOLES[lv] ?? [];
    const slab = subtractAll([{ x0: -0.1, x1: 16.1, z0: -0.1, z1: 12.1 }], holes);
    for (const r of slab) {
      b.box(lv === -3 ? 'concrete' : 'plaster', r.x0, lv - 0.2, r.z0, r.x1, lv - 0.02, r.z1, true);
    }
    // Bodenbelag je Raum
    for (const room of ROOMS.filter((rr) => rr.level === lv)) {
      const rect = lv === 6 ? { x0: 0.1, x1: 15.9, z0: 0.1, z1: 11.9 } : room;
      for (const r of subtractAll([rect], holes)) {
        b.box(room.floor, r.x0, lv - 0.02, r.z0, r.x1, lv, r.z1, true);
      }
    }
  }
  // Fundament unter dem Keller
  b.box('concrete', -0.1, -3.6, -0.1, 16.1, -3.2, 12.1, true);

  /* ---------- Außen- und Innenwände ---------- */
  const doorOpenings = (lv, axis, fixed) => DOOR_DEFS
    .filter((d) => d.level === lv && d.axis === axis && Math.abs(d.fixed - fixed) < 0.01)
    .map((d) => ({ c: d.c, w: d.w ?? 0.9, sill: 0, h: d.h ?? 2.1, kind: 'door' }));

  const windowOps = (lv, key) => (WINDOWS[lv]?.[key] ?? []).map((c) => (
    lv === -3 ? { c, w: 0.8, sill: 2.0, h: 0.5, kind: 'window' }
      : (lv === 3 && key === 'z0' && c === 12.5) ? { c, w: 0.7, sill: 1.4, h: 0.8, kind: 'window' }
        : { c, w: 1.0, sill: 0.9, h: 1.3, kind: 'window' }));

  const windows = []; // für Mondlicht und Blitze
  for (const lv of [-3, 0, 3]) {
    const wallMat = lv === -3 ? 'brick' : 'wallpaper';
    const y0 = lv - 0.2, hgt = WALL_H + 0.2;
    // Außenwände: Öffnungen relativ zu y0 (deshalb sill + 0.2)
    const ext = [
      ['x', 0, -0.1, 16.1, 'z0'], ['x', 12, -0.1, 16.1, 'z12'],
      ['z', 0, 0.1, 11.9, 'x0'], ['z', 16, 0.1, 11.9, 'x16'],
    ];
    for (const [axis, fixed, from, to, key] of ext) {
      const ops = [...windowOps(lv, key), ...doorOpenings(lv, axis, fixed)].map((o) => ({ ...o, sill: o.sill + 0.2 }));
      wall(b, wallMat, axis, fixed, from, to, y0, hgt, ops);
      for (const o of ops) {
        frame(b, axis, fixed, o, y0);
        if (o.kind === 'window') {
          addWindow(b, axis, fixed, o, y0, lv);
          windows.push({ axis, fixed, c: o.c, y: y0 + o.sill + o.h / 2, level: lv });
        }
      }
    }
    // Innenwände
    for (const [axis, fixed, from, to] of INNER_WALLS[lv] ?? []) {
      const ops = doorOpenings(lv, axis, fixed);
      wall(b, wallMat, axis, fixed, from, to, lv, WALL_H, ops);
      for (const o of ops) frame(b, axis, fixed, o, lv);
    }
  }
  // Treppenhaus der Kellertreppe (geht durch Keller und EG)
  wall(b, 'wallpaper', 'z', 7.1, 4, 9, 0, WALL_H, [], 0.15);
  wall(b, 'brick', 'z', 7.1, 4, 9, -3, 2.8, [], 0.15);
  wall(b, 'wallpaper', 'x', 4, 6.1, 7.175, 0, WALL_H, [], 0.15);
  const cellarDoorOps = doorOpenings(0, 'x', 9);
  wall(b, 'wallpaper', 'x', 9, 6.1, 7.175, 0, WALL_H, cellarDoorOps, 0.15);
  frame(b, 'x', 9, cellarDoorOps[0], 0, 0.15);

  /* ---------- Treppen ---------- */
  // Haupttreppe EG → OG (x 8.9..9.9, z 3 → 8)
  const N = 15, run = 5 / N, rise = 3 / N;
  for (let i = 0; i < N; i++) {
    const z0 = 3 + i * run, z1 = z0 + run, top = (i + 1) * rise;
    b.box('darkWood', 8.9, 0, z0, 9.9, top - 0.04, z1, true);
    b.box('woodFloor', 8.9, top - 0.04, z0 - 0.02, 9.9, top, z1, true);
  }
  // Wange + Geländer am Treppenrand im EG
  b.box('darkWood', 8.84, 0, 3, 8.9, 0.15, 8, false);
  // Kellertreppe EG → Keller (x 6.1..7.0, z 9 → 4 abwärts)
  for (let i = 0; i < N; i++) {
    const z1 = 9 - i * run, z0 = z1 - run, top = -(i + 1) * rise;
    b.box('planks', 6.1, -3, z0, 7.025, top, z1, true);
  }
  // Geländer im OG um das Treppenloch
  railing(b, 'z', 8.85, 3, 8, 3);
  railing(b, 'x', 2.95, 8.85, 9.9, 3);

  /* ---------- Dachgeschoss: Kniestöcke, Giebel, Dach ---------- */
  buildRoof(b);

  /* ---------- Möbel ---------- */
  furnish(ctx);

  /* ---------- Außenbereich (nur durch Fensterritzen sichtbar) ---------- */
  b.box('exterior', -40, -0.3, -40, 56, -0.02, -0.1, false);
  b.box('exterior', -40, -0.3, 12.1, 56, -0.02, 52, false);
  b.box('exterior', -40, -0.3, -0.1, -0.1, -0.02, 12.1, false);
  b.box('exterior', 16.1, -0.3, -0.1, 56, -0.02, 12.1, false);
  // Kahle Bäume als Silhouetten
  const trees = [[-6, -5], [-3, -12], [22, -4], [25, 9], [-7, 16], [12, 20], [4, -15], [19, -14]];
  for (const [tx, tz] of trees) {
    b.box('exterior', tx - 0.25, 0, tz - 0.25, tx + 0.25, 9, tz + 0.25, false);
    b.box('exterior', tx - 2, 5, tz - 0.1, tx + 0.1, 5.3, tz + 0.1, false);
    b.box('exterior', tx, 6.5, tz - 1.8, tx + 0.15, 6.7, tz, false);
  }
  // Veranda vor der Haustür
  b.box('planks', 6.5, -0.2, -2.2, 9.5, 0, -0.1, true);

  /* ---------- Lampenfassungen (leuchten erst, wenn der Strom wieder da ist) ---------- */
  const lampSpots = [];
  for (const r of ROOMS) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (r.id === 'attic') continue;
    let lx = cx, lz = cz;
    if (r.id === 'hall' || r.id === 'upperhall') { lx = 8; lz = 1.5; }
    const top = r.level + WALL_H;
    b.box('blackIron', lx - 0.01, top - 0.5, lz - 0.01, lx + 0.01, top, lz + 0.01, false);
    const powered = POWERED_ROOMS.includes(r.id);
    b.box(powered ? 'bulbOn' : 'bulb', lx - 0.06, top - 0.62, lz - 0.06, lx + 0.06, top - 0.5, lz + 0.06, false);
    lampSpots.push({ room: r.id, powered, pos: new THREE.Vector3(lx, top - 0.7, lz) });
  }

  /* ---------- Statische Meshes erzeugen ---------- */
  const staticMeshes = b.build(group, materials);
  P.loadPropModels(group, ctx.props); // optionale GLB-Möbel (PROP_MODELS)

  /* ---------- Türen ---------- */
  const doors = DOOR_DEFS.map((d) => createDoor(d, group, world, materials));

  /* ---------- Dachbodenluke mit Klappleiter ---------- */
  const hatch = createHatch(group, world, materials);

  /* ---------- Mondlicht an ausgewählten Fenstern ---------- */
  const moonLights = [];
  const moonSpots = [
    [3, 1.6, 0.7], [15.3, 1.6, 9], [3.3, 4.6, 0.7], [8, 4.6, 0.7], [4, -1.0, 0.6], [8, 7.4, 6],
  ];
  for (const [x, y, z] of moonSpots) {
    const l = new THREE.PointLight(0x7f9cc8, 2.2, 7, 2);
    l.position.set(x, y, z);
    l.userData.base = l.intensity;
    group.add(l);
    moonLights.push(l);
  }

  // Ablageorten Raum zuordnen
  for (const s of ctx.slots) s.room = roomAt(s.pos.x, s.pos.y + 0.05, s.pos.z)?.id ?? s.room;
  for (const s of ctx.drawers) s.room = roomAt(s.pos.x, s.pos.y, s.pos.z)?.id ?? s.room;
  ctx.hides.forEach((h, i) => {
    h.idx = i;
    h.room = roomAt(h.inside.x, h.inside.y + 0.1, h.inside.z)?.id ?? h.room;
  });

  return {
    group, world, staticMeshes, doors, hatch, windows, moonLights, lampSpots,
    slots: ctx.slots, hides: ctx.hides, drawers: ctx.drawers, anchors: ctx.anchors, props: ctx.props,
    spawnPoints: [
      new THREE.Vector3(2.6, 0, 2.0), new THREE.Vector3(3.6, 0, 1.6),
      new THREE.Vector3(2.6, 0, 5.4), new THREE.Vector3(4.0, 0, 4.8),
    ],
    interactables: [...doors, hatch],
  };
}

/* ---------- Hilfsbauten ---------- */

function railing(b, axis, fixed, from, to, y) {
  const h = 1.0;
  if (axis === 'z') {
    b.box('darkWood', fixed - 0.04, y + h - 0.06, from, fixed + 0.04, y + h, to, false);
    for (let z = from; z <= to + 1e-3; z += 0.25) b.box('darkWood', fixed - 0.02, y, z - 0.02, fixed + 0.02, y + h, z + 0.02, false);
    b.world.addStatic([fixed - 0.05, y, from], [fixed + 0.05, y + h, to]);
  } else {
    b.box('darkWood', from, y + h - 0.06, fixed - 0.04, to, y + h, fixed + 0.04, false);
    for (let x = from; x <= to + 1e-3; x += 0.25) b.box('darkWood', x - 0.02, y, fixed - 0.02, x + 0.02, y + h, fixed + 0.02, false);
    b.world.addStatic([from, y, fixed - 0.05], [to, y + h, fixed + 0.05]);
  }
}

/** Fenster: dunkle Scheibe (Mondhimmel) + innen vernagelte Bretter mit Spalten. */
function addWindow(b, axis, fixed, o, y0, lv) {
  const a = o.c - o.w / 2, e = o.c + o.w / 2;
  const ys = y0 + o.sill, ye = ys + o.h;
  // Außenseite der Wand bestimmen (Fenster sitzt außen)
  const outward = fixed === 0 ? -1 : 1;
  const glassPos = fixed + outward * 0.06;
  const inner = fixed - outward * 0.13;
  if (axis === 'x') {
    b.box('windowGlow', a, ys, glassPos - 0.01, e, ye, glassPos + 0.01, false);
    b.box('darkWood', o.c - 0.02, ys, glassPos - 0.03, o.c + 0.02, ye, glassPos + 0.03, false);
  } else {
    b.box('windowGlow', glassPos - 0.01, ys, a, glassPos + 0.01, ye, e, false);
    b.box('darkWood', glassPos - 0.03, ys, o.c - 0.02, glassPos + 0.03, ye, o.c + 0.02, false);
  }
  // Bretter: horizontale Planken mit Lücken
  const nBoards = lv === -3 ? 1 : 3;
  for (let i = 0; i < nBoards; i++) {
    const yc = ys + (i + 0.5) * (o.h / nBoards) + (i % 2 ? 0.05 : -0.04);
    const bh = Math.min(0.2, o.h / nBoards - 0.08);
    const tilt = (i % 2 ? 1 : -1) * 0.05;
    if (axis === 'x') b.box('planks', a - 0.12, yc - bh / 2 + tilt, inner - 0.025, e + 0.12, yc + bh / 2 + tilt, inner + 0.025, false);
    else b.box('planks', inner - 0.025, yc - bh / 2 + tilt, a - 0.12, inner + 0.025, yc + bh / 2 + tilt, e + 0.12, false);
  }
}

function buildRoof(b) {
  const A = 6;
  // Kniestöcke
  b.box('planks', 0.1, A, 3.1, 15.9, 7.6, 3.2, true);
  b.box('planks', 0.1, A, 8.8, 15.9, 7.6, 8.9, true);
  b.world.addStatic([0, A, 3.0], [16, A + 3.5, 3.2]);
  b.world.addStatic([0, A, 8.8], [16, A + 3.5, 9.0]);
  // Giebel als extrudiertes Dreieck mit Rundfenster-Öffnung (quadratisch angenähert)
  const shape = new THREE.Shape();
  shape.moveTo(-0.1, 0); shape.lineTo(12.1, 0); shape.lineTo(6, 3.05); shape.lineTo(-0.1, 0);
  const hole = new THREE.Path();
  hole.moveTo(5.6, 1.0); hole.lineTo(6.4, 1.0); hole.lineTo(6.4, 1.8); hole.lineTo(5.6, 1.8); hole.lineTo(5.6, 1.0);
  shape.holes.push(hole);
  const gable = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  // Shape liegt in XY (x=z_welt, y=Höhe), Extrusion entlang Z → in Welt-X drehen
  for (const gx of [-0.1, 15.9]) {
    const m = new THREE.Matrix4().makeTranslation(gx, A, 0).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    // nach Drehung zeigt Extrusionsrichtung nach +x, Shape-x nach +z
    const fix = new THREE.Matrix4().makeTranslation(0.2, 0, 0);
    b.geometry('brick', gable, m.premultiply(fix), true);
    b.box('windowGlow', gx + 0.05, A + 1.0, 5.6, gx + 0.15, A + 1.8, 6.4, false);
    b.box('darkWood', gx + 0.02, A + 1.38, 5.6, gx + 0.18, A + 1.42, 6.4, false);
  }
  b.world.addStatic([-0.1, A, 0], [0.1, A + 3.5, 12]);
  b.world.addStatic([15.9, A, 0], [16.1, A + 3.5, 12]);
  // Dachflächen (zwei geneigte Platten) – Unterseite sichtbar im Dachboden
  const slope = Math.atan2(3.0, 6.0);
  const len = Math.hypot(6.6, 3.3);
  const roofGeo = new THREE.BoxGeometry(16.8, 0.15, len);
  for (const side of [-1, 1]) {
    const m = new THREE.Matrix4();
    const cz = side < 0 ? 3.0 - 0.15 : 9.0 + 0.15;
    m.makeRotationX(side < 0 ? -slope : slope);
    m.premultiply(new THREE.Matrix4().makeTranslation(8, A + 1.5 + 0.1, cz));
    b.geometry('planks', roofGeo, m, false);
  }
  // Dachbalken
  for (let x = 1; x < 16; x += 2.5) b.box('darkWood', x - 0.08, A, 5.94, x + 0.08, A + 3.0, 6.06, false);
  b.box('darkWood', 0, A + 2.85, 5.9, 16, A + 3.0, 6.1, false);
}

/* ---------- Türen ---------- */

function createDoor(def, parent, world, materials) {
  if (def.grate) return createGrate(def, parent, world, materials);
  const w = def.w ?? 0.9, h = def.h ?? 2.1;
  const pivot = new THREE.Group();
  const panelMat = def.front ? materials.planks : materials.darkWood;
  const thick = 0.05;
  let geo;
  if (def.axis === 'z') {
    pivot.position.set(def.fixed, def.level, def.c - w / 2);
    geo = new THREE.BoxGeometry(thick, h - 0.02, w - 0.02);
    geo.translate(0, h / 2, w / 2);
  } else {
    pivot.position.set(def.c - w / 2, def.level, def.fixed);
    geo = new THREE.BoxGeometry(w - 0.02, h - 0.02, thick);
    geo.translate(w / 2, h / 2, 0);
  }
  const panel = new THREE.Mesh(geo, panelMat);
  panel.castShadow = panel.receiveShadow = true;
  pivot.add(panel);
  // Türklinke
  const knob = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.12), materials.brass);
  if (def.axis === 'z') knob.position.set(0, 1.0, w - 0.1);
  else knob.position.set(w - 0.1, 1.0, 0);
  pivot.add(knob);
  parent.add(pivot);

  const t = 0.04;
  const collider = def.axis === 'z'
    ? world.addDynamic([def.fixed - t, def.level, def.c - w / 2], [def.fixed + t, def.level + h, def.c + w / 2], 'door')
    : world.addDynamic([def.c - w / 2, def.level, def.fixed - t], [def.c + w / 2, def.level + h, def.fixed + t], 'door');

  // Öffnungswinkel: z-Wand: +90° zeigt nach +x; x-Wand: -90° zeigt nach +z
  const openAngle = (def.axis === 'z' ? 1 : -1) * def.into * THREE.MathUtils.degToRad(100);

  const door = {
    kind: 'door', id: def.id, name: def.name, def, pivot, panel, collider,
    open: false, locked: !!def.locked, angle: 0,
    mesh: panel,
    center: new THREE.Vector3(
      def.axis === 'z' ? def.fixed : def.c, def.level + 1.1, def.axis === 'z' ? def.c : def.fixed),
    /** Text für den Interaktionshinweis */
    label() {
      if (this.locked) return `${this.name} (verschlossen)`;
      return this.open ? `${this.name} schließen` : `${this.name} öffnen`;
    },
    setOpen(v) {
      this.open = v;
      collider.enabled = !v;
    },
    update(dt) {
      const target = this.open ? openAngle : 0;
      const k = 1 - Math.exp(-dt * 7);
      this.angle += (target - this.angle) * k;
      pivot.rotation.y = this.angle;
    },
  };
  panel.userData.interactable = door;
  knob.userData.interactable = door;
  return door;
}

/**
 * Schweres Eisengitter (Heizungsraum) – fährt nach oben, solange der Hebel im
 * Keller gehalten wird oder ein Gewicht daran hängt (2-Spieler-Rätsel).
 */
function createGrate(def, parent, world, materials) {
  const w = def.w ?? 0.9, h = def.h ?? 2.1;
  const g = new THREE.Group();
  g.position.set(def.fixed, def.level, def.c);
  const barGeo = new THREE.BoxGeometry(0.03, h, 0.03);
  for (let i = 0; i < 8; i++) {
    const bar = new THREE.Mesh(barGeo, materials.blackIron);
    bar.position.set(0, h / 2, -w / 2 + 0.06 + i * ((w - 0.12) / 7));
    bar.castShadow = true;
    g.add(bar);
  }
  for (const y of [0.15, 1.05, h - 0.1]) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, w), materials.blackIron);
    cross.position.set(0, y, 0);
    cross.castShadow = true;
    g.add(cross);
  }
  parent.add(g);
  const collider = world.addDynamic([def.fixed - 0.05, def.level, def.c - w / 2], [def.fixed + 0.05, def.level + h, def.c + w / 2], 'door');
  const door = {
    kind: 'door', id: def.id, name: def.name, def, pivot: g, panel: g.children[0], collider,
    open: false, locked: true, angle: 0, mesh: g,
    center: new THREE.Vector3(def.fixed, def.level + 1.1, def.c),
    label() { return 'Eisengitter (bewegt sich nicht)'; },
    setOpen(v) { this.open = v; },
    update(dt) {
      // Langsam hoch, schneller (schwerer) wieder herunter
      const target = this.open ? h - 0.15 : 0;
      const speed = this.open ? 1.1 : 1.6;
      this.angle += Math.sign(target - this.angle) * Math.min(Math.abs(target - this.angle), speed * dt);
      g.position.y = def.level + this.angle;
      // Durchgang nur frei, wenn das Gitter fast ganz oben ist
      collider.enabled = this.angle < 1.75;
    },
  };
  g.traverse((o) => { o.userData.interactable = door; });
  return door;
}

/** Dachbodenluke mit herunterklappbarer Leiter (Treppe x 6.3..7.3, z 8 → 5.6). */
function createHatch(parent, world, materials) {
  const g = new THREE.Group();
  parent.add(g);
  // Lukendeckel – klappt um die Kante bei x = 7.3 nach oben in den Dachboden
  const lidPivot = new THREE.Group();
  lidPivot.position.set(7.3, 5.78, 6.8);
  g.add(lidPivot);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.06, 2.4), materials.planks);
  lid.position.set(-0.5, 0, 0);
  lid.castShadow = lid.receiveShadow = true;
  lidPivot.add(lid);
  const lidCollider = world.addDynamic([6.3, 5.75, 5.6], [7.3, 6.0, 8.0], 'hatch');

  // Klappleiter: einzelne Stufen-Meshes + dynamische Kollisionsboxen
  const ladder = new THREE.Group();
  ladder.visible = false;
  g.add(ladder);
  const steps = [];
  const n = 12, run = 0.2, rise = 0.25;
  const stepGeo = new THREE.BoxGeometry(0.96, 0.05, run);
  for (let i = 0; i < n; i++) {
    const z1 = 8.0 - i * run, z0 = z1 - run, top = 3 + (i + 1) * rise;
    const m = new THREE.Mesh(stepGeo, materials.planks);
    m.position.set(6.8, top - 0.025, (z0 + z1) / 2);
    m.castShadow = m.receiveShadow = true;
    ladder.add(m);
    const c = world.addDynamic([6.3, 3, z0], [7.3, top, z1], 'ladder');
    c.enabled = false;
    steps.push(c);
  }
  // Holme
  const railGeo = new THREE.BoxGeometry(0.06, 0.08, Math.hypot(2.4, 3) + 0.2);
  for (const x of [6.32, 7.28]) {
    const r = new THREE.Mesh(railGeo, materials.darkWood);
    r.position.set(x, 4.5, 6.8);
    r.rotation.x = Math.atan2(3, 2.4);
    ladder.add(r);
  }

  const hatch = {
    kind: 'hatch', id: 'hatch', name: 'Dachbodenluke', mesh: lid, open: false,
    locked: true, // verbarrikadiert: Bretter, Ketten, Schloss (siehe puzzles.js)
    center: new THREE.Vector3(6.8, 5.7, 6.8),
    label() {
      return this.open ? 'Leiter hochklappen' : (this.locked ? 'Dachbodenluke (vernagelt)' : 'Dachbodenluke öffnen');
    },
    setOpen(v) {
      this.open = v;
      lidCollider.enabled = !v;
      ladder.visible = v;
      for (const s of steps) s.enabled = v;
    },
    update(dt) {
      const target = this.open ? -Math.PI / 2 : 0;
      lidPivot.rotation.z += (target - lidPivot.rotation.z) * (1 - Math.exp(-dt * 6));
    },
  };
  lid.userData.interactable = hatch;
  return hatch;
}

/* ---------- Einrichtung ---------- */

function furnish(ctx) {
  const G = 0, U = 3, B = -3, A = 6;
  // --- Erdgeschoss ---
  // Wohnzimmer (Startraum)
  P.sofa(ctx, 1.0, G, 3.5, 1, 2.0);
  P.table(ctx, 2.4, G, 3.5, 1, 1.0, 0.6, 0.45);
  P.chair(ctx, 3.6, G, 5.6, 2);
  P.fireplace(ctx, 2.0, G, 6.55, 2);
  P.grandfatherClock(ctx, 5.7, G, 5.5, 3);
  P.shelf(ctx, 5.72, G, 4.0, 3, 1.2, 1.9);
  P.dresser(ctx, 0.33, G, 6.0, 1);
  // Arbeitszimmer
  P.table(ctx, 2.5, G, 11.3, 2, 1.6, 0.8);
  P.chair(ctx, 2.5, G, 10.5, 0);
  P.shelf(ctx, 0.28, G, 8.2, 1);
  P.shelf(ctx, 0.28, G, 10.8, 1);
  P.dresser(ctx, 5.67, G, 8.9, 3);
  P.wardrobe(ctx, 1.9, G, 7.42, 0); // Versteck im Erdgeschoss
  ctx.anchors.safe = { pos: new THREE.Vector3(5.5, G, 7.55), yaw: Math.PI };
  // Esszimmer
  P.table(ctx, 13, G, 3, 0, 2.0, 1.0);
  P.chair(ctx, 12.4, G, 2.2, 0); P.chair(ctx, 13.6, G, 2.2, 0);
  P.chair(ctx, 12.4, G, 3.8, 2); P.chair(ctx, 13.6, G, 3.8, 2);
  P.dresser(ctx, 15.67, G, 5.0, 3, '', 1.4);
  P.shelf(ctx, 10.3, G, 4.0, 1, 1.2, 1.9, 'darkWood', '', true);
  // Küche
  P.counter(ctx, 12.2, G, 11.6, 2, 2.4);
  P.stove(ctx, 14.0, G, 11.6, 2);
  P.fridge(ctx, 15.55, G, 11.55, 2);
  P.table(ctx, 13.0, G, 8.5, 0, 1.2, 0.8);
  P.chair(ctx, 13.0, G, 7.7, 0);
  P.dresser(ctx, 15.67, G, 7.2, 3, '', 0.9);
  P.wardrobe(ctx, 10.42, G, 6.95, 1); // Besenschrank – Versteck
  ctx.anchors.calendar = { pos: new THREE.Vector3(10.11, 1.5, 8.0), normal: new THREE.Vector3(1, 0, 0) };
  // Flur
  P.coatRack(ctx, 6.4, G, 0.6);
  P.dresser(ctx, 9.67, G, 0.55, 3, '', 0.8);

  // --- Obergeschoss ---
  // Kinderzimmer
  P.bed(ctx, 1.125, U, 5.5, 1, false);
  P.wardrobe(ctx, 5.6, U, 5.6, 3);
  P.toyBox(ctx, 2.5, U, 0.35, 0);
  P.table(ctx, 3.8, U, 3.5, 0, 0.9, 0.6, 0.6);
  P.chair(ctx, 3.8, U, 2.9, 0);
  P.rockingChair(ctx, 1.0, U, 2.0, 1);
  ctx.anchors.drawing = { pos: new THREE.Vector3(3.8, U + 0.61, 3.5) };
  // Schlafzimmer
  P.bed(ctx, 3.0, U, 8.125, 0, true);
  P.dresser(ctx, 1.6, U, 7.33, 0, '', 0.45);
  P.dresser(ctx, 4.4, U, 7.33, 0, '', 0.45);
  P.wardrobe(ctx, 0.4, U, 11.0, 1);
  P.dresser(ctx, 5.67, U, 8.6, 3);
  // Bad
  P.bathtub(ctx, 14.5, U, 4.5, 0);
  P.toilet(ctx, 15.65, U, 1.5, 3);
  P.sink(ctx, 14.0, U, 0.35, 0);
  P.shelf(ctx, 10.3, U, 3.8, 1, 0.8, 1.6);
  // Nähzimmer
  P.shelf(ctx, 12.5, U, 5.28, 0, 1.5);
  P.shelf(ctx, 14.5, U, 5.28, 0, 1.5);
  P.table(ctx, 13.0, U, 9.0, 0, 1.4, 0.8);
  P.chair(ctx, 13.0, U, 8.3, 0);
  P.wardrobe(ctx, 15.6, U, 7.2, 3);
  P.crate(ctx, 11.0, U, 7.0, 0.6);
  P.crate(ctx, 11.0, U, 11.3, 0.5);
  // Flur OG
  P.dresser(ctx, 6.33, U, 0.6, 1, '', 0.8);

  // --- Keller ---
  P.workbench(ctx, 4.0, B, 11.5, 2);
  P.shelf(ctx, 0.28, B, 3.0, 1, 1.2, 1.9, 'planks', '', true);
  P.shelf(ctx, 0.28, B, 5.0, 1, 1.2, 1.9, 'planks', '', true);
  P.crate(ctx, 2.0, B, 1.0, 0.7);
  P.crate(ctx, 2.8, B, 1.3, 0.5);
  P.crate(ctx, 8.6, B, 1.4, 0.6);
  P.sheetCovered(ctx, 4.5, B, 6.0, 1.5, 1.0, 0.8);
  P.sheetCovered(ctx, 2.5, B, 8.5, 1.0, 1.4, 1.0);
  P.wardrobe(ctx, 9.6, B, 10.8, 3);
  ctx.anchors.fuseBox = { pos: new THREE.Vector3(8.0, B + 1.5, 11.88), yaw: Math.PI };
  // Vorratsraum
  P.shelf(ctx, 15.72, B, 2.0, 3, 1.2, 1.9, 'planks', '', true);
  P.shelf(ctx, 15.72, B, 4.0, 3, 1.2, 1.9, 'planks', '', true);
  P.shelf(ctx, 12.5, B, 0.28, 0, 1.2, 1.9, 'planks', '', true);
  P.crate(ctx, 11.0, B, 5.2, 0.6);
  // Heizungsraum
  P.boiler(ctx, 13.5, B, 11.4, 2);
  P.crate(ctx, 11.0, B, 7.0, 0.6);
  P.workbench(ctx, 15.5, B, 8.0, 3);

  // --- Dachboden ---
  P.trunk(ctx, 3.0, A, 4.0, 0);
  P.rockingChair(ctx, 12.0, A, 6.5, 3);
  P.crate(ctx, 14.5, A, 4.2, 0.7);
  P.crate(ctx, 14.6, A, 5.0, 0.5);
  P.sheetCovered(ctx, 10.0, A, 7.8, 1.4, 1.1, 0.8);
  P.table(ctx, 2.0, A, 6.8, 0, 0.7, 0.5, 0.7);
  ctx.anchors.musicBox = { pos: new THREE.Vector3(2.0, A + 0.7, 6.8) };
  P.crate(ctx, 5.0, A, 4.0, 0.6);
}
