// The land beyond the city, out to the haze: what you see towards the horizon from the airport.
// The town (town.js, city.js) and its paved ground stop 2 to 3 km out; past that, north-west India's edge-of-Delhi country:
//  - a patchwork of fields on the ground (wheat, ripening and mustard yellows, ploughed earth, fallow), in strips
//    whose grid turns a little from one estate to the next, with darker bunds and tracks between them, and a dusty
//    scrub fringe where the city gives way;
//  - villages: compact clusters of low flat-roofed houses in the colours of the plains (whitewash, cream, pink, brick);
//  - two satellite towns on the skyline, tower blocks in hazy silhouette (the way Gurugram and Dwarka stand off IGI);
//  - trees: clumps round the villages, lines along the field edges, a few orchards.
// Everything is instanced (a handful of draw calls) and casts no shadows; the scene's fog does the distance.
import * as THREE from 'three';
import { townAt } from './town.js';

const srgb = (hex) => new THREE.Color(hex);   // (THREE.Color converts sRGB hex to the working, linear space)

/**
 * @param o.scene
 * @param o.grassMat   the grass material (its texture gives the fields their near detail)
 * @param o.area       area(x0, x1, z0, z1, mat, y, tile): lays a ground surface
 * @param o.city       {x0, x1, z0, z1}: the paved city's rectangle; the countryside starts at its edge
 */
/** The fields' colour at a point of the ground (world x, z), in GLSL: estates ~900 m across with their field grid
 *  turned a little, rows of long narrow fields in the crops of the plains, bunds and dirt tracks between them. Shared:
 *  the town's ground (main.js) turns into these same fields where the town runs out, so there's no seam. */
export const FIELDS_GLSL = `
  float fH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(fH(i), fH(i + vec2(1, 0)), u.x), mix(fH(i + vec2(0, 1)), fH(i + vec2(1, 1)), u.x), u.y); }
  vec3 fieldLin(vec3 c) { return pow(c, vec3(2.2)); }
  vec3 fieldColour(vec2 P) {
    vec2 ec = floor(P / 900.0);
    float ea = (fH(ec) - 0.5) * 0.7, ca = cos(ea), sa = sin(ea);
    vec2 q = mat2(ca, -sa, sa, ca) * P;
    float rowH = mix(110.0, 190.0, fH(ec + 3.1));
    float row = floor(q.y / rowH);
    float fw = mix(38.0, 150.0, fH(vec2(row, 7.0) + ec));
    float qx = q.x + fH(vec2(row, 3.0) + ec) * 300.0;
    float col = floor(qx / fw);
    float r = fH(vec2(col, row) + ec * 97.0);
    vec3 c = r < 0.30 ? vec3(0.40, 0.54, 0.24)        // young wheat
           : r < 0.40 ? vec3(0.72, 0.65, 0.34)        // mustard in flower / ripe wheat
           : r < 0.48 ? vec3(0.66, 0.60, 0.38)        // stubble
           : r < 0.64 ? vec3(0.50, 0.41, 0.31)        // ploughed earth
           : r < 0.82 ? vec3(0.53, 0.56, 0.36)        // fallow
                      : vec3(0.30, 0.44, 0.21);       // a dark, tall crop
    c *= 0.9 + 0.2 * fH(vec2(col, row) + 5.0);
    c *= 0.95 + 0.05 * sin(q.y * 1.7 + r * 40.0);
    c *= 0.88 + 0.24 * fN(P / 70.0);
    float ex = min(fract(qx / fw) * fw, (1.0 - fract(qx / fw)) * fw), ez = min(fract(q.y / rowH) * rowH, (1.0 - fract(q.y / rowH)) * rowH);
    c = mix(vec3(0.36, 0.38, 0.24), c, smoothstep(0.8, 3.0, min(ex, ez)));
    c = mix(vec3(0.62, 0.56, 0.44), c, smoothstep(0.0, 4.0, ez - 1.5 + step(0.18, fH(vec2(row, 11.0) + ec)) * 9.0));
    // muted towards one dusty olive, so the patchwork sits back and the airport reads first
    float l = dot(c, vec3(0.3, 0.59, 0.11));
    c = mix(vec3(l) * vec3(1.04, 1.0, 0.86), c, 0.6);
    return c;
  }`;

export function buildOutskirts({ scene, grassMat, area, city, defer = null }) {
  let seed = 4242;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const R = 20000;                                           // how far the ground goes (the fog ends long before)
  const outside = (x, z) => Math.max(city.x0 - x, x - city.x1, city.z0 - z, z - city.z1);   // > 0 outside, metres

  // ---- the fields: the grass material, recoloured per field in its shader
  const fields = grassMat.clone();
  fields.color.set(0xffffff);
  // matte (gpu.js): a clone doesn't carry the grass's MATTE define, and without it the fields took the photo set's
  // half-glossy roughness: toward the low sun the whole countryside shone white. Less specular still than the grass.
  fields.defines = { ...(fields.defines ?? {}), MATTE: '0.080' };
  fields.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vFW;
      ${FIELDS_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        float tex = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        diffuseColor.rgb = fieldLin(fieldColour(vFW)) * (0.8 + 0.5 * smoothstep(0.05, 0.45, tex));
      }`);
  };
  fields.customProgramCacheKey = () => 'outskirts-fields-3';
  // a frame of ground round the city (meeting its paving edge to edge, no overlap)
  for (const [x0, x1, z0, z1] of [[-R, R, city.z1, R], [-R, R, -R, city.z0], [-R, city.x0, city.z0, city.z1], [city.x1, R, city.z0, city.z1]]) {
    area(x0, x1, z0, z1, fields, 0.012, 9);
  }

  // the villages, towns and trees: placed and built later if the caller defers them (main.js does: they're far off,
  // and the scene can show without them)
  const scatter = async (rest = () => {}) => {   // (rest: a breath between its parts, for the page's frames)
  // ---- where things may stand: outside the city, inside the haze, and keeping off the runway's approach lines
  const freeAt = (x, z, pad = 0) => outside(x, z) > 140 + pad && townAt(x, z) < 0.01 && Math.hypot(x, z) < 9800 && !(Math.abs(z + 395) < 260 && Math.abs(x) < 7000);

  // ---- villages: compact clusters of low houses round a lane or two
  const houses = [];   // [x, z, yaw, w, d, h, colourIndex]
  const HOUSE = ['#e9e4d8', '#e2d6bd', '#d9c3a5', '#c98f72', '#b8735a', '#d6c8b0', '#cfd2cf', '#e6cfc0', '#c9b48a'].map(srgb);
  const villages = [];
  for (let tries = 0; villages.length < 110 && tries < 4000; tries++) {
    const a = rnd() * Math.PI * 2, dist = 2800 + Math.pow(rnd(), 0.8) * 6600, x = Math.cos(a) * dist, z = Math.sin(a) * dist;
    if (!freeAt(x, z, 120) || villages.some((v) => Math.hypot(v.x - x, v.z - z) < v.r + 420)) continue;
    villages.push({ x, z, r: 70 + rnd() * 120 + (dist < 4500 ? 40 : 0), yaw: rnd() * Math.PI });
  }
  for (const v of villages) {
    const n = Math.round(v.r * v.r / 260), cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
    for (let i = 0; i < n; i++) {
      // denser in the middle; houses snap to the village's own grid, as lanes do
      const rr = v.r * Math.sqrt(rnd()) * (0.4 + 0.6 * rnd()), aa = rnd() * Math.PI * 2;
      const lu = Math.round(Math.cos(aa) * rr / 11) * 11, lv = Math.round(Math.sin(aa) * rr / 11) * 11;
      const x = v.x + lu * cy - lv * sy, z = v.z + lu * sy + lv * cy;
      if (!freeAt(x, z)) continue;
      const storeys = rnd() < 0.55 ? 1 : rnd() < 0.8 ? 2 : 3;
      houses.push([x, z, v.yaw + (rnd() < 0.15 ? Math.PI / 2 : 0), 6 + rnd() * 6, 6 + rnd() * 5, storeys * 3.2 + 0.6 + rnd() * 0.8, (rnd() * HOUSE.length) | 0]);
    }
    // a few bigger buildings: a school, a temple court, a cold store
    for (let i = 0; i < 2 + rnd() * 3; i++) {
      const x = v.x + (rnd() - 0.5) * v.r * 1.6, z = v.z + (rnd() - 0.5) * v.r * 1.6;
      if (freeAt(x, z)) houses.push([x, z, v.yaw, 18 + rnd() * 22, 12 + rnd() * 14, 5 + rnd() * 5, (rnd() * HOUSE.length) | 0]);
    }
  }
  await rest();
  // sheds and farmhouses scattered in the fields
  for (let i = 0; i < 900; i++) {
    const a = rnd() * Math.PI * 2, dist = 2700 + rnd() * 7000, x = Math.cos(a) * dist, z = Math.sin(a) * dist;
    if (freeAt(x, z)) houses.push([x, z, rnd() * Math.PI, 7 + rnd() * 14, 6 + rnd() * 8, 3.5 + rnd() * 3, (rnd() * HOUSE.length) | 0]);
  }

  await rest();
  // ---- satellite towns: tower blocks on the skyline, in a loose grid with a few landmark towers
  const towers = [];   // [x, z, yaw, w, d, h, colourIndex]
  const TOWER = ['#d8d6cf', '#c9ccd0', '#b9c3cc', '#e0d9cc', '#a9b6c2', '#cdbfae'].map(srgb);
  for (const t of [{ x: -6200, z: 5400, n: 110, r: 1500, top: 140 }, { x: -7600, z: -600, n: 70, r: 1100, top: 85 }, { x: 6900, z: 5600, n: 45, r: 900, top: 70 }]) {
    const yaw = rnd() * 0.5;
    for (let i = 0, tries = 0; i < t.n && tries < t.n * 6; tries++) {
      const u = (rnd() - 0.5) * 2 * t.r, w2 = (rnd() - 0.5) * 2 * t.r * 0.7;
      const x = t.x + u * Math.cos(yaw) - w2 * Math.sin(yaw), z = t.z + u * Math.sin(yaw) + w2 * Math.cos(yaw);
      if (!freeAt(x, z, 200)) continue;
      const core = 1 - Math.min(1, Math.hypot(u, w2) / t.r);
      const h = 24 + Math.pow(rnd(), 1.6) * (t.top - 24) * (0.45 + 0.55 * core);
      towers.push([x, z, yaw + ((rnd() * 2) | 0) * Math.PI / 2, 18 + rnd() * 16, 16 + rnd() * 12, h, (rnd() * TOWER.length) | 0]);
      i++;
    }
  }

  await rest();
  // ---- trees: clumps round each village, lines along field edges, a few orchards
  const trees = [];    // [x, z, radius, height, colourIndex]
  const TREE = ['#3f5a2a', '#4a6631', '#35502a', '#56703a', '#2f4a25'].map(srgb);
  const tree = (x, z, s = 1) => { if (freeAt(x, z, -100)) trees.push([x, z, (3 + rnd() * 3.5) * s, (6 + rnd() * 6) * s, (rnd() * TREE.length) | 0]); };
  for (const v of villages) for (let i = 0; i < 25 + v.r * 0.35; i++) { const a = rnd() * Math.PI * 2, d = v.r * (0.6 + rnd() * 0.9); tree(v.x + Math.cos(a) * d, v.z + Math.sin(a) * d); }
  for (let i = 0; i < 260; i++) {                            // tree lines (a bund, a canal, a road)
    const a = rnd() * Math.PI * 2, dist = 2600 + rnd() * 7200, x = Math.cos(a) * dist, z = Math.sin(a) * dist, dir = rnd() * Math.PI, n = 8 + rnd() * 34;
    for (let k = 0; k < n; k++) tree(x + Math.cos(dir) * k * 13, z + Math.sin(dir) * k * 13, 0.9);
  }
  await rest();
  for (let i = 0; i < 40; i++) {                             // orchards: a small grid of round trees
    const a = rnd() * Math.PI * 2, dist = 2800 + rnd() * 6200, x = Math.cos(a) * dist, z = Math.sin(a) * dist, yaw = rnd() * Math.PI;
    for (let u = 0; u < 6 + rnd() * 6; u++) for (let w = 0; w < 5 + rnd() * 5; w++) {
      const lx = u * 9, lz = w * 9;
      tree(x + lx * Math.cos(yaw) - lz * Math.sin(yaw), z + lx * Math.sin(yaw) + lz * Math.cos(yaw), 0.65);
    }
  }
  for (let i = 0; i < 2500; i++) { const a = rnd() * Math.PI * 2, dist = 2600 + rnd() * 7200; tree(Math.cos(a) * dist, Math.sin(a) * dist); }   // strays

  await rest();
  // ---- the meshes
  const group = new THREE.Group(); group.name = 'outskirts';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // a box whose bottom is darker (grime, and the shadow of the ground), lit by the scene
  const block = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  { const pos = block.attributes.position, col = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { const v = pos.getY(i) > 0.5 ? 1 : 0.72; col.set([v, v, v], i * 3); } block.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const boxes = (list, palette, rough) => {
    const mesh = new THREE.InstancedMesh(block, new THREE.MeshStandardMaterial({ roughness: rough, metalness: 0, vertexColors: true }), list.length);
    list.forEach(([x, z, yaw, w, d, h, ci], i) => {
      mesh.setMatrixAt(i, m4.compose(p.set(x, 0, z), q.setFromAxisAngle(up, yaw), s.set(w, h, d)));
      mesh.setColorAt(i, palette[ci]);
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };
  boxes(houses, HOUSE, 0.95);
  await rest();
  boxes(towers, TOWER, 0.9);   // (at 0.7 the far towers' sunlit faces glinted)
  const crown = new THREE.IcosahedronGeometry(1, 0).translate(0, 1, 0);
  const treeMesh = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), trees.length);
  trees.forEach(([x, z, r, h, ci], i) => {
    treeMesh.setMatrixAt(i, m4.compose(p.set(x, 0, z), q.identity(), s.set(r, h / 2, r)));
    treeMesh.setColorAt(i, TREE[ci]);
  });
  treeMesh.computeBoundingSphere();
  group.add(treeMesh);
  scene.add(group);
  console.log(`outskirts: ${villages.length} villages, ${houses.length} houses, ${towers.length} towers, ${trees.length} trees`);
  };
  if (defer) defer(scatter); else scatter();
}
