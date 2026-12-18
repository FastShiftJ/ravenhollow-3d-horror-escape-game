/**
 * RAVENHOLLOW – Einstiegspunkt.
 * Initialisiert Renderer, Szene, Haus, Spieler und UI und steuert den
 * Spielzustand (Laden → Menü → Spiel ⇄ Pause → Ende).
 *
 * Spiellogik: Die autoritative Simulation (puzzles.js) läuft beim Host –
 * im Solo-Modus also hier im Browser. Alle Aktionen gehen über request():
 * Solo/Host fragen die Simulation direkt, Clients schicken die Anfrage über
 * die Sitzung (session.js) an den Host und warten auf seine Bestätigung.
 * Die Kreatur (monster.js) lebt in der Simulation; hier wird sie nur
 * dargestellt (MonsterView) und ihr Zustand in Bild und Ton übersetzt.
 */
import '@fontsource-variable/inter';
import * as THREE from 'three';
import { settings } from './settings.js';
import { ui } from './ui/ui.js';
import { TouchControls } from './ui/touch.js';
import { Input } from './engine/input.js';
import { buildMaterials, materials } from './world/materials.js';
import { buildHouse, roomAt, POWERED_ROOMS } from './world/house.js';
import { getHouseDef } from './world/layouts.js';
import { PostFX } from './fx/post.js';
import { Atmosphere } from './fx/atmosphere.js';
import { Fixtures } from './world/fixtures.js';
import { Player } from './player.js';
import { Flashlight } from './flashlight.js';
import { Interactor } from './interact.js';
import { ItemView, INVENTORY_SLOTS } from './items.js';
import { Simulation, objectiveFor, holdsType, isActive } from './puzzles.js';
import { MonsterView } from './monster.js';
import { DIFFICULTY, DOWN_TIME, REVIVE_TIME } from './config.js';
import { audio } from './audio.js';
import { randomSeed } from './util/rng.js';
import { Session } from './session.js';
import { RemotePlayers } from './players.js';
import { social, CALLS } from './ui/social.js';
import { lobbyUi, inviteLink, copyText } from './ui/lobby.js';
import { normalizeCode, isValidCode } from './net.js';
import { ITEM_DEFS } from './items.js';

const QUALITY = {
  low: { pixelRatio: 0.75, shadow: 512, aniso: 2 },
  medium: { pixelRatio: 1, shadow: 1024, aniso: 4 },
  high: { pixelRatio: 1.5, shadow: 1024, aniso: 8 },
};

const LOCAL_ID = 'p0';
const CLIENT_STATS_RATE = 2; // s – Client meldet seine Strecke für die Endstatistik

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
    this.difficulty = settings.get().difficulty;
    this.heartT = 0;
    this.scareT = 0; // läuft nach dem Fang (Kamera auf die Kreatur)
    this.reviving = null; // Spieler-ID, die gerade wiederbelebt wird
    this.mode = 'solo'; // 'solo' | 'host' | 'client'
    this.session = null;
    this.busy = new Set(); // Client: laufende Anfragen (gegen Doppelklicks)
    this.sanity = 1; // 1 = ruhig, 0 = Panik (nur Optik/Ton, lokal)
    this.danger = 0;
    this.resScale = 1; // dynamische Auflösung (sinkt, wenn die Bildrate einbricht)
    this.slowWindows = 0;
    this.fastWindows = 0;
    this.houseSoundT = 12;
    this.whisperT = 8;
    this.exposureDip = 0;
  }

  get online() { return this.mode !== 'solo'; }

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
    r.info.autoReset = false;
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
    this.house = buildHouse(this.scene, materials, settings.get().house);
    ui.setProgress(0.84, 'Verstecke Gegenstände …');
    await tick();

    /* --- Spieler, Taschenlampe, Interaktion, Rätsel --- */
    this.input = new Input(this.canvas);
    this.player = new Player(this.camera);
    this.player.onFootstep = (v) => audio.play('footstep', null, 0.25 + v * 0.5);
    this.flashlight = new Flashlight(this.scene, { shadowSize: q.shadow });
    this.atmo = new Atmosphere(this.scene, this.house, materials, this.flashlight);
    this.atmo.onThunder = (delay, vol) => setTimeout(() => audio.play('thunder', null, vol * (settings.get().strongEffects ? 1 : 0.6)), delay * 1000);
    this.post = new PostFX(r, this.scene, this.camera);
    this.applyQuality();
    this.interactor = new Interactor(this.camera, this.house.world);
    for (const it of this.house.interactables) this.interactor.add(it.mesh);
    this.fixtures = new Fixtures(this.scene, this.house, materials, this.interactor);
    this.items = new ItemView(this.scene, materials, this.interactor);
    ui.setProgress(0.88, 'Der Hausherr erwacht …');
    await tick();
    this.simEmit = (ev) => {
      this.onSimEvent(ev);
      if (this.mode === 'host') this.session?.hostEvent(ev);
    };
    this.sim = new Simulation(this.house, this.simEmit);
    this.monster = new MonsterView(this.scene);
    this.remote = new RemotePlayers(this.scene);

    this.touch = new TouchControls(this.input, {
      onPause: () => this.pause(),
      onSelectSlot: (i) => { this.selected = i; },
    });
    lobbyUi.initJoin((code) => this.joinRoom(code));
    lobbyUi.onDifficulty((d) => this.session?.setDifficulty(d));
    lobbyUi.onHouse((id) => { settings.set({ house: id }); this.session?.setHouse(id); });
    ui.onHousePick = (id) => this.selectHouse(id);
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

    // Einladungslink (?room=CODE) → direkt beitreten
    const room = normalizeCode(new URLSearchParams(location.search).get('room') ?? '');
    if (room) {
      this.openJoin(room);
      if (isValidCode(room)) this.joinRoom(room);
    }
  }

  applyQuality() {
    const q = QUALITY[settings.get().quality];
    // Touch-Geräte (Tablets/Handys) rendern höchstens mit Pixelverhältnis 1 – spart viel GPU-Last
    const cap = this.input?.touchMode ? Math.min(q.pixelRatio, 1) : q.pixelRatio;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, cap) * this.resScale);
    if (this.post) {
      this.post.configure(settings.get().quality);
      this.post.resize();
    }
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
    this.post?.resize();
  }

  /* ---------------- Runde ---------------- */

  /** Neue Runde: Seed erzeugen (Host), Zustand aufbauen, Welt zurücksetzen. */
  newRound(seed = randomSeed(), ids = [this.pid]) {
    this.seed = seed;
    this.applyRound(this.sim.newRound(seed, this.difficulty, ids));
    return this.gs;
  }

  /** Host: Runde für alle Spieler der Lobby erzeugen (Session ruft das auf). */
  createNetRound(ids, difficulty, house) {
    this.difficulty = difficulty;
    if (house) this.loadHouse(house);
    return this.newRound(randomSeed(), ids);
  }

  /**
   * Wechselt das Haus: Geometrie, Rätselobjekte, Wegnetz und Simulation werden
   * neu aufgebaut. Gegenstände, Kreatur-Optik und Spieler bleiben bestehen.
   * @returns {boolean} true, wenn tatsächlich gewechselt wurde
   */
  loadHouse(id) {
    const def = getHouseDef(id);
    if (this.house?.id === def.id) return false;
    for (const it of this.house.interactables) this.interactor.remove(it.mesh);
    this.fixtures.dispose();
    this.house.dispose();
    this.house = buildHouse(this.scene, materials, def);
    this.interactor.world = this.house.world;
    for (const it of this.house.interactables) this.interactor.add(it.mesh);
    this.fixtures = new Fixtures(this.scene, this.house, materials, this.interactor);
    this.atmo.house = this.house;
    this.sim = new Simulation(this.house, this.simEmit);
    this.monster.initialized = false;
    // Sofort einen passenden Rundenzustand anlegen (Türen, Schubladen des neuen Hauses)
    this.gs = this.sim.newRound(randomSeed(), this.difficulty, [this.pid]);
    this.items.clear();
    this.fixtures.setupRound(this.gs);
    // Andere Lichtanzahl → Shader jetzt vorkompilieren statt beim ersten Blick zu ruckeln
    this.renderer.compile(this.scene, this.camera);
    return true;
  }

  /** Hauptmenü: anderes Haus gewählt → Kulisse im Hintergrund wechseln. */
  selectHouse(id) {
    if (this.state !== 'menu') return;
    if (this.loadHouse(id)) {
      this.newRound();
      ui.showScreen('menu');
    }
  }

  /** Beide Seiten: Runde mit dem Zustand des Hosts beginnen. */
  startNetRound(state) {
    if (this.mode === 'client') {
      this.difficulty = state.difficulty;
      if (state.house) this.loadHouse(state.house);
      this.applyRound(state);
    }
    this.beginPlay();
  }

  /** Client: neuer Zustand vom Host (20 Hz). */
  onNetState(s) {
    if (this.mode === 'client' && (this.state === 'playing' || this.state === 'paused' || this.state === 'ended')) this.gs = s;
  }

  /** Welt und lokale Werte auf einen Rundenzustand zurücksetzen. */
  applyRound(state) {
    this.gs = state;
    this.items.clear();
    this.fixtures.setupRound(this.gs);
    for (const d of this.house.doors) { d.open = false; d.angle = 0; d.collider.enabled = true; }
    this.house.hatch.setOpen(false);
    this.selected = 0;
    this.distance = 0;
    this.flashlight.battery = 1;
    // Jeder startet mit eingeschalteter Taschenlampe in der Hand
    this.flashlight.has = holdsType(state, this.pid, 'flashlight');
    this.flashlight.on = this.flashlight.has;
    this.flashlight.drain = DIFFICULTY[this.difficulty].drain;
    this.flashlight.flicker = 0;
    this.leverHeld = false;
    this.reviving = null;
    this.scareT = 0;
    this.monster.initialized = false;
    this.sanity = 1;
    this.danger = 0;
    this.hideView = null;
    this.busy.clear();
    this._escapeSent = false;
    this.statsT = 0;
    this.remote.clear();
    social.clearPings();
    ui.setDanger(0);
    ui.setHideOverlay(null);
    ui.setDowned(null);
    ui.setHoldProgress(null);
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
    this.monster.update(dt, gs.monster, this.camera, this.house.world);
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

  /**
   * Aktion an die Simulation. Solo/Host: sofort lokal. Client: an den Host,
   * der sie prüft und bestätigt (so kann niemand einen Gegenstand doppelt aufheben).
   * Gibt immer ein Promise mit {ok, msg, …} zurück.
   * @param key optional: gleichartige Anfragen nicht doppelt senden, solange eine läuft
   */
  request(action, key = null) {
    const show = (res) => {
      if (res?.msg) ui.message(res.msg);
      return res ?? { ok: false };
    };
    if (this.mode !== 'client') return Promise.resolve(show(this.sim.handle(this.pid, action)));
    if (key) {
      if (this.busy.has(key)) return Promise.resolve({ ok: false, busy: true });
      this.busy.add(key);
    }
    return this.session.request(action).then((res) => {
      if (key) this.busy.delete(key);
      return show(res);
    });
  }

  /** Ereignisse der Simulation (Geräusche, Meldungen, Ende). */
  onSimEvent(ev) {
    if (ev.to && ev.to !== this.pid) return;
    switch (ev.type) {
      case 'sound': audio.play(ev.name, ev.pos); break;
      case 'msg': ui.message(ev.text, 3600); break;
      case 'battery': this.flashlight.addBattery(1); break;
      case 'power': audio.play('power'); break;
      case 'chase': if (ev.pid === this.pid) audio.play('stinger'); break;
      case 'caught':
        if (ev.pid === this.pid) {
          // Schreckmoment: Kamera reißt zur Kreatur herum
          this.scareT = 1.6;
          this.flashlight.flicker = 1;
          ui.scare();
          ui.closeReader(); ui.closeKeypad(); this.modal = null;
          this.releaseLever();
        } else {
          ui.message('Ein Schrei hallt durchs Haus. Jemand wurde erwischt!', 4000);
        }
        break;
      case 'end': {
        if (this.state !== 'playing' && this.state !== 'paused') break;
        const delay = ev.result === 'caught' || this.scareT > 0 ? 2600 : 900;
        setTimeout(() => { if (this.state === 'playing' || this.state === 'paused') this.showEnd(ev.result); }, delay);
        break;
      }
      default: break; // 'noise' wertet die Kreatur in der Simulation aus
    }
  }

  /** Aktuelle Pose des lokalen Spielers für die Simulation (Sicht/Gehör der Kreatur). */
  pose() {
    const p = this.player, c = this.camera.position;
    const r = (v) => Math.round(v * 100) / 100;
    return {
      p: [r(p.pos.x), r(p.pos.y), r(p.pos.z)], cam: [r(c.x), r(c.y), r(c.z)],
      yaw: r(p.yaw), pitch: r(p.pitch), n: r(p.noise), f: this.flashlight.on, c: p.crouching,
    };
  }

  me() { return this.gs.players[this.pid] ?? { left: true }; }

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
    this.leaveSession();
    this.mode = 'solo';
    this.pid = LOCAL_ID;
    this.difficulty = settings.get().difficulty;
    this.loadHouse(settings.get().house);
    this.newRound();
    this.beginPlay();
  }

  /** Gemeinsamer Rundenbeginn (Solo und Koop): Spawn, HUD, Begrüßung. */
  beginPlay() {
    audio.init();
    const ids = Object.keys(this.gs.players).sort();
    const slot = Math.max(0, ids.indexOf(this.pid));
    this.player.spawn(this.house.spawnPoints[slot % this.house.spawnPoints.length], this.house.spawnYaw);
    this.state = 'playing';
    this.input.enabled = true;
    document.body.classList.toggle('mp', this.online);
    ui.showScreen(null);
    ui.showHud(true);
    ui.message(this.online
      ? `Ihr wacht im Wohnzimmer auf. ${ids.length > 1 ? 'Bleibt zusammen – oder teilt euch auf.' : ''}`
      : this.input.touchMode
      ? 'Du wachst im Wohnzimmer auf. Links bewegen, rechts wischen zum Umsehen.'
      : 'Du wachst im Wohnzimmer auf. Nur deine Taschenlampe hilft gegen die Dunkelheit. [F]', 5000);
    setTimeout(() => {
      if (this.state === 'playing') ui.message('Sei leise. Etwas lebt in diesem Haus.', 4500);
    }, 5200);
    this.input.lock();
    this.canvas.focus();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.input.keys.clear();
    this.releaseLever();
    this.stopRevive();
    if (social.chatOpen()) social.closeChat();
    document.getElementById('pause-mp').classList.toggle('hidden', !this.online);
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
    this.touch.show(false);
    ui.showHud(false);
    ui.setDanger(0);
    ui.setHideOverlay(null);
    social.closeChat();
    const gs = this.gs;
    const me = this.me();
    const t = me.escapeTime ?? gs.time;
    const mm = Math.floor(t / 60), ss = String(Math.floor(t % 60)).padStart(2, '0');
    const iEscaped = !!me.escaped;
    const solo = Object.keys(gs.players).length === 1;
    const team = Object.values(gs.players);
    const escapedCount = team.filter((p) => p.escaped).length;
    let eyebrow, title, sub;
    if (iEscaped) {
      eyebrow = 'Entkommen';
      title = 'Du bist entkommen.';
      sub = solo || escapedCount === team.length
        ? 'Hinter dir fällt die Tür ins Schloss. Ravenhollow schweigt.'
        : `${escapedCount} von ${team.length} haben es nach draußen geschafft.`;
    } else if (result === 'escaped') {
      eyebrow = 'Teilweise entkommen';
      title = 'Deine Freunde sind draußen.';
      sub = 'Du nicht. Das Haus behält, was es fangen kann.';
    } else {
      eyebrow = 'Game Over';
      title = solo ? 'Der Hausherr hat dich gefunden.' : 'Der Hausherr hat euch alle gefunden.';
      sub = 'Niemand hat das Haus verlassen.';
    }
    ui.showEnd({
      eyebrow, title, sub,
      stats: [
        { value: `${mm}:${ss}`, label: 'Zeit', big: true },
        { value: me.pickups, label: 'Gegenstände aufgehoben' },
        { value: me.batteriesUsed, label: 'Batterien verbraucht' },
        { value: `${Math.round(this.distance)} m`, label: 'Zurückgelegt' },
        { value: me.chased ?? 0, label: 'Verfolgt worden' },
        { value: me.hides ?? 0, label: 'Versteckt' },
        { value: gs.stats.safeAttempts, label: 'Tresor-Versuche' },
        { value: DIFFICULTY[gs.difficulty].name, label: 'Schwierigkeit' },
        { value: gs.code, label: 'Tresorcode dieser Runde' },
      ],
    });
    // Koop: Host bringt alle zurück in die Lobby, Clients warten darauf
    const again = document.querySelector('#end [data-action="again"]');
    again.textContent = this.mode === 'solo' ? 'Nochmal spielen' : this.mode === 'host' ? 'Zurück zur Lobby' : 'Warte auf den Host …';
    again.disabled = this.mode === 'client';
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
      // Koop-Kommunikation geht auch als Zuschauer
      if (this.online) {
        if (code === 'KeyT') { this.openChat(); return; }
        if (code === 'TouchCall') { social.toggleCallPanel((i) => (i === 'chat' ? this.openChat() : this.call(i))); return; }
        const call = CALLS.findIndex((c) => c.key === code);
        if (call >= 0) { this.call(call); return; }
        if (code === 'KeyG') { this.ping(); return; }
      }
      // Gefangen oder Zuschauer: nur noch das Inventar ansehen
      if (!isActive(this.me()) && code !== 'Tab') return;
      if (code === 'KeyF') {
        if (!this.flashlight.has) ui.message('Du hast keine Taschenlampe.');
        else {
          this.flashlight.toggle();
          audio.play('click');
          if (this.flashlight.battery <= 0) ui.message('Die Batterie ist leer. [R] wechselt die Batterie.');
        }
      }
      if (code === 'KeyE') {
        const me = this.me();
        if (me.hide != null) this.leaveHide();
        else if (this.reviveCandidate()) this.startRevive();
        else if (isActive(me)) this.interact();
      }
      if (code === 'KeyR') this.request({ type: 'battery', pos: this.feet() }, 'battery');
      if (code === 'KeyQ') this.dropOrGive();
      if (code === 'Tab') ui.toggleInventory();
      if (/^Digit[1-6]$/.test(code)) this.selected = Number(code.slice(-1)) - 1;
    });
    this.input.on('keyup', (code) => {
      if (code === 'KeyE') { this.releaseLever(); this.stopRevive(); }
    });
    this.input.on('wheel', (dir) => {
      if (this.state !== 'playing' || this.modal) return;
      this.selected = (this.selected + dir + INVENTORY_SLOTS) % INVENTORY_SLOTS;
    });
    this.input.on('mousedown', (button) => {
      if (this.state !== 'playing') return;
      if (button === 1) { if (this.online && !this.modal) this.ping(); return; }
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
        case 'create': this.createRoom(); break;
        case 'join': this.openJoin(); break;
        case 'join-submit': this.joinRoom(lobbyUi.joinCode()); break;
        case 'net-cancel': this.quitToMenu(); break;
        case 'copy-code': this.copy(this.session?.code, 'Code kopiert.'); break;
        case 'copy-link': this.copy(this.session?.code && inviteLink(this.session.code), 'Einladungslink kopiert.'); break;
        case 'lobby-main': this.lobbyMain(); break;
        case 'settings': ui.openSettings(); break;
        case 'close-settings': ui.closeSettings(); break;
        case 'resume': this.resume(); break;
        case 'quit': this.quitToMenu(); break;
        case 'again':
          if (this.mode === 'solo') this.startSolo();
          else if (this.mode === 'host') this.session.returnToLobby();
          break;
        case 'close-keypad': this.closeModal(); break;
        case 'close-reader': if (this.modal === 'reader') this.closeModal(); break;
        default: break;
      }
    });
  }

  /* ---------------- Koop: Raum, Lobby, Sitzung ---------------- */

  /** Hauptmenü-Kachel „Raum erstellen“. */
  async createRoom() {
    audio.init();
    this.leaveSession();
    this.mode = 'host';
    this.pid = 'p0';
    const session = this.session = new Session(this);
    lobbyUi.pending('Raum wird erstellt …');
    ui.showScreen('lobby');
    try {
      await session.host();
      // Wenn der Signalserver die Verbindung verliert, bleibt der Raum für
      // verbundene Spieler offen – neue können dann aber nicht beitreten.
    } catch (err) {
      if (this.session !== session) return;
      this.session = null;
      this.mode = 'solo';
      lobbyUi.error(err.message ?? 'Der Raum konnte nicht erstellt werden.');
      document.getElementById('lobby-title').textContent = 'Kein Raum';
    }
  }

  openJoin(prefill = '') {
    this.leaveSession();
    lobbyUi.openJoin(prefill);
    ui.showScreen('join');
  }

  /** Mit Roomcode beitreten (Button, Enter oder ?room=CODE). */
  async joinRoom(input) {
    const code = normalizeCode(input);
    if (!isValidCode(code)) {
      lobbyUi.joinError('Ein Roomcode hat 6 Zeichen: Buchstaben ohne O und I, Ziffern 2–9.');
      return;
    }
    if (this._joining) return;
    this._joining = true;
    audio.init();
    this.leaveSession();
    lobbyUi.joinBusy(true);
    lobbyUi.joinError('Verbinde mit dem Raum …', true);
    const session = this.session = new Session(this);
    this.mode = 'client';
    try {
      await session.join(code);
      if (this.session !== session) return;
      this.pid = session.pid;
      lobbyUi.pending('Verbunden');
      if (session.lobby) this.onLobby(session.lobby);
      ui.showScreen('lobby');
    } catch (err) {
      if (this.session === session) {
        session.leave();
        this.session = null;
        this.mode = 'solo';
        lobbyUi.joinError(err.message ?? 'Beitreten fehlgeschlagen.');
      }
    } finally {
      this._joining = false;
      lobbyUi.joinBusy(false);
    }
  }

  /** Lobby-Zustand vom Host (oder vom eigenen Host-Code). */
  onLobby(lobby) {
    if (!this.session) return;
    if (!this.bgWorker) this.startBackgroundTicker();
    lobbyUi.render(lobby, this.session.pid, this.mode === 'host');
    // Gewähltes Haus schon in der Lobby bauen (Kulisse + kein Warten beim Start)
    if (lobby.house && this.state !== 'playing' && this.state !== 'paused' && this.loadHouse(lobby.house)) {
      this.newRound();
      ui.showScreen('lobby');
    }
  }

  /** Host: „Runde starten“ · Client: „Bereit“ umschalten. */
  lobbyMain() {
    const s = this.session;
    if (!s?.lobby) return;
    if (this.mode === 'host') {
      if (!s.allReady()) { lobbyUi.error('Noch nicht alle sind bereit.', true); return; }
      s.startRound();
    } else {
      const me = s.lobby.players.find((p) => p.pid === s.pid);
      s.setReady(!me?.ready);
    }
  }

  /** Nach einer Koop-Runde: alle zurück in die Lobby. */
  backToLobby() {
    this.state = 'lobby';
    this.input.enabled = false;
    this.input.unlock();
    this.touch.show(false);
    this.releaseLever();
    social.closeChat();
    social.clearPings();
    this.remote.clear();
    ui.closeReader(); ui.closeKeypad(); ui.toggleInventory(false); ui.closeSettings();
    this.modal = null;
    ui.showHud(false);
    ui.setDanger(0); ui.setHideOverlay(null); ui.setDowned(null);
    document.body.classList.remove('mp');
    // Frische Kulisse für den Lobby-Hintergrund
    this.newRound();
    this.menuTime = 0;
    this.flashlight.has = true;
    this.flashlight.on = true;
    lobbyUi.error(null);
    if (this.session?.lobby) this.onLobby(this.session.lobby);
    ui.showScreen('lobby');
  }

  /** Verbindung beendet (Host weg, Netzwerkfehler) → Hauptmenü mit Meldung. */
  onSessionClosed(text) {
    if (!this.session) return;
    this.session = null;
    this.mode = 'solo';
    this.pid = LOCAL_ID;
    this.toMenu();
    ui.toast(text);
  }

  /** Sitzung sauber verlassen (Host: Raum schließen, Client: austreten). */
  leaveSession() {
    if (!this.session) return;
    const s = this.session;
    this.session = null;
    s.leave();
    this.mode = 'solo';
    this.pid = LOCAL_ID;
  }

  quitToMenu() {
    this.leaveSession();
    this.toMenu();
  }

  /** Zurück ins Hauptmenü und eine frische Solo-Runde als Kulisse vorbereiten. */
  toMenu() {
    ui.closeSettings();
    social.closeChat();
    this.remote.clear();
    document.body.classList.remove('mp');
    this.newRound();
    this.enterMenu();
  }

  async copy(text, done) {
    if (!text) return;
    ui.toast(await copyText(text) ? done : 'Kopieren nicht möglich – bitte manuell markieren.');
  }

  /* ---------- Chat, Rufe, Pings ---------- */

  openChat() {
    if (social.chatOpen() || !this.session) return;
    const wasEnabled = this.input.enabled;
    this.input.enabled = false;
    this.input.keys.clear();
    this.noAutoPause = true;
    this.input.unlock();
    social.openChat((text) => this.session?.chat(text), () => {
      this.noAutoPause = false;
      if (this.state === 'playing') {
        this.input.enabled = wasEnabled && !this.modal;
        if (!this.modal) this.input.lock();
      }
    });
  }

  call(i) {
    if (!this.session || !CALLS[i]) return;
    const now = performance.now();
    if (now - (this._callT ?? 0) < 1200) return; // kein Dauerfeuer
    this._callT = now;
    this.session.chat(CALLS[i].text, true);
  }

  onChat(m) {
    social.addChat(m.name, m.color, m.text, m.call);
    if (m.call && m.pid !== this.pid) {
      const pose = this.remote.poseOf(m.pid);
      audio.play('call', pose ? pose.p : null);
    }
  }

  /** Mittelklick / G: Ort oder angeschauten Gegenstand für alle markieren. */
  ping() {
    if (!this.session || this.state !== 'playing') return;
    const now = performance.now();
    if (now - (this._pingT ?? 0) < 600) return;
    this._pingT = now;
    const it = this.interactor.current;
    let pos, label;
    if (it?.center) {
      pos = [it.center.x, it.center.y, it.center.z];
      label = it.kind === 'item' ? ITEM_DEFS[this.gs.items[it.id]?.type]?.name ?? 'Gegenstand' : (this.labelFor(it) || 'Hier');
    } else {
      // Blickstrahl bis zur nächsten Wand (statische Geometrie), max. 25 m
      const c = this.camera.position;
      const f = this.camera.getWorldDirection(new THREE.Vector3());
      const w = this.house.world;
      let lo = 0, hi = 25;
      if (!w.segmentBlocked(c.x, c.y, c.z, c.x + f.x * hi, c.y + f.y * hi, c.z + f.z * hi, true)) hi = 25;
      else {
        for (let i = 0; i < 14; i++) {
          const mid = (lo + hi) / 2;
          if (w.segmentBlocked(c.x, c.y, c.z, c.x + f.x * mid, c.y + f.y * mid, c.z + f.z * mid, true)) hi = mid; else lo = mid;
        }
      }
      const d = Math.max(0.5, lo - 0.1);
      pos = [c.x + f.x * d, c.y + f.y * d, c.z + f.z * d];
      label = 'Hier';
    }
    this.session.ping(pos.map((v) => Math.round(v * 100) / 100), label);
  }

  onPing(m) {
    social.addPing(m.pos, m.label, m.color, m.name);
    audio.play('ping', m.pos);
  }

  /** Mitspieler direkt vor mir (für Übergeben mit Q). */
  lookTeammate() {
    if (!this.online) return null;
    const c = this.camera.position;
    const f = this.camera.getWorldDirection(new THREE.Vector3());
    let best = null, bestD = 2.4;
    for (const [pid, p] of Object.entries(this.gs.players)) {
      if (pid === this.pid || !isActive(p) || p.hide != null) continue;
      const pose = this.remote.poseOf(pid);
      if (!pose) continue;
      const dx = pose.p[0] - c.x, dz = pose.p[2] - c.z, dy = pose.p[1] + 1.1 - c.y;
      const d = Math.hypot(dx, dy, dz);
      if (d > bestD) continue;
      if ((dx * f.x + dy * f.y + dz * f.z) / d < 0.82) continue;
      best = pid; bestD = d;
    }
    return best;
  }

  dropOrGive() {
    const to = this.lookTeammate();
    if (!to) { this.dropSelected(); return; }
    const inv = this.gs.inventories[this.pid];
    if (!inv?.[this.selected]) { ui.message('Kein Gegenstand im gewählten Slot.'); return; }
    this.request({ type: 'give', slot: this.selected, to }, 'give');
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
    this.request({ type: 'drop', slot: this.selected, pos: [p.x + f.x * d, p.y + 0.4, p.z + f.z * d], yaw: this.player.yaw }, 'drop');
  }

  /* ---------- Verstecke ---------- */

  async enterHide(idx) {
    const res = await this.request({ type: 'hide', idx }, 'hide');
    if (!res.ok || this.state === 'menu') return;
    const h = this.house.hides[idx];
    const dir = h.exit.clone().sub(h.inside).setY(0).normalize();
    this.hideView = { idx, base: Math.atan2(dir.x, dir.z) + Math.PI, dir, h, since: this.time };
    this.player.yaw = this.hideView.base;
    this.player.pitch = 0;
    this.flashlight.on = false; // Licht aus – es würde dich verraten
    ui.message(h.type === 'wardrobe'
      ? 'Du ziehst die Schranktür hinter dir zu. Halt den Atem an.'
      : 'Du kriechst unter das Bett. Staub. Stille.', 3200);
  }

  async leaveHide() {
    const res = await this.request({ type: 'unhide' }, 'hide');
    if (res.busy) return;
    if (res.ok && res.exit) {
      this.player.spawn(new THREE.Vector3(...res.exit), this.player.yaw);
    }
    this.hideView = null;
  }

  /** Kamera im Versteck: durch die Schranktür / unter dem Bett hervor. */
  applyHideCamera() {
    const v = this.hideView;
    const p = this.player;
    let rel = p.yaw - v.base;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const wardrobe = v.h.type === 'wardrobe';
    rel = Math.max(-1.0, Math.min(1.0, rel));
    p.yaw = v.base + rel;
    p.pitch = Math.max(wardrobe ? -0.45 : -0.12, Math.min(wardrobe ? 0.35 : 0.25, p.pitch));
    const reach = wardrobe ? 0.34 : v.h.inside.distanceTo(v.h.exit) - 0.62;
    this.camera.position.copy(v.h.inside).addScaledVector(v.dir, reach);
    this.camera.position.y = v.h.inside.y + (wardrobe ? 1.55 : 0.2);
    this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
  }

  /* ---------- Wiederbeleben (Multiplayer) ---------- */

  /** Nächster gefangener Mitspieler in Reichweite. */
  reviveCandidate() {
    const me = this.me();
    if (!isActive(me) || !me.pose) return null;
    let best = null, bestD = 1.8;
    for (const [pid, p] of Object.entries(this.gs.players)) {
      if (pid === this.pid || !p.down || !p.pose) continue;
      const d = Math.hypot(p.pose.p[0] - this.player.pos.x, p.pose.p[2] - this.player.pos.z);
      if (d < bestD && Math.abs(p.pose.p[1] - this.player.pos.y) < 1.2) { best = pid; bestD = d; }
    }
    return best;
  }

  startRevive() {
    const target = this.reviveCandidate();
    if (!target) return;
    this.reviving = target;
    this.request({ type: 'revive', target, on: true });
  }

  stopRevive() {
    if (!this.reviving) return;
    this.request({ type: 'revive', target: this.reviving, on: false });
    this.reviving = null;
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
        this.request({ type: 'pickup', itemId: it.id, prefer: this.selected, pos: this.feet() }, 'item:' + it.id);
        break;
      case 'hide': this.enterHide(it.id); break;
      case 'door':
        if (it.def.grate) { ui.message('Das Gitter bewegt sich keinen Millimeter. Irgendwo muss ein Mechanismus sein.'); break; }
        this.request({ type: 'door', id: it.id, pos, running: this.player.sprinting }, 'door:' + it.id);
        break;
      case 'hatch': this.request({ type: 'hatch' }, 'hatch'); break;
      case 'drawer': this.request({ type: 'drawer', idx: it.id, pos: this.feet() }, 'drawer:' + it.id); break;
      case 'fusebox': this.request({ type: 'fusebox' }, 'fusebox'); break;
      case 'musicbox': this.request({ type: 'musicbox' }, 'musicbox'); break;
      case 'front': this.request({ type: 'front' }, 'front'); break;
      case 'safe': {
        const f = this.gs.flags;
        if (f.safeOpen) break;
        if (!f.power) { ui.message('Das Tastenfeld des Tresors ist tot. Kein Strom.'); break; }
        this.openModal('keypad');
        ui.openKeypad((kind, code) => {
          if (kind === 'key') { audio.play('keypad'); return; }
          this.request({ type: 'safeCode', code }, 'safe').then((res) => {
            if (res.busy || this.modal !== 'keypad') return;
            if (res.ok) this.closeModal();
            else ui.keypadError();
          });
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
          this.request({ type: 'leverWeight', pos }, 'lever');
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
    this.renderer.info.reset(); // mehrere Render-Durchgänge pro Bild (Post-Processing) zusammenzählen
    const rawDt = this.timer.getDelta();
    const dt = Math.min(rawDt, 0.05);
    this.time += dt;
    const s = settings.get();

    const inRound = this.state === 'playing' || this.state === 'paused';
    this.netStep();
    if (this.online) this.remote.update(dt, this.gs.players, this.pid);
    for (const d of this.house.doors) d.update(dt);
    this.house.hatch.update(dt);
    this.syncWorld(dt);

    this.touch.show(this.input.touchMode && this.state === 'playing' && this.modal !== 'keypad');
    if (this.state === 'playing') {
      const me = this.me();
      // Versteck vom Host beendet (z. B. herausgezogen)? Kurz warten, bis der
      // Zustand des Hosts die eigene Anfrage enthält.
      if (this.hideView && me.hide == null && this.time - this.hideView.since > 1) this.hideView = null;
      this.player.frozen = !!this.modal || !isActive(me) || me.hide != null || this.scareT > 0;
      this.player.update(dt, this.input, this.house.world, s);
      if (this.hideView) this.applyHideCamera();
      else if (this.scareT > 0) this.applyScareCamera(dt);
      else if (me.down) this.applyDownedCamera();
      else if (me.dead || me.escaped) this.applySpectatorCamera();
      this.distance += this.player.speedNow * dt;
      // Hebel nur halten, solange man daneben steht
      if (this.leverHeld && this.player.pos.distanceTo(this.fixtures.leverPos) > 2.2) this.releaseLever();
      if (this.reviving && this.reviveCandidate() !== this.reviving) this.stopRevive();
      this.updateHud();
      this.updateDanger(dt);
      this.checkEscape();
    } else if (this.state === 'menu' || this.state === 'lobby') {
      this.updateMenuCamera(dt);
    }
    if (inRound) social.update(dt, this.camera);
    this.flashlight.update(dt, this.camera);
    audio.updateListener(this.camera);
    this.renderFrame(dt, inRound);

    // FPS-Anzeige + dynamische Auflösung
    this.fps.frames++;
    this.fps.time += rawDt;
    if (this.fps.time >= 0.5) {
      this.fps.value = Math.round(this.fps.frames / this.fps.time);
      this.fps.frames = 0; this.fps.time = 0;
      if (this.state === 'playing') this.adaptResolution(this.fps.value);
      if (s.showFps && this.state === 'playing') {
        const room = roomAt(this.player.pos.x, this.player.pos.y + 0.1, this.player.pos.z);
        ui.setFps(`${this.fps.value} FPS · ${this.renderer.info.render.calls} Draws${room ? ' · ' + room.name : ''}`);
      }
    }
  }

  /**
   * Atmosphäre, Sanity und Nachbearbeitung, dann das Bild rendern.
   */
  renderFrame(dt, inRound) {
    const strong = settings.get().strongEffects;
    const gameTime = inRound || this.state === 'ended' ? this.gs.time : this.time;
    this.atmo.update(dt, this.camera, gameTime, this.gs.seed ?? 1, this.renderer.getPixelRatio());
    const flash = this.atmo.flash * (strong ? 1 : 0.3);
    this.ambient.intensity = 0.55 * (1 + flash * 1.6);
    if (!strong) for (const l of this.house.moonLights) l.intensity = l.userData.base * (1 + flash * 22);

    if (this.state === 'playing') this.updateSanity(dt);
    const panic = 1 - this.sanity;
    // Kurze Belichtungs-Einbrüche bei wenig Sanity („mir wird schwarz vor Augen“)
    this.exposureDip = Math.max(0, this.exposureDip - dt * 3);
    if (strong && panic > 0.55 && Math.random() < dt * panic * 0.25) this.exposureDip = 0.5 + Math.random() * 0.4;
    const inGame = this.state === 'playing' || this.state === 'paused';
    const danger = inGame ? this.danger : 0;
    audio.setAmbience({ danger, sanity: this.sanity, inGame });

    this.post.render(dt, {
      time: this.time,
      grain: (0.045 + panic * 0.07 + danger * 0.03) * (strong ? 1 : 0.35),
      vignette: inGame ? 0.32 + panic * 0.55 : 0.4,
      aberration: (danger * 0.012 + Math.max(0, panic - 0.5) * 0.006) * (strong ? 1 : 0.3),
      desaturate: inGame ? 0.1 + panic * 0.45 : 0.15,
      exposure: 1 - this.exposureDip * 0.6,
    });
  }

  /**
   * Sanity: sinkt im Dunkeln (ohne Lampe, kein Strom im Raum) und in der Nähe
   * der Kreatur, erholt sich im Licht. Wirkt nur auf Bild und Ton.
   */
  updateSanity(dt) {
    const me = this.me();
    if (!isActive(me) && !me.down && me.hide == null) { this.sanity = Math.min(1, this.sanity + dt * 0.2); return; }
    const p = this.player.pos;
    const room = roomAt(p.x, p.y + 0.1, p.z);
    const roomLit = this.fixtures.power > 0.5 && room && POWERED_ROOMS.includes(room.id);
    const lampLit = this.flashlight.on && this.flashlight.battery > 0;
    let rate = roomLit ? 1 / 25 : lampLit ? 1 / 60 : -1 / 75;
    rate -= this.danger * 0.03;
    if (me.hide != null) rate = Math.min(rate, -1 / 120); // eng und dunkel
    this.sanity = Math.max(0, Math.min(1, this.sanity + rate * dt));

    // Flüstern, wenn die Nerven blank liegen
    const panic = 1 - this.sanity;
    if (panic > 0.5) {
      this.whisperT -= dt;
      if (this.whisperT <= 0) {
        this.whisperT = 5 + Math.random() * 9 * (1.4 - panic);
        const a = Math.random() * Math.PI * 2;
        const c = this.camera.position;
        audio.play('whisper', [c.x + Math.cos(a) * 1.4, c.y + 0.1, c.z + Math.sin(a) * 1.4], 0.4 + (panic - 0.5) * 1.2);
      }
    }
    // Das Haus arbeitet: Knarzen und Klopfen in der Nähe
    this.houseSoundT -= dt;
    if (this.houseSoundT <= 0) {
      this.houseSoundT = 9 + Math.random() * 22;
      const a = Math.random() * Math.PI * 2, d = 4 + Math.random() * 6;
      audio.play(Math.random() < 0.75 ? 'creak' : 'knock', [p.x + Math.cos(a) * d, p.y + 1 + Math.random() * 1.5, p.z + Math.sin(a) * d], 0.6 + Math.random() * 0.4);
    }
  }

  /** Dynamische Auflösung: hält die Bildrate, indem die Render-Auflösung nachgibt. */
  adaptResolution(fps) {
    if (fps < 48) { this.slowWindows++; this.fastWindows = 0; } else if (fps > 57) { this.fastWindows++; this.slowWindows = 0; } else { this.slowWindows = this.fastWindows = 0; }
    let next = this.resScale;
    if (this.slowWindows >= 3 && this.resScale > 0.6) next = this.resScale - 0.1;
    if (this.fastWindows >= 12 && this.resScale < 1) next = this.resScale + 0.1;
    if (next !== this.resScale) {
      this.resScale = Math.round(next * 10) / 10;
      this.slowWindows = this.fastWindows = 0;
      this.applyQuality();
    }
  }

  /**
   * Simulation (Solo/Host) und Netzwerk voranbringen. Läuft in Echtzeit:
   * große Zeitsprünge (langsame Bilder) werden in 50-ms-Schritte zerlegt, damit
   * die Kreatur nicht langsamer wird, wenn der Host ruckelt. Wird zusätzlich vom
   * Hintergrund-Takt aufgerufen, falls der Host-Tab nicht sichtbar ist.
   */
  netStep() {
    const now = performance.now();
    const dt = Math.min(0.25, Math.max(0, (now - (this.lastStep ?? now)) / 1000));
    this.lastStep = now;
    this.session?.pulse();
    if (this.state === 'playing' || this.state === 'paused') {
      // Solo pausiert die Welt; im Koop läuft sie beim Host immer weiter
      const pose = this.state === 'playing' || this.online ? this.pose() : null;
      if (this.mode !== 'client' && (this.state === 'playing' || this.online)) {
        this.sim.setPose(this.pid, pose);
        for (let t = dt; t > 1e-4; t -= 0.05) this.sim.update(Math.min(t, 0.05));
      }
      this.session?.tick(dt, pose);
      if (this.mode === 'client') {
        this.statsT += dt;
        if (this.statsT > CLIENT_STATS_RATE) { this.statsT = 0; this.session.request({ type: 'stats', distance: Math.round(this.distance) }); }
      }
    } else if (this.state === 'ended' && this.mode === 'host') {
      this.session?.tick(dt, null);
    }
  }

  /**
   * Hintergrund-Takt im Koop: Browser drosseln requestAnimationFrame in
   * verdeckten Tabs auf null. Ein Worker-Timer läuft weiter (20 Hz), damit die
   * Welt beim Host nicht einfriert und niemand wegen Stille als getrennt gilt,
   * wenn jemand kurz das Fenster wechselt.
   */
  startBackgroundTicker() {
    try {
      const src = 'setInterval(() => postMessage(0), 50);';
      const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = () => {
        if (document.hidden && this.online) this.netStep();
      };
      this.bgWorker = worker;
    } catch (err) {
      console.info('[net] Hintergrund-Takt nicht verfügbar:', err?.message ?? err);
    }
  }

  /** Kamera reißt nach dem Fang zum Gesicht der Kreatur herum. */
  applyScareCamera(dt) {
    this.scareT -= dt;
    const head = this.monster.rig.head.getWorldPosition(new THREE.Vector3());
    const c = this.camera.position;
    const dx = head.x - c.x, dy = head.y - c.y, dz = head.z - c.z;
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const k = 1 - Math.exp(-dt * 14);
    let d = yaw - this.player.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.player.yaw += d * k;
    this.player.pitch += (pitch - this.player.pitch) * k;
    const shake = Math.max(0, this.scareT) * 0.03;
    this.camera.rotation.set(this.player.pitch + (Math.random() - 0.5) * shake, this.player.yaw + (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 'YXZ');
    if (this.scareT <= 0) this.flashlight.flicker = 0;
  }

  /** Am Boden: Blick knapp über dem Fußboden, leicht gekippt. */
  applyDownedCamera() {
    const p = this.player;
    p.pitch = Math.max(-0.3, Math.min(0.6, p.pitch));
    this.camera.position.set(p.pos.x, p.pos.y + 0.28, p.pos.z);
    this.camera.rotation.set(p.pitch, p.yaw, 0.45, 'YXZ');
  }

  /** Zuschauer: folgt einem Mitspieler, der noch steht. */
  applySpectatorCamera() {
    const others = Object.entries(this.gs.players).filter(([pid, p]) => pid !== this.pid && isActive(p) && p.pose);
    if (!others.length) return;
    const [pid, p] = others[Math.floor(this.time / 12) % others.length];
    const pose = this.remote.poseOf(pid) ?? p.pose; // interpoliert = ruhiges Bild
    this.camera.position.set(...pose.cam);
    this.camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    this.spectating = pid;
  }

  /** Nähe der Kreatur → roter Rand, Herzschlag, flackernde Lampe. */
  updateDanger(dt) {
    const m = this.gs.monster;
    if (!m) return;
    const me = this.me();
    const c = this.camera.position;
    const d = Math.hypot(m.pos[0] - c.x, m.pos[1] + 1.2 - c.y, m.pos[2] - c.z);
    const hunted = m.mode === 'chase' && m.target === this.pid;
    let danger = Math.max(0, Math.min(1, (10 - d) / 8));
    if (m.mode === 'dormant') danger *= 0.5;
    if (hunted) danger = Math.max(danger, 0.75);
    if (!isActive(me) && !me.down) danger = 0;
    ui.setDanger(danger * 0.85);
    this.danger = danger;
    if (this.scareT <= 0) this.flashlight.flicker = Math.max(0, Math.min(1, (6 - d) / 4)) * (m.mode === 'dormant' ? 0.4 : 1);
    // Herzschlag: schneller und lauter, je näher sie ist
    if (danger > 0.12) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        this.heartT = 1.15 - danger * 0.75;
        audio.play('heartbeat', null, 0.35 + danger * 0.65);
      }
    } else {
      this.heartT = 0;
    }
  }

  updateHud() {
    const gs = this.gs;
    // Taschenlampe nur nutzbar, wenn man sie trägt
    this.flashlight.has = holdsType(gs, this.pid, 'flashlight');
    if (!this.flashlight.has) this.flashlight.on = false;
    const me = gs.players[this.pid];
    const reviveFor = this.reviveCandidate();
    const it = this.modal || !isActive(me) || me.hide != null || reviveFor ? null : this.interactor.update();
    if (me.hide != null) ui.setHint('Versteck verlassen');
    else if (reviveFor) ui.setHint(this.reviving ? 'Wiederbeleben …' : 'Gedrückt halten: Wiederbeleben');
    else ui.setHint(it ? this.labelFor(it) : '');
    ui.setHideOverlay(this.hideView ? this.hideView.h.type : null);
    ui.setHoldProgress(this.reviving ? (gs.players[this.reviving]?.reviveT ?? 0) / REVIVE_TIME : null);
    if (me.down) {
      const solo = Object.keys(gs.players).length === 1;
      ui.setDowned(solo
        ? { title: 'Erwischt', text: 'Der Hausherr hat dich gefunden.', frac: null }
        : me.reviver
          ? { title: 'Am Boden', text: 'Du wirst wiederbelebt …', frac: me.reviveT / REVIVE_TIME }
          : { title: 'Am Boden', text: `Ein Mitspieler kann dich noch ${Math.ceil(me.downT)} s lang wiederbeleben.`, frac: me.downT / DOWN_TIME });
    } else if (me.dead || (me.escaped && this.online)) {
      const name = this.session?.info(this.spectating)?.name;
      ui.setDowned({
        title: me.escaped ? 'Entkommen' : 'Zuschauer',
        text: name ? `Du siehst ${name} zu.` : 'Du siehst deinen Mitspielern zu.',
        frac: null,
      });
    } else {
      ui.setDowned(null);
    }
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
    if (f.frontOpen && !me.escaped && !this._escapeSent && this.player.pos.z < -0.6) {
      this._escapeSent = true;
      this.request({ type: 'escape' }).then((res) => { if (!res.ok) this._escapeSent = false; });
    }
  }

  /** Langsame Kamerafahrt im Flur mit eingeschalteter Taschenlampe (Menühintergrund). */
  updateMenuCamera(dt) {
    this.menuTime += dt;
    const t = this.menuTime * 0.08;
    const z = 1.2 + (Math.sin(t) * 0.5 + 0.5) * 1.6;
    this.camera.position.set(this.house.def.hcx + Math.sin(t * 0.7) * 0.4, 1.55 + Math.sin(this.menuTime * 0.9) * 0.02, z);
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
if (new URLSearchParams(location.search).has('debug')) { window.__RH = game; game.THREE = THREE; }
