import * as THREE from 'three';

/**
 * The Halde profile, in "vase units" (1 unit ≈ 10 cm). [radius, height]
 * Outer wall from foot to lip, then the inner wall falling back into the neck.
 * The same numbers drive the 3D hero, the particle vessel and the technical drawing.
 */
const CONTROL = [
  [0.00, 0.000], [0.50, 0.000], [0.565, 0.025], [0.60, 0.10],
  [0.71, 0.30], [0.84, 0.58], [0.915, 0.90], [0.91, 1.20],
  [0.81, 1.50], [0.62, 1.78], [0.43, 1.98], [0.335, 2.12],
  [0.322, 2.25], [0.36, 2.345], [0.405, 2.395], [0.39, 2.42],
  [0.35, 2.40], [0.30, 2.28], [0.285, 2.12], [0.30, 1.98],
  [0.24, 1.88], [0.00, 1.85],
];

export const HEIGHT = 2.42;
export const MAX_R = 0.915;

const curve = new THREE.SplineCurve(CONTROL.map(([r, y]) => new THREE.Vector2(r, y)));
const all = curve.getSpacedPoints(260);

// split at the highest point (the lip)
let lip = 0;
all.forEach((p, i) => { if (p.y > all[lip].y) lip = i; });

export const OUTER = all.slice(0, lip + 1).map((p) => new THREE.Vector2(Math.max(p.x, 0), p.y));
export const INNER = all.slice(lip).map((p) => new THREE.Vector2(Math.max(p.x, 0), p.y));
OUTER[0].x = 0; // close the base

/** Uniformly-ish sample points on the outer surface (area-weighted by radius). */
export function sampleSurface(count, rand = Math.random) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < OUTER.length; i++) {
    const a = OUTER[i - 1], b = OUTER[i];
    const area = a.distanceTo(b) * (a.x + b.x) * 0.5;
    total += area;
    segs.push({ a, b, acc: total });
  }
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = rand() * total;
    let lo = 0, hi = segs.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (segs[mid].acc < r) lo = mid + 1; else hi = mid; }
    const s = segs[lo];
    const t = rand();
    const rad = s.a.x + (s.b.x - s.a.x) * t;
    const y = s.a.y + (s.b.y - s.a.y) * t;
    const th = rand() * Math.PI * 2;
    out[i * 3] = Math.cos(th) * rad;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = Math.sin(th) * rad;
  }
  return out;
}

/** SVG path for the silhouette (both halves), mapped into a box. */
export function silhouettePath(cx, baseY, scale) {
  const right = OUTER.map((p) => [cx + p.x * scale, baseY - p.y * scale]);
  const left = OUTER.slice().reverse().map((p) => [cx - p.x * scale, baseY - p.y * scale]);
  const f = (n) => n.toFixed(2);
  const pts = [...left, ...right];
  return 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L');
}

/** SVG path for the inner wall (right half only — a section line). */
export function innerPath(cx, baseY, scale) {
  const f = (n) => n.toFixed(2);
  return 'M' + INNER.map((p) => `${f(cx + p.x * scale)} ${f(baseY - p.y * scale)}`).join(' L');
}
