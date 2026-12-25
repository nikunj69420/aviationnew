// Big sets of standing things (the city's blocks, walls, trees, parked cars: InstancedMesh, which three.js draws whole,
// wherever the camera looks) drawn only where they can be seen: what's in the picture, near enough to cover a pixel, and
// (if it casts) what's close enough for its shadow to fall in the picture. The lists are redone as the camera moves, a
// little ahead of it, and only the instances in them go to the graphics card. Nothing that shows is left out.
import * as THREE from 'three';

const WIDER = THREE.MathUtils.degToRad(9);    // the lists reach this far past the picture's edges
const TURN = Math.cos(THREE.MathUtils.degToRad(4)), STEP = 0.03;   // redone past this turn, or this share of a set's nearest distance
const TINY = 0.9;                             // px: anything thinner than this isn't drawn

const _m = new THREE.Matrix4(), _v = new THREE.Vector3();
export class Crowd {
  constructor({ shadowReach = 260 } = {}) { this.sets = []; this.reach = shadowReach; this.i = 0; }

  /** take over a set whose instances stand still */
  add(mesh) {
    const g = mesh.geometry, n = mesh.count;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, c = b.getCenter(new THREE.Vector3()), h = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const M = mesh.instanceMatrix.array.slice(0, n * 16), C = mesh.instanceColor ? mesh.instanceColor.array.slice(0, n * 3) : null;
    // (sorted by where they are, in 250 m squares, so whole squares can be passed over)
    const S = 250, W = mesh.matrixWorld, cells = new Map();
    const pos = new Float32Array(n * 5);   // x y z, radius, thickness (the middle one of its three sizes)
    for (let i = 0; i < n; i++) {
      _m.fromArray(M, i * 16).premultiply(W); const e = _m.elements; _v.copy(c).applyMatrix4(_m);
      const sx = h.x * Math.hypot(e[0], e[1], e[2]), sy = h.y * Math.hypot(e[4], e[5], e[6]), sz = h.z * Math.hypot(e[8], e[9], e[10]);
      const a = [sx, sy, sz].sort((p, q) => p - q);
      pos.set([_v.x, _v.y, _v.z, Math.hypot(sx, sy, sz), a[1] * 2], i * 5);
      const k = Math.floor(_v.x / S) + ',' + Math.floor(_v.z / S), l = cells.get(k);
      if (l) l.push(i); else cells.set(k, [i]);
    }
    const tiles = [];
    for (const l of cells.values()) {
      const x = new THREE.Box3(); let r = 0, thick = 0;
      for (const i of l) { x.expandByPoint(_v.fromArray(pos, i * 5)); r = Math.max(r, pos[i * 5 + 3]); thick = Math.max(thick, pos[i * 5 + 4]); }
      const s = x.getBoundingSphere(new THREE.Sphere());
      tiles.push({ x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius + r, thick, l: Int32Array.from(l) });
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    this.sets.push({ mesh, n, M, C, pos, tiles, at: new THREE.Vector3(Infinity, 0, 0), dir: new THREE.Vector3(), fov: 0, near: 0 });
  }

  /** every instance back (the school's window views, a warm-up draw) */
  all() {
    for (const s of this.sets) { s.mesh.instanceMatrix.array.set(s.M); s.mesh.instanceMatrix.clearUpdateRanges(); s.mesh.instanceMatrix.needsUpdate = true;
      if (s.C) { s.mesh.instanceColor.array.set(s.C); s.mesh.instanceColor.clearUpdateRanges(); s.mesh.instanceColor.needsUpdate = true; }
      s.mesh.count = s.n; s.at.x = Infinity; }
  }

  /** each frame: the sets the camera has moved on from, redone (all of them at once after a jump, else a few ms' worth) */
  update(camera, height, budget = 3) {
    const e = camera.matrixWorld.elements, P = _v.setFromMatrixPosition(camera.matrixWorld), px = P.x, py = P.y, pz = P.z;
    const dx = -e[8], dy = -e[9], dz = -e[10], N = this.sets.length, t0 = performance.now();
    for (let k = 0; k < N; k++) {
      const s = this.sets[this.i++ % N], moved = Math.hypot(px - s.at.x, py - s.at.y, pz - s.at.z);
      const jump = moved > 120 + s.near * 0.3 || dx * s.dir.x + dy * s.dir.y + dz * s.dir.z < 0.985 || Math.abs(camera.fov - s.fov) > 6;
      if (!jump && (moved < Math.max(3, s.near * STEP) && dx * s.dir.x + dy * s.dir.y + dz * s.dir.z > TURN && Math.abs(camera.fov - s.fov) < 2)) continue;
      if (!jump && performance.now() - t0 > budget) continue;
      this.fill(s, camera, height, px, py, pz, dx, dy, dz);
    }
  }

  fill(s, camera, height, px, py, pz, dx, dy, dz) {
    // the picture as a cone round the way the camera looks (its corners' angle, and a bit more)
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), half = Math.min(1.5, Math.atan(Math.hypot(ty, ty * camera.aspect)) + WIDER);
    const cs = Math.cos(half), sn = Math.sin(half), f = height / 2 / ty / TINY, reach = s.mesh.castShadow || s.mesh.userData.smallCaster ? this.reach : 0;
    const { pos, M, C } = s, outM = s.mesh.instanceMatrix.array, outC = s.mesh.instanceColor?.array;
    // (in the cone: the sphere's centre no further outside its side than its radius)
    const seen = (x, y, z, r) => { const a = x * dx + y * dy + z * dz, b = Math.sqrt(Math.max(0, x * x + y * y + z * z - a * a)); return b * cs - a * sn < r; };
    let n = 0, near = Infinity;
    for (const t of s.tiles) {
      const x = t.x - px, y = t.y - py, z = t.z - pz, d = Math.sqrt(x * x + y * y + z * z);
      const close = d - t.r < reach;
      if (!close && (t.thick * f < d - t.r || !seen(x, y, z, t.r))) continue;
      near = Math.min(near, Math.max(0, d - t.r));
      for (const i of t.l) {
        const j = i * 5, x = pos[j] - px, y = pos[j + 1] - py, z = pos[j + 2] - pz, r = pos[j + 3], d = Math.sqrt(x * x + y * y + z * z);
        if (!(d - r < reach) && (pos[j + 4] * f < d - r || !seen(x, y, z, r))) continue;
        for (let k = 0, a = i * 16, b = n * 16; k < 16; k++) outM[b + k] = M[a + k];
        if (C) { outC[n * 3] = C[i * 3]; outC[n * 3 + 1] = C[i * 3 + 1]; outC[n * 3 + 2] = C[i * 3 + 2]; }
        n++;
      }
    }
    s.mesh.count = n;
    const im = s.mesh.instanceMatrix; im.clearUpdateRanges(); im.addUpdateRange(0, Math.max(1, n) * 16); im.needsUpdate = true;
    if (C) { const ic = s.mesh.instanceColor; ic.clearUpdateRanges(); ic.addUpdateRange(0, Math.max(1, n) * 3); ic.needsUpdate = true; }
    s.at.set(px, py, pz); s.dir.set(dx, dy, dz); s.fov = camera.fov; s.near = near === Infinity ? 400 : near;
  }
}
