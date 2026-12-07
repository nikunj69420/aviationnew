// The landside roads' newer layout (main.js, ROADS_NEW; ?roads=old brings back the earlier one).
// What it adds to the roads buildLandside lays:
//  - two real crossroads on the main road: the ATC tower's gate road opposite the eastern town road (x 230), the
//    hangars' gate road opposite the western one (x -283), where before each pair was staggered by 15-23 m
//  - every side road's mouth rounded into the main road (and the town roads into the city road) with kerbed corners,
//    the edge lines following the corners round and breaking at the mouths
//  - stop lines, zebra crossings (with a cut through the median for them), turn arrows in the lanes
//  - traffic signals at the two crossroads, flashing (amber for the main road, red for the side roads), as Indian
//    junctions run off-peak: the traffic here never stops, so a full cycle would show cars running reds
//  - the car park's road ends in a turning circle instead of a dead end, with an entry booth and barriers
//  - a foot overbridge from the car park across the main road to the terminal forecourt
// Indian practice: keep left, white stop lines and zebras, black-and-yellow kerbs, signal heads on cantilever poles.
import * as THREE from 'three';

const R_MAIN = 10, R_CITY = 8;   // corner radii (m): side roads into the main road, the town roads into the city road
export const FOB_X = 22;         // the foot overbridge (between the forecourt's pick-up shelters at x 0 and 45)
export const PK_HW = 4;          // half the car park road's width: it meets the main road square, at x 0

/** where the main road is open on each side (x ranges): kerbs and edge lines stop there, verge trees keep out */
export function mouths(L) {
  const ac = L.acad.x;
  const north = [[-136, -94], [94, 136], [ac - 66, ac - 36], ...L.branches.map((b) => [b.x - b.w / 2 - 9, b.x + b.w / 2 + 9])];
  const south = [[-PK_HW - R_MAIN, PK_HW + R_MAIN], ...L.access.map((a) => [a.x - 7 - R_MAIN, a.x + 7 + R_MAIN])];
  return { north, south };
}
/** the crossroads on the main road: where a town road meets a gate road */
export const crossroads = (L) => L.access.map((a) => a.x).filter((x) => L.branches.some((b) => b.x === x && b.to !== 'cargo'));
/** extra openings in the median barrier: a pedestrian cut where each crossroads' zebras cross it */
export const medianCuts = (L) => crossroads(L).flatMap((x) => [[x - 20.6, x - 17.4], [x + 17.4, x + 20.6]]);

export function buildRoadsNew(o) {
  const { scene, P, L, LANE, movers, pavement, kerbAlong, line3, roadMat, maxAniso } = o;
  const rz = L.road.z, edgeN = rz - L.road.w / 2, edgeS = rz + L.road.w / 2, cz = L.cityRoad.z;
  const M = mouths(L), X = crossroads(L);
  const inR = (v, rs) => rs.some(([a, b]) => v > a && v < b);

  // ---- the main road's outer edge lines, broken at every mouth
  const segs = (rs, x0, x1) => {   // the stretches of [x0, x1] outside the ranges rs
    const out = []; let x = x0;
    for (const [a, b] of [...rs].sort((p, q) => p[0] - q[0])) { if (a > x) out.push([x, a]); x = Math.max(x, b); }
    if (x < x1) out.push([x, x1]);
    return out;
  };
  for (const [a, b] of segs(M.north, -2600, 2600)) P.line('white', [a, rz - 9.1], [b, rz - 9.1], 0.2);
  for (const [a, b] of segs(M.south, -2600, 2600)) P.line('white', [a, rz + 9.1], [b, rz + 9.1], 0.2);

  /** a rounded corner: C where the two road edges meet, a along the first road's edge away from the other road, b
   *  along the second's; paved between C and the quarter arc, the edge line painted round (dA in from the first
   *  road's edge, dB from the second's) and, if kerb, kerbed */
  const corner = (C, a, b, r, { kerb = true, dA = 2.9, dB = 0.8 } = {}) => {
    const ox = C[0] + (a[0] + b[0]) * r, oz = C[1] + (a[1] + b[1]) * r, arc = [], paint = [];
    for (let i = 0; i <= 14; i++) {
      const t = (i / 14) * Math.PI / 2, c = Math.cos(t), s = Math.sin(t);
      const dx = -b[0] * c - a[0] * s, dz = -b[1] * c - a[1] * s;
      arc.push([ox + dx * r, oz + dz * r]);
      const d = dA + (dB - dA) * (i / 14);
      paint.push([ox + dx * (r + d), oz + dz * (r + d)]);
    }
    pavement([C, ...arc], roadMat, 0.0335, 10);
    P.poly('white', paint, 0.2);
    if (kerb) kerbAlong(line3(arc.map(([x, z]) => [x - (a[0] + b[0]) * 0.3, z - (a[1] + b[1]) * 0.3])), 0);
  };
  /** a zebra: stripes 0.5 m wide every metre, running along `dir` (the way traffic goes), from s0 to s1 along it,
   *  across from c0 to c1 */
  const zebra = (dir, s0, s1, c0, c1, at) => {
    for (let c = c0 + 0.5; c <= c1 - 0.4; c += 1) {
      if (dir === 'z') P.line('white', [c, s0], [c, s1], 0.5); else P.line('white', [s0, c], [s1, c], 0.5);
    }
  };
  /** a lane arrow at (x, z) pointing along f ([fx, fz]): 'S' straight, 'R' right, 'SL' straight or left */
  const arrow = (x, z, f, kind) => {
    const l = [f[1], -f[0]];   // (left of travel)
    const p = (u, v) => [x + f[0] * u + l[0] * v, z + f[1] * u + l[1] * v];
    const head = (tip, b0, b1) => P.fill('white', [p(...b0), p(...tip), p(...b1)]);
    if (kind === 'R') {
      P.line('white', p(-2.6, 0), p(0.35, 0), 0.26); P.line('white', p(0.2, 0.12), p(0.2, -0.95), 0.26);
      head([0.2, -2.0], [-0.45, -0.9], [0.85, -0.9]);
    } else {
      P.line('white', p(-2.6, 0), p(0.7, 0), 0.26); head([2.6, 0], [0.6, 0.6], [0.6, -0.6]);
      if (kind === 'SL') { P.line('white', p(-0.7, 0), p(-0.7, 0.95), 0.26); head([-0.7, 2.0], [-1.35, 0.9], [-0.05, 0.9]); }
    }
  };

  // ---- the town roads: their mouths on the main road and their crossings with the city road
  for (const a of L.access) {
    const h = 7;
    for (const s of [-1, 1]) corner([a.x + s * h, edgeS], [s, 0], [0, 1], R_MAIN);
    zebra('z', edgeS + 1.5, edgeS + 4.5, a.x - h, a.x + h);
    P.line('white', [a.x - h + 0.6, edgeS + 6], [a.x - 0.2, edgeS + 6], 0.45);   // stop line (northbound: west half)
    arrow(a.x - 3.4, edgeS + 14, [0, -1], X.includes(a.x) ? 'SL' : 'S');
    // the city road: four corners, zebras on all four arms, the city road gives way (its stop lines)
    for (const s of [-1, 1]) for (const t of [-1, 1]) corner([a.x + s * h, cz + t * h], [s, 0], [0, t], R_CITY, { kerb: false, dA: 0.8, dB: 0.8 });
    for (const t of [-1, 1]) zebra('z', cz + t * (h + 1.5), cz + t * (h + 4.5), a.x - h, a.x + h);
    for (const s of [-1, 1]) zebra('x', a.x + s * (h + 1.5), a.x + s * (h + 4.5), cz - h, cz + h);
    P.line('white', [a.x - h - 6, cz - h + 0.6], [a.x - h - 6, cz - 0.2], 0.45);   // eastbound (north half) stops west of it
    P.line('white', [a.x + h + 6, cz + 0.2], [a.x + h + 6, cz + h - 0.6], 0.45);   // westbound (south half) east of it
    // the town road's own lines: edge lines and centre line broken at both junctions, the centre solid on the
    // approaches (no overtaking) and dashed between
    const j = [[rz - 99, edgeS + R_MAIN], [cz - h - R_CITY, cz + h + R_CITY]];
    for (const [z0, z1] of segs(j, edgeS, rz + 1400)) for (const s of [-1, 1]) P.line('white', [a.x + s * 6.2, z0], [a.x + s * 6.2, z1], 0.15);
    const solid = [[edgeS + 6, edgeS + 26], [cz - h - 26, cz - h - 6], [cz + h + 6, cz + h + 26]];
    for (const [z0, z1] of solid) P.line('white', [a.x, z0], [a.x, z1], 0.15);
    for (const [z0, z1] of segs([[0, edgeS + 26], [cz - h - 26, cz + h + 26]], edgeS, rz + 1400)) P.dashed('white', [a.x, z0], [a.x, z1], 0.15, 3, 4.5);
  }
  // the city road's lines, broken at the town roads
  const cj = L.access.map((a) => [a.x - 7 - R_CITY, a.x + 7 + R_CITY]);
  for (const [x0, x1] of segs(cj, -2600, 2600)) for (const s of [-1, 1]) P.line('white', [x0, cz + s * 6.2], [x1, cz + s * 6.2], 0.15);
  for (const [x0, x1] of segs(L.access.map((a) => [a.x - 33, a.x + 33]), -2600, 2600)) P.dashed('white', [x0, cz], [x1, cz], 0.15, 3, 4.5);
  for (const a of L.access) for (const s of [-1, 1]) P.line('white', [a.x + s * 13, cz], [a.x + s * 33, cz], 0.15);

  // ---- the gate roads' mouths (north): kerbs round their flares, zebra, stop line (southbound: east half)
  const bez = (A, C, B, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * A[0] + 2 * u * t * C[0] + t * t * B[0], u * u * A[1] + 2 * u * t * C[1] + t * t * B[1]]; });
  for (const b of L.branches) {
    if (b.to === 'cargo') continue;
    const h = b.w / 2 + 0.3, F = 9;
    for (const s of [-1, 1]) kerbAlong(line3(bez([b.x + s * (h + F), edgeN - 0.3], [b.x + s * h, edgeN - 0.3], [b.x + s * h, edgeN - F])), 0);
    zebra('z', edgeN - 4.5, edgeN - 1.5, b.x - b.w / 2, b.x + b.w / 2);
    P.line('white', [b.x + 0.2, edgeN - 6], [b.x + b.w / 2 - 0.5, edgeN - 6], 0.45);
  }

  // ---- the two crossroads: zebras across both carriageways (through cuts in the median), stop lines, arrows
  for (const x of X) {
    for (const s of [-1, 1]) {
      zebra('x', x + s * 17.5 - 1.5, x + s * 17.5 + 1.5, rz - 11.5, rz - 0.5);
      zebra('x', x + s * 17.5 - 1.5, x + s * 17.5 + 1.5, rz + 0.5, rz + 11.5);
    }
    P.line('white', [x - 23, rz - 9.1], [x - 23, rz - 2.1], 0.45);   // eastbound (north carriageway) stops west of it
    P.line('white', [x + 23, rz + 2.1], [x + 23, rz + 9.1], 0.45);   // westbound east of it
    for (const d of [32, 56]) { arrow(x - d, rz - LANE.inner, [1, 0], 'R'); arrow(x + d, rz + LANE.inner, [-1, 0], 'R'); }
    arrow(x - 32, rz - LANE.outer, [1, 0], 'SL'); arrow(x + 32, rz + LANE.outer, [-1, 0], 'SL');
  }

  // ---- traffic signals at the crossroads
  const dark = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.6 });
  const pole = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.45, metalness: 0.7 });
  const lens = (hex) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: hex, emissiveIntensity: 0.06, roughness: 0.3 });
  const offR = lens(0xff2a1a), offA = lens(0xffa21a), offG = lens(0x22ff88);
  const flashA = lens(0xffa21a), flashR = lens(0xff2a1a);
  const headGeo = new THREE.BoxGeometry(0.36, 1.05, 0.26), lensGeo = new THREE.CircleGeometry(0.115, 16);
  const head = (main) => {   // a three-aspect head, front to +z
    const g = new THREE.Group();
    g.add(new THREE.Mesh(headGeo, dark));
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.32, 0.02), dark); back.position.z = -0.14; g.add(back);
    [[0.33, main ? offR : flashR], [0, main ? flashA : offA], [-0.33, offG]].forEach(([y, m]) => {
      const c = new THREE.Mesh(lensGeo, m); c.position.set(0, y, 0.135); g.add(c);
    });
    return g;
  };
  /** a signal pole at (x, z): a head on the pole and one at the end of an arm reaching along arm ([dx, dz] m), both
   *  facing traffic that travels along f */
  const signal = (x, z, f, arm, main) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    const H = 6.2, len = Math.hypot(arm[0], arm[1]);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, H, 10).translate(0, H / 2, 0), pole); p.castShadow = true; g.add(p);
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, len, 8).rotateZ(Math.PI / 2), pole);
    a.position.set(arm[0] / 2, H - 0.3, arm[1] / 2); a.rotation.y = Math.atan2(-arm[1], arm[0]); g.add(a);
    const yaw = Math.atan2(-f[0], -f[1]);
    for (const [hx, hy, hz] of [[0, 3.1, 0], [arm[0], H - 1.05, arm[1]]]) {
      const hd = head(main); hd.position.set(hx - f[0] * 0.25, hy, hz - f[1] * 0.25); hd.rotation.y = yaw; hd.traverse((m) => { m.castShadow = true; }); g.add(hd);
    }
  };
  for (const x of X) {
    const bw = L.branches.find((b) => b.x === x).w / 2;
    signal(x - 25, rz - 13.6, [1, 0], [0, 9], true);          // eastbound: on the north verge at its stop line
    signal(x + 25, rz + 13.6, [-1, 0], [0, -9], true);        // westbound
    signal(x - 8.5, edgeS + 7, [0, -1], [3.2, 0], false);     // northbound out of the town road
    signal(x + bw + 2.2, edgeN - 7.5, [0, 1], [-2.4, 0], false); // southbound out of the gate road
  }
  movers.push((t) => {   // flashing: a second's cycle, lit for just over half of it
    const on = (t % 1.1) < 0.6;
    flashA.emissiveIntensity = on ? 2.6 : 0.06;
    flashR.emissiveIntensity = ((t + 0.55) % 1.1) < 0.6 ? 2.2 : 0.06;
  });

  // ---- the car park: its road meets the main road square (it curved in askew, from the wrong side for traffic that
  // keeps left), rounded kerbed corners, a zebra and a stop line; a turning circle at its end, an entry booth
  for (const s of [-1, 1]) corner([s * PK_HW, edgeS], [s, 0], [0, 1], R_MAIN);
  zebra('z', edgeS + 1.5, edgeS + 4.5, -PK_HW, PK_HW);
  P.line('white', [-PK_HW + 0.5, edgeS + 6], [-0.2, edgeS + 6], 0.45);   // (out: the west half, keeping left)
  P.line('white', [0, edgeS + 6], [0, edgeS + 14], 0.15);
  const pk = L.park, cc = [0, pk.z1 + 7], Rc = 9;
  // (between the two lots the road runs as their shared aisle: surfaced across to both, so the lots open off it)
  pavement([[-pk.gap, pk.z0], [pk.gap, pk.z0], [pk.gap, pk.z1], [-pk.gap, pk.z1]], o.parkMat ?? roadMat, 0.0325, 12);
  const circle = (r, n = 40) => Array.from({ length: n }, (_, i) => [cc[0] + Math.cos(i / n * Math.PI * 2) * r, cc[1] + Math.sin(i / n * Math.PI * 2) * r]);
  pavement(circle(Rc), roadMat, 0.0335, 10);
  kerbAlong(line3([...circle(Rc + 0.3, 48), circle(Rc + 0.3, 48)[0]]), 0, (x, z) => z < cc[1] - 5 && Math.abs(x) < 5);
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x5f8a45, roughness: 0.95 });
  const isl = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.22, 32).translate(cc[0], 0.11, cc[1]), grassMat); isl.receiveShadow = true; scene.add(isl);
  kerbAlong(line3([...circle(3.75, 24), circle(3.75, 24)[0]]), 0);
  o.tree(cc[0], cc[1], true);
  P.poly('white', [...circle(Rc - 0.9, 48), circle(Rc - 0.9, 48)[0]].filter(([x, z]) => !(z < cc[1] - 4 && Math.abs(x) < 4.4)), 0.15);
  // the booth: a raised island between the in and out lanes, a canopy over both, a barrier each way
  const zb = rz + 25;
  const conc = new THREE.MeshStandardMaterial({ color: 0xd9d4ca, roughness: 0.85 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x6f8ea6, roughness: 0.12, metalness: 0.4, transparent: true, opacity: 0.55 });
  const isle = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.18, 8).translate(0, 0.09, zb), conc); isle.receiveShadow = true; scene.add(isle);
  kerbAlong(line3([[-0.75, zb - 4], [-0.75, zb + 4]]), 0); kerbAlong(line3([[0.75, zb - 4], [0.75, zb + 4]]), 0);
  const booth = new THREE.Group(); booth.position.set(0, 0.18, zb); scene.add(booth);
  const bx = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 1.9).translate(0, 0.5, 0), conc); bx.castShadow = true; booth.add(bx);
  booth.add(new THREE.Mesh(new THREE.BoxGeometry(1.14, 1.1, 1.94).translate(0, 1.55, 0), glass));
  booth.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 2.3).translate(0, 2.18, 0), conc));
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 0.35, 7).translate(0, 5.3, zb), new THREE.MeshStandardMaterial({ color: 0x24508c, roughness: 0.5 }));
  canopy.castShadow = true; scene.add(canopy);
  for (const s of [-1, 1]) for (const dz of [-2.8, 2.8]) scene.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 8).translate(s * 4.6, 2.6, zb + dz), pole));
  // (the canopy's fascia: the car park's name, facing the road it's entered from)
  const sc = document.createElement('canvas'); sc.width = 640; sc.height = 44;
  const sg = sc.getContext('2d'); sg.fillStyle = '#24508c'; sg.fillRect(0, 0, 640, 44); sg.fillStyle = '#fff'; sg.font = '700 26px Arial, sans-serif'; sg.textAlign = 'center'; sg.textBaseline = 'middle';
  sg.fillText('P   AIRPORT PARKING  ·  ENTRY / EXIT', 320, 23);
  const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = maxAniso;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 0.69), new THREE.MeshStandardMaterial({ map: st, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 0.25 }));
  sign.position.set(0, 5.3, zb - 3.52); sign.rotation.y = Math.PI; scene.add(sign);
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 }), red = new THREE.MeshStandardMaterial({ color: 0xd0302a, roughness: 0.6 });
  for (const [s, dz] of [[1, -3.6], [-1, 3.6]]) {   // in (south, east half) and out (north, west half): arms raised a little, as if lifting
    const arm = new THREE.Group(); arm.position.set(s * 0.8, 1.0, zb + dz); arm.rotation.z = s * 0.12; scene.add(arm);
    for (let k = 0; k < 6; k++) arm.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.09).translate(s * (0.25 + k * 0.5), 0, 0), k % 2 ? red : white));
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.05, 0.35).translate(s * 0.8, 0.52, zb + dz), red));
  }
  P.line('white', [0.9, zb - 4.6], [4, zb - 4.6], 0.4); P.line('white', [-4, zb + 4.6], [-0.9, zb + 4.6], 0.4);

  // ---- the foot overbridge: the car park's verge to the forecourt island, over both carriageways
  const fx = FOB_X, z0 = edgeN - 9.5, z1 = edgeS + 9.5, deckY = 6.0;   // (5.5 m clearance and then some)
  const fob = new THREE.Group(); fob.name = 'foot_overbridge'; scene.add(fob);
  const steel = new THREE.MeshStandardMaterial({ color: 0xe9e6e0, roughness: 0.5, metalness: 0.3 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.7, z1 - z0).translate(fx, deckY + 0.35, (z0 + z1) / 2), conc); deck.castShadow = true; deck.receiveShadow = true; fob.add(deck);
  for (const s of [-1, 1]) {
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.0, z1 - z0).translate(fx + s * 1.62, deckY + 1.7, (z0 + z1) / 2), glass); fob.add(gl);
    fob.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, z1 - z0).translate(fx + s * 1.62, deckY + 2.76, (z0 + z1) / 2), steel));
    for (let z = z0; z <= z1 + 0.01; z += (z1 - z0) / 8) fob.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.1, 0.12).translate(fx + s * 1.62, deckY + 1.75, z), steel));
  }
  // a shallow barrel roof
  const roofG = new THREE.CylinderGeometry(2.4, 2.4, z1 - z0 + 1, 24, 1, true, -Math.PI / 2 * 0.62, Math.PI * 0.62);
  roofG.rotateX(Math.PI / 2).translate(fx, deckY + 1.25, (z0 + z1) / 2);
  const roof = new THREE.Mesh(roofG, new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide })); roof.castShadow = true; fob.add(roof);
  // the fascia over the road, both faces: where it leads
  const fc = document.createElement('canvas'); fc.width = 512; fc.height = 40;
  const fg = fc.getContext('2d'); fg.fillStyle = '#0b6b3a'; fg.fillRect(0, 0, 512, 40); fg.fillStyle = '#fff'; fg.font = '700 24px Arial, sans-serif'; fg.textAlign = 'center'; fg.textBaseline = 'middle';
  fg.fillText('TERMINAL  ⇄  PARKING', 256, 21);
  const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = maxAniso;
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.5), new THREE.MeshStandardMaterial({ map: ft, emissive: 0xffffff, emissiveMap: ft, emissiveIntensity: 0.3 }));
    f.position.set(fx + s * 1.72, deckY + 0.35, rz); f.rotation.y = s * Math.PI / 2; fob.add(f);
  }
  // the towers at each end (stairs and a lift), glazed on the road side
  for (const zt of [z0 - 2.6, z1 + 2.6]) {
    const tw = new THREE.Mesh(new THREE.BoxGeometry(4.6, deckY + 3.4, 5.2).translate(fx, (deckY + 3.4) / 2, zt), conc); tw.castShadow = true; tw.receiveShadow = true; fob.add(tw);
    const toRoad = zt < rz ? 1 : -1, gl = new THREE.Mesh(new THREE.PlaneGeometry(3.6, deckY + 1.6), glass);
    gl.position.set(fx, (deckY + 1.6) / 2 + 0.6, zt + toRoad * 2.62); gl.rotation.y = toRoad > 0 ? 0 : Math.PI; fob.add(gl);
    fob.add(new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.3, 5.6).translate(fx, deckY + 3.55, zt), steel));
  }
  // a footpath from the south tower's door to the car park
  pavement([[fx - 1.3, z1 + 5], [fx + 1.3, z1 + 5], [fx + 1.3, L.park.z0 + 0.5], [fx - 1.3, L.park.z0 + 0.5]], conc, 0.036, 3);
  // piers in the median and on each verge
  for (const zp of [rz, edgeN - 1.5, edgeS + 1.5]) fob.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, deckY, 0.7).translate(fx, deckY / 2, zp), conc));
}

/** The markings where a slip road leaves or joins the main road's eastbound (north) carriageway (the terminal loop's
 *  two ends). The slip's outer edge line peels off the main road's edge line (it began 1.6 m outside it, a second line
 *  beside it); its inner edge line starts only where it has left the carriageway (it began in the inner lane and ran
 *  diagonally across both lanes); across the mouth the lane is marked by a broken line, short thick dashes; and the
 *  gore, the wedge between the two roads before the kerbs meet, is filled with chevrons. */
export function slipMarkings({ P, curve, L, offsetPts }) {
  const rz = L.road.z, e = rz - 9.1, paved = rz - L.road.w / 2;
  const inner = offsetPts(curve, -3.4, 1), outer = offsetPts(curve, 3.4, 1);
  // which end is on the main road: the slip leaves from its start, or joins at its end
  const startOn = curve.getPoint(0).z > curve.getPoint(1).z;
  const along = (pts) => (startOn ? pts : [...pts].reverse());
  const x0 = (startOn ? curve.getPoint(0) : curve.getPoint(1)).x, dir = startOn ? 1 : -1;   // dir: the way the slip runs off
  // the outer line: eased from the main road's edge line onto its own, over the first 22 m
  const o = along(outer);
  let s0 = 0;
  const eased = o.map((p, i) => { if (i) s0 += Math.hypot(p[0] - o[i - 1][0], p[1] - o[i - 1][1]); const t = Math.min(1, s0 / 22), k = t * t * (3 - 2 * t); return [p[0], e + (p[1] - e) * k]; });
  P.poly('white', eased, 0.2);
  // the inner line: only off the carriageway
  const inn = along(inner).filter((p) => p[1] < e - 0.05);
  P.poly('white', inn, 0.2);
  const G = inn[0];   // the gore's tip, on the main road's edge line
  // the main road's edge line round the mouth: solid up to the slip, the broken line across it, solid on from the gore
  const [m0, m1] = startOn ? [x0 - 8, x0 + 34] : [x0 - 34, x0 + 8], a = Math.min(x0, G[0]), b = Math.max(x0, G[0]);
  P.line('white', [m0, e], [a, e], 0.2); P.line('white', [b, e], [m1, e], 0.2);
  P.dashed('white', [a, e], [b, e], 0.3, 1, 1);
  // the chevrons: the wedge between the edge line and the inner line, up to where it meets the paved edge (the kerbs)
  const zIn = (x) => { for (let i = 1; i < inn.length; i++) { const [ax, az] = inn[i - 1], [bx, bz] = inn[i]; if ((x - ax) * (x - bx) <= 0 && ax !== bx) return az + (bz - az) * (x - ax) / (bx - ax); } return null; };
  for (let d = 2.2; ; d += 2.4) {
    const x = G[0] + dir * d, z = zIn(x);
    if (z === null || z < paved + 0.3) break;
    const x2 = x - dir * Math.min(1.6, e - z), z2 = zIn(x2) ?? z;   // (slanting back toward oncoming traffic)
    P.line('white', [x, e - 0.1], [x2, z2 + 0.15], 0.35);
  }
}
