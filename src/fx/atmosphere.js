/**
 * Atmosphäre: Gewitter mit Blitzen durch die Fensterritzen, schwebender Staub
 * (nur im Lichtkegel der Taschenlampe sichtbar) und ein weicher Lichtkegel
 * („Volumen“-Licht als additive Geometrie statt teurem Raymarching).
 *
 * Die Blitze sind aus Seed und Spielzeit berechnet: Im Koop sehen alle die
 * gleichen Blitze, ohne dass dafür Netzwerkpakete nötig sind.
 */
import * as THREE from 'three';

const STORM_WINDOW = 22; // s – pro Zeitfenster höchstens ein Blitz
const DUST_COUNT = 700;
const DUST_BOX = 9; // m – Würfel um die Kamera, Partikel wandern mit

/** Deterministischer Zufall 0..1 aus Seed und Index. */
function hash01(seed, k) {
  let h = (seed ^ Math.imul(k + 0x9e37, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Blitz-Helligkeit über die Zeit seit dem Einschlag: zwei, drei Zuckungen. */
function flashCurve(t) {
  if (t < 0 || t > 1.1) return 0;
  const pulse = (c, w, a) => a * Math.max(0, 1 - Math.abs(t - c) / w);
  return Math.max(pulse(0.03, 0.05, 1), pulse(0.16, 0.06, 0.55), pulse(0.32, 0.12, 0.85)) + Math.max(0, 0.25 * (1 - t / 1.1));
}

export class Atmosphere {
  /**
   * @param {THREE.Scene} scene
   * @param {object} house  buildHouse-Ergebnis (moonLights, windows)
   * @param {object} materials
   * @param {Flashlight} flashlight
   */
  constructor(scene, house, materials, flashlight) {
    this.scene = scene;
    this.house = house;
    this.flashlight = flashlight;
    this.windowMat = materials.windowGlow;
    this.windowBase = this.windowMat.color.clone();
    this.windowFlash = new THREE.Color(0xdfe8ff);
    this.flash = 0;
    this.lastStrike = -1;
    this.onThunder = null; // (delay s, Lautstärke) → Ton abspielen
    this.buildDust(scene);
    this.buildBeam(scene);
  }

  /* ---------- Staub ---------- */
  buildDust(scene) {
    const pos = new Float32Array(DUST_COUNT * 3);
    const seed = new Float32Array(DUST_COUNT);
    for (let i = 0; i < DUST_COUNT; i++) {
      pos[i * 3] = Math.random() * DUST_BOX;
      pos[i * 3 + 1] = Math.random() * DUST_BOX;
      pos[i * 3 + 2] = Math.random() * DUST_BOX;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.dustUniforms = {
      time: { value: 0 },
      origin: { value: new THREE.Vector3() },
      lightPos: { value: new THREE.Vector3() },
      lightDir: { value: new THREE.Vector3(0, 0, -1) },
      lightOn: { value: 0 },
      flash: { value: 0 },
      pixelRatio: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.dustUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float time, lightOn, flash, pixelRatio;
        uniform vec3 origin, lightPos, lightDir;
        attribute float seed;
        varying float vA;
        const float BOX = ${DUST_BOX.toFixed(1)};
        void main() {
          // Langsames Schweben, Partikel „wickeln“ sich um die Kamera
          vec3 p = position + vec3(sin(time * 0.11 + seed * 40.0), sin(time * 0.07 + seed * 17.0) - time * 0.02, cos(time * 0.09 + seed * 29.0)) * 0.6;
          p = mod(p - origin + BOX * 0.5, BOX) + origin - BOX * 0.5;
          vec3 toP = p - lightPos;
          float d = max(length(toP), 0.001);
          float cone = smoothstep(0.80, 0.95, dot(toP / d, lightDir));
          // Hinweis: smoothstep nur mit edge0 < edge1 (sonst undefiniert → NaN auf manchen GPUs)
          float a = cone * lightOn * (1.0 - smoothstep(1.0, 9.0, d)) * smoothstep(0.25, 0.9, d);
          a += flash * 0.25;
          a *= 0.55 + 0.45 * sin(time * 1.7 + seed * 60.0);
          vA = a;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (1.4 + seed * 1.8) * pixelRatio * (3.0 / max(0.4, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float s = 1.0 - smoothstep(0.0, 0.5, length(c));
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.86) * vA * s * 0.55, 1.0);
        }`,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 5;
    scene.add(this.dust);
  }

  /* ---------- Lichtkegel der Taschenlampe ---------- */
  buildBeam(scene) {
    const len = 7, radius = Math.tan(0.62) * len;
    // Offener Kegel, Spitze im Ursprung, Öffnung entlang +z (Object3D.lookAt richtet +z aus)
    const geo = new THREE.CylinderGeometry(0.02, radius, len, 32, 8, true);
    geo.translate(0, -len / 2, 0);
    geo.rotateX(-Math.PI / 2);
    this.beamUniforms = { intensity: { value: 0 }, len: { value: len } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.beamUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying float vZ; varying vec3 vN; varying vec3 vView;
        void main() {
          vZ = position.z;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float intensity, len;
        varying float vZ; varying vec3 vN; varying vec3 vView;
        void main() {
          // Weiche Ränder: Flächen, die man flach ansieht, leuchten kaum
          float edge = pow(abs(dot(normalize(vN), vView)), 1.6);
          float fade = (1.0 - smoothstep(len * 0.15, len, vZ)) * smoothstep(0.0, 0.6, vZ);
          gl_FragColor = vec4(vec3(1.0, 0.93, 0.8) * intensity * edge * fade, 1.0);
        }`,
    });
    this.beam = new THREE.Mesh(geo, mat);
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 6;
    scene.add(this.beam);
  }

  /**
   * @param {number} dt
   * @param {THREE.Camera} camera
   * @param {number} gameTime gemeinsame Spielzeit (Koop: vom Host)
   * @param {number} seed Runden-Seed
   * @param {number} pixelRatio
   */
  update(dt, camera, gameTime, seed, pixelRatio) {
    /* --- Gewitter --- */
    const k = Math.floor(gameTime / STORM_WINDOW);
    const strike = k * STORM_WINDOW + 4 + hash01(seed, k) * (STORM_WINDOW - 8);
    const since = gameTime - strike;
    if (since >= 0 && since < 0.2 && this.lastStrike !== k) {
      this.lastStrike = k;
      // Donner: je nach „Entfernung“ des Blitzes früher/später und lauter/leiser
      const dist = hash01(seed + 7, k);
      this.onThunder?.(0.4 + dist * 2.6, 1 - dist * 0.55);
    }
    const f = flashCurve(since) * (0.6 + hash01(seed + 3, k) * 0.4);
    this.flash = f;
    for (const l of this.house.moonLights) l.intensity = l.userData.base * (1 + f * 22);
    this.windowMat.color.copy(this.windowBase).lerp(this.windowFlash, Math.min(1, f));

    /* --- Staub & Lichtkegel --- */
    const fl = this.flashlight.light;
    const u = this.dustUniforms;
    u.time.value += dt;
    u.origin.value.copy(camera.position);
    u.lightPos.value.copy(fl.position);
    u.lightDir.value.copy(fl.target.position).sub(fl.position).normalize();
    u.lightOn.value = Math.min(1, fl.intensity / this.flashlight.baseIntensity);
    u.flash.value = f;
    u.pixelRatio.value = pixelRatio;

    this.beam.position.copy(fl.position);
    this.beam.lookAt(fl.target.position);
    this.beamUniforms.intensity.value = 0.045 * u.lightOn.value;
    this.beam.visible = u.lightOn.value > 0.01;
  }
}
