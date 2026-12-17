/**
 * Häuser als Datenbeschreibung.
 *
 * Jedes Haus wird aus einer kompakten Spezifikation (HOUSE_SPECS) zu einer
 * vollständigen Definition aufgelöst (makeLayout). house.js baut daraus die
 * Geometrie, nav.js das Wegnetz, fixtures.js die Rätselobjekte.
 *
 * Gemeinsames Grundgerüst aller Häuser (damit die Escape-Kette überall gleich
 * funktioniert):
 *  - Koordinaten: x 0..W (West→Ost), z 0..D (Straße → Garten), Ebenen alle 3 m:
 *    Keller -3, Erdgeschoss 0, ggf. OG 3 und 2. OG 6, darüber der Dachboden.
 *  - Ein 4 m breiter Flur (x hx0..hx0+4) läuft von der Haustür (z = 0) nach hinten.
 *    Darin: Kellertreppe hinter der Kellertür (Westseite), Haupttreppe (Ostseite),
 *    bei drei Etagen eine zweite Treppe (Westseite) und die Dachbodenluke.
 *  - Keller: großer Kellerraum unter West-Flügel und Flur, im Osten Vorratsraum
 *    und Heizungsraum (hinter dem Eisengitter mit Hebel).
 *  - Räume links/rechts des Flurs werden über ein Zellraster beschrieben
 *    (plan[ebene].west/east: Spaltenbreiten vom Flur nach außen, Zeilentiefen
 *    von vorne nach hinten, Zellen mit Raum-IDs; gleiche ID = ein Raum).
 *
 * Pflicht-Räume (IDs) für die Rätsel: living (Start, Standuhr), study (Tresor),
 * kitchen (Kalender), kids (Kinderzeichnung). Keller, Heizungsraum und Dachboden
 * erzeugt das Grundgerüst selbst.
 *
 * Eigene Häuser: weiteren Eintrag in HOUSE_SPECS anlegen. Türen, Fenster und
 * Möbel entstehen automatisch, können aber (wie bei Ravenhollow) vorgegeben werden.
 */
import * as THREE from 'three';
import * as P from './props.js';

export const HALL_W = 4;
export const WALL_H = 2.8;

/** Anzeigename, Bodenbelag und Möbel-Set je Raum-ID */
export const ROOM_INFO = {
  hall: ['Flur', 'woodFloor', 'hall'],
  upperhall: ['Flur (OG)', 'woodFloor', 'hall'],
  upperhall2: ['Flur (2. OG)', 'woodFloor', 'hall'],
  living: ['Wohnzimmer', 'woodFloor', 'living'],
  study: ['Arbeitszimmer', 'woodFloor', 'study'],
  kitchen: ['Küche', 'tiles', 'kitchen'],
  dining: ['Esszimmer', 'woodFloor', 'dining'],
  kids: ['Kinderzimmer', 'woodFloor', 'kids'],
  bedroom: ['Schlafzimmer', 'woodFloor', 'bedroom'],
  bedroom2: ['Elternschlafzimmer', 'woodFloor', 'bedroom'],
  guest: ['Gästezimmer', 'woodFloor', 'guest'],
  guest2: ['Zweites Gästezimmer', 'woodFloor', 'guest'],
  bath: ['Bad', 'tiles', 'bath'],
  bath2: ['Gästebad', 'tiles', 'bath'],
  sewing: ['Nähzimmer', 'woodFloor', 'sewing'],
  library: ['Bibliothek', 'woodFloor', 'library'],
  salon: ['Salon', 'woodFloor', 'salon'],
  music: ['Musikzimmer', 'woodFloor', 'salon'],
  smoking: ['Rauchzimmer', 'woodFloor', 'salon'],
  billiard: ['Billardzimmer', 'woodFloor', 'billiard'],
  scullery: ['Spülküche', 'tiles', 'scullery'],
  laundry: ['Waschküche', 'tiles', 'laundry'],
  playroom: ['Spielzimmer', 'woodFloor', 'playroom'],
  dressing: ['Ankleidezimmer', 'woodFloor', 'dressing'],
  nursery: ['Säuglingszimmer', 'woodFloor', 'nursery'],
  servant: ['Kammer', 'planks', 'servant'],
  servant2: ['Mägdekammer', 'planks', 'servant'],
  servant3: ['Knechtkammer', 'planks', 'servant'],
  storage: ['Abstellkammer', 'planks', 'storage'],
  gallery: ['Ahnengalerie', 'woodFloor', 'gallery'],
  cellar: ['Keller', 'concrete', 'cellar'],
  pantry: ['Vorratsraum', 'concrete', 'pantry'],
  boiler: ['Heizungsraum', 'concrete', 'boiler'],
  attic: ['Dachboden', 'planks', 'attic'],
};

const HALL_IDS = { 0: 'hall', 3: 'upperhall', 6: 'upperhall2' };
const r1 = (v) => Math.round(v * 100) / 100;

/* ====================================================================== */
/*  Ravenhollow – das ursprüngliche, von Hand eingerichtete Haus           */
/* ====================================================================== */

function furnishRavenhollow(ctx) {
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
  ctx.anchors.safe = { pos: new THREE.Vector3(5.5, G, 7.45), yaw: 0 };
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

  // --- Keller (Sicherungskasten + Hebel setzt das Grundgerüst) ---
  P.workbench(ctx, 4.0, B, 11.5, 2);
  P.shelf(ctx, 0.28, B, 3.0, 1, 1.2, 1.9, 'planks', '', true);
  P.shelf(ctx, 0.28, B, 5.0, 1, 1.2, 1.9, 'planks', '', true);
  P.crate(ctx, 2.0, B, 1.0, 0.7);
  P.crate(ctx, 2.8, B, 1.3, 0.5);
  P.crate(ctx, 8.6, B, 1.4, 0.6);
  P.sheetCovered(ctx, 4.5, B, 6.0, 1.5, 1.0, 0.8);
  P.sheetCovered(ctx, 2.5, B, 8.5, 1.0, 1.4, 1.0);
  P.wardrobe(ctx, 9.6, B, 10.8, 3);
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

/* ====================================================================== */
/*  Hausliste                                                              */
/* ====================================================================== */

/**
 * tier: small | medium | huge. fuses: benötigte Sicherungen. extraBatteries:
 * zusätzliche Batterien (große Häuser = längere Wege). lair: Räume, in denen
 * die Kreatur zu Rundenbeginn schläft.
 */
export const HOUSE_SPECS = [
  {
    id: 'kraehenkate', name: 'Krähenkate', tier: 'small',
    desc: 'Eine geduckte Kate am Waldrand. Ein Stockwerk, enge Räume, kaum Verstecke.',
    W: 12, D: 12, hx0: 4, floors: 1, fuses: 2, extraBatteries: 0,
    lair: ['kids', 'bath'],
    plan: {
      0: {
        west: { cols: [4], rows: [6.5, 5.5], cells: [['living'], ['study']] },
        east: { cols: [4], rows: [4.5, 4, 3.5], cells: [['kitchen'], ['kids'], ['bath']] },
      },
    },
  },
  {
    id: 'witwenhaus', name: 'Das Witwenhaus', tier: 'small',
    desc: 'Schmal und hoch, zwei Etagen. Hier hat jemand sehr lange auf jemanden gewartet.',
    W: 13, D: 12, hx0: 4.5, floors: 2, fuses: 2, extraBatteries: 0,
    lair: ['bedroom', 'sewing', 'kids'],
    plan: {
      0: {
        west: { cols: [4.5], rows: [7, 5], cells: [['living'], ['kitchen']] },
        east: { cols: [4.5], rows: [6, 6], cells: [['study'], ['dining']] },
      },
      3: {
        west: { cols: [4.5], rows: [6, 6], cells: [['kids'], ['bath']] },
        east: { cols: [4.5], rows: [5, 7], cells: [['bedroom'], ['sewing']] },
      },
    },
  },
  {
    id: 'ravenhollow', name: 'Ravenhollow', tier: 'medium',
    desc: 'Das Haus am Ende der Straße. Zwei Etagen, Keller, Dachboden – das Original.',
    W: 16, D: 12, hx0: 6, floors: 2, fuses: 3, extraBatteries: 0,
    lair: ['bedroom', 'sewing', 'kids'],
    plan: {
      0: {
        west: { cols: [6], rows: [7, 5], cells: [['living'], ['study']] },
        east: { cols: [6], rows: [6, 6], cells: [['dining'], ['kitchen']] },
      },
      3: {
        west: { cols: [6], rows: [7, 5], cells: [['kids'], ['bedroom']] },
        east: { cols: [6], rows: [5, 7], cells: [['bath'], ['sewing']] },
      },
    },
    // Handverlegte Türen (die Kern-Türen – Haustür, Keller, Vorrat, Gitter – kommen automatisch)
    doors: [
      { id: 'living', name: 'Wohnzimmertür', level: 0, axis: 'z', fixed: 6, c: 2, into: -1 },
      { id: 'study', name: 'Arbeitszimmertür', level: 0, axis: 'z', fixed: 6, c: 10.5, into: -1 },
      { id: 'livstudy', name: 'Verbindungstür', level: 0, axis: 'x', fixed: 7, c: 4.5, into: 1 },
      { id: 'dining', name: 'Esszimmertür', level: 0, axis: 'z', fixed: 10, c: 1.5, into: 1 },
      { id: 'kitchen', name: 'Küchentür', level: 0, axis: 'z', fixed: 10, c: 10.5, into: 1 },
      { id: 'dinkit', name: 'Durchgang', level: 0, axis: 'x', fixed: 6, c: 13, into: 1 },
      { id: 'kids', name: 'Kinderzimmertür', level: 3, axis: 'z', fixed: 6, c: 2, into: -1 },
      { id: 'bedroom', name: 'Schlafzimmertür', level: 3, axis: 'z', fixed: 6, c: 10.8, into: -1 },
      { id: 'bath', name: 'Badezimmertür', level: 3, axis: 'z', fixed: 10, c: 1.5, into: 1 },
      { id: 'sewing', name: 'Nähzimmertür', level: 3, axis: 'z', fixed: 10, c: 10.5, into: 1 },
    ],
    // Fenster: Mittelpunkte je Außenwand (z0 = Straßenseite, zD = Garten, x0 = West, xW = Ost)
    windows: {
      0: { z0: [2, 4.5, 12, 14.5], zD: [3, 8, 14.5], x0: [3.5, 9.5], xW: [3, 9] },
      3: { z0: [2, 4.5, 8, { c: 12.5, w: 0.7, sill: 1.4, h: 0.8 }], zD: [3, 13], x0: [3.5, 9.5], xW: [2.5, 9] },
      [-3]: { z0: [3, 13], zD: [4], x0: [6], xW: [] },
    },
    moonSpots: [[3, 1.6, 0.7], [15.3, 1.6, 9], [3.3, 4.6, 0.7], [8, 4.6, 0.7], [4, -1.0, 0.6], [8, 7.4, 6]],
    spawnPoints: [[2.6, 2.0], [3.6, 1.6], [2.6, 5.4], [4.0, 4.8]],
    spawnYaw: -Math.PI * 0.25,
    furnish: furnishRavenhollow,
  },
  {
    id: 'pfarrhaus', name: 'Altes Pfarrhaus', tier: 'medium',
    desc: 'Breiter und tiefer als Ravenhollow. Eine Bibliothek, ein Gästezimmer – und lange Flure.',
    W: 18, D: 14, hx0: 7, floors: 2, fuses: 3, extraBatteries: 1,
    lair: ['bedroom', 'library', 'guest'],
    plan: {
      0: {
        west: { cols: [7], rows: [7.5, 6.5], cells: [['living'], ['study']] },
        east: { cols: [7], rows: [5, 5, 4], cells: [['dining'], ['kitchen'], ['laundry']] },
      },
      3: {
        west: { cols: [7], rows: [5, 4.5, 4.5], cells: [['kids'], ['bath'], ['guest']] },
        east: { cols: [7], rows: [7, 7], cells: [['bedroom'], ['library']] },
      },
    },
  },
  {
    id: 'duesterwald', name: 'Herrenhaus Düsterwald', tier: 'huge',
    desc: 'Drei Etagen, Dienstbotenkammern, Ahnengalerie. Man verliert sich – und wird gefunden.',
    W: 24, D: 18, hx0: 10, floors: 3, fuses: 4, extraBatteries: 2,
    lair: ['servant', 'storage', 'gallery', 'laundry'],
    plan: {
      0: {
        west: { cols: [5, 5], rows: [6, 6, 6], cells: [['living', 'living'], ['study', 'library'], ['dining', 'dining']] },
        east: { cols: [5, 5], rows: [6, 6, 6], cells: [['salon', 'salon'], ['kitchen', 'scullery'], ['music', 'music']] },
      },
      3: {
        west: { cols: [5, 5], rows: [6, 6, 6], cells: [['kids', 'playroom'], ['bedroom', 'dressing'], ['bath', 'guest']] },
        east: { cols: [5, 5], rows: [6, 6, 6], cells: [['bedroom2', 'bedroom2'], ['sewing', 'bath2'], ['guest2', 'guest2']] },
      },
      6: {
        west: { cols: [5, 5], rows: [9, 9], cells: [['servant', 'servant2'], ['storage', 'storage']] },
        east: { cols: [5, 5], rows: [9, 9], cells: [['gallery', 'gallery'], ['laundry', 'servant3']] },
      },
    },
  },
  {
    id: 'schwarzwasser', name: 'Villa Schwarzwasser', tier: 'huge',
    desc: 'Ein endlos breiter Prachtbau am See. Zwei Flügel, Billardzimmer, Salons – und viele Türen.',
    W: 30, D: 16, hx0: 13, floors: 2, fuses: 4, extraBatteries: 2,
    lair: ['bedroom2', 'storage', 'servant', 'guest2'],
    plan: {
      0: {
        west: { cols: [6.5, 6.5], rows: [5.5, 5, 5.5], cells: [['living', 'living'], ['study', 'library'], ['dining', 'salon']] },
        east: { cols: [6.5, 6.5], rows: [5.5, 5, 5.5], cells: [['music', 'billiard'], ['kitchen', 'scullery'], ['smoking', 'smoking']] },
      },
      3: {
        west: { cols: [6.5, 6.5], rows: [5.5, 5, 5.5], cells: [['kids', 'playroom'], ['bedroom', 'dressing'], ['bath', 'guest']] },
        east: { cols: [6.5, 6.5], rows: [5.5, 5, 5.5], cells: [['bedroom2', 'bath2'], ['sewing', 'storage'], ['guest2', 'servant']] },
      },
    },
  },
];

export const DEFAULT_HOUSE = 'ravenhollow';
export const TIER_NAMES = { small: 'Klein', medium: 'Mittel', huge: 'Riesig' };

/** Kurzinfo für Menüs (ohne das Haus zu bauen) */
export const HOUSE_LIST = HOUSE_SPECS.map((s) => ({
  id: s.id, name: s.name, tier: s.tier, desc: s.desc, floors: s.floors, fuses: s.fuses,
  size: `${s.W} × ${s.D} m`,
}));

const cache = new Map();
/** Aufgelöste Definition eines Hauses (unbekannte ID → Ravenhollow). */
export function getHouseDef(id) {
  const spec = HOUSE_SPECS.find((s) => s.id === id) ?? HOUSE_SPECS.find((s) => s.id === DEFAULT_HOUSE);
  if (!cache.has(spec.id)) cache.set(spec.id, makeLayout(spec));
  return cache.get(spec.id);
}

/* ====================================================================== */
/*  Auflösung einer Spezifikation                                          */
/* ====================================================================== */

/** Kleiner deterministischer Zufall (für Türpositionen) */
function seeded(str) {
  let a = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { a ^= str.charCodeAt(i); a = Math.imul(a, 0x01000193); }
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Räume eines Zellrasters (eine Seite des Flurs) */
function blockRooms(block, side, hx0, hx1, level) {
  const out = new Map();
  let z = 0;
  block.rows.forEach((depth, ri) => {
    let off = 0;
    block.cols.forEach((width, ci) => {
      const [x0, x1] = side === 'west' ? [hx0 - off - width, hx0 - off] : [hx1 + off, hx1 + off + width];
      off += width;
      const id = block.cells[ri][ci];
      const r = out.get(id);
      if (r) {
        r.x0 = Math.min(r.x0, x0); r.x1 = Math.max(r.x1, x1);
        r.z0 = Math.min(r.z0, z); r.z1 = Math.max(r.z1, z + depth);
      } else out.set(id, { id, level, x0, x1, z0: z, z1: z + depth, side });
    });
    z += depth;
  });
  return [...out.values()];
}

function roomRecord(r) {
  const [name, floor, kit] = ROOM_INFO[r.id] ?? [r.id, 'woodFloor', 'storage'];
  return { id: r.id, name, level: r.level, x0: r1(r.x0), x1: r1(r.x1), z0: r1(r.z0), z1: r1(r.z1), floor, kit, side: r.side ?? '' };
}

/** Gemeinsame Kante zweier Räume (gleiche Ebene) – oder null */
function sharedEdge(a, b) {
  const ox0 = Math.max(a.x0, b.x0), ox1 = Math.min(a.x1, b.x1);
  const oz0 = Math.max(a.z0, b.z0), oz1 = Math.min(a.z1, b.z1);
  if (Math.abs(a.x1 - b.x0) < 0.01 || Math.abs(b.x1 - a.x0) < 0.01) {
    if (oz1 - oz0 > 0.01) return { axis: 'z', fixed: Math.abs(a.x1 - b.x0) < 0.01 ? a.x1 : a.x0, from: oz0, to: oz1 };
  }
  if (Math.abs(a.z1 - b.z0) < 0.01 || Math.abs(b.z1 - a.z0) < 0.01) {
    if (ox1 - ox0 > 0.01) return { axis: 'x', fixed: Math.abs(a.z1 - b.z0) < 0.01 ? a.z1 : a.z0, from: ox0, to: ox1 };
  }
  return null;
}

/** Freie Teilintervalle von [a, b] ohne die verbotenen Bereiche */
function freeIntervals(a, b, banned) {
  let segs = [[a, b]];
  for (const [p, q] of banned) {
    segs = segs.flatMap(([s, e]) => {
      if (q <= s || p >= e) return [[s, e]];
      const out = [];
      if (p > s) out.push([s, p]);
      if (q < e) out.push([q, e]);
      return out;
    });
  }
  return segs.filter(([s, e]) => e - s > 1e-3);
}

/**
 * Löst eine Spezifikation zur vollständigen Hausdefinition auf.
 * Alle Maße in Metern, Ebenen als Fußbodenhöhe.
 */
export function makeLayout(spec) {
  const { W, D, floors } = spec;
  const hx0 = spec.hx0, hx1 = hx0 + HALL_W, hcx = hx0 + HALL_W / 2;
  const topLevel = (floors - 1) * 3; // oberste Wohnebene
  const A = topLevel + 3; // Dachboden
  const livingLevels = Array.from({ length: floors }, (_, i) => i * 3);
  const rand = seeded(spec.id);

  /* --- Treppen, Luke, Löcher in den Decken --- */
  const stairs = [
    // Kellertreppe hinter der Kellertür: von z 9 (EG) hinab bis z 4 (Keller)
    { id: 'cellar', x0: hx0 + 0.1, x1: hx0 + 1.025, zLow: 4, zHigh: 9, yLow: -3, yHigh: 0, style: 'cellar' },
  ];
  if (floors >= 2) stairs.push({ id: 'main', x0: hx0 + 2.9, x1: hx0 + 3.9, zLow: 3, zHigh: 8, yLow: 0, yHigh: 3, style: 'main', stringer: hx0 + 2.84 });
  if (floors >= 3) stairs.push({ id: 'upper', x0: hx0 + 0.1, x1: hx0 + 1.1, zLow: 3, zHigh: 8, yLow: 3, yHigh: 6, style: 'main', stringer: hx0 + 1.1 });
  const hatchSide = floors === 2 ? 'west' : 'east';
  const hatchX0 = hatchSide === 'west' ? hx0 + 0.3 : hx0 + 2.7;
  const hz0 = r1(D / 2 - 0.4);
  const hatch = { x0: hatchX0, x1: hatchX0 + 1, z0: hz0, z1: hz0 + 2.4, y: topLevel, side: hatchSide };
  hatch.cx = (hatch.x0 + hatch.x1) / 2;
  hatch.cz = (hatch.z0 + hatch.z1) / 2;

  const holes = { 0: [{ x0: hx0, x1: hx0 + 1.1, z0: 4, z1: 9 }] };
  const railings = [];
  for (const s of stairs) {
    if (s.style !== 'main') continue;
    const lv = s.yHigh;
    const west = s.x0 < hcx;
    (holes[lv] ??= []).push(west ? { x0: hx0, x1: s.x1 + 0.05, z0: 3, z1: 8 } : { x0: s.x0, x1: hx1, z0: 3, z1: 8 });
    const rx = west ? s.x1 + 0.05 : s.x0 - 0.05;
    railings.push({ axis: 'z', fixed: rx, from: 3, to: 8, y: lv });
    railings.push(west ? { axis: 'x', fixed: 2.95, from: hx0 + 0.1, to: rx, y: lv } : { axis: 'x', fixed: 2.95, from: rx, to: hx1 - 0.1, y: lv });
  }
  (holes[A] ??= []).push({ x0: hatch.x0, x1: hatch.x1, z0: hatch.z0, z1: hatch.z1 });

  /* --- Bereiche im Flur, an denen keine Tür und kein Möbel stehen darf --- */
  // reserved[level] = Rechtecke (Treppen, Luke, Zugänge)
  const reserved = {};
  const reserve = (lv, x0, x1, z0, z1) => (reserved[lv] ??= []).push({ x0, x1, z0, z1 });
  reserve(0, hx0, hx0 + 1.25, 3.8, 10.3); // Kellertreppenhaus + Kellertür
  reserve(-3, hx0, hx0 + 1.25, 2.6, 9.2); // Kellertreppe unten
  reserve(0, hcx - 1.1, hcx + 1.1, 0, 1.4); // Haustür
  for (const s of stairs) {
    if (s.style !== 'main') continue;
    reserve(s.yLow, s.x0 - 0.15, s.x1 + 0.15, s.zLow - 1.3, s.zHigh);
    reserve(s.yHigh, s.x0 - 0.15, s.x1 + 0.15, s.zLow - 0.15, s.zHigh + 1.3);
  }
  reserve(hatch.y, hatch.x0 - 0.15, hatch.x1 + 0.15, hatch.z0 - 0.2, hatch.z1 + 1.3);
  reserve(A, hatch.x0 - 0.3, hatch.x1 + 0.3, hatch.z0 - 1.3, hatch.z1 + 0.3);

  // Verbotene Türbereiche an den Flurwänden je Ebene und Seite (z-Intervalle)
  const hallBan = (lv, side) => {
    const out = [];
    for (const r of reserved[lv] ?? []) {
      const touches = side === 'west' ? r.x0 <= hx0 + 1.5 : r.x1 >= hx1 - 1.5;
      if (touches && r.x1 > hx0 && r.x0 < hx1 && r.z0 > 0.5) out.push([r.z0 - 0.55, r.z1 + 0.55]);
    }
    return out;
  };

  /* --- Räume --- */
  const rooms = [];
  for (const lv of livingLevels) {
    const plan = spec.plan[lv];
    rooms.push(...blockRooms(plan.west, 'west', hx0, hx1, lv).map(roomRecord));
    rooms.push(roomRecord({ id: HALL_IDS[lv], level: lv, x0: hx0, x1: hx1, z0: 0, z1: D, side: 'hall' }));
    rooms.push(...blockRooms(plan.east, 'east', hx0, hx1, lv).map(roomRecord));
  }
  rooms.push(roomRecord({ id: 'cellar', level: -3, x0: 0, x1: hx1, z0: 0, z1: D }));
  rooms.push(roomRecord({ id: 'pantry', level: -3, x0: hx1, x1: W, z0: 0, z1: D / 2 }));
  rooms.push(roomRecord({ id: 'boiler', level: -3, x0: hx1, x1: W, z0: D / 2, z1: D }));
  const kz0 = r1(D * 0.267), kz1 = r1(D - kz0);
  rooms.push(roomRecord({ id: 'attic', level: A, x0: 0, x1: W, z0: kz0, z1: kz1 }));

  /* --- Türen --- */
  const core = [
    { id: 'front', name: 'Haustür', level: 0, axis: 'x', fixed: 0, c: hcx, w: 1.1, h: 2.2, into: 1, locked: true, front: true },
    { id: 'cellar', name: 'Kellertür', level: 0, axis: 'x', fixed: 9, c: r1(hx0 + 0.55), w: 0.86, into: 1, locked: true, keyItem: 'cellarKey' },
    { id: 'pantry', name: 'Vorratsraumtür', level: -3, axis: 'z', fixed: hx1, c: 3, into: 1 },
    { id: 'boiler', name: 'Eisengitter', level: -3, axis: 'z', fixed: hx1, c: r1(D * 0.75), into: 1, grate: true, locked: true },
  ];
  const doors = [...core, ...(spec.doors ?? autoDoors(rooms, livingLevels, hx0, hx1, hallBan, rand))];

  /* --- Wände --- */
  const innerWalls = {};
  for (const lv of [-3, ...livingLevels]) {
    const segs = new Map(); // "axis:fixed" → [[from,to]]
    const add = (axis, fixed, from, to) => {
      if (axis === 'z' && (fixed < 0.01 || fixed > W - 0.01)) return;
      if (axis === 'x' && (fixed < 0.01 || fixed > D - 0.01)) return;
      const k = `${axis}:${r1(fixed)}`;
      (segs.get(k) ?? segs.set(k, []).get(k)).push([from, to]);
    };
    for (const r of rooms.filter((rr) => rr.level === lv)) {
      add('x', r.z0, r.x0, r.x1); add('x', r.z1, r.x0, r.x1);
      add('z', r.x0, r.z0, r.z1); add('z', r.x1, r.z0, r.z1);
    }
    const list = [];
    for (const [k, ivs] of segs) {
      const [axis, f] = k.split(':');
      ivs.sort((a, b) => a[0] - b[0]);
      let cur = null;
      for (const [s, e] of ivs) {
        if (cur && s <= cur[1] + 0.01) cur[1] = Math.max(cur[1], e);
        else { if (cur) list.push([axis, Number(f), cur[0], cur[1]]); cur = [s, e]; }
      }
      if (cur) list.push([axis, Number(f), cur[0], cur[1]]);
    }
    innerWalls[lv] = list;
  }

  /* --- Fenster --- */
  const windows = spec.windows ?? autoWindows(rooms, W, D, hcx, [-3, ...livingLevels]);

  /* --- Anker des Grundgerüsts --- */
  const coreAnchors = {
    lever: { pos: new THREE.Vector3(1.5, -3 + 1.15, D - 0.1), yaw: Math.PI },
    fuseBox: { pos: new THREE.Vector3(hx1 - 2, -3 + 1.5, D - 0.12), yaw: Math.PI },
  };
  reserve(-3, 0.9, 2.1, D - 1.3, D); // Hebel
  reserve(-3, hx1 - 2.5, hx1 - 1.5, D - 1.2, D); // Sicherungskasten

  /* --- Licht --- */
  const powered = ['hall', 'kitchen', 'study', 'cellar', 'boiler', ...livingLevels.slice(1).map((lv) => HALL_IDS[lv])];
  const lampSpots = rooms.filter((r) => r.id !== 'attic').map((r) => {
    const hall = r.side === 'hall';
    return { room: r.id, x: hall ? hcx : (r.x0 + r.x1) / 2, z: hall ? 1.5 : (r.z0 + r.z1) / 2, top: r.level + WALL_H };
  });
  const moonSpots = spec.moonSpots ?? autoMoonSpots(windows, W, D, A, [-3, ...livingLevels]);

  return {
    id: spec.id, name: spec.name, tier: spec.tier, desc: spec.desc,
    W, D, hx0, hx1, hcx, floors, A, topLevel, kz0, kz1,
    levels: [-3, ...livingLevels], slabLevels: [-3, ...livingLevels, A],
    fuses: spec.fuses, extraBatteries: spec.extraBatteries ?? 0,
    lair: spec.lair, powered,
    hatchWhere: hatch.y === 0 ? 'im Flur' : hatch.y === 3 ? 'im Obergeschoss' : 'im 2. Obergeschoss',
    rooms, doors, windows, innerWalls, holes, stairs, railings, hatch, reserved,
    coreAnchors, lampSpots, moonSpots,
    spawnPoints: spec.spawnPoints ?? null, spawnYaw: spec.spawnYaw ?? null,
    furnish: spec.furnish ?? null,
  };
}

/** Türen automatisch verteilen: jeder Raum bekommt einen Zugang (Flur oder Nachbarraum). */
function autoDoors(rooms, levels, hx0, hx1, hallBan, rand) {
  const doors = [];
  const W_DOOR = 0.9, M = 0.75; // Türbreite, Abstand zur Raumecke
  for (const lv of levels) {
    const list = rooms.filter((r) => r.level === lv && r.side !== 'hall');
    const reached = new Set();
    const pickC = (from, to, ban) => {
      const ivs = freeIntervals(from + M, to - M, ban).filter(([s, e]) => e - s >= 0);
      if (!ivs.length) return null;
      // Bevorzugt nahe der Raummitte, leicht zufällig verschoben
      const mid = (from + to) / 2 + (rand() - 0.5) * (to - from) * 0.4;
      let best = null, bestD = Infinity;
      for (const [s, e] of ivs) {
        const c = Math.min(e, Math.max(s, mid));
        if (Math.abs(c - mid) < bestD) { bestD = Math.abs(c - mid); best = c; }
      }
      return r1(best);
    };
    // 1. Räume am Flur
    for (const r of list) {
      const west = Math.abs(r.x1 - hx0) < 0.01, east = Math.abs(r.x0 - hx1) < 0.01;
      if (!west && !east) continue;
      const c = pickC(r.z0, r.z1, hallBan(lv, west ? 'west' : 'east'));
      if (c == null) continue;
      doors.push({ id: `${r.id}`, name: `${r.name}: Tür`, level: lv, axis: 'z', fixed: west ? hx0 : hx1, c, w: W_DOOR, into: west ? -1 : 1 });
      reached.add(r.id);
    }
    // 2. Übrige Räume über einen erreichten Nachbarn anbinden (Breitensuche)
    let progress = true;
    while (progress) {
      progress = false;
      for (const r of list) {
        if (reached.has(r.id)) continue;
        for (const n of list) {
          if (!reached.has(n.id)) continue;
          const e = sharedEdge(r, n);
          if (!e || e.to - e.from < 1.8) continue;
          const c = pickC(e.from, e.to, []);
          if (c == null) continue;
          // Tür schwingt in den neu angebundenen Raum
          const into = e.axis === 'z' ? (r.x0 < e.fixed ? -1 : 1) : (r.z0 < e.fixed ? -1 : 1);
          doors.push({ id: `${n.id}-${r.id}`, name: `${r.name}: Tür`, level: lv, axis: e.axis, fixed: e.fixed, c, w: W_DOOR, into });
          reached.add(r.id);
          progress = true;
          break;
        }
      }
    }
    // 3. Einige Verbindungstüren zwischen Nachbarräumen am Flur (Rundwege für Verfolgungsjagden)
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.side !== b.side || [a.kit, b.kit].some((k) => k === 'bath')) continue;
        const e = sharedEdge(a, b);
        if (!e || e.axis !== 'x' || e.to - e.from < 3) continue;
        if (doors.some((d) => d.level === lv && d.id.includes(a.id) && d.id.includes(b.id))) continue;
        if (rand() > 0.5) continue;
        const c = pickC(e.from, e.to, []);
        if (c == null) continue;
        doors.push({ id: `${a.id}-${b.id}`, name: 'Verbindungstür', level: lv, axis: 'x', fixed: e.fixed, c, w: W_DOOR, into: 1 });
      }
    }
  }
  return doors;
}

/** Fenster an allen Außenwänden, ungefähr alle 3,4 m, nie direkt an der Haustür. */
function autoWindows(rooms, W, D, hcx, levels) {
  const out = {};
  for (const lv of levels) {
    const w = (out[lv] = { z0: [], zD: [], x0: [], xW: [] });
    for (const r of rooms.filter((rr) => rr.level === lv)) {
      const edges = [];
      if (r.z0 < 0.01) edges.push(['z0', r.x0, r.x1]);
      if (r.z1 > D - 0.01) edges.push(['zD', r.x0, r.x1]);
      if (r.x0 < 0.01) edges.push(['x0', r.z0, r.z1]);
      if (r.x1 > W - 0.01) edges.push(['xW', r.z0, r.z1]);
      for (const [key, a, b] of edges) {
        const L = b - a;
        const per = lv === -3 ? 5.5 : 3.4;
        if (L < 2.2) continue;
        const n = Math.max(1, Math.round(L / per));
        for (let k = 0; k < n; k++) {
          const c = r1(a + L * (k + 0.5) / n);
          if (lv === 0 && key === 'z0' && Math.abs(c - hcx) < 1.4) continue;
          w[key].push(c);
        }
      }
    }
  }
  return out;
}

/** Bis zu sechs Mondlichter: eins im Keller, vier in den Wohnetagen, eins im Dachgiebel. */
function autoMoonSpots(windows, W, D, A, levels) {
  const spot = (key, c, lv) => {
    const y = lv === -3 ? lv + 2.0 : lv + 1.6;
    if (key === 'z0') return [c, y, 0.7];
    if (key === 'zD') return [c, y, D - 0.7];
    if (key === 'x0') return [0.7, y, c];
    return [W - 0.7, y, c];
  };
  const all = [];
  for (const lv of levels) {
    for (const key of ['z0', 'xW', 'zD', 'x0']) {
      for (const c of windows[lv]?.[key] ?? []) all.push({ lv, key, c: typeof c === 'number' ? c : c.c });
    }
  }
  const out = [];
  const cellar = all.find((w) => w.lv === -3);
  if (cellar) out.push(spot(cellar.key, cellar.c, cellar.lv));
  const living = all.filter((w) => w.lv >= 0);
  const n = Math.min(4, living.length);
  for (let i = 0; i < n; i++) {
    const w = living[Math.floor((i + 0.5) * living.length / n)];
    out.push(spot(w.key, w.c, w.lv));
  }
  out.push([W / 2, A + 1.4, D / 2]);
  return out;
}
