// The maintenance hangars, built in code (?hangars=old shows the earlier model: one AI-made shell, used twice, its
// doors painted on and nothing inside).
// Two modern MRO hangars on the same footprints (70 m wide, 45 m deep, 24 m to the ridge, doors facing north onto
// their apron): a shallow barrel roof on steel trusses, ribbed light-grey cladding with a band of translucent panels
// up high, a deep door header carrying the sign, and eight sliding door leaves that stack at the ends of the opening
// (all open in hangar 1, where a 737 is in for a check; half open in hangar 2, a business jet). Inside: an epoxy floor
// with its bay markings, high-bay lights, a bridge crane, a back shop with offices on a mezzanine and a stair up,
// work platforms, a spare engine on its stand, racks, tool cabinets and tyres. Two-storey offices along the outer
// side of each hangar, and a glazed link block between the two where the gate road ends.
// The sun can't reach inside (golden hour, from the west: the walls shadow the whole floor), so the interior is lit
// with emissive surfaces, and what is parked inside goes through lightUp.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LOW_MEM } from './tier.js';

const SHARP = LOW_MEM ? 1 : 2;   // (the signs' lettering: twice the pixels on a full device)

/** a drawn texture, w x h in drawing units; k: pixels per unit (lettering seen close: 2, not on a light device) */
function canvasTex(w, h, draw, { repeat = true, srgb = true, aniso = 8, k = 1 } = {}) {
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d'); g.scale(c.width / w, c.height / h);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/** the hangar's dimensions (m): door opening +-open, leaves stack at its ends; the back shop takes the last `shop` m */
export const HG = { W: 70, D: 45, eave: 18, ridge: 24, open: 31, doorH: 17.2, leaf: 7.75, shop: 4.3 };
/** where the opening is clear in each hangar (x from the hangar's centre): leaves stacked at the ends, or half shut */
export const CLEAR = [[-23.25, 23.25], [-23.25, 7.75]];

/** A model parked inside a hangar: its own copies of its materials, lit by the hangar's lights (emissive: a share of
 *  its own colour). Materials that already glow (lights, screens) are left alone. */
export function lightUp(obj, k = 0.24, tint = 0xfff1de) {
  const t = new THREE.Color(tint), done = new Map();
  const one = (mt) => {
    if (done.has(mt)) return done.get(mt);
    let c = mt;
    if (mt.emissive && mt.emissive.getHex() === 0 && !mt.emissiveMap) {
      c = mt.clone();
      if (c.map) { c.emissiveMap = c.map; c.emissive.copy(t).multiplyScalar(k); }
      else c.emissive.copy(c.color).multiply(t).multiplyScalar(k);
      c.emissiveIntensity = 1;
    }
    done.set(mt, c); return c;
  };
  obj.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material); });
  return obj;
}

export function buildHangarsNew({ scene, L, maxAniso = 8 }) {
  const m = L.mro, zd = m.doorZ, zb = zd + HG.D, hw = HG.W / 2, aniso = maxAniso;
  const roofY = (dx) => HG.eave + (HG.ridge - HG.eave) * (1 - (dx / hw) ** 2);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const font = (w, px) => `${w} ${px}px "Segoe UI", Arial, sans-serif`;

  // ---------------------------------------------------------------- materials
  // ribbed cladding: one tile is 6 m square, a trapezoidal rib every metre with two stiffeners between
  const ribs = (base, lit, top, shade, minor) => (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) {
      const x = (i * w) / 6;
      g.fillStyle = lit; g.fillRect(x, 0, 5, h);
      g.fillStyle = top; g.fillRect(x + 5, 0, 12, h);
      g.fillStyle = shade; g.fillRect(x + 17, 0, 5, h);
      g.fillStyle = minor; g.fillRect(x + 44, 0, 2, h); g.fillRect(x + 66, 0, 2, h);
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(110,118,126,${0.02 + Math.random() * 0.03})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 30 + Math.random() * 60); }
  };
  const cladTex = canvasTex(512, 512, ribs('#d5d9dc', '#eef1f3', '#dde1e4', '#a9b0b6', '#c4c9cd'), { aniso });
  const linerTex = canvasTex(512, 512, ribs('#e4e7e9', '#f2f4f5', '#e9ecee', '#c3c8cc', '#d6dadd'), { aniso });
  const clad = new THREE.MeshStandardMaterial({ name: 'hg_clad', map: cladTex, metalness: 0.35, roughness: 0.5, emissive: 0xffffff, emissiveMap: cladTex, emissiveIntensity: 0.1 });
  const plinth = new THREE.MeshStandardMaterial({ name: 'hg_plinth', color: 0xb9b3a8, roughness: 0.9 });
  const accent = new THREE.MeshStandardMaterial({ name: 'hg_accent', color: 0x1d4f8f, metalness: 0.35, roughness: 0.42 });
  const polyTex = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#e9eee8'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(150,160,150,0.35)'; g.fillRect(x, 0, 1, h); }
    g.fillStyle = '#9aa3a9'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 3, h);
  }, { aniso });
  // the translucent band: lit from inside
  const poly = new THREE.MeshStandardMaterial({ name: 'hg_poly', map: polyTex, roughness: 0.4, emissive: 0xffe7c4, emissiveMap: polyTex, emissiveIntensity: 0.38 });
  const roofTex = canvasTex(512, 512, (g, w, h) => {
    for (let i = 0; i < 12; i++) { const k = 196 + ((i * 7) % 5) * 4; g.fillStyle = `rgb(${k},${k + 4},${k + 7})`; g.fillRect((i * w) / 12, 0, w / 12, h); }
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(80,86,92,${0.03 + Math.random() * 0.03})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 40); }
    g.fillStyle = '#868c93'; for (let i = 0; i < 12; i++) g.fillRect((i * w) / 12, 0, 3, h);
    g.fillStyle = '#f2f4f6'; for (let i = 0; i < 12; i++) g.fillRect((i * w) / 12 + 3, 0, 2, h);
  }, { aniso });
  const roof = new THREE.MeshStandardMaterial({ name: 'hg_roof', map: roofTex, metalness: 0.5, roughness: 0.4 });
  const skyTop = new THREE.MeshStandardMaterial({ name: 'hg_skylight', color: 0xd2dcdf, roughness: 0.25, metalness: 0.1, emissive: 0xffdcae, emissiveIntensity: 0.18 });
  const steelOut = new THREE.MeshStandardMaterial({ name: 'hg_steel', color: 0xc9cdd1, metalness: 0.45, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ name: 'hg_dark', color: 0x2b2e33, metalness: 0.3, roughness: 0.6 });
  const lamp = new THREE.MeshStandardMaterial({ name: 'hg_lamp', color: 0xffffff, emissive: 0xfff4e2, emissiveIntensity: 2.6 });
  // inside: everything carries a share of the lights' warmth (emissive), the sun being shut out
  const IN = 0xfff0dc;
  const liner = new THREE.MeshStandardMaterial({ name: 'hg_liner', map: linerTex, roughness: 0.75, emissive: IN, emissiveMap: linerTex, emissiveIntensity: 0.3 });
  const skyIn = new THREE.MeshStandardMaterial({ name: 'hg_skylight_in', color: 0xfffaf0, emissive: 0xfff6e8, emissiveIntensity: 1.05 });
  const steelIn = new THREE.MeshStandardMaterial({ name: 'hg_steel_in', color: 0xe2e5e8, metalness: 0.3, roughness: 0.5, emissive: IN, emissiveIntensity: 0.2 });
  const yellow = new THREE.MeshStandardMaterial({ name: 'hg_yellow', color: 0xf0b419, roughness: 0.45, metalness: 0.2, emissive: 0xf0b419, emissiveIntensity: 0.16 });
  const darkIn = new THREE.MeshStandardMaterial({ name: 'hg_dark_in', color: 0x34383d, metalness: 0.3, roughness: 0.6, emissive: IN, emissiveIntensity: 0.05 });
  const red = new THREE.MeshStandardMaterial({ name: 'hg_red', color: 0xc42a26, roughness: 0.35, metalness: 0.3, emissive: 0xc42a26, emissiveIntensity: 0.18 });
  const blue = new THREE.MeshStandardMaterial({ name: 'hg_rack', color: 0x2456a6, roughness: 0.45, metalness: 0.3, emissive: 0x2456a6, emissiveIntensity: 0.18 });
  const orange = new THREE.MeshStandardMaterial({ name: 'hg_beam', color: 0xe0651b, roughness: 0.45, metalness: 0.3, emissive: 0xe0651b, emissiveIntensity: 0.16 });
  const carton = new THREE.MeshStandardMaterial({ name: 'hg_carton', color: 0xb88a55, roughness: 0.85, emissive: 0xb88a55, emissiveIntensity: 0.2 });
  const bins = new THREE.MeshStandardMaterial({ name: 'hg_bins', color: 0x5d6670, roughness: 0.6, emissive: 0x5d6670, emissiveIntensity: 0.2 });
  const tyre = new THREE.MeshStandardMaterial({ name: 'hg_tyre', color: 0x1d1e20, roughness: 0.85, emissive: IN, emissiveIntensity: 0.03 });
  const nacelle = new THREE.MeshStandardMaterial({ name: 'hg_nacelle', color: 0xc8ccd1, metalness: 0.6, roughness: 0.32, emissive: IN, emissiveIntensity: 0.2 });
  const chrome = new THREE.MeshStandardMaterial({ name: 'hg_chrome', color: 0xe8eaec, metalness: 0.9, roughness: 0.18, emissive: IN, emissiveIntensity: 0.12 });

  const accentCss = '#1d4f8f';
  // the door leaves: horizontal ribs, a band of translucent panes at 11-12.6 m, a hazard strip along the foot
  const leafDraw = (lit) => (g, w, h) => {
    const s = h / HG.doorH, y = (m2) => h - m2 * s;
    g.fillStyle = lit ? '#404040' : '#d3d8db'; g.fillRect(0, 0, w, h);
    if (!lit) {
      for (let k = 0; k < h; k += 9) { g.fillStyle = '#e8ecee'; g.fillRect(0, k, w, 2); g.fillStyle = '#b3b9be'; g.fillRect(0, k + 6, w, 2); }
      g.fillStyle = '#3a3d41'; g.fillRect(0, 0, 5, h); g.fillRect(w - 5, 0, 5, h);
      for (let x = -h; x < w; x += 22) { g.fillStyle = '#f0b419'; g.beginPath(); g.moveTo(x, y(0)); g.lineTo(x + 11, y(0)); g.lineTo(x + 26, y(0.5)); g.lineTo(x + 15, y(0.5)); g.fill(); }
      g.fillStyle = '#1b1c1e'; g.fillRect(0, y(0.5), w, 2);
      g.fillStyle = accentCss; g.fillRect(0, y(15.6), w, 0.9 * s);
    }
    g.fillStyle = lit ? '#ffe2b8' : '#e7ede4'; g.fillRect(6, y(12.6), w - 12, 1.6 * s);
    if (!lit) { g.fillStyle = '#8f979d'; for (let x = 6; x <= w - 6; x += (w - 12) / 4) g.fillRect(x - 1, y(12.6), 3, 1.6 * s); }
  };
  const leafTex = canvasTex(128, 288, leafDraw(false), { repeat: false, aniso });
  const leafMat = new THREE.MeshStandardMaterial({ name: 'hg_leaf', map: leafTex, metalness: 0.35, roughness: 0.48,
    emissive: 0xffffff, emissiveMap: canvasTex(128, 288, leafDraw(true), { repeat: false, aniso }), emissiveIntensity: 0.4 });

  // the back shop's face, one canvas: the offices (top half) over the shop doors (bottom half)
  const shopDraw = (lit) => (g, w, h) => {
    const s = w / (HG.W - 0.6), hu = h / 2;
    g.fillStyle = lit ? '#6a645c' : '#000'; g.fillRect(0, 0, w, h);   // (lit: the hall's lights on the whole face)
    if (!lit) {
      g.fillStyle = '#dfe2e4'; g.fillRect(0, 0, w, hu);
      g.fillStyle = '#dcdfe1'; g.fillRect(0, hu, w, hu);
      g.fillStyle = '#4a4f55'; g.fillRect(0, h - 5, w, 5);
    }
    // offices: a ribbon window 0.8-2.9 m up the 3.55 m face
    const wy0 = hu - (2.9 / 3.55) * hu, wy1 = hu - (0.8 / 3.55) * hu;
    if (lit) {
      for (let x = 0; x < w; x += 1.5 * s) { const k = 0.55 + 0.45 * Math.random(); g.fillStyle = `rgba(255,226,180,${k})`; g.fillRect(x, wy0, 1.5 * s, wy1 - wy0); }
    } else {
      g.fillStyle = '#3a4a57'; g.fillRect(0, wy0, w, wy1 - wy0);
      for (let x = 0; x < w; x += 1.5 * s) {
        g.fillStyle = `rgba(250,226,186,${0.45 + Math.random() * 0.35})`; g.fillRect(x + 2, wy0 + 2, 1.5 * s - 4, wy1 - wy0 - 4);
        g.fillStyle = 'rgba(60,64,70,0.25)'; for (let k = wy0 + 4; k < wy0 + (wy1 - wy0) * 0.45; k += 3) g.fillRect(x + 2, k, 1.5 * s - 4, 1);   // blinds
        g.fillStyle = '#5d646b'; g.fillRect(x, wy0, 3, wy1 - wy0);
      }
    }
    // the shop floor: roller shutters, doors, labels
    const my = (m2) => h - (m2 / 4.4) * hu;
    const shutters = [[6, 'STORES'], [20, 'WHEELS & BRAKES'], [44, 'COMPONENT SHOP'], [58, 'TOOL CRIB']];
    const doors = [[14, 'AVIONICS'], [29, 'NDT LAB'], [37, 'CREW ROOM'], [52, 'QUALITY']];
    for (const [x, label] of shutters) {
      const x0 = x * s, x1 = (x + 4.2) * s;
      if (!lit) {
        g.fillStyle = '#8d949a'; g.fillRect(x0, my(3.6), x1 - x0, my(0) - my(3.6));
        g.fillStyle = '#737a80'; for (let k = my(3.6); k < my(0); k += 3) g.fillRect(x0, k, x1 - x0, 1);
        g.fillStyle = '#4f555b'; g.fillRect(x0 - 3, my(3.9), x1 - x0 + 6, my(3.6) - my(3.9));
      }
      g.fillStyle = lit ? '#fff' : '#1d4f8f'; g.font = font(700, 11); g.textAlign = 'center';
      if (!lit) { g.fillRect((x0 + x1) / 2 - 58, my(4.35), 116, my(3.95) - my(4.35)); g.fillStyle = '#fff'; }
      g.fillText(label, (x0 + x1) / 2, my(3.98) - 2);
    }
    for (const [x, label] of doors) {
      const x0 = x * s, x1 = (x + 1.1) * s;
      if (!lit) { g.fillStyle = '#1d4f8f'; g.fillRect(x0, my(2.2), x1 - x0, my(0) - my(2.2)); g.fillStyle = '#c9ced2'; g.fillRect(x1 - 7, my(1.1), 4, 2); }
      g.fillStyle = lit ? '#ffe7c2' : '#f3e3c4'; g.fillRect(x0 + 6, my(2.0), x1 - x0 - 12, 8);   // vision panel
      g.fillStyle = lit ? '#fff' : '#26292d'; g.font = font(700, 10); g.textAlign = 'center'; g.fillText(label, (x0 + x1) / 2, my(2.5));
    }
  };
  const shopMat = new THREE.MeshStandardMaterial({ name: 'hg_shop', map: canvasTex(2048, 256, shopDraw(false), { repeat: false, aniso, k: SHARP }), roughness: 0.6,
    emissive: 0xffffff, emissiveMap: canvasTex(2048, 256, shopDraw(true), { repeat: false, aniso, k: SHARP }), emissiveIntensity: 0.75 });

  // offices outside: white panels, two ribbon windows, lit warm behind; one tile is 12 m long, the full 8.6 m tall
  const officeDraw = (lit) => (g, w, h) => {
    const s = h / 8.6, y = (m2) => h - m2 * s;
    g.fillStyle = lit ? '#000' : '#e6e4df'; g.fillRect(0, 0, w, h);
    if (!lit) { g.fillStyle = '#c9c6c0'; g.fillRect(0, y(8.6), w, 0.6 * s); g.fillStyle = '#bdb9b2'; for (let x = 0; x < w; x += 3 * s) g.fillRect(x, 0, 2, h); }
    // (the glass is one dark tone; the lit rooms behind it come from the emissive copy, most of them on)
    for (const [a, b] of [[1.0, 3.2], [5.0, 7.2]]) for (let x = 0; x < w; x += 1.5 * s) {
      const on = Math.random() < 0.75;
      g.fillStyle = lit ? (on ? `rgba(255,222,172,${0.55 + Math.random() * 0.3})` : '#000') : '#3b4954';
      g.fillRect(x + 2, y(b), 1.5 * s - 4, (b - a) * s);
      if (!lit) { g.fillStyle = 'rgba(160,180,195,0.18)'; g.fillRect(x + 2, y(b), 1.5 * s - 4, (b - a) * s * 0.3); g.fillStyle = '#59616a'; g.fillRect(x, y(b), 2, (b - a) * s); }
    }
  };
  const officeMat = new THREE.MeshStandardMaterial({ name: 'hg_office', map: canvasTex(512, 368, officeDraw(false), { aniso }), roughness: 0.55,
    emissive: 0xffffff, emissiveMap: canvasTex(512, 368, officeDraw(true), { aniso }), emissiveIntensity: 0.7 });
  // the link block: a curtain wall, three floors of 4.2 m, lit; one tile 6 m wide by 12.6 m tall
  const curtainDraw = (lit) => (g, w, h) => {
    const s = h / 12.6, y = (m2) => h - m2 * s;
    g.fillStyle = lit ? '#000' : '#3d5363'; g.fillRect(0, 0, w, h);
    for (let f = 0; f < 3; f++) for (let x = 0; x < w; x += 1.5 * s) {
      const k = Math.random();
      g.fillStyle = lit ? `rgba(255,224,176,${0.5 + k * 0.5})` : `rgba(226,204,160,${0.4 + k * 0.4})`;
      g.fillRect(x + 2, y(f * 4.2 + 3.4), 1.5 * s - 4, 2.9 * s);
    }
    if (!lit) {
      g.fillStyle = '#8b939a'; for (let x = 0; x < w; x += 1.5 * s) g.fillRect(x, 0, 3, h);
      for (let f = 0; f <= 3; f++) g.fillRect(0, y(f * 4.2) - 4, w, 8);
    }
  };
  const curtainMat = new THREE.MeshStandardMaterial({ name: 'hg_curtain', map: canvasTex(128, 256, curtainDraw(false), { aniso }), roughness: 0.15, metalness: 0.4,
    emissive: 0xffffff, emissiveMap: canvasTex(128, 256, curtainDraw(true), { aniso }), emissiveIntensity: 0.65 });

  /** the sign on the door header: AVIATIONSPOT ENGINEERING, the hangar's number in a roundel */
  const signMat = (n, wide = 54) => {   // (3.4 m tall)
    const draw = (lit) => (g, w, h) => {
      g.fillStyle = lit ? '#000' : '#12355f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = font(800, 70); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('AVIATIONSPOT  ENGINEERING', w * 0.5, h * 0.5 + 4);
      for (const cx of [h * 0.62, w - h * 0.62]) {
        g.fillStyle = lit ? '#f6c33a' : '#f0b419'; g.beginPath(); g.arc(cx, h / 2, h * 0.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = lit ? '#000' : '#12355f'; g.font = font(800, 52); g.fillText(`H${n}`, cx, h / 2 + 3);
      }
      if (!lit) { g.fillStyle = '#f0b419'; g.fillRect(0, h - 6, w, 6); }
    };
    const W2 = Math.round((wide / 3.4) * 128);
    return new THREE.MeshStandardMaterial({ name: `hg_sign${n}`, map: canvasTex(W2, 128, draw(false), { repeat: false, aniso, k: SHARP }), roughness: 0.4, metalness: 0.2,
      emissive: 0xffffff, emissiveMap: canvasTex(W2, 128, draw(true), { repeat: false, aniso, k: SHARP }), emissiveIntensity: 0.85 });
  };
  const mroSign = (() => {
    const draw = (lit) => (g, w, h) => {
      g.fillStyle = lit ? '#000' : '#12355f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = font(800, 54); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('MRO', w / 2, h * 0.38);
      g.font = font(600, 19); g.fillText('ENGINEERING · RECEPTION', w / 2, h * 0.78);
    };
    return new THREE.MeshStandardMaterial({ name: 'hg_mro_sign', map: canvasTex(256, 128, draw(false), { repeat: false, aniso, k: 2 * SHARP }), roughness: 0.4,
      emissive: 0xffffff, emissiveMap: canvasTex(256, 128, draw(true), { repeat: false, aniso, k: 2 * SHARP }), emissiveIntensity: 0.9 });
  })();

  // ---------------------------------------------------------------- geometry helpers: static parts merged by material
  const groups = {}, binsOf = new Map();
  let G = null;
  const use = (key) => { if (!groups[key]) { groups[key] = new THREE.Group(); groups[key].name = `hangar_${key}`; scene.add(groups[key]); } G = key; };
  const add = (mat, geo) => { const k = G; if (!binsOf.has(k)) binsOf.set(k, new Map()); const b = binsOf.get(k); if (!b.has(mat)) b.set(mat, []); b.get(mat).push(geo); return geo; };
  let T = null;   // a placement for small kit (addT), or null
  const addT = (mat, geo) => add(mat, T ? geo.applyMatrix4(T) : geo);
  const box = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const dummy = new THREE.Object3D();
  const beam = (a, b, w, h = w) => {
    const g = new THREE.BoxGeometry(w, h, a.distanceTo(b));
    dummy.position.copy(a).add(b).multiplyScalar(0.5); dummy.up.set(0, 1, 0);
    if (Math.abs(b.x - a.x) < 1e-6 && Math.abs(b.z - a.z) < 1e-6) dummy.up.set(1, 0, 0);
    dummy.lookAt(b); dummy.updateMatrix(); return g.applyMatrix4(dummy.matrix);
  };
  /** a surface through a grid of points rows[i][j], facing `want` */
  const sheet = (rows, uvf, want) => {
    const nI = rows.length, nJ = rows[0].length, pos = [], uv = [], idx = [];
    for (const row of rows) for (const p of row) { pos.push(p.x, p.y, p.z); uv.push(...uvf(p)); }
    const n = new THREE.Vector3().subVectors(rows[0][1], rows[0][0]).cross(new THREE.Vector3().subVectors(rows[1][0], rows[0][0]));
    const flip = n.dot(want) < 0;
    for (let i = 0; i < nI - 1; i++) for (let j = 0; j < nJ - 1; j++) {
      const a = i * nJ + j, b = (i + 1) * nJ + j, c = i * nJ + j + 1, d = (i + 1) * nJ + j + 1;
      if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  /** a vertical rectangle on the line (ax, az) -> (bx, bz), y0..y1, facing `want`; u along the wall, v up, `tile` m */
  const wall = (mat, ax, az, bx, bz, y0, y1, want, tile = 6, uv) => {
    const len = Math.hypot(bx - ax, bz - az);
    const rows = [[V(ax, y0, az), V(ax, y1, az)], [V(bx, y0, bz), V(bx, y1, bz)]];
    const f = uv || ((p) => [Math.hypot(p.x - ax, p.z - az) / tile, p.y / tile]);
    return add(mat, sheet(rows, f, want));
  };
  const S = new THREE.Vector3(0, 0, 1), N = new THREE.Vector3(0, 0, -1), E = new THREE.Vector3(1, 0, 0), Wv = new THREE.Vector3(-1, 0, 0), UP = new THREE.Vector3(0, 1, 0), DN = new THREE.Vector3(0, -1, 0);

  // ---------------------------------------------------------------- kit (small things, placed by T)
  const kit = {
    /** a mobile work platform: deck at `deck` m, w across, d along, handrails, a stair down at its -z end */
    platform(w, d, deck, stair = true) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        addT(yellow, box(sx * w / 2 - 0.06, sx * w / 2 + 0.06, 0.25, deck, sz * d / 2 - 0.06, sz * d / 2 + 0.06));
        addT(darkIn, box(sx * w / 2 - 0.12, sx * w / 2 + 0.12, 0, 0.25, sz * d / 2 - 0.12, sz * d / 2 + 0.12));   // castors
      }
      for (const y of [0.35, deck * 0.5]) { addT(yellow, box(-w / 2, w / 2, y, y + 0.08, -d / 2 - 0.04, -d / 2 + 0.04)); addT(yellow, box(-w / 2, w / 2, y, y + 0.08, d / 2 - 0.04, d / 2 + 0.04)); }
      addT(darkIn, box(-w / 2, w / 2, deck, deck + 0.1, -d / 2, d / 2));
      for (const y of [deck + 0.55, deck + 1.1]) {
        addT(yellow, box(-w / 2, -w / 2 + 0.06, y, y + 0.05, -d / 2, d / 2));
        addT(yellow, box(w / 2 - 0.06, w / 2, y, y + 0.05, -d / 2, d / 2));
        addT(yellow, box(-w / 2, w / 2, y, y + 0.05, d / 2 - 0.06, d / 2));
      }
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) addT(yellow, box(sx * w / 2 - 0.03, sx * w / 2 + 0.03, deck, deck + 1.15, sz * d / 2 - 0.03, sz * d / 2 + 0.03));
      if (stair) {
        const run = deck * 1.1, z0 = -d / 2, z1 = -d / 2 - run;
        for (const sx of [-1, 1]) {
          addT(yellow, beam(V(sx * (w / 2 - 0.1), 0.05, z1), V(sx * (w / 2 - 0.1), deck, z0), 0.08, 0.22));
          addT(yellow, beam(V(sx * (w / 2 - 0.1), 1.0, z1), V(sx * (w / 2 - 0.1), deck + 1.0, z0), 0.05, 0.05));
        }
        const n = Math.max(3, Math.round(deck / 0.22));
        for (let i = 1; i < n; i++) { const t = i / n; addT(darkIn, box(-w / 2 + 0.15, w / 2 - 0.15, t * deck - 0.03, t * deck, z1 + t * run - 0.14, z1 + t * run + 0.14)); }
      }
    },
    /** a spare engine on its transport stand, its axis along z */
    engine() {
      const y = 1.55, r = 1.02, len = 3.0;
      addT(nacelle, new THREE.CylinderGeometry(r, r * 0.9, len, 28, 1, true).rotateX(Math.PI / 2).translate(0, y, 0));
      addT(chrome, new THREE.TorusGeometry(r - 0.04, 0.09, 8, 28).translate(0, y, len / 2));
      addT(darkIn, new THREE.CircleGeometry(r - 0.08, 28).translate(0, y, len / 2 - 0.35));
      addT(chrome, new THREE.ConeGeometry(0.28, 0.55, 16).rotateX(Math.PI / 2).translate(0, y, len / 2 - 0.08));
      addT(darkIn, new THREE.CylinderGeometry(0.5, 0.65, 0.9, 18).rotateX(Math.PI / 2).translate(0, y, -len / 2 - 0.4));
      addT(chrome, new THREE.ConeGeometry(0.34, 0.8, 14).rotateX(-Math.PI / 2).translate(0, y, -len / 2 - 1.1));
      for (const sz of [-0.9, 0.9]) { addT(yellow, box(-1.2, 1.2, 0.35, 0.55, sz - 0.12, sz + 0.12)); addT(yellow, box(-0.9, -0.75, 0.55, y - 0.6, sz - 0.08, sz + 0.08)); addT(yellow, box(0.75, 0.9, 0.55, y - 0.6, sz - 0.08, sz + 0.08)); }
      addT(yellow, box(-1.2, -1.0, 0.35, 0.55, -1.7, 1.7)); addT(yellow, box(1.0, 1.2, 0.35, 0.55, -1.7, 1.7));
      for (const [sx, sz] of [[-1, -1.5], [1, -1.5], [-1, 1.5], [1, 1.5]]) addT(tyre, new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12).rotateZ(Math.PI / 2).translate(sx * 1.1, 0.2, sz));
    },
    /** pallet racking along z: `bays` of 2.7 m, three levels, cartons and bins on them; depth 1.1 m */
    rack(bays) {
      const L2 = bays * 2.7;
      for (let i = 0; i <= bays; i++) for (const sx of [-0.55, 0.55]) addT(blue, box(sx - 0.05, sx + 0.05, 0, 6.2, i * 2.7 - 0.05, i * 2.7 + 0.05));
      for (const y of [0.15, 2.0, 3.9, 5.8]) for (const sx of [-0.55, 0.55]) addT(orange, box(sx - 0.05, sx + 0.05, y, y + 0.14, 0, L2));
      let k = 0;
      for (const y of [0.29, 2.14, 4.04]) for (let i = 0; i < bays; i++) for (let j = 0; j < 3; j++) {
        if ((k++ * 7) % 5 === 0) continue;
        const z0 = i * 2.7 + 0.15 + j * 0.85, hh = 0.6 + ((k * 13) % 7) * 0.12;
        addT((k % 3) ? carton : bins, box(-0.45, 0.45, y, y + hh, z0, z0 + 0.75));
      }
    },
    /** a roll cabinet: red, a darker top */
    cabinet() { addT(red, box(-0.5, 0.5, 0.12, 1.1, -0.32, 0.32)); addT(darkIn, box(-0.52, 0.52, 1.1, 1.14, -0.34, 0.34)); for (let y = 0.3; y < 1.05; y += 0.15) addT(chrome, box(-0.42, 0.42, y, y + 0.02, -0.34, -0.32)); },
    bench() { addT(steelIn, box(-1.1, 1.1, 0.86, 0.92, -0.4, 0.4)); for (const sx of [-1, 1]) addT(darkIn, box(sx * 1.0 - 0.04, sx * 1.0 + 0.04, 0, 0.86, -0.35, 0.35)); addT(blue, box(-1.1, 1.1, 0.92, 1.9, 0.36, 0.4)); },
    tyres(n) { for (let i = 0; i < n; i++) addT(tyre, new THREE.TorusGeometry(0.42, 0.16, 8, 20).rotateX(Math.PI / 2).translate(0, 0.17 + i * 0.32, 0)); },
  };
  const at = (x, z, yaw = 0) => { T = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z); };

  // ---------------------------------------------------------------- the two hangars
  const LAMPS = [];   // (x, z) of the high-bay lights, for the floor's pools of light
  m.xs.forEach((hx, h) => {
    use(`h${h + 1}`); T = null;
    const xw = hx - hw, xe = hx + hw;
    const zShop = zb - HG.shop;

    // ---- walls, outside: plinth, cladding, the translucent band, a blue band under the eaves
    for (const [x, want] of [[xw, Wv], [xe, E]]) {
      wall(plinth, x, zd, x, zb, 0, 1.2, want);
      wall(clad, x, zd, x, zb, 1.2, 12.8, want);
      wall(poly, x, zd, x, zb, 12.8, 15.6, want, 6, (p) => [(p.z - zd) / 6, (p.y - 12.8) / 2.8]);
      wall(clad, x, zd, x, zb, 15.6, 17.4, want);
      wall(accent, x + want.x * 0.15, zd - 0.6, x + want.x * 0.15, zb + 0.6, 17.4, 18.05, want);
      add(accent, box(x - 0.15 + want.x * 0.15, x + 0.15 + want.x * 0.15, 17.3, 17.4, zd - 0.6, zb + 0.6));
    }
    // the back wall, up to the roof
    {
      const rows = [];
      for (let dx = -hw; dx <= hw + 1e-6; dx += 2.5) rows.push([V(hx + dx, 1.2, zb), V(hx + dx, roofY(dx), zb)]);
      add(clad, sheet(rows, (p) => [(p.x - xw) / 6, p.y / 6], S));
      wall(plinth, xw, zb, xe, zb, 0, 1.2, S);
    }
    // the front: pocket walls each side of the opening, the door header above it, the sign on the header
    for (const s of [-1, 1]) {
      const a = hx + s * HG.open, b = hx + s * hw;
      wall(plinth, a, zd, b, zd, 0, 1.2, N); wall(clad, a, zd, b, zd, 1.2, HG.doorH, N);
      wall(liner, a, zd + 0.3, b, zd + 0.3, 0, HG.doorH, S);                                 // (its inner face)
      add(dark, box(a - s * 0.25, a, 0, HG.doorH, zd - 0.05, zd + 2.4));                    // the jamb
    }
    {
      const rows = [];
      for (let dx = -hw; dx <= hw + 1e-6; dx += 2.5) rows.push([V(hx + dx, HG.doorH, zd), V(hx + dx, roofY(dx) + 0.02, zd)]);
      add(clad, sheet(rows, (p) => [(p.x - xw) / 6, p.y / 6], N));
      add(accent, box(xw, xe, HG.doorH - 0.15, HG.doorH + 0.5, zd - 0.12, zd + 0.02));        // a blue band along its foot
      // (seen from the apron, looking south, west is on the right: u runs east to west)
      const sign = signMat(h + 1);
      add(sign, sheet([[V(hx - 27, 18.0, zd - 0.06), V(hx - 27, 21.4, zd - 0.06)], [V(hx + 27, 18.0, zd - 0.06), V(hx + 27, 21.4, zd - 0.06)]],
        (p) => [(hx + 27 - p.x) / 54, (p.y - 18.0) / 3.4], N));
      // a smaller one on the back, for the gate road (seen looking north: u runs west to east)
      add(sign, sheet([[V(hx + 15, 14.2, zb + 0.06), V(hx + 15, 16.09, zb + 0.06)], [V(hx - 15, 14.2, zb + 0.06), V(hx - 15, 16.09, zb + 0.06)]],
        (p) => [(p.x - (hx - 15)) / 30, (p.y - 14.2) / 1.89], S));
      add(steelOut, box(xw, xe, HG.doorH - 0.02, HG.doorH, zd, zd + 2.4));                    // the header's underside
      add(dark, box(hx - HG.open, hx + HG.open, HG.doorH - 0.3, HG.doorH, zd + 0.2, zd + 2.0));  // the door's top guide
      // floodlights under the header, over the apron
      for (const dx of [-26, -15, -5, 5, 15, 26]) { add(dark, box(hx + dx - 0.45, hx + dx + 0.45, HG.doorH - 0.6, HG.doorH - 0.15, zd - 0.7, zd - 0.1)); add(lamp, box(hx + dx - 0.38, hx + dx + 0.38, HG.doorH - 0.62, HG.doorH - 0.6, zd - 0.64, zd - 0.16)); }
    }
    // ---- the roof: a shallow barrel, overhanging 0.6 m, skylights along the ridge and the two flanks
    {
      const top = [];
      for (let dx = -hw - 0.6; dx <= hw + 0.6 + 1e-6; dx += (HG.W + 1.2) / 36) { const r = []; for (let z = zd - 0.6; z <= zb + 0.6 + 1e-6; z += (HG.D + 1.2) / 6) r.push(V(hx + dx, roofY(dx), z)); top.push(r); }
      add(roof, sheet(top, (p) => [(p.z - zd) / 12, (p.x - xw) / 12], UP));
      for (const z of [zd - 0.6, zb + 0.6]) {
        const rows = top.map((r) => { const p = z < zd ? r[0] : r[r.length - 1]; return [V(p.x, p.y - 0.55, z), V(p.x, p.y + 0.02, z)]; });
        add(steelOut, sheet(rows, () => [0, 0], z < zd ? N : S));
      }
      for (const [dx, w2] of [[-17, 0.8], [0, 1.1], [17, 0.8]]) {
        const a = [], b = [];
        for (const d of [-w2, w2]) {
          const ra = [], rb = [];
          for (let z = zd + 4; z <= zb - 3 + 1e-6; z += (HG.D - 7) / 4) { ra.push(V(hx + dx + d, roofY(dx + d) + 0.1, z)); rb.push(V(hx + dx + d, roofY(dx + d) - 0.42, z)); }
          a.push(ra); b.push(rb);
        }
        add(skyTop, sheet(a, (p) => [p.x, p.z], UP));
        add(skyIn, sheet(b, (p) => [p.x, p.z], DN));
      }
    }

    // ---- inside: liner on the walls and under the roof
    for (const [x, want] of [[xw + 0.3, E], [xe - 0.3, Wv]]) {
      wall(liner, x, zd + 0.3, x, zb - 0.3, 0, 12.8, want);
      wall(skyIn, x, zd + 0.3, x, zb - 0.3, 12.8, 15.6, want, 6, () => [0, 0]);
      wall(liner, x, zd + 0.3, x, zb - 0.3, 15.6, HG.eave - 0.2, want);
    }
    {
      const back = [], head = [], under = [];
      for (let dx = -hw + 0.3; dx <= hw - 0.3 + 1e-6; dx += (HG.W - 0.6) / 28) {
        back.push([V(hx + dx, 8.4, zb - 0.3), V(hx + dx, roofY(dx) - 0.35, zb - 0.3)]);
        head.push([V(hx + dx, HG.doorH, zd + 2.4), V(hx + dx, roofY(dx) - 0.35, zd + 2.4)]);
        under.push([V(hx + dx, roofY(dx) - 0.35, zd + 2.4), V(hx + dx, roofY(dx) - 0.35, zb - 0.3)]);
      }
      add(liner, sheet(back, (p) => [(p.x - xw) / 6, p.y / 6], N));
      add(liner, sheet(head, (p) => [(p.x - xw) / 6, p.y / 6], S));
      add(liner, sheet(under, (p) => [(p.x - xw) / 6, (p.z - zd) / 6], DN));
    }

    // ---- the frames: portal columns and a curved truss every ~6.2 m, purlins, the high-bay lights
    const frames = []; for (let i = 0; i < 7; i++) frames.push(zd + 3.4 + (i * (zShop - 0.8 - (zd + 3.4))) / 6);
    const NODES = 16, nodeX = []; for (let i = 0; i <= NODES; i++) nodeX.push(-hw + 0.7 + (i * (HG.W - 1.4)) / NODES);
    const yTop = (dx) => roofY(dx) - 0.6, yBot = (dx, i) => (i === 0 || i === NODES ? HG.eave - 2.6 : yTop(dx) - 1.7);
    for (const z of frames) {
      for (const dx of [-hw + 0.7, hw - 0.7]) add(steelIn, box(hx + dx - 0.3, hx + dx + 0.3, 0, HG.eave - 2.4, z - 0.22, z + 0.22));
      for (let i = 0; i < NODES; i++) {
        const a = nodeX[i], b = nodeX[i + 1];
        add(steelIn, beam(V(hx + a, yTop(a), z), V(hx + b, yTop(b), z), 0.28, 0.32));
        add(steelIn, beam(V(hx + a, yBot(a, i), z), V(hx + b, yBot(b, i + 1), z), 0.28, 0.32));
        add(steelIn, beam(i % 2 ? V(hx + a, yTop(a), z) : V(hx + a, yBot(a, i), z), i % 2 ? V(hx + b, yBot(b, i + 1), z) : V(hx + b, yTop(b), z), 0.16));
        if (i) add(steelIn, beam(V(hx + a, yBot(a, i), z), V(hx + a, yTop(a), z), 0.14));
      }
      for (const i of [3, 6, 10, 13]) {
        const dx = nodeX[i], yb = yBot(dx, i);
        add(dark, beam(V(hx + dx, yb, z), V(hx + dx, yb - 0.9, z), 0.04));
        add(darkIn, new THREE.CylinderGeometry(0.42, 0.3, 0.32, 14).translate(hx + dx, yb - 1.05, z));
        add(lamp, new THREE.CircleGeometry(0.36, 14).rotateX(Math.PI / 2).translate(hx + dx, yb - 1.22, z));
        if (h === 0) LAMPS.push([dx, z - zd]);
      }
    }
    for (let i = 1; i < NODES; i += 2) { const dx = nodeX[i]; add(steelIn, box(hx + dx - 0.08, hx + dx + 0.08, yTop(dx) + 0.05, yTop(dx) + 0.22, zd + 2.4, zb - 0.3)); }
    // the bridge crane: runway beams on the columns at 14 m, a yellow girder across, its hoist
    for (const dx of [-hw + 1.3, hw - 1.3]) {
      add(steelIn, box(hx + dx - 0.25, hx + dx + 0.25, 13.6, 14.4, zd + 2.6, zShop - 0.4));
      for (const z of frames) add(steelIn, box(hx + dx - 0.3, hx + dx + 0.3, 13.2, 13.6, z - 0.2, z + 0.2));
    }
    {
      const zc = h === 0 ? zd + 29 : zd + 24;
      add(yellow, box(xw + 1.3, xe - 1.3, 14.4, 15.5, zc - 0.5, zc + 0.5));
      for (const dx of [-hw + 1.3, hw - 1.3]) add(yellow, box(hx + dx - 0.4, hx + dx + 0.4, 14.3, 15.1, zc - 1.6, zc + 1.6));
      const tx = hx + (h === 0 ? -11 : 6);
      add(yellow, box(tx - 1.0, tx + 1.0, 13.7, 14.4, zc - 0.9, zc + 0.9));
      add(dark, box(tx - 0.03, tx + 0.03, 9.2, 13.7, zc - 0.03, zc + 0.03));
      add(darkIn, box(tx - 0.3, tx + 0.3, 8.6, 9.2, zc - 0.2, zc + 0.2));
    }

    // ---- the back shop: shop doors below, offices behind a balcony on the mezzanine, a stair up at the west end
    {
      const x0 = xw + 0.3, x1 = xe - 0.3, zf = zShop, zu = zShop + 1.5;
      add(shopMat, sheet([[V(x0, 0, zf), V(x0, 4.4, zf)], [V(x1, 0, zf), V(x1, 4.4, zf)]], (p) => [(x1 - p.x) / (x1 - x0), (p.y / 4.4) * 0.5], N));   // (seen looking south: u runs east to west)
      add(shopMat, sheet([[V(x0, 4.75, zu), V(x0, 8.3, zu)], [V(x1, 4.75, zu), V(x1, 8.3, zu)]], (p) => [(x1 - p.x) / (x1 - x0), 0.5 + ((p.y - 4.75) / 3.55) * 0.5], N));
      add(steelIn, box(x0, x1, 4.4, 4.75, zf - 0.05, zb - 0.3));       // the mezzanine slab
      add(steelIn, box(x0, x1, 8.3, 8.6, zu - 0.2, zb - 0.3));         // the offices' roof
      // balcony rail
      for (let x = x0 + 13.5; x <= x1; x += 1.5) add(yellow, box(x - 0.03, x + 0.03, 4.75, 5.85, zf + 0.02, zf + 0.08));
      for (const y of [5.3, 5.85]) add(yellow, box(x0 + 13.5, x1, y - 0.04, y, zf + 0.02, zf + 0.08));
      // the stair: a straight flight along the face, from the floor at x0 + 13.5 up to the balcony at x0 + 6
      const sa = x0 + 13.5, sb = x0 + 6, z0 = zf - 1.35, z1 = zf - 0.1, n = 20;
      for (const z of [z0, z1]) { add(yellow, beam(V(sa, 0.1, z), V(sb, 4.6, z), 0.08, 0.26)); add(yellow, beam(V(sa, 1.1, z), V(sb, 5.6, z), 0.05)); }
      for (let i = 1; i < n; i++) { const t = i / n, x = sa + (sb - sa) * t; add(darkIn, box(x - 0.16, x + 0.16, t * 4.4 - 0.03, t * 4.4, z0, z1)); }
      add(darkIn, box(x0, sb, 4.4, 4.75, z0, zf));   // the landing
      for (const y of [5.3, 5.85]) add(yellow, box(x0, sb, y - 0.04, y, z0 - 0.02, z0 + 0.04));
    }

    // ---- the floor: epoxy with its bay markings, pools of light under the lamps (drawn when both hangars' lamps are known)
    // ---- the door leaves: eight, on four tracks; stacked at both ends (hangar 1) or one end stacked, part shut (2)
    const stackX = HG.open - HG.leaf / 2;
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
      let cx = s * stackX;
      if (h === 1 && s > 0 && k >= 2) cx = stackX - (k - 1) * HG.leaf;
      const z = zd + 0.35 + k * 0.42;
      add(leafMat, box(hx + cx - HG.leaf / 2, hx + cx + HG.leaf / 2, 0.02, HG.doorH - 0.32, z, z + 0.3));
    }
    for (let k = 0; k < 4; k++) add(dark, box(xw + 0.3, xe - 0.3, 0.02, 0.07, zd + 0.42 + k * 0.42, zd + 0.58 + k * 0.42));   // floor tracks

    // ---- kit inside
    const cfg = h === 0
      ? { plat: [[hx + 8.9, zd + 26.5, 2.2, 3.6, 1.6], [hx - 8.9, zd + 26.5, 2.2, 3.6, 1.6], [hx + 3.4, zd + 34.4, 2.2, 2.6, 2.7], [hx + 2.4, zd + 4.2, 2.2, 2.6, 7.6]],
        engine: [hx - 27, zd + 21, 0.25], rack: [xw + 1.2, zd + 9, 6], cab: [[xe - 1.0, zd + 10], [xe - 1.0, zd + 11.2], [xe - 1.0, zd + 16], [xe - 1.0, zd + 17.2], [xe - 1.0, zd + 25]],
        bench: [[xe - 1.0, zd + 13.6], [xe - 1.0, zd + 21]], tyres: [[xe - 3.0, zShop - 1.6, 4], [xe - 4.2, zShop - 1.6, 3], [xe - 3.6, zShop - 2.8, 4]] }
      : { plat: [[hx - 3.9, zd + 18, 1.8, 2.4, 1.2], [hx - 11.5, zd + 22.5, 1.8, 2.4, 1.0]],
        engine: null, rack: [xe - 1.2, zd + 9, 7], cab: [[xw + 1.0, zd + 12], [xw + 1.0, zd + 13.2], [xw + 1.0, zd + 20], [xw + 1.0, zd + 21.2]],
        bench: [[xw + 1.0, zd + 16], [xw + 1.0, zd + 24], [hx + 14, zShop - 1.2]], tyres: [[xw + 3, zShop - 1.6, 3], [xw + 4.2, zShop - 1.6, 4]] };
    for (const [x, z, w, d, deck] of cfg.plat) { at(x, z, z < zd + 10 ? Math.PI : 0); kit.platform(w, d, deck); }
    if (cfg.engine) { at(cfg.engine[0], cfg.engine[1], cfg.engine[2]); kit.engine(); }
    at(cfg.rack[0], cfg.rack[1]); kit.rack(cfg.rack[2]);
    for (const [x, z] of cfg.cab) { at(x, z, x > hx ? -Math.PI / 2 : Math.PI / 2); kit.cabinet(); }
    for (const [x, z] of cfg.bench) { at(x, z, Math.abs(x - hx) > 30 ? (x > hx ? -Math.PI / 2 : Math.PI / 2) : Math.PI); kit.bench(); }
    for (const [x, z, n] of cfg.tyres) { at(x, z); kit.tyres(n); }
    T = null;

    // ---- the offices along the outer side: two storeys, an entrance canopy at the apron end
    {
      const s = h === 0 ? -1 : 1, xa = hx + s * hw, xb = hx + s * (hw + 7), za = zd + 6, zc = zb;
      const out = s < 0 ? Wv : E;
      wall(officeMat, xb, za, xb, zc, 0, 8.6, out, 12, (p) => [(p.z - za) / 12, p.y / 8.6]);
      wall(officeMat, xa, za, xb, za, 0, 8.6, N, 12, (p) => [Math.abs(p.x - xa) / 12, p.y / 8.6]);
      wall(officeMat, xa, zc, xb, zc, 0, 8.6, S, 12, (p) => [Math.abs(p.x - xa) / 12, p.y / 8.6]);
      add(steelOut, box(Math.min(xa, xb) - 0.1, Math.max(xa, xb) + 0.1, 8.6, 8.9, za - 0.1, zc + 0.1));
      add(accent, box(Math.min(xa, xb) - 0.15, Math.max(xa, xb) + 0.15, 8.0, 8.65, za - 0.15, za + 0.05));
      add(steelOut, box(Math.min(xa, xb) - 0.3, Math.max(xa, xb) + 0.3, 3.3, 3.55, za - 3.2, za));            // canopy
      for (const x of [xa + s * 1.0, xb - s * 0.6]) add(steelOut, box(x - 0.1, x + 0.1, 0, 3.3, za - 3.0, za - 2.8));
      add(lamp, box(Math.min(xa, xb) + 0.6, Math.max(xa, xb) - 0.6, 3.28, 3.3, za - 2.6, za - 0.4));
      add(plinth, box(Math.min(xa, xb) - 2.5 * (s < 0 ? 1 : 0) - 0.3, Math.max(xa, xb) + 2.5 * (s > 0 ? 1 : 0) + 0.3, 0, 0.09, za - 4, zc + 1.5));   // the paving round it
    }
  });

  // ---------------------------------------------------------------- the link block between the hangars
  use('link'); T = null;
  {
    const x0 = m.xs[0] + hw, x1 = m.xs[1] - hw, za = zd + 8, zc = zb + 3, H = 12.6;
    wall(curtainMat, x0, za, x1, za, 0, H, N, 6, (p) => [(p.x - x0) / 6, p.y / H]);
    wall(curtainMat, x0, zc, x1, zc, 0, H, S, 6, (p) => [(p.x - x0) / 6, p.y / H]);
    for (const x of [x0, x1]) wall(curtainMat, x, zb, x, zc, 0, H, x === x0 ? Wv : E, 6, (p) => [(p.z - zb) / 6, p.y / H]);
    add(steelOut, box(x0 - 0.2, x1 + 0.2, H, H + 0.5, za - 0.2, zc + 0.2));
    add(accent, box(x0 - 0.25, x1 + 0.25, H - 0.6, H + 0.52, zc + 0.2, zc + 0.3));
    // entrance at the gate road: a canopy, and the sign above it
    add(steelOut, box(x0 - 1.5, x1 + 1.5, 3.4, 3.7, zc, zc + 4));
    for (const x of [x0 - 1.2, x1 + 1.2]) add(steelOut, box(x - 0.12, x + 0.12, 0, 3.4, zc + 3.6, zc + 3.85));
    add(lamp, box(x0 - 1, x1 + 1, 3.38, 3.4, zc + 0.4, zc + 3.6));
    add(mroSign, sheet([[V(x0 + 0.3, 8.6, zc + 0.32), V(x0 + 0.3, 11.6, zc + 0.32)], [V(x1 - 0.3, 8.6, zc + 0.32), V(x1 - 0.3, 11.6, zc + 0.32)]],
      (p) => [(p.x - x0 - 0.3) / (x1 - x0 - 0.6), (p.y - 8.6) / 3], S));
    add(mroSign, sheet([[V(x1 - 0.3, 8.6, za - 0.06), V(x1 - 0.3, 11.6, za - 0.06)], [V(x0 + 0.3, 8.6, za - 0.06), V(x0 + 0.3, 11.6, za - 0.06)]],
      (p) => [(x1 - 0.3 - p.x) / (x1 - x0 - 0.6), (p.y - 8.6) / 3], N));
  }

  // ---------------------------------------------------------------- the floors (one canvas per hangar)
  const PX = 1024 / HG.W, FH = Math.round(HG.D * PX);
  const floorMat = (h) => {
    const hx = m.xs[h];
    const X = (dx) => (dx + hw) * PX, Y = (dz) => dz * PX;   // (canvas top = the door, left = west)
    const col = canvasTex(1024, FH, (g, w, hh) => {
      g.fillStyle = '#b6bbbf'; g.fillRect(0, 0, w, hh);
      for (let i = 0; i < 2600; i++) { const k = 160 + Math.random() * 40; g.fillStyle = `rgba(${k},${k + 4},${k + 8},0.18)`; g.fillRect(Math.random() * w, Math.random() * hh, 6 + Math.random() * 30, 2 + Math.random() * 8); }
      g.fillStyle = 'rgba(80,86,92,0.35)';
      for (let dx = -30; dx <= 30; dx += 6) g.fillRect(X(dx), 0, 1, hh);
      for (let dz = 6; dz < HG.D; dz += 6) g.fillRect(0, Y(dz), w, 1);
      // green walkways along the walls and the back shop, white edged
      const walk = (x0, y0, x1, y1) => { g.fillStyle = '#4f8f5b'; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.strokeStyle = '#f4f4f0'; g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0); };
      walk(X(-hw + 0.4), Y(2.6), X(-hw + 1.8), Y(HG.D - HG.shop - 1.6));
      walk(X(hw - 1.8), Y(2.6), X(hw - 0.4), Y(HG.D - HG.shop - 1.6));
      walk(X(-hw + 0.4), Y(HG.D - HG.shop - 1.6), X(hw - 0.4), Y(HG.D - HG.shop - 0.1));
      // where the leaves stack: hatched
      for (const s of [-1, 1]) {
        const a = X(s < 0 ? -HG.open : CLEAR[h][1]), b = X(s < 0 ? CLEAR[h][0] : HG.open);
        g.save(); g.beginPath(); g.rect(Math.min(a, b), Y(0.1), Math.abs(b - a), Y(2.3)); g.clip();
        g.fillStyle = '#1d1e20'; g.fillRect(Math.min(a, b), 0, Math.abs(b - a), Y(2.4));
        g.fillStyle = '#f0b419'; for (let x = Math.min(a, b) - 40; x < Math.max(a, b); x += 16) { g.beginPath(); g.moveTo(x, Y(2.4)); g.lineTo(x + 8, Y(2.4)); g.lineTo(x + 40, 0); g.lineTo(x + 32, 0); g.fill(); }
        g.restore();
      }
      // the aircraft's centreline, its stop bar, wingtip clearance lines (dashed)
      const cx = h === 0 ? 0 : -7.75, stop = h === 0 ? 40 : 30;
      g.fillStyle = '#f0b419';
      g.fillRect(X(cx) - 2, Y(2.4), 4, Y(stop) - Y(2.4));
      g.fillRect(X(cx - 3), Y(stop) - 3, X(cx + 3) - X(cx - 3), 6);
      const tip = h === 0 ? 19.5 : 9;
      for (const s of [-1, 1]) for (let dz = 3; dz < stop - 2; dz += 3) g.fillRect(X(cx + s * tip) - 1.5, Y(dz), 3, Y(1.6));
      g.save(); g.translate(X(cx + 5), Y(stop - 2.2)); g.rotate(Math.PI); g.font = font(800, 22); g.textAlign = 'center'; g.fillText(h === 0 ? 'B737 STOP' : 'BIZJET STOP', 0, 0); g.restore();
      // the hangar's number, big, inside the door (read walking in)
      g.save(); g.translate(X(h === 0 ? 12 : 14), Y(8)); g.rotate(Math.PI); g.fillStyle = 'rgba(240,240,236,0.85)'; g.font = font(800, 90); g.textAlign = 'center'; g.fillText(`H${h + 1}`, 0, 0); g.restore();
      // drip trays and a few stains under where engines stand
      g.fillStyle = 'rgba(60,62,66,0.16)';
      for (const [dx, dz] of h === 0 ? [[-4.9, 27], [4.9, 27], [-27, 21]] : [[-7.75, 22]]) { g.beginPath(); g.ellipse(X(dx), Y(dz), 22, 14, 0, 0, Math.PI * 2); g.fill(); }
    }, { repeat: false, aniso });
    const glow = canvasTex(256, Math.round(FH / 4), (g, w, hh) => {
      const k = w / HG.W;
      g.fillStyle = '#3a3836'; g.fillRect(0, 0, w, hh);
      for (const [dx, dz] of LAMPS) {
        const r = g.createRadialGradient((dx + hw) * k, dz * k, 0, (dx + hw) * k, dz * k, 8 * k);
        r.addColorStop(0, 'rgba(255,242,222,0.95)'); r.addColorStop(1, 'rgba(255,242,222,0)');
        g.fillStyle = r; g.fillRect(0, 0, w, hh);
      }
    }, { repeat: false, aniso });
    const mt = new THREE.MeshStandardMaterial({ name: `hg_floor${h + 1}`, map: col, roughness: 0.24, metalness: 0.05, emissive: 0xfff2e2, emissiveMap: glow, emissiveIntensity: 0.34 });
    const geo = new THREE.PlaneGeometry(HG.W - 0.6, HG.D - 0.6, 4, 3).rotateX(-Math.PI / 2);
    // (laid flat, the plane's v = 1 edge is its north one, the door: the canvas's top)
    geo.translate(hx, 0.065, zd + HG.D / 2);
    return [mt, geo];
  };
  m.xs.forEach((_, h) => { use(`h${h + 1}`); const [mt, geo] = floorMat(h); add(mt, geo); });

  // ---------------------------------------------------------------- one mesh per material per part
  // the shell is single sheets: they cast from both sides (by default a sheet facing the sun casts nothing, and the
  // low sun from the west would light the whole hall through the west wall)
  for (const mt of [clad, plinth, poly, accent, roof, skyTop, steelOut, dark, leafMat, officeMat, curtainMat]) mt.shadowSide = THREE.DoubleSide;
  const INSIDE = new Set([liner, skyIn, steelIn, yellow, darkIn, red, blue, orange, carton, bins, tyre, nacelle, chrome, shopMat, lamp]);
  for (const [key, b] of binsOf) for (const [mat, list] of b) {
    const geos = list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
      if (!n.attributes.normal) n.computeVertexNormals();
      if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
      return n;
    });
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.name = `${key}_${mat.name}`;
    const floor = mat.name.startsWith('hg_floor');
    mesh.castShadow = !INSIDE.has(mat) && !floor && mat !== skyTop;
    mesh.receiveShadow = !(mat === lamp || mat === skyIn);
    groups[key].add(mesh);
  }
  return { groups: Object.values(groups), lamps: LAMPS };
}
