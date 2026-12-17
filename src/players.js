/**
 * Darstellung der Mitspieler: einfache Figuren in Spielerfarbe mit Namensschild
 * und eigener Taschenlampe. Positionen kommen mit ~20 Hz über das Netz und
 * werden um INTERP_DELAY verzögert zwischen zwei Paketen interpoliert, damit
 * die Bewegung flüssig wirkt.
 *
 * Zustände: versteckt / entkommen / Zuschauer → unsichtbar, am Boden → liegend.
 */
import * as THREE from 'three';
import { audio } from './audio.js';

const INTERP_DELAY = 0.12; // Sekunden
const BUFFER_SPAN = 1.0; // so lange werden Pakete aufgehoben
const MAX_REMOTE_LIGHTS = 3; // feste Anzahl, damit sich die Shader nie neu kompilieren

const lerp = (a, b, t) => a + (b - a) * t;
function lerpAngle(a, b, t) {
  let d = b - a;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return a + d * t;
}

/** Namensschild als Sprite (Canvas-Textur). */
function nameSprite(name, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = '600 30px Inter, system-ui, sans-serif';
  const w = Math.min(240, ctx.measureText(name).width + 34);
  ctx.fillStyle = 'rgba(10,10,12,0.72)';
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 10, w, 44, 22);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc((256 - w) / 2 + 18, 32, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f5f5f7';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, (256 - w) / 2 + 30, 33, w - 40);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const s = new THREE.Sprite(mat);
  s.scale.set(0.8, 0.2, 1);
  s.renderOrder = 10;
  return s;
}

class Avatar {
  constructor(scene, name, color) {
    this.color = color;
    const accent = new THREE.Color(color);
    const coat = new THREE.MeshStandardMaterial({ color: accent.clone().multiplyScalar(0.35), roughness: 0.85 });
    const trim = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6, emissive: accent, emissiveIntensity: 0.08 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb08a70, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6 });

    this.root = new THREE.Group();
    this.body = new THREE.Group(); // wird beim Ducken/Liegen verändert
    this.root.add(this.body);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.55, 4, 10), coat);
    torso.position.y = 1.15;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.06, 14), trim);
    stripe.position.y = 1.32;
    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.6, 4, 8), dark);
    legs.position.y = 0.48;
    this.head = new THREE.Group();
    this.head.position.y = 1.62;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), skin);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), dark);
    hair.position.y = 0.01;
    this.head.add(head, hair);
    // Taschenlampe in der rechten Hand
    this.lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.2, 8), dark);
    this.lamp.rotation.x = Math.PI / 2;
    this.lamp.position.set(0.24, 1.2, -0.22);
    this.lens = new THREE.Mesh(new THREE.CircleGeometry(0.026, 10), new THREE.MeshBasicMaterial({ color: 0x333333 }));
    this.lens.position.set(0.24, 1.2, -0.325);
    this.lens.rotation.y = Math.PI;
    this.body.add(torso, stripe, legs, this.head, this.lamp, this.lens);
    this.body.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.tag = nameSprite(name, color);
    this.tag.position.y = 2.05;
    this.root.add(this.tag);
    scene.add(this.root);

    this.buffer = []; // [{ t, pose }]
    this.pose = null; // aktuell dargestellte (interpolierte) Pose
    this.stepDist = 0;
    this.lastPos = null;
  }

  push(t, pose) {
    const b = this.buffer;
    if (b.length && b[b.length - 1].t >= t) return;
    b.push({ t, pose });
    while (b.length > 2 && b[1].t < t - BUFFER_SPAN) b.shift();
  }

  /** Pose zum Zeitpunkt t aus dem Puffer interpolieren. */
  sample(t) {
    const b = this.buffer;
    if (!b.length) return null;
    if (t <= b[0].t) return b[0].pose;
    for (let i = b.length - 1; i >= 0; i--) {
      if (b[i].t <= t) {
        const a = b[i], n = b[i + 1];
        if (!n) return a.pose;
        const k = (t - a.t) / Math.max(1e-4, n.t - a.t);
        const ap = a.pose, np = n.pose;
        return {
          ...np,
          p: [lerp(ap.p[0], np.p[0], k), lerp(ap.p[1], np.p[1], k), lerp(ap.p[2], np.p[2], k)],
          cam: [lerp(ap.cam[0], np.cam[0], k), lerp(ap.cam[1], np.cam[1], k), lerp(ap.cam[2], np.cam[2], k)],
          yaw: lerpAngle(ap.yaw, np.yaw, k),
          pitch: lerp(ap.pitch, np.pitch, k),
        };
      }
    }
    return b[0].pose;
  }

  dispose(scene) {
    scene.remove(this.root);
    this.root.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) { o.material.map?.dispose(); o.material.dispose(); }
    });
  }
}

export class RemotePlayers {
  constructor(scene) {
    this.scene = scene;
    this.avatars = new Map(); // pid → Avatar
    // Lichtpool für fremde Taschenlampen (ohne Schatten – Performance)
    this.lights = [];
    for (let i = 0; i < MAX_REMOTE_LIGHTS; i++) {
      const l = new THREE.SpotLight(0xfff1dc, 0, 16, 0.6, 0.65, 2);
      scene.add(l, l.target);
      this.lights.push(l);
    }
    this._f = new THREE.Vector3();
  }

  now() { return performance.now() / 1000; }

  /** Neue Pose eines Mitspielers (beim Eintreffen eines Pakets). */
  push(pid, pose, info) {
    if (!pose) return;
    let a = this.avatars.get(pid);
    if (!a) {
      a = new Avatar(this.scene, info?.name ?? 'Spieler', info?.color ?? '#FF7A1A');
      this.avatars.set(pid, a);
    }
    a.push(this.now(), pose);
  }

  /** Interpolierte Pose (z. B. für die Zuschauerkamera). */
  poseOf(pid) {
    return this.avatars.get(pid)?.pose ?? null;
  }

  remove(pid) {
    const a = this.avatars.get(pid);
    if (a) { a.dispose(this.scene); this.avatars.delete(pid); }
  }

  clear() {
    for (const pid of [...this.avatars.keys()]) this.remove(pid);
    for (const l of this.lights) l.intensity = 0;
  }

  /**
   * @param {object} players state.players (für versteckt/am Boden/entkommen)
   * @param {string} myPid eigene ID (wird nicht dargestellt)
   */
  update(dt, players, myPid) {
    const t = this.now() - INTERP_DELAY;
    let light = 0;
    for (const [pid, a] of this.avatars) {
      const st = players?.[pid];
      if (!st || pid === myPid || st.left) { if (!st || st.left) this.remove(pid); continue; }
      const pose = a.sample(t);
      a.pose = pose;
      const visible = !!pose && st.hide == null && !st.escaped && !st.dead;
      a.root.visible = visible;
      if (!visible) continue;
      a.root.position.set(pose.p[0], pose.p[1], pose.p[2]);
      a.root.rotation.y = pose.yaw;
      // Liegen, Ducken, Stehen
      const down = !!st.down;
      a.body.rotation.x = down ? -Math.PI / 2 : 0;
      a.body.position.set(0, down ? 0.22 : 0, down ? 0.9 : 0);
      a.body.scale.y = !down && pose.c ? 0.68 : 1;
      a.head.rotation.x = down ? 0 : pose.pitch * 0.6;
      a.tag.position.y = down ? 0.7 : pose.c ? 1.5 : 2.05;
      a.lens.material.color.set(pose.f ? 0xfff6e0 : 0x333333);

      // Taschenlampe aus dem Pool
      if (pose.f && !down && light < this.lights.length) {
        const l = this.lights[light++];
        const cp = Math.cos(pose.pitch);
        this._f.set(-Math.sin(pose.yaw) * cp, Math.sin(pose.pitch), -Math.cos(pose.yaw) * cp);
        l.position.set(pose.cam[0], pose.cam[1] - 0.25, pose.cam[2]);
        l.target.position.copy(l.position).addScaledVector(this._f, 5);
        l.intensity = 60;
      }

      // Schritte als räumlicher Klang
      if (a.lastPos) {
        const moved = Math.hypot(pose.p[0] - a.lastPos[0], pose.p[2] - a.lastPos[2]);
        if (moved < 1.5) a.stepDist += moved; // Sprünge (Teleport) ignorieren
        const stride = pose.c ? 0.55 : 0.75;
        if (a.stepDist > stride) {
          a.stepDist = 0;
          if (!down) audio.play('footstep', [pose.p[0], pose.p[1] + 0.1, pose.p[2]], 0.15 + (pose.n ?? 0.3) * 0.6);
        }
      }
      a.lastPos = pose.p;
    }
    for (; light < this.lights.length; light++) this.lights[light].intensity = 0;
  }
}
