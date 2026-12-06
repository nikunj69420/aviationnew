// Terrain and grassland for the open ground of the airfield: a large noise-displaced ground that stays flat (with a
// soft falloff) under everything built, a 3-way blended PBR material (green grass, dry grass, soil) with tiling
// broken up, and instanced scatter (grass tufts, dry patches, rocks, tree clusters) that sways in the wind and is
// culled with distance. Every setting lives in TERRAIN_CONFIG; add ?gui to the URL for a lil-gui panel.
//
// Files:
//   textures/grass_green_{diff,nor,rough}.jpg   green short grass   (swap in your own, same names)
//   textures/grass_dry_{diff,nor,rough}.jpg     dry yellow/khaki grass
//   textures/soil_{diff,nor,rough}.jpg          reddish-brown soil  (the current set is a generated placeholder)
//   models/scatter/grass_tuft.glb, dry_grass_patch.glb, rock.glb, tree_cluster.glb   optional: list the ones you
//   add in TERRAIN_CONFIG.scatter.models; anything not listed uses a built-in stand-in (crossed-blade tufts,
//   low-poly rocks, the scene's tree cards), and nothing unlisted is fetched
import * as THREE from 'three';
import { matte } from './gpu.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MOBILE = matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory ?? 8) <= 4;

export const TERRAIN_CONFIG = {
  size: 4000,                 // ground extent (m), centred on the airport
  segments: 384,              // grid resolution (~10 m cells)
  noise: { scale: 1 / 260, octaves: 3, gain: 0.5, lacunarity: 2.1, seed: 11 },
  height: 3.0,                // max height variation (m): gentle bumps, shallow dips, low mounds
  flatten: { pad: 4, falloff: 30 },   // flat margin around each exclusion, then a smooth rise over `falloff` m
  textures: {
    dir: 'textures/',
    green: 'grass_green', dry: 'grass_dry', soil: 'soil',
    scaleNear: 7,             // metres per repeat, first sample
    scaleFar: 41,             // metres per repeat, second sample (mixed in to hide tiling)
    blendScale: 1 / 220,      // patch size of the green / dry / soil mix
    tintGreen: 0x6f9650,      // colour multipliers for each set (the photo sets are pale on their own)
    tintDry: 0x98a06c,        // (dry grass, not straw: the big dry patches read as brown from the opening view)
    tintSoil: 0xc8a48a,
    dryAmount: 0.16,          // 0 = all green, 1 = mostly dry
    soilAmount: 0.05,         // bare soil patches
    soilInDips: 0.35,         // how strongly low ground turns to soil
    soilAtEdges: 0.3,         // soil where the ground meets pavement
  },
  scatter: {
    tufts: MOBILE ? 9000 : 26000,
    dryPatches: MOBILE ? 1200 : 3200,
    rocks: MOBILE ? 400 : 1400,
    treeClusters: MOBILE ? 60 : 180,
    densityScale: 1 / 160,    // size of the dense / sparse areas
    scale: [0.8, 1.3],
    cullDistance: 300,        // tufts and patches fade out beyond this
    clearance: 0.55,          // minimum "away from pavement" factor (0..1) for anything to be placed
    // the models/scatter/*.glb files that exist: 'grass_tuft', 'dry_grass_patch', 'rock', 'tree_cluster'
    // (none yet: the built-in stand-ins are drawn, and the page doesn't ask for files that aren't there)
    models: [],
  },
  wind: { strength: 0.12, speed: 1.6 },
  fog: { near: 700, far: 5600 },     // the colour is matched to the sky by the scene (a little nearer: a soft haze at the horizon)
};

/** shared time uniform for everything that sways (the scene's tree cards use it too) */
export const WIND = { time: { value: 0 }, strength: { value: TERRAIN_CONFIG.wind.strength } };

// ---------------------------------------------------------------- noise (2D gradient noise + fbm)
function makeNoise(seed) {
  const perm = new Uint8Array(512), p = new Uint8Array(256);
  let s = seed * 2654435761 >>> 0;
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h, x, y) => { const a = (h & 7) * Math.PI / 4; return Math.cos(a) * x + Math.sin(a) * y; };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y), xf = x - X, yf = y - Y, xi = X & 255, yi = Y & 255;
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[xi] + yi], ab = perm[perm[xi] + yi + 1], ba = perm[perm[xi + 1] + yi], bb = perm[perm[xi + 1] + yi + 1];
    const l1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
    const l2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
    return (l1 + v * (l2 - l1)) * 1.4; // ~[-1, 1]
  };
}
function fbm(noise, x, y, { octaves, gain, lacunarity }) {
  let a = 1, f = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) { sum += a * noise(x * f, y * f); norm += a; a *= gain; f *= lacunarity; }
  return sum / norm;
}

// ---------------------------------------------------------------- exclusions
/** distance (m) from (x, z) to the nearest exclusion: 0 inside one. Rects { x0, x1, z0, z1 } or polygons { pts }. */
function makeDistance(exclusions) {
  const rects = exclusions.filter((e) => e.pts === undefined), polys = exclusions.filter((e) => e.pts);
  const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  // only distances up to MAX matter (past the flat pad and its falloff the ground is free): each exclusion goes in
  // the 100 m buckets it reaches within MAX, and a point checks only its own bucket (it was every exclusion, for each
  // of the ground's ~150,000 vertices and every scatter try: seconds of the load)
  const MAX = 48, CELL = 100, grid = new Map(), key = (i, j) => i * 65536 + j;
  const addTo = (x0, x1, z0, z1, item) => {
    for (let i = Math.floor((x0 - MAX) / CELL); i <= Math.floor((x1 + MAX) / CELL); i++) for (let j = Math.floor((z0 - MAX) / CELL); j <= Math.floor((z1 + MAX) / CELL); j++) {
      const k = key(i, j); if (!grid.has(k)) grid.set(k, { rects: [], polys: [] }); grid.get(k)[item.pts ? 'polys' : 'rects'].push(item);
    }
  };
  for (const r of rects) addTo(r.x0, r.x1, r.z0, r.z1, r);
  for (const p of polys) { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of p.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } addTo(x0, x1, z0, z1, p); }
  return (x, z) => {
    const b = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!b) return MAX;
    let d = MAX;
    for (const r of b.rects) {
      const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
      d = Math.min(d, Math.hypot(dx, dz));
      if (d === 0) return 0;
    }
    for (const p of b.polys) {
      if (inPoly(x, z, p.pts)) return 0;
      for (let i = 0; i < p.pts.length; i++) d = Math.min(d, segD(x, z, p.pts[i], p.pts[(i + 1) % p.pts.length]));
    }
    return d;
  };
}

// ---------------------------------------------------------------- textures
function loadSet(loader, name, maxAniso) {
  const C = TERRAIN_CONFIG.textures;
  const one = (k, srgb) => { const t = loader.load(`${C.dir}${name}_${k}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { diff: one('diff', true), nor: one('nor'), rough: one('rough') };
}

const GLSL_NOISE = /* glsl */ `
  float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float tNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(tHash(i), tHash(i + vec2(1, 0)), u.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), u.x), u.y); }
  float tFbm(vec2 p) { return tNoise(p) * 0.6 + tNoise(p * 2.3 + 17.0) * 0.3 + tNoise(p * 5.1 + 41.0) * 0.1; }
  // two scales of the same texture, the near one turned by a slowly varying angle and offset: no visible repeat
  vec4 tSample(sampler2D t, vec2 p) {
    float a = tNoise(p * 0.0035) * 6.2832;
    mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec4 c1 = texture2D(t, R * (p / uScaleNear) + tNoise(p * 0.002) * 7.0);
    vec4 c2 = texture2D(t, p / uScaleFar + 0.37);
    return mix(c1, c2, 0.42);
  }`;

function terrainMaterial(loader, maxAniso, mow, active) {
  const C = TERRAIN_CONFIG.textures;
  const G = loadSet(loader, C.green, maxAniso), D = loadSet(loader, C.dry, maxAniso), S = loadSet(loader, C.soil, maxAniso);
  const m = matte(new THREE.MeshStandardMaterial({ map: G.diff, normalMap: G.nor, roughnessMap: G.rough, roughness: 1 }), 0.15);   // (grass and soil: matte, gpu.js)
  const U = {
    tGreen: { value: G.diff }, tDry: { value: D.diff }, tSoil: { value: S.diff },
    nGreen: { value: G.nor }, nDry: { value: D.nor }, nSoil: { value: S.nor },
    rGreen: { value: G.rough }, rDry: { value: D.rough }, rSoil: { value: S.rough },
    uScaleNear: { value: C.scaleNear }, uScaleFar: { value: C.scaleFar }, uBlend: { value: C.blendScale },
    uDry: { value: C.dryAmount }, uSoil: { value: C.soilAmount }, uSoilDips: { value: C.soilInDips }, uSoilEdges: { value: C.soilAtEdges },
    uHeight: { value: TERRAIN_CONFIG.height },
    // mown grass (optional): a box [x0, x1, z0, z1] cut in stripes along x, and a short-cut strip either side of z = rwyZ
    // the airport's own ground: outside it the town's ground and the fields lie 3 cm above this flat skirt, and from
    // afar the two fought for each pixel, a lattice of the skirt's triangles drawn across the fields; not drawn there
    uActive: { value: active ? new THREE.Vector4(active.x0 - 1, active.x1 + 1, active.z0 - 1, active.z1 + 1) : new THREE.Vector4(-1e9, 1e9, -1e9, 1e9) },
    uMow: { value: new THREE.Vector4(...(mow?.box ?? [0, 0, 0, 0])) }, uMowStrip: { value: new THREE.Vector2(mow?.stripZ ?? 0, mow?.stripHalf ?? 0) },
    uTintG: { value: new THREE.Color(C.tintGreen) }, uTintD: { value: new THREE.Color(C.tintDry) }, uTintS: { value: new THREE.Color(C.tintSoil) },
  };
  m.userData.uniforms = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEdge;\nvarying float vEdge;\nvarying vec3 vTW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aEdge;\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tGreen, tDry, tSoil, nGreen, nDry, nSoil, rGreen, rDry, rSoil;
        uniform float uScaleNear, uScaleFar, uBlend, uDry, uSoil, uSoilDips, uSoilEdges, uHeight;
        uniform vec3 uTintG, uTintD, uTintS;
        uniform vec4 uMow, uActive; uniform vec2 uMowStrip;
        varying float vEdge; varying vec3 vTW;
        ${GLSL_NOISE}
        vec3 tW; // weights: green, dry, soil
        void tWeights() {
          vec2 p = vTW.xz;
          float n = tFbm(p * uBlend);
          float dry = smoothstep(0.62 - uDry * 0.5, 0.82 - uDry * 0.4, n);
          float soil = smoothstep(1.0 - uSoil, 1.08 - uSoil * 0.7, tFbm(p * uBlend * 1.7 + 9.0));
          soil = max(soil, smoothstep(-0.15, -0.7, vTW.y / max(uHeight, 0.01)) * uSoilDips);   // low dips
          soil = max(soil, vEdge * uSoilEdges * (0.6 + 0.4 * tNoise(p * 0.08)));           // worn edges by the pavement
          soil = clamp(soil, 0.0, 1.0);
          tW = vec3((1.0 - dry) * (1.0 - soil), dry * (1.0 - soil), soil);
        }`)
      .replace('#include <map_fragment>', `if (vTW.x < uActive.x || vTW.x > uActive.y || vTW.z < uActive.z || vTW.z > uActive.w) discard;
        tWeights();
        vec3 tCol = tSample(tGreen, vTW.xz).rgb * uTintG * tW.x + tSample(tDry, vTW.xz).rgb * uTintD * tW.y + tSample(tSoil, vTW.xz).rgb * uTintS * tW.z;
        {
          // the mowers' passes: soft light and dark bands along the runway, fading out where they'd shimmer
          vec2 mp = vTW.xz;
          float inMow = smoothstep(0.0, 30.0, min(min(mp.x - uMow.x, uMow.y - mp.x), min(mp.y - uMow.z, uMow.w - mp.y)));
          float wav = mp.y + tNoise(mp * 0.004) * 6.0;
          float band = smoothstep(-0.3, 0.3, sin(wav * 3.14159 / 8.5)) * 2.0 - 1.0;
          band *= 1.0 - smoothstep(0.12, 0.5, fwidth(wav) / 8.5);
          float grassy = tW.x + tW.y * 0.6;
          tCol *= 1.0 + band * inMow * grassy * vec3(0.1, 0.095, 0.04);
          // the runway strip: kept short, so a little paler and more even, with fewer dry patches
          float strip = inMow * (1.0 - smoothstep(uMowStrip.y - 12.0, uMowStrip.y, abs(mp.y - uMowStrip.x)));
          tCol = mix(tCol, tSample(tGreen, mp * 0.6).rgb * uTintG * vec3(1.08, 1.1, 1.0), strip * 0.45 * (1.0 - tW.z));
          // longer grass away from the strip: darker clumps
          tCol *= 1.0 - (1.0 - strip) * inMow * 0.09 * smoothstep(0.45, 0.8, tNoise(mp * 0.06));
        }
        diffuseColor *= vec4(tCol, 1.0);`)
      // the ground is a few centimetres under every runway, taxiway, apron and road laid on it: from afar the two fought
      // for each pixel and the ground's triangles showed through as a lattice. Pushed back by 0.15% of its distance
      // (in the log depth buffer: a constant offset), it always loses to anything laid on it, and nothing else moves.
      .replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
        #if defined( USE_LOGDEPTHBUF )
          gl_FragDepth = min(gl_FragDepth + log2(1.0015) * logDepthBufFC * 0.5, 1.0);
        #endif`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * (tSample(rGreen, vTW.xz).g * tW.x + tSample(rDry, vTW.xz).g * tW.y + tSample(rSoil, vTW.xz).g * tW.z);`)
      .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
        'vec3 mapN = (tSample(nGreen, vTW.xz).xyz * tW.x + tSample(nDry, vTW.xz).xyz * tW.y + tSample(nSoil, vTW.xz).xyz * tW.z) * 2.0 - 1.0;');
  };
  m.customProgramCacheKey = () => 'terrain-blend-2';
  return m;
}

// ---------------------------------------------------------------- scatter stand-ins
function bladeTexture(base, tip) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 46; i++) {
    const x = 6 + Math.random() * 116, h = 60 + Math.random() * 66, lean = (Math.random() - 0.5) * 30, w = 2 + Math.random() * 3;
    const gr = g.createLinearGradient(0, 128, 0, 128 - h); gr.addColorStop(0, base); gr.addColorStop(1, tip);
    g.fillStyle = gr; g.beginPath(); g.moveTo(x - w, 128); g.quadraticCurveTo(x + lean * 0.4, 128 - h * 0.6, x + lean, 128 - h); g.lineTo(x + w, 128); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** three crossed quads, base on y = 0 */
function crossedQuads(w, h) {
  const parts = [0, 1, 2].map((k) => new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0).rotateY(k * Math.PI / 3));
  return mergeGeometries(parts);
}
function rockGeometry() {
  const g = new THREE.IcosahedronGeometry(0.5, 1), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 0.75 + Math.sin(v.x * 7.1) * 0.12 + Math.cos(v.z * 5.3 + v.y * 3.7) * 0.14; v.multiplyScalar(k); v.y *= 0.62; p.setXYZ(i, v.x, v.y, v.z); }
  g.translate(0, 0.12, 0); g.computeVertexNormals();
  return g;
}
/** a material that sways with the wind (stronger toward the top) and fades out past `cull` metres */
function swayMaterial(base, { height, sway, cull }) {
  base.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = WIND.time; sh.uniforms.uWind = WIND.strength;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uWind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = (modelMatrix * instanceMatrix[3]).xyz;
          float k = clamp(position.y / ${height.toFixed(2)}, 0.0, 1.0); k *= k;
          float ph = ip.x * 0.13 + ip.z * 0.17;
          transformed.x += sin(uTime * 1.7 + ph) * uWind * ${sway.toFixed(2)} * k;
          transformed.z += cos(uTime * 1.3 + ph * 1.3) * uWind * ${(sway * 0.6).toFixed(2)} * k;
          ${cull ? `float d = distance(cameraPosition, ip); transformed *= 1.0 - smoothstep(${(cull * 0.8).toFixed(1)}, ${cull.toFixed(1)}, d);` : ''}
        }`);
  };
  base.customProgramCacheKey = () => `sway-${height}-${sway}-${cull}`;
  return base;
}
async function tryGLB(loader, url) {
  try { const g = await loader.loadAsync(url); let geo = null, mat = null; const geos = [];
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (o.isMesh) { geos.push(o.geometry.clone().applyMatrix4(o.matrixWorld)); mat ??= o.material; } });
    if (!geos.length) return null;
    geo = geos.length > 1 ? mergeGeometries(geos.map((q) => q.index ? q.toNonIndexed() : q)) : geos[0];
    geo.computeBoundingBox(); geo.translate(0, -geo.boundingBox.min.y, 0);
    return { geo, mat };
  } catch { return null; }
}

// ---------------------------------------------------------------- the terrain
/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {THREE.TextureLoader} o.texLoader
 * @param {GLTFLoader} o.gltfLoader
 * @param {number} o.maxAniso
 * @param {Array} o.exclusions  rects { x0, x1, z0, z1 } / polygons { pts: [[x, z]...] } kept flat (pavement, buildings)
 * @param {object} o.active     the rect where the ground may roll; outside it the terrain stays flat and low
 * @param {Function} o.addTree  (x, z) => void: plants one of the scene's tree cards (for the tree clusters)
 */
export async function createTerrain(o) {
  const C = TERRAIN_CONFIG;
  const state = { group: new THREE.Group(), heightAt: () => 0, clearAt: () => 0 };
  o.scene.add(state.group);
  // (the four scatter models fetched together, not one after another)
  const [tuft, dry, rock, tree] = await Promise.all(['grass_tuft', 'dry_grass_patch', 'rock', 'tree_cluster']
    .map((n) => (C.scatter.models.includes(n) ? tryGLB(o.gltfLoader, `models/scatter/${n}.glb`) : null)));
  const glbs = { tuft, dry, rock, tree };
  const mat = terrainMaterial(o.texLoader, o.maxAniso, o.mow, o.active);

  function build(now = false) {
    state.group.clear();
    const noise = makeNoise(C.noise.seed), dist = makeDistance(o.exclusions), A = o.active;
    const flat = (x, z) => {
      if (x < A.x0 || x > A.x1 || z < A.z0 || z > A.z1) return 0;
      const d = Math.min(dist(x, z), x - A.x0, A.x1 - x, z - A.z0, A.z1 - z);
      const t = Math.max(0, Math.min(1, (d - C.flatten.pad) / C.flatten.falloff));
      return t * t * (3 - 2 * t);
    };
    // gentle rolling ground: fbm plus a few low mounds; flattened to just under the pavement under exclusions
    const raw = (x, z) => fbm(noise, x * C.noise.scale, z * C.noise.scale, C.noise) * 0.8 + Math.max(0, noise(x * C.noise.scale * 0.37 + 50, z * C.noise.scale * 0.37) - 0.35) * 0.9;
    state.heightAt = (x, z) => { const m = flat(x, z); return m > 0 ? raw(x, z) * C.height * m - 0.02 * (1 - m) : -0.02; };
    state.clearAt = flat;

    const S = C.size, N = C.segments;
    const g = new THREE.PlaneGeometry(S, S, N, N).rotateX(-Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv, edge = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), m = flat(x, z);
      p.setY(i, state.heightAt(x, z));
      uv.setXY(i, x, -z);                              // world metres: the shader samples by world position anyway
      edge[i] = m > 0 && m < 1 ? 1 - m : 0;
    }
    g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, mat);
    ground.receiveShadow = true; ground.castShadow = false;   // (3 m mounds: their shadows never showed, and the shadow pass drew all 295k triangles)
    state.group.add(ground);

    // ---- scatter
    const rnd = (() => { let a = C.noise.seed * 977; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    // the grass, dry patches, rocks and tree clusters: close-up detail, so the caller may place them later (main.js
    // does, during the camera's descent: tens of thousands of placements, each sampling the ground several times)
    const scatter = () => {
    const SC = C.scatter, up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), mtx = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    const normalAt = (x, z) => nrm.set(state.heightAt(x - 1, z) - state.heightAt(x + 1, z), 2, state.heightAt(x, z - 1) - state.heightAt(x, z + 1)).normalize();
    const dens = (x, z) => 0.5 + 0.5 * noise(x * SC.densityScale + 200, z * SC.densityScale - 80);
    const spots = (n, { tilt = 0.5, minDens = 0.35 } = {}) => {
      const out = [];
      for (let tries = 0; out.length < n && tries < n * 12; tries++) {
        const x = A.x0 + rnd() * (A.x1 - A.x0), z = A.z0 + rnd() * (A.z1 - A.z0);
        if (flat(x, z) < SC.clearance) continue;                  // never on pavement, roads or buildings
        if (rnd() > Math.max(0, (dens(x, z) - minDens) / (1 - minDens))) continue;
        const s = SC.scale[0] + rnd() * (SC.scale[1] - SC.scale[0]);
        q.setFromUnitVectors(up, normalAt(x, z)).slerp(new THREE.Quaternion(), 1 - tilt);
        qy.setFromAxisAngle(up, rnd() * Math.PI * 2);
        mtx.compose(pos.set(x, state.heightAt(x, z) - 0.03, z), q.clone().multiply(qy), scl.set(s, s, s));
        out.push(mtx.clone());
      }
      return out;
    };
    const instanced = (geo, material, list, { shadows = false, tint = null } = {}) => {
      if (!list.length) return null;
      const m = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach((x, i) => m.setMatrixAt(i, x));
      if (tint) { const c = new THREE.Color(); list.forEach((_x, i) => m.setColorAt(i, c.setRGB(...tint()))); }
      m.castShadow = shadows; m.receiveShadow = true; m.frustumCulled = false;
      state.group.add(m);
      return m;
    };
    const cull = SC.cullDistance;
    const tuftMat = glbs.tuft?.mat ?? new THREE.MeshStandardMaterial({ map: bladeTexture('#3d5a22', '#8fae52'), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
    instanced(glbs.tuft?.geo ?? crossedQuads(0.7, 0.55), swayMaterial(tuftMat, { height: 0.6, sway: 1.0, cull }), spots(SC.tufts, { tilt: 0.7 }),
      { tint: () => [0.85 + rnd() * 0.25, 0.9 + rnd() * 0.2, 0.75 + rnd() * 0.2] });
    const dryMat = glbs.dry?.mat ?? new THREE.MeshStandardMaterial({ map: bladeTexture('#7a6a3a', '#cdb878'), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
    instanced(glbs.dry?.geo ?? crossedQuads(1.5, 0.45), swayMaterial(dryMat, { height: 0.45, sway: 0.7, cull }), spots(SC.dryPatches, { tilt: 0.7, minDens: 0.2 }),
      { tint: () => [0.9 + rnd() * 0.2, 0.88 + rnd() * 0.2, 0.8 + rnd() * 0.2] });
    const rockMat = glbs.rock?.mat ?? new THREE.MeshStandardMaterial({ color: 0x8b8178, roughness: 0.95, flatShading: true });
    instanced(glbs.rock?.geo ?? rockGeometry(), rockMat, spots(SC.rocks, { tilt: 1, minDens: 0.5 }), { shadows: true, tint: () => { const k = 0.75 + rnd() * 0.35; return [k, k * 0.95, k * 0.9]; } });
    // tree clusters: a GLB if supplied, otherwise 3-6 of the scene's tree cards around each spot
    const clusters = spots(SC.treeClusters, { tilt: 0, minDens: 0.55 });
    if (glbs.tree) instanced(glbs.tree.geo, swayMaterial(glbs.tree.mat, { height: 10, sway: 0.35, cull: 0 }), clusters, { shadows: true });
    else for (const c of clusters) {
      pos.setFromMatrixPosition(c);
      const k = 3 + ((rnd() * 4) | 0);
      for (let i = 0; i < k; i++) { const x = pos.x + (rnd() - 0.5) * 22, z = pos.z + (rnd() - 0.5) * 22; if (flat(x, z) > SC.clearance) o.addTree?.(x, z); }
    }
    o.afterScatter?.();
    };
    if (o.defer && !now) o.defer(scatter); else scatter();
  }
  build();
  state.rebuild = () => build(true);
  state.update = (t) => { WIND.time.value = t * C.wind.speed; WIND.strength.value = C.wind.strength; };
  state.material = mat;
  return state;
}

/** an optional lil-gui panel (?gui in the URL): tweak, then "Rebuild" regenerates the ground and the scatter */
export async function terrainGUI(terrain, scene) {
  const { default: GUI } = await import('https://cdn.jsdelivr.net/npm/lil-gui@0.19.2/+esm');
  const C = TERRAIN_CONFIG, U = terrain.material.userData.uniforms, gui = new GUI({ title: 'Terrain' });
  const f1 = gui.addFolder('Shape (rebuild)');
  f1.add(C, 'height', 0, 8, 0.1); f1.add(C.noise, 'scale', 1 / 800, 1 / 60, 0.0001); f1.add(C.noise, 'octaves', 1, 5, 1); f1.add(C.noise, 'seed', 1, 99, 1);
  f1.add(C.flatten, 'falloff', 2, 80, 1);
  const f2 = gui.addFolder('Textures (live)');
  for (const [k, u, lo, hi] of [['scaleNear', 'uScaleNear', 1, 30], ['scaleFar', 'uScaleFar', 10, 120], ['dryAmount', 'uDry', 0, 1], ['soilAmount', 'uSoil', 0, 1], ['soilInDips', 'uSoilDips', 0, 1], ['soilAtEdges', 'uSoilEdges', 0, 1]])
    f2.add(C.textures, k, lo, hi).onChange((v) => { U[u].value = v; });
  const f3 = gui.addFolder('Scatter (rebuild)');
  for (const k of ['tufts', 'dryPatches', 'rocks', 'treeClusters']) f3.add(C.scatter, k, 0, 60000, 100);
  f3.add(C.scatter, 'cullDistance', 50, 1000, 10);
  const f4 = gui.addFolder('Wind & fog (live)');
  f4.add(C.wind, 'strength', 0, 0.5, 0.01); f4.add(C.wind, 'speed', 0, 5, 0.1);
  f4.add(C.fog, 'near', 0, 3000, 10).onChange((v) => { scene.fog.near = v; });
  f4.add(C.fog, 'far', 500, 12000, 10).onChange((v) => { scene.fog.far = v; });
  gui.add({ rebuild: () => terrain.rebuild() }, 'rebuild').name('Rebuild terrain');
  return gui;
}
