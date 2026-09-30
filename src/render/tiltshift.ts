import * as THREE from 'three';
import type { Config } from '../config';

// Tilt-shift: the scene is rendered sharp, then blurred copies are made at
// half and quarter resolution. The final pass picks how much blur each pixel
// gets from how far it is above or below a band of focus around the cube, and
// how far its depth is from the cube's, then boosts saturation and contrast
// and darkens the corners, so the scene reads as a tiny model.

const FULLSCREEN_VERT = /* glsl */ `
out vec2 v_uv;
void main() {
  v_uv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BLUR_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec2 v_uv;
uniform sampler2D t_src;
uniform vec2 u_step;   // one texel along the blur direction
void main() {
  // 9-tap Gaussian (σ ≈ 2 texels) using linear filtering between taps.
  vec4 c = texture(t_src, v_uv) * 0.2270270270;
  c += texture(t_src, v_uv + u_step * 1.3846153846) * 0.3162162162;
  c += texture(t_src, v_uv - u_step * 1.3846153846) * 0.3162162162;
  c += texture(t_src, v_uv + u_step * 3.2307692308) * 0.0702702703;
  c += texture(t_src, v_uv - u_step * 3.2307692308) * 0.0702702703;
  fragColor = c;
}`;

const COMPOSITE_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec2 v_uv;
uniform sampler2D t_sharp;
uniform sampler2D t_half;
uniform sampler2D t_quarter;
uniform sampler2D t_depth;
uniform float u_near;
uniform float u_far;
uniform float u_focusY;       // band center, 0 (bottom) to 1 (top)
uniform float u_band;         // band half-height, as a fraction of the screen
uniform float u_focusDepth;   // distance to the cube's center (m)
uniform float u_depthRange;   // depth half-range kept sharp (m)
uniform float u_saturation;
uniform float u_contrast;
uniform float u_brightness;
uniform float u_vignette;
uniform float u_aspect;

float linearDepth(float d) {
  float z = d * 2.0 - 1.0;
  return 2.0 * u_near * u_far / (u_far + u_near - z * (u_far - u_near));
}

void main() {
  float band = smoothstep(u_band, u_band + 0.4, abs(v_uv.y - u_focusY));
  float depth = smoothstep(u_depthRange, u_depthRange + 1.8, abs(linearDepth(texture(t_depth, v_uv).r) - u_focusDepth));
  float blur = clamp(max(band, depth), 0.0, 1.0);

  vec3 sharp = texture(t_sharp, v_uv).rgb;
  vec3 half1 = texture(t_half, v_uv).rgb;
  vec3 quarter = texture(t_quarter, v_uv).rgb;
  vec3 c = blur < 0.5 ? mix(sharp, half1, blur * 2.0) : mix(half1, quarter, blur * 2.0 - 1.0);

  // Grade: brighter, punchier and more saturated, like a toy model in sunlight. Hue is untouched.
  c *= u_brightness;
  c = (c - 0.5) * u_contrast + 0.5;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, u_saturation);
  vec2 q = (v_uv - 0.5) * vec2(u_aspect, 1.0);
  c *= 1.0 - u_vignette * smoothstep(0.35, 1.1, length(q));
  fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export interface Focus {
  /** Band center on screen, 0 (bottom) to 1 (top). */
  y: number;
  /** Distance from the camera to the cube's center (m). */
  depth: number;
}

export class TiltShift {
  private readonly sharp: THREE.WebGLRenderTarget;
  private readonly halfA: THREE.WebGLRenderTarget;
  private readonly halfB: THREE.WebGLRenderTarget;
  private readonly quarterA: THREE.WebGLRenderTarget;
  private readonly quarterB: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly copy: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly composite: THREE.ShaderMaterial;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    cfg: Config['tiltShift'],
  ) {
    const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType };
    this.sharp = new THREE.WebGLRenderTarget(1, 1, { ...opts, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
    this.halfA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.halfB = new THREE.WebGLRenderTarget(1, 1, opts);
    this.quarterA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.quarterB = new THREE.WebGLRenderTarget(1, 1, opts);

    const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.copy = material(BLUR_FRAG, { t_src: { value: null }, u_step: { value: new THREE.Vector2(0, 0) } });
    this.blur = material(BLUR_FRAG, { t_src: { value: null }, u_step: { value: new THREE.Vector2() } });
    this.composite = material(COMPOSITE_FRAG, {
      t_sharp: { value: this.sharp.texture },
      t_half: { value: this.halfA.texture },
      t_quarter: { value: this.quarterA.texture },
      t_depth: { value: this.sharp.depthTexture },
      u_near: { value: 0.1 },
      u_far: { value: 100 },
      u_focusY: { value: 0.5 },
      u_band: { value: cfg.band },
      u_focusDepth: { value: 4 },
      u_depthRange: { value: 0.7 },
      u_saturation: { value: cfg.saturation },
      u_contrast: { value: cfg.contrast },
      u_brightness: { value: cfg.brightness },
      u_vignette: { value: cfg.vignette },
      u_aspect: { value: 1 },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copy);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  setSize(width: number, height: number): void {
    this.sharp.setSize(width, height);
    const hw = Math.max(1, Math.round(width / 2));
    const hh = Math.max(1, Math.round(height / 2));
    const qw = Math.max(1, Math.round(width / 4));
    const qh = Math.max(1, Math.round(height / 4));
    this.halfA.setSize(hw, hh);
    this.halfB.setSize(hw, hh);
    this.quarterA.setSize(qw, qh);
    this.quarterB.setSize(qw, qh);
    this.composite.uniforms.u_aspect.value = width / height;
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  private blurInto(src: THREE.WebGLRenderTarget, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget): void {
    // src → a (downsample), a → b (horizontal), b → a (vertical).
    this.copy.uniforms.t_src.value = src.texture;
    this.pass(this.copy, a);
    this.blur.uniforms.t_src.value = a.texture;
    this.blur.uniforms.u_step.value.set(1 / a.width, 0);
    this.pass(this.blur, b);
    this.blur.uniforms.t_src.value = b.texture;
    this.blur.uniforms.u_step.value.set(0, 1 / a.height);
    this.pass(this.blur, a);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, focus: Focus): void {
    const r = this.renderer;
    r.setRenderTarget(this.sharp);
    r.clear();
    r.render(scene, camera);
    this.blurInto(this.sharp, this.halfA, this.halfB);
    this.blurInto(this.halfA, this.quarterA, this.quarterB);
    // A second round at quarter size widens the heaviest blur.
    this.blur.uniforms.t_src.value = this.quarterA.texture;
    this.blur.uniforms.u_step.value.set(2 / this.quarterA.width, 0);
    this.pass(this.blur, this.quarterB);
    this.blur.uniforms.t_src.value = this.quarterB.texture;
    this.blur.uniforms.u_step.value.set(0, 2 / this.quarterA.height);
    this.pass(this.blur, this.quarterA);

    const u = this.composite.uniforms;
    u.u_near.value = camera.near;
    u.u_far.value = camera.far;
    u.u_focusY.value = focus.y;
    u.u_focusDepth.value = focus.depth;
    this.pass(this.composite, null);
  }
}
