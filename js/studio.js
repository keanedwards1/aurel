import * as THREE from 'three';
import { noise } from './glsl.js';
import { HEIGHT } from './profile.js';
import { GLAZES } from './store.js';
import { createVase, lightUniforms, DAYLIGHT, vaseVert } from './vase.js';

/* ------------------------------------------------------------------------
   The studio — renders "product photographs" of the actual Halde (the same
   model and glaze shader as the hero) once at load, into plain 2D canvases
   that the gallery layer then uses as textures.
   ------------------------------------------------------------------------ */

const wallFrag = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uBot;
uniform vec2 uSpot;
uniform float uSpotI;
uniform vec2 uRes;
uniform float uSeed;
varying vec2 vUv;
${noise}
void main(){
  float aspect = uRes.x / uRes.y;
  vec3 col = mix(uBot, uTop, smoothstep(0.0, 1.0, vUv.y));
  vec2 d = (vUv - uSpot) * vec2(aspect, 1.0);
  col += uSpotI * exp(-dot(d, d) * 2.4) * vec3(1.0, 0.96, 0.9);
  col *= 1.0 + snoise(vec3(vUv * vec2(aspect, 1.0) * 5.0, uSeed)) * 0.012;
  col *= mix(0.9, 1.0, 1.0 - smoothstep(0.35, 1.0, length((vUv - 0.5) * vec2(1.0, 0.9))));
  gl_FragColor = vec4(col, 1.0);
}`;

// stone / table / stem / leaves — one matte shader, same lights as the vase
const matteFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uKind;
uniform vec3 uL1;
uniform vec3 uL1C;
uniform vec3 uL2;
uniform vec3 uL2C;
uniform vec3 uAmb;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vW;
${noise}
void main(){
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  if (dot(N, V) < 0.0) N = -N;
  vec3 c = uColor;
  if (uKind > 0.5 && uKind < 1.5) {               // travertine
    vec3 p = vObj;
    float band = snoise(vec3(p.x * 0.45, p.y * 7.0 + snoise(p * 0.8) * 0.7, p.z * 0.45));
    c *= 0.95 + band * 0.045;
    float pit = smoothstep(0.62, 0.82, snoise(p * vec3(8.0, 24.0, 8.0)));
    c *= 1.0 - pit * 0.2;
    c *= 0.975 + snoise(p * 38.0) * 0.025;
  } else if (uKind > 1.5) {                         // eucalyptus: powdery bloom
    c *= 0.92 + snoise(vObj * 28.0) * 0.06;
  }
  vec3 L1 = normalize(uL1);
  vec3 L2 = normalize(uL2);
  float wrap = clamp((dot(N, L1) + 0.3) / 1.3, 0.0, 1.0);
  float d2 = max(dot(N, L2), 0.0);
  float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), 20.0) * 0.035;
  vec3 col = c * (uAmb + wrap * uL1C + d2 * uL2C) + spec * uL1C;
  if (uKind > 1.5) col += c * max(dot(-N, L1), 0.0) * 0.22 * uL1C;
  gl_FragColor = vec4(col, 1.0);
}`;

const wallShadowFrag = /* glsl */ `
uniform float uA;
varying vec2 vUv;
void main(){
  vec2 d = (vUv - 0.5) * 2.0;
  float a = exp(-(d.x * d.x * 3.2 + d.y * d.y * 2.4)) * uA;
  gl_FragColor = vec4(0.12, 0.09, 0.07, a);
}`;

const flatVert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

function matte(hex, kind, lights) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(hex) }, uKind: { value: kind }, ...lightUniforms(lights) },
    vertexShader: vaseVert,
    fragmentShader: matteFrag,
    side: THREE.DoubleSide,
  });
}

/** A Halde standing with its foot at (x, y, z). */
function placeVase(scene, glaze, { x = 0, y = 0, z = 0, rot = 0, lights, shadow = 1 } = {}) {
  const { vase, shadow: contact } = createVase(GLAZES[glaze].hex, { lights, shadowAlpha: shadow });
  const holder = new THREE.Group();
  vase.position.y = HEIGHT / 2;
  vase.rotation.y = rot;
  contact.position.y = 0.002;
  holder.add(contact, vase);
  holder.position.set(x, y, z);
  scene.add(holder);
  return holder;
}

function wallShadow(scene, { x, y, z, w, h, a }) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { uA: { value: a } }, vertexShader: flatVert, fragmentShader: wallShadowFrag,
    transparent: true, depthWrite: false,
  }));
  m.position.set(x, y, z);
  m.scale.set(w, h, 1);
  scene.add(m);
}

function box(scene, { w, h, d, y, x = 0, color, kind = 1, lights }) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matte(color, kind, lights));
  m.position.set(x, y - h / 2, 0);
  scene.add(m);
}

/** A stem of silver-dollar eucalyptus rising out of the vase mouth. */
function eucalyptus(scene, origin, lights) {
  const rand = mulberry(7);
  const stemMat = matte('#76644F', 0, lights);
  const leafMat = matte('#97ADA2', 2, lights);
  const branches = [
    [[0.02, 1.7, 0], [0.06, 2.55, 0.02], [0.28, 3.3, 0.1], [0.7, 4.0, 0.05], [1.15, 4.45, -0.05], [1.5, 4.7, -0.1]],
    [[0.18, 3.05, 0.06], [0.0, 3.6, 0.12], [-0.32, 4.15, 0.06], [-0.5, 4.6, 0.0]],
    [[0.5, 3.75, 0.06], [0.62, 4.25, 0.14], [0.6, 4.8, 0.1]],
  ];
  const up = new THREE.Vector3(0, 0, 1);
  branches.forEach((pts, bi) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z).add(origin)));
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, bi ? 0.01 : 0.014, 6, false), stemMat));
    const start = bi ? 0.12 : 0.38;
    for (let t = start, i = 0; t <= 1.0001; t += bi ? 0.13 : 0.075, i++) {
      const p = curve.getPointAt(Math.min(t, 1));
      const tan = curve.getTangentAt(Math.min(t, 1));
      const perp = new THREE.Vector3().crossVectors(tan, up).normalize();
      const r = THREE.MathUtils.lerp(0.13, 0.075, t) * (0.85 + rand() * 0.3);
      [-1, 1].forEach((side) => {
        const leaf = new THREE.Mesh(new THREE.CircleGeometry(r, 28), leafMat);
        leaf.position.copy(p).addScaledVector(perp, side * r * 0.95);
        leaf.lookAt(leaf.position.clone().add(new THREE.Vector3((rand() - 0.5) * 0.9 + side * 0.25, (rand() - 0.3) * 0.6, 1)));
        scene.add(leaf);
      });
    }
  });
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const AFTER_DARK = {
  uL1: [0.95, 0.45, 0.4], uL1C: [0.98, 0.86, 0.7],
  uL2: [-0.8, 0.25, 0.3], uL2C: [0.05, 0.06, 0.08],
  uAmb: [0.06, 0.06, 0.07], uRimC: [0.32, 0.29, 0.25],
};

/* ---------------- The shots ---------------- */
const SHOTS = {
  'bone-travertine': {
    size: [1100, 1485],
    wall: { top: '#EFE9DF', bot: '#E2D8C8', spot: [0.28, 0.82], spotI: 0.07 },
    camera: { fov: 28, pos: [0.6, 1.9, 9.5], look: [0, 1.05, 0] },
    build(scene) {
      box(scene, { w: 2.7, h: 2.6, d: 2.0, y: 0, color: '#D9CCB7', kind: 1 });
      wallShadow(scene, { x: 1.0, y: 1.35, z: -1.4, w: 2.4, h: 3.6, a: 0.16 });
      placeVase(scene, 'bone', { rot: 0.6 });
    },
  },
  'tide-eucalyptus': {
    size: [1100, 1485],
    wall: { top: '#E8E3D9', bot: '#DCD5C7', spot: [0.3, 0.75], spotI: 0.06 },
    camera: { fov: 32, pos: [0, 2.6, 12.5], look: [0.3, 2.35, 0] },
    build(scene) {
      box(scene, { w: 9, h: 0.7, d: 4, y: 0, color: '#D6CBBA', kind: 1 });
      wallShadow(scene, { x: 1.2, y: 2.3, z: -1.9, w: 3.6, h: 6.0, a: 0.11 });
      placeVase(scene, 'tide', { rot: 2.1 });
      eucalyptus(scene, new THREE.Vector3(0, 0, 0), DAYLIGHT);
    },
  },
  lineup: {
    size: [1600, 1067],
    wall: { top: '#EDE7DC', bot: '#DFD5C5', spot: [0.4, 0.8], spotI: 0.06 },
    camera: { fov: 26, pos: [0, 2.2, 17], look: [0, 0.95, 0] },
    build(scene) {
      box(scene, { w: 10.6, h: 2.6, d: 2.3, y: 0, color: '#D9CCB7', kind: 1 });
      ['bone', 'ash', 'ember', 'tide'].forEach((g, i) => {
        const x = -3.3 + i * 2.2;
        wallShadow(scene, { x: x + 0.8, y: 1.3, z: -1.5, w: 2.0, h: 3.3, a: 0.12 });
        placeVase(scene, g, { x, rot: i * 1.7 + 0.3 });
      });
    },
  },
  'ash-dark': {
    size: [1100, 1467],
    wall: { top: '#2B2622', bot: '#181411', spot: [0.38, 0.68], spotI: 0.05 },
    camera: { fov: 28, pos: [-0.3, 1.6, 9.0], look: [0.15, 1.1, 0] },
    lights: AFTER_DARK,
    build(scene, lights) {
      box(scene, { w: 2.7, h: 2.6, d: 2.0, y: 0, color: '#3A3530', kind: 1, lights });
      placeVase(scene, 'ash', { rot: 4.2, lights, shadow: 1.6 });
    },
  },
};

export function renderStills() {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(1);
  renderer.autoClear = false;

  const wallScene = new THREE.Scene();
  const wallCam = new THREE.Camera();
  const wallU = {
    uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() },
    uSpot: { value: new THREE.Vector2() }, uSpotI: { value: 0 },
    uRes: { value: new THREE.Vector2() }, uSeed: { value: 0 },
  };
  wallScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: wallU,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: wallFrag, depthTest: false, depthWrite: false,
  })));

  const out = {};
  Object.entries(SHOTS).forEach(([name, shot], i) => {
    const [w, h] = shot.size;
    renderer.setSize(w, h, false);
    wallU.uTop.value.set(shot.wall.top);
    wallU.uBot.value.set(shot.wall.bot);
    wallU.uSpot.value.fromArray(shot.wall.spot);
    wallU.uSpotI.value = shot.wall.spotI;
    wallU.uRes.value.set(w, h);
    wallU.uSeed.value = i * 3.7;

    const scene = new THREE.Scene();
    shot.build(scene, shot.lights);
    const cam = new THREE.PerspectiveCamera(shot.camera.fov, w / h, 0.1, 100);
    cam.position.fromArray(shot.camera.pos);
    cam.lookAt(new THREE.Vector3().fromArray(shot.camera.look));

    renderer.clear();
    renderer.render(wallScene, wallCam);
    renderer.clearDepth();
    renderer.render(scene, cam);

    // copy out, then add a whisper of film grain so it sits with the photographs
    const c2 = document.createElement('canvas');
    c2.width = w; c2.height = h;
    const ctx = c2.getContext('2d');
    ctx.drawImage(renderer.domElement, 0, 0);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let p = 0; p < d.length; p += 4) {
      const n = (Math.random() - 0.5) * 7;
      d[p] += n; d[p + 1] += n; d[p + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    out[name] = c2;

    scene.traverse((o) => { if (o.material) o.material.dispose(); });
  });

  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
