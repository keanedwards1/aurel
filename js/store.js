export const GLAZES = {
  bone:  { name: 'Bone',  hex: '#E6DDCD', desc: 'A milky satin that warms in low light.' },
  ash:   { name: 'Ash',   hex: '#9F9C95', desc: 'A soft wood-ash gray, flecked with iron.' },
  ember: { name: 'Ember', hex: '#A9583A', desc: 'Rust-red iron that breaks to honey at the rim.' },
  tide:  { name: 'Tide',  hex: '#3B5859', desc: 'Deep sea-green, pooling darker where it runs.' },
};

export const state = {
  glaze: 'bone',
  scrollY: 0,
  velocity: 0,
  vw: window.innerWidth,
  vh: window.innerHeight,
  mouse: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
  reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  touch: window.matchMedia('(hover: none), (pointer: coarse)').matches,
};

const listeners = new Set();
export function onGlaze(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function setGlaze(key) {
  if (!GLAZES[key] || key === state.glaze) return;
  state.glaze = key;
  listeners.forEach((fn) => fn(key));
}

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 4);

/** Animate a number from→to over `dur` seconds; returns a cancel fn. */
export function tween(dur, onUpdate, ease = easeInOut, onDone) {
  let start = null, raf, cancelled = false;
  const step = (now) => {
    if (cancelled) return;
    if (start === null) start = now;
    const t = clamp((now - start) / (dur * 1000));
    onUpdate(ease(t));
    if (t < 1) raf = requestAnimationFrame(step); else onDone && onDone();
  };
  raf = requestAnimationFrame(step);
  return () => { cancelled = true; cancelAnimationFrame(raf); };
}
