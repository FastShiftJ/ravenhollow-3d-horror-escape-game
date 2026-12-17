/**
 * Material-Bibliothek. Alle Hausteile referenzieren Materialien nur über einen
 * Schlüssel (z. B. 'woodFloor'). Wer später echte Texturen/PBR-Sets einsetzen
 * möchte, trägt sie in MATERIAL_OVERRIDES ein – der Rest des Codes bleibt gleich.
 */
import * as THREE from 'three';
import { createTexture, TEXTURE_NAMES } from './textures.js';

/*
 * Robusteres Bump-Mapping: three.js normalisiert Bildschirm-Ableitungen, die an
 * Polygonkanten oder bei manchen GPU-Treibern null sein können → NaN-Pixel.
 * Die sind direkt auf dem Bildschirm unsichtbar (schwarz), würden aber im Bloom
 * das ganze Bild verschmieren. Daher: sicher normalisieren, sonst Original-Normale.
 */
THREE.ShaderChunk.bumpmap_pars_fragment = THREE.ShaderChunk.bumpmap_pars_fragment
  .replace('vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );', 'vec3 dpx = dFdx( surf_pos.xyz ); vec3 dpy = dFdy( surf_pos.xyz );\n\t\tif ( dot( dpx, dpx ) < 1e-20 || dot( dpy, dpy ) < 1e-20 ) return surf_norm;\n\t\tvec3 vSigmaX = normalize( dpx );')
  .replace('vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );', 'vec3 vSigmaY = normalize( dpy );')
  .replace('return normalize( abs( fDet ) * surf_norm - vGrad );', 'vec3 pn = abs( fDet ) * surf_norm - vGrad;\n\t\treturn dot( pn, pn ) > 1e-20 ? normalize( pn ) : surf_norm;');

/**
 * Optionale Bilddateien, z. B.:
 * woodFloor: { map: 'textures/wood_albedo.jpg', normalMap: 'textures/wood_normal.jpg' }
 */
export const MATERIAL_OVERRIDES = {};

/** Definition: Textur, Kachelgröße in Metern, Rauheit, Metallanteil, Bump-Stärke. */
const DEFS = {
  woodFloor: { tex: 'woodFloor', size: 2.4, rough: 0.78, metal: 0, bump: 1.2 },
  wallpaper: { tex: 'wallpaper', size: 2.0, rough: 0.92, metal: 0, bump: 0.6 },
  plaster:   { tex: 'plaster', size: 3.0, rough: 0.95, metal: 0, bump: 0.8 },
  tiles:     { tex: 'tiles', size: 1.6, rough: 0.35, metal: 0, bump: 1.0 },
  concrete:  { tex: 'concrete', size: 3.0, rough: 0.9, metal: 0, bump: 1.5 },
  brick:     { tex: 'brick', size: 2.0, rough: 0.9, metal: 0, bump: 2.0 },
  darkWood:  { tex: 'darkWood', size: 1.2, rough: 0.6, metal: 0, bump: 0.6 },
  fabric:    { tex: 'fabric', size: 0.8, rough: 1.0, metal: 0, bump: 0.5 },
  metal:     { tex: 'metal', size: 1.5, rough: 0.55, metal: 0.7, bump: 0.8 },
  planks:    { tex: 'planks', size: 1.5, rough: 0.85, metal: 0, bump: 1.5 },
  // Untexturierte Materialien
  porcelain: { color: 0xd8d4c8, rough: 0.2, metal: 0 },
  blackIron: { color: 0x1a1a1c, rough: 0.5, metal: 0.8 },
  brass:     { color: 0xb08a3a, rough: 0.35, metal: 1 },
  glassDark: { color: 0x0a0d12, rough: 0.05, metal: 0.3 },
  paper:     { color: 0xd9cfb4, rough: 1, metal: 0 },
  red:       { color: 0x6a1010, rough: 0.7, metal: 0 },
  mattress:  { color: 0x8c8371, rough: 1, metal: 0 },
  exterior:  { color: 0x111315, rough: 1, metal: 0 },
  roof:      { color: 0x1c1a1a, rough: 0.9, metal: 0 },
};

export const materials = {};

/**
 * Baut alle Materialien. onProgress(0..1) für den Ladebildschirm.
 * quality: 'low' | 'medium' | 'high' bestimmt die Texturauflösung.
 */
export async function buildMaterials(quality, anisotropy, onProgress) {
  const size = quality === 'low' ? 256 : 512;
  const texCache = {};
  let done = 0;
  for (const name of TEXTURE_NAMES) {
    texCache[name] = await createTexture(name, size, anisotropy);
    onProgress?.(++done / TEXTURE_NAMES.length);
  }
  const loader = new THREE.TextureLoader();
  for (const [key, d] of Object.entries(DEFS)) {
    const m = new THREE.MeshStandardMaterial({
      color: d.color ?? 0xffffff,
      roughness: d.rough,
      metalness: d.metal,
    });
    if (d.tex) {
      // Jede Map bekommt eigene Wiederholung = 1 / Kachelgröße (UVs sind in Metern).
      const map = texCache[d.tex].map.clone();
      const bump = texCache[d.tex].bump.clone();
      map.repeat.set(1 / d.size, 1 / d.size);
      bump.repeat.set(1 / d.size, 1 / d.size);
      map.needsUpdate = bump.needsUpdate = true;
      m.map = map;
      m.bumpMap = bump;
      m.bumpScale = d.bump;
    }
    const ov = MATERIAL_OVERRIDES[key];
    if (ov) {
      for (const [slot, url] of Object.entries(ov)) {
        const t = loader.load(url);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(1 / (d.size || 1), 1 / (d.size || 1));
        if (slot === 'map') t.colorSpace = THREE.SRGBColorSpace;
        m[slot] = t;
      }
    }
    m.name = key;
    materials[key] = m;
  }
  // Unbeleuchtete Spezialmaterialien
  materials.windowGlow = new THREE.MeshBasicMaterial({ color: 0x1b2a40, fog: false });
  materials.windowGlow.name = 'windowGlow';
  materials.bulb = new THREE.MeshStandardMaterial({ color: 0x222018, emissive: 0xffc070, emissiveIntensity: 0, roughness: 0.4 });
  materials.bulb.name = 'bulb';
  materials.bulbOn = materials.bulb.clone();
  materials.bulbOn.name = 'bulbOn';
  return materials;
}
