/**
 * Deterministische Zufallszahlen. Jede Runde wird über einen Seed
 * (vom Host erzeugt) reproduzierbar, damit alle Clients dieselbe Welt sehen.
 */

/** Wandelt einen beliebigen String in einen 32-Bit-Seed um (FNV-1a). */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 – schneller, guter PRNG mit 32-Bit-Zustand. */
export function createRng(seed) {
  let a = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** Gleitkommazahl in [min, max) */
    range: (min, max) => min + (max - min) * next(),
    /** Ganzzahl in [min, max] */
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    /** Zufälliges Element */
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    /** Fisher-Yates-Mischen (in-place, gibt Array zurück) */
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
  };
}

/** Erzeugt einen neuen zufälligen Seed (nur der Host ruft das auf). */
export function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}
