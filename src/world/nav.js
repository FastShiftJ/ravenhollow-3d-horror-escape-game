/**
 * Wegpunkt-Netz für die Kreatur.
 *
 * Das Netz wird beim Laden automatisch aus der Kollisionswelt erzeugt:
 *  1. Rasterpunkte (Abstand 0,8 m) auf jeder Ebene, die frei sind und Boden haben
 *  2. Kanten zwischen benachbarten Punkten, wenn der Weg dazwischen frei ist
 *  3. Zusatzpunkte vor/hinter jeder Tür sowie Treppen und Dachbodenleiter
 *
 * Kanten, die durch eine Türöffnung führen, tragen die Tür-ID: Die KI prüft zur
 * Laufzeit, ob die Tür verschlossen ist (unpassierbar) oder nur zu (öffnen).
 * Die Leiter zum Dachboden ist nur passierbar, wenn die Luke offen ist.
 *
 * Bewusst einfach gehalten (kein Navmesh), damit die Daten auch für eigene,
 * später per GLB eingesetzte Häuser leicht erzeugt oder per Hand ergänzt werden können.
 */
import { DOOR_DEFS, LAYOUT, levelOf, roomAt } from './house.js';

const SPACING = 0.8;
const RADIUS = 0.28; // Freiraum der Kreatur
const HEIGHT = 1.8;

export class NavGraph {
  constructor() {
    this.nodes = []; // { id, x, y, z, level, room, edges: [{ to, cost, door?, hatch? }] }
  }

  addNode(x, y, z) {
    const n = { id: this.nodes.length, x, y, z, level: levelOf(y + 0.1), room: roomAt(x, y + 0.1, z)?.id ?? '', edges: [] };
    this.nodes.push(n);
    return n;
  }

  link(a, b, extra = {}) {
    if (a === b || a.edges.some((e) => e.to === b.id)) return;
    const cost = Math.hypot(a.x - b.x, (a.y - b.y) * 1.5, a.z - b.z) * (extra.costMul ?? 1);
    a.edges.push({ to: b.id, cost, ...extra });
    b.edges.push({ to: a.id, cost, ...extra });
  }

  /** Nächster Knoten zu einem Punkt (bevorzugt mit freier Sicht, gleiche Ebene). */
  nearest(x, y, z, world = null) {
    const lv = levelOf(y + 0.1);
    let best = null, bestD = Infinity, fallback = null, fallbackD = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + ((n.y - y) * 2) ** 2 + (n.z - z) ** 2;
      if (d < fallbackD) { fallbackD = d; fallback = n; }
      if (n.level !== lv || d >= bestD) continue;
      if (world && d > 0.04 && world.segmentBlocked(x, y + 0.6, z, n.x, n.y + 0.6, n.z, true)) continue;
      best = n; bestD = d;
    }
    return best ?? fallback;
  }

  /**
   * A*-Suche. canPass(edge) entscheidet zur Laufzeit über Türen und Luke.
   * @returns {number[]|null} Knoten-IDs ohne Startknoten
   */
  findPath(startId, goalId, canPass = () => true) {
    if (startId === goalId) return [];
    const N = this.nodes;
    const goal = N[goalId];
    const h = (n) => Math.hypot(n.x - goal.x, (n.y - goal.y) * 1.5, n.z - goal.z);
    const g = new Map([[startId, 0]]);
    const came = new Map();
    const open = new MinHeap();
    open.push(startId, h(N[startId]));
    const closed = new Set();
    while (open.size) {
      const cur = open.pop();
      if (cur === goalId) {
        const path = [];
        for (let c = goalId; c !== startId; c = came.get(c)) path.push(c);
        return path.reverse();
      }
      if (closed.has(cur)) continue;
      closed.add(cur);
      const gc = g.get(cur);
      for (const e of N[cur].edges) {
        if (closed.has(e.to) || !canPass(e)) continue;
        const ng = gc + e.cost;
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng);
          came.set(e.to, cur);
          open.push(e.to, ng + h(N[e.to]));
        }
      }
    }
    return null;
  }

  /** Alle Knoten innerhalb einer Weglänge (für die Suche in der Umgebung). */
  within(startId, maxCost, canPass = () => true) {
    const dist = new Map([[startId, 0]]);
    const queue = [startId];
    while (queue.length) {
      const cur = queue.shift();
      for (const e of this.nodes[cur].edges) {
        if (!canPass(e)) continue;
        const d = dist.get(cur) + e.cost;
        if (d <= maxCost && d < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, d);
          queue.push(e.to);
        }
      }
    }
    return [...dist.keys()];
  }
}

/** Kleiner Binär-Heap für A*. */
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(v, p) {
    const a = this.a;
    a.push([p, v]);
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (a[j][0] <= a[i][0]) break;
      [a[i], a[j]] = [a[j], a[i]];
      i = j;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top[1];
  }
}

/** Welche Tür (falls eine) kreuzt die Strecke a→b auf derselben Ebene? */
function doorOnSegment(a, b) {
  for (const d of DOOR_DEFS) {
    if (d.level !== a.level || d.front) continue;
    const w = (d.w ?? 0.9) / 2;
    const [pa, pb, qa, qb] = d.axis === 'x' ? [a.z, b.z, a.x, b.x] : [a.x, b.x, a.z, b.z];
    if ((pa - d.fixed) * (pb - d.fixed) >= 0) continue;
    const t = (d.fixed - pa) / (pb - pa);
    const q = qa + t * (qb - qa);
    if (Math.abs(q - d.c) < w + 0.05) return d.id;
  }
  return null;
}

/**
 * Baut das Netz aus der Kollisionswelt des Hauses.
 * @param {object} house Ergebnis von buildHouse
 */
export function buildNav(house) {
  const world = house.world;
  const nav = new NavGraph();
  // Dynamische Kollider (Türen, Leiter, Luke) für den Aufbau ignorieren
  const saved = world.dynamic.map((b) => b.enabled);
  for (const b of world.dynamic) b.enabled = false;

  const free = (x, y, z) => !world.blocked(x, y, z, RADIUS, HEIGHT)
    && Math.abs(world.groundHeight(x, z, RADIUS, y + 0.05) - y) < 0.06;
  const clearPath = (a, b) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / 0.2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!free(a.x + (b.x - a.x) * t, a.y, a.z + (b.z - a.z) * t)) return false;
    }
    return true;
  };

  // 1. Rasterpunkte je Ebene
  const def = house.def ?? LAYOUT;
  const grid = new Map(); // "lv:i:j" → node
  for (const lv of def.slabLevels) {
    for (let i = 0; 0.4 + i * SPACING < def.W; i++) {
      for (let j = 0; 0.4 + j * SPACING < def.D; j++) {
        const x = 0.4 + i * SPACING, z = 0.4 + j * SPACING;
        // Nur innerhalb echter Räume (nicht hinter den Kniestöcken des Dachbodens)
        if (roomAt(x, lv + 0.1, z) && free(x, lv, z)) grid.set(`${lv}:${i}:${j}`, nav.addNode(x, lv, z));
      }
    }
  }
  // 2. Kanten zu den 8 Nachbarn
  for (const [key, n] of grid) {
    const [lv, i, j] = key.split(':').map(Number);
    for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const m = grid.get(`${lv}:${i + di}:${j + dj}`);
      if (!m || !clearPath(n, m)) continue;
      const door = doorOnSegment(n, m);
      nav.link(n, m, door ? { door } : {});
    }
  }
  const gridNodes = [...grid.values()];
  const attach = (node, maxDist = 1.4) => {
    for (const m of gridNodes) {
      if (m.level !== node.level) continue;
      if (Math.hypot(m.x - node.x, m.z - node.z) > maxDist) continue;
      if (!clearPath(node, m)) continue;
      const door = doorOnSegment(node, m);
      nav.link(node, m, door ? { door } : {});
    }
  };

  // 3. Türknoten (vor und hinter jeder Tür)
  for (const d of DOOR_DEFS) {
    if (d.front || d.id === 'cellar') continue;
    const off = 0.6;
    const p = d.axis === 'x'
      ? [[d.c, d.fixed - off], [d.c, d.fixed + off]]
      : [[d.fixed - off, d.c], [d.fixed + off, d.c]];
    const [a, b] = p.map(([x, z]) => nav.addNode(x, d.level, z));
    nav.link(a, b, { door: d.id });
    attach(a); attach(b);
  }

  // Kellertreppe: Flur → (Kellertür) → oberste Stufe → Kellerboden
  const cd = DOOR_DEFS.find((d) => d.id === 'cellar');
  const cellarHall = nav.addNode(cd.c, 0, 9.6);
  const cellarTop = nav.addNode(cd.c, -0.2, 8.75);
  const cellarFoot = nav.addNode(cd.c, -3, 3.5);
  nav.link(cellarHall, cellarTop, { door: 'cellar' });
  nav.link(cellarTop, cellarFoot, { stairs: true });
  attach(cellarHall); attach(cellarFoot);
  cellarTop.level = 0; // gilt als Erdgeschoss (oben an der Treppe)

  // Haupttreppen (EG → OG, OG → 2. OG)
  for (const s of def.stairs) {
    if (s.style !== 'main') continue;
    const x = (s.x0 + s.x1) / 2;
    const foot = nav.addNode(x, s.yLow, s.zLow - 0.6);
    const top = nav.addNode(x, s.yHigh, s.zHigh + 0.6);
    nav.link(foot, top, { stairs: true });
    attach(foot); attach(top);
  }

  // Klappleiter zum Dachboden (nur bei offener Luke)
  const H = def.hatch;
  const ladderFoot = nav.addNode(H.cx, H.y, H.z1 + 0.55);
  const ladderTop = nav.addNode(H.cx, H.y + 3, H.z0 - 0.4);
  nav.link(ladderFoot, ladderTop, { hatch: true, costMul: 1.8 });
  attach(ladderFoot); attach(ladderTop);

  world.dynamic.forEach((b, i) => { b.enabled = saved[i]; });

  // Winzige, abgeschnittene Inseln (z. B. hinter Möbeln) entfernen
  pruneIslands(nav);
  return nav;
}

/** Entfernt Zusammenhangskomponenten mit weniger als 4 Knoten. */
function pruneIslands(nav) {
  const comp = new Array(nav.nodes.length).fill(-1);
  const sizes = [];
  for (const n of nav.nodes) {
    if (comp[n.id] >= 0) continue;
    const c = sizes.length;
    let size = 0;
    const stack = [n.id];
    comp[n.id] = c;
    while (stack.length) {
      const cur = stack.pop();
      size++;
      for (const e of nav.nodes[cur].edges) {
        if (comp[e.to] < 0) { comp[e.to] = c; stack.push(e.to); }
      }
    }
    sizes.push(size);
  }
  const keep = nav.nodes.filter((n) => sizes[comp[n.id]] >= 4);
  const remap = new Map(keep.map((n, i) => [n.id, i]));
  for (const n of keep) {
    n.id = remap.get(n.id);
    n.edges = n.edges.filter((e) => remap.has(e.to)).map((e) => ({ ...e, to: remap.get(e.to) }));
  }
  nav.nodes = keep;
  nav.components = sizes.filter((s) => s >= 4).length;
}
