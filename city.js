// The city around the airport, made only of the supplied building models.
//
// Each model is photographed at load time from its four sides and from above (orthographic, cut out against a clear
// background) and those five pictures are wrapped onto a block the size of the real building: a "box impostor".
// That keeps the models' own facades, sharp, at 12 triangles a building, so the city can be dense.
//
// Streets follow a near-regular grid (barely warped) plus a few diagonal avenues, buildings squared to it. Every
// block is used: mostly buildings packed to the street, some parks, football grounds and lakes.
import * as THREE from 'three';
import { matte } from './gpu.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { townAt, TOWN_BOUNDS } from './town.js';
import { facadeFinish } from './facade.js';
import { BitmapTextureLoader } from './bitmaps.js';
import { LOW_MEM } from './tier.js';

// ?town=old: the roofs as they were (only water tanks); by default every roof has what Indian roofs have (roofKit)
const TOWN_NEW = new URLSearchParams(location.search).get('town') !== 'old';

export const CITY_CONFIG = {
  block: 130,            // street spacing (m) before warping
  street: 10,            // street width
  warp: [12, 4],         // amplitude of the large and small street meanders (m): small, so the town reads as a
                         // street grid, its blocks squared off (it was [44, 15]: winding streets, buildings at every angle)
  lanes: 0.3,            // share of street segments that are narrow concrete lanes (galis) instead of streets
  streetParking: 0.32,   // chance of a car parked at each 6 m of street kerb
  warehouses: 0.07,      // share of plots that are sheds (more along the industrial edge by the airport)
  extent: { ...TOWN_BOUNDS },   // a mid-sized town round the airport (town.js), thinning out into country
  plots: 4,              // building plots per block side (4 x 4 = 16 a block)
  footballFields: 0.03,  // share of blocks
  lakes: 0.02,
  parks: 0.05,
  bakeSize: 768,         // impostor texture width (px)
  nearRadius: 140,       // within this of the camera's path a building is its real model, not its impostor (m)
  nearMax: 28,           // at most this many of one model,
  realMax: LOW_MEM ? 20 : 34,   // and of all of them, the nearest this many (the models are 50k to 180k triangles
                         // each; 34: with the roadside rows packed, 20 left boxes the camera passes close by)
};

/** Photograph a fitted model (base on y = 0, centred) from +x, -x, +y, +z, -z into five textures. */
/** a facade's average colour (over the model's own, opaque pixels on two of its sides), for the solid core inside an
 *  impostor's box: from the render targets of a live bake, or from the photographs loaded from impostors/ */
const AVG_SCENE = new THREE.Scene(), AVG_CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
const AVG_QUAD = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ toneMapped: false }));
AVG_QUAD.position.z = -1; AVG_SCENE.add(AVG_QUAD);
function facadeAverage(renderer, faces) {
  const sum = [0, 0, 0]; let n = 0;
  const add = (buf) => { for (let i = 0; i < buf.length; i += 4 * 7) if (buf[i + 3] > 128) { sum[0] += buf[i]; sum[1] += buf[i + 1]; sum[2] += buf[i + 2]; n++; } };
  for (const f of ['pz', 'px']) {
    const t = faces[f]; if (!t) continue;
    const rt = t.userData?.rt;
    if (rt) { const buf = new Uint8Array(rt.width * rt.height * 4); renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf); add(buf); continue; }
    // a photograph loaded from impostors/ (compressed on the GPU: drawn into a small target and read back)
    const rt2 = new THREE.WebGLRenderTarget(64, 64); rt2.texture.colorSpace = THREE.SRGBColorSpace;
    AVG_QUAD.material.map = t; AVG_QUAD.material.needsUpdate = true;
    const prev = renderer.getRenderTarget(), pc = renderer.getClearColor(new THREE.Color()), pa = renderer.getClearAlpha(), tm = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(rt2); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(AVG_SCENE, AVG_CAM);
    const buf = new Uint8Array(64 * 64 * 4); renderer.readRenderTargetPixels(rt2, 0, 0, 64, 64, buf); add(buf);
    renderer.setRenderTarget(prev); renderer.setClearColor(pc, pa); renderer.toneMapping = tm;
    rt2.dispose();
  }
  return n ? new THREE.Color().setRGB(sum[0] / n / 255, sum[1] / n / 255, sum[2] / n / 255, THREE.SRGBColorSpace) : new THREE.Color(0.55, 0.52, 0.48);
}

function bakeBox(renderer, model, env, S = CITY_CONFIG.bakeSize) {
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  // photographed unlit: the pictures hold the model's own colours (albedo) and the scene's sun and sky light the
  // impostor like everything else (lit photos, lit again, came out washed-out, the roofs blown to white)
  const sc = new THREE.Scene();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const basic = (m) => new THREE.MeshBasicMaterial({ map: m.map ?? null, color: m.color ?? 0xffffff, vertexColors: !!m.vertexColors, transparent: !!m.transparent, opacity: m.opacity ?? 1, alphaTest: m.alphaTest ?? 0, side: m.side ?? THREE.FrontSide });
    o.material = Array.isArray(o.material) ? o.material.map(basic) : basic(o.material);
  });
  sc.add(model);
  const faces = {};
  const shoot = (name, dir, up, wPx, hPx, halfW, halfH) => {
    const cam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 2000);
    cam.position.copy(c).addScaledVector(dir, 500); cam.up.copy(up); cam.lookAt(c);
    // (no MSAA: a multisampled target's mip levels stay empty, and from afar the cut-out would discard everything)
    const rt = new THREE.WebGLRenderTarget(wPx, hPx);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    rt.texture.generateMipmaps = true; rt.texture.minFilter = THREE.LinearMipmapLinearFilter; rt.texture.anisotropy = 4;
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam);
    faces[name] = rt.texture; rt.texture.userData.rt = rt;
  };
  const px = (w, h) => [S, THREE.MathUtils.clamp(Math.round(S * h / Math.max(w, 1)), 64, 1024)];
  shoot('px', new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), ...px(size.z, size.y), size.z / 2, size.y / 2);
  shoot('nx', new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), ...px(size.z, size.y), size.z / 2, size.y / 2);
  shoot('pz', new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), ...px(size.x, size.y), size.x / 2, size.y / 2);
  shoot('nz', new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), ...px(size.x, size.y), size.x / 2, size.y / 2);
  shoot('py', new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), S, THREE.MathUtils.clamp(Math.round(S * size.z / size.x), 64, 1024), size.x / 2, size.z / 2);
  sc.remove(model);
  return { size, faces, avg: facadeAverage(renderer, faces) };
}

// ---- photographed surfaces for the plain boxes (sheds, shop rows, compound walls, plots): CC0 materials from
// ambientCG (tex/acg_*, see tex/CREDITS.md), mapped in metres along each face of the box, so a long shed and a short
// one show the same size of rib or plaster grain whatever the instance's scale
const photoLoader = new BitmapTextureLoader(), PHOTO = {};
function photoSet(name) {
  if (PHOTO[name]) return PHOTO[name];
  const ld = (suf, srgb) => { const t = photoLoader.load(`tex/${name}_${suf}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return (PHOTO[name] = { map: ld('diff', true), normalMap: ld('nor'), roughnessMap: ld('rough') });
}
/** a photo material for (instanced) boxes: UVs are the box's own coordinates in metres (scaled by the instance),
 *  taken across each face by its normal, divided by `tile` (metres per repeat); `turn` swaps the image's axes (to stand
 *  the corrugated steel's ribs upright); instance colours still tint it */
function boxPhoto(name, tile, { turn = false, color = 0xffffff, roughness = 1, metalness = 0, normalScale = 1, side = THREE.FrontSide, untinted = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ ...photoSet(name), color, roughness, metalness, side, normalScale: new THREE.Vector2(normalScale, normalScale) });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      {
        vec3 bsc = vec3(1.0);
        #ifdef USE_INSTANCING
          bsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        vec3 lp = position * bsc, an = abs(normal);
        vec2 fuv = (an.x > max(an.y, an.z) ? lp.zy : an.z > an.y ? lp.xy : lp.xz) / ${tile.toFixed(2)};
        ${turn ? 'fuv = fuv.yx;' : ''}
        vMapUv = fuv; vNormalMapUv = fuv; vRoughnessMapUv = fuv;
      }`);
    // (untinted: a face that shouldn't take the instance's colour, e.g. a shop row's roof under its painted walls)
    if (untinted) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '');
  };
  m.customProgramCacheKey = () => `boxphoto-${name}-${tile}-${turn}-${untinted}`;
  return m;
}

/** ?bake=impostors: send every impostor's photographs to tools/bake_receiver.py, which saves them in impostors/ (WebP,
 *  rows flipped so that a TextureLoader's flipY lays them as the render target had them) with a manifest of sizes */
async function exportImpostors(renderer, bake) {
  const post = (name, body) => fetch(`http://127.0.0.1:5199/impostor/${name}`, { method: 'POST', body });
  // (only the types that have no photographs yet, added to the manifest; ?bake=impostors&all photographs every type
  // again. The ones already there keep their files, and their KTX2 copies stay right.)
  const all = new URLSearchParams(location.search).has('all');
  const old = all ? null : await fetch('impostors/manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const manifest = { v: Date.now() % 1e7, types: { ...(old?.types ?? {}) } };
  let n = 0;
  for (const [t, b] of Object.entries(bake)) {
    if (old?.types?.[t]) continue;
    manifest.types[t] = { size: [+b.size.x.toFixed(3), +b.size.y.toFixed(3), +b.size.z.toFixed(3)], faces: {} };
    for (const [f, tex] of Object.entries(b.faces)) {
      const rt = tex.userData.rt, w = rt.width, h = rt.height, px = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const id = c.getContext('2d').createImageData(w, h);
      for (let y = 0; y < h; y++) id.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      c.getContext('2d').putImageData(id, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.9));
      const file = `${t}_${f}.webp`;
      await post(file, blob);
      manifest.types[t].faces[f] = file;
      n++;
    }
  }
  await post('manifest.json', JSON.stringify(manifest));
  return n + 1;
}

/** Any boxy model (fitted, base on y = 0) as a 12-triangle box with its sides photographed onto it, for things that
 *  are many and seen from afar (shipping containers): { geometry, materials } for an InstancedMesh. */
export function boxImpostor(renderer, model, env, S = 256) {
  const b = bakeBox(renderer, model, env, S);
  renderer.setRenderTarget(null);
  const m = (t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.25 });
  const top = m(b.faces.py);
  return { geometry: new THREE.BoxGeometry(b.size.x, b.size.y, b.size.z).translate(0, b.size.y / 2, 0), materials: [m(b.faces.px), m(b.faces.nx), top, top, m(b.faces.pz), m(b.faces.nz)] };
}

/**
 * @param {object} o  { scene, renderer, models, fit, rnd, roadStrip, curveLine, line3, tree, P, roadMat, groundMat,
 *                     inAirport(x, z), keepOut(x, z), map, inMap(x, z) }
 * map (optional): real streets, footprints and areas (data/city_map.json, from OpenStreetMap); where inMap(x, z)
 * says so, the city follows them instead of the generated lattice (see "the real map" below).
 */
export function buildCity(o) { const g = citySteps(o); for (;;) { const r = g.next(); if (r.done) return r.value; } }
/** The same, a piece at a time: a generator that yields every few milliseconds of work, so the page can go on drawing
 *  while the city is built behind it (main.js inSlices) */
export function* citySteps(o) {
  const C = CITY_CONFIG, { rnd } = o;
  const t0 = performance.now();
  const mark = (l) => { if (/[?&]debug/.test(location.search)) (window.__loadLog ||= []).push(`  city ${l} +${Math.round(performance.now() - t0)}ms`); };
  // ---- box impostors, one per model, at real heights
  // [model, real height m, how common]: the walk-ups and mid-rise blocks fill the city, towers are rare
  // (building5, the Kerala-style office with tiered green roofs, is left out: it reads as a pagoda in a Delhi town)
  const TYPES = [['building10', 18, 16], ['building12', 34, 8], ['building11', 80, 2], ['building1', 24, 22], ['building4', 22, 15], ['building9', 22, 14], ['building3', 18, 7],
    ['building6', 32, 6], ['building2', 42, 6], ['building7', 70, 3], ['building8', 62, 3],
    // added 28 Nov (photo-textured): an office block, a tall brick block, three rare towers, a brick walk-up, three low
    // concrete blocks, a brick house and a weathered one
    ['building13', 40, 4], ['building14', 45, 3], ['building15', 70, 1], ['building16', 85, 1], ['building23', 80, 1], ['building17', 22, 6],
    ['building18', 9, 6], ['building19', 9, 6], ['building20', 9, 6], ['building21', 14, 4], ['building22', 10, 3],
    // added 1 Dec (Sand3D): an apartment block, an office block, a hotel, a walk-up, a balcony block, flats on stilts,
    // two three-storey blocks
    ['building24', 20, 6], ['building25', 13, 5], ['building26', 21, 4], ['building27', 16, 8], ['building28', 19, 5],
    ['building29', 18, 6], ['building30', 11, 7], ['building31', 11, 5]];
  // every model that has an impostor: the town's types, the neighbourhood block, and the roadside hotels (o.hero)
  const IMP_TYPES = [...TYPES, ['locality', 48], ['hotel', 45], ['hotel2', 30], ['hotel3', 28]];
  const HEIGHT = Object.fromEntries(IMP_TYPES.map(([n, h]) => [n, h]));
  // the photographs come from impostors/ (made once with ?bake=impostors), so the models themselves aren't needed to
  // build the town and load after the hand-over; any type without a file (or ?bake=impostors) is photographed now
  const bake = {};
  for (const [name] of IMP_TYPES) if (o.impostors?.[name]) bake[name] = o.impostors[name];
  const live = IMP_TYPES.filter(([n]) => !bake[n] && o.models[n]);
  if (live.length) {
    const prevRT = o.renderer.getRenderTarget(), prevCol = o.renderer.getClearColor(new THREE.Color()), prevA = o.renderer.getClearAlpha(), prevTM = o.renderer.toneMapping;
    o.renderer.toneMapping = THREE.NoToneMapping;
    for (const [name, h] of live) bake[name] = bakeBox(o.renderer, o.fit(o.models[name].scene, 'y', h), o.scene.environment);
    o.renderer.setRenderTarget(prevRT); o.renderer.setClearColor(prevCol, prevA); o.renderer.toneMapping = prevTM;
    if (o.exportImpostors) exportImpostors(o.renderer, bake).then((n) => console.info('impostors exported:', n, 'files'), (e) => console.warn('impostor export failed', e));
  }
  // (a type with neither a photograph nor its model can't be built: leave it out of the mix)
  // (o.types: only these models build the town, main.js)
  for (let i = TYPES.length - 1; i >= 0; i--) if (!bake[TYPES[i][0]] || (o.types && !o.types.includes(TYPES[i][0]))) TYPES.splice(i, 1);
  const roofDark = new THREE.MeshStandardMaterial({ color: 0x3a3836 });
  // walls: glass that reflects, duller paint, rain streaks, grime at the foot (facade.js); roofs: sun-greyed and dusty
  // the walls and roof are one-sided (seen double-sided, a gap in a photo showed the inside of the box's far walls: the
  // buildings looked hollow), and inside each box stands a solid core in the facade's own average colour, so through any
  // gap in a photo (an arch, the space beside a narrower upper floor) you see the building's mass
  const matsOf = (b) => {
    const m = (t) => facadeFinish(new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, roughness: 0.85, side: THREE.FrontSide }), { impostor: true });
    const roof = new THREE.MeshStandardMaterial({ map: b.faces.py, alphaTest: 0.45, roughness: 0.95, color: 0x9d9a94, side: THREE.FrontSide, envMapIntensity: 0.4 });
    b.avg ??= facadeAverage(o.renderer, b.faces);
    const core = new THREE.MeshStandardMaterial({ color: b.avg.clone().multiplyScalar(0.9), roughness: 0.92, envMapIntensity: 0.5 });
    // (where a photo leaves a gap, the core showed as a flat slab of colour: it has storeys and windows now, so the
    // gap reads as more building, solid: a slab line every 3.2 m, a window every 3.4 m, a darker shopfront at street level)
    core.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCoreP; varying vec3 vCoreN;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 bsc = vec3(1.0);
          #ifdef USE_INSTANCING
            bsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          #endif
          vCoreP = position * bsc; vCoreN = normal;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCoreP; varying vec3 vCoreN;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 an = abs(vCoreN);
          if (an.y < 0.5) {
            float u = an.x > an.z ? vCoreP.z : vCoreP.x, fl = fract(vCoreP.y / 3.2), cl = fract(u / 3.4);
            vec2 cellId = floor(vec2(u / 3.4, vCoreP.y / 3.2));
            float lit = fract(sin(dot(cellId, vec2(12.9898, 78.233))) * 43758.5453);
            float win = step(0.32, fl) * step(fl, 0.78) * step(0.24, cl) * step(cl, 0.76) * step(3.2, vCoreP.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.16, 0.2) * (0.75 + 0.5 * lit), win);
            diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - step(0.07, fl));                       // the floor slabs
            diffuseColor.rgb *= vCoreP.y < 3.2 ? 0.72 : 1.0;                                   // the shopfronts
          }`);
    };
    core.customProgramCacheKey = () => 'impostor-core-1';
    return [m(b.faces.px), m(b.faces.nx), roof, roofDark, m(b.faces.pz), m(b.faces.nz), core];  // BoxGeometry face order, then the core
  };
  /** the impostor's box (six faces, each its own material) with the solid core inside it (material 6) */
  const impostorBox = (b) => {
    const outer = new THREE.BoxGeometry(b.size.x, b.size.y, b.size.z).translate(0, b.size.y / 2, 0);
    // (just inside the walls: set deeper, a gap in a photo read as a hole down into the building)
    const inner = new THREE.BoxGeometry(b.size.x * 0.975, b.size.y * 0.99, b.size.z * 0.975).translate(0, b.size.y * 0.495, 0);
    for (const g of [outer, inner]) { const ps = g.attributes.position, aH = new Float32Array(ps.count); for (let i = 0; i < ps.count; i++) aH[i] = ps.getY(i) / b.size.y; g.setAttribute('aH', new THREE.BufferAttribute(aH, 1)); }
    const g = mergeGeometries([outer, inner], false);
    g.clearGroups();
    for (let i = 0; i < 6; i++) g.addGroup(i * 6, 6, i);
    g.addGroup(36, 36, 6);
    return g;
  };

  // ---- the street network: a strongly warped lattice in which a share of the segments are narrow lanes (galis), so
  //      blocks come in irregular sizes with T-junctions and lanes that peter out, plus curved ring roads and avenues
  const W = (x, z) => [C.warp[0] * Math.sin(z / 380 + x / 1100) + C.warp[1] * Math.sin(z / 110 + x / 260 + 1.3),
    C.warp[0] * Math.sin(x / 420 - z / 1300 + 0.7) + C.warp[1] * Math.sin(x / 95 - z / 300 + 2.1)];
  const warp = (x, z) => { const [dx, dz] = W(x, z); return [x + dx, z + dz]; };
  const E = C.extent, B = C.block;
  const blocked = (x, z, r = 0) => o.inAirport(x, z) || o.keepOut(x, z, r);
  const runs = (pts) => {    // split a polyline wherever it enters the airport or a kept-out area
    const out = []; let cur = [];
    for (const p of pts) { if (blocked(p[0], p[1])) { if (cur.length > 1) out.push(cur); cur = []; } else cur.push(p); }
    if (cur.length > 1) out.push(cur);
    return out;
  };
  // arterials: three straight avenues and two curved ring roads round the airport's landside
  const arterials = [[-2900, 2600, 2700, 300], [-2800, -900, 900, -2400], [600, 2700, 2900, 900]].map(([ax, az, bx, bz]) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 20); return Array.from({ length: n + 1 }, (_, i) => [ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
  });
  for (const [r, a0, a1] of [[1450, 0.15, Math.PI - 0.15], [2250, -0.35, Math.PI + 0.35]]) {
    const pts = []; for (let a = a0; a <= a1; a += 20 / r) pts.push([Math.cos(a) * r * 1.15, 300 + Math.sin(a) * r * 0.85 + 60 * Math.sin(a * 5)]);
    arterials.push(pts);
  }
  const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const nearAvenue = (x, z, r) => arterials.some((pl) => { for (let i = 1; i < pl.length; i += 1) if (segD(x, z, pl[i - 1], pl[i]) < r) return true; return false; });

  // ---- the real map: its streets in a spatial hash (for "how far is the nearest road, and which way does it run"),
  //      its footprints in another (plots keep clear of them), its parks and water as polygons
  const MAP = o.map, inMap = (x, z) => !!MAP && o.inMap(x, z);
  const CELL = 60, roadHash = new Map(), footHash = new Map();
  const hkey = (i, j) => i * 100003 + j;
  const addTo = (hash, x0, z0, x1, z1, item) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = hkey(i, j); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(item);
    }
  };
  const realRoads = (MAP?.roads ?? []).map((r) => { const pts = []; for (let k = 1; k < r.length; k += 2) pts.push([r[k], r[k + 1]]); return { w: Math.max(4, r[0]), pts }; });
  for (const rd of realRoads) for (let i = 1; i < rd.pts.length; i++) {
    const a = rd.pts[i - 1], b = rd.pts[i], m = rd.w / 2 + 2;
    addTo(roadHash, Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m, { a, b, hw: rd.w / 2 });
  }
  /** the nearest real road within reach: { d (from its edge), ux, uz (its direction), hw } or null */
  const nearRoad = (x, z, reach = CELL) => {
    let best = null;
    const i0 = Math.floor((x - reach) / CELL), i1 = Math.floor((x + reach) / CELL), j0 = Math.floor((z - reach) / CELL), j1 = Math.floor((z + reach) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const sg of roadHash.get(hkey(i, j)) ?? []) {
      const d = segD(x, z, sg.a, sg.b) - sg.hw;
      if (!best || d < best.d) { const L2 = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]) || 1; best = { d, ux: (sg.b[0] - sg.a[0]) / L2, uz: (sg.b[1] - sg.a[1]) / L2, hw: sg.hw }; }
    }
    return best;
  };
  /** a building's or plot's turn squared to the town's grid (the main road runs along x) when it's within 25 degrees
   *  of it, so rows of buildings line up block to block; a street that really runs at an angle keeps its own */
  const grid = (yaw) => { const q = Math.PI / 2, r = Math.round(yaw / q) * q; return Math.abs(yaw - r) < 0.44 ? r : yaw; };
  const feet = (MAP?.buildings ?? []).map(([h, x, z, w, d, yaw]) => ({ h, x, z, w, d, yaw: grid(yaw), r: Math.hypot(w, d) / 2 }));
  for (const f of feet) addTo(footHash, f.x - f.r, f.z - f.r, f.x + f.r, f.z + f.r, f);
  const nearFoot = (x, z, r) => { for (const f of footHash.get(hkey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) if (Math.hypot(x - f.x, z - f.z) < f.r + r) return true; return false; };
  const polys = (MAP?.areas ?? []).map((a) => { const pts = []; for (let k = 1; k < a.length; k += 2) pts.push([a[k], a[k + 1]]); return { kind: a[0], pts }; });
  const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const inArea = (x, z) => polys.some((pl) => inPoly(x, z, pl.pts));
  // lattice segments: each one a street or a lane; consecutive segments of the same kind join into one polyline
  const segs = [];   // { pts, lane }
  const lattice = (fixed, from, to, horizontal) => {
    let cur = null;
    for (let v = from; v < to; v += B) {
      const lane = rnd() < C.lanes, pts = [];
      for (let w = v; w <= v + B; w += 20) pts.push(horizontal ? warp(w, fixed) : warp(fixed, w));
      if (cur && cur.lane === lane) cur.pts.push(...pts.slice(1)); else { cur = { lane, pts }; segs.push(cur); }
    }
  };
  for (let x = E.x0; x <= E.x1; x += B) lattice(x, E.z0, E.z1, false);
  for (let z = E.z0; z <= E.z1; z += B) lattice(z, E.x0, E.x1, true);
  if (MAP) {
    // inside the map, the generated streets only fill stretches the real ones leave empty (the old airfield land)
    const gap = (p) => !inMap(p[0], p[1]) || !nearRoad(p[0], p[1], 150);
    for (const sg of segs) { const keep = []; let run = []; for (const p of sg.pts) { if (gap(p)) run.push(p); else { if (run.length > 1) keep.push(run); run = []; } } if (run.length > 1) keep.push(run); sg.runs = keep; }
    for (let i = arterials.length - 1; i >= 0; i--) { const pl = arterials[i]; const keep = []; let run = []; for (const p of pl) { if (!inMap(p[0], p[1])) run.push(p); else { if (run.length > 1) keep.push(run); run = []; } } if (run.length > 1) keep.push(run); arterials.splice(i, 1, ...keep); }
  }
  // the town's streets stop where the town does (town.js): past its fringe it's fields
  const inTown = (p) => townAt(p[0], p[1]) > 0.04;
  const splitBy = (pts, ok) => { const out = []; let cur = []; for (const p of pts) { if (ok(p)) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } } if (cur.length > 1) out.push(cur); return out; };
  for (const sg of segs) sg.runs = (sg.runs ?? [sg.pts]).flatMap((r) => splitBy(r, inTown));
  for (let i = arterials.length - 1; i >= 0; i--) arterials.splice(i, 1, ...splitBy(arterials[i], inTown));
  const parked = [];   // [x, z, yaw] cars along the kerbs
  // every surface goes into one merged mesh per material (thousands of separate strips would cost a draw call each);
  // the polylines are already sampled every ~20 m, so they're walked directly rather than through spline curves
  const stripGeos = { road: [], walk: [], lane: [], kerb: [], median: [] };
  /** a polyline moved sideways by d (m), along its normals */
  const offsetLine = (pts, d) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] + (b[1] - a[1]) / l * d, p[1] - (b[0] - a[0]) / l * d]; });
  const strip = (pts, w, y, tile, bin) => {
    const n = pts.length, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
    let s0 = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      const nx = dz / l * w / 2, nz = -dx / l * w / 2;
      if (i) s0 += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      pos.set([pts[i][0] + nx, y, pts[i][1] + nz, pts[i][0] - nx, y, pts[i][1] - nz], i * 6);
      uv.set([0, s0 / tile, w / tile, s0 / tile], i * 4);
      if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }   // wound to face up
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 6).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    stripGeos[bin].push(g);
  };
  /** dashes straight onto the polyline: 3 m paint, 5 m gap */
  const dashes = (pts, ok = null) => {   // (ok(x, z, ux, uz): whether a dash may go at its middle)
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L2 = Math.hypot(bx - ax, bz - az);
      for (let d = (8 - acc) % 8; d < L2; d += 8) {
        const e = Math.min(L2, d + 3), t0 = d / L2, t1 = e / L2, tm = (t0 + t1) / 2;
        if (ok && !ok(ax + (bx - ax) * tm, az + (bz - az) * tm, (bx - ax) / L2, (bz - az) / L2)) continue;
        o.P.line('white', [ax + (bx - ax) * t0, az + (bz - az) * t0], [ax + (bx - ax) * t1, az + (bz - az) * t1], 0.15);
      }
      acc = (acc + L2) % 8;
    }
  };
  const laid = [];   // [polyline, width]: every street and lane laid (the infill keeps off them)
  const lit = [];   // the generated streets and avenues (not lanes), for the street lamps (main.js, dusk.js)
  const net = [];   // [polyline, carriageway width, kind]: every street laid, for the loading screen's map (main.js)
  // Every street is collected first (lay) and laid once all are known (layAll), so each can see the others: kerbs and
  // centre dashes stop where they run into another street's carriageway (they ran on across every junction's mouth),
  // parked cars keep out of junctions, and a divided road, its two carriageways two separate lines in the map, each laid
  // as a whole two-way street, reads as one: where the two run touching or overlapping, no kerbs between them, a median
  // down the middle instead; and a carriageway lying on top of a wider one (a slip road drawn over its road) gives up
  // its own markings. (The map has no one-way tags: the pairing is read from the shapes.)
  const queue = [];   // { r, kind, w, id }
  const lay = (pts, kind, width, clip = runs) => {
    for (const r of clip(pts)) {
      const w = kind === 'lane' ? (width ?? 5) : (width ?? (kind === 'arterial' ? 18 : C.street));
      net.push([r, w, kind]);
      if (clip === runs && kind !== 'lane') lit.push({ pts: r, w });
      laid.push([r, kind === 'lane' ? w : w + 5]);
      queue.push({ r, kind, w, id: queue.length });
    }
  };
  /** a flat round patch (a road's or footpath's end at a corner), into a strip bin */
  const disc = (p, rad, y, bin) => {
    const g = new THREE.CircleGeometry(rad, 20).rotateX(-Math.PI / 2).translate(p[0], y, p[1]);
    const uv = g.attributes.uv, pos = g.attributes.position, tile = bin === 'road' ? 10 : 4;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile);   // (the material's scale, as the strips')
    stripGeos[bin].push(g);
  };
  const layAll = function* () {
    // every carriageway's segments in a spatial hash
    const SC = 40, segHash = new Map(), hk = (x, z) => Math.floor(x / SC) * 100003 + Math.floor(z / SC);
    const hashAll = () => {
      segHash.clear();
      for (const q of queue) for (let i = 1; i < q.r.length; i++) {
        const a = q.r[i - 1], b = q.r[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1e-3) continue;
        const sg = { q, a, ux: (b[0] - a[0]) / l, uz: (b[1] - a[1]) / l, l }, m = q.w / 2 + 3;
        for (let ix = Math.floor((Math.min(a[0], b[0]) - m) / SC); ix <= Math.floor((Math.max(a[0], b[0]) + m) / SC); ix++)
          for (let iz = Math.floor((Math.min(a[1], b[1]) - m) / SC); iz <= Math.floor((Math.max(a[1], b[1]) + m) / SC); iz++) {
            const k = ix * 100003 + iz; if (!segHash.has(k)) segHash.set(k, []); segHash.get(k).push(sg);
          }
      }
    };
    hashAll();
    /** the other carriageways near (x, z): { q, d (from its centreline), par (within 20 degrees of ux, uz) } */
    const others = (x, z, self, ux, uz) => {
      const out = new Map();
      for (const sg of segHash.get(hk(x, z)) ?? []) {
        if (sg.q === self) continue;
        const t = Math.max(0, Math.min(sg.l, (x - sg.a[0]) * sg.ux + (z - sg.a[1]) * sg.uz));
        const d = Math.hypot(x - sg.a[0] - sg.ux * t, z - sg.a[1] - sg.uz * t), pv = out.get(sg.q);
        if (!pv || d < pv.d) out.set(sg.q, { q: sg.q, d, par: Math.abs(ux * sg.ux + uz * sg.uz) > 0.94 });
      }
      return [...out.values()];
    };
    const inside = (o2, pad) => o2.d < o2.q.w / 2 + pad;
    // (a carriageway lying within a wider parallel one, or an equal one laid earlier)
    const under = (os, q) => os.some((o2) => o2.par && inside(o2, 0) && o2.q.kind !== 'lane' && (o2.q.w > q.w || (o2.q.w === q.w && o2.q.id < q.id)));
    const fine = (pts, step) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step)); for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } return out; };
    const runsOf = (pts, ok) => { const out = []; let cur = []; pts.forEach((p, i) => { if (ok[i]) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } }); if (cur.length > 1) out.push(cur); return out; };
    // a lane that stops just short of a street (the map's lines end a few metres off it, and a strip of bare ground
    // cut the lane off) runs on into it, up to 12 m; then everything is hashed again, so the street's kerb opens for it
    const ext = (q, p, nb) => {
      const l = Math.hypot(p[0] - nb[0], p[1] - nb[1]) || 1, ux = (p[0] - nb[0]) / l, uz = (p[1] - nb[1]) / l;
      if (others(p[0], p[1], q, ux, uz).some((o2) => o2.q.kind !== 'lane' && inside(o2, -0.5))) return null;   // (already in it)
      for (let d = 1; d <= 12; d++) {
        const x = p[0] + ux * d, z = p[1] + uz * d;
        if (others(x, z, q, ux, uz).some((o2) => o2.q.kind !== 'lane' && inside(o2, -0.5))) return [x, z];
      }
      return null;
    };
    yield;
    for (const q of queue) if (q.kind === 'lane' && q.r.length > 1) {
      yield;
      const a0 = ext(q, q.r[0], q.r[1]), a1 = ext(q, q.r[q.r.length - 1], q.r[q.r.length - 2]);
      if (a0 || a1) q.r = [...(a0 ? [a0] : []), ...q.r, ...(a1 ? [a1] : [])];
    }
    hashAll();
    for (const q of queue) {
      yield;
      const { r, kind, w } = q;
      if (kind === 'lane') { strip(r, w, 0.026, 6, 'lane'); continue; }
      strip(r, w + 5, 0.025, 4, 'walk');                                  // the footpath either side
      strip(r, w, kind === 'arterial' ? 0.029 : 0.027, 10, 'road');
      // a pale concrete kerb between the road and the footpath, each side, broken at every mouth; a median where the
      // side runs against the other carriageway of a divided road
      const f = fine(r, 2), n = f.length;
      const kerbOk = [[], []], med = [[], []];
      for (let i = 0; i < n; i++) {
        const a = f[Math.max(0, i - 1)], b = f[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
        const gone = under(others(f[i][0], f[i][1], q, ux, uz), q);
        [-1, 1].forEach((sd, k) => {
          const ex = f[i][0] + uz * sd * (w / 2 + 0.2), ez = f[i][1] - ux * sd * (w / 2 + 0.2), oe = others(ex, ez, q, ux, uz);
          const open = oe.some((o2) => !o2.par && inside(o2, 0.6));
          const pair = oe.find((o2) => o2.par && inside(o2, 1.5) && o2.q.kind !== 'lane');
          kerbOk[k].push(!gone && !open && !pair);
          if (pair && !gone && !open && q.id < pair.q.id) {
            const gap = pair.d - 0.2 - pair.q.w / 2, off = sd * (w / 2 + gap / 2);   // (the gap between the two edges; < 0: they overlap)
            med[k].push([i, f[i][0] + uz * off, f[i][1] - ux * off, Math.max(1.2, gap)]);
          }
        });
      }
      // (runs under 4 m dropped: specks of kerb where a mouth's edge flickered)
      [-1, 1].forEach((sd, k) => { for (const run of runsOf(offsetLine(f, sd * (w / 2 + 0.2)), kerbOk[k])) if (run.length > 2) strip(run, 0.35, 0.031, 2, 'kerb'); });
      // where an end meets another street (a corner, or a T), a round of road and of footpath: the square ends left
      // stepped notches in the corners
      for (const [p, nb] of [[r[0], r[1]], [r[r.length - 1], r[r.length - 2]]]) {
        const l = Math.hypot(nb[0] - p[0], nb[1] - p[1]) || 1;
        if (!others(p[0], p[1], q, (nb[0] - p[0]) / l, (nb[1] - p[1]) / l).some((o2) => o2.q.kind !== 'lane' && inside(o2, 0.5))) continue;
        disc(p, w / 2 + 2.5, 0.0249, 'walk'); disc(p, w / 2, kind === 'arterial' ? 0.0289 : 0.0269, 'road');
      }
      // the medians, each side's: consecutive points (2 m apart) make one run, as wide as the gap it fills on average
      for (const side of med) {
        let run = [];
        const endRun = () => { if (run.length > 1) strip(run.map(([, x, z]) => [x, z]), run.reduce((s2, m) => s2 + m[3], 0) / run.length, 0.033, 2, 'median'); run = []; };
        for (const m of side) { if (run.length && m[0] !== run[run.length - 1][0] + 1) endRun(); run.push(m); }
        endRun();
      }
      if (w >= 7) dashes(r, (x, z, ux, uz) => { const os = others(x, z, q, ux, uz); return !under(os, q) && !os.some((o2) => !o2.par && inside(o2, 1)); });
      if (kind === 'arterial') continue;
      // cars parked along both kerbs (not in a junction, nor on another carriageway)
      for (let i = 1; i < r.length; i++) {
        const [ax, az] = r[i - 1], [bx, bz] = r[i], L2 = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L2, uz = (bz - az) / L2;
        for (let d = 3; d < L2; d += 6) for (const side of [-1, 1]) {
          if (rnd() > C.streetParking) continue;   // (drawn first, as always: the town's later draws stay as they were)
          const off = side * (w / 2 - 1.2), x = ax + ux * d + uz * off, z = az + uz * d - ux * off;
          if (others(x, z, q, ux, uz).some((o2) => inside(o2, 3))) continue;
          parked.push([x, z, Math.atan2(-uz, ux) + (side > 0 ? 0 : Math.PI)]);
        }
      }
    }
  };
  mark('photos+network');
  for (const sg of segs) for (const r of sg.runs ?? [sg.pts]) lay(r, sg.lane ? 'lane' : 'street');
  for (const pl of arterials) lay(pl, 'arterial');
  // the real streets, at their real widths: lanes, streets, and the wide roads (no parking, centre dashes)
  const airportOnly = (pts) => { const out = []; let cur = []; for (const p of pts) { if (o.inAirport(p[0], p[1]) || o.keepOut(p[0], p[1], -6) || !inTown(p)) { if (cur.length > 1) out.push(cur); cur = []; } else cur.push(p); } if (cur.length > 1) out.push(cur); return out; };
  const densify = (pts) => { const out = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 15)); for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } return out; };
  for (const rd of realRoads) lay(densify(rd.pts), rd.w <= 5 ? 'lane' : rd.w >= 14 ? 'arterial' : 'street', rd.w, airportOnly);
  yield* layAll();
  const kerbMat = matte(new THREE.MeshStandardMaterial({ color: 0xc9c5bc, roughness: 0.9 }), 0.3);
  // (a divided road's median: a strip of weathered concrete, a shade darker than the kerbs)
  const medMat = matte(new THREE.MeshStandardMaterial({ color: 0xb9b3a7, roughness: 0.9 }), 0.3);
  for (const [bin, mat] of [['road', o.roadMat], ['walk', o.sidewalkMat], ['lane', o.laneMat], ['kerb', kerbMat], ['median', medMat]]) {
    if (!stripGeos[bin].length) continue;
    yield;
    const m = new THREE.Mesh(mergeGeometries(stripGeos[bin]), mat); m.receiveShadow = true; o.scene.add(m);
  }

  // ---- fill the blocks
  const list = {};                                  // type -> [[x, z, yaw, scale]]
  let PRI = 1;                                      // (who gives way where two meet: separate())
  const put = (t, x, z, yaw, s, sy = s * (0.9 + rnd() * 0.2), sz = s) => (list[t] ??= []).push([x, z, yaw, s, sy, sz, PRI]);
  /** a building filling a square plot of side `room` (m): towns here build to the plot line, so the model is fitted to
   *  the plot, not floated in the middle of it; each axis may stretch on its own (no more than 18% past the other, and
   *  never past 1.25x the real size), so neighbours of the same model don't match; the height stays near the real one */
  // ---- a mid-sized town, not a metro: dense only where the town is busy (o.busy: the main road's corridor, round the
  // school, the first few hundred metres south of the road); further out, more and more lots are left as gardens and
  // yards with trees, and the buildings stay low; towers only in the town's two clusters (o.towers).
  // Except in the part the opening view looks at (o.inView): there it's built up the way Indian towns are, plot after
  // plot, wall to wall, the odd garden between (thinned out as elsewhere it read as scattered blocks). Only there:
  // every building is more to load and draw, and nobody sees the rest from close.
  const busy = (x, z) => (o.busy ? o.busy(x, z) : 1);
  const dense = (x, z) => !!o.inView?.(x, z);
  const keep = (x, z) => (dense(x, z) ? 0.8 + 0.2 * busy(x, z) : 0.38 + 0.62 * busy(x, z));
  // how likely a plot is built on, from the town's density map (town.js); in view, full well before the map's own 1
  const built = (d, x, z) => (dense(x, z) ? Math.min(1, d * 1.8) : d * 1.15);
  // (round the ground school only low-rise, up to four storeys: o.quiet; towers only in the two clusters)
  // (o.big: a skyline. Where towers may stand they mostly do, and they reach higher)
  if (o.big) for (const q of TYPES) if (q[1] >= 34) q[2] *= 6;
  const maxH = (x, z) => (o.quiet?.(x, z) ? (TOWN_NEW ? 22 : 15) : o.towers?.(x, z) ? Infinity : busy(x, z) > 0.65 ? 42 : busy(x, z) > 0.3 ? 24 : 18);
  const poolFor = (x, z, base) => { const m = maxH(x, z), p = base.filter((q) => q[1] <= m); return p.length ? p : base.filter((q) => q[1] <= 18); };
  /** a lot left open: a garden, lawn and a few trees; never bare ground (from the air that read as a dark empty
   *  patch) and never a bare paved yard (next to a neighbour's boundary wall it read as a plot whose building was
   *  missing) */
  const benches = [];   // [x, z, yaw]: Sand3D benches in the gardens and parks (o.bench)
  const garden = (x, z, yaw, size) => {
    pads.push([x, z, yaw, size, true]);
    if (rnd() < 0.6) { const v = size * 0.32, c = Math.cos(yaw), s1 = Math.sin(yaw); benches.push([x + v * s1, z + v * c, yaw + Math.PI]); }
    for (let k = 2 + ((rnd() * 3) | 0); k > 0; k--) o.tree(x + (rnd() - 0.5) * size * 0.7, z + (rnd() - 0.5) * size * 0.7, rnd() < 0.3);
  };
  // (one even scale, the same on every axis: a model is never stretched, and the same model is the same size
  // everywhere; it was stretched to its plot and given a random height, and rows of one model looked haphazard)
  const fill = (t, x, z, yaw, room) => {
    const b = bake[t], k = Math.min(room / b.size.x, room / b.size.z, 1.1);
    put(t, x, z, yaw, k, k, k);
  };
  const water = [], fields = [], sheds = [];   // sheds: [x, z, yaw, length, width, wall height]
  // compounds: a paved (or lawn) plot, a boundary wall with a gate on the street side, a few cars inside the gate
  const pads = [], walls = [], cars = [];
  let wallMesh = null, carMesh = null, padMesh = null;
  /** is (px, pz) inside the rectangle centred on x, z, turned by yaw, half-sizes hx, hz */
  const inRect = (px, pz, x, z, yaw, hx, hz) => { const dx = px - x, dz = pz - z, c = Math.cos(yaw), s1 = Math.sin(yaw); return Math.abs(dx * c - dz * s1) < hx && Math.abs(dx * s1 + dz * c) < hz; };
  /** a test of whether a point is in any of these rectangles ([x, z, yaw, half w, half d]), through a hash of 40 m cells */
  const inAnyOf = (rects) => {
    const S = 40, hash = new Map();
    for (const q of rects) { const R = Math.hypot(q[3], q[4]) + 0.01; for (let i = Math.floor((q[0] - R) / S); i <= Math.floor((q[0] + R) / S); i++) for (let j = Math.floor((q[1] - R) / S); j <= Math.floor((q[1] + R) / S); j++) { const k = hkey(i, j), l = hash.get(k); if (l) l.push(q); else hash.set(k, [q]); } }
    return (x, z) => { const l = hash.get(hkey(Math.floor(x / S), Math.floor(z / S))); if (l) for (const [ex, ez, yaw, hx, hz] of l) if (inRect(x, z, ex, ez, yaw, hx, hz)) return true; return false; };
  };
  /** plots left without their building ([x, z, yaw, half w, half d]): their boundary wall and cars go (they stood
   *  round an empty plot, a fence round nothing) and the yard is laid to lawn with a tree. Before the compounds are
   *  built this edits the lists; after, it hides the instances. */
  const clearPlots = (rects) => {
    if (!rects.length) return;
    // (the plot is the compound round the building, often wider than the building itself: its whole wall goes)
    const inRects = inAnyOf(rects), plots = pads.filter(([px, pz]) => inRects(px, pz));
    const inPlots = inAnyOf(plots.map(([px, pz, yaw, size]) => [px, pz, yaw, size / 2 + 1, size / 2 + 1])), inAny = (x, z) => inRects(x, z) || inPlots(x, z);
    if (!wallMesh) {
      for (const a of [cars, parked]) { const keep = a.filter(([x, z]) => !inAny(x, z)); a.length = 0; a.push(...keep); }
      for (const pd of pads) if (inAny(pd[0], pd[1])) { pd[5] = null; if (!pd[4]) { pd[4] = true; o.tree(pd[0], pd[1], rnd() < 0.3); } }
      return;
    }
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const [mesh, list2] of [[wallMesh, walls], [carMesh, cars]]) {
      let n2 = 0;
      list2.forEach(([wx, wz], i) => { if (inAny(wx, wz)) { mesh.setMatrixAt(i, zero); n2++; } });
      if (n2) mesh.instanceMatrix.needsUpdate = true;
    }
  };
  /** a walled plot round a building: its pad now, its boundary wall and cars once every plot is settled (tidyPads
   *  may trim a plot that runs into its neighbour: the wall is built round the plot as it ends up) */
  function compound(x, z, yaw, size, turn) {
    pads.push([x, z, yaw, size, rnd() < 0.12, { side: ((Math.round(turn) % 4) + 4) % 4, n: (rnd() * 4) | 0, flips: [rnd(), rnd(), rnd(), rnd()] }]);
  }
  function buildWalls(x, z, yaw, size, { side, n, flips }) {
    const c = Math.cos(yaw), s1 = Math.sin(yaw), at = (u, v) => [x + u * c + v * s1, z - u * s1 + v * c];   // local (u along the street, v across)
    const h = size / 2, gate = 6;   // (the gate faces the building's front)
    const edges = [[[-h, h], [h, h]], [[h, h], [h, -h]], [[h, -h], [-h, -h]], [[-h, -h], [-h, h]]];
    edges.forEach(([a, b], i) => {
      const seg = (p, q) => { const len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 0.5) return; const [mx, mz] = at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); walls.push([mx, mz, yaw + Math.atan2(-(q[1] - p[1]), q[0] - p[0]), len]); };
      if (i !== side) return seg(a, b);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dl = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / dl, uz = (b[1] - a[1]) / dl;
      seg(a, [mid[0] - ux * gate / 2, mid[1] - uz * gate / 2]); seg([mid[0] + ux * gate / 2, mid[1] + uz * gate / 2], b);
    });
    // cars parked inside, along the gate side
    const gx = [[0, h - 2.6], [h - 2.6, 0], [0, -h + 2.6], [-h + 2.6, 0]][side];
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 3.2 + (k >= n / 2 ? 4 : -4);
      const [u, v] = side % 2 === 0 ? [gx[0] + off, gx[1]] : [gx[0], gx[1] + off];
      const [px2, pz2] = at(u, v);
      cars.push([px2, pz2, yaw + (side % 2 === 0 ? Math.PI / 2 : 0) + (flips[k] < 0.5 ? Math.PI : 0)]);
    }
  }
  /** Plots side by side, not piled on each other: every plot is a square on the ground, and in order (walled plots
   *  first, then the shop rows' plots, then gardens; bigger first) one that runs into a plot already kept, or into a
   *  building that isn't its own, is trimmed (a walled plot only so far that its building still fits), or else a
   *  garden or bare plot is left out. Then each walled plot gets its wall and cars. */
  function* tidyPads() {
    const M = 0.25, CS = 32, grid = new Map(), key = (i, j) => i * 100003 + j;
    const rectOf = (x, z, yaw, hx, hz) => ({ x, z, c: Math.cos(yaw), s: Math.sin(yaw), hx, hz });
    const hit = (a, b) => {
      const ax = [[a.c, -a.s], [a.s, a.c]], bx = [[b.c, -b.s], [b.s, b.c]], dx = b.x - a.x, dz = b.z - a.z;
      const ah = [Math.max(0.2, a.hx - M), Math.max(0.2, a.hz - M)], bh = [Math.max(0.2, b.hx - M), Math.max(0.2, b.hz - M)];
      for (const n of [...ax, ...bx]) {
        const ra = ah[0] * Math.abs(ax[0][0] * n[0] + ax[0][1] * n[1]) + ah[1] * Math.abs(ax[1][0] * n[0] + ax[1][1] * n[1]);
        const rb = bh[0] * Math.abs(bx[0][0] * n[0] + bx[0][1] * n[1]) + bh[1] * Math.abs(bx[1][0] * n[0] + bx[1][1] * n[1]);
        if (Math.abs(dx * n[0] + dz * n[1]) >= ra + rb) return false;
      }
      return true;
    };
    const cells = (r, f) => { const R = Math.hypot(r.hx, r.hz); for (let i = Math.floor((r.x - R) / CS); i <= Math.floor((r.x + R) / CS); i++) for (let j = Math.floor((r.z - R) / CS); j <= Math.floor((r.z + R) / CS); j++) f(key(i, j)); };
    const add = (r) => cells(r, (k) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(r); });
    const clashes = (r, ignore) => { let h = false; cells(r, (k) => { if (!h) for (const q of grid.get(k) ?? []) if (!ignore(q) && hit(r, q)) { h = true; break; } }); return h; };
    // the buildings, sheds and shop rows stay where they are
    for (const [t, items] of Object.entries(list)) { const b = bake[t]; for (const [x, z, yaw, sx, , sz] of items) add({ ...rectOf(x, z, yaw, b.size.x * sx / 2, b.size.z * sz / 2), bld: true }); }
    for (const [x, z, yaw, L2, W2] of sheds) add({ ...rectOf(x, z, yaw, L2 * 0.52, W2 * 0.56), bld: true });
    for (const [x, z, yaw, len, dep] of shops) add({ ...rectOf(x, z, yaw, len / 2, dep / 2), bld: true });
    const order = pads.map((pd, i) => i).sort((a, b) => (pads[b][5] ? 2 : pads[b][4] ? 0 : 1) - (pads[a][5] ? 2 : pads[a][4] ? 0 : 1) || pads[b][3] - pads[a][3]);
    const out = new Set();
    let trimmed = 0;
    for (const i of order) {
      yield;
      const [x, z, yaw, size, , wall] = pads[i];
      // (its own building, the one standing on it, never counts against it)
      const own = (q) => q.bld && Math.hypot(q.x - x, q.z - z) < size * 0.3;
      const steps = wall ? [1, 0.95, 0.9] : [1, 0.88, 0.76, 0.64];
      const k = steps.find((f) => !clashes(rectOf(x, z, yaw, size * f / 2, size * f / 2), own));
      if (k === undefined && !wall) { out.add(i); continue; }
      const f = k ?? steps[steps.length - 1];
      if (f < 1) { pads[i][3] = size * f; trimmed++; }
      add(rectOf(x, z, yaw, pads[i][3] / 2, pads[i][3] / 2));
    }
    const kept = pads.filter((_, i) => !out.has(i)); pads.length = 0; pads.push(...kept);
    for (const [x, z, yaw, size, , wall] of pads) if (wall) buildWalls(x, z, yaw, size, wall);
    console.info('plots tidied:', trimmed, 'trimmed,', out.size, 'left out');
  }
  function* flushCompounds() {
    yield* tidyPads();
    yield;
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();

    const inst = (geo, mat, items, set, color) => {
      const m = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, i) => { set(it); m.setMatrixAt(i, mtx.compose(p, q, sc)); if (color) m.setColorAt(i, color(it)); });
      m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m);
      return m;
    };
    padMesh = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), matte(boxPhoto('acg_concrete', 6, { normalScale: 0.6 })), pads,
      ([x, z, yaw, size]) => { p.set(x, 0.03, z); q.setFromEuler(e.set(0, yaw, 0)); sc.set(size, 1, size); },
      // what a plot is surfaced with here: worn grey concrete mostly, packed dust, red interlocking tiles, the odd lawn
      // (it was one pale grey, which under the sun read as white plates under every building)
      ([, , , , lawn]) => {
        // (flat and untextured, a plot in full sun reads much lighter than its paint: these sit at the ground's own tone)
        // (a tint over the photographed concrete, which is light: these keep the plots at the ground's own tone)
        if (lawn) return col.setRGB(0.3 + rnd() * 0.05, 0.42 + rnd() * 0.05, 0.22);
        const r = rnd(), v = 0.42 + rnd() * 0.12;
        return r < 0.55 ? col.setRGB(v, v * 0.98, v * 0.93) : r < 0.8 ? col.setRGB(0.55 + rnd() * 0.06, 0.48 + rnd() * 0.05, 0.38) : col.setRGB(0.6, 0.38 + rnd() * 0.04, 0.32);
      });
    yield;
    const w = wallMesh = inst(new THREE.BoxGeometry(1, 1.4, 0.23).translate(0, 0.7, 0), boxPhoto('acg_plaster', 2), walls,
      ([x, z, yaw, len]) => { p.set(x, 0, z); q.setFromEuler(e.set(0, yaw, 0)); sc.set(len, 1, 1); },
      () => (rnd() < 0.3 ? col.setHSL(0.03 + rnd() * 0.03, 0.35, 0.42 + rnd() * 0.08) : col.setHSL(0.09 + rnd() * 0.04, 0.12 + rnd() * 0.12, 0.46 + rnd() * 0.16)));
    w.castShadow = false;   // (a 1.4 m wall's shadow is too small to see from the air: 38k of them in the shadow pass cost a frame's worth)
    // a simple car: body and a dark glass cabin, coloured per car
    const body = new THREE.BoxGeometry(4.2, 0.75, 1.75).translate(0, 0.62, 0), cab = new THREE.BoxGeometry(2.2, 0.6, 1.55).translate(-0.2, 1.3, 0);
    const paint = (g, c2) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c2, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
    const car = mergeGeometries([paint(body, [1, 1, 1]), paint(cab, [0.12, 0.14, 0.17])]);
    const PAL = [0xf4f4f2, 0xf4f4f2, 0xdcdcdc, 0x9aa0a6, 0x2a2c30, 0x7a1d1d, 0x23407a, 0xc9b27a, 0xe8c22a];
    yield;
    carMesh = inst(car, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), cars,
      ([x, z, yaw]) => { p.set(x, 0, z); q.setFromEuler(e.set(0, yaw, 0)); sc.set(1, 1, 1); },
      () => col.setHex(PAL[(rnd() * PAL.length) | 0]));
    carMesh.castShadow = false;   // (likewise the parked cars')
    console.info('compounds:', pads.length, 'plots,', walls.length, 'wall runs,', cars.length, 'cars');
  }
  const inner = B - C.street - 5, sub = inner / C.plots;
  const shops = [];   // [x, z, yaw, length, depth, height]: low shop rows and small lots where a full building won't fit
  const parkBlocks = [];   // [x, z, yaw]: blocks left as a park (kept empty by the infill; laid to lawn in flushParks)
  let occFree = null;      // the infill's occupancy test, kept for probe() (a debug aid)
  for (let bx = E.x0; bx < E.x1; bx += B) for (let bz = E.z0; bz < E.z1; bz += B) {
    yield;
    const [cx, cz] = warp(bx + B / 2, bz + B / 2);
    const dens = townAt(cx, cz);
    if (dens <= 0.04) continue;                            // past the town: country (outskirts.js)
    if (inMap(cx, cz) && nearRoad(cx, cz, 150)) continue;   // the real map fills these (below)
    if (blocked(cx, cz, 40)) {
      // a block that touches the airport or a kept-out area: still fill whatever plots are clear
    }
    // the local street direction, so buildings line up with their streets
    const [ax, az] = warp(bx + B / 2 + 10, bz + B / 2), yaw = grid(Math.atan2(-(az - cz), ax - cx));
    const r = rnd();
    if (!blocked(cx, cz, 70) && !nearAvenue(cx, cz, 70)) {
      if (r < C.footballFields) { fields.push([cx, cz, yaw]); continue; }
      if (r < C.footballFields + C.lakes) { water.push([cx, cz, 40 + rnd() * 18]); continue; }
      if (r < C.footballFields + C.lakes + C.parks) { parkBlocks.push([cx, cz, yaw]); for (let k = 0; k < 26; k++) o.tree(cx + (rnd() - 0.5) * inner, cz + (rnd() - 0.5) * inner, rnd() < 0.3); continue; }
    }
    // one locality on a 2 x 2 corner of the block now and then (never near the approaches)
    const used = new Set();
    if (bake.locality && (!o.types || o.types.includes('locality')) && rnd() < 0.1 && dens > 0.8 && busy(cx, cz) > 0.6 && !o.lowRise?.(cx, cz) && !o.quiet?.(cx, cz)) {
      const [lx, lz] = warp(bx + 3 + C.street / 2 + sub, bz + 3 + C.street / 2 + sub);
      if (!blocked(lx, lz, 30) && !nearAvenue(lx, lz, 40)) { put('locality', lx, lz, yaw + ((rnd() * 4) | 0) * Math.PI / 2, Math.min(1, (2 * sub - 2) / Math.max(bake.locality.size.x, bake.locality.size.z))); used.add('0,0').add('1,0').add('0,1').add('1,1'); }
    }
    for (let i = 0; i < C.plots; i++) for (let j = 0; j < C.plots; j++) {
      if (used.has(i + ',' + j)) continue;
      const [x, z] = warp(bx + C.street / 2 + 3 + sub * (i + 0.5), bz + C.street / 2 + 3 + sub * (j + 0.5));
      const dp = townAt(x, z);
      if (rnd() > built(dp, x, z)) { if (dp > 0.04 && rnd() < 0.3) o.tree(x, z, rnd() < 0.3); continue; }   // the fringe: gaps, a tree
      if (rnd() > keep(x, z) && !blocked(x, z, 16)) { garden(x, z, yaw, sub + 1.2); continue; }        // away from the busy part: open lots
      if (blocked(x, z, 3) || nearAvenue(x, z, 12)) continue;                       // on a road: nothing
      if (blocked(x, z, 16) || nearAvenue(x, z, 22)) {                               // tight: shops, or a small lot
        if (rnd() < 0.75) shops.push([x, z, yaw, sub - 2, Math.min(12, sub - 6), 3.4 * (1 + (rnd() < 0.5))]);
        else for (let k = 0; k < 6; k++) parked.push([x + (k - 2.5) * 2.6 * Math.cos(yaw), z - (k - 2.5) * 2.6 * Math.sin(yaw), yaw + Math.PI / 2]);
        pads.push([x, z, yaw, sub + 1.2, false]);
        continue;
      }
      // a shed now and then, many more along the industrial edge by the airport
      if (rnd() < (o.industrial?.(x, z) ? 0.4 : C.warehouses)) {
        sheds.push([x, z, yaw + ((rnd() * 2) | 0) * Math.PI / 2, sub - 5 - rnd() * 3, sub - 8 - rnd() * 3, 6 + rnd() * 3]);
        compound(x, z, yaw, sub + 1.2, 0);
        continue;
      }
      // pick a type: mostly mid-rise, the odd tower; only low-rise under the approach paths and towards the town's edge
      const pool = poolFor(x, z, dp < 0.4 ? TYPES.filter((q) => q[1] <= 20) : o.lowRise?.(x, z) || dp < 0.75 ? TYPES.filter((q) => q[1] <= 24) : TYPES);
      let t = pool[0][0], acc = rnd() * pool.reduce((s2, q) => s2 + q[2], 0);
      for (const q of pool) { acc -= q[2]; if (acc <= 0) { t = q[0]; break; } }
      const byaw = yaw;   // (squarely to its street, like its neighbours: lines of buildings, not a scatter)
      fill(t, x, z, byaw, sub - 2.5);
      compound(x, z, yaw, sub + 1.2, (byaw - yaw) / (Math.PI / 2));   // the pad reaches the footpath: no bare earth
      if (rnd() < 0.18) o.tree(x + sub * 0.42, z + (rnd() - 0.5) * sub * 0.8, rnd() < 0.35);
    }
  }
  mark('streets+blocks');
  if (MAP) yield* fillMap();
  mark('real map');
  // the roadside hotels and landmark blocks (o.hero: [model, x, z, yaw]), at their real size
  PRI = 3;
  for (const [t, x, z, yaw] of o.hero ?? []) if (bake[t]) put(t, x, z, yaw, 1, 1, 1);
  PRI = 1;
  yield* separate();   // (first here, so the lots of any building it leaves out are found and filled by the infill)
  yield* infill();
  mark('infill');
  flushParks();
  cars.push(...parked);
  yield* flushCompounds();
  flushBenches();
  yield;
  mark('compounds');
  /** the park blocks: a lawn across the block (with its trees, planted above), so a park reads as a park and not
   *  as an empty lot of bare paving */
  function flushParks() {
    if (!parkBlocks.length) return;
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), matte(boxPhoto('leafy_grass', 5, { normalScale: 0.6 }), 0.15), parkBlocks.length);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    parkBlocks.forEach(([x, z, yaw], i) => {
      m.setMatrixAt(i, mtx.compose(p.set(x, 0.02, z), q.setFromEuler(e.set(0, yaw, 0)), sc.set(inner * 0.96, 1, inner * 0.96)));
      m.setColorAt(i, col.setRGB(0.56 + rnd() * 0.06, 0.58 + rnd() * 0.05, 0.42 + rnd() * 0.04));   // (over the grass photo: dusty olive)
      // benches round the park, facing in
      const c = Math.cos(yaw), s1 = Math.sin(yaw), r = inner * 0.36;
      for (const [u, v, f] of [[0, r, Math.PI], [0, -r, 0], [r, 0, -Math.PI / 2], [-r, 0, Math.PI / 2]]) benches.push([x + u * c + v * s1, z - u * s1 + v * c, yaw + f]);
    });
    m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m);
  }
  /** the benches, one instanced mesh per part of the model */
  function flushBenches() {
    if (!o.bench || !benches.length) return;
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const { geo, mat } of o.bench) {
      const m = new THREE.InstancedMesh(geo, mat, benches.length);
      benches.forEach(([x, z, yaw], i) => m.setMatrixAt(i, mtx.compose(p.set(x, 0.03, z), q.setFromEuler(e.set(0, yaw, 0)), one)));
      m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m);
    }
  }
  /** The town's leftover land: after the blocks and the real map are filled, lots nobody built on (where the
   *  generated streets were cleared for the real ones and the real map's plots didn't reach, a block's skipped plots)
   *  showed as bare brown ground. An occupancy grid of everything placed and every road laid finds them, and each gets
   *  a compound with a low-rise building, a shop row or a shed, lined up with the local streets. Parks, sports grounds,
   *  water and the real map's green areas stay open; towards the town's edge fewer lots are filled. */
  function* infill() {
    const ti = performance.now();
    // (a byte a cell, over a square well past the town: many times quicker than a Set of cells)
    const G = 4, N = 4096, H = N / 2, occ = new Uint8Array(N * N), at = (i, j) => (i + H) * N + j + H, cl = (v) => Math.max(-H, Math.min(H - 1, Math.floor(v / G)));
    const mark = (x, z, r) => { const j0 = cl(z - r), j1 = cl(z + r); for (let i = cl(x - r), i1 = cl(x + r); i <= i1; i++) occ.fill(1, at(i, j0), at(i, j1) + 1); };
    const free = (x, z, r) => { const j0 = cl(z - r), j1 = cl(z + r); for (let i = cl(x - r), i1 = cl(x + r); i <= i1; i++) for (let k = at(i, j0), k1 = at(i, j1); k <= k1; k++) if (occ[k]) return false; return true; };
    const why = /[?&]debug/.test(location.search) ? (window.__occWhy = []) : null, src = (k, x, z, r) => why?.push([k, Math.round(x), Math.round(z), Math.round(r)]);
    for (const [t, items] of Object.entries(list)) { const b = bake[t]; for (const [x, z, , sx, , sz] of items) { mark(x, z, Math.hypot(b.size.x * sx, b.size.z * sz) * 0.42); src(t, x, z, Math.hypot(b.size.x * sx, b.size.z * sz) * 0.42); } }
    for (const [x, z, , size, lawn] of pads) { mark(x, z, size * 0.5); src(lawn ? 'lawn' : 'pad', x, z, size * 0.5); }
    for (const [x, z, , len, dep] of shops) { mark(x, z, Math.max(len, dep) * 0.5); src('shops', x, z, Math.max(len, dep) * 0.5); }
    for (const [x, z, , L2, W2] of sheds) { mark(x, z, Math.max(L2, W2) * 0.55); src('shed', x, z, Math.max(L2, W2) * 0.55); }
    for (const [x, z] of fields) { mark(x, z, 60); src('field', x, z, 60); }
    for (const [x, z, r] of water) { mark(x, z, r * 1.3); src('water', x, z, r * 1.3); }
    for (const [x, z] of parkBlocks) { mark(x, z, inner * 0.55); src('park', x, z, inner * 0.55); }
    yield;
    for (const [r, w] of laid) for (let i = 1; i < r.length; i++) {
      if (i === 1) yield;
      const [ax, az] = r[i - 1], [bx, bz] = r[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
      for (let k = 0; k <= n; k++) { mark(ax + (bx - ax) * k / n, az + (bz - az) * k / n, w / 2 + 0.5); src("road" + w, ax + (bx - ax) * k / n, az + (bz - az) * k / n, w / 2 + 0.5); }
    }
    occFree = free;
    const low = TYPES.filter((q) => q[1] <= 24), pick = (pool) => { let acc = rnd() * pool.reduce((s2, q) => s2 + q[2], 0); for (const q of pool) { acc -= q[2]; if (acc <= 0) return q[0]; } return pool[0][0]; };
    let n = 0;
    // (a lattice of 26 m lots, so infill plots fall in rows with the same frontage, not wherever a gap happened to fit)
    for (let gx = E.x0; gx < E.x1; gx += 13) for (let gz = E.z0; gz < E.z1; gz += 13) {
      const x = gx, z = gz;   // (an even grid: plots in rows)
      const dp = townAt(x, z);
      if (gz === E.z0) yield;
      if (dp < 0.3) continue;                                                                    // (most of the bounds is country now: cheapest test first)
      if (!free(x, z, 6.5)) continue;
      if (inArea(x, z)) continue;
      yield;
      // the biggest lot that fits here, down to a narrow one (tight gaps get a small walk-up or a shop row)
      const fits = (rm) => free(x, z, rm * 0.54 + 0.5) && !blocked(x, z, rm * 0.5 + 2) && !nearAvenue(x, z, rm * 0.5 + 10);   // (up to the main roads' kerbs, as a town builds)
      // two standard plot sizes (a town's plots are laid out to a few sizes, not every size), room for the whole square
      const room = [24, 17].find(fits);
      if (!room) continue;
      // the quieter parts: most of these lots get a small house (one to four storeys), the rest a garden
      if (rnd() > (dense(x, z) ? built(dp, x, z) : dp * 1.1 * keep(x, z)) * keep(x, z)) {
        const [cx0, cz0] = warp(x, z), [ax0, az0] = warp(x + 10, z), rd0 = inMap(x, z) ? nearRoad(x, z, 90) : null;
        const yaw0 = grid(rd0 ? Math.atan2(-rd0.uz, rd0.ux) : Math.atan2(-(az0 - cz0), ax0 - cx0));
        if (rnd() < (dense(x, z) ? 0.9 : 0.65)) {
          const t = pick(TYPES.filter((q) => q[1] <= Math.min(14, maxH(x, z)))), byaw = yaw0;
          fill(t, x, z, byaw, room - 2.5);
          compound(x, z, yaw0, room + 1.2, (byaw - yaw0) / (Math.PI / 2));
        } else garden(x, z, yaw0, room + 1.2);
        mark(x, z, room * 0.56 + 1); src("infill-quiet", x, z, room * 0.56 + 1);
        n++;
        continue;
      }
      // which way the streets run here: the real street nearby, else the generated lattice's local warp
      const rd = inMap(x, z) ? nearRoad(x, z, 90) : null;
      const [cx, cz] = warp(x, z), [ax, az] = warp(x + 10, z), yaw = grid(rd ? Math.atan2(-rd.uz, rd.ux) : Math.atan2(-(az - cz), ax - cx));
      const r = rnd();
      if (r < 0.18) {
        shops.push([x, z, yaw, room - 2, Math.min(12, room - 6), 3.4 * (1 + (rnd() < 0.5))]);
        pads.push([x, z, yaw, room + 1.2, false]);
      } else if (r < 0.26 && room >= 19) {
        sheds.push([x, z, yaw + ((rnd() * 2) | 0) * Math.PI / 2, room - 4 - rnd() * 3, room - 7 - rnd() * 3, 6 + rnd() * 3]);
        compound(x, z, yaw, room + 1.2, 0);
      } else {
        const t = pick(poolFor(x, z, dp < 0.5 || room < 16 ? TYPES.filter((q) => q[1] <= 20) : low)), byaw = yaw;
        fill(t, x, z, byaw, room - 2.5);
        compound(x, z, yaw, room + 1.2, (byaw - yaw) / (Math.PI / 2));
        if (rnd() < 0.2) o.tree(x + room * 0.42, z + (rnd() - 0.5) * room * 0.8, rnd() < 0.35);
      }
      mark(x, z, room * 0.56 + 1); src("infill-lot", x, z, room * 0.56 + 1);
      n++;
    }
    console.info('infill:', n, 'lots built on in', Math.round(performance.now() - ti), 'ms');
  }
  /** the real map's land: its own footprints first (each one a model of about its real height, fitted to the
   *  footprint), then plots along every real street, facing it: shops where it's tight, buildings in compounds
   *  further back; its parks, sports grounds and water in their real shapes */
  function* fillMap() {
    // which model suits a height (m): the nearest real height among the types
    const byHeight = (h) => { let best = TYPES[0]; for (const t2 of TYPES) if (Math.abs(t2[1] - h) < Math.abs(best[1] - h) || (Math.abs(t2[1] - h) === Math.abs(best[1] - h) && rnd() < 0.5)) best = t2; return best[0]; };
    let real = 0;
    for (const f of feet) {
      yield;
      if (blocked(f.x, f.z, 2) || f.w > 140 || f.d > 140) continue;
      const df = townAt(f.x, f.z);
      if (rnd() > (dense(f.x, f.z) ? built(df, f.x, f.z) : df * 1.1) * keep(f.x, f.z)) continue;
      // OSM heights here are mostly guessed from storeys (and often missing): a floor of 3.3 m, no lower than 2 floors;
      // towards the town's edge, no more than four
      const h = Math.min(df < 0.6 ? 13.2 : 99, maxH(f.x, f.z), Math.max(6.6, f.h));
      // a big footprint (a block of flats, a campus, a market) as a grid of buildings with lanes between, not one model
      // stretched across it: a stretched model's roof photo, 100 m wide, read from above as a bare lot
      const nx = Math.max(1, Math.round(f.w / 30)), nz = Math.max(1, Math.round(f.d / 30));
      PRI = 2;
      if (nx * nz === 1) {
        const t = byHeight(h), b = bake[t];
        put(t, f.x, f.z, f.yaw, f.w / b.size.x, h / b.size.y, f.d / b.size.z);
      } else {
        const cw = f.w / nx, cd = f.d / nz, c = Math.cos(f.yaw), s1 = Math.sin(f.yaw);
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const u = (i + 0.5) * cw - f.w / 2, v = (j + 0.5) * cd - f.d / 2;
          const t = byHeight(h * (0.8 + rnd() * 0.4)), b = bake[t], gw = cw - 3, gd = cd - 3;   // (3 m lanes between)
          const sx = gw / b.size.x, sz = gd / b.size.z, k = Math.min(sx, sz) * 1.18;
          put(t, f.x + u * c + v * s1, f.z - u * s1 + v * c, f.yaw + (rnd() < 0.5 ? 0 : Math.PI), Math.min(sx, k), Math.min(h * (0.85 + rnd() * 0.3), maxH(f.x, f.z)) / b.size.y, Math.min(sz, k));
        }
      }
      PRI = 1;
      real++;
    }
    // plots along the streets: sample the map's land on a jittered grid
    const S2 = sub, b0 = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const rd of realRoads) for (const [x, z] of rd.pts) { b0.x0 = Math.min(b0.x0, x); b0.x1 = Math.max(b0.x1, x); b0.z0 = Math.min(b0.z0, z); b0.z1 = Math.max(b0.z1, z); }
    let plots = 0;
    for (let gx = b0.x0; gx < b0.x1; gx += S2) for (let gz = b0.z0; gz < b0.z1; gz += S2) {
      const x = gx, z = gz;   // (an even grid: plots in rows)
      yield;
      if (!inMap(x, z) || blocked(x, z, 6)) continue;
      const dp = townAt(x, z);
      if (rnd() > built(dp, x, z)) continue;
      const openLot = rnd() > keep(x, z);
      const rd = nearRoad(x, z, 120);
      if (!rd) continue;                                   // too far from any street: open land (the generated city covers the gaps)
      if (rd.d < 3) continue;                              // on the road or its footpath
      if (nearFoot(x, z, S2 * 0.45) || inArea(x, z)) continue;
      const yaw = grid(Math.atan2(-rd.uz, rd.ux));         // lined up with the street (and the grid)
      if (openLot) { garden(x, z, yaw, S2 + 1.2); continue; }
      if (rd.d < 13) {                                     // right on the street: a row of shops, or a few parked cars
        const sh = rnd() < 0.8;   // (a row of shops; else a small green, not a bare paved lot)
        if (sh) shops.push([x, z, yaw, S2 - 2, Math.min(12, S2 - 6), 3.4 * (1 + (rnd() < 0.5))]); else o.tree(x, z, rnd() < 0.3);
        pads.push([x, z, yaw, S2 + 1.2, !sh]);
        plots++;
        continue;
      }
      if (rnd() < (o.industrial?.(x, z) ? 0.35 : C.warehouses)) {
        sheds.push([x, z, yaw + ((rnd() * 2) | 0) * Math.PI / 2, S2 - 5 - rnd() * 3, S2 - 8 - rnd() * 3, 6 + rnd() * 3]);
        compound(x, z, yaw, S2 + 1.2, 0); plots++;
        continue;
      }
      const pool = poolFor(x, z, dp < 0.4 ? TYPES.filter((q2) => q2[1] <= 20) : o.lowRise?.(x, z) || dp < 0.75 ? TYPES.filter((q2) => q2[1] <= 24) : TYPES);
      let t = pool[0][0], acc = rnd() * pool.reduce((s2, q2) => s2 + q2[2], 0);
      for (const q2 of pool) { acc -= q2[2]; if (acc <= 0) { t = q2[0]; break; } }
      const byaw = yaw;
      fill(t, x, z, byaw, S2 - 2.5);
      compound(x, z, yaw, S2 + 1.2, (byaw - yaw) / (Math.PI / 2));
      if (rnd() < 0.18) o.tree(x + S2 * 0.42, z + (rnd() - 0.5) * S2 * 0.8, rnd() < 0.35);
      plots++;
    }
    // parks, sports grounds, woods and water, in their real shapes
    const shape = (pts, y, mat) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, y, 0), mat); m.receiveShadow = true; o.scene.add(m); return m; };
    // (the photographed grass, in the dusty olive of a Delhi park in the dry season, not a flat bright green)
    const grass = matte(boxPhoto('leafy_grass', 5, { color: 0x9a9a72, normalScale: 0.6 }), 0.15), pitch = matte(boxPhoto('leafy_grass', 4, { color: 0x8a9a68, normalScale: 0.5 }), 0.15);
    const waterM = new THREE.MeshPhysicalMaterial({ color: 0x2c4f63, roughness: 0.08, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.2 });
    for (const pl of polys) {
      yield;
      if (pl.pts.length < 3) continue;
      { let sx = 0, sz = 0; for (const [x, z] of pl.pts) { sx += x; sz += z; } if (townAt(sx / pl.pts.length, sz / pl.pts.length) <= 0.04) continue; }
      const mat = pl.kind === 'water' ? waterM : pl.kind === 'pitch' ? pitch : grass;
      // under every road and footpath (0.025 and up), over the paved ground (0.015): a park never covers a road
      shape(pl.pts, pl.kind === 'water' ? 0.022 : 0.02, mat);
      if (pl.kind === 'park' || pl.kind === 'wood') {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of pl.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const n = Math.min(160, Math.round((x1 - x0) * (z1 - z0) / (pl.kind === 'wood' ? 150 : 400)));
        for (let k = 0; k < n; k++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (inPoly(x, z, pl.pts) && !blocked(x, z, 4) && !((nearRoad(x, z, 12)?.d ?? 99) < 3)) o.tree(x, z, rnd() < 0.25); }
      }
    }
    console.info('real map:', realRoads.length, 'streets,', real, 'real footprints,', plots, 'plots along the streets,', polys.length, 'areas');
  }
  yield* separate();   // (and again, for the infill's own)
  flushSheds();
  yield;
  flushShops();
  yield;
  /** Nothing stands inside anything else. The blocks, the real map's footprints and street plots, the hotels and the
   *  infill each keep their own rough spacing, and now and then two met: a tower standing in a shed's roof. Every
   *  building, shed and shop row is a rectangle on the ground; in order of precedence (the hotels, then the map's
   *  footprints, then the bigger first, sheds and shop rows last) each one that runs into one already kept is shrunk
   *  a little, or else left out (its plot stays, paved). */
  function* separate() {
    const recs = [], M = 0;     // (touching is fine: towns here build wall to wall; into each other isn't, by any amount)
    for (const [t, items] of Object.entries(list)) {
      const b = bake[t];
      for (const it of items) recs.push({ it, pri: it[6] ?? 1, hx: b.size.x * it[3] / 2, hz: b.size.z * it[5] / 2, bld: true });
    }
    for (const it of sheds) recs.push({ it, pri: 0, hx: it[3] * 0.52, hz: it[4] * 0.56 });
    for (const it of shops) recs.push({ it, pri: 0, hx: it[3] / 2, hz: it[4] / 2 });
    recs.sort((a, b) => b.pri - a.pri || b.hx * b.hz - a.hx * a.hz);
    const CS = 32, grid = new Map(), cellsOf = (r, f) => {
      const x = r.it[0], z = r.it[1], R = Math.hypot(r.hx, r.hz);
      for (let i = Math.floor((x - R) / CS); i <= Math.floor((x + R) / CS); i++) for (let j = Math.floor((z - R) / CS); j <= Math.floor((z + R) / CS); j++) f(i * 100003 + j);
    };
    // two rectangles on the ground (centre, yaw, half sizes less the margin) overlap unless some axis separates them
    const ax = (r) => { const c = Math.cos(r.it[2]), s = Math.sin(r.it[2]); return [[c, -s], [s, c]]; };
    const hits = (a, k, b) => {
      const A = ax(a), Bx = ax(b), dx = b.it[0] - a.it[0], dz = b.it[1] - a.it[1];
      const ah = [Math.max(0.3, a.hx * k - M), Math.max(0.3, a.hz * k - M)], bh = [Math.max(0.3, b.hx - M), Math.max(0.3, b.hz - M)];
      for (const n of [...A, ...Bx]) {
        const ra = ah[0] * Math.abs(A[0][0] * n[0] + A[0][1] * n[1]) + ah[1] * Math.abs(A[1][0] * n[0] + A[1][1] * n[1]);
        const rb = bh[0] * Math.abs(Bx[0][0] * n[0] + Bx[0][1] * n[1]) + bh[1] * Math.abs(Bx[1][0] * n[0] + Bx[1][1] * n[1]);
        if (Math.abs(dx * n[0] + dz * n[1]) >= ra + rb) return false;
      }
      return true;
    };
    const clash = (r, k) => { let hit = false; const seen = new Set(); cellsOf(r, (c) => { if (hit) return; for (const q of grid.get(c) ?? []) if (!seen.has(q) && (seen.add(q), hits(r, k, q))) { hit = true; return; } }); return hit; };
    const out = new Set(), emptied = [];
    let shrunk = 0;
    yield;
    for (const r of recs) {
      yield;
      const k = !clash(r, 1) ? 1 : r.bld ? [0.88, 0.76, 0.64, 0.52].find((f) => !clash(r, f)) : undefined;
      if (!k) { out.add(r.it); emptied.push([r.it[0], r.it[1], r.it[2], r.hx + 4, r.hz + 4]); continue; }
      if (k < 1) { r.it[3] *= k; r.it[5] *= k; r.hx *= k; r.hz *= k; shrunk++; }
      cellsOf(r, (c) => { if (!grid.has(c)) grid.set(c, []); grid.get(c).push(r); });
    }
    // no two of a kind side by side: a building with one of its own model within 50 m becomes another model of about
    // its height and shape, fitted to the same rectangle and height (the hotels and landmarks keep theirs)
    const typeOf = new Map(), near = new Map(), NC = 50, cell = (x, z) => Math.floor(x / NC) * 100003 + Math.floor(z / NC);
    for (const [t, items] of Object.entries(list)) for (const it of items) if (!out.has(it)) typeOf.set(it, t);
    const twins = (it, t) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [q, qt] of near.get(cell(it[0] + i * NC, it[1] + j * NC)) ?? []) if (qt === t && q !== it && Math.hypot(q[0] - it[0], q[1] - it[1]) < NC) return true; return false; };
    let swapped = 0;
    for (const r of recs) {
      yield;
      if (!r.bld || out.has(r.it)) continue;
      const it = r.it; let t = typeOf.get(it);
      if (r.pri < 3 && twins(it, t)) {
        const b = bake[t], w = b.size.x * it[3], d = b.size.z * it[5], h = b.size.y * it[4];
        const alt = TYPES.map(([n]) => n).filter((n) => n !== t && bake[n] && !twins(it, n) && HEIGHT[n] <= maxH(it[0], it[1]) + 2).map((n) => {
          const nb = bake[n], sx = w / nb.size.x, sz = d / nb.size.z;
          return [n, Math.abs(Math.log(sx / sz)) + Math.abs(Math.log(h / nb.size.y)) * 0.6, sx, sz, h / nb.size.y];
        }).filter((a) => a[1] < 0.5).sort((a, b2) => a[1] - b2[1]);
        if (alt.length) { const [n, , sx, sz, sy] = alt[Math.min(alt.length - 1, (rnd() * 2) | 0)]; it[3] = sx; it[4] = sy; it[5] = sz; typeOf.set(it, n); t = n; swapped++; }
      }
      const c = cell(it[0], it[1]); if (!near.has(c)) near.set(c, []); near.get(c).push([it, t]);
    }
    clearPlots(emptied);
    for (const t of Object.keys(list)) delete list[t];
    for (const [it, t] of typeOf) (list[t] ??= []).push(it);
    for (const a of [sheds, shops]) { const kept = a.filter((it) => !out.has(it)); a.length = 0; a.push(...kept); }
    console.info('city: buildings kept apart:', shrunk, 'made a little smaller,', out.size, 'left out of', recs.length, '; neighbours made distinct:', swapped);
  }
  /** shop rows: one or two storeys of shutters, awnings and signboards, painted in the usual bright market colours */
  function flushShops() {
    if (!shops.length) return;
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#e8e2d6'; g.fillRect(0, 0, 512, 128);
    const SIGN = ['#c0392b', '#1f6fb2', '#2e8b57', '#d4a017', '#7d3c98', '#e67e22'];
    for (let i = 0; i < 6; i++) {
      const x = i * 85 + 4;
      g.fillStyle = SIGN[i]; g.fillRect(x, 18, 78, 18);                                   // signboard
      g.fillStyle = 'rgba(255,255,255,.8)'; g.fillRect(x + 8, 24, 40, 5);
      g.fillStyle = '#8a9096'; g.fillRect(x + 6, 52, 66, 76);                               // shutter
      for (let y = 54; y < 128; y += 5) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 6, y, 66, 1); }
      g.fillStyle = SIGN[(i + 2) % 6]; g.fillRect(x, 40, 78, 8);                             // awning
    }
    g.fillStyle = 'rgba(50,40,30,.25)'; g.fillRect(0, 120, 512, 8);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(1, 1); t.anisotropy = 8;
    const render = boxPhoto('acg_render', 3), roof = boxPhoto('acg_concrete', 5, { color: 0x8f8b85, untinted: true });
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), [
      render, render, roof, new THREE.MeshStandardMaterial({ color: 0x555555 }),
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }), new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }),
    ], shops.length);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    shops.forEach(([x, z, yaw, len, dep, h], i) => {
      m.setMatrixAt(i, mtx.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, yaw, 0)), sc.set(len, h, dep)));
      // painted fronts in the plains' colours (cream, ochre, pale pink, sky blue, mint), dulled by dust, not near-white
      m.setColorAt(i, col.setHSL([0.1, 0.08, 0.02, 0.55, 0.38][(rnd() * 5) | 0] + (rnd() - 0.5) * 0.03, 0.22 + rnd() * 0.2, 0.58 + rnd() * 0.14));
    });
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m);
  }
  /** warehouses and workshops: ribbed metal walls with a roller door, a gabled corrugated roof (grey, blue or rust) */
  function flushSheds() {
    if (!sheds.length) return;
    const n = sheds.length;
    const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), boxPhoto('acg_corrugated', 2.5, { turn: true, metalness: 0.35, roughness: 1 }), n);
    // the roller door on the front (+z) face: the same steel, slats across, a little darker
    const doors = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.12).translate(0, 0.5, 0), boxPhoto('acg_corrugated', 1.6, { metalness: 0.4, color: 0x9aa0a6 }), n);
    // gabled roof: a unit prism (ridge along x), eaves at y = 0, ridge at y = 1, overhanging a little
    const r = new THREE.BufferGeometry();
    const P2 = [[-0.52, 0, -0.56], [0.52, 0, -0.56], [0.52, 1, 0], [-0.52, 1, 0], [-0.52, 0, 0.56], [0.52, 0, 0.56]];
    r.setAttribute('position', new THREE.Float32BufferAttribute([...P2[0], ...P2[1], ...P2[2], ...P2[0], ...P2[2], ...P2[3], ...P2[5], ...P2[4], ...P2[3], ...P2[5], ...P2[3], ...P2[2], ...P2[0], ...P2[3], ...P2[4], ...P2[1], ...P2[5], ...P2[2]], 3));
    r.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0.5, 1, 1, 0, 0, 0, 1, 0, 0.5, 1], 2));
    r.computeVertexNormals();
    const roofs = new THREE.InstancedMesh(r, boxPhoto('acg_corrugated', 3, { turn: true, metalness: 0.45, roughness: 1, side: THREE.DoubleSide }), n);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    const ROOF = [0x9aa0a6, 0x9aa0a6, 0x7f8790, 0x4d7aa8, 0xa4553a, 0x5f8f7a];
    sheds.forEach(([x, z, yaw, L2, W2, H], i) => {
      q.setFromEuler(e.set(0, yaw, 0));
      walls.setMatrixAt(i, mtx.compose(p.set(x, 0, z), q, sc.set(L2, H, W2)));
      walls.setColorAt(i, col.setHSL(0.08, 0.05 + rnd() * 0.1, 0.78 + rnd() * 0.12));
      const dw = Math.min(L2 * 0.32, 6), dh = Math.min(H * 0.7, 4.6), fz = W2 / 2 + 0.06;
      doors.setMatrixAt(i, mtx.compose(p.set(x + Math.sin(yaw) * fz, 0, z + Math.cos(yaw) * fz), q, sc.set(dw, dh, 1)));
      doors.setColorAt(i, col.setHSL(0.58, 0.04, 0.55 + rnd() * 0.15));
      roofs.setMatrixAt(i, mtx.compose(p.set(x, H, z), q, sc.set(L2, W2 * 0.18, W2)));
      roofs.setColorAt(i, col.setHex(ROOF[(rnd() * ROOF.length) | 0]));
    });
    for (const m of [walls, roofs, doors]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m); }
  }
  // instanced boxes, one draw per face material per type
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color();
  let total = 0;
  mark('sheds+shops');
  const imps = {};   // type -> { m (impostors), items, tints, real (the real model's parts, instanced) }
  for (const [t, items] of Object.entries(list)) {
    yield;
    const b = bake[t], g = impostorBox(b);
    const m = new THREE.InstancedMesh(g, matsOf(b), items.length);
    // each building its own repaint: lighter or darker, a touch warmer or cooler (the same model repeated reads less)
    const tints = items.map(() => { const v = 0.82 + rnd() * 0.28, w = (rnd() - 0.5) * 0.1; return new THREE.Color(v * (1 + w), v, v * (1 - w * 1.2)); });
    items.forEach(([x, z, yaw, sx, sy, sz], i) => {
      m.setMatrixAt(i, mtx.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, yaw, 0)), s3.set(sx, sy, sz)));
      m.setColorAt(i, tints[i]);
    });
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    o.scene.add(m);
    imps[t] = { m, items, tints, real: [], near: false };
    total += items.length;
  }
  /** the real models, for the buildings along the camera's path (fitted exactly as the impostors were photographed):
   *  made now if the models are loaded, else when they arrive (main.js calls this, then fixReal again) */
  function attachReal(models) {
    if (!o.partsOf) return 0;
    let n = 0;
    for (const [t, rec] of Object.entries(imps)) {
      if (rec.real.length || !models[t]) continue;
      rec.real = o.partsOf(o.fit(models[t].scene, 'y', HEIGHT[t])).map(({ geo, mat }) => {
        const r = new THREE.InstancedMesh(geo, mat, Math.min(C.nearMax, rec.items.length));
        r.count = 0; r.castShadow = true; r.receiveShadow = true; r.frustumCulled = false;
        o.scene.add(r);
        return r;
      });
      n++;
    }
    return n;
  }
  attachReal(o.models);
  // water tanks: one to three on most roofs, black mostly, the odd white or blue, on a little stand
  // contact shadows: a soft darkening of the ground round every building's foot (what ambient occlusion would give:
  // the sky is hidden there), one instanced decal each; taken away with the building if it's cleared from the path
  const decalOf = new Map();   // 'type:index' -> decal instance
  let decalMesh = null;
  {
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), id = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      // a box's footprint covers the middle 60%; the shade fades out over the rest
      const u = Math.abs((x + 0.5) / N - 0.5) * 2, v = Math.abs((y + 0.5) / N - 0.5) * 2;
      const d = Math.hypot(Math.max(0, u - 0.6), Math.max(0, v - 0.6)) / 0.4;
      const a = Math.pow(Math.max(0, 1 - d), 1.8);
      id.data.set([0, 0, 0, Math.round(255 * a)], (y * N + x) * 4);
    }
    g.putImageData(id, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    const all = [];
    for (const [t, { items }] of Object.entries(imps)) {
      const b = bake[t];
      // (a fixed ~3.5 m band round the walls: scaled with the building, a big block's shade reached a third of its width
      // out, and between big blocks the shades overlapped into near-black ground)
      items.forEach(([x, z, yaw, sx, , sz], i) => { decalOf.set(t + ':' + i, all.length); all.push([x, z, yaw, b.size.x * sx + 7, b.size.z * sz + 7]); });
    }
    decalMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), all.length);
    all.forEach(([x, z, yaw, w, d], i) => decalMesh.setMatrixAt(i, mtx.compose(p.set(x, 0.05, z), q.setFromEuler(e.set(0, yaw, 0)), s3.set(w, 1, d))));
    decalMesh.frustumCulled = false; decalMesh.renderOrder = 1;
    o.scene.add(decalMesh);
  }
  const tankOf = new Map();   // 'type:index' -> [first tank, how many]: a building drawn as its real model has its own roof
  let tankMesh = null;
  {
    const tanks = [];
    for (const [t, { items }] of Object.entries(imps)) {
      const b = bake[t];
      for (let bi = 0; bi < items.length; bi++) {
        const [x, z, yaw, sx, sy, sz] = items[bi];
        if (rnd() < 0.18) continue;
        tankOf.set(t + ':' + bi, [tanks.length, 0]);
        const top = b.size.y * sy, hw = b.size.x * sx * 0.32, hd = b.size.z * sz * 0.32, c = Math.cos(yaw), s1 = Math.sin(yaw);
        for (let k = 1 + ((rnd() * 3) | 0); k > 0; k--) {
          const u = (rnd() * 2 - 1) * hw, v = (rnd() * 2 - 1) * hd;
          tanks.push([x + u * c + v * s1, top, z - u * s1 + v * c, 0.8 + rnd() * 0.5]);
          tankOf.get(t + ':' + bi)[1]++;
        }
      }
    }
    const tg = mergeGeometries([new THREE.CylinderGeometry(0.62, 0.66, 1.25, 10).translate(0, 1.05, 0), new THREE.BoxGeometry(1.5, 0.42, 1.5).translate(0, 0.21, 0)]);
    const tm = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ roughness: 0.55 }), tanks.length);
    const tmx = new THREE.Matrix4(), tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3(), tcol = new THREE.Color();
    tanks.forEach(([x, y, z, s2], i) => {
      tm.setMatrixAt(i, tmx.compose(tp.set(x, y, z), tq, ts.set(s2, s2, s2)));
      const r = rnd();
      tm.setColorAt(i, r < 0.82 ? tcol.setRGB(0.07, 0.075, 0.08) : r < 0.93 ? tcol.setRGB(0.85, 0.85, 0.82) : tcol.setRGB(0.18, 0.32, 0.6));
    });
    tm.receiveShadow = true; tm.frustumCulled = false;
    o.scene.add(tm);
    tankMesh = tm;
  }
  // ---- the rest of a roof (TOWN_NEW): bare boxes read as toy blocks from above, where the camera mostly is. An Indian
  //      roof has a parapet round it, a stair cabin (the mumty) with the tanks often up on it, AC units along the
  //      parapet, on some a frame of solar panels tilted to the south. Instanced, a mesh a kind; a building drawn as
  //      its real model (or cleared from the camera's path) has them taken away with its tanks (hideKit).
  const kitOf = new Map();   // 'type:index' -> [[mesh, instance]...]
  const hideKit = (key) => {
    const list = kitOf.get(key); if (!list) return;
    mtx.makeScale(0, 0, 0);
    for (const [m, j] of list) { m.setMatrixAt(j, mtx); m.instanceMatrix.needsUpdate = true; }
  };
  if (TOWN_NEW) {
    const K = { parapet: [], coping: [], cabin: [], cabTank: [], ac: [], solar: [] };
    const add = (kind, key, x, y, z, yaw, sx, sy, sz, col, pitch = 0) => K[kind].push([key, x, y, z, yaw, sx, sy, sz, col, pitch]);
    const grey = new THREE.Color(0xc9ccce), blue = new THREE.Color(0x1d2b45), white = new THREE.Color(0xe9e6df);
    for (const [t, { items, tints }] of Object.entries(imps)) {
      const b = bake[t], base = b.avg ?? new THREE.Color(0.7, 0.68, 0.64);
      items.forEach(([x, z, yaw, sx, sy, sz], i) => {
        const key = t + ':' + i, W = b.size.x * sx, D = b.size.z * sz, H = b.size.y * sy, c = Math.cos(yaw), s1 = Math.sin(yaw);
        if (W < 6 || D < 6) return;
        const at = (u, v) => [x + u * c + v * s1, z - u * s1 + v * c];
        const wall = base.clone().multiply(tints[i]).multiplyScalar(1.04);
        // the parapet (0.9 m, flush with the walls) and its paler coping
        const th = 0.22, ph = 0.9;
        for (const [u, v, w, d] of [[0, D / 2 - th / 2, W, th], [0, -D / 2 + th / 2, W, th], [W / 2 - th / 2, 0, th, D - 2 * th], [-W / 2 + th / 2, 0, th, D - 2 * th]]) {
          const [px, pz] = at(u, v);
          add('parapet', key, px, H, pz, yaw, w, ph, d, wall);
          add('coping', key, px, H + ph, pz, yaw, w + 0.06, 0.07, d + 0.06, white);
        }
        // the stair cabin, in a corner, on anything over two storeys; the tanks on its roof, half the time
        if (H > 7 && rnd() < 0.75) {
          const cw = 3.0 + rnd() * 0.8, cd = 3.4 + rnd() * 0.8, ch = 2.6, su = rnd() < 0.5 ? -1 : 1, sv = rnd() < 0.5 ? -1 : 1;
          const cu = su * (W / 2 - cw / 2 - 0.9), cv = sv * (D / 2 - cd / 2 - 0.9), [cx, cz] = at(cu, cv);
          add('cabin', key, cx, H, cz, yaw, cw, ch, cd, wall.clone().multiplyScalar(0.96));
          if (rnd() < 0.5) for (let k = 1 + (rnd() < 0.5); k > 0; k--) { const [tx, tz] = at(cu + (k - 1.5) * 1.3, cv); add('cabTank', key, tx, H + ch, tz, 0, 0.75, 0.75, 0.75, rnd() < 0.85 ? new THREE.Color(0.07, 0.075, 0.08) : new THREE.Color(0.85, 0.85, 0.82)); }
        }
        // AC units along the parapet
        for (let k = (rnd() * 4) | 0; k > 0; k--) {
          const side = (rnd() * 4) | 0, f = rnd() - 0.5;
          const [u, v, r2] = side === 0 ? [f * (W - 3), D / 2 - 0.65, 0] : side === 1 ? [f * (W - 3), -D / 2 + 0.65, 0] : side === 2 ? [W / 2 - 0.65, f * (D - 3), Math.PI / 2] : [-W / 2 + 0.65, f * (D - 3), Math.PI / 2];
          const [ax, az] = at(u, v);
          add('ac', key, ax, H, az, yaw + r2, 0.95, 0.65, 0.38, grey);
        }
        // solar panels on some of the bigger roofs, in rows tilted to the south (+z), squared to the building
        if (W > 11 && D > 11 && rnd() < 0.24) {
          const q4 = Math.PI / 2, th2 = yaw - Math.round(yaw / q4) * q4;   // (the building's axis nearest the south)
          const nu = Math.max(1, Math.floor((W - 5) / 1.15)) | 0, nv = Math.max(1, Math.floor((D - 6) / 2.6)) | 0;
          for (let a2 = 0; a2 < Math.min(nu, 10); a2++) for (let b2 = 0; b2 < Math.min(nv, 3); b2++) {
            const [qx, qz] = at((a2 - (Math.min(nu, 10) - 1) / 2) * 1.15, (b2 - (Math.min(nv, 3) - 1) / 2) * 2.6);
            add('solar', key, qx, H + 0.55, qz, th2, 1.05, 0.05, 1.7, blue, 0.32);
          }
        }
      });
    }
    const GEO = {
      parapet: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), coping: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      cabin: mergeGeometries([new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.BoxGeometry(1.08, 0.06, 1.08).translate(0, 1.03, 0)]),
      cabTank: mergeGeometries([new THREE.CylinderGeometry(0.62, 0.66, 1.25, 10).translate(0, 1.05, 0), new THREE.BoxGeometry(1.5, 0.42, 1.5).translate(0, 0.21, 0)]),
      ac: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), solar: new THREE.BoxGeometry(1, 1, 1),
    };
    const MATS = {
      parapet: boxPhoto('acg_render', 3), coping: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      cabin: boxPhoto('acg_render', 3), cabTank: new THREE.MeshStandardMaterial({ roughness: 0.55 }),
      ac: new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), solar: new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.6, envMapIntensity: 1.3 }),
    };
    const eu = new THREE.Euler(0, 0, 0, 'YXZ');
    for (const [kind, list] of Object.entries(K)) {
      if (!list.length) continue;
      const m = new THREE.InstancedMesh(GEO[kind], MATS[kind], list.length);
      list.forEach(([key, x, y, z, yaw, sx, sy, sz, col, pitch], j) => {
        m.setMatrixAt(j, mtx.compose(p.set(x, y, z), q.setFromEuler(eu.set(pitch, yaw, 0)), s3.set(sx, sy, sz)));
        m.setColorAt(j, col);
        if (!kitOf.has(key)) kitOf.set(key, []);
        kitOf.get(key).push([m, j]);
      });
      m.castShadow = kind === 'cabin' || kind === 'parapet'; m.receiveShadow = true; m.frustumCulled = false;
      o.scene.add(m);
    }
  }
  /** Which buildings are drawn as their real models: the ones nearest the camera's path, chosen once (main.js passes
   *  points along the scroll's camera path) and never changed after, so no building ever changes shape as the camera
   *  moves (swapping by the camera's distance made them pop between box and model mid-flight). Their roof tanks go:
   *  the models have their own roofs. */
  /** Clear the camera's way: any building whose box a point of the camera's path passes through (with a margin) is
   *  taken out, with its roof tanks. Done once, with the scroll's whole path, before fixReal. */
  const gone = {};
  const hideTanks = (t, i) => {
    hideKit(t + ':' + i);
    const di = decalOf.get(t + ':' + i);
    if (di !== undefined && decalMesh) { mtx.makeScale(0, 0, 0); decalMesh.setMatrixAt(di, mtx); decalMesh.instanceMatrix.needsUpdate = true; }
    const tk = tankOf.get(t + ':' + i);
    if (!tk || !tankMesh) return;
    mtx.makeScale(0, 0, 0);
    for (let j = tk[0]; j < tk[0] + tk[1]; j++) tankMesh.setMatrixAt(j, mtx);
    tankMesh.instanceMatrix.needsUpdate = true;
  };
  function clearPath(points) {
    let n = 0;
    const lots = clearPath.lots = [];   // what's left where a building was taken out: [x, z, yaw, w, d, how high the camera passes]
    for (const [t, rec] of Object.entries(imps)) {
      const b = bake[t];
      rec.items.forEach(([x, z, yaw, sx, sy, sz], i) => {
        const top = b.size.y * sy + 10, r = 0.5 * Math.hypot(b.size.x * sx, b.size.z * sz) + 12;
        let hit = false, lowY = Infinity;
        for (const pt of points) {
          if ((pt.x - x) ** 2 + (pt.z - z) ** 2 < r * r) { lowY = Math.min(lowY, pt.y); if (pt.y < top) hit = true; }
        }
        if (hit) { (gone[t] ??= new Set()).add(i); hideTanks(t, i); n++; lots.push([x, z, yaw, b.size.x * sx + 4, b.size.z * sz + 4, lowY, t, +(b.size.y * sy).toFixed(1)]); }
      });
    }
    // the lots left behind were bare paving, and the opening view looks straight down on them: each becomes a small
    // park (lawn, and trees where the camera passes high enough) or a paved square with a tree or two
    if (lots.length) {
      clearPlots(lots.map(([x, z, yaw, w, d]) => [x, z, yaw, w / 2 + 4, d / 2 + 4]));   // (its wall and cars go with it)
      // (always a lawn, the same green as the town's gardens, over the whole plot: a paved square there read as a plot
      // whose building was missing). The plot's own ground is recoloured; a building that had no plot gets a lawn laid.
      const green = (c2) => c2.setRGB(0.27, 0.38, 0.19), loose = [], col2 = new THREE.Color();
      for (const lt of lots) {
        const i = pads.findIndex(([px, pz]) => Math.hypot(px - lt[0], pz - lt[1]) < 4);
        if (i >= 0 && padMesh) { pads[i][4] = true; padMesh.setColorAt(i, green(col2)); lt[2] = pads[i][2]; lt[3] = lt[4] = pads[i][3]; } else loose.push(lt);   // (the garden fills the whole plot)
      }
      if (padMesh?.instanceColor) padMesh.instanceColor.needsUpdate = true;
      if (loose.length && padMesh) {
        const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), padMesh.material, loose.length);
        loose.forEach(([x, z, yaw, w, d], k) => { m.setMatrixAt(k, mtx.compose(p.set(x, 0.032, z), q.setFromEuler(e.set(0, yaw, 0)), s3.set(w, 1, d))); m.setColorAt(k, green(col2)); });
        m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m);
      }
      // where the camera passes too low for trees, the lot is a little garden instead of a bare lawn: a clipped hedge
      // round it (gaps in the middle of each side) and paved paths crossing it
      const low = lots.filter((lt) => lt[5] - 14 < 0);
      if (low.length) {
        const hedges = [], paths = [];
        for (const [x, z, yaw, w, d] of low) {
          const c = Math.cos(yaw), s1 = Math.sin(yaw), at = (u, v) => [x + u * c + v * s1, z - u * s1 + v * c];
          const hw = w / 2 - 0.8, hd = d / 2 - 0.8, gap = 1.6;
          for (const sg of [-1, 1]) {
            for (const half of [-1, 1]) {
              const lu = (hw - gap) / 2, cu = half * (gap + lu);   // a run along u (on the v = ±hd side), either side of the gap
              hedges.push([...at(cu, sg * hd), yaw, lu * 2, 0.9]);
              const lv = (hd - gap) / 2, cv = half * (gap + lv);   // and along v (on the u = ±hw side)
              hedges.push([...at(sg * hw, cv), yaw, 0.9, lv * 2]);
            }
          }
          paths.push([x, z, yaw, w - 1.6, 2.4], [x, z, yaw, 2.4, d - 1.6]);
        }
        const hm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.1, 1).translate(0, 0.55, 0), new THREE.MeshStandardMaterial({ color: 0x3f5c2c, roughness: 0.95 }), hedges.length);
        hedges.forEach(([x, z, yaw, a, b2], k) => hm.setMatrixAt(k, mtx.compose(p.set(x, 0.03, z), q.setFromEuler(e.set(0, yaw, 0)), s3.set(Math.max(0.1, a), 1, Math.max(0.1, b2)))));
        const pm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb8b0a2, roughness: 0.95 }), paths.length);
        paths.forEach(([x, z, yaw, a, b2], k) => pm.setMatrixAt(k, mtx.compose(p.set(x, 0.045, z), q.setFromEuler(e.set(0, yaw, 0)), s3.set(a, 1, b2))));
        for (const m of [hm, pm]) { m.receiveShadow = true; m.frustumCulled = false; o.scene.add(m); }
        hm.castShadow = true;
      }
      const kinds = lots.map(() => true);
      lots.forEach(([x, z, yaw, w, d, lowY], k) => {
        const room = lowY - 14;                                   // (the trees stay well under the camera)
        if (room < 0) return;
        const c = Math.cos(yaw), s1 = Math.sin(yaw), nT = kinds[k] ? 2 + ((w * d / 300) | 0) : 1 + (rnd() < 0.5);
        for (let j = 0; j < Math.min(nT, 6); j++) { const u = (rnd() - 0.5) * w * 0.75, v = (rnd() - 0.5) * d * 0.75; o.tree(x + u * c + v * s1, z - u * s1 + v * c, rnd() < 0.3); }
      });
    }
    return n;
  }
  function fixReal(points) {
    const R2 = C.nearRadius * C.nearRadius, cand = [];
    for (const [t, { items, real }] of Object.entries(imps)) {
      if (!real.length) continue;
      for (let i = 0; i < items.length; i++) {
        if (gone[t]?.has(i)) continue;
        let d = Infinity;
        for (const pt of points) { const dd = (items[i][0] - pt.x) ** 2 + (items[i][1] - pt.z) ** 2; if (dd < d) d = dd; }
        if (d < R2) cand.push([d, t, i]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    const sets = {};
    let chosen = 0;
    for (const [, t, i] of cand) {
      if (chosen >= C.realMax) break;
      const set = (sets[t] ??= new Set());
      if (set.size < Math.min(C.nearMax, imps[t].real[0].instanceMatrix.count)) { set.add(i); chosen++; }
    }
    let n = 0;
    for (const [t, rec] of Object.entries(imps)) {
      const ns = sets[t];
      if (!ns && !gone[t]) continue;
      let k = 0, r = 0;
      rec.items.forEach(([x, z, yaw, sx, sy, sz], i) => {
        if (gone[t]?.has(i)) return;                     // (cleared out of the camera's way)
        mtx.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, yaw, 0)), s3.set(sx, sy, sz));
        if (ns?.has(i)) {
          for (const pm of rec.real) pm.setMatrixAt(r, mtx);
          r++; n++;
          const tk = tankOf.get(t + ':' + i);
          if (tk && tankMesh) { mtx.makeScale(0, 0, 0); for (let j = tk[0]; j < tk[0] + tk[1]; j++) tankMesh.setMatrixAt(j, mtx); }
          hideKit(t + ':' + i);
        } else { rec.m.setMatrixAt(k, mtx); rec.m.setColorAt(k, rec.tints[i]); k++; }
      });
      rec.m.count = k; rec.m.instanceMatrix.needsUpdate = true; rec.m.instanceColor.needsUpdate = true;
      for (const pm of rec.real) { pm.count = r; pm.instanceMatrix.needsUpdate = true; }
    }
    if (tankMesh) tankMesh.instanceMatrix.needsUpdate = true;
    return n;
  }

  // ---- lakes: irregular water with a bank of trees
  const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x2c4f63, roughness: 0.08, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.2 });
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x6f8a4a, roughness: 1 });
  mark('impostors+tanks');
  for (const [x, z, r] of water) {
    const pts = []; for (let k = 0; k < 40; k++) { const a = k / 40 * Math.PI * 2, rr = r * (1 + 0.18 * Math.sin(a * 3 + x) + 0.1 * Math.sin(a * 5 + z)); pts.push(new THREE.Vector2(x + Math.cos(a) * rr, -(z + Math.sin(a) * rr))); }
    const bank = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map((v) => new THREE.Vector2(x + (v.x - x) * 1.18, -z + (v.y + z) * 1.18)))).rotateX(-Math.PI / 2).translate(0, 0.035, 0), bankMat);
    const lake = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)).rotateX(-Math.PI / 2).translate(0, 0.045, 0), waterMat);
    bank.receiveShadow = lake.receiveShadow = true;
    o.scene.add(bank, lake);
    for (let k = 0; k < 18; k++) { const a = rnd() * Math.PI * 2, rr = r * 1.32; o.tree(x + Math.cos(a) * rr, z + Math.sin(a) * rr, rnd() < 0.4); }
  }
  // ---- football grounds: a pitch with its markings, goals and four floodlights
  const pitchMat = new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 1 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
  const lightPole = mergeGeometries([new THREE.CylinderGeometry(0.25, 0.35, 24, 6).translate(0, 12, 0), new THREE.BoxGeometry(3, 1.6, 0.4).translate(0, 24, 0)]);
  for (const [x, z, yaw] of fields) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; o.scene.add(g);
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(112, 76).rotateX(-Math.PI / 2).translate(0, 0.04, 0), pitchMat); turf.receiveShadow = true; g.add(turf);
    // stripes in the mowing
    for (let k = -5; k <= 5; k += 2) g.add(new THREE.Mesh(new THREE.PlaneGeometry(9.5, 68).rotateX(-Math.PI / 2).translate(k * 9.5, 0.045, 0), new THREE.MeshStandardMaterial({ color: 0x5a9842, roughness: 1 })));
    const L2 = (ax, az, bx, bz) => { const len = Math.hypot(bx - ax, bz - az); const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.14).rotateX(-Math.PI / 2).rotateY(Math.atan2(-(bz - az), bx - ax)).translate((ax + bx) / 2, 0.05, (az + bz) / 2), postMat); g.add(m); };
    L2(-52, -34, 52, -34); L2(-52, 34, 52, 34); L2(-52, -34, -52, 34); L2(52, -34, 52, 34); L2(0, -34, 0, 34);
    for (let k = 0; k < 32; k++) { const a0 = k / 32 * Math.PI * 2, a1 = (k + 1) / 32 * Math.PI * 2; L2(Math.cos(a0) * 9.15, Math.sin(a0) * 9.15, Math.cos(a1) * 9.15, Math.sin(a1) * 9.15); }
    for (const s of [-1, 1]) {
      L2(s * 52, -20.15, s * 35.5, -20.15); L2(s * 35.5, -20.15, s * 35.5, 20.15); L2(s * 35.5, 20.15, s * 52, 20.15);   // penalty area
      L2(s * 52, -9.15, s * 46.5, -9.15); L2(s * 46.5, -9.15, s * 46.5, 9.15); L2(s * 46.5, 9.15, s * 52, 9.15);        // goal area
      const goal = new THREE.Group(); goal.position.set(s * 52.6, 0, 0); g.add(goal);
      for (const zz of [-3.66, 3.66]) goal.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.44, 0.12).translate(0, 1.22, zz), postMat));
      goal.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 7.44).translate(0, 2.44, 0), postMat));
    }
    for (const [lx, lz] of [[-58, -42], [58, -42], [-58, 42], [58, 42]]) { const m = new THREE.Mesh(lightPole, postMat); m.position.set(lx, 0, lz); m.castShadow = true; g.add(m); }
  }
  console.info('city built in', Math.round(performance.now() - t0), 'ms:', total, 'buildings,', sheds.length, 'sheds,', fields.length, 'football grounds,', water.length, 'lakes,', parked.length, 'cars on the street');
  /** why a spot was or wasn't built on (debug) */
  const probe = (x, z, room = 20) => ({ town: +townAt(x, z).toFixed(2), free: occFree?.(x, z, room * 0.5 + 1.5), blocked: blocked(x, z, room * 0.5 + 2), avenue: nearAvenue(x, z, room * 0.5 + 10), area: inArea(x, z), map: inMap(x, z), road: nearRoad(x, z, 40)?.d });
  /** every building's rectangle on the ground as it stands (not those cleared from the camera's path), the sheds and
   *  shop rows too: [x, z, yaw, w, d], for the loading screen's map (main.js streetNet) */
  function footprints() {
    const out = [];
    for (const [t, rec] of Object.entries(imps)) { const b = bake[t]; rec.items.forEach(([x, z, yaw, sx, , sz], i) => { if (!gone[t]?.has(i)) out.push([x, z, yaw, b.size.x * sx, b.size.z * sz]); }); }
    for (const [x, z, yaw, L2, W2] of sheds) out.push([x, z, yaw, L2, W2]);
    for (const [x, z, yaw, len, dep] of shops) out.push([x, z, yaw, len, dep]);
    return out;
  }
  /** the same with heights, for the town as plain boxes (boxcity.js): [x, z, yaw, w, d, h, kind] */
  function boxes() {
    const out = [];
    for (const [t, rec] of Object.entries(imps)) { const b = bake[t]; rec.items.forEach(([x, z, yaw, sx, sy, sz], i) => { if (!gone[t]?.has(i)) out.push([x, z, yaw, b.size.x * sx, b.size.z * sz, b.size.y * sy, 0]); }); }
    for (const [x, z, yaw, L2, W2, H] of sheds) out.push([x, z, yaw, L2, W2, H, 1]);
    for (const [x, z, yaw, len, dep, h] of shops) out.push([x, z, yaw, len, dep, h, 2]);
    return out;
  }
  /** (debug) plots with a boundary wall still standing but nothing built on them: [x, z, size] */
  function emptyFenced() {
    const zero = new THREE.Matrix4(), m4 = new THREE.Matrix4();
    const stands = (x, z, r) => {
      for (const [t, rec] of Object.entries(imps)) for (let i = 0; i < rec.items.length; i++) { const it = rec.items[i]; if (!gone[t]?.has(i) && Math.hypot(it[0] - x, it[1] - z) < r) return true; }
      return [...shops, ...sheds].some(([sx, sz]) => Math.hypot(sx - x, sz - z) < r);
    };
    const out = [];
    for (const [x, z, , size, lawn] of pads) {
      if (lawn) continue;
      const wallNear = walls.some(([wx, wz], i) => Math.abs(Math.hypot(wx - x, wz - z) - size / 2) < size * 0.35 && (wallMesh?.getMatrixAt(i, m4), !m4.equals(zero)));
      if (wallNear && !stands(x, z, size * 0.5)) out.push([Math.round(x), Math.round(z), Math.round(size)]);
    }
    return out;
  }
  /** (debug) what stands within r of (x, z) */
  const near = (x, z, r = 30) => ({
    items: Object.entries(imps).flatMap(([t, rec]) => rec.items.map((it, i) => [t, i, Math.round(it[0]), Math.round(it[1]), +it[3].toFixed(2), +it[4].toFixed(2), gone[t]?.has(i) ? 'gone' : '', Math.round(Math.hypot(it[0] - x, it[1] - z))]).filter((q) => q[7] < r)),
    pads: pads.filter(([px, pz]) => Math.hypot(px - x, pz - z) < r).map((q) => q.map((v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))),
    walls: walls.filter(([wx, wz]) => Math.hypot(wx - x, wz - z) < r).length,
  });
  return { clearPath, fixReal, attachReal, probe, footprints, boxes, emptyFenced, near, streetLines: lit, roadNet: net };
}
