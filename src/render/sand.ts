import * as THREE from 'three';
import { Boulder } from '../boulder';
import type { Box3 } from '../boxes3';
import { sandTile } from '../grain';
import { insideShip, type Vec3 } from '../ship';
import { tileTexture } from './boulder';

// The tank's sandy bottom: soft swells and current ripples, banked up a little
// against the rocks and the wreck, with their shade painted onto it. The sand
// stays lower than a water particle's radius above the simulation's flat
// floor, so it needs no collision shape of its own.

const N = 160;
const LIGHT: Vec3 = [-0.4, 0.8, 0.45];

const VERT = /* glsl */ `
in vec2 a_shade;
out vec2 v_uv;
out vec3 v_normal;
out vec2 v_shade;
void main() {
  v_uv = position.xz;
  v_normal = normal;
  v_shade = a_shade;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec2 v_uv;
in vec3 v_normal;
in vec2 v_shade;   // near a solid; in its shadow
uniform sampler2D t_sand;
void main() {
  vec3 c = mix(texture(t_sand, v_uv * 3.3).rgb, texture(t_sand, v_uv.yx * 1.1 + 0.4).rgb, 0.4);
  vec3 light = normalize(vec3(-0.4, 0.8, 0.45));
  // Ripples are shallow, so the light on their slopes is exaggerated.
  float lit = dot(normalize(v_normal), light) - light.y;
  c *= clamp(0.94 + 1.1 * lit, 0.55, 1.15);
  c *= 1.0 - 0.45 * v_shade.x;
  c *= mix(vec3(1.0), vec3(0.5, 0.56, 0.62), v_shade.y);
  fragColor = vec4(c, 1.0);
}`;

/** Average each cell of an n × n grid with its neighbors within `r`, twice, for a soft falloff. */
function blur(a: Float32Array, n: number, r: number): Float32Array {
  let src = a;
  for (let pass = 0; pass < 4; pass++) {
    const out = new Float32Array(src.length);
    const stride = pass % 2 ? n : 1;
    const across = pass % 2 ? 1 : n;
    for (let line = 0; line < n; line++)
      for (let k = 0; k < n; k++) {
        let sum = 0;
        for (let d = -r; d <= r; d++) sum += src[line * across + Math.min(n - 1, Math.max(0, k + d)) * stride];
        out[line * across + k * stride] = sum / (2 * r + 1);
      }
    src = out;
  }
  return src;
}

export class Sand {
  readonly mesh: THREE.Mesh;
  private key = '';

  /** Sand over the floor at height `floor`, from `floor` to `size − floor` along x and z. */
  constructor(
    private readonly size: number,
    private readonly floor: number,
  ) {
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { t_sand: { value: tileTexture(sandTile(512, 21)) } },
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  }

  /** Bank the sand around these stones and the wreck; does nothing unless the stones changed. */
  update(boxes: readonly Box3[]): void {
    const key = boxes.map((b) => [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join()).join(';');
    if (this.mesh.geometry.attributes.position && key === this.key) return;
    this.key = key;
    const { size, floor } = this;
    const n = N + 1;
    const at = (i: number) => floor + ((size - 2 * floor) * i) / N;
    const rocks = boxes.map((b) => Boulder.fromBox(b));
    const solid = (p: Vec3) =>
      rocks.some((r, k) => {
        const b = boxes[k];
        return p[0] > b.x0 && p[0] < b.x1 && p[2] > b.z0 && p[2] < b.z1 && p[1] < b.y1 && r.inside(p);
      }) || insideShip(p);

    let near = new Float32Array(n * n);
    let shadow = new Float32Array(n * n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = at(i);
        const z = at(j);
        near[i * n + j] = solid([x, floor + 0.008, z]) ? 1 : 0;
        // Step toward the light until something is in the way.
        for (let y = 0.012; y < 0.4; y += 0.03) {
          const k = y / LIGHT[1];
          if (solid([x + LIGHT[0] * k, floor + y, z + LIGHT[2] * k])) {
            shadow[i * n + j] = 1;
            break;
          }
        }
      }
    near = blur(near, n, 3) as Float32Array<ArrayBuffer>;
    shadow = blur(shadow, n, 2) as Float32Array<ArrayBuffer>;

    const pos = new Float32Array(n * n * 3);
    const shade = new Float32Array(n * n * 2);
    const idx: number[] = [];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const k = i * n + j;
        const x = at(i);
        const z = at(j);
        // Ripples across the current: crests that wander, fork and fade in places.
        const bend = 0.6 * Math.sin(9 * z + 1.3) + 0.4 * Math.sin(17 * z + 5 * x) + 0.5 * Math.sin(6 * x + 2);
        const ripple = Math.sin(150 * x + 30 * z + 3 * bend);
        const strength = 0.5 + 0.5 * Math.sin(5 * x + 7 * z + 1) * Math.sin(8 * x - 4 * z);
        const swell = 0.5 + 0.25 * Math.sin(7 * x + 3 * z) + 0.25 * Math.sin(-4 * x + 8 * z + 2);
        const h = 0.001 + 0.003 * swell + 0.0012 * (1 + ripple) * strength + 0.005 * near[k];
        pos.set([x, floor + h, z], 3 * k);
        shade.set([near[k], shadow[k]], 2 * k);
        if (i < N && j < N) idx.push(k, k + 1, k + n + 1, k, k + n + 1, k + n);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('a_shade', new THREE.BufferAttribute(shade, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }
}
