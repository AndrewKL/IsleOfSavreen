import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Boulder } from '../boulder';
import { paintMossTile, paintSlateTile } from '../paint';

// The painted look for a Boulder (src/boulder.ts): a mesh of its exact shape,
// covered in the 2D sim's slate strokes with moss on everything facing up.
//
// An irregular rock has no natural texture layout, so the painted tiles are
// projected onto it from the three axes and blended by which way each part of
// the surface faces ("triplanar" mapping): no seams, no stretching. Moss
// covers upward-facing surfaces, thickest on top and creeping a little way
// down, with a ragged edge from the moss tile's patchy alpha. The rock darkens
// toward its base, as the 2D rocks do, and a soft painted light fixed to the
// rock brings out its facets. No realistic lighting, like everything else.

/** Tiles are painted at the 2D sim's scale (400 px per meter), so strokes match the rest of the scene. */
const TILE_PX = 512;
const TILE_M = TILE_PX / 400;

const VERT = /* glsl */ `
uniform float u_halfHeight;
out vec3 v_pos;
out vec3 v_normal;
out float v_height;
void main() {
  v_pos = position;
  v_normal = normal;
  v_height = clamp(0.5 + 0.5 * position.y / u_halfHeight, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec3 v_pos;
in vec3 v_normal;
in float v_height;
uniform sampler2D t_slate;
uniform sampler2D t_moss;
uniform float u_scale;    // 1 / tile size (m)
uniform vec2 u_offset;    // per-rock shift, so no two rocks show the same strokes
uniform float u_moss;     // how far down the moss reaches: 0 none, 1 thick

vec4 triplanar(sampler2D t, vec3 p, vec3 w) {
  return texture(t, p.zy * u_scale + u_offset) * w.x
       + texture(t, p.xz * u_scale + u_offset.yx) * w.y
       + texture(t, p.xy * u_scale - u_offset) * w.z;
}

void main() {
  vec3 n = normalize(v_normal);
  vec3 w = pow(abs(n), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec3 slate = triplanar(t_slate, v_pos, w).rgb;
  vec4 moss = triplanar(t_moss, v_pos, w);

  // Painted shading: lighter toward the top where the light falls, and much
  // darker low down, like sea rock wet where the water reaches.
  vec3 c = slate * mix(0.6, 1.1, v_height) * mix(0.82, 1.0, 0.5 + 0.5 * n.y);
  c *= mix(0.5, 1.0, smoothstep(0.0, 0.4, v_height));
  // A painted light from the upper front-left, fixed to the rock, so its facets
  // and ledges read. Soft, never a highlight: the paint does the rest.
  vec3 light = normalize(vec3(-0.4, 0.8, 0.45));
  c *= mix(0.62, 1.12, 0.5 + 0.5 * dot(n, light));

  // Moss on whatever faces up, thickest on top, reaching a little way down the sides.
  float up = smoothstep(0.55 - 0.5 * u_moss, 0.95 - 0.4 * u_moss, n.y + 0.35 * (v_height - 0.5));
  // The moss tile is patchy: where it's thin, the edge of the moss breaks up; where it's empty, use the base moss tone.
  float cover = clamp(up * (0.6 + moss.a) * 1.4, 0.0, 1.0);
  vec3 mossColor = mix(vec3(0.435, 0.545, 0.169), moss.rgb, moss.a);
  // Weathered toward olive, as on sea rocks, rather than bright lawn green.
  mossColor = mix(mossColor, vec3(0.357, 0.416, 0.2), 0.3);
  c = mix(c, mossColor * mix(0.7, 0.95, v_height), cover);
  fragColor = vec4(c, 1.0);
}`;

let tiles: { slate: THREE.Texture; moss: THREE.Texture } | null = null;

/** The shared painted tiles, made once. */
function sharedTiles(): { slate: THREE.Texture; moss: THREE.Texture } {
  if (!tiles) {
    const make = (canvas: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      return t;
    };
    tiles = { slate: make(paintSlateTile(TILE_PX, 7)), moss: make(paintMossTile(TILE_PX, 11)) };
  }
  return tiles;
}

export interface BoulderLook {
  /** How far down the moss reaches, 0 (bare slate) to 1 (thick). Default 0.35: tops only. */
  moss?: number;
  /** Mesh detail: more keeps facet edges crisper and costs more. Default 20. */
  detail?: number;
}

/**
 * A painted mesh of the boulder's exact shape, positioned at its center in the
 * frame its box was given in. The same boulder always looks the same.
 */
export function buildBoulderMesh(boulder: Boulder, look: BoulderLook = {}): THREE.Mesh {
  // A finely divided sphere, each vertex pushed out to the rock's surface in its direction.
  const sphere = new THREE.IcosahedronGeometry(1, look.detail ?? 20);
  sphere.deleteAttribute('normal');
  sphere.deleteAttribute('uv');
  const geo = mergeVertices(sphere);
  sphere.dispose();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const [cx, cy, cz] = boulder.center;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z);
    const p = boulder.surface([x / len, y / len, z / len]);
    pos.setXYZ(i, p[0] - cx, p[1] - cy, p[2] - cz);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const { slate, moss } = sharedTiles();
  const r = (boulder.seed % 1000) / 1000;
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      t_slate: { value: slate },
      t_moss: { value: moss },
      u_scale: { value: 1 / TILE_M },
      u_offset: { value: new THREE.Vector2(r, (r * 7.31) % 1) },
      u_moss: { value: look.moss ?? 0.35 },
      u_halfHeight: { value: boulder.half[1] },
    },
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(cx, cy, cz);
  return mesh;
}
