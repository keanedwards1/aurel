import * as THREE from 'three';
import { noise } from './glsl.js';
import { HEIGHT, MAX_R } from './profile.js';
import { createVase } from './vase.js';
import { GLAZES, state, onGlaze, damp, tween, clamp, easeOut } from './store.js';

/* ------------------------------------------------------------------------
   Background — "thrown lines".
   Concentric contour lines centred on the vase, warped by slow noise, like
   the rings a potter's fingers leave in wet clay. The cursor acts as a lens.
   ------------------------------------------------------------------------ */
const bgFrag = /* glsl */ `
uniform float uTime;
uniform vec2  uRes;
uniform vec2  uMouse;
uniform vec2  uVase;
uniform vec3  uTint;
uniform vec3  uBase;
uniform float uIntro;
varying vec2 vUv;
${noise}
void main(){
  float aspect = uRes.x / uRes.y;
  vec2 p  = vec2(vUv.x * aspect, vUv.y);
  vec2 m  = vec2(uMouse.x * aspect, uMouse.y);
  vec2 vc = vec2(uVase.x * aspect, uVase.y);

  vec2 dm = p - m;
  float lensW = exp(-dot(dm, dm) * 7.0);
  p -= dm * 0.16 * lensW;

  float t = uTime * 0.03;
  vec2 q = vec2(snoise(vec3(p * 0.9, t)), snoise(vec3(p * 0.9 + 4.3, t)));
  float f = snoise(vec3(p * 0.6 + q * 0.4, t * 1.5));

  vec2 d = p - vc;
  float r = length(d * vec2(1.0, 1.15));
  float field = r * 1.6 + f * 0.28 - uTime * 0.012;
  float lines = field * 16.0;
  float g = abs(fract(lines) - 0.5);
  float fw = fwidth(lines);
  float line = 1.0 - smoothstep(fw * 0.4, fw * 1.4, 0.5 - g);

  float ringReveal = smoothstep(uIntro * 1.6 - 0.25, uIntro * 1.6 - 0.05, r);
  float lineMask = smoothstep(0.16, 0.38, r) * (1.0 - smoothstep(0.9, 1.5, r)) * (1.0 - ringReveal);

  vec3 col = uBase;
  float glow = exp(-r * r * 3.4);
  col = mix(col, mix(uBase, uTint, 0.5), glow * 0.32 * uIntro);
  col *= 1.0 - (f * 0.5 + 0.5) * 0.03;
  col = mix(col, vec3(0.11, 0.098, 0.082), line * lineMask * (0.07 + lensW * 0.12));

  float vig = 1.0 - smoothstep(0.2, 1.3, length(vUv - 0.5));
  col *= mix(0.965, 1.0, vig);
  col += (hash12(gl_FragCoord.xy + fract(uTime * 7.0) * 113.0) - 0.5) * 0.022;
  gl_FragColor = vec4(col, 1.0);
}`;

export function initHero() {
  const hero = document.querySelector('.hero');
  const canvas = hero.querySelector('.hero__canvas');
  const stage = hero.querySelector('[data-stage]');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const pr = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  renderer.setClearColor(0xf2ede4, 1);

  /* background */
  const bgU = {
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uMouse: { value: new THREE.Vector2(0.7, 0.5) },
    uVase: { value: new THREE.Vector2(0.7, 0.5) },
    uTint: { value: new THREE.Color(GLAZES.bone.hex) },
    uBase: { value: new THREE.Color('#F2EDE4') },
    uIntro: { value: 0 },
  };
  const bgScene = new THREE.Scene();
  const bgCam = new THREE.Camera();
  bgScene.add(new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: bgU,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: bgFrag,
      depthTest: false,
      depthWrite: false,
      extensions: { derivatives: true },
    })
  ));

  /* vase */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 100);
  camera.position.set(0, 1.55, 11);
  camera.lookAt(0, 0, 0);

  const { vase, shadow, uniforms: vU, shadowUniforms: shadowU } = createVase(GLAZES.bone.hex, { from: '#D9C3A6', shadowAlpha: 0 });

  const rig = new THREE.Group(); // positioned + scaled to the DOM stage
  const tilt = new THREE.Group(); // pointer tilt
  rig.add(shadow, tilt);
  tilt.add(vase);
  scene.add(rig);

  /* layout: pin the vase to the .hero__stage element */
  let baseScale = 1, heroH = 1, visible = true;
  const tmp = new THREE.Vector3();
  function resize() {
    const w = hero.clientWidth, h = hero.clientHeight;
    heroH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    bgU.uRes.value.set(w * pr, h * pr);

    const hr = hero.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const cx = (sr.left - hr.left + sr.width / 2) / w;
    const cy = (sr.top - hr.top + sr.height * 0.48) / h;
    bgU.uVase.value.set(cx, 1 - cy);

    tmp.set(cx * 2 - 1, -(cy * 2 - 1), 0.5).unproject(camera).sub(camera.position).normalize();
    const t = -camera.position.z / tmp.z;
    rig.position.copy(camera.position).addScaledVector(tmp, t);

    const dist = camera.position.distanceTo(rig.position);
    const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const visW = visH * camera.aspect;
    const byH = ((sr.height / h) * visH * 0.8) / HEIGHT;
    const byW = ((sr.width / w) * visW * 0.82) / (MAX_R * 2);
    baseScale = Math.min(byH, byW);
  }

  /* glaze changes → pour */
  let cancelPour = null;
  const tintTarget = new THREE.Color(GLAZES.bone.hex);
  function pour(hex, dur = 2.2) {
    if (cancelPour) { cancelPour(); vU.uColA.value.copy(vU.uColB.value); }
    vU.uColB.value.set(hex);
    vU.uPour.value = 0;
    spinBoost += 0.9;
    if (state.reduced) { vU.uColA.value.set(hex); return; }
    cancelPour = tween(dur, (t) => { vU.uPour.value = t; }, (t) => t * t * (3 - 2 * t), () => {
      vU.uColA.value.copy(vU.uColB.value);
      vU.uPour.value = 0;
      cancelPour = null;
    });
  }
  onGlaze((key) => { pour(GLAZES[key].hex); tintTarget.set(GLAZES[key].hex); });

  /* drag to turn */
  let dragging = false, lastX = 0, spinVel = 0, spinBoost = 0, rotY = -0.4;
  stage.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX; lastX = e.clientX;
    spinVel = dx * 0.006;
    rotY += spinVel;
  });
  const end = () => { dragging = false; };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);

  /* intro */
  let intro = 0;
  function start() {
    if (state.reduced) { intro = 1; vU.uColA.value.set(GLAZES[state.glaze].hex); return; }
    spinBoost = 6;
    tween(2.6, (t) => { intro = t; }, easeOut);
    setTimeout(() => pour(GLAZES[state.glaze].hex, 2.6), 900);
  }

  let tiltX = 0, tiltZ = 0, floatT = 0;
  function update(dt, time) {
    visible = state.scrollY < heroH + 50;
    if (!visible) return;

    // gentle idle spin, inertia after a drag, and a wheel-like spin on glaze change
    if (!dragging) {
      spinVel = damp(spinVel, 0, 3, dt);
      rotY += spinVel + dt * (state.reduced ? 0 : 0.16) + spinBoost * dt;
    }
    spinBoost = damp(spinBoost, 0, 1.6, dt);
    vase.rotation.y = rotY;

    const mx = state.mouse.x / state.vw - 0.5;
    const my = state.mouse.y / state.vh - 0.5;
    tiltX = damp(tiltX, my * 0.14, 3, dt);
    tiltZ = damp(tiltZ, -mx * 0.08, 3, dt);
    tilt.rotation.x = tiltX;
    tilt.rotation.z = tiltZ;
    floatT += dt;
    tilt.position.y = Math.sin(floatT * 0.9) * 0.025 + (1 - intro) * -0.35;

    const s = baseScale * (0.92 + intro * 0.08);
    rig.scale.setScalar(s);
    shadowU.uAlpha.value = intro;

    // mouse in hero uv, eased
    const hm = bgU.uMouse.value;
    hm.x = damp(hm.x, state.mouse.x / state.vw, 4, dt);
    hm.y = damp(hm.y, 1 - (state.mouse.y + state.scrollY) / heroH, 4, dt);

    bgU.uTint.value.lerp(tintTarget, 1 - Math.exp(-2.5 * dt));
    bgU.uIntro.value = intro;
    bgU.uTime.value = time;
    vU.uTime.value = time;

    renderer.clear();
    renderer.render(bgScene, bgCam);
    renderer.clearDepth();
    renderer.render(scene, camera);
  }

  resize();
  return { update, resize, start };
}
