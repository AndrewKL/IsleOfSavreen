import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { paintBackdrop } from '../paint';

// Shared setup for the dev-only model pages (boulders.html, ship.html): the
// painted backdrop, a dark floor, an orbit camera, and the same color handling
// as the simulator, so models look here as they do in the tank, minus the
// water and the tilt-shift.

export interface Stage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
}

export function createStage(camera: { position: [number, number, number]; target: [number, number, number] }): Stage {
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.append(renderer.domElement);

  const scene = new THREE.Scene();
  const backdrop = document.createElement('canvas');
  paintBackdrop(backdrop, 1024, 640, 1);
  scene.background = new THREE.CanvasTexture(backdrop);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ color: '#1b252a' }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
  cam.position.set(...camera.position);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.target.set(...camera.target);

  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    cam.aspect = window.innerWidth / window.innerHeight;
    cam.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, cam);
  });
  return { scene, camera: cam, controls };
}

/** The small info box in the top left, with optional controls appended by the page. */
export function infoBox(text: string): HTMLElement {
  const style = document.createElement('style');
  style.textContent = `
    html, body { margin: 0; height: 100%; overflow: hidden; background: #15211f; color: #e6e9f5; font: 13px system-ui, sans-serif; }
    #info { position: fixed; top: 12px; left: 12px; display: flex; gap: 12px; align-items: center; padding: 6px 10px; background: rgba(12, 20, 20, 0.6); border-radius: 6px; }
    #info label { display: flex; gap: 6px; align-items: center; cursor: pointer; }`;
  document.head.append(style);
  const el = document.createElement('div');
  el.id = 'info';
  el.append(text);
  document.body.append(el);
  return el;
}
