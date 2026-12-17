import * as THREE from 'three';
import { noise } from './glsl.js';
import { OUTER, INNER, HEIGHT } from './profile.js';

/* ------------------------------------------------------------------------
   The Halde, as a 3D object — shared by the hero and the studio stills, so
   every vase on the page is literally the same vase.

   Glaze shader: satin glaze with iron speckle, throwing rings, a bare clay
   foot, glaze that breaks pale over the lip, and a "pour" that floods a new
   glaze down from the rim in drips (uColA → uColB as uPour runs 0 → 1).
   Lighting is two directional lights + ambient + rim, all uniforms, so the
   same vase can sit in daylight or after dark.
   ------------------------------------------------------------------------ */
export const vaseVert = /* glsl */ `
varying vec3 vObj;
varying vec3 vN;
varying vec3 vW;
void main(){
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const vaseFrag = /* glsl */ `
uniform vec3  uColA;
uniform vec3  uColB;
uniform vec3  uClay;
uniform float uPour;
uniform float uTime;
uniform float uH;
uniform float uInner;
uniform vec3  uL1;
uniform vec3  uL1C;
uniform vec3  uL2;
uniform vec3  uL2C;
uniform vec3  uAmb;
uniform vec3  uRimC;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vW;
${noise}
void main(){
  float h = (vObj.y + uH * 0.5) / uH;
  vec2 c = normalize(vObj.xz + vec2(1e-5));

  // fixed glaze line at the foot, with its own frozen drips
  float runs = pow(max(snoise(vec3(c * 2.2, 1.7)), 0.0), 2.0) * 0.16
             + pow(max(snoise(vec3(c * 6.5, 4.2)), 0.0), 3.0) * 0.08;
  float footLine = 0.115 - runs * 0.5;
  float glazed = mix(smoothstep(footLine - 0.004, footLine + 0.004, h), 1.0, uInner);

  // the pour: new glaze runs down from the rim
  float pRuns = pow(max(snoise(vec3(c * 2.8, 9.1)), 0.0), 2.0) * 0.24
              + pow(max(snoise(vec3(c * 8.0, 2.3)), 0.0), 3.0) * 0.09;
  float front = 1.18 - uPour * 1.5;
  float k = h + pRuns;
  float newG = smoothstep(front - 0.006, front + 0.006, k);
  float live = step(0.0005, uPour) * (1.0 - step(0.9995, uPour));
  float wet = exp(-pow((k - front) * 26.0, 2.0)) * live;

  vec3 glaze = mix(uColA, uColB, newG);
  glaze *= mix(0.84, 1.04, smoothstep(0.08, 0.92, h));
  glaze *= 1.0 - wet * 0.25;

  float lip = smoothstep(0.955, 0.995, h) * (1.0 - uInner);
  glaze = mix(glaze, mix(glaze, uClay * 1.06, 0.6), lip);

  float sp = snoise(vObj * 46.0);
  float speck = smoothstep(0.6, 0.78, sp);
  float clayN = snoise(vObj * 14.0) * 0.5 + 0.5;
  vec3 clay = uClay * (0.88 + clayN * 0.16);
  clay *= 1.0 - smoothstep(0.5, 0.75, sp) * 0.4;
  vec3 base = mix(clay, glaze * (1.0 - speck * 0.35), glazed);

  vec3 V = normalize(cameraPosition - vW);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  float ring = sin(h * uH * 64.0 + snoise(vec3(c * 1.3, h * 4.0)) * 2.5);
  N = normalize(N + vec3(0.0, 1.0, 0.0) * ring * mix(0.11, 0.035, glazed) * (1.0 - uInner));
  N = normalize(N + vec3(0.0, 1.0, 0.0) * wet * 0.25);

  vec3 L1 = normalize(uL1);
  vec3 L2 = normalize(uL2);
  float wrap = clamp((dot(N, L1) + 0.4) / 1.4, 0.0, 1.0);
  float d2 = max(dot(N, L2), 0.0);
  float gloss = mix(12.0, 64.0, glazed) + wet * 60.0;
  float spec  = pow(max(dot(N, normalize(L1 + V)), 0.0), gloss) * (mix(0.03, 0.38, glazed) + wet * 0.5);
  float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), gloss * 0.6) * mix(0.0, 0.12, glazed);
  float fres  = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float ao = mix(0.6, 1.0, smoothstep(0.0, 0.22, h));

  vec3 col = base * (uAmb + wrap * uL1C + d2 * uL2C) * ao;
  col += spec * uL1C * 1.28 + spec2 * uL2C * 5.0;
  col += fres * mix(uRimC, base * 0.14, 0.4) * (1.0 - uInner);
  if (uInner > 0.5) col *= mix(0.18, 0.78, smoothstep(0.8, 0.99, h));
  gl_FragColor = vec4(col, 1.0);
}`;

const shadowFrag = /* glsl */ `
uniform float uAlpha;
varying vec2 vUv;
void main(){
  float d = length((vUv - 0.5) * vec2(4.0, 4.0));
  float core = 1.0 - smoothstep(0.3, 0.75, d);
  float soft = exp(-d * d * 0.9);
  float a = (core * 0.26 + soft * 0.12) * uAlpha;
  gl_FragColor = vec4(vec3(0.11, 0.09, 0.07), a);
}`;

/** Daylight from the upper left — the hero's lighting. */
export const DAYLIGHT = {
  uL1: [-0.55, 0.75, 0.65], uL1C: [0.78, 0.757, 0.718],
  uL2: [0.85, 0.15, 0.35], uL2C: [0.172, 0.18, 0.2],
  uAmb: [0.3, 0.3, 0.3], uRimC: [0.14, 0.129, 0.115],
};

export function lightUniforms(lights = DAYLIGHT) {
  const L = { ...DAYLIGHT, ...lights };
  return {
    uL1: { value: new THREE.Vector3().fromArray(L.uL1) },
    uL1C: { value: new THREE.Color().fromArray(L.uL1C) },
    uL2: { value: new THREE.Vector3().fromArray(L.uL2) },
    uL2C: { value: new THREE.Color().fromArray(L.uL2C) },
    uAmb: { value: new THREE.Color().fromArray(L.uAmb) },
    uRimC: { value: new THREE.Color().fromArray(L.uRimC) },
  };
}

let geos = null;
function geometry() {
  if (!geos) {
    const outer = new THREE.LatheGeometry(OUTER, 220); outer.translate(0, -HEIGHT / 2, 0);
    const inner = new THREE.LatheGeometry(INNER, 220); inner.translate(0, -HEIGHT / 2, 0);
    geos = { outer, inner, shadow: new THREE.PlaneGeometry(4, 4) };
  }
  return geos;
}

/**
 * @param {string} hex   glaze colour
 * @param {object} opts  { from: starting colour for a pour, lights: overrides of DAYLIGHT, shadowAlpha }
 * @returns {{ vase: THREE.Group, shadow: THREE.Mesh, uniforms: object, shadowUniforms: object }}
 *   `vase` is centred on its own middle (base at y = -HEIGHT/2); `shadow` lies flat at y = -HEIGHT/2.
 */
export function createVase(hex, { from = null, lights, shadowAlpha = 1 } = {}) {
  const g = geometry();
  const U = {
    uColA: { value: new THREE.Color(from || hex) },
    uColB: { value: new THREE.Color(hex) },
    uClay: { value: new THREE.Color('#C9B093') },
    uPour: { value: 0 },
    uTime: { value: 0 },
    uH: { value: HEIGHT },
    uInner: { value: 0 },
    ...lightUniforms(lights),
  };
  const outerMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vaseVert, fragmentShader: vaseFrag, side: THREE.DoubleSide });
  const innerMat = new THREE.ShaderMaterial({ uniforms: { ...U, uInner: { value: 1 } }, vertexShader: vaseVert, fragmentShader: vaseFrag, side: THREE.DoubleSide });

  const vase = new THREE.Group();
  vase.add(new THREE.Mesh(g.outer, outerMat), new THREE.Mesh(g.inner, innerMat));

  const shadowUniforms = { uAlpha: { value: shadowAlpha } };
  const shadow = new THREE.Mesh(g.shadow, new THREE.ShaderMaterial({
    uniforms: shadowUniforms,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: shadowFrag,
    transparent: true,
    depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.22, -HEIGHT / 2 + 0.002, -0.08);

  return { vase, shadow, uniforms: U, shadowUniforms };
}
