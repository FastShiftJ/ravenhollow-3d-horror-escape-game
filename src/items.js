/**
 * Gegenstände: Definitionen (Name, Beschreibung, Icon), prozedurale 3D-Modelle
 * und die ItemView, die den (vom Host autoritativ verwalteten) Zustand der
 * Gegenstände in der Szene darstellt.
 *
 * GLB-Austausch: In ITEM_MODELS kann pro Typ eine .glb-URL eingetragen werden;
 * dann wird das Modell geladen und ersetzt das prozedurale Mesh.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const ITEM_MODELS = {
  // crowbar: 'models/crowbar.glb',
};

/** Inline-SVG-Icons (24×24, Strichzeichnung) */
const ic = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const ITEM_DEFS = {
  flashlight: {
    name: 'Taschenlampe', desc: 'Eine schwere Stablampe. [F] ein/aus.',
    icon: ic('<path d="M8 3h8l-1 5H9z"/><rect x="9" y="8" width="6" height="13" rx="1.5"/><path d="M12 12v2"/>'),
  },
  battery: {
    name: 'Batterie', desc: 'Ersatzbatterie. [R] Batterie wechseln.',
    icon: ic('<rect x="7" y="5" width="10" height="16" rx="2"/><path d="M10 3h4M12 10v5M9.5 12.5h5"/>'),
  },
  fuse: {
    name: 'Sicherung', desc: 'Eine alte Schmelzsicherung aus Porzellan. Gehört in den Sicherungskasten im Keller.',
    icon: ic('<rect x="8" y="4" width="8" height="16" rx="3"/><path d="M8 8h8M8 16h8M12 2v2M12 20v2"/>'),
  },
  cellarKey: {
    name: 'Kellerschlüssel', desc: 'Ein kleiner rostiger Schlüssel mit Anhänger „Keller“.',
    icon: ic('<circle cx="7.5" cy="12" r="3.5"/><path d="M11 12h10M17 12v3M20 12v2"/>'),
  },
  crowbar: {
    name: 'Brecheisen', desc: 'Damit lassen sich Bretter abreißen.',
    icon: ic('<path d="M5 20 18 5c1-1 2.5-.5 2.5 1M5 20l-2-1"/>'),
  },
  frontKey: {
    name: 'Haustürschlüssel', desc: 'Ein schwerer, verzierter Schlüssel. Er war in der Spieluhr versteckt.',
    icon: ic('<circle cx="6.5" cy="12" r="4"/><circle cx="6.5" cy="12" r="1.5"/><path d="M10.5 12H22M18 12v4M21 12v3"/>'),
  },
  boltCutter: {
    name: 'Bolzenschneider', desc: 'Schneidet selbst dicke Ketten durch.',
    icon: ic('<path d="M4 20l7-7M8 20l5-5M13 13l4-9M15 15l5-4"/><circle cx="16.5" cy="12" r="1"/>'),
  },
  weight: {
    name: 'Gusseisengewicht', desc: 'Schwer. Könnte einen Hebel unten halten.',
    icon: ic('<path d="M6 20h12l-2-11H8z"/><path d="M10 9V6a2 2 0 0 1 4 0v3"/>'),
  },
};

export const INVENTORY_SLOTS = 6;

/* ---------- Prozedurale Modelle ---------- */
function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  return m;
}

/**
 * Erzeugt ein Modell (Group). Der Ursprung liegt auf der Auflagefläche.
 * Die Materialien bekommen einen Hauch Eigenleuchten, damit Gegenstände im
 * Taschenlampenlicht „aufblitzen“ und auffindbar bleiben.
 */
export function createItemModel(type, materials) {
  const g = new THREE.Group();
  const glint = (base, color = 0x332211) => {
    const m = base.clone();
    m.emissive = new THREE.Color(color);
    m.emissiveIntensity = 0.35;
    return m;
  };
  const metal = glint(materials.blackIron, 0x202428);
  const brass = glint(materials.brass, 0x3a2a08);
  switch (type) {
    case 'flashlight': {
      g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 12), metal, 0, 0.022, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.CylinderGeometry(0.034, 0.024, 0.06, 12), metal, 0.12, 0.034, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.CircleGeometry(0.03, 12), new THREE.MeshBasicMaterial({ color: 0x665d4a }), 0.151, 0.034, 0, 0, Math.PI / 2, 0));
      break;
    }
    case 'battery': {
      g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.06, 10), glint(materials.red, 0x300808), 0, 0.016, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.008, 8), brass, 0.034, 0.016, 0, 0, 0, Math.PI / 2));
      break;
    }
    case 'fuse': {
      const por = glint(materials.porcelain, 0x2a2822);
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 12), por, 0, 0.02, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 12), brass, 0.05, 0.02, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 12), brass, -0.05, 0.02, 0, 0, 0, Math.PI / 2));
      break;
    }
    case 'cellarKey': {
      g.add(mesh(new THREE.TorusGeometry(0.018, 0.005, 6, 14), brass, -0.04, 0.005, 0, Math.PI / 2, 0, 0));
      g.add(mesh(new THREE.BoxGeometry(0.06, 0.006, 0.008), brass, 0.005, 0.005, 0));
      g.add(mesh(new THREE.BoxGeometry(0.008, 0.006, 0.016), brass, 0.03, 0.005, 0.008));
      g.add(mesh(new THREE.BoxGeometry(0.04, 0.003, 0.025), glint(materials.paper, 0x333022), -0.08, 0.003, 0.02, 0, 0.4, 0));
      break;
    }
    case 'frontKey': {
      g.add(mesh(new THREE.TorusGeometry(0.03, 0.007, 6, 16), metal, -0.07, 0.007, 0, Math.PI / 2, 0, 0));
      g.add(mesh(new THREE.BoxGeometry(0.1, 0.01, 0.012), metal, 0.01, 0.007, 0));
      g.add(mesh(new THREE.BoxGeometry(0.012, 0.01, 0.03), metal, 0.05, 0.007, 0.014));
      g.add(mesh(new THREE.BoxGeometry(0.012, 0.01, 0.022), metal, 0.03, 0.007, 0.01));
      break;
    }
    case 'crowbar': {
      const red = glint(materials.red, 0x3a0606);
      g.add(mesh(new THREE.BoxGeometry(0.62, 0.018, 0.022), red, 0, 0.011, 0));
      g.add(mesh(new THREE.BoxGeometry(0.08, 0.018, 0.022), red, 0.33, 0.03, 0, 0, 0, 0.9));
      g.add(mesh(new THREE.BoxGeometry(0.05, 0.012, 0.03), red, -0.32, 0.012, 0, 0, 0, -0.25));
      break;
    }
    case 'boltCutter': {
      const red = glint(materials.red, 0x3a0606);
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.02, 0.025), red, -0.05, 0.012, 0.03, 0, 0.08, 0));
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.02, 0.025), red, -0.05, 0.012, -0.03, 0, -0.08, 0));
      g.add(mesh(new THREE.BoxGeometry(0.12, 0.03, 0.05), metal, 0.24, 0.016, 0));
      break;
    }
    case 'weight': {
      g.add(mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.12, 16), metal, 0, 0.06, 0));
      g.add(mesh(new THREE.TorusGeometry(0.035, 0.012, 6, 12), metal, 0, 0.14, 0));
      break;
    }
    default:
      g.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), metal, 0, 0.05, 0));
  }
  // Unsichtbare, etwas größere Trefferbox erleichtert das Anvisieren kleiner Dinge
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.22), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.05;
  g.add(hit);
  if (ITEM_MODELS[type]) loadModelInto(g, ITEM_MODELS[type]);
  return g;
}

const gltf = new GLTFLoader();
function loadModelInto(group, url) {
  gltf.load(url, (res) => {
    group.children.filter((c) => c.material?.visible !== false).forEach((c) => group.remove(c));
    res.scene.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.add(res.scene);
  }, undefined, (err) => console.warn('[items] GLB konnte nicht geladen werden:', url, err));
}

/**
 * Stellt die Gegenstände des Spielzustands dar. Positionen von Gegenständen in
 * Schubladen/Containern werden über resolvePos(item) von außen geliefert.
 */
export class ItemView {
  constructor(scene, materials, interactor) {
    this.scene = scene;
    this.materials = materials;
    this.interactor = interactor;
    this.meshes = new Map(); // itemId -> Group
  }

  clear() {
    for (const g of this.meshes.values()) {
      this.scene.remove(g);
      this.interactor.remove(g);
    }
    this.meshes.clear();
  }

  /** Abgleich mit dem Zustand (jedes Frame, günstig). */
  sync(state, resolvePos) {
    for (const item of Object.values(state.items)) {
      let g = this.meshes.get(item.id);
      if (!g) {
        g = createItemModel(item.type, this.materials);
        g.userData.interactable = {
          kind: 'item', id: item.id, type: item.type,
          label: () => `${ITEM_DEFS[item.type].name} aufheben`,
        };
        this.scene.add(g);
        this.interactor.add(g);
        this.meshes.set(item.id, g);
      }
      const where = item.holder ? null : resolvePos(item);
      g.visible = !!where;
      if (where) {
        g.position.set(where.pos[0], where.pos[1], where.pos[2]);
        g.rotation.y = where.yaw ?? item.yaw ?? 0;
      }
    }
    // Entfernte Gegenstände (z. B. verbrauchte Batterien) aufräumen
    for (const [id, g] of this.meshes) {
      if (!state.items[id]) {
        this.scene.remove(g);
        this.interactor.remove(g);
        this.meshes.delete(id);
      }
    }
  }
}
