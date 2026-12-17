/**
 * Prozedurale PBR-Texturen (Farbe + Höhenkarte für Bump-Mapping), komplett
 * im Browser per Canvas erzeugt – keine Downloads nötig. Jede Textur lässt sich
 * später durch echte Bilddateien ersetzen (siehe MATERIAL_OVERRIDES in materials.js).
 */
import * as THREE from 'three';
import { createRng } from '../util/rng.js';

/* ---------- Value-Noise mit FBM ---------- */
function makeNoise(seed) {
  const rng = createRng(seed);
  const N = 256;
  const perm = new Uint8Array(N * 2);
  const vals = new Float32Array(N);
  for (let i = 0; i < N; i++) { perm[i] = i; vals[i] = rng.next(); }
  for (let i = N - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < N; i++) perm[i + N] = perm[i];
  const fade = (t) => t * t * (3 - 2 * t);
  // Periodisch mit Periode p (für kachelbare Texturen)
  const noise = (x, y, p = 256) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p;
    const x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
    const v = (a, b) => vals[perm[(perm[a & 255] + b) & 255]];
    const u = fade(xf), w = fade(yf);
    const a = v(x0, y0) + (v(x1, y0) - v(x0, y0)) * u;
    const b = v(x0, y1) + (v(x1, y1) - v(x0, y1)) * u;
    return a + (b - a) * w;
  };
  const fbm = (x, y, oct = 4, p = 256) => {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) {
      s += noise(x * f, y * f, p * f) * amp;
      norm += amp; amp *= 0.5; f *= 2;
    }
    return s / norm;
  };
  return { noise, fbm };
}

/**
 * Erzeugt eine Farb- und eine Höhen-Textur. fn(u, v) liefert [r, g, b, h] in 0..1.
 */
function generate(size, fn) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hc = document.createElement('canvas');
  hc.width = hc.height = size;
  const hctx = hc.getContext('2d');
  const himg = hctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, h] = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      img.data[i] = clamp255(r); img.data[i + 1] = clamp255(g); img.data[i + 2] = clamp255(b); img.data[i + 3] = 255;
      const hv = clamp255(h);
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  return { color: c, height: hc };
}
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/* ---------- Einzelne Generatoren ---------- */
const GENERATORS = {
  /** Alte Holzdielen, längs zur U-Achse */
  woodFloor(n) {
    const rows = 6;
    const offs = Array.from({ length: rows }, (_, i) => (n.noise(i * 7.3, 3.1) * 0.9));
    const tint = Array.from({ length: rows }, (_, i) => 0.75 + n.noise(i * 3.7, 9.2) * 0.5);
    return (u, v) => {
      const row = Math.floor(v * rows);
      const lv = v * rows - row;
      const lu = (u + offs[row]) % 1;
      const joint = Math.min(lu * 2 % 1, 1 - (lu * 2 % 1));
      const grain = n.fbm(u * 3 + row * 11, lv * 1.5 + row * 3, 4, 3 * 8);
      const lines = 0.5 + 0.5 * Math.sin((u * 40 + grain * 12 + row * 5) * Math.PI);
      const seam = smooth(0, 0.04, Math.min(lv, 1 - lv)) * smooth(0, 0.006, joint);
      const dirt = n.fbm(u * 4, v * 4, 4, 4);
      const t = tint[row] * (0.75 + 0.25 * lines) * (0.6 + 0.5 * dirt);
      const k = seam * 0.85 + 0.15;
      return [0.33 * t * k, 0.21 * t * k, 0.13 * t * k, seam * (0.7 + 0.3 * lines)];
    };
  },
  /** Verblasste Damast-Tapete mit Wasserflecken */
  wallpaper(n) {
    return (u, v) => {
      const stripe = 0.5 + 0.5 * Math.cos(u * Math.PI * 16);
      // Rauten-Muster
      const du = Math.abs(((u * 8) % 1) - 0.5), dv = Math.abs(((v * 6) % 1) - 0.5);
      const diamond = smooth(0.32, 0.28, du + dv * 0.8);
      const stain = smooth(0.45, 0.75, n.fbm(u * 3, v * 3, 5, 3));
      const grime = n.fbm(u * 16, v * 16, 3, 16);
      const drip = smooth(0.62, 0.8, n.fbm(u * 24, v * 1.5, 3, 24)) * smooth(0.2, 1, v);
      let r = 0.34 + 0.04 * stripe + 0.08 * diamond;
      let g = 0.36 + 0.04 * stripe + 0.07 * diamond;
      let b = 0.27 + 0.02 * stripe + 0.04 * diamond;
      const d = (1 - 0.45 * stain) * (0.85 + 0.25 * grime) * (1 - 0.3 * drip);
      r = r * d + stain * 0.05; g *= d; b *= d * 0.92;
      return [r, g, b, 0.5 + 0.2 * diamond - 0.3 * stain + 0.1 * grime];
    };
  },
  /** Putz/Decke */
  plaster(n) {
    return (u, v) => {
      const f = n.fbm(u * 8, v * 8, 5, 8);
      const stain = smooth(0.55, 0.8, n.fbm(u * 2 + 5, v * 2, 4, 2));
      const crack = smooth(0.006, 0, Math.abs(n.fbm(u * 5, v * 5, 4, 5) - 0.5)) * smooth(0.45, 0.6, n.fbm(u * 2 + 7, v * 2, 3, 2));
      const c = (0.62 + 0.15 * f) * (1 - 0.35 * stain) * (1 - 0.35 * crack);
      return [c, c * 0.97, c * 0.9, f - crack * 0.8];
    };
  },
  /** Fliesen (Küche/Bad) */
  tiles(n) {
    const cells = 8;
    return (u, v) => {
      const cu = u * cells, cv = v * cells;
      const fu = cu % 1, fv = cv % 1;
      const grout = Math.min(fu, 1 - fu, fv, 1 - fv);
      const g = smooth(0.02, 0.05, grout);
      const tid = Math.floor(cu) * 13 + Math.floor(cv) * 7;
      const tint = 0.85 + 0.15 * n.noise(tid * 0.37, tid * 0.11);
      const dirt = n.fbm(u * 6, v * 6, 4, 6);
      const checker = (Math.floor(cu) + Math.floor(cv)) % 2 ? 1 : 0.78;
      const base = tint * checker * (0.8 + 0.2 * dirt);
      const r = mix(0.2, 0.78 * base, g), gg = mix(0.18, 0.77 * base, g), b = mix(0.15, 0.72 * base, g);
      return [r, gg, b, g * 0.9 + dirt * 0.1];
    };
  },
  /** Beton (Keller) */
  concrete(n) {
    return (u, v) => {
      const f = n.fbm(u * 6, v * 6, 5, 6);
      const speck = n.noise(u * 180, v * 180, 180) > 0.82 ? 0.85 : 1;
      const wet = smooth(0.5, 0.75, n.fbm(u * 2, v * 2 + 3, 4, 2));
      const c = (0.35 + 0.2 * f) * speck * (1 - 0.35 * wet);
      return [c, c * 0.98, c * 0.95, f * speck];
    };
  },
  /** Ziegel (Kellerwände, Kamin) */
  brick(n) {
    const rows = 8, cols = 4;
    return (u, v) => {
      const row = Math.floor(v * rows);
      const off = row % 2 ? 0.5 / cols : 0;
      const cu = ((u + off) * cols) % 1, cv = (v * rows) % 1;
      const mortar = smooth(0.03, 0.08, Math.min(cu, 1 - cu) * 2) * smooth(0.05, 0.12, Math.min(cv, 1 - cv));
      const id = row * 17 + Math.floor((u + off) * cols);
      const tint = 0.7 + 0.3 * n.noise(id * 0.71, id * 0.3);
      const f = n.fbm(u * 10, v * 10, 4, 10);
      const soot = smooth(0.5, 0.8, n.fbm(u * 2, v * 2, 3, 2));
      const k = (1 - 0.5 * soot) * (0.8 + 0.3 * f);
      const r = mix(0.3, 0.42 * tint, mortar) * k, g = mix(0.29, 0.2 * tint, mortar) * k, b = mix(0.26, 0.15 * tint, mortar) * k;
      return [r, g, b, mortar * 0.8 + f * 0.2];
    };
  },
  /** Dunkles Möbelholz */
  darkWood(n) {
    return (u, v) => {
      const grain = n.fbm(u * 2, v * 12, 4, 2);
      const lines = 0.5 + 0.5 * Math.sin((v * 60 + grain * 20) * Math.PI);
      const c = 0.6 + 0.4 * lines;
      return [0.2 * c, 0.12 * c, 0.07 * c, lines * 0.5 + grain * 0.5];
    };
  },
  /** Stoff (Sofa, Bett) */
  fabric(n) {
    return (u, v) => {
      const weave = 0.5 + 0.25 * (Math.sin(u * 512 * Math.PI) + Math.sin(v * 512 * Math.PI));
      const f = n.fbm(u * 5, v * 5, 4, 5);
      const stain = smooth(0.6, 0.8, n.fbm(u * 3 + 9, v * 3, 4, 3));
      const c = (0.75 + 0.25 * weave) * (0.7 + 0.4 * f) * (1 - 0.4 * stain);
      return [0.36 * c, 0.15 * c, 0.13 * c, weave];
    };
  },
  /** Rostiges Metall (Heizkessel, Rohre) */
  metal(n) {
    return (u, v) => {
      const f = n.fbm(u * 6, v * 6, 5, 6);
      const rust = smooth(0.45, 0.7, n.fbm(u * 4 + 2, v * 4, 5, 4));
      const scratch = n.noise(u * 300, v * 4, 300) > 0.9 ? 1.15 : 1;
      const r = mix(0.35, 0.38, rust) * (0.8 + 0.3 * f) * scratch;
      const g = mix(0.36, 0.18, rust) * (0.8 + 0.3 * f) * scratch;
      const b = mix(0.38, 0.09, rust) * (0.8 + 0.3 * f) * scratch;
      return [r, g, b, rust * 0.6 + f * 0.4];
    };
  },
  /** Bretter (Barrikaden, Dachboden) – grob, verwittert */
  planks(n) {
    return (u, v) => {
      const grain = n.fbm(u * 1.5, v * 20, 4, 2);
      const lines = 0.5 + 0.5 * Math.sin((v * 30 + grain * 14) * Math.PI);
      const weather = n.fbm(u * 8, v * 8, 4, 8);
      const c = (0.55 + 0.25 * lines) * (0.6 + 0.5 * weather);
      return [0.38 * c, 0.3 * c, 0.22 * c, lines * 0.6 + weather * 0.4];
    };
  },
};

/** Liste aller Texturnamen – wird vom Ladebildschirm für den Fortschritt genutzt. */
export const TEXTURE_NAMES = Object.keys(GENERATORS);

/**
 * Erzeugt eine Textur asynchron (gibt dem Browser zwischen Texturen Luft,
 * damit der Ladebalken flüssig bleibt).
 */
export async function createTexture(name, size, anisotropy = 4) {
  const n = makeNoise(name.length * 7919 + name.charCodeAt(0));
  const { color, height } = generate(size, GENERATORS[name](n));
  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(height);
  for (const t of [map, bump]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
  }
  await new Promise((r) => setTimeout(r, 0));
  return { map, bump };
}
