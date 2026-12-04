// The passenger terminal, built in code (?terminal=old shows the earlier terminal2 model instead).
// A modern Indian terminal at golden hour: one sweeping roof whose petal-scalloped landside edge reaches out over the
// departures kerb, carried on branching "tree" columns; a full-height glazed landside facade, raked outward, with the
// check-in hall glowing warm behind it; a human-scale glass canopy along the forecourt; sandstone jaali screens on
// the end walls; two glazed airside piers between the contact stands, and an apron-drive jet bridge for each stand
// that docks at the aircraft's front left door and draws back before it pushes.
// Same footprint as the model it replaces: 170 m long, centred on the origin, airside face z = -21.6, landside z = 19.5.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const smoothstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** cubic Hermite through (x, y) keys with finite-difference tangents: the roof's section, landside to airside */
function hermite(keys) {
  const n = keys.length, m = keys.map((_, i) => {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x) => {
    if (x <= keys[0][0]) return keys[0][1] + m[0] * (x - keys[0][0]);
    if (x >= keys[n - 1][0]) return keys[n - 1][1] + m[n - 1] * (x - keys[n - 1][0]);
    let i = 0; while (x > keys[i + 1][0]) i++;
    const [x0, y0] = keys[i], [x1, y1] = keys[i + 1], h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1];
  };
}

function canvasTex(w, h, draw, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

export function buildNewTerminal({ scene, AIR_FACE, maxAniso = 8, movers, traffic, standGse, acLen = 39.5 }) {
  const root = new THREE.Group(); root.name = 'terminal_new';
  const body = new THREE.Group(); body.name = 'terminal_new_body';   // (walls, piers, interior: the footprint)
  root.add(body); scene.add(root);

  // ---------------------------------------------------------------- the roof's shape
  const HALL = { x0: -85, x1: 85, zA: AIR_FACE + 1.4, zL: 19.5 };   // the enclosure: airside wall, landside wall foot
  const LEAN = 2.0;                                                   // the landside glass leans out 2 m at the top
  const sec = hermite([[-31, 18.2], [-14, 21.6], [3, 24.2], [19, 23.1], [31, 20.1], [46, 15.8]]);
  const WAVE = 56;                                                    // crests at x = 0, +-56; troughs over the piers
  const ripple = (x) => Math.cos((2 * Math.PI * x) / WAVE);
  const W = (v) => 97 - 12 * (2 * v - 1) ** 2;                         // half-length: a lens in plan
  const zA = (x) => -28.6 + 2.5 * (x / 97) ** 2 - 1.2 * ripple(x);    // airside edge
  const zL = (x) => 41.6 - 7 * (x / 97) ** 2 + 3.0 * ripple(x);       // landside edge: scalloped petals over the kerb
  const topY = (x, z) => sec(z) + ripple(x) * (0.8 + 1.7 * smoothstep(-30, 45, z)) - 3.5 * (x / 97) ** 4;
  const thick = (u, v) => 0.42 + 1.7 * smoothstep(0, 0.22, Math.min(v, 1 - v)) * smoothstep(0, 0.1, 1 - Math.abs(u));
  const uvAt = (x, z) => { const v = (z - zA(x)) / (zL(x) - zA(x)); return [x / W(Math.min(1, Math.max(0, v))), v]; };
  const soffitY = (x, z) => { const [u, v] = uvAt(x, z); return topY(x, z) - thick(u, v); };

  // ---------------------------------------------------------------- materials
  const aniso = maxAniso;
  const roofTex = canvasTex(512, 512, (g, w, h) => {
    // (one tile is 12 m square: standing seams every metre, a deeper joint every 6 m, panels a shade apart)
    for (let i = 0; i < 12; i++) { const k = 214 + ((i * 7) % 5) * 4; g.fillStyle = `rgb(${k},${k + 3},${k + 6})`; g.fillRect((i * w) / 12, 0, w / 12, h); }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(90,96,104,${0.03 + Math.random() * 0.03})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 40); }
    g.fillStyle = '#8e949b'; for (let i = 0; i < 12; i++) g.fillRect((i * w) / 12, 0, 3, h);
    g.fillStyle = '#f7f8f9'; for (let i = 0; i < 12; i++) g.fillRect((i * w) / 12 + 3, 0, 2, h);
    g.fillStyle = '#6d737a'; g.fillRect(0, 0, 5, h); g.fillRect(w / 2, 0, 5, h); g.fillRect(0, 0, w, 3); g.fillRect(0, h / 2, w, 3);
  }, { aniso });
  const roofMat = new THREE.MeshStandardMaterial({ name: 'tn_roof', map: roofTex, color: 0xffffff, metalness: 0.55, roughness: 0.36 });
  const slats = canvasTex(512, 32, (g, w, h) => {
    const tones = ['#d3a46c', '#c7965e', '#dcb07a', '#bf8c55', '#d0a067'];
    let x = 0, k = 0;
    while (x < w) { g.fillStyle = tones[k++ % tones.length]; g.fillRect(x, 0, 13, h); g.fillStyle = '#3a2414'; g.fillRect(x + 13, 0, 3, h); x += 16; }
  }, { aniso });
  // the soffit: timber slats, washed warm by uplights at dusk (emissive, so it glows in the shade of its own roof)
  const soffitMat = new THREE.MeshStandardMaterial({ name: 'tn_soffit', map: slats, color: 0xffffff, roughness: 0.7, emissive: 0xffd2a0, emissiveMap: slats, emissiveIntensity: 0.26 });
  const fasciaMat = new THREE.MeshStandardMaterial({ name: 'tn_fascia', color: 0xf3f0e9, metalness: 0.35, roughness: 0.35, side: THREE.DoubleSide });
  const skyTopMat = new THREE.MeshStandardMaterial({ name: 'tn_skylight', color: 0x4e5b66, metalness: 0.7, roughness: 0.12, envMapIntensity: 1.6, emissive: 0xffcf8f, emissiveIntensity: 0.22 });
  const skyLowMat = new THREE.MeshStandardMaterial({ name: 'tn_skylight_in', color: 0xfff4e0, emissive: 0xfff0d8, emissiveIntensity: 1.1, side: THREE.DoubleSide });
  const steel = new THREE.MeshStandardMaterial({ name: 'tn_steel', color: 0xeeebe4, metalness: 0.4, roughness: 0.4 });
  const mullionMat = new THREE.MeshStandardMaterial({ name: 'tn_mullion', color: 0x4a4e52, metalness: 0.6, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ name: 'tn_glass', color: 0x8fa9b6, metalness: 0.5, roughness: 0.06, transparent: true, opacity: 0.24, envMapIntensity: 1.6, emissive: 0xffb46a, emissiveIntensity: 0.07, depthWrite: false, side: THREE.DoubleSide });
  const frosted = new THREE.MeshStandardMaterial({ name: 'tn_frosted', color: 0xf6f3ec, roughness: 0.35, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  const concrete = new THREE.MeshStandardMaterial({ name: 'tn_concrete', color: 0xd3ccbf, roughness: 0.85 });
  const darkMat = new THREE.MeshStandardMaterial({ name: 'tn_dark', color: 0x2a2d31, roughness: 0.6, metalness: 0.3 });
  const counterMat = new THREE.MeshStandardMaterial({ name: 'tn_counter', color: 0xe9e3d8, roughness: 0.4, emissive: 0x4a3620, emissiveIntensity: 0.6 });
  // the hall floor: polished stone with pools of warm light (emissive)
  const floorCol = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#cfc5b2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(90,70,50,0.25)'; g.lineWidth = 1;
    for (let i = 0; i <= w; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
  }, { aniso });
  const floorGlow = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (const [cx, cy] of [[64, 64], [192, 192], [192, 64], [64, 192]]) {
      const r = g.createRadialGradient(cx, cy, 0, cx, cy, 70); r.addColorStop(0, '#ffcf96'); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, w, h);
    }
  }, { aniso });
  const floorMat = new THREE.MeshStandardMaterial({ name: 'tn_floor', map: floorCol, roughness: 0.3, metalness: 0.1, emissive: 0xffffff, emissiveMap: floorGlow, emissiveIntensity: 0.45 });
  // sandstone jaali for the end walls: a lattice of eight-pointed stars, lit from behind
  const jaaliDraw = (lit) => (g, w, h) => {
    g.fillStyle = lit ? '#000' : '#c79a62'; g.fillRect(0, 0, w, h);
    g.fillStyle = lit ? '#ffb468' : '#3a2410';
    const star = (cx, cy, r) => {
      g.beginPath();
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, rr = i % 2 ? r * 0.55 : r; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
      g.closePath(); g.fill();
    };
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) star(cx, cy, w * 0.3);
    for (const [cx, cy] of [[w / 2, 0], [0, h / 2], [w, h / 2], [w / 2, h]]) star(cx, cy, w * 0.1);
  };
  const jaaliMat = new THREE.MeshStandardMaterial({ name: 'tn_jaali', map: canvasTex(256, 256, jaaliDraw(false), { aniso }), roughness: 0.85,
    emissive: 0xffffff, emissiveMap: canvasTex(256, 256, jaaliDraw(true), { aniso }), emissiveIntensity: 0.9, side: THREE.DoubleSide });

  // ---------------------------------------------------------------- geometry helpers: everything static is merged by material
  const bins = new Map();
  const add = (mat, geo) => { if (!bins.has(mat)) bins.set(mat, []); bins.get(mat).push(geo); return geo; };
  const dummy = new THREE.Object3D();
  /** a box from a to b (its length along a->b), w wide, h deep */
  const beam = (a, b, w, h) => {
    const len = a.distanceTo(b), g = new THREE.BoxGeometry(w, h, len);
    dummy.position.copy(a).add(b).multiplyScalar(0.5); dummy.up.set(0, 1, 0);
    if (Math.abs(b.x - a.x) < 1e-6 && Math.abs(b.z - a.z) < 1e-6) dummy.up.set(1, 0, 0);
    dummy.lookAt(b); dummy.updateMatrix(); g.applyMatrix4(dummy.matrix); return g;
  };
  const rod = (a, b, r0, r1 = r0, seg = 10) => {
    const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r1, r0, len, seg).rotateX(Math.PI / 2);
    dummy.position.copy(a).add(b).multiplyScalar(0.5); dummy.up.set(0, 1, 0);
    if (Math.abs(b.x - a.x) < 1e-6 && Math.abs(b.z - a.z) < 1e-6) dummy.up.set(1, 0, 0);
    dummy.lookAt(b); dummy.updateMatrix(); g.applyMatrix4(dummy.matrix); return g;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const box = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  /** a surface from a grid of points rows[i][j] (Vector3), with uv(p) */
  const sheet = (rows, uvf, flip = false) => {
    const nI = rows.length, nJ = rows[0].length, pos = [], uv = [], idx = [];
    for (const row of rows) for (const p of row) { pos.push(p.x, p.y, p.z); uv.push(...uvf(p)); }
    for (let i = 0; i < nI - 1; i++) for (let j = 0; j < nJ - 1; j++) {
      const a = i * nJ + j, b = (i + 1) * nJ + j, c = i * nJ + j + 1, d = (i + 1) * nJ + j + 1;
      if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };

  // ---------------------------------------------------------------- the roof
  const NU = 140, NV = 48, top = [], low = [];
  for (let i = 0; i <= NU; i++) {
    const u = -1 + (2 * i) / NU, rt = [], rl = [];
    for (let j = 0; j <= NV; j++) {
      const v = j / NV, x = u * W(v), z = zA(x) + v * (zL(x) - zA(x)), y = topY(x, z);
      rt.push(V(x, y, z)); rl.push(V(x, y - thick(u, v), z));
    }
    top.push(rt); low.push(rl);
  }
  // (rows run along x, columns along z: with x across and z down the page, (a, c, b) faces up)
  add(roofMat, sheet(top, (p) => [p.x / 12, p.z / 12]));
  add(soffitMat, sheet(low, (p) => [p.x / 2.6, p.z / 9], true));
  // the fascia: a thin band all round the edge, top to soffit
  const rim = [];
  for (let i = 0; i <= NU; i++) rim.push([top[i][0], low[i][0]]);
  for (let j = 0; j <= NV; j++) rim.push([top[NU][j], low[NU][j]]);
  for (let i = NU; i >= 0; i--) rim.push([top[i][NV], low[i][NV]]);
  for (let j = NV; j >= 0; j--) rim.push([top[0][j], low[0][j]]);
  add(fasciaMat, sheet(rim, () => [0, 0]));
  // skylights along the three crests: glowing ribbons on top, bright slots in the soffit
  for (const cx of [-WAVE, -WAVE / 2, 0, WAVE / 2, WAVE]) {
    const rT = [], rS = [], hw = cx % WAVE ? 1.1 : 1.8;
    for (const dx of [-hw, hw]) {
      const a = [], b = [];
      for (let z = -19; z <= 31; z += 2) { a.push(V(cx + dx, topY(cx + dx, z) + 0.06, z)); b.push(V(cx + dx, soffitY(cx + dx, z) - 0.04, z)); }
      rT.push(a); rS.push(b);
    }
    add(skyTopMat, sheet(rT, (p) => [p.x, p.z]));
    add(skyLowMat, sheet(rS, (p) => [p.x, p.z], true));
  }

  // ---------------------------------------------------------------- tree columns
  const treeCol = (x, z, { fwd = 4.5, back = 4.5, side = 4.5, trunk = 0.62 } = {}) => {
    const hTop = Math.min(soffitY(x, z) - 7, 13.5), base = V(x, 0, z), knot = V(x, hTop, z);
    add(steel, rod(base, knot, trunk, trunk * 0.72, 14));
    add(steel, new THREE.SphereGeometry(trunk * 0.85, 14, 10).translate(x, hTop, z));
    for (const [dx, dz] of [[side, fwd], [-side, fwd], [side, -back], [-side, -back]]) {
      const end = V(x + dx, soffitY(x + dx, z + dz) + 0.1, z + dz);
      add(steel, rod(knot, end, trunk * 0.5, trunk * 0.32, 10));
    }
  };
  for (const x of [-70, -42, -14, 14, 42, 70]) { treeCol(x, 2); treeCol(x, -12, { fwd: 4, back: 4 }); }
  for (const x of [-84, -56, -28, 0, 28, 56, 84]) treeCol(x, 25, { fwd: 8, back: 4, side: 5, trunk: 0.7 });   // the kerb's colonnade

  // ---------------------------------------------------------------- the landside facade: full-height glass, raked out
  const facZ = (y, x) => HALL.zL + (LEAN * y) / Math.max(1, soffitY(x, HALL.zL + LEAN));
  {
    const rows = [];
    for (let x = HALL.x0; x <= HALL.x1 + 1e-6; x += 2.5) {
      const hT = soffitY(x, HALL.zL + LEAN) + 0.2;
      rows.push([V(x, 0, HALL.zL), V(x, hT, HALL.zL + LEAN)]);
    }
    add(glass, sheet(rows, (p) => [p.x, p.y]));
    for (let x = HALL.x0; x <= HALL.x1 + 1e-6; x += 3.4) {
      const hT = soffitY(x, HALL.zL + LEAN) + 0.1;
      add(mullionMat, beam(V(x, 0, HALL.zL + 0.05), V(x, hT, HALL.zL + LEAN + 0.05), 0.14, 0.32));
    }
    for (let y = 4.5; y < 22; y += 4.5) for (let x = HALL.x0; x < HALL.x1 - 0.1; x += 3.4) {
      const x1 = Math.min(HALL.x1, x + 3.4);
      if (soffitY(x, HALL.zL + LEAN) < y + 0.4 || soffitY(x1, HALL.zL + LEAN) < y + 0.4) continue;
      add(mullionMat, beam(V(x, y, facZ(y, x) + 0.05), V(x1, y, facZ(y, x1) + 0.05), 0.1, 0.24));
    }
  }
  // the airside wall: a solid baggage-hall band, glass above for the gate lounges
  const MEZZ = 5.4;
  {
    add(concrete, box(HALL.x0, HALL.x1, 0, MEZZ, HALL.zA - 0.4, HALL.zA + 0.2));
    for (let x = -78; x <= 78; x += 13) if (Math.abs(Math.abs(x) - 27.5) > 7) add(darkMat, box(x - 2, x + 2, 0, 3.6, HALL.zA - 0.5, HALL.zA - 0.38));   // baggage doors
    add(steel, box(HALL.x0, HALL.x1, MEZZ - 0.3, MEZZ + 0.2, HALL.zA - 0.6, HALL.zA + 0.1));
    const rows = [];
    for (let x = HALL.x0; x <= HALL.x1 + 1e-6; x += 2.5) rows.push([V(x, MEZZ, HALL.zA), V(x, soffitY(x, HALL.zA) + 0.2, HALL.zA)]);
    add(glass, sheet(rows, (p) => [p.x, p.y], true));
    for (let x = HALL.x0; x <= HALL.x1 + 1e-6; x += 3.4) add(mullionMat, beam(V(x, MEZZ, HALL.zA - 0.05), V(x, soffitY(x, HALL.zA) + 0.1, HALL.zA - 0.05), 0.14, 0.3));
  }
  // the end walls: sandstone jaali, glowing from inside
  for (const ex of [HALL.x0, HALL.x1]) {
    const rows = [];
    for (let z = HALL.zA - 0.4; z <= HALL.zL + 0.01; z += 2.0) rows.push([V(ex, 0, z), V(ex, soffitY(ex, z) + 0.2, z)]);
    rows.push([V(ex, 0, HALL.zL), V(ex, soffitY(ex, HALL.zL) + 0.2, HALL.zL)]);
    add(jaaliMat, sheet(rows, (p) => [p.z / 3, p.y / 3], ex < 0));
    add(steel, box(ex - 0.3, ex + 0.3, 0, 0.6, HALL.zA - 0.4, HALL.zL));
  }

  // ---------------------------------------------------------------- inside: the check-in hall, warm at dusk
  add(floorMat, new THREE.PlaneGeometry(HALL.x1 - HALL.x0, HALL.zL - HALL.zA).rotateX(-Math.PI / 2).translate(0, 0.07, (HALL.zA + HALL.zL) / 2));
  {   // (the floor's uvs in metres / 14)
    const g = bins.get(floorMat).at(-1), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 14, p.getZ(i) / 14);
  }
  // the gate-lounge mezzanine along the airside, a glass balustrade with a line of light under its edge
  add(concrete, box(HALL.x0, HALL.x1, MEZZ - 0.6, MEZZ, HALL.zA, -7));
  add(floorMat, box(HALL.x0, HALL.x1, MEZZ, MEZZ + 0.02, HALL.zA, -7));
  add(glass, box(HALL.x0 + 1, HALL.x1 - 1, MEZZ, MEZZ + 1.1, -7.05, -6.95));
  const ledMat = new THREE.MeshStandardMaterial({ name: 'tn_led', color: 0xffffff, emissive: 0xffe2b8, emissiveIntensity: 1.6 });
  add(ledMat, box(HALL.x0 + 1, HALL.x1 - 1, MEZZ - 0.66, MEZZ - 0.56, -7.1, -6.9));
  // shops under the mezzanine, facing the hall
  const shops = canvasTex(1024, 128, (g, w, h) => {
    const cols = ['#f3c27a', '#9ed0c8', '#f6dfb0', '#e9a46a', '#cfe0f0', '#f1d18c', '#e6b7a0', '#bfe3c6'];
    for (let i = 0; i < 8; i++) {
      const x = (i * w) / 8;
      g.fillStyle = '#1c1814'; g.fillRect(x, 0, w / 8, h);
      const r = g.createLinearGradient(0, 30, 0, h); r.addColorStop(0, cols[i]); r.addColorStop(1, '#5a4430');
      g.fillStyle = r; g.fillRect(x + 6, 30, w / 8 - 12, h - 34);
      g.fillStyle = '#fff6e6'; g.fillRect(x + 20, 8, w / 8 - 40, 14);
    }
  }, { aniso });
  shops.wrapT = THREE.ClampToEdgeWrapping;
  const shopMat = new THREE.MeshStandardMaterial({ name: 'tn_shops', map: shops, emissive: 0xffffff, emissiveMap: shops, emissiveIntensity: 0.85, roughness: 0.5 });
  { const g = new THREE.PlaneGeometry(162, 4.2).translate(0, 2.1, -7.6); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 162 / 80); add(shopMat, g); }
  // check-in islands between the column lines, each with a lit header
  const islandMats = ['A', 'B', 'C', 'D', 'E'].map((ch, i) => {
    const t = canvasTex(512, 96, (g, w, h) => {
      g.fillStyle = '#17212b'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffc531'; g.fillRect(14, 16, 64, 64);
      g.fillStyle = '#17212b'; g.font = '700 56px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 46, 50);
      g.fillStyle = '#ffffff'; g.font = '600 40px "Segoe UI", Arial, sans-serif'; g.textAlign = 'left'; g.fillText('CHECK-IN', 100, 34);
      g.fillStyle = '#c9d6e2'; g.font = '400 30px "Nirmala UI", "Segoe UI", sans-serif'; g.fillText(`चेक-इन  ${21 + i * 12}–${32 + i * 12}`, 100, 74);
    }, { aniso });
    t.repeat.set(2, 1);
    return new THREE.MeshStandardMaterial({ name: 'tn_island_' + ch, map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.9, roughness: 0.5 });
  });
  [-56, -28, 0, 28, 56].forEach((x, i) => {
    add(counterMat, box(x - 1.3, x + 1.3, 0, 1.1, -4, 12));
    add(darkMat, box(x - 0.5, x + 0.5, 1.1, 2.4, -4, 12));                       // the baggage belt's housing
    const hdr = box(x - 0.25, x + 0.25, 3.2, 4.6, -3.5, 11.5);
    // (the header's text on both long faces)
    const m = new THREE.Mesh(hdr, [islandMats[i], islandMats[i], darkMat, darkMat, darkMat, darkMat]);
    m.castShadow = false; m.receiveShadow = false; body.add(m);
  });
  // gate lounges in the piers and upstairs: rows of seats (dark), lit ceilings
  for (let x = -78; x <= 78; x += 6) if (Math.abs(Math.abs(x) - 27.5) > 6) add(darkMat, box(x - 2, x + 2, MEZZ, MEZZ + 0.5, -18, -16.8));

  // ---------------------------------------------------------------- entrances and the forecourt canopy
  const signTex = (n) => canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#17212b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffc531'; g.font = '700 64px "Segoe UI", Arial, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText(`GATE ${n}`, 34, h / 2 + 2);
    g.fillStyle = '#ffffff'; g.font = '600 50px "Segoe UI", Arial, sans-serif'; g.textAlign = 'right';
    g.fillText('DEPARTURES', w - 250, h / 2 + 2);
    g.font = '600 50px "Nirmala UI", "Mangal", sans-serif'; g.fillText('प्रस्थान', w - 34, h / 2 + 2);
    g.fillStyle = '#ffc531'; g.fillRect(0, h - 8, w, 8);
  }, { repeat: false, aniso });
  const CANOPY = { y: 5.9, z1: 26.3 };
  [-70, -42, -14, 14, 42, 70].forEach((x, i) => {
    const z0 = HALL.zL + 0.1;
    add(glass, box(x - 3, x + 3, 0, 3.6, z0 + 3.1, z0 + 3.2));
    add(glass, box(x - 3.05, x - 2.95, 0, 3.6, z0, z0 + 3.2)); add(glass, box(x + 2.95, x + 3.05, 0, 3.6, z0, z0 + 3.2));
    add(steel, box(x - 3.2, x + 3.2, 3.6, 4.3, z0, z0 + 3.4));
    add(darkMat, box(x - 0.05, x + 0.05, 0, 3.6, z0 + 3.1, z0 + 3.25));
    const t = signTex(i + 1), sm = new THREE.MeshStandardMaterial({ name: 'tn_sign', map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.0, roughness: 0.5 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.125), sm);
    sign.position.set(x, CANOPY.y + 0.95, CANOPY.z1 + 0.18); root.add(sign);
    root.add(new THREE.Mesh(box(x - 4.6, x + 4.6, CANOPY.y + 0.3, CANOPY.y + 1.6, CANOPY.z1 - 0.1, CANOPY.z1 + 0.15), darkMat));
  });
  // a frosted-glass canopy at door height along the whole forecourt, hung from the facade by tie rods
  {
    const z0 = facZ(CANOPY.y, 0);
    add(frosted, box(-82, 82, CANOPY.y, CANOPY.y + 0.12, z0, CANOPY.z1));
    add(steel, box(-82, 82, CANOPY.y - 0.35, CANOPY.y + 0.25, CANOPY.z1 - 0.3, CANOPY.z1));
    add(ledMat, box(-82, 82, CANOPY.y - 0.4, CANOPY.y - 0.33, CANOPY.z1 - 0.28, CANOPY.z1 - 0.02));
    for (let x = -80; x <= 80; x += 8) {
      add(steel, box(x - 0.08, x + 0.08, CANOPY.y - 0.3, CANOPY.y, z0, CANOPY.z1));
      add(steel, rod(V(x, 10.5, facZ(10.5, x) + 0.1), V(x, CANOPY.y + 0.2, CANOPY.z1 - 0.2), 0.04));
    }
  }

  // ---------------------------------------------------------------- airside piers between the contact stands
  const PIERS = [-27.5, 27.5], PW = 5.5, PIER = { z0: HALL.zA + 0.6, zStraight: -31.5, roof: 11 };
  const pierShape = (cx, grow = 0) => {
    const sh = new THREE.Shape(), r = PW + grow, y0 = -PIER.z0, y1 = -PIER.zStraight;   // (shape y = -world z)
    sh.moveTo(cx - r, y0); sh.lineTo(cx - r, y1);
    sh.absarc(cx, y1, r, Math.PI, 0, true);
    sh.lineTo(cx + r, y0); sh.closePath(); return sh;
  };
  const ext = (shape, y0, h) => new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 20 }).rotateX(-Math.PI / 2).translate(0, y0, 0);
  const pierCeil = new THREE.MeshStandardMaterial({ name: 'tn_pier_ceiling', color: 0xfff1dc, emissive: 0xffc98a, emissiveIntensity: 0.8, side: THREE.DoubleSide });
  for (const cx of PIERS) {
    add(concrete, ext(pierShape(cx), 0, MEZZ));
    add(steel, ext(pierShape(cx, 0.15), MEZZ - 0.3, 0.5));
    add(glass, ext(pierShape(cx, -0.05), MEZZ + 0.2, PIER.roof - MEZZ - 0.2));
    add(fasciaMat, ext(pierShape(cx, 0.9), PIER.roof, 0.7));
    add(pierCeil, new THREE.ShapeGeometry(pierShape(cx, -0.1), 20).rotateX(-Math.PI / 2).translate(0, PIER.roof - 0.06, 0));
    add(floorMat, new THREE.ShapeGeometry(pierShape(cx, -0.1), 20).rotateX(-Math.PI / 2).translate(0, MEZZ + 0.21, 0));
    // mullions round the glass
    const outline = pierShape(cx).getSpacedPoints(26);
    for (const p of outline) if (-p.y < PIER.z0 - 0.5) add(mullionMat, box(p.x - 0.08, p.x + 0.08, MEZZ + 0.2, PIER.roof, -p.y - 0.08, -p.y + 0.08));
    for (let x = cx - 4; x <= cx + 4; x += 2.6) add(darkMat, box(x - 0.9, x + 0.9, MEZZ + 0.2, MEZZ + 0.7, -30, -24));   // seats
  }
  // collect the static parts: one mesh per material
  for (const [mat, list] of bins) {
    const geos = list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
      if (!n.attributes.normal) n.computeVertexNormals();
      if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
      return n;
    });
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.name = mat.name;
    const isRoof = mat === roofMat || mat === soffitMat || mat === fasciaMat || mat === skyTopMat || mat === skyLowMat;
    mesh.castShadow = !mat.transparent && mat !== floorMat && mat !== skyLowMat && mat !== pierCeil;
    mesh.receiveShadow = !mat.transparent && !(mat.emissiveIntensity > 0.85);
    (isRoof || mat === steel ? root : body).add(mesh);
  }

  // ---------------------------------------------------------------- jet bridges (apron drive), one per contact stand
  const STANDS = [-55, 0, 55], noseZ = AIR_FACE - 14, standZ = noseZ - acLen / 2;
  const DOOR = { dx: 2.05, dz: -5.4, sill: 2.75 };     // the L1 door (the aircraft's left, +x), from the nose
  const bridgeSide = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#d9d7d2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#26323b'; g.fillRect(0, 14, w, 36);
    g.fillStyle = 'rgba(255,214,160,0.55)'; g.fillRect(0, 40, w, 8);
    g.fillStyle = '#9a9892'; g.fillRect(0, 12, w, 2); g.fillRect(0, 50, w, 2);
  }, { repeat: false, aniso });
  const bSide = new THREE.MeshStandardMaterial({ name: 'tn_bridge_side', map: bridgeSide, roughness: 0.4, metalness: 0.4 });
  const bTop = new THREE.MeshStandardMaterial({ name: 'tn_bridge_top', color: 0xe6e4df, roughness: 0.5, metalness: 0.3 });
  const bMats = [bSide, bSide, bTop, darkMat, bTop, bTop];
  const BRIDGES = STANDS.map((sx, i) => {
    // the rotunda: off a pier's west face for 21 and 22, off the terminal's own face for 23
    const rot = i < 2 ? V(PIERS[i] - PW - 2.6, 5.0, -29.5) : V(sx + 8.5, 5.0, HALL.zA - 2.8);
    const g = new THREE.Group(); root.add(g);
    const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 3.1, 20).translate(rot.x, rot.y + 1.55, rot.z), bTop);
    g.add(rotunda, new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, rot.y, 10).translate(rot.x, rot.y / 2, rot.z), steel));
    const link = i < 2 ? box(rot.x, PIERS[i] - PW + 0.2, rot.y, rot.y + 2.9, rot.z - 1.3, rot.z + 1.3) : box(rot.x - 1.3, rot.x + 1.3, rot.y, rot.y + 2.9, rot.z, HALL.zA + 0.3);
    g.add(new THREE.Mesh(link, bMats));
    const outer = new THREE.Mesh(new THREE.BoxGeometry(2.9, 3.0, 1).translate(0, 1.5, 0.5), bMats);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.75, 1).translate(0, 1.375, 0.5), bMats);
    const cab = new THREE.Group();
    cab.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.0, 3.2).translate(1.7, 1.5, 0), bMats));
    cab.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.6, 2.6).translate(-0.3, 1.4, 0), darkMat));   // the canopy bellows
    const leg = new THREE.Group();
    leg.add(new THREE.Mesh(new THREE.BoxGeometry(0.25, 1, 0.25).translate(-0.7, 0.5, 0), steel), new THREE.Mesh(new THREE.BoxGeometry(0.25, 1, 0.25).translate(0.7, 0.5, 0), steel));
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.2).translate(0, 0.45, 0), darkMat);
    g.add(outer, inner, cab, leg, bogie);
    for (const o of [outer, inner, cab, leg, bogie, rotunda]) o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    const dock = V(sx + DOOR.dx, DOOR.sill, noseZ + DOOR.dz);
    return { sx, rot, dock, outer, inner, cab, leg, bogie, k: 0, dwell: 0, bare: 0 };
  });
  const _a = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();
  const pose = (b) => {
    // the cab: drawn back 8.5 m along the bridge when parked, at the door when docked (eased)
    const e = b.k * b.k * (3 - 2 * b.k);
    _d.copy(b.dock).sub(b.rot); const full = _d.length(); _d.normalize();
    _c.copy(b.dock).addScaledVector(_d, -8.5 * (1 - e));
    _a.copy(b.rot).addScaledVector(_d, 1.9);                    // (the tunnel leaves the rotunda's rim)
    const len = _a.distanceTo(_c) - 0.2;
    const lookFrom = (o, from, to, l) => { o.position.copy(from); o.lookAt(to); o.scale.set(1, 1, Math.max(0.5, l)); };
    _p.copy(_c).addScaledVector(_d, -0.2);
    lookFrom(b.outer, _a, _p, len * 0.58);
    _p.copy(_a).addScaledVector(_d, len * 0.42);
    lookFrom(b.inner, _p, _c, len * 0.58 + 0.1);
    // (the inner section is a little smaller: lift it so its floor meets the outer's)
    b.inner.position.y += 0.05;
    b.cab.position.copy(_c); b.cab.rotation.set(0, 0, 0);       // (the cab's front faces -x, square to the fuselage)
    _p.copy(_c).addScaledVector(_d, -3.8);                     // the drive leg, under the inner section near the cab
    const floor = THREE.MathUtils.lerp(_a.y, _c.y, 1 - 3.8 / Math.max(4, _a.distanceTo(_c)));
    b.leg.position.set(_p.x, 0.9, _p.z); b.leg.scale.set(1, Math.max(0.1, floor - 0.9), 1); b.leg.rotation.y = Math.atan2(_d.x, _d.z);
    b.bogie.position.set(_p.x, 0, _p.z); b.bogie.rotation.y = Math.atan2(_d.x, _d.z) + Math.PI / 2;
    return full;
  };
  BRIDGES.forEach(pose);
  // docked when an aircraft has stood on the stand a few seconds; drawn back when its ground equipment clears away
  // (that is the departure being readied for its pushback), and stays back until the stand is empty again
  movers.push((_t, dt) => {
    const jets = traffic.agents.filter((a) => a.kind === 'aircraft').map((a) => a.obj);
    for (const b of BRIDGES) {
      const at = jets.some((j) => j.visible && Math.abs(j.position.x - b.sx) < 0.6 && Math.abs(j.position.z - standZ) < 0.6);
      const gse = standGse[b.sx]?.[0], gseOn = gse ? gse.visible : true;
      // (a departure's equipment clears 8 s before it pushes; an arrival parks with its equipment still away: so
      // equipment gone for longer than that means an arrival, and the bridge goes out to meet it)
      if (!at) { b.dwell = 0; b.bare = 0; } else { b.dwell += dt; b.bare = gseOn ? 0 : b.bare + dt; }
      const want = at && b.dwell > 5 && (gseOn || b.bare > 12) ? 1 : 0;
      const k = THREE.MathUtils.clamp(b.k + (want > b.k ? dt / 14 : -dt / 7), 0, 1);
      if (k !== b.k) { b.k = k; pose(b); }
    }
  });

  root.userData.bridges = BRIDGES;
  return { root, body, BRIDGES };
}
