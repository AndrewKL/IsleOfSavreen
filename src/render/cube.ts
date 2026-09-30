import * as THREE from 'three';
import { paintRock } from '../paint';

// The tank: a slate plinth under the water, glass walls and lid drawn as a
// faint sheen, and pale frame bars along the twelve edges so the cube's shape
// reads without hiding the water. Everything is in the cube's frame
// (origin at a bottom corner).

const GLASS_VERT = /* glsl */ `
out vec3 v_normal;
out vec3 v_view;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  v_normal = normalize(normalMatrix * normal);
  v_view = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const GLASS_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec3 v_normal;
in vec3 v_view;
void main() {
  // A thin sheen that grows at grazing angles, like light on glass.
  float f = pow(1.0 - abs(dot(normalize(v_normal), normalize(v_view))), 3.0);
  float a = 0.03 + 0.22 * f;
  fragColor = vec4(vec3(0.72, 0.83, 0.86) * a, a);   // premultiplied
}`;

export function buildCube(size: number, wall: number): THREE.Group {
  const group = new THREE.Group();
  const inner = size - 2 * wall;

  // Slate plinth: the floor the stones sit on, a little wider than the glass.
  const slab = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(paintRock(size * 400, wall * 400 * 2, 2, 7331, { moss: false, radius: 0 })),
  });
  const floorTop = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(paintRock(size * 400, size * 400, 2, 1337, { moss: false, radius: 0 })),
  });
  const dark = new THREE.MeshBasicMaterial({ color: '#141d21' });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(size, wall, size), [slab, slab, floorTop, dark, slab, slab]);
  floor.position.set(size / 2, wall / 2, size / 2);
  group.add(floor);

  // Glass: the inside of the tank, where the water meets it.
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(inner, inner, inner),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: GLASS_VERT,
      fragmentShader: GLASS_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  glass.position.set(size / 2, size / 2, size / 2);
  glass.renderOrder = 3;
  group.add(glass);

  // Frame bars along the edges of the glass.
  const bar = 0.012;
  const frame = new THREE.MeshBasicMaterial({ color: '#8fa4aa', transparent: true, opacity: 0.75 });
  const lo = wall;
  const hi = size - wall;
  const mid = size / 2;
  const addBar = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), frame);
    m.position.set(x, y, z);
    m.renderOrder = 4;
    group.add(m);
  };
  for (const a of [lo, hi]) {
    for (const b of [lo, hi]) {
      addBar(inner + bar, bar, bar, mid, a, b); // along x
      addBar(bar, inner + bar, bar, a, mid, b); // along y
      addBar(bar, bar, inner + bar, a, b, mid); // along z
    }
  }
  return group;
}
