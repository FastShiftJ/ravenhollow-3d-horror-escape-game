/**
 * RAVENHOLLOW – prozedurale Häuser.
 *
 * Koordinaten (Meter): x 0..W (West→Ost), z 0..D (Straße/Vorderseite → Garten).
 * Ebenen (Fußbodenoberkante) alle 3 m: Keller -3, Erdgeschoss 0, Obergeschosse 3/6,
 * darüber der Dachboden. Welche Häuser es gibt und wie sie aufgeteilt sind,
 * steht in layouts.js – dieses Modul baut daraus:
 *  - statische, nach Material verschmolzene Geometrie (StaticBuilder)
 *  - dynamische Objekte: Türen, Dachbodenluke + Klappleiter
 *  - Metadaten: Räume, Ablageorte (slots), Verstecke (hides), Schubladen, Anker
 *    für Rätsel-Objekte (Uhr, Kalender, Sicherungskasten …) und Lichter.
 *
 * ROOMS, DOOR_DEFS und POWERED_ROOMS beschreiben immer das gerade geladene Haus
 * (setLayout wird von buildHouse aufgerufen).
 */
import * as THREE from 'three';
import { CollisionWorld } from '../engine/physics.js';
import { StaticBuilder } from './builder.js';
import * as P from './props.js';
import { getHouseDef, WALL_H } from './layouts.js';
import { autoFurnish } from './furnish.js';

export const LEVELS = { basement: -3, ground: 0, upper: 3, attic: 6 };
const T = 0.2; // Wandstärke

/** Räume, in denen nach Wiederherstellung des Stroms Licht angeht („teilweise“). */
export let POWERED_ROOMS = [];
/** Raumliste – auch für KI, Ziele und zufällige Gegenstandsverteilung. */
export let ROOMS = [];
/**
 * Türen. axis = Verlaufsrichtung der Wand ('x' = Wand läuft entlang x bei z = fixed,
 * 'z' = Wand läuft entlang z bei x = fixed). into = Seite, in die die Tür aufschwingt.
 */
export let DOOR_DEFS = [];
/** Aktuell geladene Hausdefinition */
export let LAYOUT = null;

/** Macht ein Haus zum aktuellen (Räume, Türen, Strom) */
export function setLayout(def) {
  LAYOUT = def;
  ROOMS = def.rooms;
  DOOR_DEFS = def.doors;
  POWERED_ROOMS = def.powered;
}
setLayout(getHouseDef('ravenhollow'));

/** Ebene aus Höhe bestimmen (Keller -3, dann alle 3 m) */
export function levelOf(y) {
  return Math.max(-3, Math.floor((y + 0.5) / 3) * 3);
}

export function roomAt(x, y, z) {
  const lv = levelOf(y);
  for (const r of ROOMS) {
    if (r.level === lv && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  }
  return null;
}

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
 * Hauptfunktion: baut ein Haus.
 * @param {THREE.Scene} scene
 * @param {object} materials
 * @param {string|object} which  Haus-ID aus layouts.js oder bereits aufgelöste Definition
 * @returns {object} house – siehe Rückgabe unten
 */
export function buildHouse(scene, materials, which = 'ravenhollow') {
  const def = typeof which === 'string' ? getHouseDef(which) : which;
  setLayout(def);
  const { W, D, hx0, hcx, A } = def;
  const world = new CollisionWorld();
  const b = new StaticBuilder(world);
  const group = new THREE.Group();
  group.name = 'house';
  scene.add(group);

  const ctx = { b, slots: [], hides: [], drawers: [], anchors: {}, props: [], room: '' };

  /* ---------- Bodenplatten + Bodenbeläge ---------- */
  for (const lv of def.slabLevels) {
    const holes = def.holes[lv] ?? [];
    const slab = subtractAll([{ x0: -0.1, x1: W + 0.1, z0: -0.1, z1: D + 0.1 }], holes);
    for (const r of slab) {
      b.box(lv === -3 ? 'concrete' : 'plaster', r.x0, lv - 0.2, r.z0, r.x1, lv - 0.02, r.z1, true);
    }
    // Bodenbelag je Raum
    for (const room of ROOMS.filter((rr) => rr.level === lv)) {
      const rect = lv === A ? { x0: 0.1, x1: W - 0.1, z0: 0.1, z1: D - 0.1 } : room;
      for (const r of subtractAll([rect], holes)) {
        b.box(room.floor, r.x0, lv - 0.02, r.z0, r.x1, lv, r.z1, true);
      }
    }
  }
  // Fundament unter dem Keller
  b.box('concrete', -0.1, -3.6, -0.1, W + 0.1, -3.2, D + 0.1, true);

  /* ---------- Außen- und Innenwände ---------- */
  const doorOpenings = (lv, axis, fixed) => DOOR_DEFS
    .filter((d) => d.level === lv && d.axis === axis && Math.abs(d.fixed - fixed) < 0.01)
    .map((d) => ({ c: d.c, w: d.w ?? 0.9, sill: 0, h: d.h ?? 2.1, kind: 'door' }));

  const windowOps = (lv, key) => (def.windows[lv]?.[key] ?? []).map((wdef) => {
    if (typeof wdef === 'object') return { ...wdef, kind: 'window' };
    return lv === -3 ? { c: wdef, w: 0.8, sill: 2.0, h: 0.5, kind: 'window' } : { c: wdef, w: 1.0, sill: 0.9, h: 1.3, kind: 'window' };
  });

  const windows = []; // für Mondlicht und Blitze
  for (const lv of def.levels) {
    const wallMat = lv === -3 ? 'brick' : 'wallpaper';
    const y0 = lv - 0.2, hgt = WALL_H + 0.2;
    // Außenwände: Öffnungen relativ zu y0 (deshalb sill + 0.2)
    const ext = [
      ['x', 0, -0.1, W + 0.1, 'z0'], ['x', D, -0.1, W + 0.1, 'zD'],
      ['z', 0, 0.1, D - 0.1, 'x0'], ['z', W, 0.1, D - 0.1, 'xW'],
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
    for (const [axis, fixed, from, to] of def.innerWalls[lv] ?? []) {
      const ops = doorOpenings(lv, axis, fixed);
      wall(b, wallMat, axis, fixed, from, to, lv, WALL_H, ops);
      for (const o of ops) frame(b, axis, fixed, o, lv);
    }
  }
  // Treppenhaus der Kellertreppe (geht durch Keller und EG)
  const sx = hx0 + 1.1;
  wall(b, 'wallpaper', 'z', sx, 4, 9, 0, WALL_H, [], 0.15);
  wall(b, 'brick', 'z', sx, 4, 9, -3, 2.8, [], 0.15);
  wall(b, 'wallpaper', 'x', 4, hx0 + 0.1, sx + 0.075, 0, WALL_H, [], 0.15);
  const cellarDoorOps = doorOpenings(0, 'x', 9);
  wall(b, 'wallpaper', 'x', 9, hx0 + 0.1, sx + 0.075, 0, WALL_H, cellarDoorOps, 0.15);
  frame(b, 'x', 9, cellarDoorOps[0], 0, 0.15);

  /* ---------- Treppen ---------- */
  const N = 15;
  for (const s of def.stairs) {
    const run = (s.zHigh - s.zLow) / N, rise = (s.yHigh - s.yLow) / N;
    if (s.style === 'main') {
      // Stufen von vorne (zLow) nach hinten (zHigh) ansteigend
      for (let i = 0; i < N; i++) {
        const z0 = s.zLow + i * run, z1 = z0 + run, top = s.yLow + (i + 1) * rise;
        b.box('darkWood', s.x0, s.yLow, z0, s.x1, top - 0.04, z1, true);
        b.box('woodFloor', s.x0, top - 0.04, z0 - 0.02, s.x1, top, z1, true);
      }
      // Wange am Treppenrand
      b.box('darkWood', s.stringer, s.yLow, s.zLow, s.stringer + 0.06, s.yLow + 0.15, s.zHigh, false);
    } else {
      // Kellertreppe: von zHigh (oben) nach zLow (unten) absteigend
      for (let i = 0; i < N; i++) {
        const z1 = s.zHigh - i * run, z0 = z1 - run, top = s.yHigh - (i + 1) * rise;
        b.box('planks', s.x0, s.yLow, z0, s.x1, top, z1, true);
      }
    }
  }
  // Geländer um die Treppenlöcher
  for (const rl of def.railings) railing(b, rl.axis, rl.fixed, rl.from, rl.to, rl.y);

  /* ---------- Dachgeschoss: Kniestöcke, Giebel, Dach ---------- */
  buildRoof(b, def);

  /* ---------- Möbel ---------- */
  Object.assign(ctx.anchors, def.coreAnchors);
  if (def.furnish) def.furnish(ctx, def);
  else autoFurnish(ctx, def);

  /* ---------- Außenbereich (nur durch Fensterritzen sichtbar) ---------- */
  const E = 40;
  b.box('exterior', -E, -0.3, -E, W + E, -0.02, -0.1, false);
  b.box('exterior', -E, -0.3, D + 0.1, W + E, -0.02, D + E, false);
  b.box('exterior', -E, -0.3, -0.1, -0.1, -0.02, D + 0.1, false);
  b.box('exterior', W + 0.1, -0.3, -0.1, W + E, -0.02, D + 0.1, false);
  // Kahle Bäume als Silhouetten (relativ zur Hausgröße verteilt)
  const trees = [[-6, -5], [-3, -12], [W + 6, -4], [W + 9, D * 0.75], [-7, D + 4], [W * 0.75, D + 8], [W * 0.25, -15], [W + 3, -14]];
  for (const [tx, tz] of trees) {
    b.box('exterior', tx - 0.25, 0, tz - 0.25, tx + 0.25, 9, tz + 0.25, false);
    b.box('exterior', tx - 2, 5, tz - 0.1, tx + 0.1, 5.3, tz + 0.1, false);
    b.box('exterior', tx, 6.5, tz - 1.8, tx + 0.15, 6.7, tz, false);
  }
  // Veranda vor der Haustür
  b.box('planks', hcx - 1.5, -0.2, -2.2, hcx + 1.5, 0, -0.1, true);

  /* ---------- Lampenfassungen (leuchten erst, wenn der Strom wieder da ist) ---------- */
  const lampSpots = [];
  for (const spot of def.lampSpots) {
    const { x: lx, z: lz, top } = spot;
    b.box('blackIron', lx - 0.01, top - 0.5, lz - 0.01, lx + 0.01, top, lz + 0.01, false);
    const powered = POWERED_ROOMS.includes(spot.room);
    b.box(powered ? 'bulbOn' : 'bulb', lx - 0.06, top - 0.62, lz - 0.06, lx + 0.06, top - 0.5, lz + 0.06, false);
    lampSpots.push({ room: spot.room, powered, pos: new THREE.Vector3(lx, top - 0.7, lz) });
  }

  /* ---------- Statische Meshes erzeugen ---------- */
  const staticMeshes = b.build(group, materials);
  P.loadPropModels(group, ctx.props); // optionale GLB-Möbel (PROP_MODELS)

  /* ---------- Türen ---------- */
  const doors = DOOR_DEFS.map((d) => createDoor(d, group, world, materials));

  /* ---------- Dachbodenluke mit Klappleiter ---------- */
  const hatch = createHatch(group, world, materials, def.hatch);

  /* ---------- Mondlicht an ausgewählten Fenstern ---------- */
  const moonLights = [];
  for (const [x, y, z] of def.moonSpots) {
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

  const spawn = findSpawn(def, world);
  return {
    def, id: def.id, group, world, staticMeshes, doors, hatch, windows, moonLights, lampSpots,
    slots: ctx.slots, hides: ctx.hides, drawers: ctx.drawers, anchors: ctx.anchors, props: ctx.props,
    spawnPoints: spawn.points, spawnYaw: spawn.yaw,
    interactables: [...doors, hatch],
    /** Gibt Geometrie und Lichter frei (beim Hauswechsel) */
    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.isLight) o.dispose?.();
      });
    },
  };
}

/**
 * Startpunkte im Wohnzimmer: vorgegeben oder freie Stellen nahe der Raummitte,
 * Blick in Richtung Raummitte.
 */
function findSpawn(def, world) {
  const living = ROOMS.find((r) => r.id === 'living');
  const cx = (living.x0 + living.x1) / 2, cz = (living.z0 + living.z1) / 2;
  let pts;
  if (def.spawnPoints) pts = def.spawnPoints.map(([x, z]) => [x, z]);
  else {
    const cands = [];
    for (let x = living.x0 + 0.7; x <= living.x1 - 0.7; x += 0.35) {
      for (let z = living.z0 + 0.7; z <= living.z1 - 0.7; z += 0.35) {
        if (world.blocked(x, 0, z, 0.45, 1.75)) continue;
        cands.push([x, z, Math.hypot(x - cx, z - cz)]);
      }
    }
    cands.sort((a, b) => a[2] - b[2]);
    pts = [];
    for (const c of cands) {
      if (pts.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) > 1.0)) pts.push(c);
      if (pts.length === 4) break;
    }
    if (!pts.length) pts = [[cx, cz]];
  }
  const p0 = pts[0];
  // Kamera blickt bei yaw 0 nach -z; Vorwärts = (-sin yaw, -cos yaw)
  const yaw = def.spawnYaw ?? (Math.hypot(cx - p0[0], cz - p0[1]) > 0.3 ? Math.atan2(-(cx - p0[0]), -(cz - p0[1])) : 0);
  return { points: pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), yaw };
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

function buildRoof(b, def) {
  const { W, D, A, kz0, kz1 } = def;
  const ridge = D / 4; // Firsthöhe über dem Dachboden (Dachneigung 1:2)
  const knee = kz0 * 0.5; // Höhe der Kniestöcke
  // Kniestöcke
  b.box('planks', 0.1, A, kz0 - 0.1, W - 0.1, A + knee, kz0, true);
  b.box('planks', 0.1, A, kz1, W - 0.1, A + knee, kz1 + 0.1, true);
  b.world.addStatic([0, A, kz0 - 0.2], [W, A + 3.5, kz0]);
  b.world.addStatic([0, A, kz1], [W, A + 3.5, kz1 + 0.2]);
  // Giebel als extrudiertes Dreieck mit (quadratischer) Fensteröffnung
  const shape = new THREE.Shape();
  shape.moveTo(-0.1, 0); shape.lineTo(D + 0.1, 0); shape.lineTo(D / 2, ridge + 0.05); shape.lineTo(-0.1, 0);
  const hole = new THREE.Path();
  const hz = D / 2;
  hole.moveTo(hz - 0.4, 1.0); hole.lineTo(hz + 0.4, 1.0); hole.lineTo(hz + 0.4, 1.8); hole.lineTo(hz - 0.4, 1.8); hole.lineTo(hz - 0.4, 1.0);
  shape.holes.push(hole);
  const gable = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  // Shape liegt in XY (x=z_welt, y=Höhe), Extrusion entlang Z → in Welt-X drehen
  for (const gx of [-0.1, W - 0.1]) {
    const m = new THREE.Matrix4().makeTranslation(gx, A, 0).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    // nach Drehung zeigt Extrusionsrichtung nach +x, Shape-x nach +z
    const fix = new THREE.Matrix4().makeTranslation(0.2, 0, 0);
    b.geometry('brick', gable, m.premultiply(fix), true);
    b.box('windowGlow', gx + 0.05, A + 1.0, hz - 0.4, gx + 0.15, A + 1.8, hz + 0.4, false);
    b.box('darkWood', gx + 0.02, A + 1.38, hz - 0.4, gx + 0.18, A + 1.42, hz + 0.4, false);
  }
  b.world.addStatic([-0.1, A, 0], [0.1, A + 3.5, D]);
  b.world.addStatic([W - 0.1, A, 0], [W + 0.1, A + 3.5, D]);
  // Dachflächen (zwei geneigte Platten) – Unterseite sichtbar im Dachboden
  const slope = Math.atan2(ridge, D / 2);
  const len = Math.hypot(D / 2 + 0.6, ridge + 0.3);
  const roofGeo = new THREE.BoxGeometry(W + 0.8, 0.15, len);
  for (const side of [-1, 1]) {
    const m = new THREE.Matrix4();
    const cz = side < 0 ? D / 4 - 0.15 : D * 0.75 + 0.15;
    m.makeRotationX(side < 0 ? -slope : slope);
    m.premultiply(new THREE.Matrix4().makeTranslation(W / 2, A + ridge / 2 + 0.1, cz));
    b.geometry('planks', roofGeo, m, false);
  }
  // Dachbalken
  for (let x = 1; x < W; x += 2.5) b.box('darkWood', x - 0.08, A, hz - 0.06, x + 0.08, A + ridge, hz + 0.06, false);
  b.box('darkWood', 0, A + ridge - 0.15, hz - 0.1, W, A + ridge, hz + 0.1, false);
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

/** Dachbodenluke mit herunterklappbarer Leiter (Leiter von z1 unten nach z0 oben). */
function createHatch(parent, world, materials, H) {
  const { x0, x1, z0, z1, y } = H;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, top = y + 3;
  const g = new THREE.Group();
  parent.add(g);
  // Lukendeckel – klappt um die Kante bei x1 nach oben in den Dachboden
  const lidPivot = new THREE.Group();
  lidPivot.position.set(x1, top - 0.22, cz);
  g.add(lidPivot);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.06, z1 - z0), materials.planks);
  lid.position.set(-(x1 - x0) / 2, 0, 0);
  lid.castShadow = lid.receiveShadow = true;
  lidPivot.add(lid);
  const lidCollider = world.addDynamic([x0, top - 0.25, z0], [x1, top, z1], 'hatch');

  // Klappleiter: einzelne Stufen-Meshes + dynamische Kollisionsboxen
  const ladder = new THREE.Group();
  ladder.visible = false;
  g.add(ladder);
  const steps = [];
  const n = 12, run = (z1 - z0) / n, rise = 3 / n;
  const stepGeo = new THREE.BoxGeometry(x1 - x0 - 0.04, 0.05, run);
  for (let i = 0; i < n; i++) {
    const zz1 = z1 - i * run, zz0 = zz1 - run, st = y + (i + 1) * rise;
    const m = new THREE.Mesh(stepGeo, materials.planks);
    m.position.set(cx, st - 0.025, (zz0 + zz1) / 2);
    m.castShadow = m.receiveShadow = true;
    ladder.add(m);
    const c = world.addDynamic([x0, y, zz0], [x1, st, zz1], 'ladder');
    c.enabled = false;
    steps.push(c);
  }
  // Holme
  const railGeo = new THREE.BoxGeometry(0.06, 0.08, Math.hypot(z1 - z0, 3) + 0.2);
  for (const x of [x0 + 0.02, x1 - 0.02]) {
    const r = new THREE.Mesh(railGeo, materials.darkWood);
    r.position.set(x, y + 1.5, cz);
    r.rotation.x = Math.atan2(3, z1 - z0);
    ladder.add(r);
  }

  const hatch = {
    kind: 'hatch', id: 'hatch', name: 'Dachbodenluke', mesh: lid, open: false,
    locked: true, // verbarrikadiert: Bretter, Ketten, Schloss (siehe puzzles.js)
    center: new THREE.Vector3(cx, top - 0.3, cz),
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
