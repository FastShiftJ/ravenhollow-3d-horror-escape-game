/**
 * StaticBuilder sammelt alle unbeweglichen Hausteile, sortiert nach Material,
 * und verschmilzt sie am Ende zu wenigen Meshes (wenige Draw-Calls = hohe FPS).
 * Gleichzeitig werden Kollisionsboxen in der CollisionWorld registriert.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export class StaticBuilder {
  constructor(world) {
    this.world = world;
    this.parts = new Map(); // matKey -> BufferGeometry[]
  }

  /**
   * Box über Min/Max-Ecken. UVs werden aus Weltkoordinaten berechnet
   * (Box-Mapping), damit Texturen nahtlos und maßstabsgetreu sind.
   */
  box(mat, x0, y0, z0, x1, y1, z1, collide = true, tag = '') {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    if (mat) {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      worldUV(g);
      this.add(mat, g);
    }
    if (collide) this.world.addStatic([x0, y0, z0], [x1, y1, z1], tag);
  }

  /** Beliebige Geometrie (wird kopiert und mit Matrix transformiert). */
  geometry(mat, geo, matrix, useWorldUV = false) {
    const g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (useWorldUV) worldUV(g);
    this.add(mat, g);
  }

  add(mat, g) {
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }

  /** Verschmilzt alles zu Meshes und hängt sie an parent. */
  build(parent, materials) {
    const meshes = [];
    for (const [key, list] of this.parts) {
      const norm = list.map((g) => {
        let n = g.index ? g.toNonIndexed() : g;
        n.clearGroups();
        for (const name of Object.keys(n.attributes)) {
          if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name);
        }
        return n;
      });
      const merged = mergeGeometries(norm, false);
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, materials[key]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'static_' + key;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
      meshes.push(mesh);
      list.forEach((g) => g.dispose());
    }
    this.parts.clear();
    return meshes;
  }
}

/** Setzt UVs anhand der Weltposition je nach Flächen-Normalen. */
export function worldUV(g) {
  const pos = g.attributes.position, nor = g.attributes.normal;
  const uv = g.attributes.uv ?? new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny >= nx && ny >= nz) uv.setXY(i, x, z);
    else if (nx >= nz) uv.setXY(i, z, y);
    else uv.setXY(i, x, y);
  }
  g.setAttribute('uv', uv);
  uv.needsUpdate = true;
}

/**
 * Lokales Koordinatensystem für Möbel: Ursprung (x,y,z), Drehung in 90°-Schritten.
 * Lokal: +x nach rechts, +z nach „vorne“ (zur Raummitte), y nach oben.
 */
export function placer(b, ox, oy, oz, rot = 0) {
  const r = ((rot % 4) + 4) % 4;
  const tf = (lx, lz) => {
    switch (r) {
      case 0: return [ox + lx, oz + lz];
      case 1: return [ox + lz, oz - lx];
      case 2: return [ox - lx, oz - lz];
      default: return [ox - lz, oz + lx];
    }
  };
  return {
    /** Box in lokalen Koordinaten (Ecken) */
    box(mat, x0, y0, z0, x1, y1, z1, collide = true, tag = '') {
      const [ax, az] = tf(x0, z0), [bx, bz] = tf(x1, z1);
      b.box(mat, ax, oy + y0, az, bx, oy + y1, bz, collide, tag);
    },
    /** Weltposition eines lokalen Punkts */
    at(lx, ly, lz) {
      const [x, z] = tf(lx, lz);
      return new THREE.Vector3(x, oy + ly, z);
    },
    /** Welt-Gierwinkel für lokale +z-Richtung */
    yaw: [0, Math.PI / 2, Math.PI, -Math.PI / 2][r],
    rot: r,
  };
}
