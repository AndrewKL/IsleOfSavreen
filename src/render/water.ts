import * as THREE from 'three';

// Each particle is drawn as a soft brush stroke, as in the 2D sim: an ellipse
// stretched along its direction of travel (projected onto the screen), with
// bristle streaks across it and a little per-stroke variation in tone.

const VERT = /* glsl */ `
in vec3 a_color;
in vec3 a_vel;
in float a_seed;
uniform float u_size;          // stroke diameter (m)
uniform float u_viewHeight;    // drawing-buffer height (px)
uniform float u_aspect;
uniform float u_speedScale;
out vec3 v_color;
out vec2 v_dir;
out float v_stretch;
out float v_seed;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float speed = length(a_vel);
  v_stretch = smoothstep(0.1, 0.9, speed / u_speedScale);

  // Screen direction of travel: project a point a little way along the velocity.
  vec4 ahead = projectionMatrix * (modelViewMatrix * vec4(position + a_vel * 0.05, 1.0));
  vec2 d = ahead.xy / ahead.w - gl_Position.xy / gl_Position.w;
  d.x *= u_aspect;
  vec2 dir = length(d) > 1e-6 ? normalize(d) : vec2(1.0, 0.0);
  // Slow water gets short horizontal dabs, like the surface of a pool.
  v_dir = normalize(dir * speed + vec2(0.15 * u_speedScale, 0.0));
  // Fixed per particle, so a stroke keeps its tone as particles are reordered.
  v_seed = a_seed;

  // World diameter → pixels at this depth, with room to stretch inside the point sprite.
  float px = u_size * projectionMatrix[1][1] * 0.5 * u_viewHeight / -mv.z;
  gl_PointSize = max(2.0, px * (1.0 + 0.9 * v_stretch));
  v_color = a_color;
}`;

const FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec3 v_color;
in vec2 v_dir;
in float v_stretch;
in float v_seed;

void main() {
  // Point coordinates run downward; screen y runs up.
  vec2 p = vec2(gl_PointCoord.x * 2.0 - 1.0, 1.0 - gl_PointCoord.y * 2.0);
  float along = dot(p, v_dir);
  float across = dot(p, vec2(-v_dir.y, v_dir.x));
  float width = mix(0.62, 0.26, v_stretch);
  float d = along * along + (across / width) * (across / width);
  float a = smoothstep(1.0, 0.45, d);
#ifdef DEPTH_ONLY
  // Only the body of each stroke marks depth, so its soft edge shows the strokes behind as a rim.
  if (a < 0.5) discard;
  fragColor = vec4(0.0);
#else
  // Bristle streaks run along the stroke.
  float bristle = 0.84 + 0.16 * sin(across / width * 7.0 + v_seed * 40.0);
  float tone = 0.88 + 0.24 * v_seed;
  vec3 c = min(v_color * tone * bristle, vec3(1.0));
  // Some fast strokes get a dab of pure white, like foam caught by the light.
  c = mix(c, vec3(1.0), 0.45 * v_stretch * step(0.72, v_seed));
  // A cooler, teal edge on slow strokes, as in shaded pools.
  c = mix(c, vec3(0.13, 0.36, 0.42), 0.25 * (1.0 - v_stretch) * smoothstep(0.35, 1.0, d));
  // Calm dabs let the sandy bottom show through a little; fast ones are nearly solid.
  a *= mix(0.75, 0.85, smoothstep(0.0, 0.5, v_stretch));
  fragColor = vec4(c * a, a);   // premultiplied
#endif
}`;

export class Water {
  /** The painted strokes. */
  readonly points: THREE.Points;
  /** The same particles again, writing depth only: hides all but the nearest strokes, and tells the tilt-shift blur where the water is. */
  readonly depthPoints: THREE.Points;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly pos: THREE.BufferAttribute;
  private readonly vel: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;
  private readonly seed: THREE.BufferAttribute;
  private readonly uniforms = {
    u_size: { value: 0.03 },
    u_viewHeight: { value: 1 },
    u_aspect: { value: 1 },
    u_speedScale: { value: 1 },
  };

  constructor(maxParticles: number, particleRadius: number) {
    this.pos = new THREE.BufferAttribute(new Float32Array(maxParticles * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.vel = new THREE.BufferAttribute(new Float32Array(maxParticles * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Uint8Array(maxParticles * 3), 3, true).setUsage(THREE.DynamicDrawUsage);
    this.seed = new THREE.BufferAttribute(new Float32Array(maxParticles), 1).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setAttribute('a_seed', this.seed);
    this.geometry.setAttribute('a_vel', this.vel);
    this.geometry.setAttribute('a_color', this.color);
    this.geometry.setDrawRange(0, 0);
    // Particles move inside the cube; never cull them.
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0.5, 0.5), 10);
    this.uniforms.u_size.value = 2 * 2.8 * particleRadius;

    const paint = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const depth = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      defines: { DEPTH_ONLY: 1 },
      colorWrite: false,
    });
    this.points = new THREE.Points(this.geometry, paint);
    this.points.renderOrder = 1;
    this.depthPoints = new THREE.Points(this.geometry, depth);
    // Drawn before the strokes, on purpose: only the nearest layer of strokes then shows, as crisp,
    // overlapping dabs with dark rims (the cel-shaded look) instead of a soft blend of every layer.
    this.depthPoints.renderOrder = 0;
  }

  update(pos: Float32Array, vel: Float32Array, colors: Uint8Array, seeds: Float32Array, count: number, speedScale: number): void {
    (this.pos.array as Float32Array).set(pos.subarray(0, count * 3));
    (this.vel.array as Float32Array).set(vel.subarray(0, count * 3));
    (this.color.array as Uint8Array).set(colors.subarray(0, count * 3));
    (this.seed.array as Float32Array).set(seeds.subarray(0, count));
    for (const a of [this.pos, this.vel, this.color, this.seed]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * a.itemSize);
      a.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, count);
    this.uniforms.u_speedScale.value = speedScale;
  }

  setViewport(heightPx: number, aspect: number): void {
    this.uniforms.u_viewHeight.value = heightPx;
    this.uniforms.u_aspect.value = aspect;
  }
}
