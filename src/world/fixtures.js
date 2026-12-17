/**
 * Rätsel-Objekte im Haus (nur Darstellung + Interaktions-Anker):
 * Schubladen, Sicherungskasten, Tresor, Hinweise (Kalender, Kinderzeichnung,
 * Standuhr, Zettel), Spieluhr, Hebel, Barrikade der Haustür, Bretter vor der
 * Dachbodenluke und die Deckenlampen, die mit dem Strom angehen.
 *
 * Der Zustand kommt immer aus der Simulation (puzzles.js); sync(state)
 * gleicht die Optik daran an. Interaktive Meshes tragen userData.interactable
 * = { kind, id, label(state) }.
 */
import * as THREE from 'three';

const _mv = new THREE.Vector3();

/* ---------- Hinweis-Texturen ---------- */

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function agePaper(ctx, w, h, base = '#d8ccb0') {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(90,60,20,${Math.random() * 0.06})`;
    ctx.beginPath();
    ctx.arc(Math.random() * w, Math.random() * h, Math.random() * w * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(70,45,15,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Wandkalender: ein Tag (1–9) rot eingekreist. */
export function drawCalendar(day) {
  const [c, ctx] = canvas(512, 700);
  agePaper(ctx, 512, 700, '#e2dac6');
  ctx.fillStyle = '#5b1a14';
  ctx.fillRect(0, 0, 512, 120);
  ctx.fillStyle = '#efe6d2';
  ctx.font = 'bold 64px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('OKTOBER', 256, 82);
  ctx.fillStyle = '#3a2e22';
  ctx.font = '26px Georgia, serif';
  ctx.fillText('1987', 256, 160);
  const days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  ctx.font = 'bold 22px Georgia, serif';
  days.forEach((d, i) => ctx.fillText(d, 50 + i * 69, 210));
  ctx.font = '30px Georgia, serif';
  const start = 3; // Oktober 1987 begann an einem Donnerstag
  for (let n = 1; n <= 31; n++) {
    const idx = start + n - 1;
    const x = 50 + (idx % 7) * 69, y = 262 + Math.floor(idx / 7) * 78;
    ctx.fillStyle = idx % 7 === 6 ? '#8a2018' : '#2c241c';
    ctx.fillText(String(n), x, y);
    if (n === day) {
      ctx.strokeStyle = 'rgba(170,20,15,0.9)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(x, y - 10, 34, 28, -0.2, 0, Math.PI * 2.1);
      ctx.stroke();
      ctx.fillStyle = 'rgba(150,20,15,0.85)';
      ctx.font = 'italic 20px Georgia, serif';
      ctx.fillText('nie vergessen', x, y + 30);
      ctx.font = '30px Georgia, serif';
    }
  }
  return c;
}

/** Kinderzeichnung: ein Haus und N Raben. */
export function drawDrawing(ravens) {
  const [c, ctx] = canvas(640, 460);
  agePaper(ctx, 640, 460, '#f0ead8');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Wachsmalstift-Haus
  ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 7;
  ctx.strokeRect(330, 220, 200, 170);
  ctx.beginPath(); ctx.moveTo(310, 225); ctx.lineTo(430, 120); ctx.lineTo(550, 225); ctx.stroke();
  ctx.strokeStyle = '#a03020'; ctx.lineWidth = 6;
  ctx.strokeRect(410, 310, 45, 80);
  ctx.strokeStyle = '#d7a000';
  ctx.strokeRect(355, 255, 40, 35); ctx.strokeRect(470, 255, 40, 35);
  // Strichmännchen
  ctx.strokeStyle = '#334'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(130, 300, 18, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(130, 318); ctx.lineTo(130, 370); ctx.moveTo(100, 335); ctx.lineTo(160, 335);
  ctx.moveTo(130, 370); ctx.lineTo(110, 405); ctx.moveTo(130, 370); ctx.lineTo(150, 405); ctx.stroke();
  // Raben
  ctx.strokeStyle = '#111'; ctx.lineWidth = 6;
  for (let i = 0; i < ravens; i++) {
    const x = 70 + (i % 5) * 52 + (i >= 5 ? 26 : 0), y = 70 + (i >= 5 ? 70 : 0) + (i % 2) * 18;
    ctx.beginPath();
    ctx.moveTo(x - 20, y); ctx.quadraticCurveTo(x - 10, y - 16, x, y);
    ctx.quadraticCurveTo(x + 10, y - 16, x + 20, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#1f3a8a';
  ctx.font = 'bold 30px "Comic Sans MS", "Chalkboard SE", cursive';
  ctx.fillText('MEINE RABEN WONEN HIR', 40, 440);
  return c;
}

/** Ziffernblatt der Standuhr: Stundenzeiger auf H, Minutenzeiger auf 12. */
export function drawClock(hour) {
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = '#d9cfb3';
  ctx.beginPath(); ctx.arc(256, 256, 250, 0, Math.PI * 2); ctx.fill();
  agePaper(ctx, 512, 512, 'rgba(0,0,0,0)');
  ctx.strokeStyle = '#2a2016'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(256, 256, 236, 0, Math.PI * 2); ctx.stroke();
  const roman = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.fillStyle = '#2a2016';
  ctx.font = 'bold 40px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  roman.forEach((r, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(r, 256 + Math.cos(a) * 190, 256 + Math.sin(a) * 190);
  });
  const hand = (a, len, w) => {
    ctx.lineWidth = w; ctx.beginPath();
    ctx.moveTo(256, 256); ctx.lineTo(256 + Math.cos(a) * len, 256 + Math.sin(a) * len); ctx.stroke();
  };
  ctx.strokeStyle = '#111';
  hand((hour / 12) * Math.PI * 2 - Math.PI / 2, 120, 14);
  hand(-Math.PI / 2, 185, 7);
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(256, 256, 14, 0, Math.PI * 2); ctx.fill();
  return c;
}

/** Handgeschriebener Zettel mit der letzten Ziffer. */
export function drawNote(digit) {
  const [c, ctx] = canvas(420, 520);
  agePaper(ctx, 420, 520, '#e6dcc0');
  ctx.strokeStyle = 'rgba(80,100,160,0.35)'; ctx.lineWidth = 2;
  for (let y = 90; y < 520; y += 40) { ctx.beginPath(); ctx.moveTo(20, y); ctx.lineTo(400, y); ctx.stroke(); }
  ctx.fillStyle = '#20263f';
  ctx.font = 'italic 27px "Segoe Print", "Bradley Hand", "Brush Script MT", cursive';
  const lines = ['Ich vergesse alles.', 'Kalender, Raben, Uhr …', 'und zuletzt die', '', 'Er darf den Tresor', 'niemals öffnen.', '                 – M.'];
  lines.forEach((l, i) => ctx.fillText(l, 34, 80 + i * 40));
  ctx.font = 'bold 72px "Segoe Print", "Bradley Hand", cursive';
  ctx.fillText(String(digit), 180, 222);
  ctx.strokeStyle = '#20263f'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(200, 200, 52, 44, 0.1, 0, Math.PI * 2); ctx.stroke();
  return c;
}

function canvasMat(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.04 });
}

/* ---------- Fixtures ---------- */

export class Fixtures {
  constructor(scene, house, materials, interactor) {
    this.scene = scene;
    this.house = house;
    this.m = materials;
    this.interactor = interactor;
    this.group = new THREE.Group();
    this.group.name = 'fixtures';
    scene.add(this.group);
    this.drawers = [];
    this.readables = {};
    this.buildDrawers();
    this.buildFuseBox();
    this.buildSafe();
    this.buildMusicBox();
    this.buildLever();
    this.buildFrontBarricade();
    this.buildHatchBoards();
    this.buildLamps();
    this.buildHides();
    this.power = 0;
  }

  /** Macht ein Objekt (inkl. Kinder) interaktiv. */
  interactive(obj, data) {
    obj.traverse((o) => { o.userData.interactable = data; });
    obj.userData.interactable = data;
    this.interactor.add(obj);
    (this.registered ??= []).push(obj);
    return data;
  }

  /** Alles wieder abbauen (beim Hauswechsel) */
  dispose() {
    for (const o of this.registered ?? []) this.interactor.remove(o);
    this.registered = [];
    this.scene.remove(this.group);
    const shared = new Set(Object.values(this.m));
    this.group.traverse((o) => {
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) if (!shared.has(m)) { m.map?.dispose(); m.dispose(); }
      if (o.isLight) o.dispose?.();
    });
  }

  box(w, h, d, mat, x, y, z, parent = this.group) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /* --- Schubladen: oberste Schublade jeder Kommode --- */
  buildDrawers() {
    this.house.drawers.forEach((d, idx) => {
      const root = new THREE.Group();
      root.position.copy(d.origin);
      root.rotation.y = d.yaw;
      const slide = new THREE.Group();
      root.add(slide);
      const h = d.y1 - d.y0, w = d.w - 0.08;
      this.box(w, h - 0.02, 0.02, this.m.darkWood, 0, (d.y0 + d.y1) / 2, d.d / 2 + 0.01, slide);
      this.box(0.16, 0.03, 0.02, this.m.brass, 0, (d.y0 + d.y1) / 2 + 0.02, d.d / 2 + 0.03, slide);
      this.box(w - 0.04, 0.015, d.d - 0.06, this.m.darkWood, 0, d.y0 + 0.02, 0, slide); // Boden
      this.box(0.015, h - 0.05, d.d - 0.06, this.m.darkWood, -w / 2 + 0.03, d.y0 + h / 2, 0, slide);
      this.box(0.015, h - 0.05, d.d - 0.06, this.m.darkWood, w / 2 - 0.03, d.y0 + h / 2, 0, slide);
      this.group.add(root);
      const data = this.interactive(slide, {
        kind: 'drawer', id: idx,
        label: (s) => (s.drawers[idx]?.open ? 'Schublade schließen' : 'Schublade durchsuchen'),
      });
      this.drawers.push({ root, slide, def: d, amount: 0, data });
    });
  }

  /* --- Verstecke: unsichtbare Trefferflächen an Schranktür bzw. Bettkante --- */
  buildHides() {
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const h of this.house.hides) {
      const dir = new THREE.Vector3().subVectors(h.exit, h.inside).setY(0).normalize();
      const reach = h.inside.distanceTo(h.exit) - 0.5; // Abstand Mitte → Vorderkante
      const wardrobe = h.type === 'wardrobe';
      // Schrank: Fläche vor der Tür · Bett: ganzes Bett (Gegenstände darauf liegen höher und werden zuerst getroffen)
      const geo = wardrobe ? new THREE.BoxGeometry(1.15, 1.9, 0.06) : new THREE.BoxGeometry(2.0, 0.66, reach * 2 + 0.04);
      const m = new THREE.Mesh(geo, hitMat);
      m.position.copy(h.inside);
      if (wardrobe) m.position.addScaledVector(dir, reach + 0.03);
      m.position.y = h.inside.y + (wardrobe ? 1.05 : 0.33);
      m.rotation.y = Math.atan2(dir.x, dir.z);
      this.group.add(m);
      this.interactive(m, {
        kind: 'hide', id: h.idx,
        label: (s) => (Object.values(s.players).some((p) => p.hide === h.idx && !p.left) ? 'Besetzt' : h.label),
      });
    }
  }

  /** Weltposition für einen Gegenstand in Schublade idx (null = nicht sichtbar). */
  drawerItemPos(idx) {
    const dr = this.drawers[idx];
    if (!dr || dr.amount < 0.12) return null;
    const p = new THREE.Vector3(0.05, dr.def.y0 + 0.03, 0.02 + dr.amount * 0.32);
    dr.root.localToWorld(p);
    return { pos: [p.x, p.y, p.z], yaw: dr.def.yaw + 0.3 };
  }

  /* --- Sicherungskasten (Keller, Wand z = 12) --- */
  buildFuseBox() {
    const a = this.house.anchors.fuseBox;
    const FUSES_NEEDED = this.house.def.fuses;
    const g = new THREE.Group();
    g.position.copy(a.pos);
    g.rotation.y = a.yaw; // Front zeigt nach -z
    this.box(0.5, 0.62, 0.12, this.m.metal, 0, 0, 0.0, g);
    this.box(0.44, 0.56, 0.01, this.m.blackIron, 0, 0, 0.065, g);
    this.fuseSlots = [];
    const step = FUSES_NEEDED > 3 ? 0.1 : 0.13;
    for (let i = 0; i < FUSES_NEEDED; i++) {
      const x = (i - (FUSES_NEEDED - 1) / 2) * step;
      this.box(0.07, 0.14, 0.02, this.m.porcelain, x, 0.08, 0.075, g);
      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 10), this.m.porcelain);
      fuse.position.set(x, 0.08, 0.1);
      fuse.visible = false;
      g.add(fuse);
      this.fuseSlots.push(fuse);
    }
    // Hauptschalter + Kontrolllampe
    this.box(0.05, 0.12, 0.05, this.m.red, 0, -0.17, 0.09, g);
    this.powerLamp = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2010, emissiveIntensity: 0.6 }));
    this.powerLamp.position.set(0.17, 0.22, 0.08);
    g.add(this.powerLamp);
    // Warnschild
    const [c, ctx] = canvas(256, 128);
    ctx.fillStyle = '#e8c21a'; ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#111'; ctx.font = 'bold 34px Arial'; ctx.textAlign = 'center';
    ctx.fillText('SICHERUNGEN', 128, 56); ctx.font = '24px Arial'; ctx.fillText(`${FUSES_NEEDED} × 16 A`, 128, 96);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), canvasMat(c));
    sign.position.set(0, 0.42, 0.0);
    g.add(sign);
    this.group.add(g);
    // Kollision: Kasten vor der Wand (Front zeigt in Blickrichtung yaw)
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    const ex = Math.abs(fz) * 0.25 + Math.abs(fx) * 0.08, ez = Math.abs(fx) * 0.25 + Math.abs(fz) * 0.08;
    this.house.world.addStatic([a.pos.x - ex - fx * 0.05, a.pos.y - 0.31, a.pos.z - ez - fz * 0.05], [a.pos.x + ex - fx * 0.05, a.pos.y + 0.31, a.pos.z + ez - fz * 0.05]);
    this.interactive(g, {
      kind: 'fusebox', id: 'fusebox',
      label: (s) => (s.flags.power ? 'Sicherungskasten (Strom an)' : `Sicherungskasten (${s.flags.fuses}/${FUSES_NEEDED})`),
    });
  }

  /* --- Tresor (Arbeitszimmer) --- */
  buildSafe() {
    const a = this.house.anchors.safe;
    const g = new THREE.Group();
    g.position.copy(a.pos);
    g.rotation.y = a.yaw ?? 0; // Front (Tür) zeigt lokal nach +z
    const w = 0.62, h = 0.78, d = 0.55;
    // Korpus (Front bei +z offen)
    this.box(w, 0.05, d, this.m.metal, 0, 0.025, 0, g);
    this.box(w, 0.05, d, this.m.metal, 0, h - 0.025, 0, g);
    this.box(0.05, h, d, this.m.metal, -w / 2 + 0.025, h / 2, 0, g);
    this.box(0.05, h, d, this.m.metal, w / 2 - 0.025, h / 2, 0, g);
    this.box(w, h, 0.05, this.m.metal, 0, h / 2, -d / 2 + 0.025, g);
    this.box(w - 0.1, 0.02, d - 0.1, this.m.metal, 0, 0.3, 0, g); // Fachboden
    // Tür mit Scharnier links
    this.safeDoor = new THREE.Group();
    this.safeDoor.position.set(-w / 2, 0, d / 2);
    g.add(this.safeDoor);
    this.box(w, h, 0.06, this.m.metal, w / 2, h / 2, 0.03, this.safeDoor);
    this.box(0.05, 0.16, 0.04, this.m.blackIron, w - 0.08, h / 2, 0.08, this.safeDoor);
    // Tastenfeld mit Display
    this.keypadMat = new THREE.MeshStandardMaterial({ color: 0x0b0d0b, emissive: 0x22ff66, emissiveIntensity: 0 });
    this.box(0.16, 0.22, 0.02, this.m.blackIron, w / 2, h / 2 + 0.12, 0.07, this.safeDoor);
    this.box(0.12, 0.04, 0.01, this.keypadMat, w / 2, h / 2 + 0.2, 0.082, this.safeDoor);
    for (let i = 0; i < 12; i++) {
      this.box(0.025, 0.025, 0.01, this.m.porcelain, w / 2 - 0.04 + (i % 3) * 0.04, h / 2 + 0.14 - Math.floor(i / 3) * 0.035, 0.082, this.safeDoor);
    }
    // Gravur
    const [c, ctx] = canvas(512, 64);
    ctx.fillStyle = '#2b2b2b'; ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#c9b27a'; ctx.font = 'bold 24px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText('KALENDER · RABEN · UHR · ZETTEL', 256, 41);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.0625), canvasMat(c));
    plate.position.set(w / 2, 0.12, 0.061);
    this.safeDoor.add(plate);
    this.group.add(g);
    this.safeGroup = g;
    // 'noblock': blockiert die Bewegung, aber nicht die Sicht – sonst wäre der Inhalt nicht greifbar
    const odd = Math.abs(Math.sin(g.rotation.y)) > 0.5;
    const hx = (odd ? d : w) / 2, hz = (odd ? w : d) / 2;
    this.house.world.addStatic([g.position.x - hx, g.position.y, g.position.z - hz], [g.position.x + hx, g.position.y + h, g.position.z + hz], 'noblock');
    this.interactive(g, {
      kind: 'safe', id: 'safe',
      label: (s) => (s.flags.safeOpen ? 'Tresor (offen)' : s.flags.power ? 'Tresor: Code eingeben' : 'Tresor (Tastenfeld ohne Strom)'),
    });
  }

  safeItemPos() {
    const p = new THREE.Vector3(0, 0.33, 0.02);
    this.safeGroup.localToWorld(p);
    return { pos: [p.x, p.y, p.z], yaw: 0.2 };
  }

  /* --- Spieluhr (Dachboden) --- */
  buildMusicBox() {
    const a = this.house.anchors.musicBox;
    const g = new THREE.Group();
    g.position.copy(a.pos);
    g.rotation.y = 0.4;
    this.box(0.26, 0.12, 0.18, this.m.darkWood, 0, 0.06, 0, g);
    this.box(0.24, 0.005, 0.16, this.m.red, 0, 0.121, 0, g);
    this.musicLid = new THREE.Group();
    this.musicLid.position.set(0, 0.12, -0.09);
    g.add(this.musicLid);
    this.box(0.26, 0.025, 0.18, this.m.darkWood, 0, 0.012, 0.09, this.musicLid);
    // Tänzerin
    this.dancer = new THREE.Group();
    this.dancer.position.set(0, 0.125, 0);
    g.add(this.dancer);
    this.box(0.012, 0.07, 0.012, this.m.porcelain, 0, 0.035, 0, this.dancer);
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.035, 10), this.m.porcelain);
    skirt.position.y = 0.03;
    this.dancer.add(skirt);
    this.dancer.visible = false;
    // Kurbel
    this.crank = new THREE.Group();
    this.crank.position.set(0.135, 0.06, 0);
    g.add(this.crank);
    this.box(0.02, 0.008, 0.008, this.m.brass, 0.01, 0, 0, this.crank);
    this.box(0.008, 0.05, 0.008, this.m.brass, 0.02, 0.02, 0, this.crank);
    // Geheimfach (Schublade vorne)
    this.secret = this.box(0.2, 0.04, 0.02, this.m.darkWood, 0, 0.025, 0.1, g);
    this.group.add(g);
    this.musicGroup = g;
    this.interactive(g, {
      kind: 'musicbox', id: 'musicbox',
      label: (s) => (s.flags.music === 'idle' ? 'Spieluhr aufziehen (laut!)' : s.flags.music === 'playing' ? 'Spieluhr (spielt …)' : 'Spieluhr'),
    });
  }

  musicItemPos() {
    const p = new THREE.Vector3(0, 0.02, 0.17);
    this.musicGroup.localToWorld(p);
    return { pos: [p.x, p.y, p.z], yaw: 0.4 };
  }

  /* --- Hebel im Keller (hält das Eisengitter offen) --- */
  buildLever() {
    const a = this.house.anchors.lever;
    const pos = a.pos.clone();
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.y = a.yaw; // zeigt von der Wand in den Raum
    this.box(0.3, 0.5, 0.04, this.m.metal, 0, 0, 0, g);
    this.leverArm = new THREE.Group();
    this.leverArm.position.set(0, 0.12, 0.05);
    g.add(this.leverArm);
    this.box(0.04, 0.45, 0.04, this.m.blackIron, 0, 0.22, 0, this.leverArm);
    this.box(0.12, 0.05, 0.05, this.m.red, 0, 0.45, 0, this.leverArm);
    this.leverWeightMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.12, 14), this.m.blackIron);
    this.leverWeightMesh.position.set(0, 0.32, 0.12);
    this.leverWeightMesh.visible = false;
    this.leverArm.add(this.leverWeightMesh);
    // Seilzug zur Decke Richtung Gitter
    this.box(0.015, 1.1, 0.015, this.m.blackIron, 0, 0.8, 0.0, g);
    this.group.add(g);
    this.leverPos = pos;
    this.interactive(g, {
      kind: 'lever', id: 'lever',
      label: (s, ctx) => {
        if (s.flags.leverWeight) return 'Hebel (Gewicht hängt daran)';
        if (ctx?.hasWeight) return 'Gewicht an den Hebel hängen';
        return 'Hebel gedrückt halten [E halten]';
      },
    });
  }

  /* --- Barrikade der Haustür --- */
  buildFrontBarricade() {
    const g = new THREE.Group();
    const fc = this.house.doors.find((d) => d.id === 'front').def.c; // Mitte der Haustür (Wand z = 0)
    this.frontBoards = new THREE.Group();
    const plank = new THREE.BoxGeometry(1.5, 0.18, 0.04);
    for (const [y, rz] of [[0.6, 0.12], [1.25, -0.1], [1.85, 0.06]]) {
      const p = new THREE.Mesh(plank, this.m.planks);
      p.position.set(fc, y, 0.16);
      p.rotation.z = rz;
      p.castShadow = true;
      this.frontBoards.add(p);
    }
    g.add(this.frontBoards);
    this.frontChains = new THREE.Group();
    const link = new THREE.TorusGeometry(0.03, 0.008, 6, 10);
    for (const [sx, sy, ex, ey] of [[fc - 0.6, 1.6, fc + 0.6, 0.9], [fc - 0.6, 0.9, fc + 0.6, 1.6]]) {
      const n = 22;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const l = new THREE.Mesh(link, this.m.blackIron);
        l.position.set(sx + (ex - sx) * t, sy + (ey - sy) * t - Math.sin(t * Math.PI) * 0.08, 0.13);
        l.rotation.set(i % 2 ? Math.PI / 2 : 0, 0, Math.atan2(ey - sy, ex - sx));
        this.frontChains.add(l);
      }
    }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.05), this.m.brass);
    lock.position.set(fc, 1.2, 0.16);
    this.frontChains.add(lock);
    g.add(this.frontChains);
    this.group.add(g);
    const front = this.house.doors.find((d) => d.id === 'front');
    const data = {
      kind: 'front', id: 'front',
      label: (s) => {
        const f = s.flags;
        if (f.frontBoards) return 'Haustür: Bretter abreißen';
        if (f.frontChains) return 'Haustür: Ketten durchtrennen';
        if (f.frontLocked) return 'Haustür aufschließen';
        return f.frontOpen ? 'Haustür (offen) – flieh!' : 'Haustür öffnen';
      },
    };
    this.interactive(g, data);
    front.pivot.traverse((o) => { o.userData.interactable = data; });
  }

  /* --- Bretter unter der Dachbodenluke --- */
  buildHatchBoards() {
    this.hatchBoards = new THREE.Group();
    const plank = new THREE.BoxGeometry(1.4, 0.03, 0.16);
    const H = this.house.def.hatch;
    for (const [dz, ry] of [[0.4, 0.35], [1.2, -0.3], [2.0, 0.25]]) {
      const p = new THREE.Mesh(plank, this.m.planks);
      p.position.set(H.cx, H.y + 2.73, H.z0 + dz);
      p.rotation.y = ry;
      p.castShadow = true;
      this.hatchBoards.add(p);
    }
    this.group.add(this.hatchBoards);
  }

  /* --- Deckenlampen (erst mit Strom) --- */
  buildLamps() {
    this.lamps = [];
    for (const spot of this.house.lampSpots.filter((l) => l.powered)) {
      const l = new THREE.PointLight(0xffc27a, 0, 8, 2);
      l.position.copy(spot.pos);
      this.group.add(l);
      this.lamps.push({ light: l, room: spot.room, phase: Math.random() * 10, base: spot.room === 'cellar' || spot.room === 'boiler' ? 3.2 : 4.2 });
    }
  }

  /** Readable-Objekte erzeugen (abhängig vom Rundencode). */
  setupRound(state) {
    for (const r of Object.values(this.readables)) {
      this.group.remove(r.mesh);
      this.interactor.remove(r.mesh);
    }
    this.readables = {};
    const add = (id, title, caption, cvs, w, h, place) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), canvasMat(cvs));
      mesh.receiveShadow = true;
      place(mesh);
      this.group.add(mesh);
      this.interactive(mesh, { kind: 'readable', id, label: () => `${title} ansehen` });
      this.readables[id] = { mesh, title, caption, canvas: cvs };
    };
    const A = this.house.anchors;
    add('calendar', 'Kalender', 'Ein Tag ist dick rot eingekreist.', drawCalendar(state.hints.calendar), 0.36, 0.49, (m) => {
      m.position.copy(A.calendar.pos); m.rotation.y = Math.atan2(A.calendar.normal.x, A.calendar.normal.z);
    });
    add('drawing', 'Kinderzeichnung', 'Krakelige Raben über dem Haus.', drawDrawing(state.hints.drawing), 0.32, 0.23, (m) => {
      m.position.copy(A.drawing.pos); m.rotation.x = -Math.PI / 2; m.rotation.z = 0.2;
    });
    add('clock', 'Standuhr', 'Das Pendel steht still. Die Zeiger rühren sich nicht.', drawClock(state.hints.clock), 0.32, 0.32, (m) => {
      m.position.copy(A.clock.pos).add(new THREE.Vector3(Math.sin(A.clock.yaw), 0, Math.cos(A.clock.yaw)).multiplyScalar(0.002));
      m.rotation.y = A.clock.yaw;
    });
    const np = state.notePos;
    add('note', 'Zettel', 'Eine zittrige Handschrift.', drawNote(state.hints.note), 0.15, 0.19, (m) => {
      m.position.set(np.pos[0], np.pos[1] + 0.004, np.pos[2]); m.rotation.x = -Math.PI / 2; m.rotation.z = np.yaw;
    });
    this.power = 0;
  }

  /** Optik an den Zustand angleichen (jedes Frame). */
  sync(state, dt, time) {
    const f = state.flags;
    // Schubladen
    this.drawers.forEach((dr, i) => {
      const target = state.drawers[i]?.open ? 1 : 0;
      dr.amount += (target - dr.amount) * (1 - Math.exp(-dt * 9));
      dr.slide.position.z = dr.amount * 0.32;
    });
    // Sicherungen + Strom
    this.fuseSlots.forEach((fu, i) => { fu.visible = i < f.fuses; });
    this.powerLamp.material.emissive.setHex(f.power ? 0x20ff40 : 0xff2010);
    const powerTarget = f.power ? 1 : 0;
    this.power += (powerTarget - this.power) * (1 - Math.exp(-dt * 1.5));
    const m = state.monster;
    for (const l of this.lamps) {
      // Altes Netz: leichtes Brummen + gelegentliche Aussetzer
      let flick = Math.sin(time * 37 + l.phase) * 0.04 + (Math.sin(time * 1.3 + l.phase * 3) > 0.985 ? -0.8 : 0);
      // Ist die Kreatur nah, spielt das Licht verrückt
      if (m && m.mode !== 'dormant') {
        const d = l.light.position.distanceTo(_mv.set(m.pos[0], m.pos[1] + 1.5, m.pos[2]));
        if (d < 7 && Math.sin(time * 23 + l.phase * 7) + Math.sin(time * 9.7) > 2 - (7 - d) / 3.5) flick = -0.92;
      }
      l.light.intensity = this.power * l.base * Math.max(0, 1 + flick);
    }
    this.m.bulbOn.emissiveIntensity = this.power * 6;
    this.keypadMat.emissiveIntensity = f.power && !f.safeOpen ? 1.2 : 0;
    // Tresortür
    const sd = f.safeOpen ? -1.9 : 0;
    this.safeDoor.rotation.y += (sd - this.safeDoor.rotation.y) * (1 - Math.exp(-dt * 3));
    // Spieluhr
    const playing = f.music === 'playing';
    this.dancer.visible = f.music !== 'idle';
    if (playing) { this.dancer.rotation.y += dt * 3; this.crank.rotation.x -= dt * 4; }
    const lid = f.music === 'idle' ? 0 : -1.7;
    this.musicLid.rotation.x += (lid - this.musicLid.rotation.x) * (1 - Math.exp(-dt * 4));
    this.secret.position.z = 0.1 + (f.music === 'open' ? 0.08 : 0);
    // Hebel: unten, wenn gehalten oder beschwert
    const down = f.leverWeight || f.leverHolders.length > 0;
    const la = down ? -1.2 : 0;
    this.leverArm.rotation.x += (la - this.leverArm.rotation.x) * (1 - Math.exp(-dt * 10));
    this.leverWeightMesh.visible = f.leverWeight;
    // Barrikaden
    this.frontBoards.visible = f.frontBoards;
    this.frontChains.visible = f.frontChains;
    this.hatchBoards.visible = f.hatchBoarded;
  }
}
