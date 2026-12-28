import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Boulder } from '../boulder';
import { rockTile, type Tile } from '../grain';

// The look of a Boulder (src/boulder.ts): a mesh of its exact shape in
// weathered sea rock (grain.ts): brown-grey stained
// with ochre and slate, cracked, dark and wet low down, with olive moss on
// what faces up.
//
// An irregular rock has no natural texture layout, so the tile is projected
// onto it from the three axes and blended by which way each part of the
// surface faces ("triplanar" mapping): no seams, no stretching. The tile's
// height roughens the surface under a soft light fixed to the rock. There are
// no scene lights and no highlights.

const TILE_PX = 512;
const TILE_M = 0.36;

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
uniform sampler2D t_rock;
uniform float u_scale;    // 1 / tile size (m)
uniform vec2 u_offset;    // per-rock shift, so no two rocks show the same patch
uniform float u_moss;     // how far down the moss reaches: 0 none, 1 thick
uniform float u_wetLine;  // height of the still water, from the rock's center (m)

vec4 triplanar(vec3 p, vec3 w) {
  return texture(t_rock, p.zy + u_offset) * w.x
       + texture(t_rock, p.xz + u_offset.yx) * w.y
       + texture(t_rock, p.xy - u_offset) * w.z;
}

// Which way the tile's height climbs, as a direction in the rock's own space.
vec2 climb(vec2 uv) {
  const float e = 1.5 / ${TILE_PX}.0;
  float h = texture(t_rock, uv).a;
  return vec2(texture(t_rock, uv + vec2(e, 0.0)).a - h, texture(t_rock, uv + vec2(0.0, e)).a - h);
}

void main() {
  vec3 n = normalize(v_normal);
  vec3 w = pow(abs(n), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec3 p = v_pos * u_scale;
  vec4 rock = triplanar(p, w);
  vec4 broad = triplanar(p * 0.27 + 0.37, w);

  vec2 gx = climb(p.zy + u_offset);
  vec2 gy = climb(p.xz + u_offset.yx);
  vec2 gz = climb(p.xy - u_offset);
  vec3 g = vec3(0.0, gx.y, gx.x) * w.x + vec3(gy.x, 0.0, gy.y) * w.y + vec3(gz.x, gz.y, 0.0) * w.z;
  vec3 bumped = normalize(n - 5.0 * (g - n * dot(g, n)));

  // Large patches of differing tone, so the tile never reads as a repeat.
  vec3 c = mix(rock.rgb, broad.rgb, 0.3) * mix(0.7, 1.3, smoothstep(0.3, 0.7, broad.a));

  // Moss on what faces up, breaking up along its edge where the rock is high or bare.
  float up = n.y + 0.3 * (v_height - 0.5) + 0.9 * (broad.a - 0.5) + 0.7 * (rock.a - 0.5);
  float edge = 0.95 - 0.7 * u_moss;
  float cover = u_moss > 0.0 ? smoothstep(edge, edge + 0.16, up) : 0.0;
  float tuft = triplanar(p * 2.7 + 0.61, w).a;
  vec3 moss = mix(vec3(0.17, 0.21, 0.08), vec3(0.47, 0.51, 0.2), smoothstep(0.28, 0.72, tuft));
  moss = mix(moss, vec3(0.7, 0.69, 0.34), 0.5 * smoothstep(0.6, 0.8, tuft));
  c = mix(c, moss, cover * 0.92);

  // Below the waterline: dark, with a film of algae that ends raggedly just above it.
  float dry = smoothstep(-0.006, 0.02, v_pos.y - u_wetLine + 0.05 * (rock.a - 0.5));
  c *= mix(vec3(0.5, 0.55, 0.47), vec3(1.0), dry);

  // Soft light from the upper front-left, sky from above, and shade in the hollows and at the foot.
  vec3 light = normalize(vec3(-0.4, 0.8, 0.45));
  c *= mix(0.32, 1.22, smoothstep(-0.55, 1.0, dot(bumped, light)));
  c *= mix(0.72, 1.0, 0.5 + 0.5 * n.y);
  c *= mix(0.72, 1.12, smoothstep(0.25, 0.65, rock.a));
  c *= mix(0.55, 1.0, smoothstep(0.0, 0.22, v_height));
  fragColor = vec4(c, 1.0);
}`;

/** A repeating texture of a tile: color, with height in alpha. */
export function tileTexture(tile: Tile): THREE.DataTexture {
  const t = new THREE.DataTexture(tile.data, tile.size, tile.size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** The shared rock tile, made once. */
let rock: THREE.Texture | null = null;

export interface BoulderLook {
  /** How far down the moss reaches, 0 (bare rock) to 1 (thick). Default 0.35: tops only. */
  moss?: number;
  /** Mesh detail: more keeps crags crisper and costs more. Default 30. */
  detail?: number;
  /** Height of the still water around the rock, in the frame its box was given in (m). Default: dry. */
  waterline?: number;
}

/**
 * A mesh of the boulder's exact shape, positioned at its center in the frame
 * its box was given in. The same boulder always looks the same.
 */
export function buildBoulderMesh(boulder: Boulder, look: BoulderLook = {}): THREE.Mesh {
  // A finely divided sphere, each vertex pushed out to the rock's surface in its direction.
  const sphere = new THREE.IcosahedronGeometry(1, look.detail ?? 30);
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

  rock ??= tileTexture(rockTile(TILE_PX, 7));
  const r = (boulder.seed % 1000) / 1000;
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      t_rock: { value: rock },
      u_scale: { value: 1 / TILE_M },
      u_offset: { value: new THREE.Vector2(r, (r * 7.31) % 1) },
      u_moss: { value: look.moss ?? 0.35 },
      u_halfHeight: { value: boulder.half[1] },
      u_wetLine: { value: look.waterline === undefined ? -100 : look.waterline - cy },
    },
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(cx, cy, cz);
  return mesh;
}
