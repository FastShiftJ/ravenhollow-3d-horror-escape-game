/**
 * Audio-Engine auf Basis der Web Audio API.
 * Alle Geräusche werden prozedural synthetisiert (keine Downloads nötig).
 * Wer echte Aufnahmen nutzen will, trägt in SOUND_FILES eine URL pro Name ein:
 * dann wird die Datei geladen und statt der Synthese abgespielt.
 *
 * Räumlicher Klang: PannerNode (HRTF) pro Geräusch, Listener folgt der Kamera.
 */
import { settings } from './settings.js';

export const SOUND_FILES = {
  // doorOpen: 'audio/door_open.ogg',
};

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = {};
    this.noiseBuf = null;
    this.loops = new Map();
  }

  /** Muss aus einer Nutzeraktion heraus aufgerufen werden (Autoplay-Regeln). */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (err) {
      console.warn('[audio] AudioContext nicht verfügbar', err);
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.sfx = c.createGain();
    this.music = c.createGain();
    this.sfx.connect(this.master);
    this.music.connect(this.master);
    // Sanfter Limiter gegen Übersteuerung
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 6;
    this.master.connect(comp).connect(c.destination);
    // Weißes Rauschen als Grundlage vieler Geräusche
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    settings.onChange(() => this.applyVolumes());
    for (const [name, url] of Object.entries(SOUND_FILES)) this.loadFile(name, url);
    this.startAmbience();
  }

  /* ---------- Dauerhafte Klangkulisse ---------- */

  /** Dauerschleife aus gefiltertem Rauschen. */
  noiseLoop(dest, filters, gain) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    let node = src;
    for (const [type, freq, q] of filters) {
      const f = c.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q ?? 0.7;
      node.connect(f);
      node = f;
    }
    const g = c.createGain();
    g.gain.value = gain;
    node.connect(g).connect(dest);
    src.start(0, Math.random() * 1.5);
    return { src, gain: g, filter: node };
  }

  /**
   * Regen auf dem Dach, Wind in den Ritzen und ein tiefes Brummen, dessen
   * Lautstärke mit der Gefahr steigt. Läuft auf dem Musik-Bus („Musik & Atmosphäre“).
   */
  startAmbience() {
    const c = this.ctx;
    const amb = c.createGain();
    amb.gain.value = 1;
    amb.connect(this.music);
    this.amb = {
      out: amb,
      rain: this.noiseLoop(amb, [['highpass', 900], ['lowpass', 5200]], 0.035),
      rainLow: this.noiseLoop(amb, [['lowpass', 380]], 0.05),
      wind: this.noiseLoop(amb, [['bandpass', 420, 2.2]], 0.0),
    };
    // Wind: langsame, unregelmäßige Böen (zwei LFOs auf Frequenz und Lautstärke)
    const lfo = (freq, depth, param) => {
      const o = c.createOscillator();
      o.frequency.value = freq;
      const g = c.createGain();
      g.gain.value = depth;
      o.connect(g).connect(param);
      o.start();
    };
    this.amb.wind.gain.gain.value = 0.03;
    lfo(0.07, 0.025, this.amb.wind.gain.gain);
    lfo(0.11, 160, this.amb.wind.filter.frequency);
    // Tiefes Brummen (zwei leicht verstimmte Sinustöne → Schwebung)
    const drone = c.createGain();
    drone.gain.value = 0.0;
    drone.connect(amb);
    for (const f of [41.2, 41.7, 61.9]) {
      const o = c.createOscillator();
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = f > 60 ? 0.3 : 0.6;
      o.connect(g).connect(drone);
      o.start();
    }
    this.amb.drone = drone;
  }

  /**
   * Klangkulisse an die Lage anpassen.
   * @param {object} p { danger 0..1, sanity 0..1, inGame }
   */
  setAmbience({ danger = 0, sanity = 1, inGame = false }) {
    if (!this.amb) return;
    const t = this.ctx.currentTime;
    const fear = Math.max(danger, (1 - sanity) * 0.6);
    this.amb.drone.gain.setTargetAtTime(inGame ? 0.05 + fear * 0.22 : 0.03, t, 0.8);
    this.amb.rain.gain.gain.setTargetAtTime(inGame ? 0.035 : 0.05, t, 1);
  }

  async loadFile(name, url) {
    try {
      const res = await fetch(url);
      this.buffers[name] = await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch (err) {
      console.warn('[audio] Datei konnte nicht geladen werden:', url, err);
    }
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = settings.get();
    this.master.gain.value = s.masterVolume;
    this.sfx.gain.value = s.sfxVolume;
    this.music.gain.value = s.musicVolume;
  }

  /** Hörerposition und -ausrichtung von der Kamera übernehmen. */
  updateListener(camera) {
    if (!this.ctx) return;
    const L = this.ctx.listener;
    const p = camera.position;
    const f = camera.getWorldDirection(this._f ??= camera.position.clone());
    const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(p.x, t, 0.02); L.positionY.setTargetAtTime(p.y, t, 0.02); L.positionZ.setTargetAtTime(p.z, t, 0.02);
      L.forwardX.setTargetAtTime(f.x, t, 0.02); L.forwardY.setTargetAtTime(f.y, t, 0.02); L.forwardZ.setTargetAtTime(f.z, t, 0.02);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(p.x, p.y, p.z);
      L.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  /** Ausgang für ein Geräusch: räumlich (pos) oder direkt. */
  out(pos, gain = 1, bus = this.sfx, opts = {}) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = gain;
    if (pos) {
      const p = c.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = opts.ref ?? 1.2;
      p.rolloffFactor = opts.rolloff ?? 1.3;
      p.maxDistance = 40;
      if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } else p.setPosition(...pos);
      g.connect(p).connect(bus);
      g.panner = p;
    } else {
      g.connect(bus);
    }
    return g;
  }

  noise(dest, t0, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 1, attack = 0.005, freqEnd } = {}) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
  }

  tone(dest, t0, dur, { type = 'sine', freq = 440, freqEnd, gain = 0.5, attack = 0.005 } = {}) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    o.connect(g).connect(dest);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
    return o;
  }

  /**
   * Spielt ein Geräusch ab.
   * @param {string} name
   * @param {number[]} [pos] Weltposition – ohne: nicht-räumlich (UI/eigene Aktionen)
   */
  play(name, pos, volume = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    if (this.buffers[name]) {
      const src = c.createBufferSource();
      src.buffer = this.buffers[name];
      src.connect(this.out(pos, volume));
      src.start(t);
      return;
    }
    const synth = SYNTHS[name];
    if (!synth) return;
    synth(this, this.out(pos, volume, name === 'musicbox' ? this.music : this.sfx, name === 'musicbox' ? { ref: 2.5, rolloff: 0.8 } : {}), t);
  }
}

/* ---------- Synthesizer pro Geräusch ---------- */
const SYNTHS = {
  click(a, o, t) { a.noise(o, t, 0.03, { type: 'highpass', freq: 3000, gain: 0.5 }); },
  pickup(a, o, t) {
    a.noise(o, t, 0.12, { freq: 1800, q: 0.8, gain: 0.35 });
    a.tone(o, t + 0.02, 0.12, { freq: 520, freqEnd: 780, gain: 0.08 });
  },
  drop(a, o, t) {
    a.noise(o, t, 0.18, { type: 'lowpass', freq: 400, gain: 0.9 });
    a.tone(o, t, 0.2, { freq: 110, freqEnd: 60, gain: 0.5 });
  },
  battery(a, o, t) {
    a.noise(o, t, 0.04, { type: 'highpass', freq: 2500, gain: 0.5 });
    a.noise(o, t + 0.18, 0.05, { type: 'highpass', freq: 2000, gain: 0.6 });
  },
  doorOpen(a, o, t) {
    // Knarren: rau modulierter Sägezahn durch Bandpass
    const c = a.ctx;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(95, t);
    osc.frequency.linearRampToValueAtTime(150, t + 0.45);
    osc.frequency.linearRampToValueAtTime(110, t + 0.9);
    const lfo = c.createOscillator();
    lfo.frequency.value = 23;
    const lg = c.createGain(); lg.gain.value = 18;
    lfo.connect(lg).connect(osc.frequency);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 4;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.08); g.gain.linearRampToValueAtTime(0.0008, t + 0.95);
    osc.connect(bp).connect(g).connect(o);
    osc.start(t); lfo.start(t); osc.stop(t + 1); lfo.stop(t + 1);
    a.noise(o, t, 0.05, { freq: 2500, q: 2, gain: 0.4 });
  },
  doorClose(a, o, t) {
    a.noise(o, t, 0.25, { type: 'lowpass', freq: 300, gain: 1 });
    a.tone(o, t, 0.25, { freq: 70, freqEnd: 45, gain: 0.6 });
    a.noise(o, t + 0.02, 0.04, { freq: 3000, q: 2, gain: 0.4 });
  },
  locked(a, o, t) {
    for (let i = 0; i < 4; i++) a.noise(o, t + i * 0.07 + Math.random() * 0.02, 0.05, { freq: 1500 + Math.random() * 800, q: 3, gain: 0.5 });
  },
  unlock(a, o, t) {
    a.noise(o, t, 0.05, { freq: 3200, q: 4, gain: 0.6 });
    a.noise(o, t + 0.15, 0.08, { freq: 2200, q: 4, gain: 0.7 });
    a.tone(o, t + 0.15, 0.12, { freq: 1800, gain: 0.05 });
  },
  drawer(a, o, t) {
    a.noise(o, t, 0.35, { freq: 700, freqEnd: 400, q: 1.5, gain: 0.45, attack: 0.04 });
    a.noise(o, t + 0.3, 0.06, { type: 'lowpass', freq: 500, gain: 0.5 });
  },
  hatch(a, o, t) {
    SYNTHS.doorOpen(a, o, t);
    a.noise(o, t + 0.6, 0.3, { type: 'lowpass', freq: 250, gain: 0.9 });
  },
  fuse(a, o, t) {
    a.noise(o, t, 0.08, { type: 'lowpass', freq: 600, gain: 0.8 });
    a.noise(o, t + 0.08, 0.25, { type: 'highpass', freq: 4000, gain: 0.25 });
  },
  power(a, o, t) {
    a.noise(o, t, 0.3, { type: 'lowpass', freq: 200, gain: 1.2 });
    a.tone(o, t + 0.1, 2.5, { type: 'sawtooth', freq: 50, gain: 0.08, attack: 0.3 });
    a.tone(o, t + 0.1, 2.5, { type: 'sine', freq: 100, gain: 0.08, attack: 0.3 });
  },
  keypad(a, o, t) { a.tone(o, t, 0.07, { type: 'square', freq: 1250, gain: 0.08 }); },
  error(a, o, t) { a.tone(o, t, 0.45, { type: 'square', freq: 150, gain: 0.15 }); },
  safeOpen(a, o, t) {
    a.tone(o, t, 0.08, { type: 'square', freq: 1300, gain: 0.08 });
    a.tone(o, t + 0.12, 0.08, { type: 'square', freq: 1700, gain: 0.08 });
    a.noise(o, t + 0.3, 0.15, { type: 'lowpass', freq: 500, gain: 1 });
    SYNTHS.doorOpen(a, o, t + 0.45);
  },
  boards(a, o, t) {
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.35 + Math.random() * 0.1;
      a.noise(o, tt, 0.18, { freq: 900, q: 1.2, gain: 1.1 });
      a.noise(o, tt, 0.06, { type: 'highpass', freq: 3000, gain: 0.7 });
      a.tone(o, tt, 0.15, { freq: 180, freqEnd: 90, gain: 0.3 });
    }
  },
  chains(a, o, t) {
    a.noise(o, t, 0.1, { freq: 2500, q: 2, gain: 1 });
    for (let i = 0; i < 12; i++) {
      a.tone(o, t + 0.1 + i * 0.045 + Math.random() * 0.03, 0.15, { type: 'triangle', freq: 2200 + Math.random() * 2500, gain: 0.08 });
    }
  },
  lever(a, o, t) {
    a.noise(o, t, 0.12, { freq: 1200, q: 3, gain: 0.8 });
    a.tone(o, t, 0.3, { type: 'triangle', freq: 320, freqEnd: 280, gain: 0.15 });
  },
  grate(a, o, t) {
    a.noise(o, t, 1.4, { type: 'bandpass', freq: 350, q: 1, gain: 0.7, attack: 0.1 });
    for (let i = 0; i < 6; i++) a.noise(o, t + i * 0.22, 0.08, { freq: 1800, q: 4, gain: 0.35 });
  },
  footstep(a, o, t) {
    a.noise(o, t, 0.09, { type: 'lowpass', freq: 450 + Math.random() * 200, gain: 0.5 });
    a.noise(o, t, 0.05, { freq: 1600 + Math.random() * 500, q: 2, gain: 0.12 });
  },
  /* ----- Kreatur ----- */
  /** Schwerer, dumpfer Schritt mit leisem Knarren der Dielen */
  monsterStep(a, o, t) {
    a.tone(o, t, 0.18, { freq: 70 + Math.random() * 15, freqEnd: 40, gain: 0.55 });
    a.noise(o, t, 0.14, { type: 'lowpass', freq: 260, gain: 0.7 });
    if (Math.random() < 0.35) a.noise(o, t + 0.05, 0.35, { type: 'bandpass', freq: 900 + Math.random() * 500, q: 12, gain: 0.12 });
  },
  /** Tiefes, gurgelndes Stöhnen */
  groan(a, o, t) {
    const dur = 1.6 + Math.random();
    const base = 55 + Math.random() * 20;
    a.tone(o, t, dur, { type: 'sawtooth', freq: base, freqEnd: base * 0.7, gain: 0.16, attack: 0.3 });
    a.tone(o, t, dur, { type: 'sawtooth', freq: base * 1.51, freqEnd: base, gain: 0.07, attack: 0.4 });
    a.noise(o, t, dur, { type: 'bandpass', freq: 420, q: 3, gain: 0.25, attack: 0.3, freqEnd: 260 });
  },
  /** Knurren beim Beginn der Jagd */
  growl(a, o, t) {
    for (let i = 0; i < 3; i++) {
      a.tone(o, t + i * 0.02, 1.3, { type: 'sawtooth', freq: 48 + i * 23, freqEnd: 38 + i * 17, gain: 0.22, attack: 0.05 });
    }
    a.noise(o, t, 1.4, { type: 'bandpass', freq: 600, q: 2, gain: 0.55, attack: 0.05, freqEnd: 300 });
  },
  /** Hechelnder, rasselnder Atem während der Jagd */
  breath(a, o, t) {
    a.noise(o, t, 0.45, { type: 'bandpass', freq: 1100, q: 1.5, gain: 0.35, attack: 0.12, freqEnd: 700 });
    a.noise(o, t + 0.5, 0.55, { type: 'bandpass', freq: 800, q: 1.5, gain: 0.3, attack: 0.15, freqEnd: 500 });
    a.tone(o, t, 0.9, { type: 'sawtooth', freq: 62, gain: 0.06, attack: 0.1 });
  },
  /** Kreischen beim Fang */
  scream(a, o, t) {
    for (let i = 0; i < 4; i++) {
      a.tone(o, t, 1.6, { type: 'sawtooth', freq: 380 + i * 117 + Math.random() * 40, freqEnd: 160 + i * 60, gain: 0.16, attack: 0.02 });
    }
    a.noise(o, t, 1.7, { type: 'bandpass', freq: 2400, q: 0.8, gain: 0.7, attack: 0.02, freqEnd: 900 });
  },
  /** Kreatur reißt eine Tür auf (lauter als normales Öffnen) */
  doorBang(a, o, t) {
    a.noise(o, t, 0.35, { type: 'lowpass', freq: 500, gain: 1.2 });
    a.tone(o, t, 0.3, { freq: 90, freqEnd: 45, gain: 0.6 });
    a.noise(o, t + 0.02, 0.5, { type: 'bandpass', freq: 700, q: 6, gain: 0.25, freqEnd: 400 });
  },
  /** Schranktür quietscht */
  wardrobeOpen(a, o, t) {
    a.noise(o, t, 0.7, { type: 'bandpass', freq: 1400, q: 18, gain: 0.3, attack: 0.08, freqEnd: 900 });
    a.noise(o, t + 0.6, 0.12, { type: 'lowpass', freq: 600, gain: 0.4 });
  },
  /** Rascheln unter dem Bett */
  bedCheck(a, o, t) {
    a.noise(o, t, 0.5, { type: 'bandpass', freq: 2500, q: 0.7, gain: 0.25, attack: 0.05 });
    a.noise(o, t + 0.3, 0.25, { type: 'lowpass', freq: 400, gain: 0.3 });
  },
  /** Herzschlag (nicht räumlich): Doppelschlag „lub-dub“ */
  heartbeat(a, o, t) {
    a.tone(o, t, 0.16, { freq: 58, freqEnd: 40, gain: 0.9, attack: 0.01 });
    a.tone(o, t + 0.2, 0.14, { freq: 52, freqEnd: 38, gain: 0.6, attack: 0.01 });
  },
  /** Schreck-Akzent, wenn die Jagd auf dich beginnt */
  stinger(a, o, t) {
    for (const f of [110, 116.5, 155.6, 233]) a.tone(o, t, 2.2, { type: 'sawtooth', freq: f, gain: 0.07, attack: 0.02 });
    a.noise(o, t, 1.2, { type: 'highpass', freq: 3000, gain: 0.2, attack: 0.01 });
  },
  /** Wiederbelebt */
  revive(a, o, t) {
    a.tone(o, t, 0.5, { freq: 330, freqEnd: 495, gain: 0.15 });
    a.tone(o, t + 0.12, 0.6, { freq: 495, gain: 0.1 });
  },
  /** Donner: Knall + langes, tiefes Grollen */
  thunder(a, o, t) {
    a.noise(o, t, 0.5, { type: 'lowpass', freq: 2500, freqEnd: 300, gain: 0.5, attack: 0.01 });
    a.noise(o, t + 0.05, 4.5, { type: 'lowpass', freq: 220, freqEnd: 60, gain: 1.4, attack: 0.25 });
    a.noise(o, t + 0.6, 2.8, { type: 'lowpass', freq: 160, freqEnd: 50, gain: 0.9, attack: 0.4 });
  },
  /** Das Haus arbeitet: kurzes Knarzen von Holz */
  creak(a, o, t) {
    const c = a.ctx;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    const f0 = 60 + Math.random() * 70;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f0 * (1.2 + Math.random() * 0.5), t + 0.6);
    const lfo = c.createOscillator();
    lfo.frequency.value = 14 + Math.random() * 18;
    const lg = c.createGain(); lg.gain.value = 12;
    lfo.connect(lg).connect(osc.frequency);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600 + Math.random() * 500; bp.Q.value = 5;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.12); g.gain.linearRampToValueAtTime(0.0008, t + 0.7);
    osc.connect(bp).connect(g).connect(o);
    osc.start(t); lfo.start(t); osc.stop(t + 0.75); lfo.stop(t + 0.75);
  },
  /** Fernes Klopfen in den Wänden */
  knock(a, o, t) {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      a.noise(o, t + i * 0.32, 0.12, { type: 'lowpass', freq: 260, gain: 0.8 });
      a.tone(o, t + i * 0.32, 0.12, { freq: 85, freqEnd: 55, gain: 0.35 });
    }
  },
  /** Flüstern: Rauschen durch wandernde Formant-Filter in Silben-Hüllkurven */
  whisper(a, o, t) {
    const c = a.ctx;
    const src = c.createBufferSource();
    src.buffer = a.noiseBuf;
    src.loop = true;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    const dur = 1.2 + Math.random() * 1.4;
    // Silben
    let tt = t;
    while (tt < t + dur) {
      const len = 0.08 + Math.random() * 0.18;
      g.gain.linearRampToValueAtTime(0.12 + Math.random() * 0.14, tt + len * 0.3);
      g.gain.linearRampToValueAtTime(0.005, tt + len);
      tt += len + Math.random() * 0.08;
    }
    g.gain.linearRampToValueAtTime(0, tt + 0.05);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    g.connect(hp);
    for (const [f0, f1] of [[1400, 2600], [2400, 3400], [3600, 5200]]) {
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6;
      bp.frequency.setValueAtTime(f0, t);
      for (let x = t; x < tt; x += 0.15) bp.frequency.linearRampToValueAtTime(f0 + Math.random() * (f1 - f0), x + 0.15);
      src.connect(bp).connect(g);
    }
    hp.connect(o);
    src.start(t, Math.random());
    src.stop(tt + 0.1);
  },
  /** Ping-Markierung eines Mitspielers (dezenter Doppelton) */
  ping(a, o, t) {
    a.tone(o, t, 0.18, { freq: 1175, gain: 0.08, attack: 0.004 });
    a.tone(o, t + 0.09, 0.26, { freq: 1568, gain: 0.06, attack: 0.004 });
  },
  /** Ruf eines Mitspielers: gedämpfte Stimme aus Richtung des Rufenden */
  call(a, o, t) {
    a.noise(o, t, 0.32, { freq: 700, q: 3, gain: 0.5, attack: 0.03, freqEnd: 950 });
    a.tone(o, t, 0.34, { type: 'triangle', freq: 210, freqEnd: 260, gain: 0.14, attack: 0.03 });
  },
  /** Schiefe, verstimmte Spieluhr-Melodie (ca. 14 s) */
  musicbox(a, o, t) {
    const melody = [76, 79, 83, 81, 79, 76, 74, 76, 79, 76, 72, 71, 72, 74, 76, 0, 76, 79, 83, 84, 83, 79, 76, 74, 72, 74, 76, 0];
    const step = 0.48;
    let tt = t;
    for (let rep = 0; rep < 1; rep++) {
      melody.forEach((n, i) => {
        if (n) {
          const detune = 1 + (Math.random() - 0.5) * 0.012 - i * 0.0012; // Feder lässt nach
          const f = 440 * 2 ** ((n - 69) / 12) * detune;
          a.tone(o, tt, 1.4, { freq: f, gain: 0.22 });
          a.tone(o, tt, 0.5, { freq: f * 2.76, gain: 0.05 });
          a.tone(o, tt, 0.25, { freq: f * 5.4, gain: 0.02 });
        }
        tt += step * (1 + i * 0.006);
      });
    }
  },
};

export const audio = new AudioEngine();
