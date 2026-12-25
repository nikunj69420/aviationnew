// The town as plain boxes: airside's city. Its layout (every building's place and size, the streets, the trees) is the
// full city's (city.js), saved once to data/boxcity.bin (main.js __boxExport), so nothing is worked out on the page: a
// 300 KB file, one material, one draw for all the buildings and one for the streets.
//   file: Uint32 buildings, street points, trees; then Int16s:
//   building [x, z (0.25 m), yaw (1/5000 rad), w, d, h (0.1 m), kind 0 block 1 shed 2 shops]
//   streets  [-32768, width (0.1 m)] starts one, then its points [x, z]; tree [x, z, palm]
import * as THREE from 'three';

export function packCity({ b, r, t }) {
  const i = [], u = (v) => Math.max(-32767, Math.min(32767, Math.round(v)));
  for (const [x, z, yaw, w, d, h, k] of b) i.push(u(x * 4), u(z * 4), u(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 5000), u(w * 10), u(d * 10), u(h * 10), k);
  let n = 0;
  for (const [pts, w] of r) { i.push(-32768, u(w * 10)); n++; for (const [x, z] of pts) { i.push(u(x * 4), u(z * 4)); n++; } }
  for (const [x, z, p] of t) i.push(u(x * 4), u(z * 4), p ? 1 : 0);
  const out = new Uint8Array(12 + i.length * 2); new Uint32Array(out.buffer, 0, 3).set([b.length, n, t.length]); new Int16Array(out.buffer, 12).set(i);
  return out;
}
function unpack(buf) {
  const [nb, nr, nt] = new Uint32Array(buf, 0, 3), a = new Int16Array(buf, 12), b = [], r = [], t = []; let i = 0;
  for (let k = 0; k < nb; k++, i += 7) b.push([a[i] / 4, a[i + 1] / 4, a[i + 2] / 5000, a[i + 3] / 10, a[i + 4] / 10, a[i + 5] / 10, a[i + 6]]);
  for (let k = 0; k < nr; k++, i += 2) { if (a[i] === -32768) r.push([[], a[i + 1] / 10]); else r[r.length - 1][0].push([a[i] / 4, a[i + 1] / 4]); }
  for (let k = 0; k < nt; k++, i += 3) t.push([a[i] / 4, a[i + 1] / 4, a[i + 2] === 1]);
  return { b, r, t };
}

// painted plaster, dusty: creams, sand, pale pink, pale blue, concrete
const WALLS = ['#e2dccd', '#d9ccb2', '#cfb999', '#d3c9b8', '#c9c6bf', '#cdb0a0', '#b9c2c6', '#ded3c4', '#c4a98c', '#d8d6cf'].map((c) => new THREE.Color(c));
const STEEL = ['#9aa0a6', '#8b939b', '#7f97ab', '#a4826f', '#93a394'].map((c) => new THREE.Color(c));

/** the buildings' one material: storeys and windows drawn on the box in its own metres (fading to their average with
 *  distance, so nothing shimmers), glossy panes, darker shopfronts and grime at the foot, a grey roof with a kerb */
function boxMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; varying vec3 vBP; varying vec3 vBN; varying vec3 vBS; varying float vBK;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vBP = position * vBS; vBN = normal; vBK = aKind;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBP; varying vec3 vBN; varying vec3 vBS; varying float vBK; float bGlass = 0.0;
      float bBand(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 an = abs(vBN);
        if (an.y > 0.5) {
          vec2 e = vBS.xz * 0.5 - abs(vBP.xz); float kerb = 1.0 - smoothstep(0.25, 0.6, min(e.x, e.y));
          diffuseColor.rgb = vBK > 0.5 && vBK < 1.5 ? diffuseColor.rgb * 0.92 : mix(vec3(0.33, 0.32, 0.3) + 0.12 * diffuseColor.rgb, diffuseColor.rgb * 0.85, kerb);
        } else {
          float len = an.x > an.z ? vBS.z : vBS.x, u = (an.x > an.z ? vBP.z : vBP.x) + len * 0.5, y = vBP.y;
          if (vBK > 0.5 && vBK < 1.5) {                                             // a shed: ribbed steel
            float r = u / 0.9, f = clamp(1.0 - fwidth(r) * 1.6, 0.0, 1.0); diffuseColor.rgb *= 1.0 - 0.12 * f * step(0.72, fract(r));
          } else {
            float bays = max(1.0, floor(len / 3.3)), rows = max(1.0, floor(vBS.y / 3.2)), c = u / len * bays, r = y / vBS.y * rows;
            float wc = fwidth(c), wr = fwidth(r), far = smoothstep(0.35, 0.9, max(wc, wr)), top = step(rows - 0.02, r + 0.06);
            float win = bBand(fract(c), 0.24, 0.76, max(0.01, wc * 0.6)) * bBand(fract(r), 0.34, 0.8, max(0.01, wr * 0.6));
            win = mix(win, 0.24, far);
            float id = fract(sin(dot(floor(vec2(c, r)) + floor(vBS.xz), vec2(12.9898, 78.233))) * 43758.5453);
            float slab = 1.0 - smoothstep(0.05, 0.05 + max(0.02, wr), fract(r));
            diffuseColor.rgb *= 1.0 - 0.16 * slab * (1.0 - far);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.13, 0.17) * mix(0.7 + 0.8 * id, 1.1, far), win);
            bGlass = win;
            if (r < 1.0 && rows > 1.5) diffuseColor.rgb *= 0.74;                     // (the shops along the street)
          }
          diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 5.0, y);
        }
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, bGlass * 0.8);');
  };
  m.customProgramCacheKey = () => 'box-city-1';
  return m;
}

/** @param o { scene, buf, roadMat, tree(x, z, palm) }  a generator, like city.js citySteps */
export function* boxCitySteps({ scene, buf, roadMat, tree }) {
  const { b, r, t } = unpack(buf);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // the buildings, and on the taller flat roofs a stair cabin
  const all = b.slice();
  for (const [x, z, yaw, w, d, h, k] of b) {
    if (k !== 0 || h < 9 || Math.min(w, d) < 8) continue;
    const u = (rnd() - 0.5) * (w - 5), v = (rnd() - 0.5) * (d - 5), c = Math.cos(yaw), s = Math.sin(yaw);
    all.push([x + u * c + v * s, z - u * s + v * c, yaw, 3 + rnd() * 1.5, 3 + rnd(), 2.4 + rnd(), 3, h]);
  }
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), kind = new Float32Array(all.length);
  const m = new THREE.InstancedMesh(geo, boxMaterial(), all.length), mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < all.length; i++) {
    const [x, z, yaw, w, d, h, k, y = 0] = all[i];
    m.setMatrixAt(i, mtx.compose(p.set(x, y, z), q.setFromAxisAngle(up, yaw), sc.set(w, h, d)));
    c.copy(k === 1 ? STEEL[(rnd() * STEEL.length) | 0] : WALLS[(rnd() * WALLS.length) | 0]).multiplyScalar(0.78 + rnd() * 0.24);
    m.setColorAt(i, c); kind[i] = k === 3 ? 1 : k;
    if (i % 1500 === 1499) yield;
  }
  geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kind, 1));
  m.name = 'box-city'; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
  yield;
  // the streets, all in one flat mesh
  let n = 0, f = 0; for (const [pts] of r) if (pts.length > 1) { n += pts.length * 2; f += (pts.length - 1) * 6; }
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), nor = new Float32Array(n * 3), idx = new Uint32Array(f); let k = 0, j = 0;
  for (const [pts, w] of r) {
    if (pts.length < 2) continue;
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], e = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, nx = -(e[1] - a[1]) / L * w / 2, nz = (e[0] - a[0]) / L * w / 2;
      if (i) { s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); idx.set([k - 2, k, k - 1, k - 1, k, k + 1], j); j += 6; }
      pos.set([pts[i][0] - nx, 0.03, pts[i][1] - nz, pts[i][0] + nx, 0.03, pts[i][1] + nz], k * 3); uv.set([0, s / 10, w / 10, s / 10], k * 2); nor.set([0, 1, 0, 0, 1, 0], k * 3); k += 2;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  { // (facing up, whichever way the triangles were wound)
    const ax = pos[idx[1] * 3] - pos[idx[0] * 3], az = pos[idx[1] * 3 + 2] - pos[idx[0] * 3 + 2], bx = pos[idx[2] * 3] - pos[idx[0] * 3], bz = pos[idx[2] * 3 + 2] - pos[idx[0] * 3 + 2];
    if (az * bx - ax * bz < 0) idx.reverse(); }
  const roads = new THREE.Mesh(g, roadMat); roads.receiveShadow = true; roads.name = 'box-streets'; scene.add(roads);
  for (const [x, z, palm] of t) tree(x, z, palm);
  return { roadNet: r, footprints: () => b.map(([x, z, yaw, w, d]) => [x, z, yaw, w, d]) };
}
