// The hero building's finish: the ground school's exterior materials, upgraded from flat colours and small canvases
// to PBR surfaces, with weathering, reflective glass, rooms behind the windows and built-up signage.
//
// The building itself (its boxes and panels) is made in academy.js; this only changes how it looks, so the scroll,
// the cameras and the layout are untouched. What needs no download (weathering, glass, window interiors, sign
// depth) happens at once; the texture sets load after the first frame and swap in when they arrive, so until then the
// building simply wears its old finish. Weak devices (LITE) get the half-size textures and keep the painted window
// views. Textures: assets/hero/ (see assets/hero/CREDITS.md and tools/gen_hero_textures.py).
import * as THREE from 'three';
import { BitmapTextureLoader } from './bitmaps.js';

const loader = new BitmapTextureLoader();
/** where the building stands (set each frame by tick), so the weathering can work in building space */
const U = { uHeroOrigin: { value: new THREE.Vector3() } };

// ---------------------------------------------------------------- weathering (shader, no textures)
// Dirt splashed up the base, streaks washed down below every ledge (parapet, upper sills, canopy fascia, lower sills),
// broken into columns by noise so no two runs match. Ledge heights are building-space metres.
const GRIME_GLSL = /* glsl */`
uniform vec3 uHeroOrigin;
uniform float uGrimeK;
varying vec3 vHeroW;
float hHash(float n) { return fract(sin(n) * 43758.5453); }
float hNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0;
  return mix(mix(hHash(n), hHash(n + 1.0), f.x), mix(hHash(n + 57.0), hHash(n + 58.0), f.x), f.y);
}
float heroGrime() {
  vec3 p = vHeroW - uHeroOrigin;
  float s = p.x + p.z, y = p.y;
  float n = 0.6 * hNoise(vec2(s * 1.3, y * 0.7)) + 0.4 * hNoise(vec2(s * 5.0, y * 2.0));
  float g = (1.0 - smoothstep(0.0, 1.3, y)) * (0.22 + 0.25 * n);            // splash-back at the base
  float col = hNoise(vec2(s * 6.5, 0.5)) * 0.7 + hNoise(vec2(s * 23.0, 1.5)) * 0.3;  // streak columns
  float streak = smoothstep(0.38, 0.85, col);
  vec4 L = vec4(9.0, 4.95, 3.6, 0.56);
  for (int k = 0; k < 4; k++) {
    float d = L[k] - y;
    float len = k == 0 ? 2.4 : 1.6;
    g += step(0.0, d) * pow(1.0 - clamp(d / len, 0.0, 1.0), 2.0) * streak * (0.16 + 0.12 * n);
  }
  return clamp(g, 0.0, 0.42) * uGrimeK;
}`;
function weather(mat, k = 1) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    U.group?.getWorldPosition(U.uHeroOrigin.value);   // (placed by now: compiling happens once it is in the scene)
    sh.uniforms.uHeroOrigin = U.uHeroOrigin;
    sh.uniforms.uGrimeK = { value: k };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHeroW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHeroW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GRIME_GLSL)
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat heroG = heroGrime();\ndiffuseColor.rgb *= 1.0 - heroG;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + heroG * 0.7, 0.0, 1.0);');
  };
  mat.customProgramCacheKey = () => 'hero-grime-' + (mat.isMeshPhysicalMaterial ? 'p' : 's');
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------- glass
// Slightly tinted, near-mirror smooth; the HDR environment reflects in it, strongly at grazing angles (Fresnel), so
// face-on you see into the lobby and edge-on it turns to sky, as real glazing does.
function glass(mat) {
  Object.assign(mat, { roughness: 0.03, metalness: 0, opacity: 0.2, envMapIntensity: 2.2, ior: 1.52, specularIntensity: 1 });
  mat.color.set(0x7d95a8);
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      float heroF = pow(1.0 - saturate(abs(dot(normal, normalize(vViewPosition)))), 4.0);
      diffuseColor.a = mix(diffuseColor.a, 0.94, heroF);
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'hero-glass';
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------- rooms behind the windows ("interior mapping")
// Each window bay is a room: the view ray is traced into a box (side walls, floor, ceiling, back wall) and a desk
// plane, so the rooms have real depth and shift with the camera, at the cost of one flat quad. Lights, blinds and
// wall tint vary room by room.
const INTERIOR_V = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vPos;
varying vec3 vCam;
void main() {
  vPos = position;
  vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const INTERIOR_F = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec2 uSize;      // the quad, m
uniform float uCell;     // room width, m
uniform float uDepth;    // room depth, m
uniform float uSill;     // floor below the window's bottom edge, m
uniform float uSeed;
varying vec3 vPos;
varying vec3 vCam;
float rh(float n) { return fract(sin(n * 12.9898 + uSeed * 78.233) * 43758.5453); }
void main() {
  #include <logdepthbuf_fragment>
  if (vCam.z < 0.0) discard;             // from inside the building: the window is a window
  vec3 p = vec3(vPos.xy, 0.0), d = normalize(vPos - vCam);
  float i = floor((p.x + uSize.x * 0.5) / uCell);
  float x0 = -uSize.x * 0.5 + i * uCell, x1 = x0 + uCell;
  float yF = -uSize.y * 0.5 - uSill, yC = uSize.y * 0.5 + 0.3;
  float on = step(0.22, rh(i)), warm = rh(i + 7.0), blind = rh(i + 3.0) < 0.45 ? rh(i + 5.0) * 0.55 : 0.0;
  vec3 col;
  if (d.z >= -1e-4) col = vec3(0.08);
  else {
    float tx = d.x > 0.0 ? (x1 - p.x) / d.x : (d.x < 0.0 ? (x0 - p.x) / d.x : 1e9);
    float ty = d.y > 0.0 ? (yC - p.y) / d.y : (d.y < 0.0 ? (yF - p.y) / d.y : 1e9);
    float tz = -uDepth / d.z;
    float t = min(tx, min(ty, tz));
    vec3 h = p + d * t;
    vec3 wall = mix(vec3(0.30, 0.31, 0.33), vec3(0.36, 0.32, 0.26), warm);
    float lit = 0.35 + 0.65 * on;
    if (t == tz) {                                     // back wall: a board, a door, the skirting
      col = wall * 0.92;
      float cx = (x0 + x1) * 0.5;
      if (abs(h.x - cx) < uCell * 0.32 && h.y > yF + 1.05 && h.y < yF + 2.0) col = mix(vec3(0.55), vec3(0.05, 0.09, 0.2), step(0.55, rh(i + 11.0)));  // whiteboard or screen
      if (rh(i + 13.0) > 0.6 && abs(h.x - x0 - 0.5) < 0.42 && h.y < yF + 2.1) col = vec3(0.12, 0.08, 0.05);                                     // a door
      if (h.y < yF + 0.1) col = vec3(0.04);
    } else if (t == ty) {
      if (d.y > 0.0) {                                 // ceiling with a light panel per room
        col = vec3(0.42);
        if (abs(h.x - (x0 + x1) * 0.5) < 0.3 && fract(-h.z / 1.8 + 0.25) < 0.3) col = mix(col, vec3(5.0, 4.7, 4.2), on);
      } else col = mix(vec3(0.03, 0.04, 0.07), vec3(0.08, 0.06, 0.05), warm);   // carpet
    } else {                                           // side walls, a shelf run on some
      col = wall * 0.7;
      if (rh(i + 17.0) > 0.5 && h.y > yF + 0.9 && h.y < yF + 1.9 && h.z < -1.0) col = mix(vec3(0.05), vec3(0.25, 0.12, 0.08), step(0.5, fract(h.z * 4.0)));
    }
    // a desk row across the room, at 0.75 m
    float yD = yF + 0.75;
    if (d.y < 0.0) {
      float td = (yD - p.y) / d.y;
      vec3 q = p + d * td;
      if (td < t && q.z < -0.9 && q.z > -2.3 && q.x > x0 + 0.15 && q.x < x1 - 0.15) col = vec3(0.26, 0.22, 0.17) * (0.5 + 0.5 * on);
    }
    float back = clamp(-h.z / uDepth, 0.0, 1.0);
    col *= lit * (1.0 - 0.45 * back);
  }
  // blinds hang just behind the glass
  if (vPos.y > uSize.y * 0.5 - blind * uSize.y) col = vec3(0.42, 0.41, 0.38) * (0.8 + 0.2 * step(0.5, fract(vPos.y * 22.0)));
  gl_FragColor = vec4(col * 0.6, 1.0);         // by day a room reads darker than the facade outside
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function interior(w, h, { cell, depth = 4.5, sill = 0.9, seed = 1 }) {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: new THREE.Vector2(w, h) }, uCell: { value: cell }, uDepth: { value: depth }, uSill: { value: sill }, uSeed: { value: seed } },
    vertexShader: INTERIOR_V, fragmentShader: INTERIOR_F,
  });
}

// ---------------------------------------------------------------- textures
function tex(url, { srgb = false, aniso }) {
  return loader.loadAsync(url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/**
 * Upgrade the building's finish. group: the building; M: its materials (academy.js); lite: weak device.
 * Returns { tick } (call each frame).
 */
export function heroFinish({ group, M, renderer, lite }) {
  U.group = group;
  const aniso = lite ? 4 : renderer.capabilities.getMaxAnisotropy();
  const base = lite ? 'assets/hero/lite/' : 'assets/hero/';

  // now: weathering on every outside surface, glass, rooms, sign depth
  weather(M.cladding, 1); weather(M.claddingDeep, 0.7); weather(M.claddingPlain, 0.7);
  weather(M.concrete, 0.8); weather(M.stone, 0.6); weather(M.mullion, 0.5);
  glass(M.glass);
  // the metals: anodised aluminium framing, navy-painted fins and coping, bright fittings
  Object.assign(M.mullion, { metalness: 0.85, roughness: 0.42 }); M.mullion.color.set(0x3a3f48);
  for (const m of [M.claddingDeep, M.claddingPlain]) Object.assign(m, { metalness: 0.45, roughness: 0.5 });
  Object.assign(M.metal, { metalness: 0.9, roughness: 0.32 });
  Object.assign(M.metalDark, { metalness: 0.7, roughness: 0.45 });
  Object.assign(M.hedge, { roughness: 0.95 });

  const rooms = [];
  if (!lite) group.traverse((o) => {
    if (!o.isMesh || (o.material !== M.upperView && o.material !== M.sideView) || !o.geometry.parameters) return;
    const { width: w, height: h } = o.geometry.parameters, upper = o.material === M.upperView;
    o.material = interior(w, h, upper ? { cell: 1.5, depth: 5, sill: 0.95, seed: o.position.x } : { cell: w / 2, depth: 3.6, sill: 0.6, seed: o.position.x + 3 });
    rooms.push(o);
  });

  // the facade logo as built-up letters: the face lit from within, 5 cm returns behind it, standing off the panel
  group.traverse((o) => {
    if (!o.isMesh || o.material !== M.logo || o.userData.heroDone) return;
    o.userData.heroDone = true;
    const face = M.logo;
    Object.assign(face, { transparent: false, alphaTest: 0.5, depthWrite: true, emissiveIntensity: 0.85 });
    face.needsUpdate = true;
    const z0 = o.position.z;
    o.position.z = z0 + 0.06;
    o.castShadow = true;
    const ret = new THREE.MeshStandardMaterial({ map: face.map, color: 0x7d8696, alphaTest: 0.5, metalness: 0.7, roughness: 0.4 });
    for (let k = 1; k <= 6; k++) {
      const layer = new THREE.Mesh(o.geometry, ret);
      layer.position.copy(o.position); layer.position.z = z0 + 0.06 - k * 0.0095;
      layer.rotation.copy(o.rotation); layer.castShadow = k === 6; layer.receiveShadow = true;
      o.parent.add(layer);
    }
  });

  // later: the texture sets (the building wears its old finish until they arrive)
  const P = (n, o = {}) => tex(base + n + '.webp', { aniso, ...o });
  const L = (n, o = {}) => tex('tex/' + n + '.jpg', { aniso, ...o });
  const load = () => Promise.all([
    P('cladding_diff', { srgb: true }), P('cladding_nor'), P('cladding_rough'), P('cladding_ao'),
    P('metal_nor'), P('metal_rough'), P('gravel_diff', { srgb: true }), P('gravel_nor'), P('gravel_rough'),
    L('leafy_grass_nor'), L('brushed_concrete_nor'), L('brushed_concrete_rough'),
  ]).then(([cd, cn, cr, ca, mn, mr, gd, gn, gr, hn, sn, sr]) => {
    Object.assign(M.cladding, { map: cd, normalMap: cn, roughnessMap: cr, aoMap: ca, aoMapIntensity: 1, roughness: 1, metalness: 0.15 });
    M.cladding.color.set(0xffffff); M.cladding.normalScale.set(1, 1);
    for (const m of [M.mullion, M.claddingDeep, M.claddingPlain, M.metal, M.metalDark]) {
      Object.assign(m, { normalMap: mn, roughnessMap: mr, roughness: m.roughness / 0.34 });   // the map averages ~0.34
      m.normalScale.set(0.35, 0.35);
    }
    if (M.roof) { Object.assign(M.roof, { map: gd, normalMap: gn, roughnessMap: gr, roughness: 1 }); M.roof.color.set(0x8a8a8c); M.roof.normalScale.set(1.2, 1.2); }
    const hedge = hn.clone(); hedge.repeat.set(1.5, 1.5);
    Object.assign(M.hedge, { normalMap: hedge }); M.hedge.normalScale.set(2, 2);
    Object.assign(M.stone, { normalMap: sn, roughnessMap: sr, roughness: 1 }); M.stone.color.set(0x4f4c49);
    for (const m of [M.cladding, M.mullion, M.claddingDeep, M.claddingPlain, M.metal, M.metalDark, M.roof, M.hedge, M.stone]) if (m) m.needsUpdate = true;
  }).catch((e) => console.warn('hero textures: keeping the plain finish', e));
  // after the first frames are on screen (the scene renders every frame, so idle time may never come: 1.5 s at most)
  if (window.requestIdleCallback) requestIdleCallback(load, { timeout: 1500 }); else setTimeout(load, 300);

  const o3 = new THREE.Vector3();
  return {
    tick() { U.uHeroOrigin.value.copy(group.getWorldPosition(o3)); },
  };
}
