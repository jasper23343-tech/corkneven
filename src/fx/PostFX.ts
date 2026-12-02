import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * High-quality look: soft bloom on sun glints, snow sparkle and floodlights, then a grade
 * (cool shadows / warm highlights, gentle contrast, vignette) before tone mapping.
 * Low quality skips all of it and renders straight to the screen.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uShadow: { value: new THREE.Color('#d9e6ff') },
    uHighlight: { value: new THREE.Color('#fff4e6') },
    uVignette: { value: 0.22 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uSpeed: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 uShadow; uniform vec3 uHighlight;
    uniform float uVignette; uniform float uContrast; uniform float uSaturation; uniform float uSpeed;
    varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Split tone in linear HDR space: cool where dark, warm where bright.
      float t = smoothstep(0.05, 0.9, l / (1.0 + l));
      col *= mix(uShadow, uHighlight, t);
      // Contrast around mid-grey (log-ish), saturation.
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);
      float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l2), col, uSaturation);
      // Vignette, slightly stronger at speed.
      vec2 q = vUv - 0.5;
      float v = 1.0 - (uVignette + uSpeed * 0.12) * smoothstep(0.25, 0.85, length(q * vec2(1.15, 1.0)) * 1.4);
      col *= v;
      gl_FragColor = vec4(col, c.a);
    }`,
};

export class PostFX {
  readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.5, 2.2);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  setNight(night: boolean): void {
    // Threshold sits above sunlit snow (HDR), so only glints, the sun and lights glow.
    this.bloom.strength = night ? 0.55 : 0.22;
    this.bloom.threshold = night ? 1.1 : 2.2;
    (this.grade.uniforms.uVignette as { value: number }).value = night ? 0.32 : 0.22;
  }

  setSpeed(k: number): void {
    (this.grade.uniforms.uSpeed as { value: number }).value = k;
  }

  setSize(w: number, h: number, dpr: number): void {
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.composer.dispose();
  }
}
