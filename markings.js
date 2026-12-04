// Pavement paint, in-pavement lights and airfield signs, after ICAO Annex 14 practice:
// stand markings (lead-in line, stop bars by aircraft type, stand number, equipment restraint lines, no-parking
// hatching, GSE boxes, tie-down points), taxiway centrelines with fillets and double-yellow edges, runway holding
// positions (two solid + two dashed lines with a red stop bar), painted signs and sign boards.
// All paint is collected per colour and merged into one mesh each (flush), so the whole airfield is a few draw calls.
import * as THREE from 'three';
import { matte } from './gpu.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COL = { white: 0xf0f0ea, yellow: 0xe8b41c, red: 0xc0262a, black: 0x16171a, orange: 0xe07a1f };
const Y = 0.085; // paint height above the pavement surfaces (they sit at 0.03-0.04)

export function createPainter(scene, maxAniso = 8) {
  const bins = Object.fromEntries(Object.keys(COL).map((k) => [k, []]));
  const decals = [];  // textured paint (stand numbers, painted signs), one mesh each
  const lights = { red: [], green: [], blue: [], amber: [], white: [] };

  /** a straight stripe from a to b ([x, z]), w metres wide */
  function line(col, a, b, w = 0.3) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 1e-3) return;
    const g = new THREE.PlaneGeometry(len, w).rotateX(-Math.PI / 2).rotateY(Math.atan2(-dz, dx));
    g.translate((a[0] + b[0]) / 2, Y, (a[1] + b[1]) / 2);
    bins[col].push(g);
  }
  function poly(col, pts, w = 0.3, closed = false) {
    for (let i = 1; i < pts.length; i++) line(col, pts[i - 1], pts[i], w);
    if (closed) line(col, pts[pts.length - 1], pts[0], w);
  }
  function dashed(col, a, b, w = 0.3, dash = 3, gap = 3, phase = 0) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    for (let s = phase; s < len; s += dash + gap) {
      const e = Math.min(len, s + dash);
      line(col, [a[0] + ux * s, a[1] + uz * s], [a[0] + ux * e, a[1] + uz * e], w);
    }
  }
  /** points along an arc (angles in radians, measured from +X toward +Z) */
  function arcPts(cx, cz, r, a0, a1, n = 16) {
    const out = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
    return out;
  }
  /** a filled rectangle centred at (x, z), w along X, d along Z, turned by yaw */
  function rect(col, x, z, w, d, yaw = 0) {
    const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    if (yaw) g.rotateY(yaw);
    g.translate(x, Y, z);
    bins[col].push(g);
  }
  /** a filled convex polygon */
  function fill(col, pts) {
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    g.translate(0, Y, 0);
    bins[col].push(g);
  }
  /** diagonal hatching inside a convex polygon (the no-parking areas), plus its outline */
  function hatch(col, pts, spacing = 2.5, angle = Math.PI / 4, w = 0.25) {
    poly(col, pts, w, true);
    const ux = Math.cos(angle), uz = Math.sin(angle), nx = -uz, nz = ux;
    const proj = pts.map(([x, z]) => x * nx + z * nz);
    const lo = Math.min(...proj), hi = Math.max(...proj);
    for (let c = lo + spacing / 2; c < hi; c += spacing) {
      // clip the line {p : p.n = c} to the polygon
      const hits = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        const dp = p[0] * nx + p[1] * nz - c, dq = q[0] * nx + q[1] * nz - c;
        if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); hits.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
      if (hits.length >= 2) line(col, hits[0], hits[1], w);
    }
  }
  /** a canvas-drawn decal lying on the pavement; `up` is the yaw the text reads toward (as for rect) */
  function decal(draw, x, z, w, d, yaw = 0, px = 256) {
    const c = document.createElement('canvas');
    c.width = px; c.height = Math.round(px * d / w);
    draw(c.getContext('2d'), c.width, c.height);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
    const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    if (yaw) g.rotateY(yaw);
    g.translate(x, Y + 0.004, z);
    const m = new THREE.Mesh(g, matte(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, transparent: true, polygonOffset: true, polygonOffsetFactor: -3 }), 0.35));
    m.receiveShadow = true;
    decals.push(m);
    return m;
  }
  /** black box with yellow text (stand numbers, location signs) or the reverse */
  const textBox = (txt, fg, bg, border) => (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (border) { g.strokeStyle = border; g.lineWidth = h * 0.08; g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h * 0.12 > 0 ? h - h * 0.12 : h); }
    g.fillStyle = fg; g.font = `700 ${Math.round(h * 0.62)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(txt, w / 2, h * 0.54, w * 0.9);
  };
  function light(kind, x, z) { lights[kind].push([x, z]); }

  function flush() {
    for (const [k, list] of Object.entries(bins)) {
      if (!list.length) continue;
      const m = new THREE.Mesh(mergeGeometries(list), matte(new THREE.MeshStandardMaterial({ color: COL[k], roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }), 0.35));
      m.receiveShadow = true;
      scene.add(m);
    }
    for (const d of decals) scene.add(d);
    // in-pavement lights: small glowing studs
    const stud = new THREE.CylinderGeometry(0.22, 0.26, 0.08, 10).translate(0, 0.07, 0);
    const em = { red: 0xff2a1a, green: 0x35ff6a, blue: 0x3f6bff, amber: 0xffb020, white: 0xfff6e0 };
    for (const [k, pts] of Object.entries(lights)) {
      if (!pts.length) continue;
      const m = new THREE.InstancedMesh(stud, new THREE.MeshStandardMaterial({ color: em[k], emissive: em[k], emissiveIntensity: 2.2 }), pts.length);
      const mx = new THREE.Matrix4();
      pts.forEach(([x, z], i) => m.setMatrixAt(i, mx.makeTranslation(x, 0, z)));
      scene.add(m);
    }
  }
  return { line, poly, dashed, arcPts, rect, fill, hatch, decal, textBox, light, flush };
}

/** An airfield sign board on two legs: panels = [{ txt, fg, bg }] side by side, readable from both sides. */
export function signBoard(panels, { h = 1.1, maxAniso = 8 } = {}) {
  const g = new THREE.Group();
  const widths = panels.map((p) => 0.45 * h * Math.max(2, p.txt.length) + 0.4 * h);
  const total = widths.reduce((a, b) => a + b, 0);
  let x = -total / 2;
  const legMat = new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.6, metalness: 0.5 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(total + 0.1, h + 0.1, 0.32), bodyMat);
  body.position.y = 0.55 + h / 2; body.castShadow = true; g.add(body);
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.12), legMat);
    leg.position.set(s * (total / 2 - 0.3), 0.3, 0); g.add(leg);
  }
  panels.forEach((p, i) => {
    const w = widths[i], c = document.createElement('canvas');
    c.width = Math.round(256 * w / h); c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = p.bg; ctx.fillRect(0, 0, c.width, c.height);
    if (p.border) { ctx.strokeStyle = p.border; ctx.lineWidth = 16; ctx.strokeRect(14, 14, c.width - 28, c.height - 28); }
    ctx.fillStyle = p.fg; ctx.font = '700 170px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(p.txt, c.width / 2, 138, c.width * 0.9);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.25 });
    for (const side of [1, -1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(side * (x + w / 2), 0.55 + h / 2, side * 0.165);
      if (side < 0) m.rotation.y = Math.PI;
      g.add(m);
    }
    x += w;
  });
  return g;
}
