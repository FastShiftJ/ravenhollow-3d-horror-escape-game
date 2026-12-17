/**
 * Interaktion: findet das anvisierte interaktive Objekt (Strahl aus der
 * Bildschirmmitte) und prüft, dass keine Wand dazwischen liegt.
 */
import * as THREE from 'three';

export const INTERACT_RANGE = 2.3;

/** Ein Objekt zählt nur als sichtbar, wenn alle Eltern sichtbar sind. */
function visibleChain(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

export class Interactor {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.ray = new THREE.Raycaster();
    this.ray.far = INTERACT_RANGE;
    this.targets = []; // Meshes mit userData.interactable
    this.current = null;
    this._center = new THREE.Vector2(0, 0);
  }

  /** Registriert ein interaktives Objekt (Mesh oder Gruppe mit userData.interactable). */
  add(mesh) { this.targets.push(mesh); }
  remove(mesh) {
    const i = this.targets.indexOf(mesh);
    if (i >= 0) this.targets.splice(i, 1);
  }

  update() {
    this.ray.setFromCamera(this._center, this.camera);
    const hits = this.ray.intersectObjects(this.targets, true);
    this.current = null;
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.interactable) o = o.parent;
      if (!o || !visibleChain(h.object)) continue;
      const it = o.userData.interactable;
      if (it.enabled === false) continue;
      // Sichtlinie gegen statische Geometrie prüfen (Punkt etwas Richtung Kamera)
      const p = h.point.clone().addScaledVector(this.ray.ray.direction, -0.12);
      const c = this.camera.position;
      if (this.world.segmentBlocked(c.x, c.y, c.z, p.x, p.y, p.z, true)) break;
      this.current = it;
      break;
    }
    return this.current;
  }
}
