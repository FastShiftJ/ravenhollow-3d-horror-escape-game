/**
 * Taschenlampe: Schatten werfendes SpotLight mit Licht-„Cookie“ (Projektions-
 * textur für einen realistischen Lichtkegel mit Ring), träge Nachführung,
 * Batterieverbrauch und Flackern bei schwacher Batterie.
 */
import * as THREE from 'three';

function makeCookie() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s, s);
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,250,238,1)');
  g.addColorStop(0.22, 'rgba(255,246,228,0.92)');
  g.addColorStop(0.32, 'rgba(225,214,195,0.72)');
  g.addColorStop(0.37, 'rgba(255,244,222,0.8)'); // dezenter Reflektor-Ring
  g.addColorStop(0.5, 'rgba(190,180,160,0.45)');
  g.addColorStop(0.75, 'rgba(120,112,98,0.22)');
  g.addColorStop(0.95, 'rgba(50,46,40,0.05)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  // Leichte Unregelmäßigkeiten (Staub auf der Linse)
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
    ctx.beginPath();
    ctx.arc(s / 2 + (Math.random() - 0.5) * s * 0.6, s / 2 + (Math.random() - 0.5) * s * 0.6, Math.random() * 6 + 1, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Flashlight {
  /**
   * @param {THREE.Scene} scene
   * @param {object} opts { shadowSize, drainPerSecond }
   */
  constructor(scene, opts = {}) {
    this.on = false;
    this.has = false; // muss erst gefunden werden (Phase 2)
    this.battery = 1;
    this.drain = opts.drainPerSecond ?? 1 / 240;
    this.baseIntensity = 110;
    this.flicker = 0;
    this._flickerTimer = 0;

    const light = new THREE.SpotLight(0xfff1dc, 0, 26, 0.72, 0.6, 2);
    light.castShadow = true;
    light.shadow.mapSize.set(opts.shadowSize ?? 1024, opts.shadowSize ?? 1024);
    light.shadow.camera.near = 0.15;
    light.shadow.camera.far = 24;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.025;
    light.map = makeCookie();
    scene.add(light);
    scene.add(light.target);
    this.light = light;

    // Schwaches Streulicht in Spielernähe (simuliert indirekte Aufhellung, ohne Schatten)
    this.bounce = new THREE.PointLight(0xffe8c8, 0, 7, 2);
    scene.add(this.bounce);

    this._dir = new THREE.Vector3(0, 0, -1);
    this._tmp = new THREE.Vector3();
  }

  toggle(force) {
    if (!this.has) return false;
    this.on = force ?? !this.on;
    if (this.battery <= 0) this.on = false;
    return true;
  }

  addBattery(amount = 1) {
    this.battery = Math.min(1, this.battery + amount);
  }

  /** Nachführung an Kamera + Verbrauch. */
  update(dt, camera) {
    // Träge Ausrichtung (leichte Verzögerung wirkt natürlicher)
    const want = this._tmp.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this._dir.lerp(want, 1 - Math.exp(-dt * 16)).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    this.light.position.copy(camera.position).addScaledVector(right, 0.18).add(new THREE.Vector3(0, -0.16, 0));
    this.light.target.position.copy(this.light.position).addScaledVector(this._dir, 5);
    this.bounce.position.copy(camera.position).addScaledVector(this._dir, 0.6);

    if (this.on) {
      this.battery = Math.max(0, this.battery - this.drain * dt);
      if (this.battery <= 0) this.on = false;
    }
    // Flackern unter 15 % Batterie oder bei Ereignissen (Kreatur nah)
    this._flickerTimer -= dt;
    let mult = 1;
    const lowBat = this.battery < 0.15;
    if ((lowBat || this.flicker > 0) && this._flickerTimer <= 0) {
      this._flickerTimer = Math.random() * (lowBat ? 0.4 : 0.15);
      this._flickerState = Math.random() < (lowBat ? 0.25 : 0.4 * this.flicker) ? 0.05 : 1;
    }
    if ((lowBat || this.flicker > 0) && this._flickerState !== undefined) mult = this._flickerState;
    else this._flickerState = 1;
    const batMult = 0.35 + 0.65 * Math.min(1, this.battery / 0.4);
    const intensity = this.on ? this.baseIntensity * batMult * mult : 0;
    this.light.intensity = intensity;
    this.bounce.intensity = this.on ? 0.9 * batMult * mult : 0;
  }
}
