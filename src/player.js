/**
 * Lokaler First-Person-Spieler: Bewegung mit Kollision, Rennen (laut),
 * Schleichen (leise), Kopfwippen und Geräusch-Emission für die Kreatur-KI.
 */
import * as THREE from 'three';
import { moveCharacter } from './engine/physics.js';

const RADIUS = 0.3;
const STAND_H = 1.75;
const CROUCH_H = 1.15;
const EYE_STAND = 1.62;
const EYE_CROUCH = 1.0;

export const SPEED = { walk: 2.5, sprint: 4.6, crouch: 1.25 };

export class Player {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.phys = { vy: 0, grounded: false };
    this.crouching = false;
    this.sprinting = false;
    this.stamina = 1;
    this.eye = EYE_STAND;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.speedNow = 0;
    this.noise = 0; // 0..1 – aktuelle Lautstärke der Bewegung (für die KI)
    this.frozen = false; // z. B. im Versteck oder am Boden
    this.onFootstep = null; // Callback(intensität 0..1)
    this._lastStepSign = 1;
  }

  /** Teleportiert den Spieler auf einen Punkt (Fußhöhe) mit Blickrichtung. */
  spawn(p, yaw = 0) {
    this.pos.copy(p);
    this.yaw = yaw;
    this.pitch = 0;
    this.phys.vy = 0;
    this.phys.grounded = true;
  }

  get height() { return this.crouching ? CROUCH_H : STAND_H; }

  update(dt, input, world, settings) {
    // --- Blick ---
    const [mdx, mdy] = input.consumeMouse();
    const sens = 0.0022 * settings.sensitivity;
    this.yaw -= mdx * sens;
    this.pitch -= mdy * sens * (settings.invertY ? -1 : 1);
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));

    let fx = 0, fz = 0;
    if (!this.frozen) {
      if (input.down('KeyW') || input.down('ArrowUp')) fz -= 1;
      if (input.down('KeyS') || input.down('ArrowDown')) fz += 1;
      if (input.down('KeyA') || input.down('ArrowLeft')) fx -= 1;
      if (input.down('KeyD') || input.down('ArrowRight')) fx += 1;
    }
    // Analoger Touch-Joystick hat Vorrang vor den Tasten
    let analog = 1;
    const ax = input.axis?.x ?? 0, ay = input.axis?.y ?? 0;
    const mag = Math.hypot(ax, ay);
    if (!this.frozen && mag > 0.12) {
      fx = ax; fz = ay;
      analog = Math.min(1, (mag - 0.12) / 0.7 + 0.25);
    }
    const moving = fx !== 0 || fz !== 0;

    // --- Schleichen (Strg oder C) ---
    const wantCrouch = !this.frozen && (input.down('ControlLeft') || input.down('ControlRight') || input.down('KeyC'));
    if (wantCrouch) this.crouching = true;
    else if (this.crouching && !world.blocked(this.pos.x, this.pos.y, this.pos.z, RADIUS * 0.9, STAND_H)) this.crouching = false;

    // --- Rennen (Shift) mit Ausdauer ---
    const wantSprint = moving && !this.crouching && input.down('ShiftLeft') && fz < -0.3;
    this.sprinting = wantSprint && this.stamina > 0.05;
    if (this.sprinting) this.stamina = Math.max(0, this.stamina - dt / 6);
    else this.stamina = Math.min(1, this.stamina + dt / (moving ? 9 : 4));

    const speed = (this.crouching ? SPEED.crouch : this.sprinting ? SPEED.sprint : SPEED.walk) * (this.sprinting ? 1 : analog);
    let dx = 0, dz = 0;
    if (moving) {
      const len = Math.hypot(fx, fz);
      fx /= len; fz /= len;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      dx = (fx * c + fz * s) * speed * dt;
      dz = (-fx * s + fz * c) * speed * dt;
    }
    const moved = moveCharacter(world, this.pos, dx, dz, dt, this.phys, RADIUS, this.height);
    const actualSpeed = moved / Math.max(dt, 1e-4);
    this.speedNow += (actualSpeed - this.speedNow) * Math.min(1, dt * 10);

    // --- Geräusch für die KI ---
    const target = this.speedNow < 0.3 ? 0 : this.crouching ? 0.08 : this.sprinting ? 1 : 0.3;
    this.noise += (target - this.noise) * Math.min(1, dt * 6);

    // --- Kamera, Kopfwippen, Schritte ---
    const eyeTarget = this.crouching ? EYE_CROUCH : EYE_STAND;
    this.eye += (eyeTarget - this.eye) * Math.min(1, dt * 10);
    const bobTarget = Math.min(1, this.speedNow / SPEED.walk) * (this.phys.grounded ? 1 : 0);
    this.bobAmount += (bobTarget - this.bobAmount) * Math.min(1, dt * 8);
    this.bobPhase += dt * (4 + this.speedNow * 1.9);
    const sinP = Math.sin(this.bobPhase);
    if (this.bobAmount > 0.25 && Math.sign(sinP) !== this._lastStepSign) {
      this._lastStepSign = Math.sign(sinP);
      this.onFootstep?.(this.crouching ? 0.25 : this.sprinting ? 1 : 0.55);
    }
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.045 * this.bobAmount * (this.sprinting ? 1.6 : 1);
    const bobX = Math.cos(this.bobPhase) * 0.025 * this.bobAmount;

    this.camera.position.set(
      this.pos.x + Math.cos(this.yaw) * bobX,
      this.pos.y + this.eye + bobY,
      this.pos.z - Math.sin(this.yaw) * bobX,
    );
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bobPhase) * 0.004 * this.bobAmount, 'YXZ');
  }

  /** Blickrichtung als Vektor */
  forward(out = new THREE.Vector3()) {
    return out.set(0, 0, -1).applyEuler(this.camera.rotation);
  }
}
