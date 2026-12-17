/**
 * Einfache, schnelle Kollisionswelt aus achsenparallelen Boxen (AABB).
 * Reicht für ein Haus mit rechtwinkligen Wänden, Treppenstufen und Möbeln.
 * Statische Boxen liegen in einem räumlichen Gitter (Broadphase), dynamische
 * Boxen (Türen, Luken) in einer kleinen separaten Liste und können an/aus.
 */
const CELL = 2;

export class CollisionWorld {
  constructor() {
    this.cells = new Map();
    this.dynamic = [];
    this._stamp = 0;
  }

  _key(cx, cz) { return cx * 73856093 ^ cz * 19349663; }

  /** Statische Box hinzufügen. min/max: [x,y,z]. tag: optionaler Name. */
  addStatic(min, max, tag = '') {
    const box = { min, max, tag, enabled: true, _s: 0 };
    const x0 = Math.floor(min[0] / CELL), x1 = Math.floor(max[0] / CELL);
    const z0 = Math.floor(min[2] / CELL), z1 = Math.floor(max[2] / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const k = this._key(x, z);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(box);
      }
    }
    return box;
  }

  /** Dynamische Box (z. B. Tür) – enabled kann jederzeit umgeschaltet werden. */
  addDynamic(min, max, tag = '') {
    const box = { min, max, tag, enabled: true, _s: 0 };
    this.dynamic.push(box);
    return box;
  }

  removeDynamic(box) {
    const i = this.dynamic.indexOf(box);
    if (i >= 0) this.dynamic.splice(i, 1);
  }

  /** Liefert alle aktiven Boxen, die den XZ-Bereich berühren. */
  query(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0;
    const s = ++this._stamp;
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL), z1 = Math.floor(maxZ / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const list = this.cells.get(this._key(x, z));
        if (!list) continue;
        for (const b of list) {
          if (b._s === s || !b.enabled) continue;
          b._s = s;
          out.push(b);
        }
      }
    }
    for (const b of this.dynamic) if (b.enabled) out.push(b);
    return out;
  }

  /** Prüft, ob ein Zylinder (als Box angenähert) frei ist. Gibt störende Box oder null zurück. */
  blocked(x, feet, z, r, h) {
    const list = this.query(x - r, z - r, x + r, z + r, _tmp);
    for (const b of list) {
      if (x + r > b.min[0] && x - r < b.max[0] && z + r > b.min[2] && z - r < b.max[2] &&
          feet + 0.01 < b.max[1] && feet + h > b.min[1]) return b;
    }
    return null;
  }

  /** Höchste Oberkante aller Boxen, die den Körper überlappen. */
  highestOverlapTop(x, feet, z, r, h) {
    const list = this.query(x - r, z - r, x + r, z + r, _tmp);
    let top = -Infinity;
    for (const b of list) {
      if (x + r > b.min[0] && x - r < b.max[0] && z + r > b.min[2] && z - r < b.max[2] &&
          feet + 0.01 < b.max[1] && feet + h > b.min[1] && b.max[1] > top) top = b.max[1];
    }
    return top;
  }

  /** Höchste Oberkante unter dem Fußpunkt (nur Boxen, deren Oberkante <= maxY). */
  groundHeight(x, z, r, maxY) {
    const rr = r * 0.95;
    const list = this.query(x - rr, z - rr, x + rr, z + rr, _tmp);
    let best = -Infinity;
    for (const b of list) {
      if (x + rr > b.min[0] && x - rr < b.max[0] && z + rr > b.min[2] && z - rr < b.max[2] &&
          b.max[1] <= maxY && b.max[1] > best) best = b.max[1];
    }
    return best;
  }

  /**
   * Strahltest gegen die Boxen (Slab-Methode) – für Sichtlinien der Kreatur
   * und Geräuschdämpfung. Gibt true zurück, wenn etwas zwischen a und b liegt.
   */
  segmentBlocked(ax, ay, az, bx, by, bz, staticOnly = false) {
    const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
    const list = this.query(minX, minZ, maxX, maxZ, _tmp2);
    if (staticOnly) {
      for (let i = list.length - 1; i >= 0; i--) if (this.dynamic.includes(list[i])) list.splice(i, 1);
    }
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    for (const b of list) {
      let t0 = 0, t1 = 1;
      let ok = true;
      for (let i = 0; i < 3 && ok; i++) {
        const o = i === 0 ? ax : i === 1 ? ay : az;
        const d = i === 0 ? dx : i === 1 ? dy : dz;
        if (Math.abs(d) < 1e-9) {
          if (o < b.min[i] || o > b.max[i]) ok = false;
        } else {
          let ta = (b.min[i] - o) / d, tb = (b.max[i] - o) / d;
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) ok = false;
        }
      }
      if (ok && b.tag !== 'noblock') return true;
    }
    return false;
  }
}
const _tmp = [];
const _tmp2 = [];

/**
 * Bewegt einen Charakter (Fußpunkt pos) mit Stufen-Steigen und Schwerkraft.
 * state: { vy, grounded }. Gibt die tatsächlich zurückgelegte Strecke zurück.
 */
export function moveCharacter(world, pos, dx, dz, dt, state, r, h, stepH = 0.36) {
  const sx = pos.x, sz = pos.z;
  // In kleinen Teilschritten bewegen, damit nichts durch dünne Wände tunnelt
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  for (let s = 0; s < steps; s++) {
    resolveAxis(world, pos, dx / steps, 0, state, r, h, stepH);
    resolveAxis(world, pos, 0, dz / steps, state, r, h, stepH);
  }
  // Vertikal
  state.vy -= 18 * dt;
  const ground = world.groundHeight(pos.x, pos.z, r, pos.y + 0.05);
  let ny = pos.y + state.vy * dt;
  if (state.grounded && ground > -Infinity && pos.y - ground <= stepH + 0.05 && state.vy <= 0) {
    ny = ground; // Treppe abwärts: am Boden „kleben“
  }
  if (ny <= ground) {
    ny = ground; state.vy = 0; state.grounded = true;
  } else {
    state.grounded = false;
  }
  pos.y = ny;
  return Math.hypot(pos.x - sx, pos.z - sz);
}

function resolveAxis(world, pos, dx, dz, state, r, h, stepH) {
  if (Math.abs(dx) < 1e-7) dx = 0;
  if (Math.abs(dz) < 1e-7) dz = 0;
  if (dx === 0 && dz === 0) return;
  pos.x += dx; pos.z += dz;
  for (let iter = 0; iter < 4; iter++) {
    const b = world.blocked(pos.x, pos.y, pos.z, r, h);
    if (!b) return;
    // Stufe hochsteigen: höchste überlappende Oberkante muss innerhalb stepH liegen
    const top = world.highestOverlapTop(pos.x, pos.y, pos.z, r, h);
    const rise = top - pos.y;
    if (rise > 0 && rise <= stepH && state.grounded && !world.blocked(pos.x, top + 0.001, pos.z, r, h)) {
      pos.y = top;
      continue;
    }
    // Eindringtiefe je Achse – entlang der Bewegungsachse zurückschieben, falls
    // plausibel; sonst minimale Verschiebung (verhindert „Durch-die-Wand-Schieben“)
    const penX = dx > 0 ? pos.x + r - b.min[0] : dx < 0 ? b.max[0] - (pos.x - r) : Infinity;
    const penZ = dz > 0 ? pos.z + r - b.min[2] : dz < 0 ? b.max[2] - (pos.z - r) : Infinity;
    const limit = Math.abs(dx) + Math.abs(dz) + 0.02;
    if (penX <= limit) { pos.x -= Math.sign(dx) * (penX + 1e-4); continue; }
    if (penZ <= limit) { pos.z -= Math.sign(dz) * (penZ + 1e-4); continue; }
    // Bereits feststeckend: kleinste Auflösung in x oder z wählen
    const ox1 = pos.x + r - b.min[0], ox2 = b.max[0] - (pos.x - r);
    const oz1 = pos.z + r - b.min[2], oz2 = b.max[2] - (pos.z - r);
    const m = Math.min(ox1, ox2, oz1, oz2);
    if (m === ox1) pos.x -= ox1 + 1e-4;
    else if (m === ox2) pos.x += ox2 + 1e-4;
    else if (m === oz1) pos.z -= oz1 + 1e-4;
    else pos.z += oz2 + 1e-4;
  }
}
