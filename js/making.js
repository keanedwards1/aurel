import * as THREE from 'three';
import { sampleSurface, HEIGHT } from './profile.js';
import { GLAZES, state, onGlaze, damp, clamp } from './store.js';

/* ------------------------------------------------------------------------
   The Making — one particle system, five states, driven by scroll:
   0 dust → 1 a wedged lump → 2 thrown into the Halde profile (spiralling,
   like it's on the wheel) → 3 bisque → 4 glazed top-down in the colour you
   picked in the hero → 5 fired, with heat rising through it and sparks.
   ------------------------------------------------------------------------ */
const vert = /* glsl */ `
attribute vec3 aScatter;
attribute vec3 aLump;
attribute float aRand;
uniform float uP;
uniform float uTime;
uniform float uSpin;
uniform float uPR;
uniform float uSize;
uniform float uH;
uniform vec3  uGlaze;
varying vec3  vCol;
varying float vA;

vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }

void main(){
  float k0 = smoothstep(0.0, 1.0, clamp(uP * 1.3 - aRand * 0.3, 0.0, 1.0));
  float k1 = smoothstep(0.0, 1.0, clamp((uP - 1.0) * 1.35 - aRand * 0.35, 0.0, 1.0));
  float k2 = smoothstep(0.0, 1.0, clamp(uP - 2.0, 0.0, 1.0));
  float k3 = clamp((uP - 3.0) * 1.15, 0.0, 1.0);
  float k4 = smoothstep(0.0, 1.0, clamp(uP - 4.0, 0.0, 1.0));

  vec3 p = mix(aScatter, aLump, k0);
  p = mix(p, position, k1);
  p = rotY(p, k1 * (1.0 - k1) * (2.0 + aRand * 4.0));

  float amp = mix(0.24, 0.01, k0);
  p += vec3(sin(uTime * 0.6 + aRand * 61.0), cos(uTime * 0.5 + aRand * 37.0), sin(uTime * 0.45 + aRand * 83.0)) * amp;

  float spark = step(0.965, aRand) * k4;
  float life = fract(uTime * 0.22 + aRand * 13.0);
  p.y += spark * life * 2.4;
  p.xz *= 1.0 + spark * life * 0.5;

  p = rotY(p, uSpin);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPR * (0.55 + aRand * 0.9) * (1.0 + spark * 0.8) / -mv.z;

  /* colour */
  float h = (position.y + uH * 0.5) / uH;
  vec3 dust   = vec3(0.60, 0.55, 0.49);
  vec3 wet    = vec3(0.50, 0.45, 0.40);
  vec3 bisque = vec3(0.93, 0.80, 0.67);
  vec3 col = mix(dust, wet, k0);
  col = mix(col, bisque, k2);

  float front = 1.12 - k3 * 1.35;
  float g = smoothstep(front - 0.03, front + 0.03, h + aRand * 0.07) * step(0.0001, k3) * smoothstep(0.08, 0.13, h);
  col = mix(col, uGlaze * 1.04 + 0.03, g);

  float wave = fract(uTime * 0.16) * 1.5 - 0.25;
  float band = exp(-pow((h - wave) * 5.0, 2.0));
  vec3 heat = vec3(1.0, 0.5, 0.2);
  col += heat * band * 0.75 * k4;
  col += heat * 0.22 * k4 * (1.0 - h);
  col = mix(col, vec3(1.0, 0.74, 0.42), spark);

  // read the form: particles on the far side are dimmer
  vec3 n = rotY(normalize(vec3(position.x, 0.0, position.z) + 1e-5), uSpin);
  float facing = smoothstep(-0.6, 0.6, n.z);
  float light = 0.55 + 0.45 * max(dot(n, normalize(vec3(-0.5, 0.2, 0.85))), 0.0);
  col *= mix(1.0, light, k1);

  vA = mix(0.42, 0.9, k0) * mix(1.0, mix(0.32, 1.0, facing), k1) * (1.0 - spark * life);
  vCol = col;
}`;

const frag = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main(){
  float r = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.1, 0.5, r);
  gl_FragColor = vec4(vCol, a * vA);
}`;

export function initMaking() {
  const section = document.querySelector('[data-making]');
  const canvas = section.querySelector('.making__canvas');
  const steps = [...section.querySelectorAll('.step')];
  const kilnEl = section.querySelector('[data-kiln]');
  const rail = section.querySelector('[data-rail]');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const pr = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x120f0c, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0.7, 10);

  const N = state.touch ? 9000 : 18000;
  const vasePos = sampleSurface(N);
  const scatter = new Float32Array(N * 3);
  const lump = new Float32Array(N * 3);
  const rand = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    vasePos[i * 3 + 1] -= HEIGHT / 2;

    scatter[i * 3] = (Math.random() - 0.5) * 16;
    scatter[i * 3 + 1] = (Math.random() - 0.5) * 9;
    scatter[i * 3 + 2] = (Math.random() - 0.5) * 8 - 1;

    // a squat, slightly flattened lump sitting where the foot will be
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
    const rr = Math.cbrt(Math.random()) * 0.95, s = Math.sqrt(1 - u * u);
    lump[i * 3] = s * Math.cos(th) * rr;
    lump[i * 3 + 1] = u * rr * 0.62 - HEIGHT / 2 + 0.6;
    lump[i * 3 + 2] = s * Math.sin(th) * rr;

    rand[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vasePos, 3));
  geo.setAttribute('aScatter', new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute('aLump', new THREE.BufferAttribute(lump, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));

  const U = {
    uP: { value: 0 },
    uTime: { value: 0 },
    uSpin: { value: 0 },
    uPR: { value: pr },
    uSize: { value: 30 },
    uH: { value: HEIGHT },
    uGlaze: { value: new THREE.Color(GLAZES[state.glaze].hex) },
  };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: U, vertexShader: vert, fragmentShader: frag,
    transparent: true, depthWrite: false,
  }));
  points.frustumCulled = false;
  scene.add(points);

  const glazeTarget = new THREE.Color(GLAZES[state.glaze].hex);
  onGlaze((k) => glazeTarget.set(GLAZES[k].hex));

  let top = 0, height = 1, active = -1, p = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    top = section.getBoundingClientRect().top + window.scrollY;
    height = section.offsetHeight;
    const wide = w > 820;
    points.position.set(wide ? 1.35 : 0, wide ? 0 : 0.75, 0);
    points.scale.setScalar(wide ? 1.3 : 1.05);
    U.uSize.value = wide ? 30 : 26;
  }

  // °C shown on the "kiln" readout: cold → bisque 1,000 → cools to glaze → 1,240
  function kiln(x) {
    if (x < 2) return 20;
    if (x < 3) return 20 + 980 * clamp((x - 2) * 2);
    if (x < 4) return 1000 - 980 * clamp((x - 3) * 2.5);
    return 20 + 1220 * clamp((x - 4) * 1.6);
  }

  let spin = 0, camX = 0, lastKiln = -1;
  function update(dt, time) {
    const y = state.scrollY;
    if (y + state.vh < top || y > top + height) return;

    const prog = clamp((y - top) / (height - state.vh));
    const target = clamp(prog * 5.25, 0, 5);
    p = state.reduced ? target : damp(p, target, 5, dt);
    U.uP.value = p;

    const idx = Math.min(4, Math.floor(p + 0.08));
    if (idx !== active) {
      steps.forEach((s, i) => { s.classList.toggle('is-active', i === idx); s.classList.toggle('is-past', i < idx); });
      active = idx;
    }
    const t = Math.round(kiln(p) / 10) * 10;
    if (t !== lastKiln) { kilnEl.textContent = `${t.toLocaleString('en-US')}°C`; lastKiln = t; }
    rail.style.transform = `scaleY(${prog})`;

    // the wheel spins fastest while it's being thrown
    const throwing = Math.exp(-Math.pow((p - 1.6) * 1.8, 2));
    spin += dt * (0.18 + throwing * 2.2);
    U.uSpin.value = spin;
    U.uTime.value = time;
    U.uGlaze.value.lerp(glazeTarget, 1 - Math.exp(-3 * dt));

    camX = damp(camX, (state.mouse.x / state.vw - 0.5) * 0.8, 2, dt);
    camera.position.x = camX;
    camera.lookAt(camX * 0.3, 0.1, 0);

    renderer.render(scene, camera);
  }

  resize();
  return { update, resize };
}
