import './setup.js';
import * as THREE from 'three';
import { state, damp } from './store.js';
import { initUI } from './ui.js';
import { initHero } from './hero.js';
import { initMaking } from './making.js';
import { initGallery } from './gallery.js';
// Rendered "studio stills" of the 3D vase (js/studio.js) are switched off — the gallery uses photos.
// To bring them back: import { renderStills } from './studio.js' and pass renderStills() to initGallery.

const ui = initUI();

/* -------- loading: fonts + gallery textures, never less than a breath -------- */
let texP = 0;
const manager = new THREE.LoadingManager();
manager.onProgress = (_, loaded, total) => { texP = loaded / total; };

const safe = (fn, name) => { try { return fn(); } catch (err) { console.warn(`[aurel] ${name} disabled:`, err); return null; } };
const hero = safe(initHero, 'hero');
const making = safe(initMaking, 'making');
const gallery = safe(() => initGallery(manager), 'gallery');

const texturesDone = new Promise((res) => {
  if (!gallery) return res();
  manager.onLoad = res;
  manager.onError = () => {};
});
const minTime = new Promise((res) => setTimeout(res, state.reduced ? 200 : 1700));
const timeout = new Promise((res) => setTimeout(res, 7000));

let shown = 0;
let done = false;
const started = performance.now();
(function progress() {
  const t = Math.min(1, (performance.now() - started) / 1700);
  const target = Math.min(t, gallery ? texP : 1);
  shown = damp(shown, target, 6, 1 / 60);
  ui.setProgress(shown);
  if (!done) requestAnimationFrame(progress);
})();

Promise.race([Promise.all([document.fonts ? document.fonts.ready : null, texturesDone, minTime]), timeout])
  .then(() => { done = true; return ui.finishLoading(); })
  .then(() => {
    hero && hero.start();
    remeasure();
  });

/* -------- render loop -------- */
let last = performance.now();
let prevY = window.scrollY;
function tick(now) {
  const dt = Math.min((now - last) / 1000, 1 / 20);
  last = now;
  if (ui.lenis) ui.lenis.raf(now);

  const y = window.scrollY;
  state.velocity = damp(state.velocity, y - prevY, 12, dt);
  prevY = y;
  state.scrollY = y;

  const time = now / 1000;
  ui.update(dt, time);
  hero && hero.update(dt, time);
  making && making.update(dt, time);
  gallery && gallery.update(dt, time);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* -------- resize -------- */
function remeasure() {
  state.vw = window.innerWidth;
  state.vh = window.innerHeight;
  hero && hero.resize();
  making && making.resize();
  gallery && gallery.resize();
  ui.measure();
}
let rt;
let lastW = window.innerWidth;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => {
    // ignore mobile URL-bar height jitter for layout-heavy work
    if (state.touch && window.innerWidth === lastW) { state.vh = window.innerHeight; gallery && gallery.resize(); return; }
    lastW = window.innerWidth;
    remeasure();
  }, 120);
});
window.addEventListener('load', remeasure);
document.fonts && document.fonts.ready.then(remeasure);
