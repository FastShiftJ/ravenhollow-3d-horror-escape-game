/**
 * Prozedurale Möbel. Jede Funktion bekommt einen Kontext (Builder + Listen)
 * und eine Platzierung (Mittelpunkt der Grundfläche, Ebene, 90°-Drehung).
 * Lokal zeigt +z nach „vorne“ (die Seite, von der man das Möbel benutzt).
 *
 * Rückgabewerte/Seiteneffekte:
 *  - ctx.slots: mögliche Ablageorte für Gegenstände (zufällige Verteilung je Seed)
 *  - ctx.hides: Verstecke (Schrank / unter dem Bett) für die Kreatur-Mechanik
 *  - ctx.props: Platzierungs-Liste – dient als Anker für spätere GLB-Modelle
 *
 * GLB-Austausch: In PROP_MODELS kann für einen Typ eine .glb-URL eingetragen
 * werden. Dann wird die prozedurale Optik nicht gebaut, sondern das Modell an
 * derselben Stelle geladen (Kollision bleibt prozedural, siehe house.js).
 */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { placer } from './builder.js';

export const PROP_MODELS = {
  // wardrobe: 'models/wardrobe.glb',
};

function reg(ctx, type, x, y, z, rot) {
  ctx.props.push({ type, x, y, z, rot });
  return !!PROP_MODELS[type];
}

/**
 * Lädt die in PROP_MODELS eingetragenen GLB-Modelle an alle registrierten
 * Möbelpositionen. Ein Modell sollte mit der Vorderseite nach +z zeigen und
 * auf y = 0 stehen; die Drehung (rot · 90°) übernimmt diese Funktion.
 */
export function loadPropModels(group, props) {
  const wanted = props.filter((p) => PROP_MODELS[p.type]);
  if (!wanted.length) return;
  const loader = new GLTFLoader();
  const cache = new Map(); // URL → Promise<gltf.scene>
  for (const p of wanted) {
    const url = PROP_MODELS[p.type];
    if (!cache.has(url)) cache.set(url, loader.loadAsync(url).then((res) => res.scene));
    cache.get(url).then((scene) => {
      const obj = scene.clone(true);
      obj.position.set(p.x, p.y, p.z);
      obj.rotation.y = (((p.rot % 4) + 4) % 4) * Math.PI / 2;
      obj.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      group.add(obj);
    }).catch((err) => console.warn('[props] GLB konnte nicht geladen werden:', url, err));
  }
}

/** Hilfsfunktion: unsichtbare Kollisionsbox in lokalen Koordinaten */
function collider(p, x0, y0, z0, x1, y1, z1) {
  p.box(null, x0, y0, z0, x1, y1, z1, true);
}

export function table(ctx, x, y, z, rot = 0, w = 1.4, d = 0.8, h = 0.76, mat = 'darkWood', room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'table', x, y, z, rot)) {
    p.box(mat, -w / 2, h - 0.05, -d / 2, w / 2, h, d / 2, false);
    const lx = w / 2 - 0.06, lz = d / 2 - 0.06;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      p.box(mat, sx * lx - 0.035, 0, sz * lz - 0.035, sx * lx + 0.035, h - 0.05, sz * lz + 0.035, false);
    }
  }
  collider(p, -w / 2, 0, -d / 2, w / 2, h, d / 2);
  ctx.slots.push({ pos: p.at(0, h, 0), room, kind: 'surface' });
  ctx.slots.push({ pos: p.at(w * 0.3, h, d * 0.1), room, kind: 'surface' });
}

export function chair(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'chair', x, y, z, rot)) {
    p.box('darkWood', -0.22, 0.44, -0.22, 0.22, 0.48, 0.22, false);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      p.box('darkWood', sx * 0.19 - 0.02, 0, sz * 0.19 - 0.02, sx * 0.19 + 0.02, 0.44, sz * 0.19 + 0.02, false);
    }
    p.box('darkWood', -0.22, 0.48, -0.22, 0.22, 1.0, -0.18, false);
  }
  collider(p, -0.22, 0, -0.22, 0.22, 0.5, 0.22);
}

export function sofa(ctx, x, y, z, rot = 0, w = 2.0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'sofa', x, y, z, rot)) {
    p.box('fabric', -w / 2, 0.1, -0.45, w / 2, 0.45, 0.45, false);
    p.box('fabric', -w / 2, 0.45, -0.45, w / 2, 0.9, -0.25, false);
    p.box('fabric', -w / 2, 0.45, -0.45, -w / 2 + 0.18, 0.65, 0.45, false);
    p.box('fabric', w / 2 - 0.18, 0.45, -0.45, w / 2, 0.65, 0.45, false);
    p.box('darkWood', -w / 2, 0, -0.45, w / 2, 0.1, 0.45, false);
  }
  // Sitzfläche und Rückenlehne getrennt, damit Gegenstände auf dem Polster erreichbar sind
  collider(p, -w / 2, 0, -0.25, w / 2, 0.45, 0.45);
  collider(p, -w / 2, 0, -0.45, w / 2, 0.9, -0.25);
  ctx.slots.push({ pos: p.at(-w * 0.25, 0.45, 0.1), room: ctx.room, kind: 'surface' });
}

/** Kleiderschrank – Versteck. */
export function wardrobe(ctx, x, y, z, rot = 0, room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  const w = 1.2, d = 0.6, h = 2.1;
  if (!reg(ctx, 'wardrobe', x, y, z, rot)) {
    p.box('darkWood', -w / 2, 0, -d / 2, w / 2, 0.08, d / 2, false);
    p.box('darkWood', -w / 2, h - 0.08, -d / 2, w / 2, h, d / 2, false);
    p.box('darkWood', -w / 2, 0, -d / 2, -w / 2 + 0.04, h, d / 2, false);
    p.box('darkWood', w / 2 - 0.04, 0, -d / 2, w / 2, h, d / 2, false);
    p.box('darkWood', -w / 2, 0, -d / 2, w / 2, h, -d / 2 + 0.03, false);
    // Türen (leicht abgesetzt) + Griffe + Lüftungsschlitze
    p.box('darkWood', -w / 2 + 0.02, 0.1, d / 2 - 0.03, -0.005, h - 0.1, d / 2, false);
    p.box('darkWood', 0.005, 0.1, d / 2 - 0.03, w / 2 - 0.02, h - 0.1, d / 2, false);
    p.box('brass', -0.07, 1.0, d / 2, -0.04, 1.15, d / 2 + 0.03, false);
    p.box('brass', 0.04, 1.0, d / 2, 0.07, 1.15, d / 2 + 0.03, false);
    for (let i = 0; i < 4; i++) {
      p.box('blackIron', -0.4, 1.55 + i * 0.06, d / 2, -0.12, 1.57 + i * 0.06, d / 2 + 0.005, false);
      p.box('blackIron', 0.12, 1.55 + i * 0.06, d / 2, 0.4, 1.57 + i * 0.06, d / 2 + 0.005, false);
    }
  }
  collider(p, -w / 2, 0, -d / 2, w / 2, h, d / 2);
  ctx.hides.push({
    type: 'wardrobe', room, inside: p.at(0, 0, 0), exit: p.at(0, 0, d / 2 + 0.55),
    yaw: p.yaw, label: 'Im Schrank verstecken', discoverChance: 0.25,
  });
}

/** Bett – Versteck darunter. double: Doppelbett. */
export function bed(ctx, x, y, z, rot = 0, double = false, room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  const w = double ? 1.6 : 1.0, L = 2.05;
  // Lokal: Kopfende bei z = -L/2 (an der Wand), Fußende z = +L/2
  if (!reg(ctx, 'bed', x, y, z, rot)) {
    p.box('darkWood', -w / 2, 0.3, -L / 2, w / 2, 0.4, L / 2, false);
    p.box('mattress', -w / 2 + 0.04, 0.4, -L / 2 + 0.05, w / 2 - 0.04, 0.6, L / 2 - 0.05, false);
    p.box('fabric', -w / 2 + 0.02, 0.58, -L / 2 + 0.6, w / 2 - 0.02, 0.64, L / 2 - 0.02, false);
    p.box('paper', -w / 2 + 0.1, 0.6, -L / 2 + 0.1, w / 2 - 0.1, 0.72, -L / 2 + 0.5, false);
    p.box('darkWood', -w / 2, 0, -L / 2, w / 2, 1.1, -L / 2 + 0.06, false);
    p.box('darkWood', -w / 2, 0, L / 2 - 0.06, w / 2, 0.7, L / 2, false);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      p.box('darkWood', sx * (w / 2 - 0.05) - 0.04, 0, sz * (L / 2 - 0.05) - 0.04, sx * (w / 2 - 0.05) + 0.04, 0.3, sz * (L / 2 - 0.05) + 0.04, false);
    }
  }
  collider(p, -w / 2, 0, -L / 2, w / 2, 0.65, L / 2);
  ctx.hides.push({
    type: 'bed', room, inside: p.at(0, 0, 0.2), exit: p.at(w / 2 + 0.5, 0, 0.3),
    yaw: p.yaw + Math.PI / 2, label: 'Unter das Bett kriechen', discoverChance: 0.35,
  });
  ctx.slots.push({ pos: p.at(w * 0.2, 0.64, 0.5), room, kind: 'surface' });
}

/** Kommode mit Schubladen. Schubladen werden als Ablageorte ('drawer') registriert. */
export function dresser(ctx, x, y, z, rot = 0, room = '', w = 1.0) {
  const p = placer(ctx.b, x, y, z, rot);
  const d = 0.45, h = 0.9;
  if (!reg(ctx, 'dresser', x, y, z, rot)) {
    p.box('darkWood', -w / 2, 0.05, -d / 2, w / 2, h, d / 2, false);
    // Die oberste Schublade ist ein bewegliches Objekt (siehe world/fixtures.js)
    for (let i = 0; i < 2; i++) {
      const y0 = 0.12 + i * 0.26;
      p.box('darkWood', -w / 2 + 0.04, y0, d / 2, w / 2 - 0.04, y0 + 0.22, d / 2 + 0.02, false);
      p.box('brass', -0.08, y0 + 0.09, d / 2 + 0.02, 0.08, y0 + 0.12, d / 2 + 0.04, false);
    }
  }
  collider(p, -w / 2, 0, -d / 2, w / 2, h, d / 2);
  ctx.slots.push({ pos: p.at(0, h, 0), room, kind: 'surface' });
  ctx.drawers.push({
    room, pos: p.at(0, 0.75, d / 2 + 0.02), yaw: p.yaw, top: p.at(0, h, 0),
    origin: p.at(0, 0, 0), w, d, y0: 0.64, y1: 0.86,
  });
}

export function shelf(ctx, x, y, z, rot = 0, w = 1.2, h = 1.9, mat = 'darkWood', room = '', jars = false) {
  const p = placer(ctx.b, x, y, z, rot);
  const d = 0.35;
  if (!reg(ctx, 'shelf', x, y, z, rot)) {
    p.box(mat, -w / 2, 0, -d / 2, -w / 2 + 0.03, h, d / 2, false);
    p.box(mat, w / 2 - 0.03, 0, -d / 2, w / 2, h, d / 2, false);
    p.box(mat, -w / 2, 0, -d / 2, w / 2, h, -d / 2 + 0.02, false);
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const yy = 0.05 + i * (h - 0.08) / n;
      p.box(mat, -w / 2, yy, -d / 2, w / 2, yy + 0.03, d / 2, false);
      if (i < n) {
        // Bücher / Gläser
        let cx = -w / 2 + 0.06;
        let k = 0;
        while (cx < w / 2 - 0.12) {
          const bw = jars ? 0.1 : 0.04 + ((i * 7 + k * 13) % 5) * 0.01;
          const bh = jars ? 0.16 : 0.2 + ((i * 3 + k * 11) % 4) * 0.025;
          if ((i * 5 + k * 3) % 7 !== 0) {
            const m = jars ? 'glassDark' : ['red', 'darkWood', 'fabric', 'paper'][(i + k) % 4];
            p.box(m, cx, yy + 0.03, -0.12, cx + bw, yy + 0.03 + bh, jars ? 0.0 : 0.1, false);
          }
          cx += bw + (jars ? 0.05 : 0.008);
          k++;
        }
      }
    }
  }
  // Offenes Regal: blockiert die Bewegung, aber nicht die Sicht auf abgelegte Dinge
  p.box(null, -w / 2, 0, -d / 2, w / 2, h, d / 2, true, 'noblock');
  ctx.slots.push({ pos: p.at(w * 0.25, 0.08 + (h - 0.08) / 4 * 2 + 0.03, 0.08), room, kind: 'shelf' });
}

export function fireplace(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'fireplace', x, y, z, rot)) {
    p.box('brick', -0.9, 0, -0.35, -0.5, 1.2, 0.25, false);
    p.box('brick', 0.5, 0, -0.35, 0.9, 1.2, 0.25, false);
    p.box('brick', -0.9, 0.9, -0.35, 0.9, 1.2, 0.25, false);
    p.box('brick', -0.5, 0, -0.35, 0.5, 0.1, -0.3, false);
    p.box('blackIron', -0.5, 0, -0.3, 0.5, 0.9, -0.29, false);
    p.box('darkWood', -1.05, 1.2, -0.38, 1.05, 1.28, 0.35, false);
    p.box('brick', -0.6, 1.28, -0.35, 0.6, 2.8, -0.05, false);
    p.box('concrete', -1.0, 0, 0.25, 1.0, 0.04, 0.6, false);
  }
  collider(p, -0.95, 0, -0.35, 0.95, 1.28, 0.3);
  ctx.slots.push({ pos: p.at(0.6, 1.28, 0), room: ctx.room, kind: 'surface' });
}

export function grandfatherClock(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'clock', x, y, z, rot)) {
    p.box('darkWood', -0.25, 0, -0.18, 0.25, 2.0, 0.18, false);
    p.box('darkWood', -0.28, 2.0, -0.2, 0.28, 2.15, 0.2, false);
    p.box('paper', -0.17, 1.55, 0.18, 0.17, 1.89, 0.19, false);
    p.box('glassDark', -0.12, 0.5, 0.18, 0.12, 1.35, 0.19, false);
    p.box('brass', -0.02, 0.6, 0.19, 0.02, 1.2, 0.2, false);
  }
  collider(p, -0.25, 0, -0.18, 0.25, 2.1, 0.18);
  ctx.anchors.clock = { pos: p.at(0, 1.72, 0.2), yaw: p.yaw };
}

export function counter(ctx, x, y, z, rot = 0, w = 2.4, room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'counter', x, y, z, rot)) {
    p.box('darkWood', -w / 2, 0, -0.3, w / 2, 0.86, 0.3, false);
    p.box('concrete', -w / 2 - 0.02, 0.86, -0.32, w / 2 + 0.02, 0.92, 0.33, false);
    for (let i = 0; i < Math.floor(w / 0.6); i++) {
      const cx = -w / 2 + 0.3 + i * 0.6;
      p.box('darkWood', cx - 0.27, 0.1, 0.3, cx + 0.27, 0.8, 0.32, false);
      p.box('brass', cx - 0.06, 0.7, 0.32, cx + 0.06, 0.72, 0.34, false);
    }
    // Hängeschränke
    p.box('darkWood', -w / 2, 1.5, -0.3, w / 2, 2.2, 0.05, false);
  }
  collider(p, -w / 2, 0, -0.3, w / 2, 0.92, 0.33);
  ctx.slots.push({ pos: p.at(-w * 0.3, 0.92, 0.05), room, kind: 'surface' });
  ctx.slots.push({ pos: p.at(w * 0.3, 0.92, 0.05), room, kind: 'surface' });
}

export function stove(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'stove', x, y, z, rot)) {
    p.box('porcelain', -0.35, 0, -0.3, 0.35, 0.9, 0.3, false);
    p.box('blackIron', -0.3, 0.9, -0.28, 0.3, 0.92, 0.28, false);
    p.box('glassDark', -0.28, 0.2, 0.3, 0.28, 0.65, 0.31, false);
    p.box('porcelain', -0.35, 0.9, -0.3, 0.35, 1.1, -0.25, false);
  }
  collider(p, -0.35, 0, -0.3, 0.35, 0.92, 0.3);
}

export function fridge(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'fridge', x, y, z, rot)) {
    p.box('porcelain', -0.35, 0, -0.33, 0.35, 1.75, 0.33, false);
    p.box('blackIron', 0.25, 0.9, 0.33, 0.28, 1.4, 0.36, false);
    p.box('blackIron', -0.35, 1.2, 0.33, 0.35, 1.21, 0.335, false);
  }
  collider(p, -0.35, 0, -0.33, 0.35, 1.75, 0.33);
  ctx.slots.push({ pos: p.at(0, 1.75, 0), room: ctx.room, kind: 'surface' });
}

export function bathtub(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'bathtub', x, y, z, rot)) {
    p.box('porcelain', -0.85, 0.1, -0.38, 0.85, 0.6, -0.32, false);
    p.box('porcelain', -0.85, 0.1, 0.32, 0.85, 0.6, 0.38, false);
    p.box('porcelain', -0.85, 0.1, -0.38, -0.79, 0.6, 0.38, false);
    p.box('porcelain', 0.79, 0.1, -0.38, 0.85, 0.6, 0.38, false);
    p.box('porcelain', -0.85, 0.1, -0.38, 0.85, 0.15, 0.38, false);
    p.box('red', -0.79, 0.15, -0.32, 0.79, 0.25, 0.32, false); // abgestandenes rostiges Wasser
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      p.box('brass', sx * 0.75 - 0.04, 0, sz * 0.3 - 0.04, sx * 0.75 + 0.04, 0.1, sz * 0.3 + 0.04, false);
    }
  }
  collider(p, -0.85, 0, -0.38, 0.85, 0.6, 0.38);
}

export function toilet(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'toilet', x, y, z, rot)) {
    p.box('porcelain', -0.18, 0, -0.1, 0.18, 0.4, 0.3, false);
    p.box('porcelain', -0.22, 0.4, -0.25, 0.22, 0.85, -0.08, false);
    p.box('darkWood', -0.2, 0.4, -0.08, 0.2, 0.43, 0.32, false);
  }
  collider(p, -0.22, 0, -0.25, 0.22, 0.45, 0.32);
}

export function sink(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'sink', x, y, z, rot)) {
    p.box('porcelain', -0.08, 0, -0.2, 0.08, 0.75, -0.06, false);
    p.box('porcelain', -0.3, 0.75, -0.25, 0.3, 0.88, 0.2, false);
    p.box('glassDark', -0.35, 1.2, -0.25, 0.35, 1.8, -0.23, false); // Spiegel
    p.box('brass', -0.02, 0.88, -0.2, 0.02, 1.0, -0.05, false);
  }
  collider(p, -0.3, 0, -0.25, 0.3, 0.88, 0.2);
  ctx.slots.push({ pos: p.at(0.18, 0.88, 0.05), room: ctx.room, kind: 'surface' });
}

export function boiler(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'boiler', x, y, z, rot)) {
    p.box('metal', -0.6, 0, -0.5, 0.6, 1.8, 0.5, false);
    p.box('blackIron', -0.25, 0.3, 0.5, 0.25, 0.7, 0.52, false);
    p.box('metal', -0.12, 1.8, -0.12, 0.12, 2.75, 0.12, false);
    p.box('metal', -0.6, 2.5, -0.08, -2.0, 2.6, 0.02, false);
    p.box('metal', 0.6, 1.2, -0.05, 1.6, 1.3, 0.05, false);
    p.box('brass', 0.25, 1.3, 0.5, 0.4, 1.45, 0.53, false);
  }
  collider(p, -0.6, 0, -0.5, 0.6, 1.8, 0.5);
}

export function crate(ctx, x, y, z, s = 0.6, room = '') {
  const p = placer(ctx.b, x, y, z, 0);
  if (!reg(ctx, 'crate', x, y, z, 0)) {
    p.box('planks', -s / 2, 0, -s / 2, s / 2, s, s / 2, false);
  }
  collider(p, -s / 2, 0, -s / 2, s / 2, s, s / 2);
  ctx.slots.push({ pos: p.at(0, s, 0), room, kind: 'surface' });
}

export function workbench(ctx, x, y, z, rot = 0, room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'workbench', x, y, z, rot)) {
    p.box('planks', -1, 0.85, -0.35, 1, 0.92, 0.35, false);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      p.box('planks', sx * 0.93 - 0.05, 0, sz * 0.28 - 0.05, sx * 0.93 + 0.05, 0.85, sz * 0.28 + 0.05, false);
    }
    p.box('planks', -1, 0.25, -0.3, 1, 0.28, 0.3, false);
    p.box('planks', -1, 0.92, -0.37, 1, 1.9, -0.33, false); // Lochwand
    p.box('metal', -0.6, 1.3, -0.33, -0.3, 1.34, -0.3, false);
    p.box('metal', 0.2, 1.5, -0.33, 0.25, 1.75, -0.3, false);
  }
  collider(p, -1, 0, -0.37, 1, 0.92, 0.35);
  ctx.slots.push({ pos: p.at(-0.4, 0.92, 0.05), room, kind: 'surface' });
  ctx.slots.push({ pos: p.at(0.5, 0.92, 0.1), room, kind: 'surface' });
}

export function trunk(ctx, x, y, z, rot = 0, room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'trunk', x, y, z, rot)) {
    p.box('darkWood', -0.5, 0, -0.3, 0.5, 0.5, 0.3, false);
    p.box('brass', -0.52, 0.42, -0.32, 0.52, 0.46, 0.32, false);
    p.box('brass', -0.05, 0.3, 0.3, 0.05, 0.42, 0.33, false);
  }
  collider(p, -0.52, 0, -0.32, 0.52, 0.5, 0.32);
  ctx.slots.push({ pos: p.at(0, 0.5, 0), room, kind: 'surface' });
}

export function rockingChair(ctx, x, y, z, rot = 0) {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'rockingChair', x, y, z, rot)) {
    p.box('darkWood', -0.25, 0.05, -0.4, -0.21, 0.09, 0.4, false);
    p.box('darkWood', 0.21, 0.05, -0.4, 0.25, 0.09, 0.4, false);
    p.box('darkWood', -0.25, 0.42, -0.25, 0.25, 0.46, 0.25, false);
    p.box('darkWood', -0.25, 0.09, -0.02, 0.25, 0.42, 0.02, false);
    p.box('darkWood', -0.25, 0.46, -0.28, 0.25, 1.1, -0.24, false);
  }
  collider(p, -0.25, 0, -0.4, 0.25, 0.5, 0.4);
}

export function toyBox(ctx, x, y, z, rot = 0, room = '') {
  const p = placer(ctx.b, x, y, z, rot);
  if (!reg(ctx, 'toyBox', x, y, z, rot)) {
    p.box('red', -0.4, 0, -0.25, 0.4, 0.45, 0.25, false);
    p.box('porcelain', -0.15, 0.45, -0.1, 0.05, 0.6, 0.1, false); // Bauklötze
    p.box('fabric', 0.1, 0.45, -0.12, 0.3, 0.7, 0.08, false); // Teddy
  }
  collider(p, -0.4, 0, -0.25, 0.4, 0.45, 0.25);
  ctx.slots.push({ pos: p.at(-0.25, 0.45, 0.05), room, kind: 'surface' });
}

export function coatRack(ctx, x, y, z) {
  const p = placer(ctx.b, x, y, z, 0);
  if (!reg(ctx, 'coatRack', x, y, z, 0)) {
    p.box('darkWood', -0.03, 0, -0.03, 0.03, 1.8, 0.03, false);
    p.box('darkWood', -0.2, 0, -0.03, 0.2, 0.04, 0.03, false);
    p.box('darkWood', -0.03, 0, -0.2, 0.03, 0.04, 0.2, false);
    p.box('fabric', -0.2, 1.0, -0.1, 0.05, 1.7, 0.1, false); // Mantel
  }
  collider(p, -0.15, 0, -0.15, 0.15, 1.8, 0.15);
}

/** Abgedecktes Möbelstück (Laken) – Kellerstimmung */
export function sheetCovered(ctx, x, y, z, w, h, d) {
  const p = placer(ctx.b, x, y, z, 0);
  if (!reg(ctx, 'sheet', x, y, z, 0)) {
    p.box('paper', -w / 2, 0, -d / 2, w / 2, h, d / 2, false);
    p.box('paper', -w / 2 - 0.03, 0, -d / 2 - 0.03, w / 2 + 0.03, 0.4, d / 2 + 0.03, false);
  }
  collider(p, -w / 2, 0, -d / 2, w / 2, h, d / 2);
}
