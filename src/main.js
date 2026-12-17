/**
 * RAVENHOLLOW – Einstiegspunkt.
 * Initialisiert Renderer, Szene, Haus, Spieler und UI und steuert den
 * Spielzustand (Laden → Menü → Spiel ⇄ Pause).
 */
import '@fontsource-variable/inter';
import * as THREE from 'three';
import { settings } from './settings.js';
import { ui } from './ui/ui.js';
import { Input } from './engine/input.js';
import { buildMaterials } from './world/materials.js';
import { buildHouse, roomAt } from './world/house.js';
import { Player } from './player.js';
import { Flashlight } from './flashlight.js';
import { Interactor } from './interact.js';

const QUALITY = {
  low: { pixelRatio: 0.75, shadow: 512, aniso: 2 },
  medium: { pixelRatio: 1, shadow: 1024, aniso: 4 },
  high: { pixelRatio: 1.5, shadow: 1024, aniso: 8 },
};

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.state = 'loading';
    this.timer = new THREE.Timer();
    this.wasLocked = false;
    this.fps = { frames: 0, time: 0, value: 0 };
  }

  async init() {
    const s = settings.get();
    ui.showScreen('loading');
    ui.setProgress(0.02, 'Starte Renderer …');

    /* --- Renderer --- */
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (err) {
      ui.setProgress(0, 'WebGL wird von diesem Browser nicht unterstützt.');
      throw err;
    }
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.applyQuality();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x030406);
    this.scene.fog = new THREE.FogExp2(0x030405, 0.055);
    this.camera = new THREE.PerspectiveCamera(s.fov, innerWidth / innerHeight, 0.05, 80);
    this.scene.add(this.camera);

    // Sehr schwaches Grundlicht – ohne Taschenlampe soll es wirklich dunkel sein
    this.ambient = new THREE.HemisphereLight(0x2e3e5c, 0x0d0a08, 0.55);
    this.scene.add(this.ambient);

    /* --- Materialien & Haus --- */
    const q = QUALITY[s.quality];
    await buildMaterials(s.quality, Math.min(q.aniso, r.capabilities.getMaxAnisotropy()), (p) => ui.setProgress(0.05 + p * 0.65, 'Erzeuge Texturen …'));
    ui.setProgress(0.75, 'Baue das Haus …');
    await tick();
    const { materials } = await import('./world/materials.js');
    this.house = buildHouse(this.scene, materials);
    ui.setProgress(0.88, 'Schalte das Licht aus …');
    await tick();

    /* --- Spieler, Taschenlampe, Interaktion --- */
    this.input = new Input(this.canvas);
    this.player = new Player(this.camera);
    this.flashlight = new Flashlight(this.scene, { shadowSize: q.shadow });
    this.interactor = new Interactor(this.camera, this.house.world);
    for (const it of this.house.interactables) this.interactor.add(it.mesh);
    // Phase 1: Taschenlampe von Beginn an, Keller und Dachboden frei begehbar
    this.flashlight.has = true;
    this.house.doors.find((d) => d.id === 'cellar').locked = false;
    this.house.hatch.locked = false;

    this.bindInput();
    this.bindUi();
    settings.onChange(() => this.onSettingsChanged());
    addEventListener('resize', () => this.onResize());
    this.onResize();

    // Shader vorkompilieren, damit es beim ersten Blick in einen Raum nicht ruckelt
    ui.setProgress(0.95, 'Kompiliere Shader …');
    this.flashlight.light.intensity = 1;
    r.compile(this.scene, this.camera);
    await tick();

    ui.setProgress(1, 'Bereit.');
    await new Promise((res) => setTimeout(res, 350));
    this.enterMenu();
    r.setAnimationLoop(() => this.frame());
  }

  applyQuality() {
    const q = QUALITY[settings.get().quality];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixelRatio));
    if (this.flashlight && this.flashlight.light.shadow.mapSize.x !== q.shadow) {
      const sh = this.flashlight.light.shadow;
      sh.mapSize.set(q.shadow, q.shadow);
      sh.map?.dispose();
      sh.map = null;
    }
  }

  onSettingsChanged() {
    const s = settings.get();
    this.applyQuality();
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    ui.setFps('');
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
  }

  /* ---------------- Zustände ---------------- */

  enterMenu() {
    this.state = 'menu';
    this.input.enabled = false;
    this.input.unlock();
    ui.showHud(false);
    ui.showScreen('menu');
    // Kamerafahrt durch den Flur als Menü-Hintergrund
    this.menuTime = 0;
    this.flashlight.on = true;
  }

  startSolo() {
    const spawn = this.house.spawnPoints[0];
    this.player.spawn(spawn, -Math.PI * 0.25);
    this.flashlight.battery = 1;
    this.flashlight.on = false;
    for (const d of this.house.doors) { d.setOpen(false); d.angle = 0; }
    this.house.hatch.setOpen(false);
    this.state = 'playing';
    this.input.enabled = true;
    ui.showScreen(null);
    ui.showHud(true);
    ui.setObjective('Erkunde das Haus. Finde einen Weg nach draußen.');
    ui.message('Du wachst im Wohnzimmer auf. Es ist stockdunkel. [F] Taschenlampe', 5000);
    this.input.lock();
    this.canvas.focus();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    ui.showScreen('pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    ui.closeSettings();
    this.state = 'playing';
    this.input.enabled = true;
    ui.showScreen(null);
    this.input.lock();
  }

  /* ---------------- Eingaben ---------------- */

  bindInput() {
    this.input.on('keydown', (code) => {
      if (code === 'Escape' && ui.settingsOpen()) { ui.closeSettings(); return; }
      if (this.state !== 'playing') return;
      if (code === 'KeyF') {
        if (this.flashlight.toggle()) { /* Klick-Geräusch folgt in Phase 5 */ } else ui.message('Du hast keine Taschenlampe.');
        if (this.flashlight.battery <= 0) ui.message('Die Batterie ist leer.');
      }
      if (code === 'KeyE') this.interact();
    });
    this.input.on('mousedown', (btn) => {
      if (this.state === 'playing' && !this.input.locked) this.input.lock();
    });
    this.input.on('lockchange', (locked) => {
      // Pointer-Lock verloren (Esc) → Pause. Scheitert der Lock nur (z. B. zu
      // schneller erneuter Versuch), bleibt das Spiel aktiv; ein Klick fängt die Maus.
      if (!locked && this.wasLocked && this.state === 'playing' && !this.noAutoPause) this.pause();
      this.wasLocked = locked;
    });
  }

  bindUi() {
    ui.bindActions((action) => {
      switch (action) {
        case 'solo': this.startSolo(); break;
        case 'create':
        case 'join': ui.toast('Multiplayer folgt in Phase 4.'); break;
        case 'settings': ui.openSettings(); break;
        case 'close-settings': ui.closeSettings(); break;
        case 'resume': this.resume(); break;
        case 'quit': ui.closeSettings(); this.enterMenu(); break;
        default: break;
      }
    });
  }

  interact() {
    const it = this.interactor.current;
    if (!it) return;
    if (it.kind === 'door' || it.kind === 'hatch') {
      if (it.locked) {
        ui.message(it.def?.front ? 'Die Haustür ist verriegelt, mit Ketten gesichert und verbarrikadiert.' : `${it.name} ist verschlossen.`);
        return;
      }
      it.setOpen(!it.open);
    }
  }

  /* ---------------- Hauptschleife ---------------- */

  frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const s = settings.get();

    for (const d of this.house.doors) d.update(dt);
    this.house.hatch.update(dt);

    if (this.state === 'playing') {
      this.player.update(dt, this.input, this.house.world, s);
      const it = this.interactor.update();
      ui.setHint(it ? it.label() : '');
      ui.setBattery(this.flashlight.battery, this.flashlight.on);
      ui.setStamina(this.player.stamina);
    } else if (this.state === 'menu') {
      this.updateMenuCamera(dt);
    }
    this.flashlight.update(dt, this.camera);
    this.renderer.render(this.scene, this.camera);

    // FPS-Anzeige
    this.fps.frames++;
    this.fps.time += dt;
    if (this.fps.time >= 0.5) {
      this.fps.value = Math.round(this.fps.frames / this.fps.time);
      this.fps.frames = 0; this.fps.time = 0;
      if (s.showFps && this.state === 'playing') {
        const room = roomAt(this.player.pos.x, this.player.pos.y + 0.1, this.player.pos.z);
        ui.setFps(`${this.fps.value} FPS · ${this.renderer.info.render.calls} Draws${room ? ' · ' + room.name : ''}`);
      }
    }
  }

  /** Langsame Kamerafahrt im Flur mit eingeschalteter Taschenlampe (Menühintergrund). */
  updateMenuCamera(dt) {
    this.menuTime += dt;
    const t = this.menuTime * 0.08;
    const z = 1.2 + (Math.sin(t) * 0.5 + 0.5) * 1.6;
    this.camera.position.set(8 + Math.sin(t * 0.7) * 0.4, 1.55 + Math.sin(this.menuTime * 0.9) * 0.02, z);
    this.camera.rotation.set(-0.05 + Math.sin(t * 1.3) * 0.04, Math.PI + Math.sin(t * 0.9) * 0.6, 0, 'YXZ');
  }
}

const tick = () => new Promise((r) => requestAnimationFrame(() => r()));

const game = new Game();
game.init().catch((err) => {
  console.error(err);
  ui.setProgress(0, 'Fehler beim Laden: ' + (err?.message ?? err));
});

// Debug-Zugriff für Tests (nur mit ?debug in der URL)
if (new URLSearchParams(location.search).has('debug')) window.__RH = game;
