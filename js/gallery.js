import * as THREE from 'three';
import { noise } from './glsl.js';
import { state, damp, tween, clamp } from './store.js';

/* ------------------------------------------------------------------------
   Gallery — every [data-gl] image is redrawn on one fixed WebGL layer.
   Matte by design: no lens, no colour split, no wet highlights.
   Reveal:  the photo soaks up through the paper like ink, from a seeded
            point, arriving pale and grey and warming into full colour.
   Scroll:  a slow parallax drift inside the frame.
   Hover:   a gentle push-in that leans toward the cursor.
   A faint fixed grain keeps every image reading as a print.
   ------------------------------------------------------------------------ */
const vert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const frag = /* glsl */ `
uniform sampler2D uTex;
uniform vec2  uSize;
uniform vec2  uImg;
uniform vec2  uMouse;
uniform vec2  uOrigin;
uniform float uReveal;
uniform float uHover;
uniform float uPar;
uniform float uSeed;
varying vec2 vUv;
${noise}

vec2 cover(vec2 uv, vec2 s, vec2 i){
  float rs = s.x / s.y, ri = i.x / i.y;
  vec2 scale = rs < ri ? vec2(rs / ri, 1.0) : vec2(1.0, ri / rs);
  return (uv - 0.5) * scale + 0.5;
}

void main(){
  vec2 uv = vUv;
  vec2 asp = vec2(uSize.x / uSize.y, 1.0);

  // ink-soak reveal: distance from a seeded origin, roughened by soft noise
  float n = snoise(vec3(uv * asp * 2.4, uSeed)) * 0.5 + 0.5;
  float f = length((uv - uOrigin) * asp) * 0.62 + n * 0.38;
  float t = uReveal * 1.45 - 0.05;
  float mask = 1.0 - smoothstep(t - 0.22, t, f);
  mask = max(mask, smoothstep(0.85, 1.0, uReveal));
  float dev = clamp((t - f) / 0.55, 0.0, 1.0);          // how "developed" this pixel is

  // framing: settle-in zoom + hover push + parallax drift
  float sc = 1.1 + 0.08 * (1.0 - uReveal) + 0.035 * uHover;
  vec2 duv = (uv - 0.5) / sc + 0.5;
  duv.y += uPar * 0.035;
  duv += (uMouse - 0.5) * 0.018 * uHover;

  vec3 col = texture2D(uTex, cover(duv, uSize, uImg)).rgb;

  // develop from pale grey into colour
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(mix(vec3(lum), vec3(0.92), 0.25), col, dev);

  // fixed, very faint paper grain
  float g = hash12(floor(uv * uSize)) - 0.5;
  col += g * 0.028;

  gl_FragColor = vec4(col, mask);
}`;

export function initGallery(manager, stills = null) {
  const canvas = document.querySelector('.gl-layer');
  const els = [...document.querySelectorAll('[data-gl]')];

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  const plane = new THREE.PlaneGeometry(1, 1, 1, 1);
  const loader = new THREE.TextureLoader(manager);

  const items = els.map((el, i) => {
    const img = el.querySelector('img');
    const still = el.dataset.still && stills ? stills[el.dataset.still] : null;
    const U = {
      uTex: { value: null },
      uSize: { value: new THREE.Vector2(1, 1) },
      uImg: { value: still ? new THREE.Vector2(still.width, still.height) : new THREE.Vector2(+img.getAttribute('width') || 1, +img.getAttribute('height') || 1) },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) },
      uOrigin: { value: new THREE.Vector2(0.3 + ((i * 0.37) % 0.4), 0.35 + ((i * 0.53) % 0.3)) },
      uReveal: { value: 0 },
      uHover: { value: 0 },
      uPar: { value: 0 },
      uSeed: { value: i * 7.31 },
    };
    const mesh = new THREE.Mesh(plane, new THREE.ShaderMaterial({
      uniforms: U, vertexShader: vert, fragmentShader: frag, transparent: true, depthTest: false,
    }));
    mesh.visible = false;
    scene.add(mesh);

    const item = { el, mesh, U, x: 0, top: 0, w: 1, h: 1, loaded: false, seen: false, hover: 0, revealed: false };
    if (still) {
      // a studio still of the real 3D vase (see studio.js)
      const tex = new THREE.CanvasTexture(still);
      tex.colorSpace = THREE.NoColorSpace;
      tex.anisotropy = 4;
      U.uTex.value = tex;
      item.loaded = true;
    } else if (img) {
      U.uTex.value = loader.load(img.getAttribute('src'), (tex) => {
        tex.colorSpace = THREE.NoColorSpace;
        tex.anisotropy = 4;
        U.uImg.value.set(tex.image.naturalWidth || tex.image.width, tex.image.naturalHeight || tex.image.height);
        item.loaded = true;
        maybeReveal(item);
      });
    }

    el.addEventListener('pointerenter', () => { item.hover = 1; });
    el.addEventListener('pointerleave', () => { item.hover = 0; });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      U.uMouse.value.set((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height);
    });
    return item;
  });

  function maybeReveal(item) {
    if (!item.loaded || !item.seen || item.revealed) return;
    item.revealed = true;
    if (state.reduced) { item.U.uReveal.value = 1; return; }
    tween(2.6, (t) => { item.U.uReveal.value = t; }, (t) => 1 - Math.pow(1 - t, 3));
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const item = items.find((it) => it.el === e.target);
      item.seen = true;
      maybeReveal(item);
      io.unobserve(e.target);
    });
  }, { threshold: 0.18 });
  items.forEach((it) => io.observe(it.el));

  function measure() {
    const sy = window.scrollY;
    items.forEach((it) => {
      const r = it.el.getBoundingClientRect();
      it.x = r.left; it.top = r.top + sy; it.w = r.width; it.h = r.height;
      it.mesh.scale.set(r.width, r.height, 1);
      it.U.uSize.value.set(r.width, r.height);
    });
  }

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.left = -w / 2; camera.right = w / 2; camera.top = h / 2; camera.bottom = -h / 2;
    camera.updateProjectionMatrix();
    measure();
  }

  function update(dt) {
    const vw = state.vw, vh = state.vh, y = state.scrollY;
    let any = false;
    items.forEach((it) => {
      const top = it.top - y;
      const on = top < vh + 80 && top + it.h > -80;
      it.mesh.visible = on;
      if (!on) return;
      any = true;
      it.mesh.position.set(it.x + it.w / 2 - vw / 2, -(top + it.h / 2) + vh / 2, 0);
      it.U.uHover.value = damp(it.U.uHover.value, it.hover, 5, dt);
      // -1 when the frame sits below the viewport centre, +1 above it
      it.U.uPar.value = state.reduced ? 0 : clamp((vh / 2 - (top + it.h / 2)) / vh, -1, 1);
    });
    if (any || wasAny) renderer.render(scene, camera);
    wasAny = any;
  }
  let wasAny = true;

  document.documentElement.classList.add('gl-on');
  resize();
  if ('ResizeObserver' in window) {
    let t;
    new ResizeObserver(() => { clearTimeout(t); t = setTimeout(measure, 80); }).observe(document.body);
  }
  return { update, resize, measure };
}
