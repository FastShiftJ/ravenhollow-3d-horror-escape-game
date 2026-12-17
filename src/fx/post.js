/**
 * Nachbearbeitung (Post-Processing):
 *   Szene → dezenter Bloom (nur Mittel/Hoch) → Tonemapping/sRGB (OutputPass)
 *   → Abschluss-Pass: chromatische Aberration (bei Gefahr), Vignette (Sanity),
 *     Filmkorn, leichte Entsättigung und Belichtungs-Flackern.
 *
 * Alles in einem einzigen Vollbild-Shader am Ende, damit die Kosten gering
 * bleiben (wichtig für 60 FPS auf integrierten GPUs wie dem M1).
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    grain: { value: 0.06 },
    vignette: { value: 0.35 },
    aberration: { value: 0 },
    desaturate: { value: 0 },
    exposure: { value: 1 },
    aspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time, grain, vignette, aberration, desaturate, exposure, aspect;
    varying vec2 vUv;

    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c * vec2(aspect, 1.0), c * vec2(aspect, 1.0));
      vec3 col;
      if (aberration > 0.0001) {
        // Radial: zum Rand hin stärker, Rot nach außen, Blau nach innen
        vec2 off = c * aberration * (0.4 + r2 * 2.5);
        col.r = texture2D(tDiffuse, vUv + off).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - off).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }
      if (any(isnan(col))) col = vec3(0.0);
      col *= exposure;
      // Entsättigung (Angst/Dunkelheit), leicht kühle Schatten
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(l) * vec3(0.92, 0.97, 1.08), desaturate);
      // Vignette (weich, rund)
      float v = 1.0 - smoothstep(0.12, 0.85, r2 * (0.9 + vignette * 1.6));
      col *= mix(1.0, v, clamp(vignette, 0.0, 1.0));
      // Filmkorn: zeitlich wechselnd, in dunklen Bereichen kräftiger
      float n = hash(vUv * vec2(1920.0, 1080.0) + fract(time * 17.0) * 91.7) - 0.5;
      col += n * grain * (1.15 - l);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class PostFX {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   */
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = null;
    this.final = new ShaderPass(FinalShader);
    this.u = this.final.uniforms;
    this.composer = null;
  }

  /** (Neu) aufbauen, wenn sich die Qualitätsstufe ändert. */
  configure(quality) {
    if (quality === this.quality && this.composer) return;
    this.quality = quality;
    this.composer?.renderTarget1.dispose();
    this.composer?.renderTarget2.dispose();
    this.bloom?.dispose();
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    // MSAA im Render-Target ersetzt das Kanten-Glätten des Canvas (gilt nicht für Render-Targets)
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: quality === 'low' ? 0 : 4,
    });
    const composer = new EffectComposer(this.renderer, rt);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = null;
    if (quality !== 'low') {
      // Dezent: nur sehr helle Stellen (Glühbirnen, Lampe, Blitze) leuchten nach
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.45, 1.0);
      // Schutz: einzelne ungültige Pixel (NaN/Inf aus Halbfloat-Überlauf oder
      // entarteten Normalen) würden sonst durch die Unschärfe das ganze Bild schwärzen.
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace(
        'vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.0); texel = min(texel, vec4(8.0));',
      );
      hp.needsUpdate = true;
      composer.addPass(this.bloom);
    }
    composer.addPass(new OutputPass());
    composer.addPass(this.final);
    this.composer = composer;
    this.resize();
  }

  resize() {
    if (!this.composer) return;
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(innerWidth, innerHeight);
    this.u.aspect.value = innerWidth / innerHeight;
  }

  /**
   * @param {object} p { time, grain, vignette, aberration, desaturate, exposure }
   */
  render(dt, p) {
    const u = this.u;
    u.time.value = p.time;
    u.grain.value = p.grain;
    u.vignette.value = p.vignette;
    u.aberration.value = p.aberration;
    u.desaturate.value = p.desaturate;
    u.exposure.value = p.exposure;
    this.composer.render(dt);
  }
}
