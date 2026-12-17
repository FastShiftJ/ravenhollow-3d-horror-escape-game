/**
 * RAVENHOLLOW – Einstiegspunkt.
 * Initialisiert Renderer, Szene, Haus, Spieler und UI und steuert den
 * Spielzustand (Laden → Menü → Spiel ⇄ Pause → Ende).
 *
 * Spiellogik: Die autoritative Simulation (puzzles.js) läuft beim Host –
 * im Solo-Modus also hier im Browser. Alle Aktionen gehen über request(),
 * damit Phase 4 (Multiplayer) sie nur noch über das Netzwerk umleiten muss.
 */
import '@fontsource-variable/inter';
import * as THREE from 'three';
import { settings } from './settings.js';
import { ui } from './ui/ui.js';
import { TouchControls } from './ui/touch.js';
import { Input } from './engine/input.js';
import { buildMaterials, materials } from './world/materials.js';
import { buildHouse, roomAt } from './world/house.js';
import { Fixtures } from './world/fixtures.js';
import { Player } from './player.js';
import { Flashlight } from './flashlight.js';
import { Interactor } from './interact.js';
import { ItemView, INVENTORY_SLOTS } from './items.js';
import { Simulation, objectiveFor, holdsType } from './puzzles.js';
import { DIFFICULTY } from './config.js';
import { audio } from './audio.js';
import { randomSeed } from './util/rng.js';

const QUALITY = {
  low: { pixelRatio: 0.75, shadow: 512, aniso: 2 },
  medium: { pixelRatio: 1, shadow: 1024, aniso: 4 },
  high: { pixelRatio: 1.5, shadow: 1024, aniso: 8 },
};

const LOCAL_ID = 'local';

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.state = 'loading';
    this.timer = new THREE.Timer();
    this.wasLocked = false;
    this.fps = { frames: 0, time: 0, value: 0 };
    this.pid = LOCAL_ID;
    this.selected = 0;
    this.modal = null; // 'reader' | 'keypad' | null
    this.time = 0;
    this.difficulty = 'normal';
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
    this.house = buildHouse(this.scene, materials);
    ui.setProgress(0.84, 'Verstecke Gegenstände …');
    await tick();

    /* --- Spieler, Taschenlampe, Interaktion, Rätsel --- */
    this.input = new Input(this.canvas);
    this.player = new Player(this.camera);
    this.player.onFootstep = (v) => audio.play('footstep', null, 0.25 + v * 0.5);
    this.flashlight = new Flashlight(this.scene, { shadowSize: q.shadow });
    this.interactor = new Interactor(this.camera, this.house.world);
    for (const it of this.house.interactables) this.interactor.add(it.mesh);
    this.fixtures = new Fixtures(this.scene, this.house, materials, this.interactor);
    this.items = new ItemView(this.scene, materials, this.interactor);
    this.sim = new Simulation(this.house, (ev) => this.onSimEvent(ev));

    this.touch = new TouchControls(this.input, {
      onPause: () => this.pause(),
      onSelectSlot: (i) => { this.selected = i; },
    });
    TouchControls.detect(this.input, () => {
      this.applyQuality();
      if (this.state === 'playing') this.touch.show(true);
    });

    this.bindInput();
    this.bindUi();
    settings.onChange(() => this.onSettingsChanged());
    addEventListener('resize', () => this.onResize());
    this.onResize();

    // Eine Runde vorbereiten (auch für den Menü-Hintergrund) und Shader vorkompilieren,
    // damit es beim ersten Blick in einen Raum nicht ruckelt
    ui.setProgress(0.93, 'Kompiliere Shader …');
    this.newRound();
    this.syncWorld(0);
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
    // Touch-Geräte (Tablets/Handys) rendern höchstens mit Pixelverhältnis 1 – spart viel GPU-Last
    const cap = this.input?.touchMode ? Math.min(q.pixelRatio, 1) : q.pixelRatio;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, cap));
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
    if (!s.showFps) ui.setFps('');
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
  }

  /* ---------------- Runde ---------------- */

  /** Neue Runde: Seed erzeugen (Host), Zustand aufbauen, Welt zurücksetzen. */
  newRound(seed = randomSeed()) {
    this.seed = seed;
    this.gs = this.sim.newRound(seed, this.difficulty, [this.pid]);
    this.items.clear();
    this.fixtures.setupRound(this.gs);
    for (const d of this.house.doors) { d.open = false; d.angle = 0; d.collider.enabled = true; }
    this.house.hatch.setOpen(false);
    this.selected = 0;
    this.distance = 0;
    this.flashlight.battery = 1;
    this.flashlight.on = false;
    this.flashlight.drain = DIFFICULTY[this.difficulty].drain;
    this.leverHeld = false;
  }

  /** Spielzustand → Szene (Türen, Gegenstände, Rätsel-Objekte). */
  syncWorld(dt) {
    const gs = this.gs;
    for (const d of this.house.doors) {
      const st = gs.doors[d.id];
      d.locked = st.locked;
      if (d.open !== st.open) d.setOpen(st.open);
    }
    const h = this.house.hatch;
    h.locked = gs.flags.hatchBoarded;
    if (h.open !== gs.flags.hatchOpen) h.setOpen(gs.flags.hatchOpen);
    this.fixtures.sync(gs, dt, this.time);
    this.items.sync(gs, (item) => this.itemPosition(item));
  }

  /** Wo liegt ein Gegenstand gerade? (null = unsichtbar/in Container) */
  itemPosition(item) {
    const at = item.at;
    if (!at) return null;
    switch (at.kind) {
      case 'slot':
      case 'floor': return at;
      case 'drawer': return this.gs.drawers[at.idx]?.open ? this.fixtures.drawerItemPos(at.idx) : null;
      case 'safe': return this.gs.flags.safeOpen ? this.fixtures.safeItemPos() : null;
      case 'musicbox': return this.gs.flags.music === 'open' ? this.fixtures.musicItemPos() : null;
      default: return null;
    }
  }

  /** Aktion an die Simulation (Solo: lokal; Phase 4: an den Host). */
  request(action) {
    const res = this.sim.handle(this.pid, action);
    if (res?.msg) ui.message(res.msg);
    return res;
  }

  /** Ereignisse der Simulation (Geräusche, Meldungen, Ende). */
  onSimEvent(ev) {
    if (ev.to && ev.to !== this.pid) return;
    switch (ev.type) {
      case 'sound': audio.play(ev.name, ev.pos); break;
      case 'msg': ui.message(ev.text, 3600); break;
      case 'battery': this.flashlight.addBattery(1); break;
      case 'power': audio.play('power'); break;
      case 'end': setTimeout(() => this.showEnd(ev.result), 900); break;
      default: break; // 'noise' wird ab Phase 3 von der Kreatur ausgewertet
    }
  }

  inventory() {
    return (this.gs.inventories[this.pid] ?? []).map((id) => (id ? this.gs.items[id] : null));
  }

  /* ---------------- Zustände ---------------- */

  enterMenu() {
    this.state = 'menu';
    this.modal = null;
    this.input.enabled = false;
    this.input.unlock();
    ui.closeReader(); ui.closeKeypad(); ui.toggleInventory(false);
    ui.showHud(false);
    ui.showScreen('menu');
    this.menuTime = 0;
    this.flashlight.has = true;
    this.flashlight.on = true;
  }

  startSolo() {
    audio.init();
    this.newRound();
    const spawn = this.house.spawnPoints[0];
    this.player.spawn(spawn, -Math.PI * 0.25);
    this.state = 'playing';
    this.input.enabled = true;
    ui.showScreen(null);
    ui.showHud(true);
    ui.message(this.input.touchMode
      ? 'Du wachst im Wohnzimmer auf. Links bewegen, rechts wischen zum Umsehen.'
      : 'Du wachst im Wohnzimmer auf. Es ist stockdunkel.', 5000);
    this.input.lock();
    this.canvas.focus();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.releaseLever();
    ui.showScreen('pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    ui.closeSettings();
    this.state = 'playing';
    this.input.enabled = !this.modal;
    ui.showScreen(null);
    this.input.lock();
  }

  showEnd(result) {
    this.state = 'ended';
    this.input.enabled = false;
    this.input.unlock();
    ui.showHud(false);
    const gs = this.gs;
    const me = gs.players[this.pid];
    const t = me.escapeTime ?? gs.time;
    const mm = Math.floor(t / 60), ss = String(Math.floor(t % 60)).padStart(2, '0');
    const escaped = result === 'escaped';
    ui.showEnd({
      eyebrow: escaped ? 'Entkommen' : 'Game Over',
      title: escaped ? 'Du bist entkommen.' : 'Das Haus behält dich.',
      sub: escaped ? 'Hinter dir fällt die Tür ins Schloss. Ravenhollow schweigt.' : 'Niemand hat das Haus verlassen.',
      stats: [
        { value: `${mm}:${ss}`, label: 'Zeit', big: true },
        { value: me.pickups, label: 'Gegenstände aufgehoben' },
        { value: me.batteriesUsed, label: 'Batterien verbraucht' },
        { value: `${Math.round(this.distance)} m`, label: 'Zurückgelegt' },
        { value: gs.stats.safeAttempts, label: 'Tresor-Versuche' },
        { value: DIFFICULTY[gs.difficulty].name, label: 'Schwierigkeit' },
        { value: gs.code, label: 'Tresorcode dieser Runde' },
      ],
    });
  }

  /* ---------------- Eingaben ---------------- */

  bindInput() {
    this.input.on('keydown', (code) => {
      if (code === 'Escape' && ui.settingsOpen()) { ui.closeSettings(); return; }
      if (this.state !== 'playing') return;
      if (this.modal === 'reader') {
        if (code === 'KeyE' || code === 'Escape' || code === 'Space') this.closeModal();
        return;
      }
      if (this.modal === 'keypad') {
        if (/^(Digit|Numpad)\d$/.test(code)) ui.keypadInput(code.slice(-1));
        else if (code === 'Backspace') ui.keypadInput('del');
        else if (code === 'Enter' || code === 'NumpadEnter') ui.keypadInput('ok');
        else if (code === 'Escape') this.closeModal();
        return;
      }
      if (code === 'KeyF') {
        if (!this.flashlight.has) ui.message('Du hast keine Taschenlampe.');
        else {
          this.flashlight.toggle();
          audio.play('click');
          if (this.flashlight.battery <= 0) ui.message('Die Batterie ist leer. [R] wechselt die Batterie.');
        }
      }
      if (code === 'KeyE') this.interact();
      if (code === 'KeyR') this.request({ type: 'battery', pos: this.feet() });
      if (code === 'KeyQ') this.dropSelected();
      if (code === 'Tab') ui.toggleInventory();
      if (/^Digit[1-6]$/.test(code)) this.selected = Number(code.slice(-1)) - 1;
    });
    this.input.on('keyup', (code) => {
      if (code === 'KeyE') this.releaseLever();
    });
    this.input.on('wheel', (dir) => {
      if (this.state !== 'playing' || this.modal) return;
      this.selected = (this.selected + dir + INVENTORY_SLOTS) % INVENTORY_SLOTS;
    });
    this.input.on('mousedown', () => {
      if (this.state !== 'playing') return;
      if (this.modal === 'reader') { this.closeModal(); return; }
      if (!this.modal && !this.input.locked) this.input.lock();
    });
    this.input.on('lockerror', () => {
      if (this.state === 'playing' && !this.input.touchMode && !this._lockHintShown) {
        this._lockHintShown = true;
        ui.message('Maus kann hier nicht gefangen werden: Zum Umsehen mit gedrückter linker Maustaste ziehen.', 6000);
      }
    });
    this.input.on('lockchange', (locked) => {
      // Pointer-Lock verloren (Esc) → Pause. Scheitert der Lock nur (z. B. zu
      // schneller erneuter Versuch), bleibt das Spiel aktiv; ein Klick fängt die Maus.
      if (!locked && this.wasLocked && this.state === 'playing' && !this.modal && !this.noAutoPause) this.pause();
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
        case 'quit': ui.closeSettings(); this.newRound(); this.enterMenu(); break;
        case 'again': this.startSolo(); break;
        case 'close-keypad': this.closeModal(); break;
        case 'close-reader': if (this.modal === 'reader') this.closeModal(); break;
        default: break;
      }
    });
  }

  feet() { return [this.player.pos.x, this.player.pos.y, this.player.pos.z]; }

  openModal(kind) {
    this.modal = kind;
    this.input.enabled = false;
    this.input.keys.clear();
    this.releaseLever();
    if (kind === 'keypad') this.input.unlock();
  }

  closeModal() {
    if (this.modal === 'reader') ui.closeReader();
    if (this.modal === 'keypad') ui.closeKeypad();
    this.modal = null;
    if (this.state === 'playing') {
      this.input.enabled = true;
      if (!this.input.locked) this.input.lock();
    }
  }

  dropSelected() {
    const inv = this.gs.inventories[this.pid];
    if (!inv?.[this.selected]) { ui.message('Kein Gegenstand im gewählten Slot.'); return; }
    const f = this.player.forward(new THREE.Vector3());
    f.y = 0; f.normalize();
    // Vor die Füße, aber nicht in eine Wand
    let d = 0.6;
    const p = this.player.pos;
    while (d > 0.1 && this.house.world.segmentBlocked(p.x, p.y + 0.3, p.z, p.x + f.x * d, p.y + 0.3, p.z + f.z * d, true)) d -= 0.1;
    this.request({ type: 'drop', slot: this.selected, pos: [p.x + f.x * d, p.y + 0.4, p.z + f.z * d], yaw: this.player.yaw });
  }

  releaseLever() {
    if (this.leverHeld) {
      this.leverHeld = false;
      this.request({ type: 'lever', on: false });
    }
  }

  /** Label für den Interaktionshinweis aus dem aktuellen Zustand. */
  labelFor(it) {
    if (it.kind === 'hatch') {
      const f = this.gs.flags;
      if (f.hatchBoarded) return holdsType(this.gs, this.pid, 'crowbar') ? 'Bretter abreißen' : 'Dachbodenluke (vernagelt)';
      return f.hatchOpen ? 'Leiter hochklappen' : 'Dachbodenluke öffnen';
    }
    if (it.kind === 'door' && it.def?.keyItem && it.locked && holdsType(this.gs, this.pid, it.def.keyItem)) return `${it.name} aufschließen`;
    return it.label(this.gs, { hasWeight: holdsType(this.gs, this.pid, 'weight') });
  }

  interact() {
    const it = this.interactor.current;
    if (!it) return;
    const pos = it.center ? [it.center.x, it.center.y, it.center.z] : this.feet();
    switch (it.kind) {
      case 'item':
        this.request({ type: 'pickup', itemId: it.id, prefer: this.selected, pos: this.feet() });
        break;
      case 'door':
        if (it.def.grate) { ui.message('Das Gitter bewegt sich keinen Millimeter. Irgendwo muss ein Mechanismus sein.'); break; }
        this.request({ type: 'door', id: it.id, pos, running: this.player.sprinting });
        break;
      case 'hatch': this.request({ type: 'hatch' }); break;
      case 'drawer': this.request({ type: 'drawer', idx: it.id, pos: this.feet() }); break;
      case 'fusebox': this.request({ type: 'fusebox' }); break;
      case 'musicbox': this.request({ type: 'musicbox' }); break;
      case 'front': this.request({ type: 'front' }); break;
      case 'safe': {
        const f = this.gs.flags;
        if (f.safeOpen) break;
        if (!f.power) { ui.message('Das Tastenfeld des Tresors ist tot. Kein Strom.'); break; }
        this.openModal('keypad');
        ui.openKeypad((kind, code) => {
          if (kind === 'key') { audio.play('keypad'); return; }
          const res = this.request({ type: 'safeCode', code });
          if (res.ok) this.closeModal();
          else ui.keypadError();
        });
        break;
      }
      case 'readable': {
        const r = this.fixtures.readables[it.id];
        this.openModal('reader');
        ui.openReader(r.title, r.caption, r.canvas);
        audio.play('drawer', null, 0.4);
        break;
      }
      case 'lever':
        if (holdsType(this.gs, this.pid, 'weight') && !this.gs.flags.leverWeight) {
          this.request({ type: 'leverWeight', pos });
        } else if (!this.gs.flags.leverWeight) {
          this.leverHeld = true;
          this.request({ type: 'lever', on: true, pos });
          ui.message('Du hältst den Hebel unten. Irgendwo rasselt ein Gitter.');
        }
        break;
      default: break;
    }
  }

  /* ---------------- Hauptschleife ---------------- */

  frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    this.time += dt;
    const s = settings.get();

    if (this.state === 'playing' || this.state === 'paused') {
      // Die Welt läuft weiter (im Multiplayer wird ohnehin nicht pausiert)
      if (this.state === 'playing') this.sim.update(dt);
    }
    for (const d of this.house.doors) d.update(dt);
    this.house.hatch.update(dt);
    this.syncWorld(dt);

    this.touch.show(this.input.touchMode && this.state === 'playing' && this.modal !== 'keypad');
    if (this.state === 'playing') {
      this.player.frozen = !!this.modal;
      this.player.update(dt, this.input, this.house.world, s);
      this.distance += this.player.speedNow * dt;
      // Hebel nur halten, solange man daneben steht
      if (this.leverHeld && this.player.pos.distanceTo(this.fixtures.leverPos) > 2.2) this.releaseLever();
      this.updateHud();
      this.checkEscape();
    } else if (this.state === 'menu') {
      this.updateMenuCamera(dt);
    }
    this.flashlight.update(dt, this.camera);
    audio.updateListener(this.camera);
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

  updateHud() {
    const gs = this.gs;
    // Taschenlampe nur nutzbar, wenn man sie trägt
    this.flashlight.has = holdsType(gs, this.pid, 'flashlight');
    if (!this.flashlight.has) this.flashlight.on = false;
    const it = this.modal ? null : this.interactor.update();
    ui.setHint(it ? this.labelFor(it) : '');
    ui.setBattery(this.flashlight.battery, this.flashlight.has && this.flashlight.on);
    ui.setStamina(this.player.stamina);
    ui.setInventory(this.inventory(), this.selected);
    ui.setObjective(objectiveFor(gs, this.pid));
    // Warnung bei leerer Batterie (einmalig pro Zustand)
    const low = this.flashlight.has && this.flashlight.battery < 0.12;
    if (low && !this._lowWarned) ui.message(holdsType(gs, this.pid, 'battery') ? 'Die Batterie wird schwach. [R] Batterie wechseln.' : 'Die Batterie wird schwach …');
    this._lowWarned = low;
  }

  /** Spieler tritt durch die offene Haustür ins Freie. */
  checkEscape() {
    const f = this.gs.flags;
    const me = this.gs.players[this.pid];
    if (f.frontOpen && !me.escaped && this.player.pos.z < -0.6) {
      this.request({ type: 'escape' });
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
