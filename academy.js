// The AviationSpot360 ground school building: exterior, forecourt, lobby, reception, lounge, rooms A and B, door C
// and the corridor out the back. Taken from the Ground School site (coaching-centre/main.js) and built into its own
// group, so the airport scene can place it anywhere. Building space: the facade sits on z = 0 facing +z, the lobby
// runs back to z = -14 (x -8..8), the rooms behind it, and door C's corridor ends in sliding doors at z = -23.
import * as THREE from 'three';
import { texCap, LOW_MEM } from './tier.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { heroFinish } from './hero.js';
import { capTextures } from './gpu.js';
import { BitmapTextureLoader, getKTX2 } from './bitmaps.js';
import { ROOMS as CAMPUS_ROOMS, FLOORS_INFO, partByCode, CAREER_AREAS, SPONSOR_WAYS, PARTNERS } from './campus.js';

let scene = null;     // the building's group (every helper's default parent)
let renderer = null;
let MAX_ANISO = 4;
let T, M;
// The redesigned exterior (a wing for a roof, a tail-fin sign): buildWing below. ?school=old for the earlier design
const SCHOOL_NEW = new URLSearchParams(location.search).get('school') !== 'old';
let LOGO_IMG = null;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => t * t * (3 - 2 * t);
const rand = mulberry32(360);
const COLORS = { navy: 0x111c44, navyDeep: 0x0b163a, cyan: 0x00a2e5 };
const texLoader = new BitmapTextureLoader();
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const PBR_CACHE = new Map();
// the Ground School's room "dive" and live-page machinery isn't part of this site: screens just animate in place
let activeRoom = null;
const DIVE = { room: null, open: false, live: null };
function drawLive() {}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function add(obj, parent = scene, { cast = true, receive = true } = {}) {
  obj.castShadow = cast;
  obj.receiveShadow = receive;
  parent.add(obj);
  return obj;
}
function mesh(geo, mat, x = 0, y = 0, z = 0, parent = scene, opts) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return add(m, parent, opts);
}
/** Box positioned by its centre. */
const box = (w, h, d, mat, x, y, z, parent, opts) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent, opts);
/** Rounded box positioned by its centre. */
const rbox = (w, h, d, r, mat, x, y, z, parent, opts) =>
  mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) - 1e-4), mat, x, y, z, parent, opts);
const cyl = (rt, rb, h, mat, x, y, z, parent, seg = 24, opts) =>
  mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent, opts);
/** Flat panel facing +z, rotated to face `facing` ('+x', '-x', '+z', '-z', 'down', 'up'). */
function panel(w, h, mat, x, y, z, facing = '+z', parent = scene, opts = { cast: false, receive: true }) {
  const m = mesh(new THREE.PlaneGeometry(w, h), mat, x, y, z, parent, opts);
  const rot = { '+z': [0, 0], '-z': [0, Math.PI], '+x': [0, Math.PI / 2], '-x': [0, -Math.PI / 2], down: [Math.PI / 2, 0], up: [-Math.PI / 2, 0] }[facing];
  m.rotation.set(rot[0], rot[1], 0);
  return m;
}

/** A live screen: a static base drawn once, an animated layer drawn over it a dozen times a second while its room is
 *  in view (SCREENS, tickScreens). Returns the texture. */
const SCREENS = [];
function screenTex(base, overlay, room) {
  const src = base.image, c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const g = c.getContext('2d'); g.drawImage(src, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  t.userData.live = base.userData.live = true;   // (redrawn, and drawn from: their pixels stay in memory, gpu.js releaseUploaded)
  SCREENS.push({ g, src, t, overlay, room, at: 0 });
  return t;
}
function tickScreens(now) {
  for (const s of SCREENS) {
    if (!(activeRoom === s.room || DIVE.room === s.room)) continue;
    const tex = now >= s.at && !DIVE.open, live = DIVE.room === s.room && DIVE.live && DIVE.el?.style.visibility === 'visible' && now >= (s.lat || 0); // the texture rests while the page is up
    if (!tex && !live) continue;
    s.g.drawImage(s.src, 0, 0); s.overlay(s.g, s.src.width, s.src.height, now / 1000);
    if (tex) { s.at = now + 80; s.t.needsUpdate = true; }
    if (live) { s.lat = now + 33; drawLive(s); }                  // the page's copy of the screen runs at 30 fps
  }
}
// (k: pixels per drawing unit, for the wall art only: the baked parts are matched by their maps' pixels, academy's matSig)
function canvasTex(w, h, draw, { repeat = null, srgb = true, k = 1 } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d');
  if (k !== 1) g.scale(c.width / w, c.height / h);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = MAX_ANISO;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function repeatOf(tex, rx, ry) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}
function speckle(g, w, h, n, colors, alpha, size = [1, 3]) {
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha * (0.4 + rand() * 0.6);
    g.fillStyle = colors[(rand() * colors.length) | 0];
    const s = size[0] + rand() * (size[1] - size[0]);
    g.fillRect(rand() * w, rand() * h, s, s);
  }
  g.globalAlpha = 1;
}
const DISPLAY = 'Fraunces, Georgia, serif';
const FONT = (weight, px, family = 'Manrope, system-ui, sans-serif') => `${weight} ${px}px ${family}`;

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

function makeTextures(logoWhite) {
  const T = {};

  // Large-format porcelain floor: 2 x 2 tiles of 1.2 m per texture repeat
  T.floor = canvasTex(1024, 1024, (g, w, h) => {
    const n = 2, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const l = 84 + rand() * 3;
      g.fillStyle = `hsl(36 7% ${l}%)`;
      g.fillRect(i * s, j * s, s, s);
    }
    speckle(g, w, h, 9000, ['#ffffff', '#b8b1a6', '#cfc8bc'], 0.18, [1, 2.5]);
    // soft veining
    g.strokeStyle = 'rgba(150,140,128,0.10)'; g.lineWidth = 1.5;
    for (let k = 0; k < 14; k++) {
      g.beginPath(); let x = rand() * w, y = rand() * h; g.moveTo(x, y);
      for (let q = 0; q < 8; q++) { x += (rand() - 0.3) * 90; y += (rand() - 0.5) * 60; g.lineTo(x, y); }
      g.stroke();
    }
    g.fillStyle = '#a49c90';
    for (let i = 0; i <= n; i++) { g.fillRect(i * s - 2, 0, 4, h); g.fillRect(0, i * s - 2, w, 4); }
  });

  // Oak veneer
  T.wood = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#9a7352'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const y = rand() * h, a = 0.05 + rand() * 0.12;
      g.strokeStyle = rand() > 0.5 ? `rgba(70,45,25,${a})` : `rgba(210,170,130,${a})`;
      g.lineWidth = 0.6 + rand() * 2.2;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.012 + i) * 4 + (rand() - 0.5) * 2);
      g.stroke();
    }
  }, { repeat: [1, 1] });

  // Exterior paving: 0.6 x 0.3 m stretcher bond, texture = 2.4 m square
  T.paving = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#6f6c68'; g.fillRect(0, 0, w, h);
    const bw = w / 4, bh = h / 8;
    for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0);
      const l = 50 + rand() * 8;
      g.fillStyle = `hsl(30 4% ${l}%)`;
      g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
    }
    speckle(g, w, h, 12000, ['#2d2b29', '#a5a19b'], 0.2, [1, 2]);
  });

  // Lawn
  T.grass = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2c3a28'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 26000, ['#3a4d32', '#22301f', '#46593a', '#1c2619'], 0.6, [1, 3]);
  });

  // Asphalt for the street beyond the forecourt
  T.asphalt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2a2b2e'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 20000, ['#3c3d41', '#1c1d20', '#4a4b4f'], 0.5, [1, 2]);
  });

  // Facade cladding: navy aluminium panels with fine joints (texture = 3 x 1.5 m)
  T.cladding = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#121d45'; g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, 'rgba(255,255,255,0.025)'); grd.addColorStop(1, 'rgba(0,0,0,0.05)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = '#080f2a';
    g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h);
  });

  // What you see through the upper-floor windows: a lit study hall behind blinds
  T.upperWindows = canvasTex(1024, 256, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#2b3350'); bg.addColorStop(0.5, '#3b3f52'); bg.addColorStop(1, '#1a2036');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // ceiling light strips
    for (let i = 0; i < 9; i++) {
      const x = 40 + i * 112;
      const gl = g.createRadialGradient(x + 30, 26, 2, x + 30, 26, 70);
      gl.addColorStop(0, 'rgba(255,240,215,0.75)'); gl.addColorStop(1, 'rgba(255,240,215,0)');
      g.fillStyle = gl; g.fillRect(x - 50, 0, 160, 120);
      g.fillStyle = 'rgba(255,248,235,0.95)'; g.fillRect(x, 20, 60, 5);
    }
    // desks / heads silhouettes low down
    g.fillStyle = 'rgba(14,18,34,0.7)';
    for (let i = 0; i < 26; i++) g.fillRect(rand() * w, 170 + rand() * 30, 30 + rand() * 50, 60);
    // half-drawn blinds on some bays
    for (let b = 0; b < 8; b++) {
      if (rand() > 0.55) continue;
      const x = b * 128, depth = 50 + rand() * 110;
      g.fillStyle = 'rgba(200,196,186,0.82)'; g.fillRect(x, 0, 128, depth);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      for (let y = 0; y < depth; y += 6) g.fillRect(x, y, 128, 1);
    }
  });

  // Side-block ground-floor windows: offices, dimmer
  T.sideWindows = canvasTex(512, 256, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#2a3048'); bg.addColorStop(1, '#151a2c');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3; i++) {
      const x = 80 + i * 170;
      const gl = g.createRadialGradient(x, 20, 2, x, 20, 90);
      gl.addColorStop(0, 'rgba(255,236,205,0.55)'); gl.addColorStop(1, 'rgba(255,236,205,0)');
      g.fillStyle = gl; g.fillRect(x - 100, 0, 200, 160);
    }
    g.fillStyle = 'rgba(205,200,190,0.75)'; g.fillRect(0, 0, w, 70);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < 70; y += 5) g.fillRect(0, y, w, 1);
  });

  // Logo on a transparent canvas, for the facade and the reception wall
  T.logo = canvasTex(2048, 620, (g, w, h) => {
    g.drawImage(logoWhite, 0, 0, w, h);
  });

  // Door leaves: big letter, a short cyan rule, the room name in spaced capitals
  T.door = (letter, name) => canvasTex(512, 1100, (g, w, h) => {
    g.fillStyle = '#18234f'; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.02;
    for (let i = 0; i < 300; i++) {
      g.fillStyle = rand() > 0.5 ? '#ffffff' : '#000000';
      g.fillRect(rand() * w, 0, 1 + rand() * 2, h);
    }
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 3;
    g.strokeRect(36, 36, w - 72, h - 72);
    g.fillStyle = '#f2f4f8';
    g.font = FONT(500, letter.length > 2 ? 132 : 250, DISPLAY);   // (a room code, F2-07: smaller)
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillText(letter, w / 2, 470, w - 60);
    g.fillStyle = '#00a2e5'; g.fillRect(w / 2 - 34, 516, 68, 4);
    g.fillStyle = 'rgba(242,244,248,0.85)';
    g.font = FONT(700, 27);
    g.letterSpacing = '5px';
    const words = name.toUpperCase().split(' ');
    const lines = words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)] : words;
    lines.forEach((l, i) => g.fillText(l, w / 2 + 2.5, 580 + i * 42));
  });

  // Room sign above each frame: letter tile + room name
  T.plaque = (letter, name) => canvasTex(1024, 220, (g, w, h) => {
    g.fillStyle = '#f4f3ef'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111c44'; g.fillRect(0, 0, h, h);
    g.fillStyle = '#f4f3ef';
    g.font = FONT(500, letter.length > 2 ? 62 : letter.length > 1 ? 96 : 140, DISPLAY); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(letter, h / 2, h / 2 + 6, h - 16);
    g.fillStyle = '#111c44'; g.textAlign = 'left';
    g.font = FONT(700, name.length > 12 ? 78 : 92);
    g.fillText(name, h + 40, h / 2 + 4, w - h - 60);
    g.fillStyle = '#00a2e5'; g.fillRect(h, h - 8, w - h, 8);
  });

  // Hanging wayfinding sign over the walkway, airport style
  T.wayfinding = canvasTex(3072, 340, (g, w, h) => {
    g.fillStyle = '#0e1840'; g.fillRect(0, 0, w, h);
    const arrow = (x, dir) => { // dir -1 = ahead-left, 0 = straight ahead, 1 = ahead-right
      g.save(); g.translate(x, h / 2); g.rotate((dir * Math.PI) / 4);
      g.strokeStyle = '#f2f4f8'; g.lineWidth = 15; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(0, 66); g.lineTo(0, -66); g.moveTo(-46, -20); g.lineTo(0, -66); g.lineTo(46, -20); g.stroke();
      g.restore();
    };
    const tile = (x, letter) => {
      g.fillStyle = '#f2f4f8'; g.fillRect(x, 70, 200, 200);
      g.fillStyle = '#0e1840'; g.font = FONT(500, 160, DISPLAY); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(letter, x + 100, 176);
    };
    const label = (t, x, align) => { g.fillStyle = '#f2f4f8'; g.textAlign = align; g.textBaseline = 'middle'; g.font = FONT(600, 80); g.fillText(t, x, h / 2 + 4, 560); };
    arrow(100, -1); tile(180, 'A'); label('Founder’s Office', 420, 'left');
    tile(1024 + 160, 'C'); label('Airside', 1024 + 400, 'left'); arrow(1024 + 880, 0);
    arrow(w - 100, 1); tile(w - 380, 'B'); label('Team Office  ·  Lift ↑ 1F', w - 420, 'right');
    g.fillStyle = 'rgba(242,244,248,0.25)';
    for (const x of [1024, 2048]) g.fillRect(x - 2, 60, 4, h - 120);
    g.fillStyle = '#00a2e5'; g.fillRect(0, h - 10, w, 10);
  });

  // Entrance monument: logo over a short line of text
  T.monument = canvasTex(2048, 820, (g, w, h) => {
    g.fillStyle = '#111c44'; g.fillRect(0, 0, w, h);
    g.drawImage(logoWhite, 224, 90, 1600, 1600 * (473 / 1564));
    g.fillStyle = '#00a2e5'; g.fillRect(w / 2 - 60, 640, 120, 6);
    g.fillStyle = 'rgba(242,244,248,0.85)'; g.font = FONT(500, 64); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.letterSpacing = '18px';
    g.fillText('GROUND SCHOOL', w / 2 + 9, 740);
  });

  // Notice board: cork with pinned sheets (DGCA ground-school subjects)
  T.notice = canvasTex(1400, 760, (g, w, h) => {
    g.fillStyle = '#a98258'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 40000, ['#7d5c3a', '#c9a173', '#8f6b45', '#d8b384'], 0.55, [1, 3]);
    const sheets = [
      { x: 70, y: 70, w: 340, h: 430, c: '#f6f4ee', title: 'Batch Schedule', lines: ['Mon  Air Navigation', 'Tue  Meteorology', 'Wed  Air Regulations', 'Thu  Technical General', 'Fri  RTR (A) prep', 'Sat  Full mock test'] },
      { x: 450, y: 110, w: 300, h: 250, c: '#eef3f8', title: 'Mock Test', lines: ['Saturday · 10:00', 'Hall A · 2 hours', 'Bring your ID'] },
      { x: 790, y: 60, w: 260, h: 340, c: '#f7f0dc', title: 'Cadet Prep', lines: ['Aptitude drills', 'Interview practice', 'Group discussion'] },
      { x: 1090, y: 90, w: 250, h: 300, c: '#f6f4ee', title: 'Notices', lines: ['Library open 8-8', 'Doubt clinic Wed', 'Mentor hours Fri'] },
      { x: 470, y: 410, w: 380, h: 280, c: '#f6f4ee', title: 'Exam Dates', lines: ['Check the DGCA portal', 'for the next session', 'and book your slot'] },
      { x: 900, y: 440, w: 420, h: 250, c: '#e9eef6', title: 'Welcome, new batch', lines: ['Orientation in the lounge', 'Collect your study kit', 'at the front desk'] },
    ];
    for (const s of sheets) {
      g.save();
      g.translate(s.x + s.w / 2, s.y + s.h / 2);
      g.rotate((rand() - 0.5) * 0.05);
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(-s.w / 2 + 6, -s.h / 2 + 8, s.w, s.h);
      g.fillStyle = s.c; g.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
      g.fillStyle = '#111c44'; g.font = FONT(600, 30); g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillText(s.title, -s.w / 2 + 24, -s.h / 2 + 26);
      g.fillStyle = '#00a2e5'; g.fillRect(-s.w / 2 + 24, -s.h / 2 + 68, 40, 3);
      g.fillStyle = '#3a4160'; g.font = FONT(500, 22);
      s.lines.forEach((l, i) => g.fillText(l, -s.w / 2 + 24, -s.h / 2 + 92 + i * 40));
      // pin
      g.fillStyle = ['#c0392b', '#00a2e5', '#2c3e50', '#d4a017'][(rand() * 4) | 0];
      g.beginPath(); g.arc(0, -s.h / 2 + 12, 9, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  });

  // Framed poster above the lounge sofa: a runway at dusk and the platform's promise
  T.poster = canvasTex(1200, 700, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0b163a'); sky.addColorStop(0.55, '#1d2b5c'); sky.addColorStop(0.62, '#4a4f72'); sky.addColorStop(1, '#141b33');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const hz = h * 0.6;
    // runway in perspective
    g.fillStyle = '#20263a';
    g.beginPath(); g.moveTo(w * 0.5 - 18, hz); g.lineTo(w * 0.5 + 18, hz); g.lineTo(w * 0.86, h); g.lineTo(w * 0.14, h); g.closePath(); g.fill();
    g.fillStyle = 'rgba(240,240,240,0.85)';
    for (let i = 0; i < 9; i++) {
      const t0 = Math.pow(i / 9, 1.8), t1 = Math.pow((i + 0.45) / 9, 1.8);
      const y0 = hz + (h - hz) * t0, y1 = hz + (h - hz) * t1;
      const w0 = 1 + 7 * t0, w1 = 1 + 7 * t1;
      g.beginPath(); g.moveTo(w / 2 - w0, y0); g.lineTo(w / 2 + w0, y0); g.lineTo(w / 2 + w1, y1); g.lineTo(w / 2 - w1, y1); g.fill();
    }
    // edge lights
    for (let i = 0; i < 14; i++) {
      const t = Math.pow(i / 14, 1.6), y = hz + (h - hz) * t;
      const dx = 18 + (w * 0.36 - 18) * t;
      g.fillStyle = 'rgba(255,214,150,0.95)';
      g.beginPath(); g.arc(w / 2 - dx - 6, y, 1.5 + t * 4, 0, 7); g.arc(w / 2 + dx + 6, y, 1.5 + t * 4, 0, 7); g.fill();
    }
    g.fillStyle = '#00a2e5'; g.fillRect(70, 90, 46, 4);
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 54); g.textBaseline = 'top';
    ['Exam practice.', 'Cadet prep.', 'Flight-training discovery.'].forEach((l, i) => g.fillText(l, 70, 120 + i * 66));
  });

  // Rug in the lounge
  T.rug = canvasTex(1024, 820, (g, w, h) => {
    g.fillStyle = '#2a3354'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 30000, ['#323c62', '#222a47', '#3a4468'], 0.5, [1, 3]);
    g.strokeStyle = 'rgba(160,170,200,0.35)'; g.lineWidth = 6;
    g.strokeRect(46, 46, w - 92, h - 92);
  });

  // Clock face
  T.clock = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#f6f5f1'; g.beginPath(); g.arc(w / 2, h / 2, w / 2, 0, 7); g.fill();
    g.fillStyle = '#111c44';
    for (let i = 0; i < 60; i++) {
      g.save(); g.translate(w / 2, h / 2); g.rotate((i / 60) * Math.PI * 2);
      if (i % 5 === 0) g.fillRect(-5, -w / 2 + 26, 10, 46); else g.fillRect(-1.5, -w / 2 + 26, 3, 16);
      g.restore();
    }
  });

  return T;
}

/* ---------- Materials ---------- */
function makeMaterials(T) {
  const M = {};
  const std = (o) => new THREE.MeshStandardMaterial(o);
  M.cladding = std({ map: repeatOf(T.cladding, 1, 1), color: 0xffffff, roughness: 0.85, metalness: 0.1 });
  M.claddingPlain = std({ color: 0x111c44, roughness: 0.85, metalness: 0.1 });
  M.claddingDeep = std({ color: 0x0b163a, roughness: 0.85, metalness: 0.1 });
  M.mullion = std({ color: 0x2b2f38, roughness: 0.75, metalness: 0.3 });
  M.glass = new THREE.MeshPhysicalMaterial({
    color: 0x9fb3c8, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.16,
    envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide, specularIntensity: 1,
  });
  M.darkGlass = std({ color: 0x55627e, roughness: 0.35, metalness: 0.2 });
  M.upperView = std({ map: T.upperWindows, emissive: 0xffe2bf, emissiveMap: T.upperWindows, emissiveIntensity: 0.8, roughness: 1 });
  M.sideView = std({ map: T.sideWindows, emissive: 0xffe2bf, emissiveMap: T.sideWindows, emissiveIntensity: 0.65, roughness: 1 });
  M.concrete = std({ color: 0x8c8984, roughness: 0.92 });
  M.paving = std({ map: T.paving, roughness: 0.85 });
  M.grass = std({ map: T.grass, roughness: 1 });
  M.asphalt = std({ map: T.asphalt, roughness: 0.9 });
  M.hedge = std({ color: 0x2c4128, roughness: 1 });
  M.logo = std({ map: T.logo, transparent: true, emissive: 0xffffff, emissiveMap: T.logo, emissiveIntensity: 0.5, roughness: 0.8, metalness: 0, depthWrite: false });

  M.wall = std({ color: 0xebe8e2, roughness: 0.92 });
  M.wallWarm = std({ color: 0xd9d3c9, roughness: 0.92 });
  M.ceiling = std({ color: 0xf1f0ec, roughness: 0.95 });
  M.floor = std({ map: repeatOf(T.floor, 16 / 2.4, 14 / 2.4), roughness: 0.82, metalness: 0.0, envMapIntensity: 0.5 });
  M.skirting = std({ color: 0x3a3d45, roughness: 0.85 });
  M.featureWall = std({ color: 0x111c44, roughness: 0.75, metalness: 0.05 });
  M.wood = std({ map: T.wood, roughness: 0.85 });
  M.woodDark = std({ map: T.wood, color: 0x7a6a5e, roughness: 0.85 });
  M.deskWhite = std({ color: 0xf2f0eb, roughness: 0.85 });
  M.fabric = std({ color: 0x3a4258, roughness: 1 });
  M.fabricLight = std({ color: 0x8c8a86, roughness: 1 });
  M.fabricAccent = std({ color: 0x2f6c82, roughness: 1 });
  M.leather = std({ color: 0x23252b, roughness: 0.85 });
  M.metal = std({ color: 0xb8bcc2, roughness: 0.6, metalness: 0.6 });
  M.metalDark = std({ color: 0x2a2c31, roughness: 0.75, metalness: 0.3 });
  M.screen = std({ color: 0x0b0f1a, roughness: 0.6, emissive: 0x16305a, emissiveIntensity: 0.6 });
  M.lightPanel = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e6, emissiveIntensity: 2.2 });
  M.lightWarm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a8, emissiveIntensity: 2.4 });
  M.cyanLine = new THREE.MeshStandardMaterial({ color: 0x00a2e5, emissive: 0x00a2e5, emissiveIntensity: 0.6 });
  M.pot = std({ color: 0x3b3a38, roughness: 0.8 });
  M.potLight = std({ color: 0xcfc9bf, roughness: 0.85 });
  M.soil = std({ color: 0x2a211a, roughness: 1 });
  M.stem = std({ color: 0x4a3b28, roughness: 0.9 });
  M.leaves = [0x355236, 0x2c4a2f, 0x3e5e3a, 0x2a4129].map((c) =>
    std({ color: c, roughness: 0.7, side: THREE.DoubleSide }));
  M.paper = std({ color: 0xf3f1ec, roughness: 0.9 });
  M.cork = std({ map: T.notice, roughness: 0.95 });
  M.poster = std({ map: T.poster, roughness: 0.85 });
  M.rug = std({ map: T.rug, roughness: 1 });
  M.clockFace = std({ map: T.clock, roughness: 0.85 });
  M.frameBlack = std({ color: 0x1d1f24, roughness: 0.85, metalness: 0.1 });
  M.books = [0x6d2f2f, 0x1f3a5f, 0x2f4a3a, 0x8a6d3b, 0x3d3f4a, 0x5a4a6a, 0xb7b0a2, 0x111c44].map((c) =>
    std({ color: c, roughness: 0.8 }));
  M.ceramic = std({ color: 0xece9e2, roughness: 0.75 });
  M.paint = std({ color: 0xf4f4f2, roughness: 0.7, metalness: 0 });
  M.paintNavy = std({ color: 0x111c44, roughness: 0.7, metalness: 0 });
  M.paintCyan = std({ color: 0x00a2e5, roughness: 0.7, metalness: 0 });
  M.inlay = std({ color: 0x9aa3ad, roughness: 0.6, metalness: 0.5 });
  M.wayfinding = std({ map: T.wayfinding, emissive: 0xffffff, emissiveMap: T.wayfinding, emissiveIntensity: 0.35, roughness: 0.85 });
  M.monument = std({ map: T.monument, emissive: 0xffffff, emissiveMap: T.monument, emissiveIntensity: 0.2, roughness: 0.85, metalness: 0 });
  M.stone = std({ color: 0x5d5a57, roughness: 0.85 });
  if (SCHOOL_NEW) { M.wall.color.set(0xeee6d8); M.wallWarm.color.set(0xd8ccb8); M.floor.color.set(0xf3ece2); }   // (the new design: warmer)
  return M;
}
const leafGeos = [];
function leafGeo(len, wid) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(wid, len * 0.38, 0, len);
  s.quadraticCurveTo(-wid, len * 0.38, 0, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / len, x = p.getX(i);
    p.setZ(i, y * y * len * 0.35 + Math.abs(x) * 0.35); // droop along the length, fold along the midrib
  }
  g.computeVertexNormals();
  return g;
}
for (let i = 0; i < 4; i++) leafGeos.push(leafGeo(0.22 + i * 0.05, 0.07 + i * 0.015));

/** A potted plant. `height` is the foliage top above the floor. */
function plant(x, z, { height = 1.5, spread = 0.45, potH = 0.48, potR = 0.24, leaves = 70, light = false } = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);
  const prof = [
    new THREE.Vector2(0, 0), new THREE.Vector2(potR * 0.78, 0), new THREE.Vector2(potR * 0.92, potH * 0.4),
    new THREE.Vector2(potR, potH * 0.96), new THREE.Vector2(potR * 1.02, potH), new THREE.Vector2(potR * 0.94, potH),
    new THREE.Vector2(potR * 0.9, potH * 0.92), new THREE.Vector2(0, potH * 0.92),
  ];
  mesh(new THREE.LatheGeometry(prof, 32), light ? M.potLight : M.pot, 0, 0, 0, g);
  cyl(potR * 0.88, potR * 0.88, 0.01, M.soil, 0, potH * 0.88, 0, g);
  // a few stems
  const stems = 3;
  for (let s = 0; s < stems; s++) {
    const st = cyl(0.008, 0.012, height - potH, M.stem, (rand() - 0.5) * 0.06, potH + (height - potH) / 2 - 0.05, (rand() - 0.5) * 0.06, g, 6);
    st.rotation.set((rand() - 0.5) * 0.18, 0, (rand() - 0.5) * 0.18);
  }
  for (let i = 0; i < leaves; i++) {
    const t = Math.pow(rand(), 0.7);
    const y = potH + 0.12 + t * (height - potH - 0.2);
    const r = spread * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.15)));
    const az = rand() * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(az) * r * 0.35, y, Math.sin(az) * r * 0.35);
    pivot.rotation.y = -az + Math.PI / 2;
    g.add(pivot);
    const leaf = new THREE.Mesh(leafGeos[(rand() * leafGeos.length) | 0], M.leaves[(rand() * M.leaves.length) | 0]);
    leaf.rotation.x = 0.5 + rand() * 0.9 - t * 0.3;
    leaf.rotation.z = (rand() - 0.5) * 0.5;
    const sc = 0.8 + rand() * 0.6;
    leaf.scale.setScalar(sc);
    add(leaf, pivot);
  }
  return g;
}

/* ---------- Furniture ---------- */
/** Sofa or armchair built facing +z, origin on the floor at the centre. */
function sofa(width, { seats = 3, accent = false } = {}) {
  if (width < 1.2 && PROPS.prop_lounge_chair) return prop('prop_lounge_chair', 0, 0, 0, 0, { x: Math.max(0.78, width) });
  if (width >= 2 && PROPS.sand_sofa) return prop('sand_sofa', 0, 0, 0, 0, { x: width });
  if (width >= 2 && FURN.sofa3) return placeFurn('sofa3', 0, 0, 0);
  if (width < 1.2 && FURN.lounge_chair) return placeFurn('lounge_chair', 0, 0, 0);
  const g = new THREE.Group();
  const depth = 0.9, armW = 0.16;
  const inner = width - armW * 2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    cyl(0.018, 0.014, 0.1, M.metalDark, sx * (width / 2 - 0.08), 0.05, sz * (depth / 2 - 0.08), g, 10);
  rbox(width, 0.2, depth, 0.03, M.fabric, 0, 0.2, 0, g);
  const cw = inner / seats;
  for (let i = 0; i < seats; i++) {
    const cx = -inner / 2 + cw * (i + 0.5);
    rbox(cw - 0.015, 0.15, 0.66, 0.06, M.fabric, cx, 0.375, 0.1, g);
    const back = rbox(cw - 0.03, 0.42, 0.18, 0.07, M.fabric, cx, 0.66, -0.24, g);
    back.rotation.x = -0.14;
  }
  rbox(width, 0.62, 0.16, 0.04, M.fabric, 0, 0.41, -depth / 2 + 0.08, g);
  for (const sx of [-1, 1]) rbox(armW, 0.5, depth, 0.05, M.fabric, sx * (width / 2 - armW / 2), 0.35, 0, g);
  if (accent) {
    const c = rbox(0.42, 0.4, 0.13, 0.07, M.fabricAccent, inner / 2 - 0.3, 0.62, -0.1, g);
    c.rotation.set(-0.25, -0.3, 0.12);
    const c2 = rbox(0.42, 0.4, 0.13, 0.07, M.fabricLight, -inner / 2 + 0.3, 0.62, -0.1, g);
    c2.rotation.set(-0.25, 0.3, -0.1);
  }
  scene.add(g);
  return g;
}

function officeChair() {
  if (PROPS.prop_task_chair) return prop('prop_task_chair', 0, 0, 0, 0, { y: 1.05 });
  if (FURN.office_chair) return placeFurn('office_chair', 0, 0, 0);
  const g = new THREE.Group();
  rbox(0.5, 0.08, 0.48, 0.03, M.leather, 0, 0.48, 0, g);
  const back = rbox(0.46, 0.56, 0.06, 0.03, M.leather, 0, 0.86, -0.25, g);
  back.rotation.x = -0.1;
  cyl(0.02, 0.02, 0.36, M.metal, 0, 0.27, 0, g, 12);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const arm = box(0.3, 0.03, 0.04, M.metalDark, Math.cos(a) * 0.15, 0.07, Math.sin(a) * 0.15, g);
    arm.rotation.y = -a;
    mesh(new THREE.SphereGeometry(0.025, 10, 8), M.metalDark, Math.cos(a) * 0.3, 0.03, Math.sin(a) * 0.3, g);
  }
  scene.add(g);
  return g;
}

/* ---------- Building ---------- */
const LOBBY = { x0: -8, x1: 8, z0: 0, z1: -14, h: 3.6 };
// the lift in the lobby's back-right corner: the car (centre x, z) rides between the ground floor and the first floor
// (FF, the upper storey's floor at y 4.4); its doors face the lobby (-x) on both floors
const LIFT = { x: 9.2, z: -12.6, w: 2.2, d: 1.9, door: 1.1, dh: 2.2, ff: 4.4 };
// The campus (AviationSpot360_Virtual_Aviation_Academy_Blueprint.pdf): four floors, G to 3, each 4.4 m (?floors=2:
// the earlier two-storey school). The storeys above the first are built in buildUpperFloor.
export const FLOORS = /[?&]floors=2(&|$)/.test(location.search) ? 2 : 4;
export const STOREY = LIFT.ff;
const TOP_Y = STOREY * FLOORS + 0.2;                     // the top of the cladding (the two-storey school's: 9.0)
const FLOOR_KEYS = ['G', 'F', '2', '3'].slice(0, FLOORS); // the lift's landings (F: the first floor)
// the first floor (building space at y = LIFT.ff): DGCA Online Classes (left), Self-study & Mentorship (front right),
// the landing hall between them and the lift; the facade's ribbon windows light both rooms
const FF = { h: 3.9, x0: -13.6, x1: 13.6, front: -0.35, back: -22.6, mid: -1.3, studyBack: -10.6, hallBack: -14.6, liftWall: 8.0 };
const doorLeaves = []; // main entrance sliding leaves
const DOORS = {};      // classroom doors A and B: { pivot, leaf, leafMat, sign, open, hover }
const DOOR_X = { A: -1.65, B: 1.65 };
const DOOR_W = 1.06, DOOR_H = 2.3;
const DOOR_HOLES = [...Object.values(DOOR_X).map((x) => [x - DOOR_W / 2, x + DOOR_W / 2, DOOR_H]), [-0.62, 0.62, 2.42]]; // A, B and the double door C

/** A wall plane from x0..x1 with door-shaped notches cut from the floor up. holes: [xa, xb, height]. */
function holedWall(x0, x1, h, z, facing, holes, mat) {
  const cx = (x0 + x1) / 2, sgn = facing === '+z' ? 1 : -1;
  const local = holes.map(([a, b, hh]) => { const u = (a - cx) * sgn, v = (b - cx) * sgn; return [Math.min(u, v), Math.max(u, v), hh]; })
    .filter(([a, b]) => b > x0 - cx && a < x1 - cx).sort((p, q) => p[0] - q[0]);
  const w = x1 - x0, sh = new THREE.Shape();
  sh.moveTo(-w / 2, 0);
  for (const [a, b, hh] of local) { sh.lineTo(a, 0); sh.lineTo(a, hh); sh.lineTo(b, hh); sh.lineTo(b, 0); }
  sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h); sh.lineTo(-w / 2, h); sh.closePath();
  const m = mesh(new THREE.ShapeGeometry(sh), mat, cx, 0, z, scene, { cast: false, receive: true });
  if (sgn < 0) m.rotation.y = Math.PI;
  return m;
}
let clockHands = null;

/** The roof over the upper storey (top at y, footprint w x d centred on z): a parapet with a metal coping round a
 *  gravel-ballasted membrane, and the plant that lives up there: condensing units, a duct run, the stair/lift overrun
 *  and a hatch. Seen in the bird's-eye shots, so it has to read as a real roof. */
function roof(w, d, y, zc) {
  const t = 0.3, ph = 0.5;
  for (const [bw, bd, bx, bz] of [[w, t, 0, zc + d / 2 - t / 2], [w, t, 0, zc - d / 2 + t / 2], [t, d - 2 * t, -w / 2 + t / 2, zc], [t, d - 2 * t, w / 2 - t / 2, zc]]) {
    box(bw, ph, bd, M.claddingDeep, bx, y + ph / 2, bz);                       // parapet
    box(bw + 0.1, 0.05, bd + 0.1, M.metal, bx, y + ph + 0.025, bz, scene, { cast: false }); // coping
  }
  // the membrane under gravel ballast, UVs in 2 m tiles
  M.roof = new THREE.MeshStandardMaterial({ color: 0x77777a, roughness: 0.95 });
  const g = panel(w - 2 * t, d - 2 * t, M.roof, 0, y + 0.04, zc, 'up', scene, { cast: false, receive: true });
  const uv = g.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w - 2 * t) / 2, uv.getY(i) * (d - 2 * t) / 2);
  // stair and lift overrun (clad like the walls), a roof hatch, paving slabs to the plant
  box(3.4, 2.6, 3.0, M.cladding, LIFT.x, y + 1.3, LIFT.z);              // the lift's overrun
  box(3.6, 0.12, 3.2, M.metal, LIFT.x, y + 2.66, LIFT.z, scene, { cast: false });
  box(1.1, 0.35, 1.1, M.metalDark, 3, y + 0.2, zc + 4);
  for (let k = 0; k < 6; k++) box(0.6, 0.05, 0.6, M.concrete, -0.5 + k * 1.3, y + 0.065, LIFT.z, scene, { cast: false });
  // condensing units on a steel frame, their fan grilles on top
  const fan = canvasTex(256, 256, (c, W, H) => {
    c.fillStyle = '#c9ccd0'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#1b1d21'; c.beginPath(); c.arc(W / 2, H / 2, W * 0.42, 0, 7); c.fill();
    c.strokeStyle = '#9da2a8'; c.lineWidth = 3;
    for (let r = 20; r < W * 0.42; r += 12) { c.beginPath(); c.arc(W / 2, H / 2, r, 0, 7); c.stroke(); }
    for (let a = 0; a < 6; a++) { c.beginPath(); c.moveTo(W / 2, H / 2); c.lineTo(W / 2 + Math.cos(a) * W * 0.42, H / 2 + Math.sin(a) * W * 0.42); c.stroke(); }
  });
  const fanMat = new THREE.MeshStandardMaterial({ map: fan, roughness: 0.5, metalness: 0.6 });
  for (let k = 0; k < 4; k++) {
    const x = 1.5 + k * 2.6, z = zc - 7.5;
    box(2.2, 0.15, 1.4, M.metalDark, x, y + 0.15, z);
    box(2.0, 1.05, 1.2, M.metal, x, y + 0.75, z);
    panel(1.1, 1.1, fanMat, x - 0.45, y + 1.285, z, 'up', scene, { cast: false, receive: false });
    panel(1.1, 1.1, fanMat, x + 0.5, y + 1.285, z, 'up', scene, { cast: false, receive: false });
  }
  // a duct run from the units to the overrun
  box(9.5, 0.5, 0.6, M.metal, 2.5, y + 0.45, zc - 5.2);
  for (let k = 0; k < 5; k++) box(0.08, 0.2, 0.7, M.metalDark, -1.5 + k * 2.2, y + 0.1, zc - 5.2);
}

function buildExterior() {
  // Ground: forecourt paving and the path out to the street (the airport scene supplies the lawn, road and trees)
  const plaza = panel(30, 12, M.paving, 0, 0.042, 6, 'up');
  plaza.material = M.paving.clone(); plaza.material.map = repeatOf(M.paving.map, 30 / 2.4, 12 / 2.4);
  PAVED.push(plaza.material);
  const path = panel(4.4, 16, M.paving, 0, 0.043, 20, 'up');
  path.material = M.paving.clone(); path.material.map = repeatOf(M.paving.map, 4.4 / 2.4, 16 / 2.4);
  PAVED.push(path.material);
  // entrance step / threshold
  box(8, 0.1, 1.6, M.concrete, 0, 0.05, 0.8);

  // Volumes around the lobby
  // every cladding box shares one material; its UVs are laid out in building metres (one texture tile = 6 m x 3 m),
  // offset by where the box sits, so panels keep their real size on every face and their rows run on unbroken
  const clad = (w, h, d, x, y, z) => {
    const m = box(w, h, d, M.cladding, x, y, z);
    const uv = m.geometry.attributes.uv;
    // BoxGeometry faces in order +x, -x, +y, -y, +z, -z, four vertices each: [width, height, u offset, v offset]
    const faces = [[d, h, z - d / 2, y - h / 2], [d, h, z - d / 2, y - h / 2], [w, d, x - w / 2, z - d / 2], [w, d, x - w / 2, z - d / 2], [w, h, x - w / 2, y - h / 2], [w, h, x - w / 2, y - h / 2]];
    faces.forEach(([fw, fh, u0, v0], f) => { for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, (u0 + uv.getX(i) * fw) / 6, (v0 + uv.getY(i) * fh) / 3); } });
    return m;
  };
  M.cladding.map.repeat.set(2, 2);   // the canvas stand-in tiles 3 m x 1.5 m
  // the building runs back to z = -23 so rooms A and B fit behind the lobby
  // (the lift shaft rises through the right-hand block and on into the upper storey: the faces where the blocks meet
  //  at y 4.4, the blocks' tops and the storey's underside, are never seen from outside, but they cut across the
  //  shaft and would sweep through the car as it rides, so they go: BoxGeometry face 2 is +y, face 3 is -y)
  const dropFace = (m, f) => { const g = m.geometry, ix = [...g.index.array]; ix.splice(f * 6, 6); g.setIndex(ix); g.clearGroups(); g.addGroup(0, ix.length, 0); };
  // (and the blocks' inner faces, on the lobby's side walls: they'd stand across the doors of the rooms in the wings)
  for (const side of [-1, 1]) { const m = clad(6, 4.4, 23, side * 11, 2.2, -11.5); dropFace(m, 2); if (FLOORS > 2) dropFace(m, side < 0 ? 0 : 1); }
  // back wall, with the opening (x -0.8..0.8, up to 3 m) for the airside exit
  clad(7.2, 4.4, 0.8, -4.4, 2.2, -22.6);
  clad(7.2, 4.4, 0.8, 4.4, 2.2, -22.6);
  clad(1.6, 1.4, 0.8, 0, 3.7, -22.6);
  dropFace(clad(28, TOP_Y - 4.4, 23, 0, (4.4 + TOP_Y) / 2, -11.5), 3);
  if (!SCHOOL_NEW) roof(28, 23, TOP_Y, -11.5);   // (the new design's wing covers the roof)
  box(16, 0.8, 0.5, M.claddingDeep, 0, 4.0, -0.25);   // lobby fascia
  // front lining between glass and side blocks
  box(2, 3.6, 0.3, M.claddingPlain, -7, 1.8, -0.15);
  box(2, 3.6, 0.3, M.claddingPlain, 7, 1.8, -0.15);

  // Upper storeys: ribbon windows with vertical fins either side, a panel in the middle (the logo on the first floor's;
  // a cyan line across the others), a slim band at each floor above the first
  for (let k = 1; k < FLOORS; k++) {
    const y = STOREY * k + 2.2;
    for (const side of [-1, 1]) {
      const cx = side * 8.9, w = 9;
      panel(w, 3.2, M.upperView, cx, y, 0.02, '+z');
      panel(w, 3.2, M.glass, cx, y, 0.05, '+z');
      box(w, 0.08, 0.12, M.mullion, cx, y - 1.6, 0.06);
      box(w, 0.08, 0.12, M.mullion, cx, y + 1.6, 0.06);
      box(w, 0.06, 0.08, M.mullion, cx, y + 0.85, 0.06);
      for (let i = 0; i <= 6; i++) box(0.1, 3.3, 0.55, M.claddingDeep, cx - w / 2 + (w / 6) * i, y, 0.28).rotation.y = SCHOOL_NEW ? side * 0.55 : 0;
    }
    box(8.6, 3.6, 0.36, M.claddingDeep, 0, y, 0.18);
    if (k > 1) {
      box(28.1, 0.28, 0.16, M.claddingDeep, 0, STOREY * k, 0.08);
      box(6.4, 0.07, 0.02, M.cyanLine, 0, y - 0.9, 0.37);
    }
  }
  const logo = panel(6.8, 6.8 * (473 / 1564), M.logo, 0, 6.6, 0.37, '+z', scene, { cast: false, receive: false });
  logo.renderOrder = 2;
  // the top floor's back looks out over the airfield: the ATC deck's glass (buildUpperFloor), mullions every 1.6 m
  if (FLOORS > 2) {
    const y = STOREY * (FLOORS - 1) + 2.2, xa = -13.4, xb = 5.4;
    panel(xb - xa, 3.2, M.upperView, (xa + xb) / 2, y, -23.02, '-z');
    panel(xb - xa, 3.2, M.glass, (xa + xb) / 2, y, -23.05, '-z');
    for (const yy of [y - 1.6, y + 1.6]) box(xb - xa, 0.08, 0.12, M.mullion, (xa + xb) / 2, yy, -23.06);
    for (let x = xa; x <= xb + 0.01; x += (xb - xa) / 12) box(0.08, 3.2, 0.14, M.mullion, x, y, -23.07);
  }

  // Side-block windows on the ground floor
  for (const side of [-1, 1]) {
    for (const off of [-1.4, 1.4]) {
      const cx = side * (11 + off);
      panel(2.2, 2.6, M.sideView, cx, 1.9, 0.02, '+z');
      panel(2.2, 2.6, M.glass, cx, 1.9, 0.05, '+z');
      box(2.36, 0.08, 0.12, M.mullion, cx, 0.56, 0.06);
      box(2.36, 0.08, 0.12, M.mullion, cx, 3.24, 0.06);
      box(0.08, 2.76, 0.12, M.mullion, cx - 1.14, 1.9, 0.06);
      box(0.08, 2.76, 0.12, M.mullion, cx + 1.14, 1.9, 0.06);
    }
  }

  // Lobby curtain wall, x -6..6, with the sliding entrance x -1.4..1.4
  const gz = 0;
  const mul = (x) => box(0.09, 3.6, 0.16, M.mullion, x, 1.8, gz);
  [-6, -4, -1.45, 1.45, 4, 6].forEach(mul);
  box(12, 0.1, 0.16, M.mullion, 0, 3.55, gz);
  box(12, 0.06, 0.16, M.mullion, 0, 0.03, gz);
  box(2.9, 0.12, 0.2, M.mullion, 0, 2.86, gz);   // door head
  for (const [a, b] of [[-6, -4], [-4, -1.45], [1.45, 4], [4, 6]]) panel(b - a, 3.5, M.glass, (a + b) / 2, 1.8, gz, '+z', scene, { cast: false, receive: false });
  panel(2.9, 0.65, M.glass, 0, 3.2, gz, '+z', scene, { cast: false, receive: false });
  // sliding leaves, each 1.4 m, run inside the fixed glass when open
  for (const side of [-1, 1]) {
    const leaf = new THREE.Group();
    leaf.userData.closedX = side * 0.7;
    leaf.position.set(side * 0.7, 0, -0.14);
    leaf.userData.dynamic = true;
    scene.add(leaf);
    panel(1.32, 2.72, M.glass, 0, 1.4, 0, '+z', leaf, { cast: false, receive: false });
    box(1.4, 0.06, 0.05, M.mullion, 0, 0.04, 0, leaf);
    box(1.4, 0.06, 0.05, M.mullion, 0, 2.77, 0, leaf);
    box(0.05, 2.8, 0.05, M.mullion, -0.68, 1.4, 0, leaf);
    box(0.05, 2.8, 0.05, M.mullion, 0.68, 1.4, 0, leaf);
    cyl(0.014, 0.014, 0.9, M.metal, -side * 0.56, 1.1, 0.06, leaf, 10);
    doorLeaves.push(leaf);
  }
  // door track box above
  box(5.8, 0.18, 0.18, M.mullion, 0, 2.98, -0.14);

  // Entrance canopy with downlights
  box(7.4, 0.22, 3.2, M.claddingDeep, 0, 3.25, 1.6);
  for (const x of [-2.4, 0, 2.4]) cyl(0.11, 0.11, 0.02, M.lightWarm, x, 3.13, 1.9, scene, 24, { cast: false, receive: false });
  const canopyLight = new THREE.SpotLight(0xffd8a8, 22, 9, 1.0, 0.8, 1.6);
  canopyLight.position.set(0, 3.1, 1.9);
  canopyLight.target.position.set(0, 0, 2.2);
  void canopyLight; // (by day the canopy's downlights only glow: no light of their own, which keeps every shader smaller)

  // Planters with clipped hedges either side of the forecourt
  for (const side of [-1, 1]) {
    for (const z of [4.2, 8.6]) {
      box(1.0, 0.55, 3.4, M.concrete, side * 4.6, 0.275, z);
      rbox(0.86, 0.5, 3.26, 0.18, M.hedge, side * 4.6, 0.78, z);
    }
    // low bollard lights along the path
    for (const z of [3, 7, 11, 15, 19, 23, 27]) {
      cyl(0.07, 0.07, 0.8, M.metalDark, side * 2.6, 0.4, z, scene, 16);
      cyl(0.071, 0.071, 0.06, M.lightWarm, side * 2.6, 0.7, z, scene, 16, { cast: false, receive: false });
    }
    // street lamps
    const lx = side * 9, lz = 12;
    cyl(0.06, 0.08, 5.2, M.metalDark, lx, 2.6, lz, scene, 16);
    box(0.9, 0.08, 0.22, M.metalDark, lx - side * 0.4, 5.2, lz);
    box(0.6, 0.02, 0.16, M.lightWarm, lx - side * 0.5, 5.15, lz, scene, { cast: false, receive: false });
  }
  // Monument sign beside the head of the path (the new design has a tail fin there instead: buildWing)
  const mg = new THREE.Group();
  mg.visible = !SCHOOL_NEW;
  mg.position.set(6.4, 0, 15.5);
  mg.rotation.y = -0.32;
  scene.add(mg);
  box(4.2, 0.18, 0.9, M.stone, 0, 0.09, 0, mg);
  box(3.9, 1.5, 0.5, M.claddingDeep, 0, 0.93, 0, mg);
  panel(3.8, 3.8 * (820 / 2048), M.monument, 0, 0.94, 0.252, '+z', mg, { cast: false, receive: false });
  box(3.9, 0.04, 0.52, M.metal, 0, 1.7, 0, mg);
  rbox(3.6, 0.5, 0.8, 0.18, M.hedge, 0, 0.25, -0.75, mg);
  // (added 3 Dec) the brand's cyan as a lit reveal: a line along the roof edge and one at the first floor, round the
  // front and both sides (values above 1, so the post-processing blooms them a little)
  const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 1.25, 2.1) });
  for (const y of [9.03, 4.43]) {
    box(28.1, 0.05, 0.04, led, 0, y, 0.03, scene, { cast: false, receive: false });
    for (const sx of [-1, 1]) box(0.04, 0.05, 23, led, sx * 14.03, y, -11.5, scene, { cast: false, receive: false });
  }
  // a two-wheeler stand by the forecourt (most students come by scooter): a paved bay, a rail, five parked
  box(4.6, 0.03, 2.2, M.concrete, 11.0, 0.05, 5.4, scene, { cast: false });
  box(4.2, 0.05, 0.05, M.metalDark, 11.0, 0.62, 4.45);
  for (const x of [9.0, 13.0]) cyl(0.03, 0.03, 0.6, M.metalDark, x, 0.32, 4.45, scene, 8);
  // (side by side, noses to the rail; each its own colour: the model's red body paint, recoloured per scooter)
  const PAINT = [0xb32025, 0xe9e7e2, 0x1d2a44, 0x6f7880, 0x2f6d8f];
  for (let i = 0; i < 5; i++) {
    const sc = prop('car_scooter', 9.2 + i * 0.9, 0.065, 5.35, (i % 2 ? 0.07 : -0.05), { y: 1.15 });
    sc?.traverse((o) => {
      const m = o.material;
      if (!o.isMesh || !m?.color || o.userData.blob) return;
      if (m.color.r > 0.08 && m.color.r > m.color.g * 4) { o.material = m.clone(); o.material.color.setHex(PAINT[i]); }   // (linear: the red paint and plastic)
    });
  }
  // Timber soffit under the entrance canopy
  const soffit = panel(7.2, 3.0, M.wood.clone(), 0, 3.138, 1.6, 'down');
  soffit.material.map = repeatOf(M.wood.map, 6, 1);
  for (let i = 0; i < 24; i++) box(0.012, 0.012, 3.0, M.claddingDeep, -3.45 + i * 0.3, 3.13, 1.6, scene, { cast: false });
  // a pair of trees beyond the planters, on the lawn
  if (SCHOOL_NEW) buildWing();
}
/** The redesigned exterior (the default; ?school=old for the earlier one). The building keeps its rooms, doors and floors; outside it gains:
 *  - a wing for a roof: an aerofoil section 3 m deep at its thickest, floating 0.6 m clear of the upper storey,
 *    swept and tapered to upturned winglets, its leading edge out over the forecourt as a deep canopy; white on top
 *    with the brand's cyan along the leading edge and the logo across it (for the views from above), warm timber
 *    underneath, a cyan light line under the leading edge, red and green navigation lights on the tips
 *  - raked V struts carrying the leading edge either side of the forecourt
 *  - an aircraft's tail fin in place of the monument sign */
function buildWing() {
  const S = 18;                                                     // half-span (m)
  const NS = 90, NC = 36;
  const TIP = 0.86;                                                 // where the winglet starts to turn up
  const chord = (s) => 32 * (1 - 0.22 * Math.abs(s) ** 2.2);
  const zLE = (s) => 7.2 - 5 * s * s;                               // the leading edge, swept back towards the tips
  const yt = (c) => 5 * 0.075 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4); // NACA, per unit chord
  const at = (s, c, upper) => {
    const a = Math.abs(s), u = a > TIP ? (a - TIP) / (1 - TIP) : 0, k = 1 - 0.55 * u;
    const x = Math.sign(s) * (a <= TIP ? a * S : TIP * S + (1 - TIP) * S * u * (1 - 0.45 * u));
    const ch = chord(s), y0 = TOP_Y + 0.9 + 1.2 * (1 - c) ** 2 + 3.2 * u * u, h = yt(c) * ch * k;
    return new THREE.Vector3(x, upper ? y0 + 2 * h : y0 - 0.2 * h, zLE(s) - c * ch);
  };
  const cs = [...Array(NC + 1)].map((_, j) => (1 - Math.cos((Math.PI * j) / NC)) / 2);   // (cosine spacing: a round nose)
  const grid = (upper) => [...Array(NS + 1)].map((_, i) => cs.map((c) => at(-1 + (2 * i) / NS, c, upper)));
  const sheet = (rows, uvf, flip) => {
    const nJ = rows[0].length, pos = [], uv = [], idx = [];
    rows.forEach((row, i) => row.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(...uvf(i, j)); }));
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < nJ - 1; j++) {
      const a = i * nJ + j, b = (i + 1) * nJ + j, c = a + 1, d = b + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };

  // the livery on top: white panels, the cyan leading edge, the logo in navy across the middle
  const top = canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = '#eef0f2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(120,128,140,0.35)'; g.lineWidth = 2;
    for (let i = 1; i < 20; i++) { g.beginPath(); g.moveTo((i * w) / 20, 0); g.lineTo((i * w) / 20, h); g.stroke(); }
    for (let i = 1; i < 14; i++) { g.beginPath(); g.moveTo(0, (i * h) / 14); g.lineTo(w, (i * h) / 14); g.stroke(); }
    g.fillStyle = '#00a2e5'; g.fillRect(0, h * 0.92, w, h * 0.06);                 // (canvas bottom = the leading edge)
    g.fillStyle = '#111c44'; g.fillRect(0, h * 0.9, w, h * 0.012);
    if (LOGO_IMG && LOGO_IMG.width) {
      const lw = w * 0.6, lh = h * 0.22, c = document.createElement('canvas'); c.width = 1564; c.height = 473;
      const cg = c.getContext('2d'); cg.drawImage(LOGO_IMG, 0, 0, c.width, c.height);
      cg.globalCompositeOperation = 'source-in'; cg.fillStyle = '#111c44'; cg.fillRect(0, 0, c.width, c.height);
      g.drawImage(c, (w - lw) / 2, h * 0.36, lw, lh);
    }
  });
  const topMat = new THREE.MeshStandardMaterial({ name: 'wing_top', map: top, roughness: 0.38, metalness: 0.3 });
  const slats = canvasTex(512, 32, (g, w, h) => {
    const tones = ['#d3a46c', '#c7965e', '#dcb07a', '#bf8c55', '#d0a067'];
    for (let x = 0, k = 0; x < w; x += 16, k++) { g.fillStyle = tones[k % 5]; g.fillRect(x, 0, 13, h); g.fillStyle = '#3a2414'; g.fillRect(x + 13, 0, 3, h); }
  });
  slats.wrapS = slats.wrapT = THREE.RepeatWrapping;
  const underMat = new THREE.MeshStandardMaterial({ name: 'wing_soffit', map: slats, roughness: 0.75, emissive: 0xffd2a0, emissiveMap: slats, emissiveIntensity: 0.2 });
  const up = grid(true), lo = grid(false);
  const wing = new THREE.Group(); wing.name = 'school_wing'; scene.add(wing);
  wing.add(new THREE.Mesh(sheet(up, (i, j) => [i / NS, cs[j]], false), topMat));   // (v 0 at the leading edge: the canvas's bottom)
  wing.add(new THREE.Mesh(sheet(lo, (i, j) => [(up[i][0].x + S) / 2.4, cs[j] * 4], true), underMat));
  // the tip faces (the winglets' ends)
  for (const i of [0, NS]) wing.add(new THREE.Mesh(sheet([up[i], lo[i]], () => [0.5, 0.5], i === 0), topMat));
  wing.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // the light line under the leading edge, and the navigation lights on the tips (red on the left, green on the right,
  // as a pilot facing the street would have them), a strobe on each that flashes
  const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 1.25, 2.1) });
  const lePts = [...Array(41)].map((_, k) => at(-TIP + (2 * TIP * k) / 40, 0.02, false).add(new THREE.Vector3(0, -0.06, 0)));
  add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lePts), 120, 0.05, 6), led), wing, { cast: false, receive: false });
  const lamp = (col, p, r = 0.16) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: col })); m.position.copy(p); wing.add(m); return m; };
  lamp(new THREE.Color(3, 0.15, 0.1), at(1, 0.03, true));
  lamp(new THREE.Color(0.1, 2.6, 0.5), at(-1, 0.03, true));
  for (const s of [-1, 1]) {
    const st = lamp(new THREE.Color(4, 4, 4), at(s, 0.97, true), 0.12);
    st.onBeforeRender = () => { const t = performance.now() % 1400; st.material.color.setScalar(t < 70 || (t > 200 && t < 270) ? 5 : 0.05); };
  }

  // the struts: a raked V either side of the forecourt, and short posts from the upper storey's roof
  const lowerAt = (x, z) => { const s = x / S, c = (zLE(s) - z) / chord(s); return at(s, Math.min(1, Math.max(0, c)), false).y; };
  const rod = (a, b, r0, r1, mat) => {
    const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r1, r0, len, 14).rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, mat); m.position.copy(a).add(b).multiplyScalar(0.5); m.lookAt(b);
    return add(m, scene);
  };
  const strut = new THREE.MeshStandardMaterial({ name: 'wing_strut', color: 0xf2f3f5, roughness: 0.35, metalness: 0.5 });
  for (const sx of [-1, 1]) {
    const base = new THREE.Vector3(sx * 7.4, 0, 5.6);
    for (const [dx, dz] of [[-1.6, 1.0], [1.6, -0.6]]) {
      const tx = sx * 7.4 + dx, tz = 5.6 + dz;
      rod(base, new THREE.Vector3(tx, lowerAt(tx, tz) + 0.05, tz), 0.2, 0.13, strut);
    }
    cyl(0.32, 0.36, 0.25, M.cyanLine, sx * 7.4, 0.125, 5.6, scene, 20);             // the struts' foot, ringed in cyan
    for (const [x, z] of [[sx * 11, -4], [sx * 11, -18], [sx * 4, -11]]) cyl(0.14, 0.14, lowerAt(x, z) - TOP_Y, M.metalDark, x, (TOP_Y + lowerAt(x, z)) / 2, z, scene, 10);
  }

  // the tail fin: navy, a cyan rudder, the school's sign on it, a red light on top
  const fin = new THREE.Group(); fin.position.set(6.4, 0, 15.5); fin.rotation.y = -0.32; scene.add(fin);
  const ext = (pts, d, mat) => {
    const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }).translate(0, 0, -d / 2);
    return add(new THREE.Mesh(g, mat), fin);
  };
  ext([[-2.6, 0.2], [2.0, 0.2], [2.5, 4.8], [1.0, 4.8]], 0.34, M.claddingDeep);
  ext([[1.6, 0.35], [2.03, 0.35], [2.49, 4.62], [2.06, 4.62]], 0.38, M.paintCyan);
  box(5.6, 0.2, 1.1, M.stone, -0.2, 0.1, 0, fin);
  panel(3.0, 3.0 * (820 / 2048), M.monument, 0.3, 1.25, 0.23, '+z', fin, { cast: false, receive: false });
  const red = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.1) }));
  red.position.set(1.75, 4.9, 0); fin.add(red);
  rbox(4.2, 0.5, 0.8, 0.18, M.hedge, -0.3, 0.25, -0.8, fin);
}


const CODE_TREES = [];
function tree(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.userData.dynamic = true; // replaced by a maple once the vegetation loads
  CODE_TREES.push(g);
  scene.add(g);
  const h = 4 + rand() * 1.5;
  cyl(0.1, 0.16, h * 0.55, M.stem, 0, h * 0.275, 0, g, 10);
  const foliage = new THREE.MeshStandardMaterial({ color: 0x24361f, roughness: 1, flatShading: false });
  for (let i = 0; i < 26; i++) {
    const r = 0.6 + rand() * 0.6;
    const a = rand() * Math.PI * 2, d = rand() * 1.1;
    const s = mesh(new THREE.IcosahedronGeometry(r, 2), foliage, Math.cos(a) * d, h * 0.55 + rand() * h * 0.45, Math.sin(a) * d, g);
    s.scale.y = 0.8;
  }
}

function buildLobby() {
  const { x0, x1, z1, h } = LOBBY;
  const W = x1 - x0, D = -z1, cz = z1 / 2;

  // Shell
  panel(W, D, M.floor, 0, 0.004, cz, 'up');
  panel(W, D, M.ceiling, 0, h, cz, 'down');
  panel(D, h, M.wall, x0 + 0.01, h / 2, cz, '+x');
  // the right wall, with the lift's opening near the back (LIFT)
  const lz0 = LIFT.z + LIFT.door / 2, lz1 = LIFT.z - LIFT.door / 2;
  panel(-lz0, h, M.wall, x1 - 0.01, h / 2, lz0 / 2, '-x');
  panel(lz1 - z1, h, M.wall, x1 - 0.01, h / 2, (lz1 + z1) / 2, '-x');
  panel(LIFT.door, h - LIFT.dh, M.wall, x1 - 0.01, (h + LIFT.dh) / 2, LIFT.z, '-x');
  holedWall(x0, x1, h, z1 + 0.01, '+z', DOOR_HOLES, M.wallWarm);
  panel(2, h, M.wall, -7, h / 2, -0.31, '-z');
  panel(2, h, M.wall, 7, h / 2, -0.31, '-z');
  // skirting
  box(D, 0.09, 0.015, M.skirting, x0 + 0.02, 0.045, cz).rotation.y = Math.PI / 2;
  box(D, 0.09, 0.015, M.skirting, x1 - 0.02, 0.045, cz).rotation.y = Math.PI / 2;
  box(W, 0.09, 0.015, M.skirting, 0, 0.045, z1 + 0.02);
  // entrance mat just inside
  box(3.0, 0.012, 1.6, M.leather, 0, 0.006, -1.2, scene, { cast: false });

  // Ceiling: recessed panels and a perimeter cove
  for (const x of [-4, 0, 4]) for (const z of [-2.6, -6.2, -9.8, -12.6]) {
    if (x === 4 && (z === -6.2 || z === -9.8)) continue; // pendants live over the lounge
    const dy = SCHOOL_NEW ? 0.15 : 0;   // (the new design: hung just below its oak slat ceiling)
    box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008 - dy, z, scene, { cast: false, receive: false });
    box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02 - dy, z, scene, { cast: false, receive: false });
  }
  if (SCHOOL_NEW) buildLobbyNew();

  buildReception();
  buildLounge();
  buildBackWall();
  buildSideWalls();
  buildAviationTouches();
  buildRooms();
  buildDoorC();
  buildCorridor();
  buildLift();
  buildFirstFloor();

  // Corner plants by the glass
  plant(-7.25, -0.9, { height: 1.75, spread: 0.55, potR: 0.27, potH: 0.55, leaves: 90 });
  plant(7.25, -0.9, { height: 1.75, spread: 0.55, potR: 0.27, potH: 0.55, leaves: 90 });

  // Interior lighting: soft ceiling fill + one shadow-casting key over the walkway
  for (const [x, z] of [[0, -2.8], [0, -11]]) {
    const p = new THREE.PointLight(0xfff0dc, 14, 18, 1.4);
    p.position.set(x, h - 0.35, z);
    scene.add(p);
  }
  const key = new THREE.SpotLight(0xfff3e4, 38, 16, 1.2, 1, 1.5);
  key.position.set(0, h - 0.1, -7.2);
  key.target.position.set(0, 0, -7.4);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(texCap(2048));
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 6;
  key.shadow.camera.near = 0.3;
  key.shadow.camera.far = 8;
  scene.add(key, key.target);
}

/* ---------- Desk monitors and the reception counters' finishes ---------- */
// a 24" monitor: graphite textured plastic back and stand, a thin black bezel, a lit screen (the reception or office
// software, drawn once), on a brushed-metal neck and foot; built facing +z in a group the caller places and turns
let MON = null;
function monitorMaterials() {
  if (MON) return MON;
  const grain = canvasTex(256, 256, (g, w, h) => {      // fine moulded-plastic texture
    g.fillStyle = '#2a2c31'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, ['#34373d', '#222429', '#3b3e45'], 0.5, [1, 1.6]);
  }, { repeat: [2, 2] });
  const ui = (kind) => canvasTex(1024, 576, (g, w, h) => {
    g.fillStyle = '#eef1f6'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111c44'; g.fillRect(0, 0, w, 64);
    g.fillStyle = '#00a2e5'; g.fillRect(0, 64, w, 4);
    g.fillStyle = '#ffffff'; g.font = FONT(700, 28); g.fillText(kind === 'desk' ? 'AviationSpot360 · Visitors' : 'AviationSpot360 · Batches', 24, 42);
    g.fillStyle = '#dfe4ee'; g.fillRect(0, 68, 210, h);
    ['Today', 'Visitors', 'Bookings', 'Batches', 'Messages'].forEach((t, i) => { g.fillStyle = i === 1 ? '#111c44' : '#4a5270'; g.font = FONT(600, 22); g.fillText(t, 24, 120 + i * 48); });
    for (let r = 0; r < 8; r++) {
      const y = 100 + r * 54; g.fillStyle = r % 2 ? '#ffffff' : '#f5f7fb'; g.fillRect(230, y, w - 254, 48);
      g.fillStyle = '#2b3350'; g.font = FONT(500, 20); g.fillText(['Student enquiry', 'Mock test · Batch 07', 'Parent call-back', 'Mentor slot · 4 pm', 'Study kit pick-up', 'DGCA session', 'RTR prep', 'New admission'][r], 250, y + 31);
      g.fillStyle = r % 3 ? '#00a2e5' : '#2bb673'; g.fillRect(w - 140, y + 14, 90, 20);
    }
  });
  MON = {
    back: new THREE.MeshStandardMaterial({ map: grain, color: 0xffffff, roughness: 0.55, metalness: 0.05 }),
    bezel: new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.35, metalness: 0.1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.85 }),
    screens: { desk: ui('desk'), office: ui('office') },
  };
  return MON;
}
function monitorUnit(parent, kind = 'desk') {
  const m = monitorMaterials(), g = new THREE.Group(); parent.add(g);
  if (PROPS.sand_monitor) {
    // Sand3D's monitor and keyboard, the site's own screen content on the monitor's face
    const mon = prop('sand_monitor', 0, 0, -0.06, 0, { x: 0.56 }, g);
    const bb = new THREE.Box3().setFromObject(mon), sw = 0.5, sh = 0.28;
    const scr = m.screens[kind];
    box(sw, sh, 0.002, new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.55, roughness: 0.25 }),
      0, bb.max.y - g.position.y - 0.03 - sh / 2, bb.max.z - 0.004, g, { cast: false });
    if (PROPS.sand_keyboard) prop('sand_keyboard', 0, 0, 0.26, 0, { x: 0.42 }, g);
    else box(0.42, 0.015, 0.13, m.back, 0, 0.008, 0.26, g);
    return g;
  }
  box(0.22, 0.012, 0.17, m.metal, 0, 0.006, 0, g);                    // foot
  box(0.045, 0.3, 0.025, m.metal, 0, 0.16, -0.045, g);                // neck
  rbox(0.56, 0.34, 0.03, 0.01, m.back, 0, 0.42, -0.03, g);            // the body (its textured back)
  box(0.555, 0.335, 0.004, m.bezel, 0, 0.42, -0.013, g, { cast: false });
  const scr = m.screens[kind];
  box(0.525, 0.3, 0.002, new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.55, roughness: 0.25 }), 0, 0.425, -0.010, g, { cast: false });
  box(0.42, 0.015, 0.13, m.back, 0, 0.008, 0.26, g);                  // keyboard
  return g;
}
// the counters: a brushed navy front with fine vertical grain, a white solid-surface body with a faint speckle
let COUNTER = null;
function counterMaterials() {
  if (COUNTER) return COUNTER;
  const brushed = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#121d45'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x++) { g.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},${0.015 + rand() * 0.035})`; g.fillRect(x, 0, 1, h); }
  }, { repeat: [3, 1] });
  const solid = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#f1f0ec'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 14000, ['#dcdad4', '#ffffff', '#cfcdc6'], 0.35, [1, 1.8]);
  }, { repeat: [2, 2] });
  COUNTER = {
    front: new THREE.MeshStandardMaterial({ map: brushed, roughness: 0.42, metalness: 0.35 }),
    body: new THREE.MeshStandardMaterial({ map: solid, roughness: 0.35, metalness: 0 }),
  };
  return COUNTER;
}

function buildReception() {
  // Navy feature wall with the logo, washed from above
  panel(5.2, LOBBY.h, M.featureWall, LOBBY.x0 + 0.03, LOBBY.h / 2, -7.2, '+x');
  // vertical oak slats either side of the navy panel
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) box(0.04, LOBBY.h, 0.05, M.wood, LOBBY.x0 + 0.04, LOBBY.h / 2, -7.2 + side * (2.72 + i * 0.1));
  const logo = panel(3.4, 3.4 * (473 / 1564), M.logo.clone(), LOBBY.x0 + 0.05, 2.35, -7.2, '+x', scene, { cast: false, receive: false });
  logo.material.emissiveIntensity = 0.5; // lit from within instead of by its own wall-washer

  // The reception, straight ahead as you come in: a freestanding navy backdrop with the logo and oak slats, the
  // counter in front of it facing the doors (visitors' side +z), the staff work surface and the receptionist behind
  const rz = -7.3, len = 3.6, bz = -9.45, CM = counterMaterials();
  box(5.0, 3.15, 0.24, M.featureWall, 0, 1.575, bz);
  for (const side of [-1, 1]) for (let i = 0; i < 5; i++) box(0.05, 3.15, 0.05, M.wood, side * (2.2 - i * 0.11), 1.575, bz + 0.145);
  const blogo = panel(3.1, 3.1 * (473 / 1564), M.logo.clone(), 0, 2.42, bz + 0.125, '+z', scene, { cast: false, receive: false });
  blogo.material.emissiveIntensity = 0.5;
  // the counter
  rbox(len, 1.06, 0.5, 0.03, CM.body, 0, 0.53, rz);
  box(len - 0.2, 0.62, 0.02, CM.front, 0, 0.6, rz + 0.26);                 // brushed navy front
  box(len - 0.2, 0.012, 0.012, M.cyanLine, 0, 0.93, rz + 0.272, scene, { cast: false });
  box(len + 0.12, 0.045, 0.66, M.wood, 0, 1.08, rz + 0.08);               // oak transaction top
  box(len - 0.1, 0.08, 0.06, M.skirting, 0, 0.04, rz + 0.2);
  // the staff side: a work surface with two monitors, its return ends, a chair
  box(len, 0.04, 0.62, CM.body, 0, 0.76, rz - 0.62);
  for (const sx of [-1, 1]) rbox(0.06, 0.76, 0.62, 0.02, CM.body, sx * (len / 2 - 0.03), 0.38, rz - 0.62);
  for (const sx of [-1, 1]) { const g = monitorUnit(scene, 'desk'); g.position.set(sx * 0.85, 0.78, rz - 0.5); g.rotation.y = Math.PI + sx * 0.1; }
  box(0.3, 0.008, 0.22, M.paper, 0.35, 0.784, rz - 0.7).rotation.y = 0.2;
  const sc = officeChair(); sc.position.set(1.25, 0, rz - 1.25); sc.rotation.y = 0.5;
  // brochure stand and a small plant on the counter
  box(0.24, 0.3, 0.12, M.frameBlack, 1.45, 1.25, rz + 0.05).rotation.x = -0.08;
  box(0.2, 0.26, 0.01, M.poster, 1.45, 1.27, rz + 0.115, scene, { cast: false });
  const p = plant(-1.45, rz + 0.05, { height: 0.48, spread: 0.18, potR: 0.08, potH: 0.12, leaves: 22, light: true });
  p.position.y = 1.1;
  pendant(-0.9, rz - 0.1, 2.55);
  pendant(0.9, rz - 0.1, 2.55);
  plant(-7.3, -4.0, { height: 1.4, spread: 0.45, leaves: 70 });
  // the waiting area inside the doors: a row of beam seats along each side wall, facing in, as in any coaching centre's
  // reception; a coat stand at the end of one, tall potted plants either side of the doors
  prop('sand_waiting_seats', LOBBY.x0 + 0.42, 0, -2.3, Math.PI / 2, { x: 1.9 });
  prop('sand_waiting_seats', LOBBY.x1 - 0.42, 0, -2.3, -Math.PI / 2, { x: 1.9 });
  prop('sand_coatstand', LOBBY.x1 - 0.45, 0, -3.85, 0, { y: 1.8 });
  for (const sx of [-1, 1]) prop('sand_snake_plant', sx * 5.9, 0, -0.75, sx, { y: 1.05 });
}

/** The new design's lobby (the default): an oak slat ceiling, a compass rose in the floor before reception, and a
 *  split-flap departures board over the right-hand seats with the day's classes. All static: it is baked with the rest
 *  (models/lobby_baked_new.glb). */
function buildLobbyNew() {
  const { x0, x1, z1, h } = LOBBY;
  // oak slats under the ceiling, running back from the doors to reception and beyond
  const slat = std2({ name: 'oak_slat', map: T.wood, color: 0xd9b27e, roughness: 0.8 });
  for (let x = x0 + 0.1; x < x1 - 0.05; x += 0.16) box(0.05, 0.1, -z1 - 0.45, slat, x, h - 0.07, (z1 - 0.35) / 2 + 0.05, scene, { cast: false });
  box(x1 - x0, 0.12, 0.08, slat, 0, h - 0.06, -0.4, scene, { cast: false });              // a header at the glass
  // the compass rose: north (-z, true north in the airport) toward reception
  const rose = canvasTex(1024, 1024, (g, w, h2) => {
    const c = w / 2, R = w / 2;
    g.fillStyle = '#111c44'; g.beginPath(); g.arc(c, c, R, 0, 7); g.fill();
    g.fillStyle = '#efe7d9'; g.beginPath(); g.arc(c, c, R * 0.9, 0, 7); g.fill();
    g.strokeStyle = '#b89356'; g.lineWidth = 6; g.beginPath(); g.arc(c, c, R * 0.86, 0, 7); g.stroke();
    g.lineWidth = 3; for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, r0 = R * (i % 2 ? 0.8 : 0.76); g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * R * 0.86, c + Math.sin(a) * R * 0.86); g.stroke(); }
    const point = (a, len, wid, col1, col2) => {
      const dx = Math.sin(a), dy = -Math.cos(a), px = -dy, py = dx;
      g.fillStyle = col1; g.beginPath(); g.moveTo(c, c); g.lineTo(c + dx * len, c + dy * len); g.lineTo(c + px * wid, c + py * wid); g.closePath(); g.fill();
      g.fillStyle = col2; g.beginPath(); g.moveTo(c, c); g.lineTo(c + dx * len, c + dy * len); g.lineTo(c - px * wid, c - py * wid); g.closePath(); g.fill();
    };
    for (let k = 0; k < 8; k++) point(Math.PI / 8 + (k * Math.PI) / 4, R * 0.5, R * 0.07, '#7f8a99', '#c3cad3');
    for (let k = 0; k < 4; k++) point(Math.PI / 4 + (k * Math.PI) / 2, R * 0.6, R * 0.1, '#00a2e5', '#5cc6f0');
    for (let k = 0; k < 4; k++) point((k * Math.PI) / 2, R * 0.74, R * 0.13, '#111c44', '#2c3d77');
    g.fillStyle = '#b89356'; g.beginPath(); g.arc(c, c, R * 0.05, 0, 7); g.fill();
    g.fillStyle = '#111c44'; g.font = `700 ${R * 0.13}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [t, a] of [['N', 0], ['E', 1], ['S', 2], ['W', 3]]) { const an = (a * Math.PI) / 2; g.fillText(t, c + Math.sin(an) * R * 0.82, c - Math.cos(an) * R * 0.82); }
  });
  const roseMesh = mesh(new THREE.CircleGeometry(1.35, 64), std2({ name: 'compass_rose', map: rose, roughness: 0.35, metalness: 0.05 }), 0, 0.006, -4.3, scene, { cast: false, receive: true });
  roseMesh.rotation.x = -Math.PI / 2;
  // the departures board: the day's classes, split-flap style, lit
  const board = canvasTex(1536, 560, (g, w, hh) => {
    g.fillStyle = '#0b0f17'; g.fillRect(0, 0, w, hh);
    g.fillStyle = '#ffc531'; g.font = '700 52px "Segoe UI", Arial, sans-serif'; g.textBaseline = 'middle';
    // (the campus's flight information display, blueprint section 3: batches, webinars, live sessions, updates)
    g.fillText('FLIGHT INFORMATION', 40, 52); g.fillStyle = '#9aa7b8'; g.font = '600 30px "Segoe UI", Arial, sans-serif'; g.fillText("WHAT'S ON AT THE CAMPUS", 600, 56);
    const cols = [40, 330, 960, 1170], head = ['TYPE', 'WHAT', 'WHERE', 'STATUS'];
    g.fillStyle = '#6f7d90'; g.font = '600 26px "Segoe UI", Arial, sans-serif'; head.forEach((t, i) => g.fillText(t, cols[i], 112));
    const rows = [['BATCH', 'CPL GROUND CLASS', 'F1-01', 'ENQUIRE', '#47d16c'], ['BATCH', 'ATPL GROUND CLASS', 'F1-02', 'ENQUIRE', '#47d16c'], ['MENTOR', 'SELF-STUDY PLAN', 'F1-05', 'OPEN', '#e8edf3'],
      ['CADET', 'SELECTION PREP', 'F2-01', 'SOON', '#ffc531'], ['UPDATE', 'DGCA NOTICES', 'G-07', 'SEE DESK', '#e8edf3'], ['NEW', 'VIRTUAL CAMPUS', 'G-3F', 'OPEN', '#47d16c']];
    rows.forEach((r, k) => {
      const y = 160 + k * 66;
      const cell = (txt, x, n, col) => {
        for (let i = 0; i < n; i++) {
          const cx = x + i * 38;
          g.fillStyle = '#1b2230'; g.fillRect(cx, y - 26, 34, 54);
          g.fillStyle = '#0b0f17'; g.fillRect(cx, y - 1, 34, 2);
          const ch = txt[i] ?? ''; if (!ch.trim()) continue;
          g.fillStyle = col; g.font = '700 36px Consolas, "Courier New", monospace'; g.textAlign = 'center'; g.fillText(ch, cx + 17, y + 2); g.textAlign = 'left';
        }
      };
      cell(r[0], cols[0], 7, '#e8edf3'); cell(r[1], cols[1], 16, '#e8edf3'); cell(r[2], cols[2], 5, '#e8edf3'); cell(r[3], cols[3], 9, r[4]);
    });
  });
  const boardMat = std2({ name: 'departures_board', map: board, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.9, roughness: 0.5 });
  box(0.08, 1.16, 3.1, M.frameBlack, x1 - 0.05, 2.7, -2.6);
  panel(3.0, 3.0 * (560 / 1536), boardMat, x1 - 0.095, 2.7, -2.6, '-x', scene, { cast: false, receive: false });
}
const std2 = (o) => new THREE.MeshStandardMaterial(o);

function pendant(x, z, y, withLight = false) {
  const prof = [new THREE.Vector2(0.02, 0.32), new THREE.Vector2(0.06, 0.3), new THREE.Vector2(0.15, 0.12), new THREE.Vector2(0.2, 0.0), new THREE.Vector2(0.195, 0.0)];
  const shade = mesh(new THREE.LatheGeometry(prof, 40), new THREE.MeshStandardMaterial({ color: 0x111c44, roughness: 0.8, metalness: 0.1, side: THREE.DoubleSide }), x, y, z);
  shade.castShadow = false;
  const ceil = scene.name === 'first-floor' ? FF.h : LOBBY.h;
  cyl(0.004, 0.004, ceil - y - 0.3, M.metalDark, x, (ceil + y + 0.3) / 2, z, scene, 6, { cast: false });
  cyl(0.17, 0.17, 0.01, M.lightWarm, x, y + 0.02, z, scene, 32, { cast: false, receive: false });
  void withLight; // the shade glows; a light of its own cost every shader in the scene more than it added
}

function buildLounge() {
  const cx = 5.5, cz = -7.6;
  const rug = panel(3.6, 2.9, M.rug, cx, 0.012, cz, 'up');
  rug.rotation.z = Math.PI / 2;

  const s = sofa(2.4, { seats: 3, accent: true });
  s.position.set(7.45, 0, cz);
  s.rotation.y = -Math.PI / 2;
  for (const z of [cz - 1.1, cz + 1.1]) {
    const a = sofa(0.9, { seats: 1 });
    a.position.set(4.25, 0, z);
    a.rotation.y = Math.PI / 2 + (z < cz ? 0.35 : -0.35);
  }
  // round coffee table: oak top, slim steel legs
  const tx = 5.85;
  if (FURN.coffee_table) placeFurn('coffee_table', tx, 0, cz);
  else {
    cyl(0.52, 0.52, 0.035, M.wood, tx, 0.42, cz, scene, 48);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = cyl(0.012, 0.012, 0.42, M.metalDark, tx + Math.cos(a) * 0.36, 0.2, cz + Math.sin(a) * 0.36, scene, 8);
      leg.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
    }
  }
  // magazines + mug + a small vase
  [0.0, 0.1].forEach((r, i) => box(0.24, 0.008, 0.32, M.books[i + 1], tx - 0.15, 0.442 + i * 0.009, cz + 0.12).rotation.y = r + 0.3);
  box(0.24, 0.008, 0.32, M.paper, tx - 0.13, 0.46, cz + 0.1).rotation.y = 0.5;
  const mug = cyl(0.04, 0.035, 0.09, M.ceramic, tx + 0.2, 0.483, cz - 0.15, scene, 20);
  const vase = mesh(new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.06, 0), new THREE.Vector2(0.08, 0.08), new THREE.Vector2(0.04, 0.2), new THREE.Vector2(0.045, 0.24), new THREE.Vector2(0, 0.24)], 24), M.ceramic, tx + 0.15, 0.44, cz + 0.22);
  // side table with a lamp by the sofa
  cyl(0.24, 0.24, 0.03, M.wood, 7.4, 0.55, cz + 1.6, scene, 32);
  cyl(0.02, 0.02, 0.54, M.metalDark, 7.4, 0.27, cz + 1.6, scene, 8);
  cyl(0.16, 0.16, 0.012, M.metalDark, 7.4, 0.006, cz + 1.6, scene, 24);
  cyl(0.05, 0.07, 0.3, M.ceramic, 7.4, 0.72, cz + 1.6, scene, 20);
  const lampShade = cyl(0.11, 0.16, 0.2, new THREE.MeshStandardMaterial({ color: 0xf3ead9, emissive: 0xffe0b8, emissiveIntensity: 0.7, roughness: 1, side: THREE.DoubleSide }), 7.4, 0.95, cz + 1.6, scene, 32, { cast: false });

  // a floor lamp at the sofa's other end
  prop('sand_floor_lamp', 7.45, 0, cz - 1.65, 0, { y: 1.6 });
  // Pendants over the coffee table
  pendant(tx - 0.1, cz - 0.55, 2.35);
  pendant(tx - 0.1, cz + 0.55, 2.35);

  // Live traffic display above the sofa
  buildTrafficScreen(LOBBY.x1, 2.0, cz);

}

/** Oak bookshelf against a side wall at wallX; dir = +1 faces +x, -1 faces -x. */
function bookshelf(wallX, bz, dir, { bw = 2.6, bh = 2.1, bd = 0.36, shelves = 5, tall = false, show = [] } = {}) {
  if (SCHOOL_NEW) return wallCase(wallX, bz, bw, tall ? 2.1 : 0.95, tall ? 6 : 2, dir > 0 ? '+x' : '-x', { seed: Math.round(Math.abs(wallX * 3 + bz * 7)), show });
  if (FURN.bookshelf) {
    // real bookshelves side by side along the wall, shelves facing the room
    const size = FURN.bookshelfSize, n = Math.max(1, Math.round(bw / size.z));
    for (let i = 0; i < n; i++) placeFurn('bookshelf', wallX + dir * (size.x / 2 + 0.03), 0, bz + (i - (n - 1) / 2) * size.z, dir > 0 ? 0 : Math.PI);
    return;
  }
  const bx = wallX + dir * (bd / 2 + 0.02);
  box(bd, 0.04, bw, M.wood, bx, bh, bz);
  box(bd, 0.08, bw, M.wood, bx, 0.04, bz);
  box(0.02, bh, bw, M.woodDark, wallX + dir * 0.03, bh / 2, bz);
  for (const z of [bz - bw / 2 + 0.02, bz, bz + bw / 2 - 0.02]) box(bd, bh, 0.03, M.wood, bx, bh / 2, z);
  const step = (bh - 0.04) / shelves;
  for (let s = 0; s < shelves; s++) {
    const y = 0.08 + s * step;
    if (s > 0) box(bd, 0.025, bw, M.wood, bx, y, bz);
    for (const [za, zb] of [[bz - bw / 2 + 0.04, bz - 0.02], [bz + 0.02, bz + bw / 2 - 0.04]]) {
      let z = za + 0.02;
      while (z < zb - 0.05) {
        if (rand() < 0.08) { z += 0.15; continue; }
        const t = 0.025 + rand() * 0.035, hh = Math.min(step - 0.06, 0.22 + rand() * 0.1);
        if (z + t > zb) break;
        const b = box(0.2 + rand() * 0.06, hh, t, M.books[(rand() * M.books.length) | 0], bx + dir * 0.02, y + 0.0125 + hh / 2, z + t / 2);
        if (rand() < 0.06) b.rotation.x = 0.12;
        z += t + 0.003;
      }
    }
  }
}

function buildSideWalls() {
  const { x0, x1 } = LOBBY;
  // Notice board on the right wall, past the lounge
  const nz = -10.1;
  box(0.05, 1.42, 2.56, M.woodDark, x1 - 0.03, 1.6, nz);
  panel(2.44, 1.3, M.cork, x1 - 0.058, 1.6, nz, '-x');
  bookshelf(x0, -11.2, 1, { tall: true, show: [{ shelf: 3, at: 0.6, w: 0.34, put: (...a) => showGlobe()(...a) }, { shelf: 4, at: -0.7, w: 0.42, put: (...a) => showCessna(0.32)(...a) }] });
  const corner = plant(-7.3, -13.3, { height: 1.2, spread: 0.4, leaves: 60, light: true });
  if (FLOORS > 2) corner.removeFromParent();   // (the Careers room's door is there now: groundWings. Made all the same: the bake's parts are matched by what's drawn, in this order)
  // water point by the shelf
  rbox(0.32, 1.05, 0.32, 0.03, M.deskWhite, -7.6, 0.525, -9.35);
  cyl(0.13, 0.13, 0.36, new THREE.MeshPhysicalMaterial({ color: 0x9ec7e0, transparent: true, opacity: 0.45, roughness: 0.05 }), -7.6, 1.23, -9.35, scene, 24, { cast: false });
}

function buildBackWall() {
  const zw = LOBBY.z1;
  // Oak slat band behind the doors gives the end of the walk a focal point
  holedWall(-3.3, 3.3, LOBBY.h, zw + 0.02, '+z', DOOR_HOLES, M.featureWall);
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) box(0.06, LOBBY.h, 0.04, M.wood, side * (3.3 - i * 0.12), LOBBY.h / 2, zw + 0.04);

  for (const [letter, x, name] of [['A', -1.65, 'Founder’s Office'], ['B', 1.65, 'Team Office']]) {
    const dw = DOOR_W, dh = DOOR_H;
    // frame
    box(dw + 0.16, 0.08, 0.1, M.frameBlack, x, dh + 0.04, zw + 0.05);
    box(0.08, dh + 0.08, 0.1, M.frameBlack, x - dw / 2 - 0.04, (dh + 0.08) / 2, zw + 0.05);
    box(0.08, dh + 0.08, 0.1, M.frameBlack, x + dw / 2 + 0.04, (dh + 0.08) / 2, zw + 0.05);
    // reveal through the wall thickness
    box(0.03, dh, 0.24, M.frameBlack, x - dw / 2 - 0.005, dh / 2, zw - 0.1, scene, { cast: false });
    box(0.03, dh, 0.24, M.frameBlack, x + dw / 2 + 0.005, dh / 2, zw - 0.1, scene, { cast: false });
    box(dw + 0.04, 0.03, 0.24, M.frameBlack, x, dh + 0.005, zw - 0.1, scene, { cast: false });
    // leaf on a hinge pivot (A hinges on its right, B on its left, so both swing toward the partition)
    const hingeSide = letter === 'A' ? 1 : -1;
    const pivot = new THREE.Group();
    pivot.position.set(x + hingeSide * dw / 2, 0, zw + 0.05);
    pivot.userData.dynamic = true;
    scene.add(pivot);
    const leafMat = new THREE.MeshStandardMaterial({ map: T.door(letter, name), roughness: 0.85, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0 });
    leafMat.emissiveMap = leafMat.map;
    const lx = -hingeSide * dw / 2; // leaf centre relative to the hinge
    const leaf = box(dw - 0.01, dh - 0.01, 0.045, leafMat, lx, dh / 2, 0, pivot);
    leaf.material = [M.claddingDeep, M.claddingDeep, M.claddingDeep, M.claddingDeep, leafMat, M.claddingDeep]; // letter on the front face only
    leaf.userData.room = letter;
    // vision panel and lever handles on the latch side
    const latch = lx - hingeSide * 0.32;
    box(0.12, 1.1, 0.052, M.darkGlass, latch, 1.45, 0, pivot, { cast: false });
    const hx = lx - hingeSide * 0.4;
    for (const face of [1, -1]) {
      cyl(0.03, 0.03, 0.03, M.metal, hx, 1.02, face * 0.04, pivot, 16).rotation.x = Math.PI / 2;
      box(0.16, 0.022, 0.022, M.metal, hx + hingeSide * 0.07, 1.02, face * 0.065, pivot);
    }
    DOORS[letter] = { pivot, leaf, leafMat, sign: -hingeSide, open: 0, hover: 0 };
    // plaque above the frame
    box(1.1, 0.236, 0.02, M.frameBlack, x, 2.7, zw + 0.03);
    panel(1.08, 1.08 * (220 / 1024), new THREE.MeshStandardMaterial({ map: T.plaque(letter, name), roughness: 0.85 }), x, 2.7, zw + 0.041, '+z');
    // wall-washer onto the door
    const wl = new THREE.SpotLight(0xfff0dd, 14, 6, 0.55, 0.9, 1.5);
    wl.position.set(x, LOBBY.h - 0.05, zw + 1.0);
    wl.target.position.set(x, 1.1, zw);
    scene.add(wl, wl.target);
    box(0.16, 0.02, 0.16, M.metalDark, x, LOBBY.h - 0.01, zw + 1.0, scene, { cast: false });
    cyl(0.05, 0.05, 0.005, M.lightPanel, x, LOBBY.h - 0.022, zw + 1.0, scene, 20, { cast: false, receive: false });
  }

  // Wall clock between the doors, with live hands
  const cg = new THREE.Group();
  cg.position.set(0, 3.12, zw + 0.06);
  scene.add(cg);
  const rim = cyl(0.25, 0.25, 0.05, M.frameBlack, 0, 0, 0, cg, 48);
  rim.rotation.x = Math.PI / 2;
  panel(0.46, 0.46, M.clockFace, 0, 0, 0.027, '+z', cg).material = new THREE.MeshStandardMaterial({ map: T.clock, roughness: 0.85, transparent: true, alphaTest: 0.5 });
  const hand = (len, w, mat, z) => {
    const pivot = new THREE.Group(); pivot.position.z = z; pivot.userData.dynamic = true; cg.add(pivot);
    box(w, len, 0.004, mat, 0, len / 2 - 0.03, 0, pivot, { cast: false });
    return pivot;
  };
  clockHands = { h: hand(0.13, 0.016, M.featureWall, 0.032), m: hand(0.19, 0.01, M.featureWall, 0.036), s: hand(0.2, 0.004, M.cyanLine, 0.04) };
  cyl(0.012, 0.012, 0.01, M.metalDark, 0, 0, 0.042, cg, 12).rotation.x = Math.PI / 2;

  // Tall plants framing the doors, plus a bench to wait at
  plant(-3.15, -13.45, { height: 1.85, spread: 0.5, potR: 0.25, potH: 0.6, leaves: 95, light: true });
  plant(3.15, -13.45, { height: 1.85, spread: 0.5, potR: 0.25, potH: 0.6, leaves: 95, light: true });
  for (const x of [-5.4, 5.4]) {
    if (FURN.bench) { placeFurn('bench', x, 0, -13.6); continue; }
    box(1.6, 0.05, 0.42, M.wood, x, 0.45, -13.6);
    for (const dx of [-0.7, 0.7]) box(0.04, 0.43, 0.38, M.metalDark, x + dx, 0.215, -13.6);
  }
}

/* ---------- Live traffic screen ---------- */
// Real ADS-B traffic comes from /api/traffic (coaching-centre/dev_server.py proxies adsb.lol).
// If that endpoint isn't there (static hosting, offline, rate-limited) the screen shows
// simulated traffic and says so in its header.
const AIRSPACES = [
  { code: 'BOM', icao: 'VABB', city: 'Mumbai', lat: 19.0896, lon: 72.8656 },
  { code: 'DEL', icao: 'VIDP', city: 'Delhi', lat: 28.5562, lon: 77.1 },
  { code: 'BLR', icao: 'VOBL', city: 'Bengaluru', lat: 13.1986, lon: 77.7066 },
];
const TRAFFIC = {
  screen: null, tex: null, ctx: null, idx: 0, cycleAt: 0, fetchAt: 0, drawAt: 0,
  data: null, live: false, loading: false, trails: new Map(),
};
const RANGE_NM = 45;

function buildTrafficScreen(wallX, y, z) {
  const c = document.createElement('canvas');
  c.width = 1920; c.height = 1080;
  TRAFFIC.ctx = c.getContext('2d');
  TRAFFIC.tex = new THREE.CanvasTexture(c); TRAFFIC.tex.userData.live = true;
  TRAFFIC.tex.colorSpace = THREE.SRGBColorSpace;
  TRAFFIC.tex.anisotropy = MAX_ANISO;
  // self-lit and matte, so lobby lights don't wash it out
  const mat = new THREE.MeshBasicMaterial({ map: TRAFFIC.tex, color: 0xe6e9f0 });
  const W = 2.3, H = W * 9 / 16;
  box(0.06, H + 0.07, W + 0.07, M.frameBlack, wallX - 0.04, y, z);
  const s = panel(W, H, mat, wallX - 0.072, y, z, '-x');
  s.userData.dynamic = true;
  TRAFFIC.screen = s;
  TRAFFIC.cycleAt = performance.now() + 30000;
  drawTraffic(performance.now());
}

function trafficAirspace() { return AIRSPACES[TRAFFIC.idx]; }
function cycleAirspace() { selectAirspace((TRAFFIC.idx + 1) % AIRSPACES.length); }
function selectAirspace(i) {
  if (i === TRAFFIC.idx && TRAFFIC.data) return;
  TRAFFIC.idx = i;
  TRAFFIC.live = false; TRAFFIC.drawAt = 0;
  document.querySelectorAll('[data-ap]').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.ap === i)));
  TRAFFIC.data = null; TRAFFIC.trails.clear(); TRAFFIC.fetchAt = 0;
  TRAFFIC.cycleAt = performance.now() + 30000;
}

async function fetchTraffic() {
  const ap = trafficAirspace();
  TRAFFIC.loading = true;
  try {
    const r = await fetch(`/api/traffic?airport=${ap.code}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    if (d.airport !== trafficAirspace().code) { TRAFFIC.fetchAt = 0; return; } // switched while loading: fetch the new one now
    TRAFFIC.data = { at: performance.now(), ac: d.ac.filter((a) => a.trk != null) };
    TRAFFIC.live = true;
  } catch (e) {
    if (ap !== trafficAirspace()) { TRAFFIC.fetchAt = 0; return; }
    if (!TRAFFIC.live || !TRAFFIC.data) { TRAFFIC.data = { at: performance.now(), ac: simulateTraffic(ap) }; TRAFFIC.live = false; }
  } finally {
    TRAFFIC.loading = false;
  }
}

function simulateTraffic(ap) {
  const r = mulberry32(ap.code.charCodeAt(0) * 31 + Math.floor(Date.now() / 600000));
  const airlines = ['IGO', 'AIC', 'AKJ', 'VTI', 'SEJ', 'UAE', 'QTR', 'SIA'];
  const types = ['A20N', 'A21N', 'B738', 'B38M', 'A320', 'AT76', 'B77W', 'B789'];
  const cosLat = Math.cos(THREE.MathUtils.degToRad(ap.lat));
  return Array.from({ length: 16 }, (_, i) => {
    const arriving = i % 2 === 0;
    const rwy = RWYS[ap.code][0].h;
    const d = 4 + r() * 40, brg = arriving ? rwy + 180 + (r() - 0.5) * 70 : rwy + (r() - 0.5) * 120;
    const br = THREE.MathUtils.degToRad(brg);
    const dy = Math.cos(br) * d, dx = Math.sin(br) * d;
    return {
      id: `sim${i}`, cs: `${airlines[(r() * airlines.length) | 0]}${100 + ((r() * 899) | 0)}`, type: types[(r() * types.length) | 0],
      lat: ap.lat + dy / 60, lon: ap.lon + dx / 60 / cosLat,
      alt: Math.round((d * 300 + r() * 3000) / 100) * 100, gs: 160 + d * 6 + r() * 60,
      trk: arriving ? (brg + 180) % 360 : brg % 360,
      vr: arriving ? -600 - r() * 500 : 1200 + r() * 1200,
    };
  });
}

// Runways are schematic: true heading, length (km), lateral offset from the airport reference point (km, + = left of the heading).
const RWYS = {
  BOM: [{ h: 93, km: 3.4, off: 0, ids: ['09', '27'] }, { h: 143, km: 2.9, off: 0, ids: ['14', '32'] }],
  DEL: [{ h: 93, km: 2.8, off: 1.6, ids: ['09', '27'] }, { h: 104, km: 3.8, off: -1.3, ids: ['10', '28'] }, { h: 113, km: 4.4, off: 0, ids: ['11', '29'] }],
  BLR: [{ h: 93, km: 4.0, off: 0.8, ids: ['09L', '27R'] }, { h: 93, km: 4.0, off: -0.8, ids: ['09R', '27L'] }],
};
const RADAR = {
  bg: '#0a1215', map: 'rgba(120,150,160,0.20)', mapText: 'rgba(150,175,185,0.55)',
  arr: '#9fdcff', dep: '#ffd391', ovf: '#cfe6d6', gnd: '#6c7c82', text: '#dfe9ec',
};
const KM_PER_NM = 1.852;
const mono = (wt, px) => FONT(wt, px, "'JetBrains Mono', ui-monospace, monospace");
const pad = (n, l = 2) => String(n).padStart(l, '0');

/** Arrival, departure or overflight, from altitude, vertical rate and range. */
function trackKind(a) {
  if (!a.alt) return 'gnd';
  if (a.alt < 16000 && a.rNm < 40) {
    if ((a.vr ?? 0) < -250) return 'arr';
    if ((a.vr ?? 0) > 250) return 'dep';
  }
  return 'ovf';
}

/** Draws an approach-radar style situation display, the way a controller sees the sector. */
function drawTraffic(now) {
  const g = TRAFFIC.ctx, W = 1920, H = 1080, ap = trafficAirspace();
  const bayW = 500, top = 64, cx = (W - bayW) / 2, cy = top + (H - top - 44) / 2, R = 470;
  const ppn = R / RANGE_NM; // pixels per nautical mile
  const cosLat = Math.cos(THREE.MathUtils.degToRad(ap.lat));
  const rad = THREE.MathUtils.degToRad;
  const at = (xNm, yNm) => [cx + xNm * ppn, cy - yNm * ppn];
  g.letterSpacing = '0px';
  g.lineCap = 'butt';
  g.fillStyle = RADAR.bg; g.fillRect(0, 0, W, H);

  // --- static map: range rings every 5 NM, compass rose, runways with extended centrelines ---
  g.save();
  g.beginPath(); g.arc(cx, cy, R + 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#0c171b'; g.fillRect(0, 0, W, H);
  g.strokeStyle = RADAR.map; g.lineWidth = 1.5;
  for (let nm = 5; nm <= RANGE_NM; nm += 5) {
    g.globalAlpha = nm % 10 ? 0.55 : 1;
    g.beginPath(); g.arc(cx, cy, nm * ppn, 0, Math.PI * 2); g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = RADAR.mapText; g.font = mono(500, 15); g.textAlign = 'left';
  for (let nm = 10; nm < RANGE_NM; nm += 10) g.fillText(`${nm}`, cx + 4, cy - nm * ppn - 5);
  for (const rw of RWYS[ap.code]) {
    const d = [Math.sin(rad(rw.h)), Math.cos(rad(rw.h))], left = [-d[1], d[0]];
    const o = [left[0] * rw.off / KM_PER_NM, left[1] * rw.off / KM_PER_NM];
    const half = rw.km / KM_PER_NM / 2;
    // extended centrelines out to 15 NM from each threshold, ticks every mile
    for (const s of [-1, 1]) {
      const thr = [o[0] + d[0] * half * s, o[1] + d[1] * half * s];
      g.strokeStyle = 'rgba(150,175,185,0.35)'; g.lineWidth = 1.2; g.setLineDash([10, 8]);
      const end = at(thr[0] + d[0] * 15 * s, thr[1] + d[1] * 15 * s), st = at(...thr);
      g.beginPath(); g.moveTo(...st); g.lineTo(...end); g.stroke(); g.setLineDash([]);
      for (let m = 1; m <= 15; m++) {
        const p = at(thr[0] + d[0] * m * s, thr[1] + d[1] * m * s), len = m % 5 ? 4 : 10;
        g.beginPath(); g.moveTo(p[0] - left[0] * len, p[1] + left[1] * len); g.lineTo(p[0] + left[0] * len, p[1] - left[1] * len); g.stroke();
      }
    }
    // the runway itself
    const a1 = at(o[0] - d[0] * half, o[1] - d[1] * half), a2 = at(o[0] + d[0] * half, o[1] + d[1] * half);
    g.strokeStyle = '#c9d6da'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(...a1); g.lineTo(...a2); g.stroke();
    g.fillStyle = RADAR.mapText; g.font = mono(600, 13); g.textAlign = 'center';
    g.fillText(rw.ids[0], a1[0] - d[0] * 16, a1[1] + d[1] * 16 + 4);
    g.fillText(rw.ids[1], a2[0] + d[0] * 16, a2[1] - d[1] * 16 + 4);
  }
  g.restore();
  // compass rose on the outer ring
  g.strokeStyle = 'rgba(150,175,185,0.5)'; g.lineWidth = 1.5;
  g.fillStyle = RADAR.mapText; g.font = mono(500, 15); g.textAlign = 'center';
  for (let b = 0; b < 360; b += 5) {
    const a = rad(b), len = b % 30 === 0 ? 14 : b % 10 === 0 ? 8 : 4;
    g.beginPath(); g.moveTo(cx + Math.sin(a) * R, cy - Math.cos(a) * R); g.lineTo(cx + Math.sin(a) * (R + len), cy - Math.cos(a) * (R + len)); g.stroke();
    if (b % 30 === 0) g.fillText(pad(b, 3), cx + Math.sin(a) * (R + 30), cy - Math.cos(a) * (R + 30) + 5);
  }

  // --- tracks: position symbol, history dots, 1-minute speed vector, leader line and data block ---
  const ac = TRAFFIC.data?.ac || [];
  const dtH = TRAFFIC.data ? Math.min((now - TRAFFIC.data.at) / 3.6e6, 0.02) : 0;
  const shown = [];
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  for (const a of ac) {
    const t = rad(a.trk || 0), run = (a.gs || 0) * dtH;
    const xNm = (a.lon - ap.lon) * 60 * cosLat + Math.sin(t) * run;
    const yNm = (a.lat - ap.lat) * 60 + Math.cos(t) * run;
    const rNm = Math.hypot(xNm, yNm);
    if (rNm > RANGE_NM + 1) continue;
    const alt = a.alt ? a.alt + (a.vr || 0) * dtH * 60 : 0;
    const tr = { ...a, alt, rNm, brg: (THREE.MathUtils.radToDeg(Math.atan2(xNm, yNm)) + 360) % 360 };
    tr.kind = trackKind(tr);
    shown.push(tr);
    const [px, py] = at(xNm, yNm);
    const col = RADAR[tr.kind];
    // history: a dot every few seconds of movement
    let hist = TRAFFIC.trails.get(a.id);
    if (!hist) TRAFFIC.trails.set(a.id, (hist = []));
    const last = hist[hist.length - 1];
    if (!last || Math.hypot(last[0] - xNm, last[1] - yNm) > 0.45) { hist.push([xNm, yNm]); if (hist.length > 7) hist.shift(); }
    hist.slice(0, -1).forEach(([hx, hy], i, arr) => {
      const [qx, qy] = at(hx, hy);
      g.fillStyle = col; g.globalAlpha = 0.15 + 0.5 * (i / arr.length);
      g.beginPath(); g.arc(qx, qy, 2.2, 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;
    // speed vector: where it will be in one minute
    if (a.gs) {
      const vl = (a.gs / 60) * ppn;
      g.strokeStyle = col; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.sin(t) * vl, py - Math.cos(t) * vl); g.stroke();
    }
    // ADS-B position symbol
    g.strokeStyle = col; g.lineWidth = 2;
    g.beginPath(); g.moveTo(px, py - 6); g.lineTo(px + 6, py); g.lineTo(px, py + 6); g.lineTo(px - 6, py); g.closePath(); g.stroke();
    // leader line + three-line data block, flipped away from the edge of the scope
    const flip = px > cx + R * 0.45 ? -1 : 1, up = py < cy - R * 0.7 ? 1 : -1;
    const lx = px + flip * 30, ly = py + up * 26;
    g.lineWidth = 1; g.beginPath(); g.moveTo(px + flip * 7, py + up * 6); g.lineTo(lx, ly); g.stroke();
    const bx = flip > 0 ? lx + 4 : lx - 4;
    g.textAlign = flip > 0 ? 'left' : 'right';
    const by = up < 0 ? ly - 40 : ly + 6;
    g.fillStyle = col; g.font = mono(700, 21);
    g.fillText(a.cs || a.id, bx, by + 12);
    const fl = alt ? pad(Math.round(alt / 100), 3) : 'GND';
    const arrow = (a.vr ?? 0) > 250 ? '↑' : (a.vr ?? 0) < -250 ? '↓' : ' ';
    g.font = mono(600, 19); g.fillStyle = RADAR.text;
    g.fillText(`${fl}${arrow} ${a.gs ? pad(Math.round(a.gs / 10)) : '--'}`, bx, by + 35);
    g.fillStyle = 'rgba(223,233,236,0.6)';
    g.font = mono(500, 17);
    g.fillText(a.type || '', bx, by + 56);
  }
  g.restore();
  // airport reference point
  g.strokeStyle = '#00a2e5'; g.lineWidth = 2;
  g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.stroke();

  // --- toolbar ---
  const live = TRAFFIC.live && TRAFFIC.data;
  g.fillStyle = '#121c20'; g.fillRect(0, 0, W, top);
  g.fillStyle = '#00a2e5'; g.fillRect(0, top - 2, W, 2);
  g.textAlign = 'left'; g.fillStyle = RADAR.text; g.font = mono(700, 26);
  g.fillText(`${ap.icao} APP`, 28, 42);
  g.fillStyle = 'rgba(223,233,236,0.6)'; g.font = mono(500, 18);
  g.fillText(`${ap.city.toUpperCase()}  ·  RNG ${RANGE_NM} NM  ·  VEC 1 MIN  ·  HIST 6`, 230, 41);
  const d = new Date();
  g.textAlign = 'center'; g.fillStyle = RADAR.text; g.font = mono(700, 28);
  g.fillText(`${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`, cx + 180, 43);
  const status = live ? 'LIVE ADS-B' : TRAFFIC.data ? 'SIMULATED' : 'CONNECTING';
  g.textAlign = 'right'; g.font = mono(700, 20);
  g.fillStyle = live ? `rgba(110,230,150,${0.6 + 0.4 * Math.sin(now / 280)})` : '#ffd391';
  g.fillText(status, W - 28, 41);
  g.beginPath(); g.arc(W - 40 - g.measureText(status).width, 34, 6, 0, Math.PI * 2); g.fill();

  // --- strip bay: one electronic strip per track, arrivals first ---
  const sx = W - bayW;
  g.fillStyle = '#0f181c'; g.fillRect(sx, top, bayW, H - top);
  g.fillStyle = 'rgba(150,175,185,0.25)'; g.fillRect(sx, top, 2, H - top);
  const order = { arr: 0, dep: 1, ovf: 2, gnd: 3 };
  const strips = shown.sort((p, q) => order[p.kind] - order[q.kind] || p.rNm - q.rNm);
  g.textAlign = 'left'; g.fillStyle = 'rgba(223,233,236,0.6)'; g.font = mono(600, 17);
  const n = (k) => pad(strips.filter((s) => s.kind === k).length);
  g.fillText(`STRIPS ${pad(strips.length)}   ARR ${n('arr')}  DEP ${n('dep')}  OVF ${n('ovf')}`, sx + 24, top + 38);
  strips.slice(0, 11).forEach((s, i) => {
    const y = top + 62 + i * 78;
    g.fillStyle = '#16232a'; g.fillRect(sx + 18, y, bayW - 36, 68);
    g.fillStyle = RADAR[s.kind]; g.fillRect(sx + 18, y, 6, 68);
    g.fillStyle = RADAR.text; g.font = mono(700, 22); g.fillText(s.cs || s.id, sx + 38, y + 29);
    g.fillStyle = RADAR[s.kind]; g.font = mono(600, 15);
    g.fillText(s.kind.toUpperCase(), sx + 200, y + 28);
    g.textAlign = 'right'; g.fillStyle = 'rgba(223,233,236,0.7)'; g.font = mono(500, 17);
    g.fillText(s.type || '', sx + bayW - 32, y + 28);
    g.textAlign = 'left';
    const fl = s.alt ? `FL${pad(Math.round(s.alt / 100), 3)}` : 'GND';
    const arrow = (s.vr ?? 0) > 250 ? '↑' : (s.vr ?? 0) < -250 ? '↓' : ' ';
    g.fillStyle = 'rgba(223,233,236,0.85)'; g.font = mono(500, 17);
    g.fillText(`${fl}${arrow}  ${s.gs ? Math.round(s.gs) + 'KT' : '---'}  ${pad(Math.round(s.brg), 3)}°/${Math.round(s.rNm)}NM`, sx + 38, y + 55);
  });

  // --- footer: legend, scale bar, source, airspace tabs ---
  g.textAlign = 'left'; g.font = mono(500, 15);
  [['ARR', 'arr'], ['DEP', 'dep'], ['OVF', 'ovf'], ['GND', 'gnd']].forEach(([t, k], i) => {
    g.fillStyle = RADAR[k]; g.fillRect(28 + i * 82, H - 32, 12, 12);
    g.fillStyle = 'rgba(223,233,236,0.6)'; g.fillText(t, 46 + i * 82, H - 21);
  });
  g.strokeStyle = 'rgba(223,233,236,0.6)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(28, H - 52); g.lineTo(28 + 10 * ppn, H - 52); g.moveTo(28, H - 58); g.lineTo(28, H - 46); g.moveTo(28 + 10 * ppn, H - 58); g.lineTo(28 + 10 * ppn, H - 46); g.stroke();
  g.fillStyle = 'rgba(223,233,236,0.6)'; g.fillText('10 NM', 36 + 10 * ppn, H - 47);
  g.fillText(live ? 'ADS-B: adsb.lol (ODbL) · not for operational use' : TRAFFIC.data ? 'Simulated traffic · not real aircraft' : 'Connecting to the ADS-B feed…', sx - 470, H - 21);
  AIRSPACES.forEach((a, i) => {
    const x = sx + 24 + i * 156;
    g.fillStyle = i === TRAFFIC.idx ? '#00a2e5' : 'rgba(223,233,236,0.18)'; g.fillRect(x, H - 40, 140, 3);
    g.fillStyle = i === TRAFFIC.idx ? RADAR.text : 'rgba(223,233,236,0.5)'; g.font = mono(600, 16);
    g.fillText(`${a.code} ${a.icao}`, x, H - 14);
  });
  TRAFFIC.tex.needsUpdate = true;
}

/** Called each frame; only redraws while the lobby screen could be seen. */
function updateTraffic(now, visible) {
  if (!TRAFFIC.screen || !visible) return;
  if (!TRAFFIC.focus && now > TRAFFIC.cycleAt) cycleAirspace();
  if (!TRAFFIC.loading && now > TRAFFIC.fetchAt) { TRAFFIC.fetchAt = now + 12000; fetchTraffic(); }
  if (now > TRAFFIC.drawAt) { TRAFFIC.drawAt = now + (TRAFFIC.focus ? 100 : 250); drawTraffic(now); }
}

/* ---------- Rooms behind doors A and B ---------- */
const ROOM = { z0: -14.22, z1: -22.2, h: 3.6 };
// each room's screen in building space (centre, facing, width x height): the camera dives into these (main.js)
const SCREEN_AT = {
  A: { c: [-4.4, 1.78, ROOM.z1 + 0.1], n: [0, 0, 1], w: 2.4, h: 1.35 },              // the founder's profile
  B: { c: [6.35, 1.65, ROOM.z1 + 0.09], n: [0, 0, 1], w: 1.58, h: 1.18 },            // the team board
  D: { c: [FF.x0 + 0.1, LIFT.ff + 1.85, -7.0], n: [1, 0, 0], w: 3.42, h: 1.71 },     // the class display
  S: { c: [11.4, LIFT.ff + 1.75, FF.studyBack + 0.1], n: [0, 0, 1], w: 2.2, h: 1.24 }, // the self-study screen
};

function roomTextures() {
  const R = {};
  R.carpet = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#3a4156'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 30000, ['#444c63', '#30364a', '#4b536b'], 0.55, [1, 2.5]);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h); // carpet-tile seams
  }, { repeat: [8 / 1, 8 / 1] });
  R.planks = canvasTex(1024, 1024, (g, w, h) => {
    const rows = 8, ph = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -((r * 397) % 600);
      while (x < w) {
        const len = 500 + rand() * 500, l = 44 + rand() * 9;
        g.fillStyle = `hsl(28 34% ${l}%)`; g.fillRect(x, r * ph, len, ph);
        g.globalAlpha = 0.12;
        for (let i = 0; i < 14; i++) {
          g.strokeStyle = rand() > 0.5 ? '#3a2412' : '#e2b98c'; g.lineWidth = 0.8 + rand() * 1.6;
          const y = r * ph + rand() * ph; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + len * 0.3, y + 4, x + len * 0.7, y - 4, x + len, y); g.stroke();
        }
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(40,24,12,0.55)'; g.fillRect(x, r * ph, 2, ph);
        x += len;
      }
      g.fillStyle = 'rgba(40,24,12,0.5)'; g.fillRect(0, r * ph, w, 2);
    }
  });
  // The classroom display: the two routes to an airline's right seat (DGCA licence route; airline cadet programme)
  R.slideA = canvasTex(1600, 800, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0f1b48'); bg.addColorStop(1, '#0a1336');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 24, "'JetBrains Mono', monospace"); g.letterSpacing = '6px';
    g.fillText('DGCA ONLINE CLASSES · CADET PREP', 80, 86); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 72, DISPLAY); g.fillText('Your path to the right seat', 80, 172);
    const steps = [['Class 12', 'Physics & Maths'], ['Medical', 'DGCA Class 2, then 1'], ['Ground exams', 'DGCA papers + RTR'], ['Flight training', '200 hours at an FTO'],
      ['CPL', 'Commercial licence'], ['Type rating', 'A320, B737 and others'], ['First Officer', 'The right seat']];
    const x0 = 120, x1 = w - 120, y = 360, dx = (x1 - x0) / (steps.length - 1);
    g.strokeStyle = 'rgba(242,244,248,0.35)'; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    steps.forEach(([t, s], i) => { const x = x0 + i * dx;
      g.fillStyle = i === steps.length - 1 ? '#00a2e5' : '#f2f4f8'; g.beginPath(); g.arc(x, y, 16, 0, 7); g.fill();
      g.textAlign = 'center'; g.fillStyle = '#f2f4f8'; g.font = FONT(700, 31); g.fillText(t, x, y + 70);
      g.fillStyle = 'rgba(242,244,248,0.66)'; g.font = FONT(500, 22); g.fillText(s, x, y + 106);
      g.fillStyle = 'rgba(76,195,242,0.8)'; g.font = FONT(600, 20, "'JetBrains Mono', monospace"); g.fillText(String(i + 1).padStart(2, '0'), x, y - 34); g.textAlign = 'left'; });
    // the cadet route, branching under the line
    g.strokeStyle = '#00a2e5'; g.lineWidth = 3; g.setLineDash([12, 10]);
    g.beginPath(); g.moveTo(x0, y + 140); g.quadraticCurveTo(x0, y + 230, x0 + 140, y + 230); g.lineTo(x1 - 140, y + 230); g.quadraticCurveTo(x1, y + 230, x1, y + 140); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#f2f4f8'; g.font = FONT(700, 32); g.textAlign = 'center';
    g.fillText('Or an airline cadet programme: selection first, then training on the airline’s pathway', w / 2, y + 290);
    g.fillStyle = 'rgba(242,244,248,0.6)'; g.font = FONT(500, 24); g.fillText('Requirements and stages vary by programme: always check the airline’s and DGCA’s current rules', w / 2, y + 336); g.textAlign = 'left';
  });
  // The side board: a cadet programme's selection, stage by stage, and what we practise for each
  R.stages = canvasTex(1400, 560, (g, w, h) => {
    g.fillStyle = '#f5f4f0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111c44'; g.font = FONT(500, 54, DISPLAY); g.fillText('Cadet selection, stage by stage', 60, 96);
    const steps = [['Apply', 'Eligibility, documents'], ['Aptitude', 'Maths, physics, reasoning'], ['Assessment', 'Psychometric, pilot aptitude'], ['Group & interview', 'GD and panel interview'], ['Medical', 'DGCA Class 1'], ['Training', 'The airline’s pathway']];
    const x0 = 110, x1 = w - 110, y = 260, dx = (x1 - x0) / (steps.length - 1);
    g.strokeStyle = '#111c44'; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    steps.forEach(([t, s], i) => { const x = x0 + i * dx, prep = i >= 1 && i <= 3;
      g.fillStyle = prep ? '#00a2e5' : '#111c44'; g.beginPath(); g.arc(x, y, 20, 0, 7); g.fill();
      g.textAlign = 'center'; g.fillStyle = '#111c44'; g.font = FONT(700, 30); g.fillText(t, x, y + 70);
      g.fillStyle = '#5a6078'; g.font = FONT(500, 22); g.fillText(s, x, y + 106);
      g.fillStyle = '#6a7088'; g.font = FONT(600, 20, "'JetBrains Mono', monospace"); g.fillText(`STAGE ${i + 1}`, x, y - 40); g.textAlign = 'left'; });
    g.fillStyle = '#00a2e5'; g.beginPath(); g.arc(80, 470, 12, 0, 7); g.fill();
    g.fillStyle = '#111c44'; g.font = FONT(600, 26); g.fillText('Practised in DGCA Online Classes: aptitude drills, mock group discussions, interview panels', 104, 479);
  });
  // An aeronautical-chart style print
  R.chart = canvasTex(1000, 700, (g, w, h) => {
    g.fillStyle = '#e9e4d6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(17,28,68,0.12)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = 'rgba(120,150,110,0.5)'; g.lineWidth = 2;
    for (let k = 0; k < 9; k++) { g.beginPath(); let x = rand() * w, y = rand() * h; g.moveTo(x, y); for (let q = 0; q < 12; q++) { x += (rand() - 0.5) * 90; y += (rand() - 0.5) * 90; g.lineTo(x, y); } g.stroke(); }
    const vor = (x, y, r) => { g.strokeStyle = 'rgba(17,28,68,0.55)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
      for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; g.beginPath(); g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.lineTo(x + Math.cos(a) * (r - (i % 3 ? 6 : 14)), y + Math.sin(a) * (r - (i % 3 ? 6 : 14))); g.stroke(); } };
    vor(300, 280, 110); vor(720, 470, 90);
    g.strokeStyle = '#0a6fa0'; g.lineWidth = 3; g.setLineDash([16, 10]);
    g.beginPath(); g.moveTo(120, 600); g.lineTo(300, 280); g.lineTo(720, 470); g.lineTo(900, 120); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#c0392b'; g.beginPath(); g.arc(120, 600, 9, 0, 7); g.arc(900, 120, 9, 0, 7); g.fill();
  });
  // Room B: the mentor's profile (the photo is its own panel, see buildRooms), how mentorship works, what we started
  R.mentor = canvasTex(1600, 900, (g, w, h) => {
    g.fillStyle = '#0f1b48'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#16245c'; g.fillRect(60, 60, 560, 780);                                         // where the photo sits
    const X = 680;
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 24, "'JetBrains Mono', monospace"); g.letterSpacing = '6px'; g.fillText('THE FOUNDER', X, 120); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 70, DISPLAY); g.fillText('Capt. Choudhary Sourabh', X, 210);
    g.fillStyle = 'rgba(242,244,248,0.75)'; g.font = FONT(600, 30); g.fillText('“Flyboy” · CEO & Founder, AviationSpot360', X, 262);
    const facts = ['Boeing 737 type-rated pilot', 'First Officer in commercial operations (NSOP)', 'Flight training 2022–23, completed in about nine months', 'Started with no aviation background or connections'];
    g.font = FONT(500, 30); facts.forEach((f, i) => { g.fillStyle = '#00a2e5'; g.fillRect(X, 336 + i * 62, 10, 10); g.fillStyle = '#f2f4f8'; g.fillText(f, X + 30, 348 + i * 62); });
    g.fillStyle = 'rgba(242,244,248,0.9)'; g.font = `italic ${FONT(500, 34, DISPLAY)}`;
    const q = ['“You don’t need to be born into aviation to', 'build a future in aviation. You need the right', 'mindset, the courage to begin, the discipline to', 'continue and the awareness to make the right decisions.”'];
    q.forEach((l, i) => g.fillText(l, X, 640 + i * 46));
  });
  R.howto = canvasTex(800, 900, (g, w, h) => {
    g.fillStyle = '#f5f4f0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111c44'; g.font = FONT(500, 56, DISPLAY); g.fillText('How mentorship', 50, 100); g.fillText('works', 50, 166);
    const s = [['Choose a session', 'Career guidance, subject doubts, a topic, or a full programme'], ['Pick an open slot', 'From the mentor’s published availability'], ['Confirm', 'Your booking and its details by email'], ['Meet 1-on-1', 'Questions answered without long threads']];
    s.forEach(([t, d], i) => { const y = 260 + i * 150;
      g.fillStyle = '#00a2e5'; g.beginPath(); g.arc(80, y, 26, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = FONT(700, 28); g.textAlign = 'center'; g.fillText(String(i + 1), 80, y + 10); g.textAlign = 'left';
      g.fillStyle = '#111c44'; g.font = FONT(700, 34); g.fillText(t, 130, y + 4);
      g.fillStyle = '#5a6078'; g.font = FONT(500, 24); const words = d.split(' '); let line = '', ly = y + 44; for (const wd of words) { if (g.measureText(line + wd).width > 600) { g.fillText(line, 130, ly); line = ''; ly += 32; } line += wd + ' '; } g.fillText(line, 130, ly); });
  });
  R.since = canvasTex(800, 900, (g, w, h) => {
    g.fillStyle = '#111c44'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 22, "'JetBrains Mono', monospace"); g.letterSpacing = '5px'; g.fillText('SINCE 5 APRIL 2024', 50, 90); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 50, DISPLAY); g.fillText('What we started', 50, 160);
    const s = ['Dedicated aviation mentorship for students, cadets and parents', 'Self-study mentorship programmes for DGCA preparation', 'Recalled DGCA questions shared after every examination', 'Weekly WPC RTR predicted papers (85–89% reported accuracy)'];
    g.font = FONT(500, 27); s.forEach((t, i) => { let y = 250 + i * 150; g.fillStyle = '#00a2e5'; g.fillRect(50, y - 20, 8, 60);
      const words = t.split(' '); let line = ''; g.fillStyle = '#f2f4f8'; for (const wd of words) { if (g.measureText(line + wd).width > 640) { g.fillText(line, 76, y); line = ''; y += 36; } line += wd + ' '; } g.fillText(line, 76, y); });
    g.fillStyle = 'rgba(242,244,248,0.7)'; g.font = `italic ${FONT(500, 30, DISPLAY)}`; g.fillText('Facts over false promises.', 50, 850);
  });
  // Small framed photographs: skies and runways at different times of day
  R.photo = (i) => canvasTex(300, 220, (g, w, h) => {
    const sets = [['#0b163a', '#e3a587'], ['#5d86b8', '#d9e6f2'], ['#1e2a57', '#a08aaa'], ['#203c66', '#f1c48f'], ['#3c5f8a', '#c9d8e6'], ['#141b33', '#7c7590']];
    const [a, b] = sets[i % sets.length];
    const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, a); sky.addColorStop(1, b);
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(10,14,28,0.85)';
    if (i % 2) { g.beginPath(); g.moveTo(w * 0.45, h); g.lineTo(w * 0.55, h); g.lineTo(w * 0.51, h * 0.62); g.lineTo(w * 0.49, h * 0.62); g.fill(); g.fillRect(0, h * 0.8, w, h * 0.2); }
    else { // a small aircraft silhouette climbing out
      g.save(); g.translate(w * 0.55, h * 0.45); g.rotate(-0.25);
      g.fillRect(-40, -4, 80, 8); g.fillRect(-6, -30, 14, 60); g.fillRect(-40, -12, 8, 12); g.restore();
      g.fillRect(0, h * 0.86, w, h * 0.14);
    }
  });
  // Team office: a whiteboard mid-planning, and the team board
  R.whiteboard = canvasTex(1250, 550, (g, w, h) => {
    g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(17,28,68,0.85)'; g.lineWidth = 4; g.font = FONT(600, 34, "'Segoe Print', 'Comic Sans MS', cursive"); g.fillStyle = '#111c44';
    g.fillText('This week', 50, 70);
    ['New batch orientation: Mon', 'Mock test results out: Wed', 'RTR prep session: Thu', 'Parents call-backs (6)'].forEach((t, i) => { g.strokeRect(50, 110 + i * 70, 26, 26); g.fillText(t, 100, 134 + i * 70); });
    g.strokeStyle = '#00a2e5'; g.beginPath(); g.moveTo(56, 124); g.lineTo(64, 132); g.lineTo(76, 112); g.stroke();
    g.fillStyle = '#c0392b'; g.fillText('Batch 07', 760, 70);
    g.strokeStyle = 'rgba(192,57,43,0.8)'; g.strokeRect(740, 100, 440, 300);
    ['Air Nav  ████████░░', 'Met       ██████░░░░', 'Regs      █████████░', 'Tech      ███████░░░'].forEach((t, i) => { g.fillStyle = '#111c44'; g.font = FONT(500, 28, 'monospace'); g.fillText(t, 760, 160 + i * 62); });
  });
  R.team = canvasTex(1000, 750, (g, w, h) => {
    g.fillStyle = '#111c44'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 24, "'JetBrains Mono', monospace"); g.letterSpacing = '6px'; g.fillText('THE TEAM', 60, 90); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 56, DISPLAY); g.fillText('Who you will talk to', 60, 170);
    const roles = [['Admissions', 'Batches, fees and joining'], ['Student support', 'Study kits, schedules, access'], ['Exam desk', 'DGCA papers, RTR and mock tests'], ['Parents\u2019 desk', 'Questions from families']];
    roles.forEach(([t, d], i) => { const x = 60 + (i % 2) * 450, y = 260 + ((i / 2) | 0) * 220;
      g.fillStyle = '#16245c'; g.fillRect(x, y, 410, 180);
      g.fillStyle = '#00a2e5'; g.fillRect(x, y, 8, 180);
      g.fillStyle = '#f2f4f8'; g.font = FONT(700, 34); g.fillText(t, x + 36, y + 70);
      g.fillStyle = 'rgba(242,244,248,0.7)'; g.font = FONT(500, 24); g.fillText(d, x + 36, y + 118); });
  });
  // First floor: the DGCA class schedule, the live-class studio backdrop, the self-study house rules
  R.schedule = canvasTex(1000, 1200, (g, w, h) => {
    g.fillStyle = '#f5f4f0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#111c44'; g.font = FONT(500, 64, DISPLAY); g.fillText('DGCA Online Classes', 60, 120);
    g.fillStyle = '#00a2e5'; g.fillRect(60, 150, 90, 6);
    const rows = [['Mon', 'Air Navigation'], ['Tue', 'Meteorology'], ['Wed', 'Air Regulations'], ['Thu', 'Technical General'], ['Fri', 'RTR (A) prep'], ['Sat', 'Full mock test'], ['Sun', 'Cadet prep: aptitude, GD, interview']];
    rows.forEach(([d, t], i) => { const y = 260 + i * 120;
      g.fillStyle = i % 2 ? '#ecebe6' : '#e2e6ef'; g.fillRect(60, y - 60, w - 120, 100);
      g.fillStyle = '#111c44'; g.font = FONT(700, 40); g.fillText(d, 90, y + 6);
      g.fillStyle = '#3a4160'; g.font = FONT(500, 36); g.fillText(t, 250, y + 6, w - 320); });
    g.fillStyle = '#5a6078'; g.font = FONT(500, 28); g.fillText('Live online, with recordings for revision', 60, h - 70);
  });
  R.studio = canvasTex(2048, 800, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0f1b48'); bg.addColorStop(1, '#0a1336');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(76,195,242,0.12)'; g.lineWidth = 2;
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 300, h); g.stroke(); }
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 40, "'JetBrains Mono', monospace"); g.letterSpacing = '10px'; g.fillText('LIVE · DGCA ONLINE CLASSES', 120, 180); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 120, DISPLAY); g.fillText('Air Navigation', 120, 340);
    g.fillStyle = 'rgba(242,244,248,0.75)'; g.font = FONT(500, 52); g.fillText('Session 12 · The 1 in 60 rule and track corrections', 120, 430);
    g.fillStyle = '#00a2e5'; g.fillRect(120, 480, 160, 8);
    g.fillStyle = 'rgba(242,244,248,0.6)'; g.font = FONT(500, 40); g.fillText('aviationspot360', 120, 700);
  });
  R.quiet = canvasTex(800, 900, (g, w, h) => {
    g.fillStyle = '#111c44'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 22, "'JetBrains Mono', monospace"); g.letterSpacing = '5px'; g.fillText('SELF-STUDY', 50, 90); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 54, DISPLAY); g.fillText('Quiet hours,', 50, 170); g.fillText('steady progress', 50, 235);
    const s = ['Recorded classes for every subject', 'Question bank and recalled papers', 'A mentor check-in each week', 'Book a 1-on-1 slot when you are stuck'];
    g.font = FONT(500, 30); s.forEach((t, i) => { const y = 360 + i * 110; g.fillStyle = '#00a2e5'; g.fillRect(50, y - 22, 8, 34); g.fillStyle = '#f2f4f8'; g.fillText(t, 76, y, w - 110); });
  });
  R.studyScreen = canvasTex(1600, 900, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0f1b48'); bg.addColorStop(1, '#0a1336');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 26, "'JetBrains Mono', monospace"); g.letterSpacing = '6px'; g.fillText('FIRST FLOOR · SELF-STUDY & MENTORSHIP', 80, 100); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 78, DISPLAY); g.fillText('Charting your own course', 80, 210);
    const s2 = [['Self-Study Mentorship', 'A structured plan, direction and accountability while you prepare'], ['1-on-1 guidance', 'Your journey, exams, medicals, FTO choices'], ['PAQs and WPC', 'Recalled questions and weekly predicted compilations']];
    s2.forEach(([t, d], i) => { const y = 340 + i * 160; g.fillStyle = '#00a2e5'; g.fillRect(80, y - 34, 10, 90); g.fillStyle = '#f2f4f8'; g.font = FONT(700, 44); g.fillText(t, 120, y); g.fillStyle = 'rgba(242,244,248,0.72)'; g.font = FONT(500, 32); g.fillText(d, 120, y + 48); });
    g.fillStyle = 'rgba(242,244,248,0.75)'; g.font = `italic ${FONT(500, 34, DISPLAY)}`; g.fillText('Mentorship without the sales pitch.', 80, h - 70);
  });
  return R;
}

/** the screens' motion: on Room A's path a light runs along the line and wakes each step as it passes, the cadet
 *  route's dashes flow, a slow sheen crosses the glass; on Room B's profile an accent line draws under the name */
const SCREEN_SPOTS = {};
function slideAnim(g, w, h, t) {
  const x0 = 120, x1 = w - 120, y = 360, n = 7, dx = (x1 - x0) / (n - 1), k = (t % 6) / 4.5, lx = x0 + Math.min(1, k) * (x1 - x0);
  g.save();
  const lg = g.createLinearGradient(x0, 0, lx, 0); lg.addColorStop(0, 'rgba(0,162,229,0)'); lg.addColorStop(1, 'rgba(0,162,229,0.95)');
  g.strokeStyle = lg; g.lineWidth = 6; g.beginPath(); g.moveTo(x0, y); g.lineTo(lx, y); g.stroke();
  if (k <= 1) { const rg = g.createRadialGradient(lx, y, 0, lx, y, 46); rg.addColorStop(0, 'rgba(120,220,255,0.9)'); rg.addColorStop(1, 'rgba(120,220,255,0)'); g.fillStyle = rg; g.beginPath(); g.arc(lx, y, 46, 0, 7); g.fill(); }
  for (let i = 0; i < n; i++) { const x = x0 + i * dx, since = (lx - x) / 300; if (since < 0 || since > 1.4) continue;
    g.strokeStyle = `rgba(76,195,242,${Math.max(0, 0.8 - since * 0.6)})`; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 16 + since * 26, 0, 7); g.stroke(); }
  g.strokeStyle = 'rgba(0,162,229,0.9)'; g.lineWidth = 3; g.setLineDash([12, 10]); g.lineDashOffset = -t * 40;
  g.beginPath(); g.moveTo(x0, y + 140); g.quadraticCurveTo(x0, y + 230, x0 + 140, y + 230); g.lineTo(x1 - 140, y + 230); g.quadraticCurveTo(x1, y + 230, x1, y + 140); g.stroke(); g.setLineDash([]);
  g.restore();
}
function mentorAnim(g, w, h, t) {
  const k = Math.min(1, (t % 7) / 1.6), X = 680;
  g.fillStyle = '#00a2e5'; g.fillRect(X, 226, 700 * (1 - Math.pow(1 - k, 3)), 5);
  const p = 0.5 + 0.5 * Math.sin(t * 2.2); g.fillStyle = `rgba(76,195,242,${0.35 + 0.4 * p})`; g.beginPath(); g.arc(X + 280, 112, 7, 0, 7); g.fill(); // a live dot by THE FOUNDER
}
let SHEEN = null;
function screenSheen() {
  SHEEN ??= new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    map: canvasTex(256, 128, (g, w, h) => { const lg = g.createLinearGradient(0, 0, w, h); lg.addColorStop(0, 'rgba(255,255,255,0.10)'); lg.addColorStop(0.35, 'rgba(255,255,255,0.03)'); lg.addColorStop(0.36, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,255,255,0.02)'); g.fillStyle = lg; g.fillRect(0, 0, w, h); }) });
  return SHEEN;
}
let RT = null;   // the rooms' canvas textures, shared with the first floor
function buildRooms() {
  const R = RT = roomTextures();
  const { z0, z1, h } = ROOM;
  const D = z0 - z1, cz = (z0 + z1) / 2;
  const carpet = new THREE.MeshStandardMaterial({ map: repeatOf(R.carpet, 8, 8), roughness: 1 });
  CARPET.push(carpet);
  const planks = new THREE.MeshStandardMaterial({ map: repeatOf(R.planks, 2.2, 2.2), roughness: 0.85 });
  const roomWall = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.92 });

  for (const [id, x0, x1] of [['A', -8, -0.8], ['B', 0.8, 8]]) {
    const W = x1 - x0, cx = (x0 + x1) / 2;
    panel(W, D, id === 'A' ? carpet : planks, cx, 0.004, cz, 'up');
    panel(W, D, M.ceiling, cx, h, cz, 'down');
    panel(D, h, roomWall, x0 + 0.01, h / 2, cz, '+x');
    panel(D, h, roomWall, x1 - 0.01, h / 2, cz, '-x');
    panel(W, h, id === 'A' ? M.featureWall : roomWall, cx, h / 2, z1 + 0.01, '+z');
    holedWall(x0, x1, h, z0, '-z', DOOR_HOLES, roomWall);
    // skirting
    box(D, 0.09, 0.015, M.skirting, x0 + 0.02, 0.045, cz).rotation.y = Math.PI / 2;
    box(D, 0.09, 0.015, M.skirting, x1 - 0.02, 0.045, cz).rotation.y = Math.PI / 2;
    box(W, 0.09, 0.015, M.skirting, cx, 0.045, z1 + 0.02);
    // ceiling panels + one soft fill light
    for (const lx of [cx - 2, cx + 2]) for (const lz of [cz + 2, cz - 2]) {
      box(0.62, 0.02, 0.62, M.mullion, lx, h - 0.008, lz, scene, { cast: false, receive: false });
      box(0.58, 0.01, 0.58, M.lightPanel, lx, h - 0.02, lz, scene, { cast: false, receive: false });
    }
    const fill = new THREE.PointLight(0xfff0dc, 18, 14, 1.4);
    fill.position.set(cx, h - 0.4, cz + 0.5);
    scene.add(fill);
  }

  /* Room A: the founder's office. His profile on the navy end wall, a desk with the engine model, a guest chair,
     the bookshelf, framed photographs, a small meeting corner */
  const ax = -4.4, az = z1 + 2.5;
  const bezelA = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.28, metalness: 0.35 });
  rbox(2.5, 1.45, 0.07, 0.025, bezelA, ax, 1.78, z1 + 0.06);
  const prof = screenTex(R.mentor, mentorAnim, 'A');
  panel(2.4, 1.35, new THREE.MeshStandardMaterial({ map: prof, roughness: 0.32, emissive: 0xffffff, emissiveMap: prof, emissiveIntensity: 0.8 }), ax, 1.78, z1 + 0.097, '+z');
  const face = new BitmapTextureLoader().load('brand/founder.webp'); face.colorSpace = THREE.SRGBColorSpace; face.anisotropy = MAX_ANISO;
  panel(0.84, 1.17, new THREE.MeshBasicMaterial({ map: face }), ax - 1.2 + 0.51, 1.78, z1 + 0.099, '+z', scene, { cast: false, receive: false }); // (the board's photo panel: 60-620 px of 1600)
  panel(2.4, 1.35, screenSheen(), ax, 1.78, z1 + 0.101, '+z', scene, { cast: false, receive: false });
  SCREEN_SPOTS.A = { c: new THREE.Vector3(ax, 1.78, z1 + 0.1), w: 2.4, h: 1.35 };
  // the two boards either side: what we started, and how mentorship works
  box(1.24, 1.39, 0.04, M.frameBlack, -7.1, 1.75, z1 + 0.06);
  panel(1.18, 1.33, new THREE.MeshStandardMaterial({ map: R.since, roughness: 0.85 }), -7.1, 1.75, z1 + 0.085, '+z');
  box(1.5, 1.08, 0.04, M.frameBlack, -1.75, 1.75, z1 + 0.06);
  panel(1.43, 1.0, new THREE.MeshStandardMaterial({ map: R.chart, roughness: 0.7 }), -1.75, 1.75, z1 + 0.085, '+z');
  // the desk, its modesty panel toward the door; his laptop on it, facing him
  const desk = prop('prop_exec_desk', ax, 0, az, 0, { x: 1.9, y: 0.76, z: 0.9 });
  if (!desk) {
    box(1.9, 0.05, 0.86, M.wood, ax, 0.75, az);
    box(1.8, 0.6, 0.03, M.woodDark, ax, 0.43, az + 0.38);
    for (const sx of [-1, 1]) box(0.05, 0.73, 0.8, M.wood, ax + sx * 0.9, 0.365, az);
  }
  if (!prop('prop_laptop', ax + 0.3, desk ? topOf(desk, ax + 0.3, az, 0.775) : 0.775, az - 0.05, -Math.PI / 2, { z: 0.33 })) {
    box(0.34, 0.015, 0.24, M.metal, ax + 0.3, 0.783, az + 0.05);
    const lidA = box(0.34, 0.23, 0.012, M.metal, ax + 0.3, 0.89, az - 0.07); lidA.rotation.x = 0.25;
    box(0.32, 0.21, 0.002, M.screen, ax + 0.3, 0.89, az - 0.063, scene, { cast: false }).rotation.x = 0.25;
  }
  box(0.22, 0.012, 0.3, M.paper, ax - 0.15, 0.782, az + 0.1).rotation.y = -0.25;
  cyl(0.04, 0.035, 0.09, M.ceramic, ax - 0.65, 0.82, az + 0.15, scene, 20);
  // the turbofan on its plinth (the glTF engine arrives later: loadDeskEngine)
  DESK_ENGINE.pos.set(ax - 0.5, 0.775 + 0.045, az - 0.18);
  rbox(0.56, 0.045, 0.26, 0.012, M.frameBlack, DESK_ENGINE.pos.x, 0.775 + 0.0225, DESK_ENGINE.pos.z);
  const plaque = canvasTex(512, 96, (g, w, h) => {
    g.fillStyle = '#c9a45c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d1f24'; g.font = FONT(700, 34); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.letterSpacing = '4px';
    g.fillText('CFM56-5B · TAKE IT APART', w / 2 + 2, h / 2 + 2);
  });
  panel(0.3, 0.056, new THREE.MeshStandardMaterial({ map: plaque, roughness: 0.4, metalness: 0.6 }), DESK_ENGINE.pos.x, 0.775 + 0.0225, DESK_ENGINE.pos.z + 0.1305, '+z');
  // his chair behind the desk (back to the board), two guest chairs in front
  const fc = prop('prop_exec_chair', ax, 0, az - 0.8, 0, { y: 1.2 }) ?? officeChair(); fc.position.set(ax, 0, az - 0.8);
  for (const gx of [-0.55, 0.55]) { const gc = sofa(0.82, { seats: 1 }); gc.position.set(ax + gx, 0, az + 1.15); gc.rotation.y = Math.PI + gx * 0.4; }
  panel(3.2, 2.4, M.rug, ax, 0.012, az + 0.5, 'up');
  // bookshelf on the outer wall, photographs on the partition, a small round meeting table by the door
  bookshelf(-8, cz + 1.0, 1, { bw: 2.2, bh: 2.0 });
  for (let i = 0; i < 6; i++) {
    const col = i % 3, row = (i / 3) | 0, pz = cz + 1.6 - col * 0.62, py = 1.55 + row * 0.5;
    box(0.025, 0.4, 0.52, M.frameBlack, -0.82, py, pz);
    panel(0.46, 0.34, new THREE.MeshStandardMaterial({ map: R.photo(i), roughness: 0.85 }), -0.837, py, pz, '-x');
  }
  cyl(0.45, 0.45, 0.035, M.wood, -2.0, 0.74, z0 - 1.3, scene, 40);
  cyl(0.04, 0.05, 0.72, M.metalDark, -2.0, 0.36, z0 - 1.3, scene, 12);
  pendant(ax, az, 2.35);
  // the founder's shelf by the desk: the batches' trophies on it, a globe on the meeting table, a lamp in the corner
  const shelf = prop('sand_shelving', -7.8, 0, z1 + 2.3, Math.PI / 2, { y: 1.8 });
  if (shelf) for (const [k, dz] of [[0, -0.28], [1, 0.02], [2, 0.3]]) prop('sand_trophy', -7.78, topOf(shelf, -7.78, z1 + 2.3 + dz, 1.8), z1 + 2.3 + dz, Math.PI / 2 + k * 0.2, { y: 0.26 - k * 0.03 });
  deskGlobe(-2.0, 0.757, z0 - 1.3, 0.6, 0.34);
  prop('sand_floor_lamp', -7.45, 0, z0 - 0.75, 0, { y: 1.6 });
  plant(-7.45, z1 + 0.6, { height: 1.7, spread: 0.5, leaves: 85, light: true });
  plant(-1.35, z1 + 0.6, { height: 1.3, spread: 0.45, leaves: 60 });

  /* Room B: the team office. Two rows of workstations, a whiteboard and the team board on the end wall */
  const tx0 = 4.4;
  // whiteboard and the team board on the end wall
  box(2.6, 1.2, 0.04, M.metal, tx0 - 1.2, 1.6, z1 + 0.04);
  panel(2.5, 1.1, new THREE.MeshStandardMaterial({ map: R.whiteboard, roughness: 0.25 }), tx0 - 1.2, 1.6, z1 + 0.065, '+z');
  box(1.64, 1.24, 0.04, M.frameBlack, tx0 + 1.95, 1.65, z1 + 0.06);
  prop('sand_board', tx0 - 3.3, 0, z1 + 1.3, 0.35, { y: 1.8 });   // a mobile whiteboard, wheeled out for a stand-up
  panel(1.58, 1.18, new THREE.MeshStandardMaterial({ map: R.team, roughness: 0.85 }), tx0 + 1.95, 1.65, z1 + 0.085, '+z');
  // workstations: two rows of three wide desks (1.6 m, a metre and a half apart), every one facing the boards on the
  // end wall, no partition between the rows and an open aisle down each side; each desk a monitor and keyboard, a
  // task chair pulled up to it, a laptop or a few papers on some. (The old layout, two rows facing each other across
  // a low screen, is gone from the bake since it was re-made.) All of it is lit live, kept out of the bake
  const ws = new THREE.Group(); ws.userData.dynamic = true; scene.add(ws);
  for (const rz of [z1 + 5.0, z1 + 2.55]) for (const dx of [2.05, 4.35, 6.65]) {
    // Sand3D's pedestal desk (drawers on the user's side), else a plain one
    if (!prop('prop_exec_desk', dx, 0, rz, Math.PI, { x: 1.6, y: 0.75, z: 0.8 }, ws)) {
      box(1.6, 0.035, 0.8, M.deskWhite, dx, 0.74, rz, ws);
      for (const sx of [-1, 1]) box(0.04, 0.72, 0.72, M.metalDark, dx + sx * 0.76, 0.36, rz, ws);
    }
    const g = monitorUnit(ws, 'office'); g.position.set(dx - 0.1, 0.76, rz - 0.18);
    if (PROPS.prop_laptop && rand() < 0.35) prop('prop_laptop', dx + 0.5, 0.765, rz + 0.05, (rand() - 0.5) * 0.4, { z: 0.3 }, ws);
    else box(0.22, 0.012, 0.3, M.paper, dx + 0.5, 0.764, rz + 0.08, ws).rotation.y = (rand() - 0.5) * 0.5;
    const c = officeChair(); c.position.set(dx - 0.1 + (rand() - 0.5) * 0.15, 0, rz + 0.78); c.rotation.y = Math.PI + (rand() - 0.5) * 0.4;
  }
  bookshelf(8, cz + 0.4, -1, { bw: 2.2, bh: 2.0 });
  plant(7.45, z1 + 1.0, { height: 1.7, spread: 0.5, leaves: 85, light: true });
  plant(7.45, z0 - 0.7, { height: 1.2, spread: 0.4, leaves: 60 });
  prop('sand_water_cooler', 7.72, 0, z0 - 1.6, -Math.PI / 2, { y: 1.2 });
  prop('sand_copier', 1.2, 0, z0 - 1.15, Math.PI / 2, { y: 1.05 });   // the photocopier by the door
}

/** Classroom chair facing -z (toward the front of the room). */
function studentChair(x, z) {
  if (FURN.student_chair) return placeFurn('student_chair', x, 0, z, Math.PI + (rand() - 0.5) * 0.25);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = Math.PI + (rand() - 0.5) * 0.25;
  scene.add(g);
  rbox(0.42, 0.04, 0.42, 0.02, M.fabric, 0, 0.46, 0, g);
  const back = rbox(0.42, 0.32, 0.03, 0.015, M.fabric, 0, 0.72, -0.2, g);
  back.rotation.x = -0.08;
  for (const sx of [-1, 1]) {
    box(0.02, 0.46, 0.02, M.metalDark, sx * 0.19, 0.23, 0.17, g);
    box(0.02, 0.86, 0.02, M.metalDark, sx * 0.19, 0.43, -0.19, g);
  }
  return g;
}
const AIRSIDE = { root: null, circuits: [], trainerWins: [], movers: [], blinkers: [], vehicles: [], backLeaves: [], rabbit: null, route: null, active: false, placeholders: { trainers: [], jets: [], tower: null, gse: [] } };
/** which airport the airside is: 'training' (a fictional regional field in farmland, data/airfield.json from
 *  tools/make_airfield.py) or 'delhi' (IGI and Aerocity from OpenStreetMap, data/aerocity.json, with the VIDP scenery) */
const FIELD = 'training';
/** phones, tablets and small-memory devices get a lighter scene: no AO or shadows, less grass, fewer trees and cars, one mist layer */
const LITE = matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory ?? 8) <= 4 || new URLSearchParams(location.search).has('lite'); // (touch devices, not narrow windows)
const RWY_Z = -322, TWY_Z = -160, RWY_THR = 760, RWY_END = -1700; // TWY_Z: taxiway K, 162 m south of 10/28 (clear of the hangars)
let GLOW = null, RUNWAY_MAT = null;
const DESK_ENGINE = { pos: new THREE.Vector3(), mixer: null, hit: null };
const SUN_VEC = new THREE.Vector3(0, 1, 0), SKY_ROT = 0; // (only the Ground School's bake export reads these)

function glowPoints(positions, color, size, parent) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions.flat(), 3));
  const mat = new THREE.PointsMaterial({ color, size, map: GLOW, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const pts = new THREE.Points(geo, mat);
  pts.userData.keep = true;
  pts.userData.size = size;
  GLOWS.push(pts);
  mat.size = size * LIGHT_LEVEL.k;
  (parent || AIRSIDE.root).add(pts);
  return pts;
}
/** every glow sprite set, so the time of day can turn the lamps down (by day they are pin-points) or up (at dusk) */
const GLOWS = [], LIGHT_LEVEL = { k: 0.5 };
function setLightLevel(k) { LIGHT_LEVEL.k = k; for (const p of GLOWS) p.material.size = p.userData.size * k; }
/** the fittings under the glow: elevated edge lights are a small coloured glass dome on a frangible stalk */
function lightFixtures(points, color, parent) {
  if (!points.length) return;
  const stalk = new THREE.CylinderGeometry(0.035, 0.05, 0.32, 6).translate(0, 0.16, 0), dome = new THREE.SphereGeometry(0.075, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.32, 0);
  const sm = new THREE.InstancedMesh(stalk, new THREE.MeshStandardMaterial({ color: 0x8d9095, roughness: 0.6, metalness: 0.4 }), points.length);
  const dm = new THREE.InstancedMesh(dome, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.2 }), points.length);
  const d = new THREE.Object3D();
  points.forEach(([x, , z], i) => { d.position.set(x, 0, z); d.updateMatrix(); sm.setMatrixAt(i, d.matrix); dm.setMatrixAt(i, d.matrix); });
  for (const m of [sm, dm]) { m.computeBoundingSphere(); m.userData.dynamic = true; m.userData.noCast = true; parent.add(m); }
}

/** Merge a freshly built group's meshes by material (keeps meshes flagged userData.keep). */
function bakeGroup(g) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  const buckets = new Map(), done = [];
  g.traverse((o) => {
    if (!o.isMesh || o.userData.keep || Array.isArray(o.material)) return;
    const src = o.geometry.clone();
    for (const k of Object.keys(src.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) src.deleteAttribute(k);
    floatGeometry(src);
    const geo = src.index ? src.toNonIndexed() : src;
    for (const k of Object.keys(geo.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(k)) { geo.deleteAttribute(k); continue; }
      // glTF models arrive quantized (normalized int16 / int8, often interleaved): unpack to floats
      // first, or transforming them would clamp positions to the [-1, 1] range
      const a = geo.attributes[k];
      if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array) || a.normalized) geo.setAttribute(k, floatAttr(a));
    }
    geo.clearGroups();
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const key = o.material.uuid + '|' + Object.keys(geo.attributes).sort().join();
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(geo);
    done.push(o);
  });
  done.forEach((o) => o.removeFromParent());
  for (const { mat, geos } of buckets.values()) g.add(new THREE.Mesh(mergeGeometries(geos), mat));
  return g;
}

function blinker(mesh, period, phase = 0, duty = 0.12) {
  mesh.userData.keep = true;
  AIRSIDE.blinkers.push({ mesh, period, phase, duty });
  return mesh;
}

/** A wall with rectangular openings, as one shape: the wall runs along +x from 0 to len, height h; holes are
 *  [u0, u1, v0, v1] in wall metres. Returned unplaced (the caller positions and turns it). */
function wallShape(len, h, holes, mat) {
  const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, h), new THREE.Vector2(0, h)]);
  for (const [u0, u1, v0, v1] of holes) sh.holes.push(new THREE.Path([new THREE.Vector2(u0, v0), new THREE.Vector2(u0, v1), new THREE.Vector2(u1, v1), new THREE.Vector2(u1, v0)]));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
/** a wall along x (constant z) from xa to xb, facing +z or -z; holes in world x/y: [xa, xb, y0, y1] */
function wallAlongX(xa, xb, z, h, facing, holes, mat) {
  const flip = facing === '-z';
  const m = wallShape(xb - xa, h, holes.map(([a, b2, y0, y1]) => (flip ? [xb - b2, xb - a, y0, y1] : [a - xa, b2 - xa, y0, y1])), mat);
  m.position.set(flip ? xb : xa, 0, z);
  if (flip) m.rotation.y = Math.PI;
  return m;
}
/** a wall along z (constant x) from za down to zb (za > zb), facing +x or -x; holes in world z/y: [z, z, y0, y1] */
function wallAlongZ(x, za, zb, h, facing, holes, mat) {
  const px = facing === '+x';
  const m = wallShape(za - zb, h, holes.map(([A, B, y0, y1]) => { const hi = Math.max(A, B), lo = Math.min(A, B); return px ? [za - hi, za - lo, y0, y1] : [lo - zb, hi - zb, y0, y1]; }), mat);
  m.position.set(x, 0, px ? za : zb);
  m.rotation.y = px ? Math.PI / 2 : -Math.PI / 2;
  return m;
}
/** a hinged room door: frame, a leaf with the room's name, a plaque; the leaf is pickable and opens like A and B.
 *  At (x, z) in the current parent's space, in a wall facing `facing` (the side you approach from). */
function roomDoor(id, name, x, z, facing, code = '1') {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.rotation.y = { '+z': 0, '-z': Math.PI, '+x': Math.PI / 2, '-x': -Math.PI / 2 }[facing];
  scene.add(g);
  const dw = DOOR_W, dh = DOOR_H;
  box(dw + 0.16, 0.08, 0.1, M.frameBlack, 0, dh + 0.04, 0.05, g);
  for (const s2 of [-1, 1]) box(0.08, dh + 0.08, 0.1, M.frameBlack, s2 * (dw / 2 + 0.04), (dh + 0.08) / 2, 0.05, g);
  const pivot = new THREE.Group(); pivot.position.set(dw / 2, 0, 0.05); pivot.userData.dynamic = true; g.add(pivot);
  const leafMat = new THREE.MeshStandardMaterial({ map: T.door(code, name), roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0 });
  leafMat.emissiveMap = leafMat.map;
  const leaf = box(dw - 0.01, dh - 0.01, 0.045, leafMat, -dw / 2, dh / 2, 0, pivot);
  leaf.material = [M.claddingDeep, M.claddingDeep, M.claddingDeep, M.claddingDeep, leafMat, M.claddingDeep];
  leaf.userData.room = id;
  for (const face of [1, -1]) box(0.16, 0.022, 0.022, M.metal, -dw + 0.33, 1.02, face * 0.065, pivot);
  box(1.1, 0.236, 0.02, M.frameBlack, 0, 2.62, 0.03, g);
  panel(1.08, 1.08 * (220 / 1024), new THREE.MeshStandardMaterial({ map: T.plaque(code, name), roughness: 0.85 }), 0, 2.62, 0.041, '+z', g);
  DOORS[id] ??= { pivot, leaf, leafMat, sign: 1, open: 0, hover: 0 };
  return g;
}

/* The lift: a shaft behind the lobby's right wall, up through the first floor; the car (dynamic) rides with the
   camera on the way upstairs, its two door leaves slide open at either floor (main.js drives LIFT_RIG). */
// main.js drives it through LIFT_RIG.state: { y (car height above the ground floor), openG, openF (landing doors at
// either floor, 0..1) }; the car's own doors open with whichever landing it stands at
// state: the car's height, each landing's doors (0 shut .. 1 open), each landing's call button lit (0..1), and the
// ride's progress for the arrow's blink (main.js tweens it during a visit)
const LIFT_RIG = { car: null, carLeaves: [], land: { G: [], F: [], 2: [], 3: [] }, state: { y: 0, openG: 0, openF: 0, open2: 0, open3: 0, callG: 0, callF: 0, call2: 0, call3: 0, blink: 0 }, setFloor: () => {}, calls: {} };
function buildLift() {
  const { x, z, w, d, door, dh } = LIFT, top = STOREY * (FLOORS - 1) + FF.h;
  const xw = LOBBY.x1, xb = x + w / 2 + 0.1;
  const steel = new THREE.MeshStandardMaterial({ color: 0xd3d6db, roughness: 0.28, metalness: 0.8 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x6e737a, roughness: 0.35, metalness: 0.85 });
  // the shaft's lining (seen past the car while the doors are open)
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.95 });
  panel(d + 0.2, top, shaftMat, xb, top / 2, z, '-x');
  panel(xb - xw, top, shaftMat, (xw + xb) / 2, top / 2, z + d / 2 + 0.1, '-z');
  panel(xb - xw, top, shaftMat, (xw + xb) / 2, top / 2, z - d / 2 - 0.1, '+z');
  // the floor display: one canvas, shown above both landings and inside the car
  const ic = document.createElement('canvas'); ic.width = 256; ic.height = 96;
  const ig = ic.getContext('2d'), indTex = new THREE.CanvasTexture(ic); indTex.colorSpace = THREE.SRGBColorSpace; indTex.userData.live = true;
  let shown = '';
  LIFT_RIG.setFloor = (label, dir) => {
    const key = label + dir; if (key === shown) return; shown = key;
    ig.fillStyle = '#07080b'; ig.fillRect(0, 0, 256, 96);
    ig.fillStyle = '#4cc3f2'; ig.font = FONT(700, 64, 'monospace'); ig.textAlign = 'center'; ig.textBaseline = 'middle';
    ig.fillText(label, 150, 52);
    if (dir) { ig.font = FONT(700, 54, 'monospace'); ig.fillText(dir > 0 ? '▲' : '▼', 70, 50); }
    indTex.needsUpdate = true;
  };
  LIFT_RIG.setFloor('G', 0);
  const indMat = new THREE.MeshStandardMaterial({ map: indTex, emissive: 0xffffff, emissiveMap: indTex, emissiveIntensity: 0.9, roughness: 0.3 });
  // at each floor: a steel frame, the display, a call button, and two landing-door leaves that slide apart
  for (const [k, key] of FLOOR_KEYS.entries()) {
    const y0 = STOREY * k;
    box(0.12, 0.1, door + 0.24, steel, xw - 0.05, y0 + dh + 0.05, z);
    for (const s2 of [-1, 1]) box(0.12, dh + 0.1, 0.1, steel, xw - 0.05, y0 + (dh + 0.1) / 2, z + s2 * (door / 2 + 0.05));
    panel(0.42, 0.16, indMat, xw - 0.04, y0 + dh + 0.32, z, '-x', scene, { cast: false, receive: false });
    box(0.03, 0.22, 0.1, steel, xw - 0.03, y0 + 1.15, z + door / 2 + 0.38);
    // (the call buttons light when pressed: their own material, driven by state.callG / callF in updateLift)
    const callMat = new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.3, metalness: 0.6, emissive: 0x29c4ff, emissiveIntensity: 0 });
    LIFT_RIG.calls[key] = callMat;
    const btn = cyl(0.02, 0.02, 0.012, callMat, xw - 0.05, y0 + 1.19, z + door / 2 + 0.38, scene, 16); btn.rotation.z = Math.PI / 2; btn.userData.dynamic = true;
    const btn2 = cyl(0.02, 0.02, 0.012, callMat, xw - 0.05, y0 + 1.11, z + door / 2 + 0.38, scene, 16); btn2.rotation.z = Math.PI / 2; btn2.userData.dynamic = true;
    for (const s2 of [-1, 1]) {
      const leaf = box(0.035, dh, door / 2 + 0.02, steel, xw + 0.035, y0 + dh / 2, z + s2 * door / 4, scene);
      leaf.userData.dynamic = true; leaf.userData.closedZ = z + s2 * door / 4; leaf.userData.s = s2;
      box(0.002, dh - 0.1, 0.004, steelDark, -0.019, 0, -s2 * (door / 4 - 0.01), leaf, { cast: false });   // the meeting edge
      LIFT_RIG.land[key].push(leaf);
    }
  }
  // the car: brushed-steel panelled walls, a mirror on the back wall over a handrail, a stone floor, downlights,
  // the button panel and its own display beside the doors
  const car = new THREE.Group(); car.userData.dynamic = true; scene.add(car); LIFT_RIG.car = car;
  const cw = w - 0.1, cd = d - 0.1, ch = 2.45, cx = x;
  const mirror = new THREE.MeshStandardMaterial({ color: 0xdfe4e8, roughness: 0.03, metalness: 1 });
  // (inside the car: a speckled dark granite floor, a luminous ceiling in a steel frame, brushed-steel walls with a dark
  //  kick plate; no live light in here, so the ceiling glows and the steel reflects the lobby (the room probes))
  const granite = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#34373c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 40 + rand() * 90; g.fillStyle = `rgba(${v},${v},${v + 6},${0.25 + rand() * 0.5})`; g.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2); }
  });
  const stone = new THREE.MeshStandardMaterial({ map: granite, roughness: 0.22, metalness: 0.05 });
  panel(cw, cd, stone, cx, 0.02, z, 'up', car);
  panel(cw, cd, steelDark, cx, ch, z, 'down', car);
  const glow = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1de, emissiveIntensity: 1.6, roughness: 0.9 });
  panel(cw - 0.24, cd - 0.24, glow, cx, ch - 0.004, z, 'down', car, { cast: false, receive: false });
  for (const sz of [1, -1]) box(cw - 0.06, 0.012, 0.03, steel, cx, ch - 0.01, z + sz * (cd / 2 - 0.12), car, { cast: false });
  for (const sx of [1, -1]) box(0.03, 0.012, cd - 0.24, steel, cx + sx * (cw / 2 - 0.12), ch - 0.01, z, car, { cast: false });
  // kick plates
  for (const sz of [1, -1]) box(cw - 0.02, 0.16, 0.006, steelDark, cx, 0.1, z + sz * (cd / 2 - 0.004), car, { cast: false });
  box(0.006, 0.16, cd - 0.02, steelDark, cx + cw / 2 - 0.004, 0.1, z, car, { cast: false });
  panel(cd, ch, steel, cx + cw / 2, ch / 2, z, '-x', car);
  panel(cd - 0.3, 1.25, mirror, cx + cw / 2 - 0.005, 1.6, z, '-x', car, { cast: false, receive: false });
  for (const sz of [1, -1]) {
    panel(cw, ch, steel, cx, ch / 2, z + sz * cd / 2, sz > 0 ? '-z' : '+z', car);
    for (const k of [-1, 0, 1]) box(cw / 3 - 0.02, 0.004, 0.004, steelDark, cx + k * cw / 3, 1.2, z + sz * (cd / 2 - 0.003), car, { cast: false });   // panel joints
    box(0.04, 0.04, cw - 0.2, steelDark, cx, 0.95, z + sz * (cd / 2 - 0.05), car).rotation.y = Math.PI / 2;      // handrails
  }
  box(0.04, 0.04, cd - 0.2, steelDark, cx + cw / 2 - 0.06, 0.95, z, car);
  for (const s2 of [-1, 1]) panel((cd - door) / 2, ch, steel, cx - cw / 2, ch / 2, z + s2 * (door / 2 + (cd - door) / 4), '+x', car);
  panel(door, ch - dh, steel, cx - cw / 2, (ch + dh) / 2, z, '+x', car);
  // button panel on the front wall, inside, with its display
  box(0.02, 0.5, 0.16, steelDark, cx - cw / 2 + 0.02, 1.25, z + door / 2 + 0.14, car);
  for (const by of [1.15, 1.27, 1.39]) cyl(0.018, 0.018, 0.01, by === 1.39 ? M.cyanLine : M.metal, cx - cw / 2 + 0.034, by, z + door / 2 + 0.14, car, 16).rotation.z = Math.PI / 2;
  panel(0.13, 0.05, indMat, cx - cw / 2 + 0.035, 1.47, z + door / 2 + 0.14, '+x', car, { cast: false, receive: false });
  // the car's two door leaves
  for (const s2 of [-1, 1]) {
    const leaf = box(0.035, dh, door / 2 + 0.02, steel, cx - cw / 2 - 0.035, dh / 2, z + s2 * door / 4, car);
    leaf.userData.closedZ = z + s2 * door / 4; leaf.userData.s = s2;
    LIFT_RIG.carLeaves.push(leaf);
  }
}
/** apply LIFT_RIG.state: the car's height, the landing doors and the car doors (they slide 0.53 m apart), the call
 *  buttons' light and the floor display. The car's doors lead and the landing's follow a moment behind (the car's
 *  door drives the landing's through a coupler), and each leaf eases to a cushioned stop at both ends. */
function updateLift() {
  const st = LIFT_RIG.state, sm = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  if (!LIFT_RIG.car) return;
  LIFT_RIG.car.position.y = st.y;
  const slide = (leaves, k) => { for (const l of leaves) l.position.z = l.userData.closedZ + l.userData.s * 0.53 * sm(clamp01(k)); };
  const car = Math.max(...FLOOR_KEYS.map((k) => st['open' + k])), lag = (k) => clamp01((k - 0.06) / 0.94);
  slide(LIFT_RIG.carLeaves, car);
  for (const k of FLOOR_KEYS) {
    slide(LIFT_RIG.land[k], lag(st['open' + k]));
    if (LIFT_RIG.calls[k]) LIFT_RIG.calls[k].emissiveIntensity = 1.8 * st['call' + k];
  }
  const near = Math.round(st.y / STOREY), mid = Math.abs(st.y - near * STOREY) > 0.05;
  // the floor changes on the display as the car passes the half-way point; the arrow blinks while it moves
  const arrow = mid ? ((Math.floor(st.blink * 9) % 2 === 0) ? (LIFT_RIG.dir || 1) : 0) : 0;
  LIFT_RIG.setFloor(['G', '1', '2', '3'][Math.max(0, Math.min(FLOORS - 1, near))], arrow);
  LIFT_RIG.dir = st.y > (LIFT_RIG.lastY ?? 0) + 1e-4 ? 1 : st.y < (LIFT_RIG.lastY ?? 0) - 1e-4 ? -1 : LIFT_RIG.dir; LIFT_RIG.lastY = st.y;
}

/* The first floor, built in its own group at y = LIFT.ff (every helper adds to `scene`, so it is swapped in here) */
function buildFirstFloor() {
  const outer = scene, ff = new THREE.Group(); ff.position.y = LIFT.ff; ff.name = 'first-floor'; outer.add(ff);
  scene = ff;
  try { firstFloorShell(); dgcaRoom(); studyRoom(); landingHall(); if (FLOORS > 2) learningCentre(); } finally { scene = outer; }
}
function firstFloorShell() {
  const { h, x0, x1, front, back, mid, studyBack, hallBack, liftWall } = FF, R = RT;
  const wall = new THREE.MeshStandardMaterial({ color: 0xebe8e2, roughness: 0.92, side: THREE.DoubleSide });
  const carpet = new THREE.MeshStandardMaterial({ map: repeatOf(R.carpet, 12, 20), roughness: 1 }); CARPET.push(carpet);
  const planks = new THREE.MeshStandardMaterial({ map: repeatOf(R.planks, 6.5, 4.5), roughness: 0.85 });
  const tiles = M.floor.clone(); tiles.map = repeatOf(M.floor.map, (liftWall - mid) / 2.4, (studyBack - hallBack) / 2.4);
  // floors and ceilings: DGCA (left), study (front right), hall
  const rect = (xa, xb, za, zb, mat, y, face) => panel(xb - xa, za - zb, mat, (xa + xb) / 2, y, (za + zb) / 2, face);
  rect(x0, mid, front, back, carpet, 0.005, 'up'); rect(mid, x1, front, studyBack, planks, 0.005, 'up'); rect(mid, liftWall, studyBack, hallBack, tiles, 0.005, 'up');
  for (const [xa, xb, za, zb] of [[x0, mid, front, back], [mid, x1, front, studyBack], [mid, liftWall, studyBack, hallBack]]) rect(xa, xb, za, zb, M.ceiling, h, 'down');
  // the facade wall from inside, open where the ribbon windows are (x 4.4..13.4 each side, y 5.0..8.2 world)
  const win = [[-13.4, -4.4, 0.6, 3.8], [4.4, 13.4, 0.6, 3.8]];
  wallAlongX(x0, x1, front, h, '-z', win, wall);
  for (const [a, b2] of win) {            // window boards and the heads
    box(b2 - a, 0.04, 0.3, M.deskWhite, (a + b2) / 2, 0.6, front - 0.15);
    for (let k = 0; k <= 6; k++) box(0.06, 3.2, 0.08, M.mullion, a + (b2 - a) * k / 6, 2.2, front + 0.02);
  }
  // the other outside walls
  wallAlongZ(x0, front, back, h, '+x', [], wall);
  wallAlongZ(x1, front, studyBack, h, '-x', [], wall);
  wallAlongX(x0, mid, back, h, '+z', [], wall);
  // partitions: DGCA | hall and study (door at z -12.6); study | hall (door at x 3.5); hall back; the lift wall
  wallAlongZ(mid, front, back, h, '+x', [[-12.05, -13.15, 0, DOOR_H]], wall);
  wallAlongX(mid, x1, studyBack, h, '-z', [[2.95, 4.05, 0, DOOR_H]], wall);
  wallAlongX(mid, liftWall, hallBack, h, '+z', FLOORS > 2 ? [[LC.door - DOOR_W / 2, LC.door + DOOR_W / 2, 0, DOOR_H]] : [], wall);
  wallAlongZ(liftWall, studyBack, hallBack, h, '-x', [[LIFT.z + LIFT.door / 2, LIFT.z - LIFT.door / 2, 0, LIFT.dh]], wall);
  // skirting along the rooms
  for (const [xa, xb, z] of [[x0, mid, back], [mid, x1, studyBack], [mid, liftWall, hallBack]]) box(xb - xa, 0.09, 0.015, M.skirting, (xa + xb) / 2, 0.045, z + (z === back ? 0.02 : -0.02));
  // doors
  roomDoor('D', 'DGCA Online Classes', mid, -12.6, '+x');
  roomDoor('S', 'Self-study & Mentorship', 3.5, studyBack, '-z');
  // ceiling light panels
  for (let x = -11.5; x <= -3; x += 4) for (let z = -2.5; z >= -20; z -= 4.2) { box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008, z, scene, { cast: false, receive: false }); box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, z, scene, { cast: false, receive: false }); }
  for (let x = 1; x <= 12; x += 3.6) for (const z of [-3, -7.5]) { box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008, z, scene, { cast: false, receive: false }); box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, z, scene, { cast: false, receive: false }); }
  for (const x of [1.5, 5.5]) box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, -12.6, scene, { cast: false, receive: false });
  // fill lights (retired once the interior is baked)
  for (const [x, z, k] of [[-7.5, -6, 22], [-7.5, -18.5, 14], [6, -5, 22], [3.5, -12.6, 8]]) { const p2 = new THREE.PointLight(0xfff0dc, k, 16, 1.4); p2.position.set(x, h - 0.4, z); scene.add(p2); }
}
function dgcaRoom() {
  const R = RT, { x0, mid, back, h } = FF, wallX = x0 + 0.02;
  // the class display on the side wall: the path to the right seat, running live; the cadet selection board; the schedule
  const bezel = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.28, metalness: 0.35 });
  rbox(0.07, 1.8, 3.5, 0.025, bezel, wallX + 0.04, 1.85, -7.0);
  const slide = screenTex(R.slideA, slideAnim, 'D');
  panel(3.42, 1.71, new THREE.MeshStandardMaterial({ map: slide, emissive: 0xffffff, emissiveMap: slide, emissiveIntensity: 0.85, roughness: 0.32 }), wallX + 0.08, 1.85, -7.0, '+x');
  panel(3.42, 1.71, screenSheen(), wallX + 0.085, 1.85, -7.0, '+x', scene, { cast: false, receive: false });
  box(0.04, 1.08, 2.62, M.frameBlack, wallX + 0.02, 1.75, -11.6);
  panel(2.56, 1.02, new THREE.MeshStandardMaterial({ map: R.stages, roughness: 0.85 }), wallX + 0.045, 1.75, -11.6, '+x');
  box(0.04, 1.26, 1.06, M.frameBlack, wallX + 0.02, 1.75, -2.6);
  panel(1.0, 1.2, new THREE.MeshStandardMaterial({ map: R.schedule, roughness: 0.85 }), wallX + 0.045, 1.75, -2.6, '+x');
  // desks in three rows facing the display, a laptop and a headset at each
  if (PROPS.prop_class_desk) {
    // the supplied units (a desk with its chair): the student sits on the +x side, facing the display at -x
    for (const dx of [-10.6, -8.4, -6.2]) for (const dz of [-3.75, -5.05, -6.35, -7.65, -8.95, -10.25]) {
      const u = prop('prop_class_desk', dx, 0, dz, Math.PI / 2 + (rand() - 0.5) * 0.04, { x: 1.15, y: 0.86, z: 1.2 });
      const lx = dx - 0.28;
      prop('prop_laptop', lx, topOf(u, lx, dz, 0.76), dz, Math.PI, { z: 0.33 });
      if (rand() > 0.35) prop('prop_headset', lx + 0.05, topOf(u, lx + 0.05, dz + 0.36, 0.76), dz + 0.36, rand() * 6.28, { x: 0.19 });
    }
  } else for (const dx of [-10.6, -8.4, -6.2]) for (const dz of [-4.4, -6.9, -9.4]) {
    box(0.6, 0.035, 1.3, M.deskWhite, dx, 0.74, dz);
    for (const sz of [-1, 1]) box(0.5, 0.72, 0.04, M.metalDark, dx, 0.36, dz + sz * 0.6);
    for (const oz of [-0.32, 0.32]) {
      // the laptop opens toward the student (who sits on the +x side, facing the display at -x)
      box(0.22, 0.012, 0.3, M.metal, dx + 0.02, 0.763, dz + oz);
      const lid = box(0.012, 0.2, 0.3, M.metal, dx - 0.12, 0.86, dz + oz); lid.rotation.z = 0.3;
      box(0.002, 0.18, 0.28, M.screen, dx - 0.112, 0.86, dz + oz, scene, { cast: false }).rotation.z = 0.3;
      const c = studentChair(dx + 0.5, dz + oz); if (c) { c.rotation.y = -Math.PI / 2 + (rand() - 0.5) * 0.3; }
      if (rand() > 0.4) cyl(0.07, 0.07, 0.05, M.metalDark, dx - 0.2, 0.775, dz + oz + 0.12, scene, 16);  // a headset
    }
  }
  // the live-class studio behind a glass wall: backdrop screen, the instructor's desk, a camera and two softboxes
  const zg = -15.0;
  for (let x = x0 + 0.2; x < mid - 0.2; x += 1.5) box(0.05, h, 0.05, M.mullion, x, h / 2, zg);
  panel(mid - x0, h, M.glass, (x0 + mid) / 2, h / 2, zg, '+z', scene, { cast: false, receive: false });
  box(mid - x0, 0.06, 0.08, M.mullion, (x0 + mid) / 2, 2.3, zg);
  const onAir = canvasTex(256, 96, (g, W, H) => { g.fillStyle = '#1a0606'; g.fillRect(0, 0, W, H); g.fillStyle = '#ff3b30'; g.font = FONT(800, 56); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ON AIR', W / 2, H / 2 + 3); });
  box(0.7, 0.28, 0.08, M.frameBlack, -7.5, 2.75, zg + 0.06);
  panel(0.64, 0.24, new THREE.MeshStandardMaterial({ map: onAir, emissive: 0xffffff, emissiveMap: onAir, emissiveIntensity: 1.4 }), -7.5, 2.75, zg + 0.105, '+z', scene, { cast: false, receive: false });
  rbox(4.9, 2.0, 0.07, 0.025, bezel, -7.5, 1.9, back + 0.06);
  panel(4.8, 1.875, new THREE.MeshStandardMaterial({ map: R.studio, emissive: 0xffffff, emissiveMap: R.studio, emissiveIntensity: 0.8, roughness: 0.3 }), -7.5, 1.9, back + 0.1, '+z');
  box(1.9, 0.05, 0.8, M.wood, -7.5, 0.75, -20.0);
  box(1.8, 0.6, 0.03, M.woodDark, -7.5, 0.43, -19.62);
  for (const sx of [-1, 1]) box(0.05, 0.73, 0.76, M.wood, -7.5 + sx * 0.9, 0.365, -20.0);
  const ic = officeChair(); ic.position.set(-7.5, 0, -20.85);
  const mon = new THREE.Group(); mon.position.set(-6.9, 0.775, -19.75); mon.rotation.y = Math.PI; scene.add(mon);
  box(0.035, 0.26, 0.02, M.metalDark, 0, 0.14, 0, mon); box(0.54, 0.32, 0.025, M.metalDark, 0, 0.38, 0, mon); box(0.51, 0.29, 0.002, M.screen, 0, 0.38, 0.014, mon, { cast: false });
  cyl(0.02, 0.02, 0.4, M.metalDark, -8.1, 0.97, -19.9, scene, 8).rotation.z = 0.5;           // microphone arm
  cyl(0.035, 0.035, 0.12, M.metalDark, -8.0, 1.17, -20.15, scene, 12).rotation.x = 1.2;
  // the camera on its tripod, facing the desk
  for (let k = 0; k < 3; k++) { const a = k * 2.1; const leg = cyl(0.012, 0.012, 1.45, M.metalDark, -7.5 + Math.cos(a) * 0.18, 0.7, -16.8 + Math.sin(a) * 0.18, scene, 6); leg.rotation.set(Math.sin(a) * 0.15, 0, -Math.cos(a) * 0.15); }
  box(0.18, 0.14, 0.3, M.metalDark, -7.5, 1.48, -16.85);
  cyl(0.05, 0.05, 0.12, M.frameBlack, -7.5, 1.48, -17.05, scene, 16).rotation.x = Math.PI / 2;
  // softboxes either side
  for (const sx of [-1, 1]) {
    const x = -7.5 + sx * 2.1;
    cyl(0.015, 0.015, 1.7, M.metalDark, x, 0.85, -17.6, scene, 6);
    const sb = box(0.7, 0.7, 0.3, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e8, emissiveIntensity: 1.2 }), x, 1.9, -17.6, scene, { cast: false });
    sb.rotation.y = sx * 0.5;
  }
  plant(x0 + 0.6, -0.9, { height: 1.6, spread: 0.5, leaves: 80, light: true });
  plant(mid - 0.6, -14.4, { height: 1.4, spread: 0.45, leaves: 70 });
  prop('sand_water_cooler', mid - 0.3, 0, -1.2, -Math.PI / 2, { y: 1.2 });
  prop('sand_coatstand', mid - 0.45, 0, -11.2, 0, { y: 1.8 });
}
function studyRoom() {
  const R = RT, { mid, x1, front, studyBack } = FF;
  // carrels along the windows: one long counter, dividers every 1.3 m, a lamp and a chair at each, facing out
  const zc = front - 0.6;
  box(x1 - mid - 0.6, 0.04, 0.6, M.wood, (mid + x1) / 2, 0.74, zc);
  for (let x = mid + 0.4; x <= x1 - 0.3; x += 1.3) box(0.03, 0.45, 0.6, M.fabricAccent, x, 0.98, zc);
  for (let x = mid + 1.05; x < x1 - 0.5; x += 1.3) {
    const c = studentChair(x, zc - 0.6); if (c) c.rotation.y = (rand() - 0.5) * 0.3;
    box(0.22, 0.012, 0.3, M.paper, x + 0.1, 0.765, zc + 0.05).rotation.y = (rand() - 0.5) * 0.5;
    if (rand() > 0.5) box(0.25, 0.04, 0.32, M.books[(rand() * 8) | 0], x - 0.25, 0.78, zc + 0.08);
    cyl(0.05, 0.06, 0.02, M.metalDark, x + 0.45, 0.77, zc + 0.15, scene, 12);
    const lampArm = cyl(0.008, 0.008, 0.4, M.metalDark, x + 0.42, 0.96, zc + 0.1, scene, 6); lampArm.rotation.x = -0.3;
    cyl(0.025, 0.06, 0.08, M.lightWarm, x + 0.4, 1.15, zc + 0.02, scene, 16, { cast: false });
  }
  // an island of carrels back to back
  for (const [zd, face] of [[-4.0, -1], [-4.62, 1]]) {
    box(8.0, 0.04, 0.6, M.wood, 3.7, 0.74, zd);
    for (let k = 0; k <= 6; k++) box(0.03, 0.45, 0.6, M.fabricAccent, -0.3 + k * (8 / 6), 0.98, zd);
    for (let k = 0; k < 6; k++) { const c = studentChair(0.37 + k * (8 / 6), zd - face * 0.6); if (c) c.rotation.y = (face < 0 ? Math.PI : 0) + (rand() - 0.5) * 0.3; }
  }
  box(8.0, 0.5, 0.03, M.fabricAccent, 3.7, 0.99, -4.31);
  // the mentorship corner: a rug, a round table and two armchairs, the how-it-works board and the self-study board
  const mx = 11.4, mz = -7.9;
  panel(3.2, 3.0, M.rug, mx, 0.012, mz, 'up');
  cyl(0.5, 0.5, 0.035, M.wood, mx, 0.6, mz, scene, 40);
  cyl(0.04, 0.05, 0.58, M.metalDark, mx, 0.3, mz, scene, 12);
  for (const [dx, dz, r] of [[-0.95, 0.3, Math.PI / 2 + 0.3], [0.95, -0.3, -Math.PI / 2 + 0.3]]) { const a = sofa(0.82, { seats: 1 }); a.position.set(mx + dx, 0, mz + dz); a.rotation.y = r; }
  box(0.04, 1.39, 1.24, M.frameBlack, x1 - 0.03, 1.75, -6.9);
  panel(1.18, 1.33, new THREE.MeshStandardMaterial({ map: R.howto, roughness: 0.85 }), x1 - 0.055, 1.75, -6.9, '-x');
  box(0.04, 1.39, 1.24, M.frameBlack, x1 - 0.03, 1.75, -8.9);
  panel(1.18, 1.33, new THREE.MeshStandardMaterial({ map: R.quiet, roughness: 0.85 }), x1 - 0.055, 1.75, -8.9, '-x');
  bookshelf(x1, -3.4, -1, { bw: 2.2, bh: 2.0 });
  // a wall display above the corner: self-study and mentorship at a glance
  rbox(2.3, 1.34, 0.07, 0.025, new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.28, metalness: 0.35 }), mx, 1.75, studyBack + 0.05);
  panel(2.2, 1.24, new THREE.MeshStandardMaterial({ map: R.studyScreen, emissive: 0xffffff, emissiveMap: R.studyScreen, emissiveIntensity: 0.8, roughness: 0.3 }), mx, 1.75, studyBack + 0.09, '+z');
  pendant(mx, mz, 2.6);
  prop('sand_floor_lamp', mx - 1.3, 0, mz - 1.15, 0, { y: 1.6 });
  plant(mid + 0.5, studyBack + 0.6, { height: 1.5, spread: 0.45, leaves: 70, light: true });
  plant(x1 - 0.5, studyBack + 0.6, { height: 1.6, spread: 0.5, leaves: 80 });
}
function landingHall() {
  const { mid, liftWall, hallBack, studyBack } = FF;
  // a directory on the back wall, a bench, a plant
  const dir = canvasTex(1400, 500, (g, w, h) => {
    g.fillStyle = '#0e1840'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 30, "'JetBrains Mono', monospace"); g.letterSpacing = '8px'; g.fillText('FIRST FLOOR', 60, 80); g.letterSpacing = '0px';
    g.fillStyle = '#f2f4f8'; g.font = FONT(600, FLOORS > 2 ? 56 : 70);
    if (FLOORS > 2) { g.fillText('←  DGCA Classrooms  F1-01 · F1-02', 60, 170); g.fillText('↑  Self-study & Mentorship  F1-05 · F1-06', 60, 260, w - 120); g.fillText('↙  Learning Centre  F1-03 – F1-12', 60, 350); }
    else { g.fillText('←  DGCA Online Classes', 60, 220); g.fillText('↑  Self-study & Mentorship', 60, 350); }
    g.fillStyle = 'rgba(242,244,248,0.6)'; g.font = FONT(500, 40); g.fillText('Lift →  Ground floor: reception, founder’s office, team office, airside', 60, 450, w - 120);
    g.fillStyle = '#00a2e5'; g.fillRect(0, h - 10, w, 10);
  });
  box(3.2, 1.2, 0.04, M.frameBlack, (mid + liftWall) / 2, 1.75, hallBack + 0.03);
  panel(3.1, 3.1 * 500 / 1400, new THREE.MeshStandardMaterial({ map: dir, emissive: 0xffffff, emissiveMap: dir, emissiveIntensity: 0.3, roughness: 0.8 }), (mid + liftWall) / 2, 1.75, hallBack + 0.055, '+z');
  if (FURN.bench) placeFurn('bench', 2.0, 0, hallBack + 0.5); else box(1.6, 0.45, 0.42, M.wood, 2.0, 0.225, hallBack + 0.5);
  plant(liftWall - 0.5, studyBack - 0.6, { height: 1.4, spread: 0.45, leaves: 70, light: true });

  // (added 3 Dec) the hall as a landing you'd wait in, matching the reception downstairs: the navy feature wall
  // behind the directory with oak slats and the logo, a runner from the lift to the classroom door, a linear light
  // along it, beam seats under a framed chart, a water dispenser by the lift, a plant by the classroom. These came
  // after the lightmap bake, so they live in their own dynamic group (lit live; the bake's matching leaves them be).
  const g = new THREE.Group(); g.userData.dynamic = true; g.name = 'landing-hall'; scene.add(g);
  const { h } = FF, cx = (mid + liftWall) / 2, lz = LIFT.z;
  panel(4.6, h, M.featureWall, cx, h / 2, hallBack + 0.012, '+z', g);
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) box(0.04, h, 0.05, M.wood, cx + side * (2.36 + i * 0.1), h / 2, hallBack + 0.03, g);
  const logo = panel(2.0, 2.0 * (473 / 1564), M.logo.clone(), cx, 3.0, hallBack + 0.03, '+z', g, { cast: false, receive: false });
  logo.material.emissiveIntensity = 0.5;
  // the runner: navy, a cyan line inset along each edge
  const rug = canvasTex(1024, 160, (c, w, hh) => {
    c.fillStyle = '#18234f'; c.fillRect(0, 0, w, hh);
    c.strokeStyle = '#2b9fd0'; c.lineWidth = 5; c.strokeRect(14, 14, w - 28, hh - 28);
    c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 1;
    for (let x = 0; x < w; x += 3) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, hh); c.stroke(); }
  });
  box(liftWall - mid - 1.0, 0.012, 1.5, new THREE.MeshStandardMaterial({ map: rug, roughness: 1 }), cx - 0.2, 0.011, lz, g, { cast: false });
  // the linear light over the runner
  box(6.6, 0.04, 0.16, M.mullion, cx, h - 0.02, lz, g, { cast: false, receive: false });
  box(6.5, 0.012, 0.1, M.lightPanel, cx, h - 0.046, lz, g, { cast: false, receive: false });
  // beam seats against the study's wall, under a framed chart; a water dispenser by the lift; a plant by the class
  prop('sand_waiting_seats', 0.75, 0, studyBack - 0.4, Math.PI, { x: 1.9 }, g);
  box(1.5, 1.08, 0.04, M.frameBlack, 0.75, 1.75, studyBack - 0.03, g);
  panel(1.43, 1.0, new THREE.MeshStandardMaterial({ map: RT.chart, roughness: 0.7 }), 0.75, 1.75, studyBack - 0.055, '-z', g);
  prop('sand_water_cooler', liftWall - 0.35, 0, hallBack + 0.38, 0, { y: 1.2 }, g);
  prop('sand_snake_plant', mid + 0.4, 0, hallBack + 0.4, 0, { y: 0.9 }, g);
}

/* Door C: glass double door in the middle of the back wall */
function buildDoorC() {
  const zw = LOBBY.z1, dh = 2.42, hw = 0.62;
  box(2 * hw + 0.16, 0.08, 0.12, M.frameBlack, 0, dh + 0.04, zw + 0.05);
  for (const s of [-1, 1]) {
    box(0.08, dh + 0.08, 0.12, M.frameBlack, s * (hw + 0.04), (dh + 0.08) / 2, zw + 0.05);
    box(0.03, dh, 0.24, M.frameBlack, s * (hw + 0.005), dh / 2, zw - 0.1, scene, { cast: false });
  }
  box(2 * hw + 0.04, 0.03, 0.24, M.frameBlack, 0, dh + 0.005, zw - 0.1, scene, { cast: false });
  const frost = (txt) => canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = 'rgba(236,240,244,0.92)'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#00a2e5'; g.fillRect(0, h - 10, w, 10);
    g.fillStyle = '#111c44'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = txt.length === 1 ? FONT(500, 170, DISPLAY) : FONT(700, 64);
    if (txt.length > 1) g.letterSpacing = '10px';
    g.fillText(txt, w / 2 + (txt.length > 1 ? 5 : 0), h / 2 + 4);
  });
  const bandMat = (txt) => {
    const t = frost(txt);
    return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0, roughness: 0.9, transparent: true });
  };
  const bands = [bandMat('C'), bandMat('AIRSIDE')];
  const pivots = [];
  [-1, 1].forEach((s, i) => {
    const pv = new THREE.Group();
    pv.position.set(s * hw, 0, zw + 0.05);
    pv.userData.dynamic = true;
    scene.add(pv);
    const lw = hw - 0.005, cx = -s * lw / 2;
    panel(lw - 0.08, dh - 0.12, M.glass, cx, dh / 2, 0, '+z', pv, { cast: false, receive: false });
    for (const e of [-1, 1]) box(0.05, dh, 0.05, M.metalDark, cx + e * (lw / 2 - 0.025), dh / 2, 0, pv);
    box(lw, 0.06, 0.05, M.metalDark, cx, 0.03, 0, pv);
    box(lw, 0.06, 0.05, M.metalDark, cx, dh - 0.03, 0, pv);
    const band = panel(lw - 0.1, (lw - 0.1) / 2, bands[i], cx, 1.5, 0.006, '+z', pv, { cast: false, receive: false });
    const back = band.clone(); back.rotation.y = Math.PI; back.position.z = -0.006; pv.add(back);
    for (const f of [1, -1]) cyl(0.014, 0.014, 0.9, M.metal, -s * (lw - 0.1), 1.05, f * 0.06, pv, 10);
    pivots.push(pv);
  });
  const hit = panel(2 * hw, dh, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, dh / 2, zw + 0.12, '+z', scene, { cast: false, receive: false });
  hit.userData.dynamic = true;
  hit.userData.room = 'C';
  // sign above the frame
  box(1.1, 0.236, 0.02, M.frameBlack, 0, 2.72, zw + 0.03);
  panel(1.08, 1.08 * (220 / 1024), new THREE.MeshStandardMaterial({ map: T.plaque('C', 'Airside'), roughness: 0.85 }), 0, 2.72, zw + 0.041, '+z');
  // the hover glow drives both bands
  const leafMat = { set emissiveIntensity(v) { bands.forEach((b) => { b.emissiveIntensity = v; }); } };
  DOORS.C = { pivot: pivots[0], pivot2: pivots[1], leaf: hit, leafMat, sign: 1, open: 0, hover: 0 };
}

/* Corridor from door C to the back of the building, ending in sliding doors */
function buildCorridor() {
  const z0 = LOBBY.z1 - 0.02, z1 = -23.0, h = 2.95, cz = (z0 + z1) / 2, D = z0 - z1;
  const floor = new THREE.MeshStandardMaterial({ map: repeatOf(M.floor.map, 1.6 / 2.4, D / 2.4), roughness: 0.82 });
  panel(1.6, D, floor, 0, 0.004, cz, 'up');
  panel(1.6, D, M.ceiling, 0, h, cz, 'down');
  panel(D, h, M.wall, -0.79, h / 2, cz, '+x');
  panel(D, h, M.wall, 0.79, h / 2, cz, '-x');
  box(0.14, 0.02, D - 0.6, M.lightPanel, 0, h - 0.012, cz, scene, { cast: false, receive: false });
  for (const s of [-1, 1]) box(0.015, 0.09, D, M.skirting, s * 0.78, 0.045, cz);
  // a strip of cyan inlay that carries the taxiway line on toward the airside
  for (let z = z0 - 0.6; z > z1 + 0.6; z -= 1.3) box(0.035, 0.003, 0.8, M.inlay, 0, 0.0055, z - 0.4, scene, { cast: false });
  void cz; // (no separate lamp here: the lobby's lights and the daylight through the doors carry this corridor)
  // sliding exit doors in the back facade
  box(1.7, 0.1, 0.2, M.mullion, 0, 2.98, z1 + 0.05);
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.userData.dynamic = true;
    g.userData.closedX = s * 0.4;
    g.position.set(s * 0.4, 0, z1 + 0.12);
    scene.add(g);
    panel(0.76, 2.86, M.glass, 0, 1.45, 0, '-z', g, { cast: false, receive: false });
    box(0.8, 0.05, 0.04, M.mullion, 0, 0.03, 0, g);
    box(0.8, 0.05, 0.04, M.mullion, 0, 2.88, 0, g);
    for (const e of [-1, 1]) box(0.04, 2.9, 0.04, M.mullion, e * 0.38, 1.45, 0, g);
    AIRSIDE.backLeaves.push(g);
  }
  // canopy and light over the exit, outside
  box(3.2, 0.16, 2.2, M.claddingDeep, 0, 3.12, z1 - 1.1);
  cyl(0.1, 0.1, 0.02, M.lightWarm, 0, 3.03, z1 - 1.2, scene, 20, { cast: false, receive: false });
}
function floatAttr(a) {
  const n = a.itemSize, cnt = a.count, inter = a.isInterleavedBufferAttribute;
  const src = inter ? a.data.array : a.array, stride = inter ? a.data.stride : n, off = inter ? a.offset : 0;
  let scale = 1;
  if (a.normalized) scale = src instanceof Int8Array ? 1 / 127 : src instanceof Uint8Array ? 1 / 255 : src instanceof Int16Array ? 1 / 32767 : src instanceof Uint16Array ? 1 / 65535 : 1;
  const f = new Float32Array(cnt * n);
  for (let i = 0, o = 0; i < cnt; i++) {
    const b = i * stride + off;
    for (let j = 0; j < n; j++, o++) f[o] = Math.max(-1e30, src[b + j] * scale);
  }
  if (a.normalized && (src instanceof Int8Array || src instanceof Int16Array)) for (let i = 0; i < f.length; i++) if (f[i] < -1) f[i] = -1;
  return new THREE.BufferAttribute(f, n);
}
/** a livery that is only paint: its type's model, cloned, with the livery textures (matched by name) swapped in */
function pbrSet(name, maps = ['diff', 'rough', 'nor']) {
  const key = name + maps.join();
  if (!PBR_CACHE.has(key)) {
    PBR_CACHE.set(key, Promise.all(maps.map((k) => texLoader.loadAsync(`tex/${name}_${k}.jpg`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = MAX_ANISO;
      if (k === 'diff') t.colorSpace = THREE.SRGBColorSpace;
      return [k, t];
    }))).then(Object.fromEntries));
  }
  return PBR_CACHE.get(key);
}
/** dress a material in a texture set once its images are in; repeat [x, y] (or the repeat its old map had, times k) */
function dress(mat, name, { repeat, keepRepeatOf, k = 1, color, diff = true, normal = 1, rough } = {}) {
  const rep = repeat || (keepRepeatOf ? [keepRepeatOf.repeat.x * k, keepRepeatOf.repeat.y * k] : [1, 1]);
  pbrSet(name, diff ? ['diff', 'rough', 'nor'] : ['rough', 'nor']).then((set) => {
    const use = (t) => { const c = t.clone(); c.repeat.set(rep[0], rep[1]); return c; };
    if (diff) mat.map = use(set.diff);
    mat.roughnessMap = use(set.rough);
    mat.normalMap = use(set.nor);
    mat.normalScale.set(normal, normal);
    mat.roughness = rough ?? 1;
    if (color !== undefined) mat.color.set(color);
    mat.needsUpdate = true;
  }).catch((e) => console.warn('texture set', name, e));
}

/** Lay the Poly Haven surfaces over the scene's materials (walls, floors, wood, fabric, ground). */
function dressScene() {
  // inside: marble-tile floor, plaster walls, oak veneer, woven upholstery, leather
  // the lobby keeps its large-format porcelain tiles (the marble set is a small mosaic): a light polish instead
  M.floor.roughness = 0.45;
  M.floor.envMapIntensity = 0.8;
  for (const w of [M.wall, M.wallWarm]) dress(w, 'painted_plaster_wall', { repeat: [3, 1.2], diff: false, normal: 0.5, rough: 1 });
  dress(M.wood, 'oak_veneer_01', { repeat: [1, 1], color: 0xffffff, rough: 0.9 });
  dress(M.woodDark, 'oak_veneer_01', { repeat: [1, 1], color: 0x8a7a6e, rough: 0.9 });
  for (const f of [M.fabric, M.fabricLight, M.fabricAccent]) dress(f, 'fabric_pattern_07', { repeat: [3, 3], diff: false, normal: 0.8, rough: 1 });
  dress(M.leather, 'brown_leather', { repeat: [2, 2], diff: false, normal: 0.6, rough: 1 });
  // outside: paving, lawn, asphalt, concrete
  for (const m of PAVED) dress(m, 'rectangular_paving', { keepRepeatOf: m.map, k: 1.2, color: 0xffffff, rough: 1 });
  for (const m of LAWN) dress(m, 'leafy_grass', { keepRepeatOf: m.map, k: 1.3, color: 0x6f7d4c, rough: 1 }); // dark under the blades
  for (const m of ASPHALT) dress(m, 'asphalt_02', { keepRepeatOf: m.map, k: 1.5, rough: 1 });
  // the airfield after Delhi IGI: dusty olive infield, pale concrete apron slabs, rubber-marked runway asphalt
  for (const m of CONCRETE_GROUND) dress(m, 'concrete_pavement', { keepRepeatOf: m.map, k: 0.75, color: 0xeae4d8, rough: 1 });
  for (const m of AIRFIELD) dress(m, 'leafy_grass', { keepRepeatOf: m.map, k: 1, color: 0x7f8d58, rough: 1 }); // the airfield's mown grass
  for (const m of RUNWAY) dress(m, 'aerial_asphalt_01', { keepRepeatOf: m.map, k: 1, color: 0xa29f99, rough: 1 });
  for (const m of RIBBED) dress(m, 'box_profile_metal_sheet', { repeat: m.userData.rep, diff: false, normal: 1.2, rough: 0.75 });
  // inside: acoustic ceiling texture, real carpet pile in room A
  dress(M.ceiling, 'ceiling_interior', { repeat: [5, 5], diff: false, normal: 0.35, rough: 1 });
  for (const m of CARPET) dress(m, 'dirty_carpet', { keepRepeatOf: m.map, k: 1, diff: false, normal: 0.8, rough: 1 });
  dress(M.concrete, 'brushed_concrete', { repeat: [1, 1], color: 0xcfcac2, rough: 1 });
}
// filled while the scene is built: materials that later take a texture set
const PAVED = [], LAWN = [], ASPHALT = [], CONCRETE_GROUND = [], AIRFIELD = [], RUNWAY = [], RIBBED = [], CARPET = [];

// Real furniture: pieces cut from "Residential Furniture" by ATD-London (CC BY 4.0) into models/furniture.glb, and
// "Bookshelf [CC0]" by Crew Froebel (CC BY 4.0) as models/bookshelf.glb. Loaded before the scene is built.
const FURN = {};
/** unpack quantized attributes to plain floats (meshopt files arrive int16 / int8, often interleaved) */
function floatGeometry(geo) {
  for (const k of Object.keys(geo.attributes)) {
    const a = geo.attributes[k];
    if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized) continue;
    geo.setAttribute(k, floatAttr(a));
  }
  return geo;
}
/** which way a seat faces: its backrest is the tallest side; turn it so the back is at -z and it faces +z */
function faceForward(root) {
  const pts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) pts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
  });
  const score = (sel) => { let s = 0, n = 0; for (const v of pts) if (sel(v)) { s += v.y; n++; } return n ? s / n : 0; };
  const sides = [['-z', 0, score((v) => v.z < 0)], ['+z', Math.PI, score((v) => v.z > 0)], ['+x', Math.PI / 2, score((v) => v.x > 0)], ['-x', -Math.PI / 2, score((v) => v.x < 0)]];
  sides.sort((a, b) => b[2] - a[2]);
  return sides[0][1]; // yaw that puts the back at -z
}
async function loadFurniture() {
  const timeout = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), 6000))]).catch(() => null);
  const [f, b] = await Promise.all([timeout(gltfLoader.loadAsync('models/furniture.glb')), timeout(gltfLoader.loadAsync('models/bookshelf.glb'))]);
  const glassy = new THREE.MeshPhysicalMaterial({ color: 0xcfe3ea, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.35, envMapIntensity: 1.2 });
  // the catalogue's materials are plain colours; each piece says what they really are
  const DRESS = {
    sofa3: { fabric: M.fabric, other: M.metalDark, seat: true },
    lounge_chair: { fabric: M.fabricLight, other: M.metalDark, seat: true },
    office_chair: { fabric: M.leather, other: M.leather, seat: true },
    student_chair: { fabric: M.paintNavy, other: M.paintNavy, seat: true },
    bench: { fabric: M.fabric, other: M.metalDark },
    coffee_table: { fabric: M.wood, other: M.metalDark, glass: glassy },
    coffee_table_rect: { fabric: M.wood, other: M.wood },
    side_table: { fabric: M.wood, other: M.wood },
    desk: { fabric: M.wood, other: M.wood },
  };
  if (f) {
    for (const [name, d] of Object.entries(DRESS)) {
      let node = null;
      for (const s of f.scenes) node = node || s.getObjectByName(name);
      if (!node) continue;
      const t = new THREE.Group();
      const c = node.clone();
      c.position.set(0, 0, 0);
      c.rotation.set(0, 0, 0);
      c.scale.set(1, 1, 1);
      t.add(c);
      t.updateMatrixWorld(true);
      c.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry = floatGeometry(o.geometry.clone());
        const nm = o.material.name || '';
        o.material = /Canvas|Linen/.test(nm) ? d.fabric : /R0_G192/.test(nm) ? d.glass || d.other : /R1[5-7]\d_|R120/.test(nm) ? d.other : d.fabric === M.fabric || d.fabric === M.fabricLight ? d.other : d.fabric;
        o.castShadow = o.receiveShadow = true;
      });
      if (d.seat) c.rotation.y = faceForward(t);
      FURN[name] = t;
    }
  }
  if (b) {
    const root = b.scene;
    root.traverse((o) => { if (o.isMesh) { o.geometry = floatGeometry(o.geometry.clone()); o.castShadow = o.receiveShadow = true; } });
    const t = new THREE.Group();
    t.add(root);
    t.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(t), c = box.getCenter(new THREE.Vector3());
    root.position.set(-c.x, -box.min.y, -c.z);
    // the shelf stands 1.15 m tall; at 1.75x it fills a 2 m wall bay. Its shelves face +x in the file.
    const w = new THREE.Group();
    w.add(t);
    w.scale.setScalar(1.75);
    FURN.bookshelf = w;
    FURN.bookshelfSize = box.getSize(new THREE.Vector3()).multiplyScalar(1.75);
  }
}
/* The supplied furniture (models/prop_*.glb, from PROPS_NEEDED.md): each normalised once (footprint centred, base on
   y = 0, as generated: Tripo models face +z), then placed at its real size with prop(). Any that fail to load fall
   back to the code-built pieces. */
const PROPS = {};
const PROP_NAMES = ['prop_exec_desk', 'prop_exec_chair', 'prop_lounge_chair', 'prop_task_chair', 'prop_class_desk', 'prop_laptop', 'prop_headset',
  'sand_monitor', 'sand_keyboard', 'sand_sofa', 'sand_board',
  // (added 3 Dec, Sand3D too: a coaching centre's fittings: waiting-room beam seats, a water dispenser, a coat stand,
  // floor lamps, a shelf of trophies and a globe, potted plants, a photocopier)
  'sand_waiting_seats', 'sand_water_cooler', 'sand_coatstand', 'sand_floor_lamp', 'sand_shelving', 'sand_trophy',
  'sand_snake_plant', 'sand_copier', 'car_scooter',
  // (the display models: the airfield's 737, simplified, painted in the academy's colours (displayJet); its Cessna)
  'display_737', 'c180'];
// The furniture is Sand3D's (Sandflow, CC BY 4.0; models/CREDITS.md): each prop's file, and the turn that makes it
// face +z as the old props did (the classroom desk's seat, the study desk's user side, the monitor's screen were
// sideways in their files)
const PROP_FILES = { prop_exec_desk: 'sand_study_desk', prop_exec_chair: 'sand_office_chair', prop_task_chair: 'sand_office_chair',
  prop_class_desk: 'sand_school_desk', prop_laptop: 'sand_laptop', prop_headset: 'sand_headset', prop_lounge_chair: 'sand_lounge_chair' };
const PROP_TURN = { prop_class_desk: -Math.PI / 2, prop_exec_desk: Math.PI / 2, sand_monitor: Math.PI / 2, sand_board: Math.PI / 2,
  prop_lounge_chair: -Math.PI / 2 };
/** a model of many small pieces (Sand3D's: up to a few dozen meshes) as one mesh per material, in root's frame */
function mergePieces(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), groups = new Map(), meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (meshes.length <= 3) return root;
  for (const m of meshes) {
    const g = floatGeometry(m.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat).push(g.index ? g.toNonIndexed() : g);
  }
  const out = new THREE.Group();
  for (const [mat, geos] of groups) {
    const withUv = geos.every((g) => g.attributes.uv), list = withUv ? geos : geos.map((g) => { g.deleteAttribute('uv'); return g; });
    out.add(new THREE.Mesh(mergeGeometries(list), mat));
  }
  return out;
}
/** The people arrive in a T-pose with no skeleton: bend each arm down at the shoulder in the mesh itself (about
 *  75 degrees, eased in across the armpit so it doesn't crease), so they stand with their arms at their sides. */
function armsDown(root, angle = 1.32) {
  root.updateMatrixWorld(true);
  const meshes = []; root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const out = new THREE.Group();
  for (const o of meshes) { const g = floatGeometry(o.geometry.clone()); g.applyMatrix4(o.matrixWorld); out.add(new THREE.Mesh(g, o.material)); }
  const box = new THREE.Box3().setFromObject(out), H = box.max.y - box.min.y, cx = (box.min.x + box.max.x) / 2;
  const sh = 0.115 * H, ySh = box.min.y + 0.815 * H, blend = 0.07 * H;
  for (const m of out.children) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const rx = p.getX(i) - cx, ax = Math.abs(rx);
      if (ax <= sh) continue;
      const t = Math.min(1, (ax - sh) / blend), k = t * t * (3 - 2 * t), a = angle * k, sgn = Math.sign(rx);
      const dx = rx - sgn * sh, dy = p.getY(i) - ySh, c = Math.cos(a), s2 = Math.sin(a);
      // the right arm (+x) swings clockwise, the left anticlockwise: both down
      p.setXY(i, cx + sgn * sh + dx * c + sgn * dy * s2, ySh - sgn * dx * s2 + dy * c);
    }
    p.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }
  return out;
}
async function loadProps() {
  // (maps at 1K: the props and people are seen from a few metres, never filling the screen)
  await Promise.all(PROP_NAMES.map((n) => gltfLoader.loadAsync(`models/${PROP_FILES[n] ?? n}.glb`).then((g) => capTextures(g, 1024)).then((g) => {
    const file = PROP_FILES[n] ?? n;
    const r = n.startsWith('person_') ? armsDown(g.scene) : file.startsWith('sand_') ? mergePieces(g.scene) : g.scene;
    if (PROP_TURN[n]) r.rotation.y = PROP_TURN[n];
    r.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry = floatGeometry(o.geometry.clone());
      o.castShadow = o.receiveShadow = true;
      if (o.material) {
        o.material.name = `${n}:${o.material.name || 'm'}`;
        if (o.material.map) o.material.map.anisotropy = MAX_ANISO;
        // indoors: the sky's reflection would show as bright white patches on glossy plastic and leather, so the
        // furniture sees the environment dimly, as a room's walls would, and nothing is near-mirror unless metal
        o.material.envMapIntensity = 0.35;
        if ((o.material.metalness ?? 0) < 0.5) o.material.roughness = Math.max(o.material.roughness ?? 1, 0.55);
      }
    });
    const box = new THREE.Box3().setFromObject(r), c = box.getCenter(new THREE.Vector3());
    r.position.set(-c.x, -box.min.y, -c.z);
    const w = new THREE.Group(); w.add(r);
    PROPS[n] = { obj: w, size: box.getSize(new THREE.Vector3()) };
  }).catch((e) => console.warn('prop', n, e))));
}
/** a supplied model at (x, y, z), turned by yaw; fit = { x, y, z }: its size in metres along each given axis (before
 *  yaw); axes not given take the scale of y (or of the first given), so a chair fitted by height keeps its shape */
function prop(n, x, y, z, yaw = 0, fit = {}, parent = scene) {
  const p = PROPS[n];
  if (!p) return null;
  const c = p.obj.clone(), ks = Object.fromEntries(Object.entries(fit).map(([a, v]) => [a, v / p.size[a]]));
  const k0 = ks.y ?? Object.values(ks)[0] ?? 1;
  c.scale.set(ks.x ?? k0, ks.y ?? k0, ks.z ?? k0);
  c.position.set(x, y, z); c.rotation.y = yaw;
  c.userData.dynamic = true;   // (kept out of the lightmap bake: detailed models would bloat it; they're lit live)
  parent.add(c);
  PROP_INST.push(c);
  // standing on the floor: a soft contact shadow under it (the bake can't give it one: it's lit live)
  if (y === 0 && p.size.x * c.scale.x * p.size.z * c.scale.z > 0.06) {
    const blob = new THREE.Mesh(BLOB_GEO, blobMat());
    blob.scale.set(p.size.x * 1.22 + 0.12 / c.scale.x, 1, p.size.z * 1.22 + 0.12 / c.scale.z);
    blob.position.y = 0.012 / c.scale.y; blob.renderOrder = 1;
    blob.userData.blob = true;
    c.add(blob);
  }
  return c;
}
/* ---------- the furniture's light: contact shadows and room probes ----------
   The rooms are lightmapped; the furniture is lit live (sun, sky fill, the sky's reflections), so on its own it reads
   flatter and bluer than the room round it. Two things bring it into the room: a soft shadow on the floor under each
   floor-standing piece, and a light probe per room: once the baked rooms are up, a cube camera photographs each room
   from its middle (without the furniture), and that picture, prefiltered, is what the room's furniture reflects and is
   lit by, so a desk by the warm wall picks up the wall's warmth and the ceiling panels' glow. */
const PROP_INST = [];
const BLOB_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let BLOB_MAT = null;
function blobMat() {
  if (BLOB_MAT) return BLOB_MAT;
  const t = canvasTex(128, 128, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(0.45, 'rgba(0,0,0,0.38)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
  BLOB_MAT = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
  return BLOB_MAT;
}
// where each room's probe stands (building space, about head height and clear of the furniture): [floor, x, y, z]
const PROBES = [[0, 0, 2.2, -6.5], [0, 5.0, 2.2, -10.5], [0, -4.4, 2.2, -18.2], [0, 4.4, 2.2, -18.2],
  ...(FLOORS > 2 ? [[0, -10.9, 2.2, -9.5], [0, 10.9, 2.2, -5.0]] : []),   // (the wings: Careers, Sponsors & Partners)
  [1, -7.5, LIFT.ff + 2.2, -11], [1, 7.2, LIFT.ff + 2.2, -5.5], [1, 3.3, LIFT.ff + 2.2, -12.6]];
/** photograph each room (world: the scene the school stands in; roots: the interior's parts, shown for the shots) and
 *  light its furniture with it; one probe a frame (yieldFrame) */
async function captureProbes(world, roots, yieldFrame = async () => {}) {
  if (!LOBBY_BAKE_CURRENT || !renderer || !PROP_INST.length || !scene.getObjectByName('lobby-baked')) return 0;
  const rt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(0.05, 40, rt), pm = new THREE.PMREMGenerator(renderer), maps = [];
  for (const [, x, y, z] of PROBES) {
    await yieldFrame();
    const vis = roots.map((r) => r.visible), pv = PROP_INST.map((p) => p.visible), car = LIFT_RIG.car?.visible, su = renderer.shadowMap.autoUpdate;
    for (const r of roots) r.visible = true;
    for (const p of PROP_INST) p.visible = false;
    if (LIFT_RIG.car) LIFT_RIG.car.visible = false;
    renderer.shadowMap.autoUpdate = false;   // (the baked rooms ignore lights: no shadow passes for the shots)
    try {
      scene.updateMatrixWorld(true);
      cam.position.set(x, y, z); scene.localToWorld(cam.position); cam.updateMatrixWorld(true);
      cam.update(renderer, world);
      maps.push(pm.fromCubemap(rt.texture).texture);
    } finally {
      roots.forEach((r, i) => { r.visible = vis[i]; });
      PROP_INST.forEach((p, i) => { p.visible = pv[i]; });
      if (LIFT_RIG.car) LIFT_RIG.car.visible = car;
      renderer.shadowMap.autoUpdate = su;
    }
  }
  rt.dispose(); pm.dispose();
  // each piece takes the probe of its own room (the nearest on its own floor)
  const cache = new Map(), v = new THREE.Vector3();
  const lit = (m, i) => {
    if (!m?.isMeshStandardMaterial) return m;
    const k = m.uuid + ':' + i;
    if (!cache.has(k)) { const c = m.clone(); c.envMap = maps[i]; c.envMapIntensity = 0.85; cache.set(k, c); }
    return cache.get(k);
  };
  for (const p of PROP_INST) {
    p.getWorldPosition(v); scene.worldToLocal(v);
    if (Math.abs(v.x) > 14 || v.z > 0 || v.z < -23) continue;   // (outdoors: the sky lights it, as before)
    const fl = v.y > LIFT.ff - 0.5 ? 1 : 0;
    let best = -1, bd = Infinity;
    PROBES.forEach(([f, x, , z], i) => { const d = (v.x - x) ** 2 + (v.z - z) ** 2; if (f === fl && d < bd) { bd = d; best = i; } });
    if (best < 0) continue;
    p.traverse((o) => { if (o.isMesh && !o.userData.blob) o.material = Array.isArray(o.material) ? o.material.map((m) => lit(m, best)) : lit(o.material, best); });
  }
  // the lift car (it rides between floors) reflects the lobby by the lift (probe 1), a little stronger: its own light
  LIFT_RIG.car?.traverse((o) => { if (o.isMesh && o.material?.isMeshStandardMaterial && !o.material.emissiveMap && o.material.emissive.getHex() === 0) { o.material = lit(o.material, 1); o.material.envMapIntensity = 1.4; } });
  return maps.length;
}
/** the height of a placed model's top surface at (x, z) (in its parent's space): where to set things down on it */
const _ray = new THREE.Raycaster();
function topOf(target, x, z, fallback) {
  target.updateWorldMatrix(true, true);
  const o = new THREE.Vector3(x, 20, z).applyMatrix4(target.parent.matrixWorld);
  _ray.set(o, new THREE.Vector3(0, -1, 0));
  const hit = _ray.intersectObject(target, true)[0];
  return hit ? target.parent.worldToLocal(hit.point.clone()).y : fallback;
}
/** a copy of a furniture model, placed; parent defaults to the scene (static, so mergeStatic bakes it) */
function placeFurn(name, x, y, z, yaw = 0, parent = scene) {
  const t = FURN[name];
  if (!t) return null;
  const c = t.clone();
  c.position.set(x, y, z);
  c.rotation.y = yaw;
  parent.add(c);
  return c;
}
function buildAviationTouches() {
  // Taxiway-style centreline: a dashed steel inlay leading to the doors, with a stop bar
  if (!SCHOOL_NEW) {   // (the new design has a compass rose in the floor instead: buildLobbyNew)
    for (let z = -1.6; z > -6.0; z -= 1.3) box(0.035, 0.003, 0.8, M.inlay, 0, 0.0055, z - 0.4, scene, { cast: false });
    box(3.6, 0.003, 0.035, M.inlay, 0, 0.0055, -6.6, scene, { cast: false });   // the stop bar, in front of reception
  }

  // Hanging wayfinding sign over the walkway
  const sy = 2.95, sz = -3.4;
  const sign = new THREE.Mesh(new THREE.BoxGeometry(3.9, 3.9 * (340 / 3072), 0.06),
    [M.claddingDeep, M.claddingDeep, M.claddingDeep, M.claddingDeep, M.wayfinding, M.claddingDeep]);
  sign.position.set(0, sy, sz);
  add(sign, scene, { cast: false, receive: false });
  for (const x of [-1.7, 1.7]) cyl(0.004, 0.004, LOBBY.h - sy - 0.2, M.metal, x, (LOBBY.h + sy + 0.2) / 2, sz, scene, 6, { cast: false });

  // Model airliner in brand livery on a plinth, by the front glass
  const plinth = new THREE.Group();
  plinth.position.set(3.1, 0, -4.7);
  plinth.rotation.y = -0.5;
  scene.add(plinth);
  rbox(0.55, 0.95, 0.55, 0.02, M.deskWhite, 0, 0.475, 0, plinth);
  box(0.57, 0.02, 0.57, M.paintNavy, 0, 0.96, 0, plinth);
  cyl(0.008, 0.008, 0.42, M.metal, 0, 1.18, 0, plinth, 10);
  const plane = airliner();
  plane.position.set(0, 1.42, 0);
  plane.rotation.order = 'YZX';
  plane.rotation.set(0, Math.PI * 0.75, 0.1); // banked toward the walkway, gently climbing
  plinth.add(plane);
  // (its rod, up to the belly: live, over the baked one, whose top is cut away with the old plane)
  if (SCHOOL_NEW) { const rod = new THREE.Group(); cyl(0.011, 0.011, 0.43, M.metal, 0, 1.18, 0, rod, 16); plinth.add(asProp(rod)); }
}
/* ---------- Merge static meshes by material (hundreds of draw calls -> a few dozen) ---------- */
/** The lobby's static interior: every mesh wholly inside the interior volume that isn't glass, additive, custom-shaded,
 *  instanced, animated or airside. ?bake=lobby exports exactly these for Blender (tools/bake_lobby.py); in normal
 *  runs the same set is swapped for the baked result (loadBakedLobby). */
const BAKE_MODE = new URLSearchParams(location.search).get('bake');
function lobbyStaticMeshes() {
  scene.updateMatrixWorld(true);
  const out = [], b = new THREE.Box3();
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    for (let a = o; a; a = a.parent) if (a.userData.dynamic || a === AIRSIDE.root) return;
    if (Array.isArray(o.material)) return;
    const mt = o.material; if (mt.transparent || mt.opacity < 1 || mt.isShaderMaterial || mt.blending === THREE.AdditiveBlending) return;
    b.setFromObject(o);
    if (b.isEmpty() || b.min.x < -13.8 || b.max.x > 13.8 || b.min.y < -0.2 || b.max.y > 8.4 || b.min.z < -27 || b.max.z > 0.6) return;
    if (b.max.y > 4.3 && b.max.z > -0.3) return;               // the upper facade (fins, mullions) stays live, outside
    if (mt === M.upperView || mt === M.sideView) return;       // the windows' rooms (hero.js draws them)
    out.push(o);
  });
  return out;
}
/** a material's fingerprint: what it looks like (type, colours, texture identity and tiling), so a baked part made
 *  of everything that shared it finds its way back to it whatever order things loaded in */
/** a material's signature (what the bake matches parts by); kept per material and per canvas, since hashing a
 *  canvas means reading back its pixels, and the bake asks for the same ones hundreds of times */
const SIGS = new WeakMap(), CANVAS_SIGS = new WeakMap();
function matSig(m) {
  if (SIGS.has(m)) return SIGS.get(m);
  const sig = matSigOf(m);
  SIGS.set(m, sig);
  return sig;
}
function matSigOf(m) {
  const img = (t) => {
    const im = t?.image; if (!im) return '';
    if (im.src) return im.src.split('/').pop().split('?')[0];
    if (im.getContext) {
      if (CANVAS_SIGS.has(im)) return CANVAS_SIGS.get(im);
      const d = im.getContext('2d').getImageData(0, 0, im.width, im.height).data; let h = 0; for (let i = 0; i < d.length; i += 613) h = (h * 31 + d[i]) | 0;
      const sig = `c${im.width}x${im.height}:${h}`; CANVAS_SIGS.set(im, sig); return sig;
    }
    return `i${im.width}x${im.height}`;
  };
  const tr = (t) => (t ? `${t.repeat.x.toFixed(3)},${t.repeat.y.toFixed(3)},${t.offset.x.toFixed(3)},${t.offset.y.toFixed(3)},${t.rotation.toFixed(3)}` : '');
  const k = [m.type, m.name, m.color?.getHexString(), m.emissive?.getHexString(), m.emissiveIntensity, img(m.map), tr(m.map), img(m.emissiveMap), m.side].join('|');
  let h = 2166136261; for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  return 'm' + (h >>> 0).toString(36);
}
/** matSig reads the pixels of the textures drawn here, and another graphics card or browser draws a line's edge a shade
 *  differently: its fingerprint isn't the one the bake was made with, and that part (the desk, the wood, the floor) went
 *  without its baked light. So those are found by data/bake_keys.json instead: what a material is, its pixels aside, and
 *  which of the ones alike it is, in the order they were built. (After a new bake: window.__bakeKeys, on a machine where
 *  everything matches by pixels, saved to that file.) */
async function stableSigs(live, gl) {
  const inBake = new Set(); gl.scene.traverse((n) => inBake.add(n.name));
  const seen = new Set(), count = new Map(), rows = [];
  for (const { material: m } of live) {
    if (seen.has(m)) continue; seen.add(m);
    const im = m.map?.image, t = m.map, what = im ? (im.src ? im.src.split('/').pop().split('?')[0] : 'drawn') : '';
    const k = [m.type, m.name, m.color?.getHexString(), m.emissive?.getHexString(), m.emissiveIntensity, what, t ? [t.repeat.x, t.repeat.y, t.offset.x, t.offset.y, t.rotation].map((v) => +v.toFixed(3)).join(',') : '', m.emissiveMap ? 1 : 0, m.side].join('|');
    const i = count.get(k) ?? 0; count.set(k, i + 1); rows.push([`${k}#${i}`, m]);
  }
  if (/[?&]debug\b/.test(location.search)) window.__bakeKeys = Object.fromEntries(rows.map(([k, m]) => [k, matSig(m)]));
  if (rows.every(([, m]) => inBake.has(matSig(m)))) return;
  const table = await fetch('data/bake_keys.json?v=6').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  for (const [k, m] of rows) if (!inBake.has(matSig(m)) && inBake.has(table[k])) SIGS.set(m, table[k]);
}
// A two-sided surface (a partition wall is one plane, seen from both rooms) would share one patch of lightmap between
// its faces, and the bake lights only the face it points at: the corridor would wear the room's light (the shadow of a
// sign hung on the far side). So it's baked as two one-sided faces, the back one a millimetre behind, each with its own
// light, and drawn one-sided (loadBakedLobby). Not glass (see-through), nor anything unlit or glowing (it keeps its own
// material).
const twoFaced = (m) => m.side === THREE.DoubleSide && !m.transparent && !m.isMeshBasicMaterial && !(m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex() !== 0);
function backFace(geo) {   // (non-indexed) the same triangles turned round, 1 mm behind
  const b = geo.clone(), P = b.attributes.position, N = b.attributes.normal, U = b.attributes.uv;
  const a = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); c.fromBufferAttribute(P, i + 1); d.fromBufferAttribute(P, i + 2);
    n.subVectors(c, a).cross(d.sub(a)).normalize().multiplyScalar(-0.001);
    for (const A of [P, N, U]) for (let k = 0; k < A.itemSize; k++) { const t = A.array[(i + 1) * A.itemSize + k]; A.array[(i + 1) * A.itemSize + k] = A.array[(i + 2) * A.itemSize + k]; A.array[(i + 2) * A.itemSize + k] = t; }
    for (let j = i; j < i + 3; j++) { P.setXYZ(j, P.getX(j) + n.x, P.getY(j) + n.y, P.getZ(j) + n.z); N.setXYZ(j, -N.getX(j), -N.getY(j), -N.getZ(j)); }
  }
  return b;
}
async function exportLobbyForBake(to = 'http://127.0.0.1:5199/lobby_src') {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const g = new THREE.Group(), groups = new Map();
  for (const o of lobbyStaticMeshes()) {
    const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!geo.attributes.normal) geo.computeVertexNormals();
    floatGeometry(geo);
    const key = matSig(o.material), flat = geo.index ? geo.toNonIndexed() : geo;
    (groups.get(key) ?? groups.set(key, { mat: o.material, geos: [] }).get(key)).geos.push(flat);
    if (twoFaced(o.material)) groups.get(key).geos.push(backFace(flat));
  }
  // (the exporter wants every texture's picture: wait for any still loading, and leave out one that never comes)
  const MAPS = ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'];
  const ready = (t) => { const i = t?.image; return !t || !!(i && (i.data || i.width > 0 || i.videoWidth > 0)); };
  for (let t0 = performance.now(); performance.now() - t0 < 90000;) {
    if ([...groups.values()].every(({ mat }) => MAPS.every((k) => ready(mat[k])))) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  for (const [key, { mat, geos }] of groups) {
    let m2 = mat; const gone = MAPS.filter((k) => !ready(mat[k]));
    if (gone.length) { m2 = mat.clone(); for (const k of gone) m2[k] = null; console.warn('bake export: no picture for', key, gone.join()); }
    const m = new THREE.Mesh(mergeGeometries(geos), m2); m.name = key; g.add(m);
  }
  const glb = await new GLTFExporter().parseAsync(g, { binary: true });
  await fetch(to, { method: 'POST', body: new Blob([glb]) });
  // and everything else inside that isn't baked (the furniture, the props, the plants, the lift doors), as shadow
  // casters only: it stays lit live, but in the bake it shades the floors, walls and ceilings round it (a desk's shadow
  // on the carpet, a sofa's against the wall). Positions only, in one mesh; the lift car (it rides) and anything that
  // casts no shadow live are left out
  const inBake = new Set(lobbyStaticMeshes()), skip = new Set(), ob = new THREE.Box3(), im = new THREE.Matrix4(), occ = [];
  LIFT_RIG.car?.traverse((n) => skip.add(n));
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || inBake.has(o) || skip.has(o) || o.userData.noCast || o.userData.blob) return;
    for (let a = o; a; a = a.parent) if (!a.visible || a === AIRSIDE.root) return;
    for (const mt of [].concat(o.material)) if (!mt || mt.visible === false || mt.transparent || mt.opacity < 1 || mt.colorWrite === false || mt.blending === THREE.AdditiveBlending) return;
    ob.setFromObject(o);
    if (ob.isEmpty() || ob.min.x < -13.8 || ob.max.x > 13.8 || ob.min.y < -0.2 || ob.max.y > 8.4 || ob.min.z < -27 || ob.max.z > 0.6) return;
    const base = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(base.attributes)) if (k !== 'position') base.deleteAttribute(k);
    floatGeometry(base);
    const n = o.isInstancedMesh ? o.count : 1;
    for (let i = 0; i < n; i++) {
      const gi = base.clone();
      if (o.isInstancedMesh) { o.getMatrixAt(i, im); gi.applyMatrix4(im); }
      gi.applyMatrix4(o.matrixWorld); occ.push(gi);
    }
  });
  if (occ.length) {
    const og = new THREE.Group(), om = new THREE.Mesh(mergeGeometries(occ), new THREE.MeshStandardMaterial({ color: 0x808080 }));
    om.name = 'occluders'; og.add(om);
    await fetch(to + '_occ', { method: 'POST', body: new Blob([await new GLTFExporter().parseAsync(og, { binary: true })]) });
    console.info('bake export: occluders', occ.length, 'meshes,', (om.geometry.attributes.position.count / 3) | 0, 'triangles');
  }
  // and the lights that shape the interior, for Blender to use: type, position, colour, intensity (candela), range
  const lights = [];
  scene.traverse((l) => {
    if (!(l.isPointLight || l.isSpotLight)) return;
    const p = l.getWorldPosition(new THREE.Vector3()), t = l.target ? l.target.getWorldPosition(new THREE.Vector3()) : null;
    lights.push({ type: l.isSpotLight ? 'spot' : 'point', p: p.toArray(), t: t?.toArray(), color: l.color.toArray(), intensity: l.intensity, distance: l.distance, angle: l.angle, penumbra: l.penumbra });
  });
  const panels = [];
  scene.traverse((o) => { if (o.isMesh && o.material === M.lightPanel) panels.push(o.getWorldPosition(new THREE.Vector3()).toArray()); });
  await fetch(to + '_lights', { method: 'POST', body: JSON.stringify({ lights, panels, sun: SUN_VEC.toArray(), skyRot: SKY_ROT }) });
  return g.children.length;
}
/** The baked lobby (tools/bake_lobby.py): the static interior, path-traced in Blender, arrives as geometry with a
 *  second UV set and one lightmap. Each part is matched to its live material by fingerprint (matSig) and drawn unlit
 *  with the lightmap; the live interior meshes and every interior point/spot light go, so no shader in the scene has
 *  to carry them (the biggest single cost at startup on integrated GPUs). Missing files: the live lobby stays. */
const LOBBY_LM_MAX = 4; // the lightmap stores irradiance / LOBBY_LM_MAX, sRGB-encoded
/** a copy of a geometry without the triangles whose centre (in world space, through mw) passes test(x, y, z) */
function dropTriangles(geo, mw, test) {
  const g0 = floatGeometry(geo.clone()), g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, // (plain float arrays: the baked file is quantized and interleaved)
    keep = [], v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < p.count; t += 3) { c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(p, t + k).applyMatrix4(mw)); c.multiplyScalar(1 / 3); if (!test(c.x, c.y, c.z)) keep.push(t); }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) { const arr = new a.array.constructor(keep.length * 3 * a.itemSize); keep.forEach((t, i) => { for (let k = 0; k < 3 * a.itemSize; k++) arr[i * 3 * a.itemSize + k] = a.array[t * a.itemSize + k]; }); out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized)); }
  return out;
}
/** a copy of a geometry with everything inside some boxes (world space, through mw) cut away, clean at the edges: the
 *  triangles that cross a box are split along its faces, their UVs and all carried over. boxes: [x0, x1, y0, y1, z0, z1]
 *  each. The geometry itself, untouched, where nothing is inside */
function carve(geo, mw, boxes) {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox.clone().applyMatrix4(mw), near = boxes.filter(([x0, x1, y0, y1, z0, z1]) => bb.max.x > x0 && bb.min.x < x1 && bb.max.y > y0 && bb.min.y < y1 && bb.max.z > z0 && bb.min.z < z1);
  if (!near.length) return geo;
  const g0 = floatGeometry(geo.clone()), g = g0.index ? g0.toNonIndexed() : g0, names = Object.keys(g.attributes), v = new THREE.Vector3();
  // a corner: its world position, and every attribute's numbers in a row
  const corner = (i) => { v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mw); const d = []; for (const n of names) { const a = g.attributes[n]; for (let k = 0; k < a.itemSize; k++) d.push(a.array[i * a.itemSize + k]); } return { w: [v.x, v.y, v.z], d }; };
  const mix = (a, b, t) => ({ w: a.w.map((q, i) => q + (b.w[i] - q) * t), d: a.d.map((q, i) => q + (b.d[i] - q) * t) });
  // a polygon split by the plane w[ax] = at: [the part on side s, the rest]
  const split = (poly, ax, at, s) => {
    const on = [], off = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], da = (a.w[ax] - at) * s, db = (b.w[ax] - at) * s;
      (da >= 0 ? on : off).push(a);
      if ((da >= 0) !== (db >= 0)) { const m = mix(a, b, da / (da - db)); on.push(m); off.push(m); }
    });
    return [on.length > 2 ? on : null, off.length > 2 ? off : null];
  };
  const out = [];
  for (let t = 0; t < g.attributes.position.count; t += 3) {
    let polys = [[corner(t), corner(t + 1), corner(t + 2)]];
    for (const b of near) {
      const next = [];
      for (const poly of polys) {
        const lo = [0, 1, 2].map((k) => Math.min(...poly.map((c) => c.w[k]))), hi = [0, 1, 2].map((k) => Math.max(...poly.map((c) => c.w[k])));
        if (hi[0] <= b[0] || lo[0] >= b[1] || hi[1] <= b[2] || lo[1] >= b[3] || hi[2] <= b[4] || lo[2] >= b[5]) { next.push(poly); continue; }
        let inside = poly;   // (what's left inside after each of the box's six faces takes off what lies beyond it)
        for (let k = 0; k < 6 && inside; k++) { const [on, off] = split(inside, k >> 1, b[k], k % 2 ? -1 : 1); if (off) next.push(off); inside = on; }
      }
      polys = next;
    }
    for (const poly of polys) for (let i = 1; i < poly.length - 1; i++) out.push(poly[0], poly[i], poly[i + 1]);
  }
  const res = new THREE.BufferGeometry(); let at = 0;
  for (const n of names) {
    const k = g.attributes[n].itemSize, arr = new Float32Array(out.length * k);
    out.forEach((c, i) => { for (let j = 0; j < k; j++) arr[i * k + j] = c.d[at + j]; });
    res.setAttribute(n, new THREE.BufferAttribute(arr, k)); at += k;
  }
  return res;
}
/* The rooms in the ground floor's two wings (groundWings), either side of the lobby: Careers to the left (its door in
   the lobby's back corner), Sponsors & Partners to the right (its door between the seats and the lounge). The lobby was
   baked before they were there, so its side walls are cut open for the doors here, and the plant that stood where the
   Careers door is goes. */
const WINGS = { wall: 8.17, G08: { x: -8, z: -13.2 }, G09: { x: 8, z: -4.95 } };
const WING_CUTS = FLOORS > 2 ? [
  ...[WINGS.G08, WINGS.G09].map(({ x, z }) => [x - 0.12, x + 0.12, 0.008, DOOR_H, z - DOOR_W / 2, z + DOOR_W / 2]),
  [-7.955, -6.5, 0.02, 1.6, -13.95, -12.62],
] : [];
// baked before there were better ones, and cut out of the bake: the lobby's model airliner, the library's two bookcases
const LIB_CUTS = [...(SCHOOL_NEW ? [[2.55, 3.65, 1.3, 1.95, -5.3, -4.1]] : []),
  ...(FLOORS > 2 ? [[10.1, 12.5, STOREY + 0.012, STOREY + 2.2, FF.back + 0.012, FF.back + 0.42], [FF.x1 - 0.42, FF.x1 - 0.012, STOREY + 0.012, STOREY + 2.2, -21.03, -17.37]] : [])];
/** the live lobby cut the same way (where there's no bake, and for the next one) */
function cutWingDoors() {
  if (WING_CUTS.length) for (const o of lobbyStaticMeshes()) o.geometry = carve(o.geometry, o.matrixWorld, WING_CUTS.slice(0, 2));
}
// the bake matches the interior it was made from: after the floor plan changed (founder's office, team office, lift,
// first floor) it is stale until tools/bake_lobby.py runs again, and the live interior shows instead
const LOBBY_BAKE_CURRENT = true;
async function loadBakedLobby() {
  if (!LOBBY_BAKE_CURRENT || BAKE_MODE === 'lobby') {   // (exporting a bake: the live interior and its lights)
    // no current bake: the interior's point and spot lights would go into every shader in the scene (and halve the
    // frame rate), so outside bake mode they go anyway, and the rooms are lit by the sky, the sun and their own glow
    if (!BAKE_MODE) { const ls = []; scene.traverse((l) => { if (l.isPointLight || l.isSpotLight) ls.push(l); }); for (const l of ls) { l.removeFromParent(); l.target?.removeFromParent(); } }
    return false;
  }
  let gl, lm;
  try {
    [gl, lm] = await Promise.all([gltfLoader.loadAsync(SCHOOL_NEW ? 'models/lobby_baked_new.glb?v=6' : 'models/lobby_baked.glb?v=5'), new THREE.TextureLoader().loadAsync(SCHOOL_NEW ? (LOW_MEM ? 'tex/lobby_lightmap_new_1k.webp?v=6' : 'tex/lobby_lightmap_new.webp?v=6') : 'tex/lobby_lightmap.webp?v=6')]);
  } catch (e) { console.warn('baked lobby: keeping the live interior', e); return false; }
  lm.colorSpace = THREE.SRGBColorSpace; lm.channel = 1; lm.flipY = false; lm.anisotropy = MAX_ANISO;
  const live = lobbyStaticMeshes(), byKey = new Map();
  await stableSigs(live, gl);
  for (const o of live) if (!byKey.has(matSig(o.material))) byKey.set(matSig(o.material), o.material);
  const made = new Map(), group = new THREE.Group();
  group.name = 'lobby-baked'; group.userData.dynamic = true; // keep its second UV set: no static merge
  gl.scene.updateMatrixWorld(true);
  let parts = 0; const matched = new Set();
  gl.scene.traverse((n) => {
    if (!n.isMesh) return;
    let key = null; for (let q = n; q && !key; q = q.parent) if (byKey.has(q.name)) key = q.name;
    if (!key) return;
    const src = byKey.get(key); matched.add(key);
    // (anything that glows, or is unlit to begin with (the founder's photo), keeps its own material: the bake gives an
    //  unlit surface no light at all, and the lightmap would turn it black)
    const glows = (src.emissive && src.emissiveIntensity > 0 && src.emissive.getHex() !== 0) || src.isMeshBasicMaterial;
    const mat = made.get(key) ?? made.set(key, glows ? src : new THREE.MeshBasicMaterial({
      map: src.map ?? null, color: src.color ? src.color.clone() : new THREE.Color(1, 1, 1), side: twoFaced(src) ? THREE.FrontSide : src.side, alphaTest: src.alphaTest || 0,
      lightMap: lm, lightMapIntensity: LOBBY_LM_MAX * 0.88, // a touch under the bake: the pale floor tiles otherwise read blown out
    })).get(key);
    let geo = n.geometry;
    if (WING_CUTS.length || LIB_CUTS.length) geo = carve(geo, n.matrixWorld, [...WING_CUTS, ...LIB_CUTS]);
    if (key === matSig(M.poster)) geo = dropTriangles(geo, n.matrixWorld, (x, y, z) => z < ROOM.z0 - 0.2); // the rooms' old runway print: Room B's wall is the mentor's board now
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.src = src;   // (the live material it stands for: finishInterior)
    n.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    // (the bake carries its own light, so it takes no live shadow; but it casts one: the live-lit props inside
    //  (desks, chairs, plants) would otherwise catch the sun straight through the walls, floors and ceilings)
    mesh.receiveShadow = false; mesh.castShadow = !(mat.transparent || src === M.glass);
    group.add(mesh); parts++;
  });
  if (!parts) { console.warn('baked lobby: no parts matched; keeping the live interior'); return false; }
  for (const o of live) if (matched.has(matSig(o.material))) o.removeFromParent(); // anything without a baked part stays live
  const lights = []; scene.traverse((l) => { if (l.isPointLight || l.isSpotLight) lights.push(l); });
  for (const l of lights) { l.removeFromParent(); l.target?.removeFromParent(); }
  scene.add(group);
  console.info('baked lobby:', parts, 'parts;', [...byKey.keys()].filter((k) => !matched.has(k)).length, 'materials stay live;', lights.length, 'lights retired');
  return true;
}

/** a display model of a 737 in the academy's colours: 0.95 long, nose +x, its fuselage's axis at the origin. One mesh,
 *  one material: the model's sides are laid flat onto a painted livery (each side its own, so the name reads both
 *  ways), everything else (wings, engines, glass) takes its own colour from a strip of swatches */
let JET = null;
function displayJet() {
  if (!JET) {
    const root = PROPS.display_737.obj, geos = [], cols = [], LEN = 39.5;
    root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(root), sz = bb.getSize(new THREE.Vector3()), k = LEN / Math.max(sz.x, sz.z);
    // to the livery's frame: metres, nose +x, wheels on the ground
    const fr = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeRotationY(sz.z > sz.x ? Math.PI / 2 : 0)).multiply(new THREE.Matrix4().makeTranslation(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2));
    const PAINTED = { 'Material.080': 1, 'Cylinder.013__0': 1 };
    root.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.material.name.replace('display_737:', ''), g0 = floatGeometry(o.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(fr, o.matrixWorld));
      if (!g0.attributes.normal) g0.computeVertexNormals();
      for (const a of Object.keys(g0.attributes)) if (a !== 'position' && a !== 'normal') g0.deleteAttribute(a);
      const g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position, uv = new Float32Array(P.count * 2);
      const css = n === 'Material.014' ? '#111c44' : PAINTED[n] ? '#eef0f2' : '#' + o.material.color.getHexString();
      let c = cols.indexOf(css); if (c < 0) { c = cols.length; cols.push(css); }
      for (let i = 0; i < P.count; i += 3) {
        const z = (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3, body = PAINTED[n] && [0, 1, 2].every((q) => Math.abs(P.getZ(i + q)) < 2.06);
        for (let q = i; q < i + 3; q++) {
          if (body) { const x = P.getX(q) / LEN; uv[q * 2] = 0.5 + (z >= 0 ? x : -x); uv[q * 2 + 1] = 1 - ((z >= 0 ? 0 : 700) + 690 - P.getY(q) * 51.8) / 1536; }
          else { uv[q * 2] = ((c % 32) + 0.5) / 32; uv[q * 2 + 1] = 1 - (1416 + 48 * Math.floor(c / 32)) / 1536; }
        }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geos.push(g);
    });
    const tex = canvasTex(2048, 1536, (g) => {
      for (const side of [0, 1]) {
        const X = (x) => 1024 + (side ? -x : x) * 51.8, Y = (y) => side * 700 + 690 - y * 51.8;
        const poly = (pts, f) => { g.fillStyle = f; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.fill(); };
        poly([[-20, -0.2], [20, -0.2], [20, 13.3], [-20, 13.3]], '#f1f3f5');
        poly([[-20, -0.2], [16.8, -0.2], [15.5, 2.05], [-20, 2.05]], '#111c44');
        poly([[-20, 2.05], [15.5, 2.05], [14.6, 2.38], [-20, 2.38]], '#00a2e5');
        poly([[-3.2, 2.38], [-20, 7.5], [-20, 2.38]], '#00a2e5'); poly([[-4.6, 2.38], [-20, 7.0], [-20, 2.38]], '#111c44');   // the sweep up to the fin
        poly([[-9, 5.62], [-20, 5.62], [-20, 13.3], [-9, 13.3]], '#111c44');                                                  // the fin
        poly([[-13.5, 5.62], [-15.0, 5.62], [-19.6, 13.3], [-18.1, 13.3]], '#00a2e5');
        poly([[-15.4, 5.62], [-15.8, 5.62], [-20.4, 13.3], [-20.0, 13.3]], '#4cc3f2');
        g.fillStyle = '#111c44'; g.font = FONT(800, 44); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AviationSpot360', X(7.3), Y(4.78));
      }
      cols.forEach((c, i) => { g.fillStyle = c; g.fillRect((i % 32) * 64, 1400 + 48 * Math.floor(i / 32), 64, 48); });
    }, { k: LITE ? 1 : 2 });
    const geo = mergeGeometries(geos); geo.translate(0, -3.65, 0); geo.scale(0.95 / LEN, 0.95 / LEN, 0.95 / LEN);
    JET = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.6 }));
    JET.castShadow = JET.receiveShadow = true;
  }
  return asProp(JET.clone());
}
/** a model made here, kept as the props are: out of the bake, lit by its room's probe */
function asProp(o) { const g = new THREE.Group(); g.add(o); g.userData.dynamic = true; PROP_INST.push(g); return g; }
/** a desk globe: the continents (roughly drawn), a graticule, a brass meridian on a dark wood foot; h tall */
let EARTH = null;
function deskGlobe(x, y, z, yaw, h = 0.34, parent = scene) {
  EARTH ??= new THREE.MeshStandardMaterial({ roughness: 0.45, map: canvasTex(2048, 1024, (g, w, hh) => {
    const P = (lon, lat) => [(lon + 180) / 360 * w, (90 - lat) / 180 * hh];
    const sea = g.createLinearGradient(0, 0, 0, hh); sea.addColorStop(0, '#9cc4dc'); sea.addColorStop(0.5, '#3f86b5'); sea.addColorStop(1, '#8fb9d3'); g.fillStyle = sea; g.fillRect(0, 0, w, hh);
    const LAND = [
      [-168,66,-162,70,-156,71,-141,70,-128,70,-115,68,-108,68,-95,69,-94,72,-85,69,-82,67,-87,64,-94,60,-92,57,-82,55,-80,51,-78,53,-77,57,-78,62,-73,62,-69,59,-64,60,-61,56,-56,52,-60,50,-66,50,-65,48,-61,46,-66,44,-70,43,-70,41,-74,40,-76,36,-76,35,-81,31,-80,26,-82,27,-84,30,-89,30,-94,29,-97,27,-97,22,-94,18,-91,19,-90,21,-87,21,-88,16,-83,15,-83,10,-79,9,-77,8,-81,8,-85,10,-88,13,-94,16,-100,17,-105,20,-106,23,-112,29,-115,31,-110,24,-113,27,-117,32,-121,35,-124,40,-124,46,-123,49,-128,51,-133,56,-140,60,-148,60,-152,59,-158,56,-164,55,-158,58,-162,59,-165,61,-161,64,-166,64],
      [-77,8,-72,12,-68,11,-62,10,-57,6,-51,4,-50,0,-44,-2,-39,-3,-35,-6,-35,-9,-39,-13,-39,-18,-41,-22,-48,-26,-49,-29,-53,-33,-57,-36,-58,-38,-62,-39,-65,-42,-66,-46,-69,-50,-68,-53,-71,-54,-75,-51,-74,-45,-73,-38,-71,-31,-70,-20,-76,-14,-81,-6,-80,-2,-78,2],
      [-6,36,-1,35,10,37,11,34,20,31,25,32,32,31,35,27,39,18,43,12,51,12,48,5,42,-1,39,-6,41,-15,35,-20,35,-24,32,-28,27,-34,19,-35,17,-29,12,-18,13,-11,9,-1,9,4,4,6,-4,5,-8,4,-13,9,-17,15,-16,21,-13,27,-9,32],
      [-9,37,-9,43,-2,43,-1,46,-5,48,2,51,8,54,8,57,11,56,11,54,20,55,24,58,29,60,22,60,25,65,22,66,17,61,18,59,14,55,11,59,6,58,5,62,14,68,25,71,40,67,44,66,44,68,60,69,68,73,80,73,100,77,113,74,130,71,150,72,170,70,180,69,180,65,170,60,163,58,162,55,157,51,156,57,163,61,155,59,143,59,135,55,141,53,140,48,135,43,130,42,129,37,126,35,125,39,121,40,118,38,122,37,119,35,122,31,120,26,114,22,108,21,106,18,109,13,107,10,104,9,101,13,99,10,103,5,104,1,100,6,98,12,97,17,94,16,92,21,89,22,87,21,82,16,80,13,78,8,76,11,73,17,72,21,69,22,67,25,61,25,57,26,51,28,48,30,50,27,51,25,54,24,56,26,60,22,57,18,52,16,45,13,43,15,39,21,35,28,34,31,36,36,31,36,27,37,26,40,30,41,41,41,38,45,35,46,31,46,28,42,24,41,23,37,20,40,19,42,13,45,18,40,16,38,12,42,9,44,3,43,0,40,-2,37,-5,36],
      [114,-22,114,-34,118,-35,124,-33,131,-31,135,-34,138,-35,141,-38,147,-39,150,-37,153,-31,153,-26,146,-19,143,-11,141,-17,136,-15,136,-12,131,-11,126,-14,122,-18],
      [-45,60,-54,66,-55,70,-68,76,-60,82,-32,83,-18,79,-20,72,-25,69,-38,65], [-5,50,1,51,0,54,-3,59,-6,57,-3,54], [-10,52,-6,52,-6,55,-9,54], [-24,64,-14,65,-16,67,-23,66],
      [131,31,135,34,140,35,142,40,145,44,141,45,140,40,136,37,131,34], [44,-25,47,-25,50,-16,49,-12,44,-17], [80,6,82,7,80,10], [95,5,98,4,106,-6,102,-4], [105,-6,115,-8,114,-9,106,-7], [109,1,117,7,119,5,116,-4,110,-3],
      [120,1,125,1,121,-1,122,-5,120,-5], [131,-1,141,-3,147,-6,150,-10,143,-9,138,-8,133,-4], [120,18,122,18,126,7,122,7,120,14], [173,-35,178,-38,172,-41], [172,-41,174,-42,168,-47,167,-45], [-85,22,-75,20,-80,23], [-180,-78,-120,-74,-60,-74,-57,-63,-62,-72,-20,-74,30,-69,90,-66,160,-70,180,-78,180,-90,-180,-90],
    ];
    const TINT = ['#c9b37a', '#a9b878', '#d8bd7d', '#c3bd84', '#d2a56c', '#eef1f2'];
    LAND.forEach((a, i) => { g.beginPath(); for (let k = 0; k < a.length; k += 2) { const [px, py] = P(a[k], a[k + 1]); if (k) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); g.fillStyle = i === LAND.length - 1 ? '#eef1f2' : TINT[i] ?? '#b9b67c'; g.fill(); g.lineJoin = 'round'; g.strokeStyle = 'rgba(70,60,40,0.65)'; g.lineWidth = 3; g.stroke(); });
    g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 1.5;
    for (let q = -180; q <= 180; q += 15) { g.beginPath(); g.moveTo(...P(q, 90)); g.lineTo(...P(q, -90)); g.stroke(); }
    for (let q = -75; q <= 75; q += 15) { g.beginPath(); g.moveTo(...P(-180, q)); g.lineTo(...P(180, q)); g.stroke(); }
    g.strokeStyle = 'rgba(200,60,50,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(...P(-180, 0)); g.lineTo(...P(180, 0)); g.stroke();
  }) });
  const g = new THREE.Group(), R = h * 0.36, cy = h * 0.6, brass = new THREE.MeshStandardMaterial({ color: 0xb8924a, roughness: 0.35, metalness: 0.85 });
  const tilt = new THREE.Group(); tilt.position.y = cy; tilt.rotation.z = -0.41; g.add(tilt);
  mesh(new THREE.SphereGeometry(R, 48, 32), EARTH, 0, 0, 0, tilt).rotation.y = -1.4;   // (India to the front)
  mesh(new THREE.TorusGeometry(R * 1.07, h * 0.011, 10, 48, Math.PI), brass, 0, 0, 0, tilt).rotation.z = -Math.PI / 2;
  for (const s of [-1, 1]) cyl(h * 0.018, h * 0.018, h * 0.05, brass, 0, s * R * 1.05, 0, tilt, 12);
  cyl(h * 0.022, h * 0.03, h * 0.17, brass, 0, h * 0.135, 0, g, 16);
  cyl(h * 0.17, h * 0.21, h * 0.055, M.woodDark, 0, h * 0.0275, 0, g, 40);
  const o = asProp(g); o.position.set(x, y, z); o.rotation.y = yaw; parent.add(o); return o;
}
/** an oak bookcase w wide, h high, n shelves, full of aviation books: every book its own height, thickness, colour and
 *  titled spine, some leaning, some lying in a pile. Built facing +z, its back at the origin. The books are one mesh.
 *  show: things to stand among them, { shelf, at (x), w (room to leave), put(parent, x, y, z) } */
let SPINES = null;
const TITLES = ['AIR NAVIGATION', 'METEOROLOGY', 'AIR REGULATIONS', 'TECHNICAL GENERAL', 'RADIO AIDS', 'RTR (A)', 'PRINCIPLES OF FLIGHT', 'FLIGHT PLANNING', 'INSTRUMENTS', 'HUMAN PERFORMANCE', 'MASS & BALANCE', 'PERFORMANCE', 'AIRFRAMES', 'PISTON ENGINES', 'GAS TURBINES', 'CPL WORKBOOK', 'ATPL WORKBOOK', 'QUESTION BANK', 'IFR PROCEDURES', 'VFR COMMUNICATIONS', 'LOGBOOK', 'CHARTS', 'CLOUD ATLAS', 'AIRLINE INTERVIEWS'];
function bookCase(w, h, n, { seed = 1, show = [] } = {}) {
  const R = mulberry32(seed * 7919 + 13), D = 0.32, g = new THREE.Group();
  SPINES ??= new THREE.MeshStandardMaterial({ roughness: 0.62, map: canvasTex(2048, 1024, (c) => {
    const COL = ['#16244f', '#7a2a2c', '#25503f', '#c9b88f', '#30333c', '#0e6f97', '#8a5a24', '#e6e1d3', '#4b3a5c', '#a43d2b', '#3e5f86', '#5e6b3b'], r2 = mulberry32(5);
    for (let i = 0; i < 64; i++) {
      const x = (i % 32) * 64, y = Math.floor(i / 32) * 512, base = COL[(i * 5 + (i >> 4)) % COL.length], pale = base === '#c9b88f' || base === '#e6e1d3', ink = pale ? '#1a2340' : i % 3 ? '#f0e6c8' : '#e2b95a';
      if (i === 63) { c.fillStyle = '#ece4d0'; c.fillRect(x, y, 64, 512); c.fillStyle = 'rgba(120,100,70,0.25)'; for (let k = 0; k < 64; k += 3) c.fillRect(x + k, y, 1, 512); continue; }   // (the pages)
      c.fillStyle = base; c.fillRect(x, y, 64, 512);
      const sh = c.createLinearGradient(x, 0, x + 64, 0); sh.addColorStop(0, 'rgba(0,0,0,0.35)'); sh.addColorStop(0.3, 'rgba(255,255,255,0.14)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)'); c.fillStyle = sh; c.fillRect(x, y + 8, 64, 504);
      c.fillStyle = ink; const st = i % 4;
      if (st === 0) { for (const q of [46, 56, 440, 450]) c.fillRect(x + 4, y + q, 56, 3); } else if (st === 1) { c.fillRect(x, y + 400, 64, 44); } else if (st === 2) { c.fillRect(x + 6, y + 40, 52, 2); c.fillRect(x + 6, y + 470, 52, 2); }
      c.save(); c.translate(x + 33, y + (st === 1 ? 210 : 248)); c.rotate(Math.PI / 2); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = r2() > 0.45 ? FONT(700, 34) : FONT(600, 36, DISPLAY); c.fillText(TITLES[i % TITLES.length], 0, 0, 340); c.restore();
      if (st === 1) { c.fillStyle = base; c.font = FONT(800, 22); c.textAlign = 'center'; c.fillText('360', x + 32, y + 430); }
    }
  }) });
  SPINES.emissiveMap = SPINES.map; SPINES.emissive.setScalar(0.16);   // (the titles still read on a shelf in the shade)
  // the case
  const bw = 0.036;
  box(w - 0.02, h - 0.06, 0.012, M.woodDark, 0, h / 2 + 0.02, 0.008, g);
  for (const s of [-1, 1]) box(bw, h, D, M.wood, s * (w / 2 - bw / 2), h / 2, D / 2, g);
  box(w + 0.03, 0.036, D + 0.025, M.wood, 0, h + 0.002, D / 2 + 0.008, g);
  box(w - 2 * bw, 0.07, 0.02, M.woodDark, 0, 0.035, D - 0.04, g);
  const y0 = 0.07, step = (h - y0) / n, bays = Math.max(1, Math.round(w / 1.15)), bay = (w - 2 * bw) / bays;
  for (let i = 0; i < n; i++) box(w - 2 * bw, 0.026, D - 0.02, M.wood, 0, y0 + i * step + 0.013, D / 2 - 0.004, g);
  for (let b = 1; b < bays; b++) box(0.024, h - y0 - 0.02, D - 0.02, M.wood, -w / 2 + bw + b * bay, y0 + (h - y0) / 2, D / 2 - 0.004, g);
  // the books: [pos, normal, uv] quads, all in one
  const P = [], N = [], U = [], v = new THREE.Vector3(), nn = new THREE.Vector3(), mt = new THREE.Matrix4();
  const cell = (i, a, b) => [((i % 32) + 0.04 + a * 0.92) / 32, 1 - (Math.floor(i / 32) + 0.01 + (1 - b) * 0.98) / 2];
  const book = (id, t, bh, d, m) => {   // (its spine at +z; the origin at its foot, middle of its thickness, back at z 0)
    const x = t / 2, F = [[[-x, 0, d], [x, 0, d], [x, bh, d], [-x, bh, d], [0, 0, 1], id, 0], [[x, 0, d], [x, 0, 0], [x, bh, 0], [x, bh, d], [1, 0, 0], id, 1], [[-x, 0, 0], [-x, 0, d], [-x, bh, d], [-x, bh, 0], [-1, 0, 0], id, 1], [[-x, bh, d], [x, bh, d], [x, bh, 0], [-x, bh, 0], [0, 1, 0], 63, 0]];
    for (const [a, b, c, e, nr, cl, flat] of F) {
      const q = [a, b, c, e], uv = flat ? [cell(cl, 0.1, 0.03), cell(cl, 0.12, 0.03), cell(cl, 0.12, 0.05), cell(cl, 0.1, 0.05)] : [cell(cl, 0, 0), cell(cl, 1, 0), cell(cl, 1, 1), cell(cl, 0, 1)];
      nn.set(...nr).transformDirection(m);
      for (const i of [0, 1, 2, 0, 2, 3]) { v.set(...q[i]).applyMatrix4(m); P.push(v.x, v.y, v.z); N.push(nn.x, nn.y, nn.z); U.push(...uv[i]); }
    }
  };
  for (let i = 0; i < n; i++) for (let b = 0; b < bays; b++) {
    const sy = y0 + i * step + 0.026, xa = -w / 2 + bw + b * bay + 0.018, xb = xa + bay - 0.036, room = step - 0.05;
    let x = xa; const end = xb - (R() < 0.45 ? 0.12 + R() * 0.2 : 0.01);
    const keep = show.filter((q) => q.shelf === i).map((q) => [q.at - q.w / 2, q.at + q.w / 2]);
    let set = 0, id = 0, sh = 0;
    while (x < end - 0.02) {
      const hit = keep.find(([a, z2]) => x + 0.05 > a && x < z2); if (hit) { x = hit[1]; set = 0; continue; }
      if (R() < 0.035 && x + 0.27 < end && !keep.some(([a]) => a > x && a < x + 0.28)) {   // a pile lying flat, the spines out
        let yy = sy; for (let q = 0; q < 3 + R() * 2; q++) { const t = 0.024 + R() * 0.022; if (yy + t > sy + room) break; mt.makeRotationZ(Math.PI / 2).setPosition(x + 0.245 + R() * 0.01, yy + t / 2, 0.05); book((R() * 63) | 0, t, 0.225, 0.2, mt); yy += t; }
        x += 0.262; continue;
      }
      if (set <= 0) { set = R() < 0.25 ? 3 + ((R() * 4) | 0) : 1; id = (R() * 63) | 0; sh = Math.min(room, room * (0.68 + R() * 0.3), 0.33); }   // (a set: the same book in a row)
      set--;
      const t = 0.022 + (id % 7) * 0.0045, d = 0.2 + (id % 5) * 0.012, lean = x + 0.12 > end && R() < 0.7 ? 0.14 : 0;
      if (x + t > xb) break;
      mt.makeRotationZ(lean).setPosition(x + t / 2 + (lean ? sh * 0.14 : 0), sy, 0.045 + (id % 3) * 0.004); if (x + t + (lean ? sh * 0.15 : 0) < xb) book(id, t, sh, d, mt);
      x += t + 0.0012 + (lean ? 0.004 : 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  mesh(geo, SPINES, 0, 0, 0, g);
  const blob = new THREE.Mesh(BLOB_GEO, blobMat()); blob.scale.set(w * 1.12, 1, D * 2.1); blob.position.set(0, 0.012, D * 0.62); blob.renderOrder = 1; blob.userData.blob = true; g.add(blob);
  const o = asProp(g);
  for (const q of show) q.put(o, q.at, y0 + q.shelf * step + 0.027, D / 2 + 0.02);
  return o;
}
/** the same, stood against a wall: (wx, wz) the wall's line and the case's middle along it */
function wallCase(wx, wz, w, h, n, facing, opts) {
  const [nx, nz] = FACE_N[facing], c = bookCase(w, h, n, opts);
  c.position.set(wx + nx * 0.012, 0, wz + nz * 0.012); c.rotation.y = Math.atan2(nx, nz); scene.add(c); return c;
}
const showTrophy = (h = 0.24) => (p, x, y, z) => prop('sand_trophy', x, y, z, 0.3, { y: h }, p);
const showGlobe = (h = 0.27) => (p, x, y, z) => deskGlobe(x, y, z, 0.2, h, p);
const showCessna = (l = 0.3, yaw = 0.7) => (p, x, y, z) => prop('c180', x, y, z, yaw, { x: l }, p);
/** the first-floor library's two cases (baked as plain blocks: cut out of the bake, LIB_CUTS), and the Learning Centre's */
function betterLibrary() {
  const outer = scene, g = new THREE.Group(); g.name = 'library-cases'; g.userData.dynamic = true; g.position.y = STOREY; outer.add(g); scene = g;
  try {
    wallCase(11.3, FF.back, 2.3, 2.12, 6, '+z', { seed: 4, show: [{ shelf: 4, at: -0.75, w: 0.34, put: showGlobe() }] });
    wallCase(FF.x1, -19.2, 3.6, 2.12, 6, '-x', { seed: 9, show: [{ shelf: 3, at: 0.55, w: 0.4, put: showCessna() }, { shelf: 4, at: -1.2, w: 0.3, put: showTrophy() }] });
  } finally { scene = outer; }
}

function airliner({ tail = M.paintNavy, stripe: stripeMat = M.paintCyan, gear = false, lights = false } = {}) {
  if (PROPS.display_737 && !gear && !lights) return displayJet();
  const g = new THREE.Group();
  const L = 0.95, R = 0.05;
  const prof = [[0, 0], [0.012, 0.004], [0.028, 0.06], [0.045, 0.18], [R, 0.3], [R, 0.78], [0.046, 0.86], [0.034, 0.92], [0.018, 0.96], [0.006, 0.985], [0, 0.99]]
    .map(([r, y]) => new THREE.Vector2(r, y * L));
  const fus = mesh(new THREE.LatheGeometry(prof, 40), M.paint, -L / 2, 0, 0, g);
  fus.rotation.z = -Math.PI / 2;
  // cyan cheatline on both sides
  for (const side of [0, Math.PI]) {
    const stripe = mesh(new THREE.CylinderGeometry(R * 1.006, R * 1.006, L * 0.46, 24, 1, true, side + Math.PI * 0.45, Math.PI * 0.1), stripeMat, L * 0.06, 0, 0, g, { cast: false });
    stripe.rotation.z = -Math.PI / 2;
  }
  // cockpit windows
  for (const z of [-1, 1]) box(0.03, 0.008, 0.012, M.metalDark, L * 0.43, 0.022, z * 0.024, g, { cast: false });

  const flat = (pts, depth, mat) => {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), { depth, bevelEnabled: false });
    geo.translate(0, 0, -depth / 2);
    return new THREE.Mesh(geo, mat);
  };
  for (const side of [-1, 1]) {
    // swept wing, thin in y, with a touch of dihedral
    const wing = flat([[0.08, 0], [-0.13, side * 0.47], [-0.19, side * 0.47], [-0.1, 0]], 0.008, M.paint);
    wing.geometry.rotateX(Math.PI / 2);
    wing.position.set(0, -0.025, 0);
    wing.rotation.x = side * 0.07;
    add(wing, g);
    const wl = flat([[-0.14, 0], [-0.17, 0.055], [-0.19, 0.055], [-0.19, 0]], 0.004, tail);
    wl.position.set(0, 0.005, side * 0.468);
    add(wl, g);
    // engine on a pylon
    const eng = mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.12, 24), tail, 0.05, -0.07, side * 0.16, g);
    eng.rotation.z = Math.PI / 2;
    cyl(0.019, 0.019, 0.002, M.metalDark, 0.111, -0.07, side * 0.16, g, 24).rotation.z = Math.PI / 2;
    box(0.08, 0.035, 0.008, M.paint, 0.02, -0.045, side * 0.16, g);
    // tailplane
    const tp = flat([[-0.36, 0], [-0.44, side * 0.17], [-0.47, side * 0.17], [-0.45, 0]], 0.006, M.paint);
    tp.geometry.rotateX(Math.PI / 2);
    tp.position.y = 0.012;
    add(tp, g);
  }
  // navy fin with a cyan band
  add(flat([[-0.32, 0.03], [-0.43, 0.2], [-0.47, 0.2], [-0.46, 0.03]], 0.008, tail), g);
  box(0.045, 0.014, 0.0085, stripeMat, -0.442, 0.165, 0, g);
  if (gear) {
    for (const [gx, gz] of [[0.36, 0], [0.0, -0.055], [0.0, 0.055]]) {
      cyl(0.0035, 0.0035, 0.05, M.metal, gx, -0.068, gz, g, 8);
      for (const dz of [-0.008, 0.008]) cyl(0.012, 0.012, 0.007, M.leather, gx, -0.093, gz + dz, g, 14).rotation.x = Math.PI / 2;
    }
  }
  if (lights) {
    const red = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    for (const y of [0.053, -0.053]) blinker(mesh(new THREE.SphereGeometry(0.004, 8, 6), red, 0, y, 0, g, { cast: false }), 1.2, y > 0 ? 0 : 0.5, 0.15);
    mesh(new THREE.SphereGeometry(0.003, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2a1a }), -0.19, -0.02, -0.47, g, { cast: false }).userData.keep = true;
    mesh(new THREE.SphereGeometry(0.003, 6, 4), new THREE.MeshBasicMaterial({ color: 0x2aff6a }), -0.19, -0.02, 0.47, g, { cast: false }).userData.keep = true;
    blinker(glowPoints([[-0.19, -0.02, -0.47], [-0.19, -0.02, 0.47]], 0xffffff, 4, g), 1.0, 0.3, 0.08);
    blinker(glowPoints([[0, 0.053, 0]], 0xff3a20, 3, g), 1.2, 0, 0.15);
    glowPoints([[0.47, -0.03, 0]], 0xfff1d6, 7, g); // landing light
  }
  return g;
}

/* ---------- Entry point ---------- */
/**
 * Build the whole school into a new group and return it with its moving parts.
 * The group is built at the origin (the baked lobby is matched in building space), then the caller places it.
 */

// ---------------------------------------------------------------- the interior's finish (the new design)
/** After the bake has matched its parts: the ceilings an even tone (the bake left them blotchy and grey, darkest
 *  between the light panels) and a lighter carpet tile on the floors that had the dark slate one. The baked parts'
 *  own materials are changed, not the live ones (whose look is what the bake matches parts by). */
function finishInterior() {
  const baked = scene.getObjectByName('lobby-baked');
  if (!baked) return;
  const even = new Map(), carpets = new Map();
  const tile = canvasTex(512, 512, (g, w, h) => {
    // 50 cm tiles laid quarter-turned, so the pile catches the light two ways (only just); a fine loop texture in each
    const n = 2, t = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const turn = (i + j) % 2, k = turn ? 0 : 3;
      g.fillStyle = `rgb(${84 + k},${94 + k},${118 + k})`; g.fillRect(i * t, j * t, t, t);
      g.strokeStyle = turn ? 'rgba(40,48,70,0.12)' : 'rgba(150,162,190,0.09)'; g.lineWidth = 1;
      for (let q = 3; q < t; q += 4) { g.beginPath(); if (turn) { g.moveTo(i * t + q, j * t); g.lineTo(i * t + q, j * t + t); } else { g.moveTo(i * t, j * t + q); g.lineTo(i * t + t, j * t + q); } g.stroke(); }
    }
    speckle(g, w, h, 9000, ['#6b7898', '#3e4862', '#7d89a6'], 0.35, [1, 2]);
    g.fillStyle = 'rgba(30,36,52,0.18)'; for (let i = 0; i <= n; i++) { g.fillRect(i * t - 1, 0, 2, h); g.fillRect(0, i * t - 1, w, 2); }
  });
  // (the rooms' plain painted walls: the bake's smudges show on them too; less evened than the ceilings)
  const PLAIN_WALLS = new Set(['ebe8e2', 'e9e6df']);
  const evened = (mat, level, keep, key) => {
    if (!even.has(mat)) {
      const c = mat.clone();
      // the bake's light kept to `keep`, the rest an even level (as a lit office ceiling or wall reads)
      c.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI', `mix( vec3( ${level.toFixed(2)} ), lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI, ${keep.toFixed(2)} )`); };
      c.customProgramCacheKey = () => key;
      even.set(mat, c);
    }
    return even.get(mat);
  };
  baked.traverse((o) => {
    const src = o.userData.src;
    if (!o.isMesh || !src) return;
    if (src === M.ceiling) o.material = evened(o.material, 0.8, 0.45, 'ceiling-even');
    else if (!src.map && src.color && PLAIN_WALLS.has(src.color.getHexString())) o.material = evened(o.material, 0.78, 0.55, 'wall-even');
    // the founder's "what we started" board, navy on his navy wall: the bake left it in the dark; shown evenly lit
    else if (src.map && src.map.image && src.map.image === RT?.since?.image) o.material = new THREE.MeshBasicMaterial({ map: src.map, color: 0xe6e6e6 });
    else if (CARPET.includes(src) && src.map) {
      if (!carpets.has(o.material)) {
        const c = o.material.clone(), t = repeatOf(tile, src.map.repeat.x, src.map.repeat.y);
        c.map = t; carpets.set(o.material, c);
      }
      o.material = carpets.get(o.material);
    }
  });
}

/** Posters, a route map and an acoustic slat wall for the first floor's two rooms (they came after the bake: their
 *  own dynamic group, lit live, a little glow of their own so they read without the rooms' retired lights) */
function buildWallArt() {
  const g = new THREE.Group(); g.userData.dynamic = true; g.name = 'wall-art'; g.position.y = LIFT.ff; scene.add(g);
  const { x0, mid, studyBack } = FF;
  const NAVY = '#111c44', CYAN = '#00a2e5', SKY = '#4cc3f2', INK = '#f2f4f8';
  const artTex = (w, h, draw) => canvasTex(w, h, draw, { k: LOW_MEM ? 1 : 2 });   // (twice the pixels: read up close)
  const art = (tex, w, h, x, y, z, facing, frame = true) => {
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.42 });
    const n = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] }[facing];
    if (frame) box(n[0] ? 0.035 : w + 0.06, h + 0.06, n[0] ? w + 0.06 : 0.035, M.frameBlack, x + n[0] * 0.018, y, z + n[1] * 0.018, g, { cast: false, receive: true });
    return panel(w, h, mat, x + n[0] * 0.04, y, z + n[1] * 0.04, facing, g);
  };
  const title = (c, w, kicker, head, dark = true) => {
    c.fillStyle = dark ? SKY : CYAN; c.font = FONT(600, 20, "'JetBrains Mono', monospace"); c.letterSpacing = '5px'; c.fillText(kicker, 44, 66); c.letterSpacing = '0px';
    c.fillStyle = dark ? INK : NAVY; c.font = FONT(500, 46, DISPLAY); c.fillText(head, 44, 124);
    c.fillStyle = CYAN; c.fillRect(44, 146, 70, 5);
  };

  // ---- the phonetic alphabet
  const phonetic = artTex(600, 840, (c, w, h) => {
    c.fillStyle = NAVY; c.fillRect(0, 0, w, h);
    title(c, w, 'RADIOTELEPHONY', 'Say it clearly');
    const words = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett', 'Kilo', 'Lima', 'Mike', 'November', 'Oscar', 'Papa', 'Quebec', 'Romeo', 'Sierra', 'Tango', 'Uniform', 'Victor', 'Whiskey', 'X-ray', 'Yankee', 'Zulu'];
    words.forEach((wd, i) => {
      const col = (i / 13) | 0, row = i % 13, x = 44 + col * 270, y = 190 + row * 42;
      c.fillStyle = CYAN; c.fillRect(x, y, 34, 32);
      c.fillStyle = '#fff'; c.font = FONT(700, 22); c.textAlign = 'center'; c.fillText(wd[0], x + 17, y + 24);
      c.textAlign = 'left'; c.fillStyle = INK; c.font = FONT(500, 24); c.fillText(wd, x + 48, y + 24);
    });
    c.fillStyle = 'rgba(242,244,248,0.6)'; c.font = FONT(500, 17, "'JetBrains Mono', monospace");
    c.fillText('0 ZE-RO  1 WUN  2 TOO  3 TREE  4 FOW-ER', 44, 776); c.fillText('5 FIFE  6 SIX  7 SEV-EN  8 AIT  9 NIN-ER', 44, 804);
  });
  // ---- the basic six
  const six = artTex(600, 840, (c, w, h) => {
    c.fillStyle = '#f3efe6'; c.fillRect(0, 0, w, h);
    title(c, w, 'INSTRUMENTS', 'The basic six', false);
    const R = 74, cx = [128, 300, 472], cy = [300, 560];
    const dial = (x, y) => { c.fillStyle = '#1b1d22'; c.beginPath(); c.arc(x, y, R + 8, 0, 7); c.fill(); c.fillStyle = '#0d0e11'; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill();
      c.strokeStyle = '#e8e8e8'; for (let k = 0; k < 36; k++) { const a = (k / 36) * Math.PI * 2, r0 = k % 3 ? R - 7 : R - 13; c.lineWidth = k % 3 ? 1.5 : 3; c.beginPath(); c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); c.lineTo(x + Math.cos(a) * (R - 2), y + Math.sin(a) * (R - 2)); c.stroke(); } };
    const needle = (x, y, a, len, col = '#fff', wd = 5) => { c.strokeStyle = col; c.lineWidth = wd; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); c.stroke(); c.fillStyle = '#333'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); };
    // airspeed: the coloured arcs, the needle in the green
    dial(cx[0], cy[0]);
    for (const [a0, a1, col] of [[-2.2, -0.6, '#f4f4f4'], [-1.9, 0.9, '#2fa84f'], [0.9, 1.7, '#f2c21b']]) { c.strokeStyle = col; c.lineWidth = 7; c.beginPath(); c.arc(cx[0], cy[0], R - 18, a0, a1); c.stroke(); }
    needle(cx[0], cy[0], 0.1, R - 14);
    // attitude: sky over ground, the little aircraft
    c.save(); c.beginPath(); c.arc(cx[1], cy[0], R, 0, 7); c.clip();
    c.fillStyle = '#2f7fd0'; c.fillRect(cx[1] - R, cy[0] - R, 2 * R, R + 6); c.fillStyle = '#8a5a2b'; c.fillRect(cx[1] - R, cy[0] + 6, 2 * R, R);
    c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.moveTo(cx[1] - R, cy[0] + 6); c.lineTo(cx[1] + R, cy[0] + 6); c.stroke();
    for (const k of [-1, 1]) { c.beginPath(); c.moveTo(cx[1] - 18, cy[0] + 6 + k * 22); c.lineTo(cx[1] + 18, cy[0] + 6 + k * 22); c.stroke(); }
    c.restore(); c.fillStyle = '#1b1d22'; c.beginPath(); c.arc(cx[1], cy[0], R + 8, 0, 7); c.arc(cx[1], cy[0], R, 0, 7, true); c.fill();
    c.strokeStyle = '#f2a01b'; c.lineWidth = 5; c.beginPath(); c.moveTo(cx[1] - 40, cy[0]); c.lineTo(cx[1] - 12, cy[0]); c.lineTo(cx[1], cy[0] + 10); c.lineTo(cx[1] + 12, cy[0]); c.lineTo(cx[1] + 40, cy[0]); c.stroke();
    // altimeter: numbers, two hands
    dial(cx[2], cy[0]); c.fillStyle = '#fff'; c.font = FONT(700, 18); c.textAlign = 'center';
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2; c.fillText(String(k), cx[2] + Math.cos(a) * (R - 26), cy[0] + Math.sin(a) * (R - 26) + 6); }
    needle(cx[2], cy[0], -Math.PI / 2 + 1.1, R - 32, '#fff', 7); needle(cx[2], cy[0], -Math.PI / 2 + 4.1, R - 12, '#fff', 4);
    // turn coordinator
    dial(cx[0], cy[1]); c.fillStyle = '#fff'; c.font = FONT(700, 16); c.fillText('L', cx[0] - 52, cy[1] + 34); c.fillText('R', cx[0] + 52, cy[1] + 34);
    c.fillRect(cx[0] - 44, cy[1] - 3, 88, 6); c.fillRect(cx[0] - 4, cy[1] - 16, 8, 14); c.beginPath(); c.arc(cx[0], cy[1], 9, 0, 7); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(cx[0] - 34, cy[1] + 34, 68, 14); c.fillStyle = '#111'; c.beginPath(); c.arc(cx[0], cy[1] + 41, 6, 0, 7); c.fill();
    // heading: the rose
    dial(cx[1], cy[1]); c.fillStyle = '#fff'; c.font = FONT(700, 20);
    ['N', 'E', 'S', 'W'].forEach((l, k) => { const a = (k / 4) * Math.PI * 2 - Math.PI / 2; c.fillText(l, cx[1] + Math.cos(a) * (R - 28), cy[1] + Math.sin(a) * (R - 28) + 7); });
    c.fillStyle = '#f2a01b'; c.beginPath(); c.moveTo(cx[1], cy[1] - 30); c.lineTo(cx[1] + 8, cy[1] + 10); c.lineTo(cx[1] - 8, cy[1] + 10); c.fill();
    // vertical speed
    dial(cx[2], cy[1]); c.fillStyle = '#fff'; c.font = FONT(700, 15); c.fillText('UP', cx[2] - 30, cy[1] - 24); c.fillText('DN', cx[2] - 30, cy[1] + 34);
    needle(cx[2], cy[1], Math.PI, R - 14);
    c.fillStyle = NAVY; c.font = FONT(600, 19); c.textAlign = 'center';
    [['Airspeed', 'Attitude', 'Altitude'], ['Turn', 'Heading', 'Vertical speed']].forEach((row, j) => row.forEach((t, i) => c.fillText(t, cx[i], cy[j] + R + 40)));
    c.textAlign = 'left'; c.fillStyle = '#5a6078'; c.font = FONT(500, 20); c.fillText('Scan them in this order, again and again.', 44, 790);
  });
  // ---- reading a METAR
  const metar = artTex(600, 840, (c, w, h) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    title(c, w, 'MET', 'Reading a METAR', false);
    const parts = [['VIXX', 'Station', '#00a2e5'], ['041330Z', 'Day 4, 13:30 UTC', '#7c5cff'], ['27008KT', 'Wind 270° at 8 kt', '#2fa84f'], ['6000', 'Visibility 6 km', '#f2a01b'],
      ['FEW030', 'Few clouds at 3,000 ft', '#e2553a'], ['28/14', 'Temperature 28, dew point 14', '#c0392b'], ['Q1012', 'QNH 1012 hPa', '#111c44'], ['NOSIG', 'No significant change', '#5a6078']];
    c.font = FONT(700, 22, "'JetBrains Mono', monospace"); let x = 44, y = 210;
    for (const [t, , col] of parts) { const tw = c.measureText(t + ' ').width; if (x + tw > w - 30) { x = 44; y += 46; } c.fillStyle = '#1b1d22'; c.fillText(t, x, y); c.fillStyle = col; c.fillRect(x, y + 8, c.measureText(t).width, 4); x += tw; }
    parts.forEach(([t, d, col], i) => { const yy = 360 + i * 54; c.fillStyle = col; c.fillRect(44, yy - 20, 10, 32); c.fillStyle = '#1b1d22'; c.font = FONT(700, 20, "'JetBrains Mono', monospace"); c.fillText(t, 70, yy + 4); c.fillStyle = '#5a6078'; c.font = FONT(500, 21); c.fillText(d, 220, yy + 4); });
  });
  // ---- the four forces
  const forces = artTex(600, 840, (c, w, h) => {
    c.fillStyle = NAVY; c.fillRect(0, 0, w, h);
    title(c, w, 'PRINCIPLES OF FLIGHT', 'The four forces');
    const x = 300, y = 470;
    c.fillStyle = '#e9edf4';   // an airliner seen from the side, nose to the right
    c.beginPath(); c.moveTo(x - 190, y - 6); c.quadraticCurveTo(x - 200, y + 14, x - 170, y + 16); c.lineTo(x + 150, y + 16); c.quadraticCurveTo(x + 205, y + 12, x + 210, y - 2); c.quadraticCurveTo(x + 190, y - 22, x + 140, y - 22); c.lineTo(x - 150, y - 22); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(x - 150, y - 20); c.lineTo(x - 196, y - 96); c.lineTo(x - 168, y - 96); c.lineTo(x - 112, y - 20); c.fill();
    c.fillStyle = '#b8c2d4'; c.fillRect(x - 30, y + 2, 120, 8); c.fillStyle = '#9aa6bd'; c.beginPath(); c.ellipse(x + 30, y + 22, 26, 11, 0, 0, 7); c.fill();
    const arrow = (x0, y0, x1, y1, col, label, lx, ly) => {
      c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 9; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      const a = Math.atan2(y1 - y0, x1 - x0); c.beginPath(); c.moveTo(x1 + Math.cos(a) * 18, y1 + Math.sin(a) * 18); c.lineTo(x1 + Math.cos(a + 2.4) * 22, y1 + Math.sin(a + 2.4) * 22); c.lineTo(x1 + Math.cos(a - 2.4) * 22, y1 + Math.sin(a - 2.4) * 22); c.fill();
      c.font = FONT(700, 28); c.textAlign = 'center'; c.fillText(label, lx, ly);
    };
    arrow(x, y - 30, x, y - 200, SKY, 'LIFT', x, y - 236);
    arrow(x, y + 30, x, y + 200, '#f2a01b', 'WEIGHT', x, y + 256);
    arrow(x + 220, y, x + 262, y, '#2fa84f', 'THRUST', x + 210, y - 40);
    arrow(x - 205, y, x - 250, y, '#e2553a', 'DRAG', x - 214, y - 40);
    c.textAlign = 'left'; c.fillStyle = 'rgba(242,244,248,0.7)'; c.font = FONT(500, 21); c.fillText('In steady level flight they balance.', 44, 800);
  });
  // ---- the route map: India's busiest routes out of Delhi and Mumbai, on a navy grid (no coastlines: a route board)
  const routes = artTex(1600, 600, (c, w, h) => {
    c.fillStyle = '#0d1738'; c.fillRect(0, 0, w, h);
    const L0 = 52, L1 = 112, B0 = 0, B1 = 36;   // the window: longitudes and latitudes
    const P = (lon, lat) => [80 + ((lon - L0) / (L1 - L0)) * (w - 160), 110 + (1 - (lat - B0) / (B1 - B0)) * (h - 170)];
    c.strokeStyle = 'rgba(76,195,242,0.1)'; c.lineWidth = 1;
    for (let lon = 55; lon <= 110; lon += 5) { const [x] = P(lon, 0); c.beginPath(); c.moveTo(x, 90); c.lineTo(x, h - 50); c.stroke(); }
    for (let lat = 0; lat <= 35; lat += 5) { const [, y] = P(60, lat); c.beginPath(); c.moveTo(60, y); c.lineTo(w - 60, y); c.stroke(); }
    const C = { DEL: [77.1, 28.6], BOM: [72.9, 19.1], BLR: [77.7, 13.2], MAA: [80.2, 13.0], CCU: [88.4, 22.6], HYD: [78.4, 17.2], GOI: [73.8, 15.4], AMD: [72.6, 23.1],
      COK: [76.4, 10.2], PNQ: [73.9, 18.6], LKO: [80.9, 26.8], GAU: [91.6, 26.1], DXB: [55.4, 25.3], SIN: [103.9, 1.4], BKK: [100.7, 13.7], KTM: [85.4, 27.7], CMB: [79.9, 7.2] };
    const arc = (a, b, col) => {
      const [x0, y0] = P(...C[a]), [x1, y1] = P(...C[b]), mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - Math.hypot(x1 - x0, y1 - y0) * 0.18;
      c.strokeStyle = col; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(mx, my, x1, y1); c.stroke();
    };
    for (const b of ['BOM', 'BLR', 'MAA', 'CCU', 'HYD', 'GOI', 'AMD', 'COK', 'PNQ', 'LKO', 'GAU', 'DXB', 'SIN', 'BKK', 'KTM']) arc('DEL', b, 'rgba(0,162,229,0.75)');
    for (const b of ['BLR', 'MAA', 'CCU', 'HYD', 'GOI', 'COK', 'DXB', 'SIN', 'CMB']) arc('BOM', b, 'rgba(242,194,27,0.6)');
    for (const [k, [lon, lat]] of Object.entries(C)) {
      const [x, y] = P(lon, lat), hub = k === 'DEL' || k === 'BOM';
      c.fillStyle = hub ? '#ffffff' : SKY; c.beginPath(); c.arc(x, y, hub ? 9 : 5, 0, 7); c.fill();
      c.fillStyle = hub ? '#ffffff' : 'rgba(242,244,248,0.8)'; c.font = FONT(hub ? 700 : 600, hub ? 26 : 19, "'JetBrains Mono', monospace"); c.fillText(k, x + 12, y - 8);
    }
    c.fillStyle = SKY; c.font = FONT(600, 22, "'JetBrains Mono', monospace"); c.letterSpacing = '6px'; c.fillText('ROUTE BOARD', 80, 62); c.letterSpacing = '0px';
    c.fillStyle = INK; c.font = FONT(500, 40, DISPLAY); c.fillText('Busy routes out of Delhi and Mumbai', 330, 66);
    c.fillStyle = 'rgba(0,162,229,0.9)'; c.fillRect(w - 420, h - 44, 30, 5); c.fillStyle = INK; c.font = FONT(500, 19); c.fillText('from DEL', w - 380, h - 36);
    c.fillStyle = 'rgba(242,194,27,0.9)'; c.fillRect(w - 250, h - 44, 30, 5); c.fillStyle = INK; c.fillText('from BOM', w - 210, h - 36);
  });

  // DGCA classroom: the three posters on the partition, facing the class
  art(phonetic, 1.0, 1.4, mid, 1.75, -3.3, '-x');
  art(six, 1.0, 1.4, mid, 1.75, -6.5, '-x');
  art(metar, 1.0, 1.4, mid, 1.75, -9.7, '-x');
  // ...and an acoustic wall of oak slats on navy felt behind the class display
  const felt = new THREE.MeshStandardMaterial({ color: 0x17244f, roughness: 1, emissive: 0x17244f, emissiveIntensity: 0.25 });
  panel(6.3, 3.4, felt, x0 + 0.006, 1.95, -6.9, '+x', g);
  for (let z = -3.8; z >= -10.0; z -= 0.12) box(0.018, 3.35, 0.05, M.wood, x0 + 0.014, 1.95, z, g, { cast: false, receive: true });
  // the study room: the route board over the carrels' island, the four forces by the door
  art(routes, 5.0, 1.875, 7.2, 1.85, studyBack, '+z');
  art(forces, 1.0, 1.4, 1.2, 1.75, studyBack, '+z');
}

// ---------------------------------------------------------------- the second and third floors (the campus blueprint)
/* Each a floor plate like the first floor's (FF), at STOREY * k: a corridor across the building (z UF.cn..UF.cs),
   a lift lobby off it (x UF.lx0..8, out to z UF.lz1), and the rooms either side behind numbered doors (campus.js).
   The rooms that are only doors (their page opens there) are closed doors on the corridor walls; the furnished ones
   (the simulator hall on 2F, the ATC deck on 3F) are built behind glass walls with doors that open. Built after the
   bake, in their own groups, lit live (they're in no bake yet). */
const UF = { cn: -9.2, cs: -11.6, lx0: 5.6, lz1: -13.8 };
const RIG_Z = -3.7, RIG_K = 0.74;   // (the simulators' centres, z, on 2F; their scale)
const roomOf = (code) => CAMPUS_ROOMS.find((r) => r.code === code);
/** where each room's door is, for main.js's walk to it: { code: { floor, x, z, side (+1: the door faces +z) } } */
const DOOR_SPOTS = {};
/** the ground floor's welcome centre, as the blueprint has it: three display stands before the brand wall (G-03 About
 *  Us, G-04 Why AviationSpot360?, G-05 Testimonials), the lounge and the reception desk signed as G-06 and G-07. After
 *  the bake, in a group of their own (lit live). */
function buildWelcomeCentre() {
  if (FLOORS < 3) return;
  const outer = scene, g = new THREE.Group(); g.name = 'welcome-centre'; g.userData.dynamic = true; outer.add(g);
  scene = g;
  try {
    const glow = (tex, k = 0.85) => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: k, roughness: 0.35 });
    const shell = new THREE.MeshStandardMaterial({ color: 0x18234f, roughness: 0.35, metalness: 0.3 });
    for (const [code, z] of [['G-03', -5.7], ['G-04', -7.1], ['G-05', -8.5]]) {
      const r = partByCode(code), t = new THREE.Group(); t.position.set(-7.25, 0, z); t.rotation.y = Math.PI / 2 - 0.35; scene.add(t);
      rbox(0.78, 1.95, 0.14, 0.04, shell, 0, 0.975 + 0.03, 0, t);
      box(0.6, 0.06, 0.4, M.metalDark, 0, 0.03, 0, t);
      const tex = canvasTex(480, 1100, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0e1840'); gr.addColorStop(1, '#13306a'); c.fillStyle = gr; c.fillRect(0, 0, w, h);
        c.fillStyle = '#4cc3f2'; c.font = FONT(600, 44, "'JetBrains Mono', monospace"); c.fillText(code, 40, 110);
        const words = r.name.split(' ');
        let fs = 70; c.font = FONT(500, fs, DISPLAY);
        while (fs > 40 && Math.max(...words.map((wd) => c.measureText(wd).width)) > w - 80) { fs -= 4; c.font = FONT(500, fs, DISPLAY); }
        c.fillStyle = '#f2f4f8'; let line = '', y = 230;
        for (const wd of words) { if (c.measureText(line + wd).width > w - 80 && line) { c.fillText(line.trim(), 40, y); y += fs * 1.2; line = ''; } line += wd + ' '; }
        c.fillText(line.trim(), 40, y);
        c.fillStyle = '#00a2e5'; c.fillRect(40, y + 40, 70, 6);
        c.fillStyle = 'rgba(242,244,248,0.75)'; c.font = FONT(500, 34);
        let l2 = '', y2 = y + 120;
        for (const wd of r.info.split(' ')) { if (c.measureText(l2 + wd).width > w - 80 && l2) { c.fillText(l2.trim(), 40, y2); y2 += 46; l2 = ''; } l2 += wd + ' '; }
        c.fillText(l2.trim(), 40, y2);
      });
      panel(0.68, 1.56, glow(tex), 0, 1.15, 0.072, '+z', t, { cast: false, receive: false });
      if (code === 'G-04') DOOR_SPOTS[roomOf('G-03').id] = { floor: 0, x: -7.25, z, side: 0, stand: true };
    }
    // the lounge's sign, hung over it; the desk's, on its front
    const sign = (code, name) => canvasTex(1024, 200, (c, w, h) => {
      c.fillStyle = '#0e1840'; c.fillRect(0, 0, w, h); c.fillStyle = '#4cc3f2'; c.fillRect(0, 0, 14, h);
      c.fillStyle = '#4cc3f2'; c.font = FONT(600, 46, "'JetBrains Mono', monospace"); c.textBaseline = 'middle'; c.fillText(code, 50, h / 2);
      c.fillStyle = '#f2f4f8'; c.font = FONT(600, 64); c.fillText(name, 250, h / 2 + 2, w - 290);
    });
    const ls = glow(sign('G-06', 'Community Lounge'), 0.4);
    box(2.2, 0.44, 0.05, M.frameBlack, 5.6, 2.85, -5.4, scene, { cast: false }).rotation.y = 0;
    panel(2.14, 0.41, ls, 5.6, 2.85, -5.37, '+z', scene, { cast: false, receive: false });
    panel(2.14, 0.41, ls, 5.6, 2.85, -5.43, '-z', scene, { cast: false, receive: false });
    for (const dx of [-0.9, 0.9]) box(0.012, LOBBY.h - 3.07, 0.012, M.metalDark, 5.6 + dx, (LOBBY.h + 3.07) / 2, -5.4, scene, { cast: false });
    DOOR_SPOTS.G06 = { floor: 0, x: 5.6, z: -7.6, side: 0, stand: true };
    // the reception counter is the Help & Support Centre: a plate on its front, over the cyan line
    const hs = glow(sign('G-07', 'Help & Support'), 0.3);
    box(1.5, 0.3, 0.02, M.frameBlack, 0, 0.75, -7.3 + 0.285, scene, { cast: false });
    panel(1.46, 0.285, hs, 0, 0.75, -7.3 + 0.297, '+z', scene, { cast: false, receive: false });
    DOOR_SPOTS.G07 = { floor: 0, x: 0, z: -7.3, side: 0, stand: true };

    // G-03 About: a round rug before the stands, and a glass case with a model airliner and the academy's trophies
    const rugTex = canvasTex(1024, 1024, (c, w) => {
      c.clearRect(0, 0, w, w); c.translate(w / 2, w / 2);
      c.fillStyle = '#15204a'; c.beginPath(); c.arc(0, 0, w / 2 - 4, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#00a2e5'; c.lineWidth = 10; c.beginPath(); c.arc(0, 0, w / 2 - 40, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = 'rgba(76,195,242,0.35)'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, w / 2 - 70, 0, Math.PI * 2); c.stroke();
      c.fillStyle = 'rgba(242,244,248,0.85)'; c.font = FONT(600, 46, "'JetBrains Mono', monospace"); c.textAlign = 'center';
      c.letterSpacing = '14px'; c.fillText('OUR STORY', 0, 20); c.letterSpacing = '0px';
      c.fillStyle = '#4cc3f2'; c.fillRect(-60, 50, 120, 6);
    });
    const rug = panel(3.2, 3.2, new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1, transparent: true, alphaTest: 0.5 }), -5.9, 0.009, -7.1, 'up', scene, { cast: false });
    rug.rotation.z = Math.PI / 2;
    {
      const v = new THREE.Group(); v.position.set(-6.4, 0, -10.6); v.rotation.y = Math.PI / 2 - 0.5; scene.add(v);
      rbox(1.1, 0.9, 0.6, 0.02, M.deskWhite, 0, 0.45, 0, v);
      box(1.12, 0.03, 0.62, M.paintNavy, 0, 0.915, 0, v);
      const glass = new THREE.MeshStandardMaterial({ color: 0xdfefff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false });
      box(1.08, 0.72, 0.58, glass, 0, 1.29, 0, v, { cast: false, receive: false });
      for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) box(0.02, 0.72, 0.02, M.metalDark, sx * 0.54, 1.29, sz * 0.29, v);
      box(1.1, 0.02, 0.6, M.metalDark, 0, 1.66, 0, v);
      cyl(0.006, 0.006, 0.2, M.metal, -0.15, 1.03, 0, v, 8);
      const pl = airliner(); pl.scale.setScalar(0.62); pl.position.set(-0.15, 1.16, 0); pl.rotation.set(0, 0.4, 0.06); v.add(pl);
      // two trophies and a plaque
      prop('sand_trophy', 0.33, 0.93, 0.1, 0.4, { y: 0.3 }, v); prop('sand_trophy', 0.43, 0.93, -0.12, -0.2, { y: 0.22 }, v);
      const plq = canvasTex(400, 120, (c, w, h) => { c.fillStyle = '#0e1840'; c.fillRect(0, 0, w, h); c.fillStyle = '#4cc3f2'; c.font = FONT(600, 26, "'JetBrains Mono', monospace"); c.fillText('G-03 · ABOUT US', 24, 48); c.fillStyle = '#f2f4f8'; c.font = FONT(500, 30); c.fillText('Cadets into airline cockpits', 24, 92, w - 48); });
      panel(0.5, 0.15, glow(plq, 0.4), 0, 0.62, 0.305, '+z', v, { cast: false, receive: false });
    }

    // G-06 Community Lounge: a stand to join the academy's WhatsApp groups, turned toward the way in
    kiosk(4.6, -4.4, -1.22, kioskDraw('G-06 · COMMUNITY', 'Join our WhatsApp groups', ['CPL & ATPL ground school', 'Cadet & airline prep', 'Training abroad', 'DGCA notices & updates'], '#25d366'));

    // G-07 Help & Support: a self-help kiosk beside the counter
    kiosk(2.45, -6.55, -0.35, kioskDraw('G-07 · HELP & SUPPORT', 'How can we help?', ['Courses and fees', 'Enrolment and payments', 'Technical support', 'Talk to our team']));
  } finally { scene = outer; }
  // (the first floor's Learning Centre door and corridor are built with that floor, baked: learningCentre)
}
function buildUpperFloors() {
  if (FLOORS < 3) return;
  for (let k = 2; k < FLOORS; k++) {
    const outer = scene, g = new THREE.Group(); g.position.y = STOREY * k; g.name = `floor-${k}`; g.userData.dynamic = true; outer.add(g);
    scene = g;
    try { (k === 2 ? secondFloor : thirdFloor)(k); } finally { scene = outer; }
    solidShadows(g);
  }
}
/** every wall, floor and ceiling of a group shadows what's behind it, both faces: the sun stays out of the corridors */
function solidShadows(g) {
  g.traverse((o) => {
    if (!o.isMesh) return;
    const mats = [].concat(o.material);
    if (mats.some((m) => m === M.glass || m.transparent)) { o.castShadow = false; return; }
    o.castShadow = true; o.receiveShadow = true;
    for (const m of mats) if (m.side === THREE.FrontSide && !m.userData.campusShadow) { m.shadowSide = THREE.DoubleSide; m.userData.campusShadow = true; }
  });
}
/** the ground floor's two wings: G-08 Careers (left), G-09 Sponsors & Partners (right), each behind the lobby's side
 *  wall, their windows the facade's. Lit live, like the upper floors */
function groundWings() {
  if (FLOORS < 3) return;
  const outer = scene, g = new THREE.Group(); g.name = 'ground-wings'; g.userData.dynamic = true; outer.add(g);
  scene = g;
  try { careersRoom(wingShell('G-08', -1, -14.0)); sponsorsRoom(wingShell('G-09', 1, -9.4)); } finally { scene = outer; }
  warmRoom(g);
  solidShadows(g);
}
/** the lamps' light in a live-lit room, without a lamp: its plain surfaces (walls, ceiling, white furniture) give off
 *  a little of their own colour, warmed, so the room sits with the baked lobby next to it, not in the sky's cold fill */
const LAMP = new THREE.Color(0xffdfb4);
function warmRoom(g, k = 0.2) {
  const plain = [M.ceiling, M.deskWhite, M.featureWall, M.paper, M.potLight, M.paintNavy, M.paint], made = new Map();
  g.traverse((o) => {
    if (!o.isMesh || !plain.includes(o.material)) return;
    for (let a = o; a && a !== g; a = a.parent) if (PROP_INST.includes(a)) return;   // (the models: their room's probe lights them)
    if (!made.has(o.material)) { const c = o.material.clone(); c.emissive.copy(c.color).multiply(LAMP); c.emissiveIntensity = k; made.set(o.material, c); }
    o.material = made.get(o.material);
  });
}
/** a wall's paint in such a room: brightest at head height, falling off to the floor and the ceiling (wall shapes'
 *  UVs are in metres) */
function lampWall(color, h, k = 0.24) {
  const t = canvasTex(8, 256, (c, w, hh) => { const gr = c.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#b9b9b9'); gr.addColorStop(0.3, '#ffffff'); gr.addColorStop(0.62, '#ececec'); gr.addColorStop(1, '#8a8a8a'); c.fillStyle = gr; c.fillRect(0, 0, w, hh); });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1 / h);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide, emissiveMap: t, emissiveIntensity: k });
  m.emissive.set(color).multiply(LAMP);
  return m;
}
/** a wing's room: floor, ceiling, lights, walls, the facade's two windows from inside, and its door off the lobby */
function wingShell(code, side, back) {
  const r = roomOf(code), door = WINGS[r.id], { h, x1, front } = FF, xw = WINGS.wall;
  const xa = side < 0 ? -x1 : xw, xb = side < 0 ? -xw : x1, inward = side < 0 ? '+x' : '-x', outward = side < 0 ? '-x' : '+x';
  const wall = lampWall(0xeee6d8, h);
  const win = [9.6, 12.4].map((x) => [side * x - 1.1, side * x + 1.1, 0.6, 3.2]);
  roomPlate(xa, xb, front, back, new THREE.MeshStandardMaterial(side < 0 ? { map: RT.carpet, roughness: 1 } : { map: RT.planks, roughness: 0.85 }), { lamp: 0.16 });
  wallAlongX(xa, xb, front, h, '-z', win, wall);
  wallAlongX(xa, xb, back, h, '+z', [], wall);
  wallAlongZ(side * x1, front, back, h, inward, [], wall);
  wallAlongZ(side * xw, front, back, h, outward, [[door.z - DOOR_W / 2, door.z + DOOR_W / 2, 0, DOOR_H]], wall);
  // the window reveals, out to the glass
  for (const [a, b] of win) {
    const cx = (a + b) / 2, d = -front, z = front / 2;
    box(b - a + 0.06, 0.04, d + 0.1, M.deskWhite, cx, 0.58, z - 0.05);
    box(b - a + 0.06, 0.04, d, wall, cx, 3.22, z);
    for (const x of [a - 0.02, b + 0.02]) box(0.04, 2.6, d, wall, x, 1.9, z);
  }
  // the doorway through the wall's thickness, and the door, hung on the lobby's side
  const dx = side * (LOBBY.x1 + xw) / 2, t = xw - LOBBY.x1 + 0.03;
  for (const s of [-1, 1]) box(t, DOOR_H, 0.03, M.frameBlack, dx, DOOR_H / 2, door.z + s * (DOOR_W / 2 + 0.013));
  box(t, 0.03, DOOR_W + 0.05, M.frameBlack, dx, DOOR_H + 0.013, door.z);
  box(t + 0.02, 0.012, DOOR_W, M.metalDark, dx, 0.006, door.z, scene, { cast: false });
  roomDoor(r.id, r.name, side * (LOBBY.x1 - 0.012), door.z, inward, r.code);
  DOOR_SPOTS[r.id] = { floor: 0, x: door.x, z: door.z, side: 0 };
  // skirting: the long outside wall, the back, the lobby wall either side of the door
  const sk = (za, zb, x) => box(0.015, 0.09, za - zb, M.skirting, x, 0.045, (za + zb) / 2);
  sk(front, back, side * (x1 - 0.015));
  sk(front, door.z + DOOR_W / 2 + 0.03, side * (xw + 0.015)); sk(door.z - DOOR_W / 2 - 0.03, back, side * (xw + 0.015));
  box(xb - xa, 0.09, 0.015, M.skirting, (xa + xb) / 2, 0.045, back + 0.015);
  return { r, xa, xb, front, back, h, wall };
}
const boardItems = (list) => list.map(([t, , short]) => [t, short]);
/** G-08 Careers: the board of what we look for, a round table to talk at, how to apply; behind glass, by the windows,
 *  the interview room */
function careersRoom({ xa, xb, front, back, h, wall }) {
  const eyebrow = 'G-08 · Careers', cx = (xa + xb) / 2, gz = -4.9;
  wallScreen(4.4, 2.15, slideDraw(eyebrow, 'Where you could fit in', boardItems(CAREER_AREAS), { cols: 2 }), xa, 1.85, -8.9, '+x', { glow: 0.5 });
  wallScreen(2.4, 1.35, slideDraw(eyebrow, 'How to join us', [['Tell us what you do', 'The form on this room’s page'], ['We read it', 'And see where it fits'], ['We talk', 'Here, or over a call']]), xb, 1.95, -8.4, '-x');
  // a sofa under the screen, a round table with four chairs, shelves and a plant at the back, the kiosk by the door
  { const s = sofa(2.2, { seats: 3 }); s.position.set(xb - 0.55, 0, -8.4); s.rotation.y = -Math.PI / 2; }
  roundTable(-11.3, -8.4, 0.62, 4, { chairR: 1.12 });
  for (const [dx, dz, a] of [[-0.18, 0.1, 0.3], [0.2, -0.14, -0.5]]) box(0.22, 0.012, 0.31, M.paper, -11.3 + dx, 0.767, -8.4 + dz).rotation.y = a;
  wallCase(-11.2, back, 2.6, 2.12, 6, '+z', { seed: 3, show: [{ shelf: 4, at: 0.65, w: 0.42, put: showCessna(0.32) }, { shelf: 3, at: -0.7, w: 0.3, put: showTrophy() }] });
  plant(xa + 0.5, back + 0.5, { height: 1.6, spread: 0.45, leaves: 80, light: true });
  kiosk(xa + 0.55, -12.3, Math.PI / 2, kioskDraw('G-08 · CAREERS', 'Introduce yourself', ['Teach', 'Mentor', 'Create', 'Support students', 'Build with us']));
  plant(xb - 0.5, -5.5, { height: 1.5, spread: 0.42, leaves: 70 });
  // the interview room: a glass wall with an opening, its desk by the windows
  const g0 = xa + 0.12, g1 = xb - 1.55, o0 = xb - 1.35, o1 = xb - 0.35;
  wallAlongX(xa, xb, gz, h, '-z', [[g0, g1, 0.12, 2.7], [o0, o1, 0, 2.7]], wall);
  wallAlongX(xa, xb, gz + 0.09, h, '+z', [[g0, g1, 0.12, 2.7], [o0, o1, 0, 2.7]], wall);
  for (const [a, b, y0] of [[g0, g1, 0.12], [o0, o1, 0]]) {
    for (const x of [a, b]) box(0.05, 2.7 - y0, 0.13, M.mullion, x, (2.7 + y0) / 2, gz + 0.045);
    box(b - a + 0.05, 0.05, 0.13, M.mullion, (a + b) / 2, 2.7, gz + 0.045);
  }
  box(g1 - g0, 0.05, 0.13, M.mullion, (g0 + g1) / 2, 0.12, gz + 0.045);
  for (const k of [1, 2]) box(0.04, 2.58, 0.06, M.mullion, g0 + (g1 - g0) * k / 3, 1.41, gz + 0.045);
  panel(g1 - g0, 2.58, M.glass, (g0 + g1) / 2, 1.41, gz + 0.045, '-z', scene, { cast: false, receive: false });
  const tag = canvasTex(900, 160, (c, w, hh) => { c.fillStyle = '#0e1840'; c.fillRect(0, 0, w, hh); c.fillStyle = '#4cc3f2'; c.fillRect(0, 0, 12, hh); c.fillStyle = '#f2f4f8'; c.font = FONT(600, 70); c.textBaseline = 'middle'; c.fillText('Interview room', 60, hh / 2 + 4); });
  box(1.5, 0.3, 0.03, M.frameBlack, cx - 0.7, 3.2, gz - 0.02);
  panel(1.46, 0.26, new THREE.MeshStandardMaterial({ map: tag, emissive: 0xffffff, emissiveMap: tag, emissiveIntensity: 0.35, roughness: 0.7 }), cx - 0.7, 3.2, gz - 0.04, '-z', scene, { cast: false, receive: false });
  desk(-11.4, -2.5, 1.7, 0.8, Math.PI);
  deskMonitor(-11.95, -2.6, 0.25);
  box(0.22, 0.012, 0.31, M.paper, -11.1, 0.777, -2.5);
  prop('sand_trophy', -12.05, 0.77, -2.95, 0.4, { y: 0.2 }); prop('prop_headset', -10.8, 0.77, -2.75, 0.5, { y: 0.17 });
  chairAt(-11.4, -1.65, -11.4, -5);
  chairAt(-11.9, -3.6, -11.6, -2); chairAt(-10.9, -3.6, -11.2, -2);
  plant(xa + 0.5, front - 0.6, { height: 1.4, spread: 0.4, leaves: 70, light: true });
}
/** G-09 Sponsors & Partners: the wall of supporters (its frames free until there are names: PARTNERS in campus.js), a
 *  corner to sit and talk by the windows, a table for a meeting, the ways to help */
function sponsorsRoom({ xa, xb, front, back }) {
  const eyebrow = 'G-09 · Sponsors & Partners', wz = -4.7, ww = 5.0;
  // the wall: a navy panel, its heading, eight frames
  box(0.05, 2.9, ww, M.featureWall, xb - 0.025, 1.65, wz);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) box(0.05, 2.9, 0.045, M.wood, xb - 0.03, 1.65, wz + s * (ww / 2 + 0.06 + i * 0.1));
  const head = canvasTex(2048, 300, (c, w, hh) => {
    c.fillStyle = '#111c44'; c.fillRect(0, 0, w, hh);
    c.fillStyle = '#4cc3f2'; c.font = FONT(600, 44, "'JetBrains Mono', monospace"); c.fillText('SPONSORS & PARTNERS', 20, 70);
    c.fillStyle = '#f2f4f8'; c.font = FONT(500, 120, DISPLAY); c.fillText(PARTNERS.length ? 'The people behind our students' : 'Be the first name on this wall', 16, 210, w - 40);
    c.fillStyle = '#00a2e5'; c.fillRect(20, 260, 150, 10);
  });
  const lit = (tex, k) => new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: k, roughness: 0.6 });
  panel(4.5, 4.5 * 300 / 2048, lit(head, 0.5), xb - 0.056, 2.66, wz, '-x', scene, { cast: false, receive: false });
  const free = canvasTex(512, 320, (c, w, hh) => {
    c.fillStyle = '#f4f1ea'; c.fillRect(0, 0, w, hh);
    c.strokeStyle = '#a9b4c6'; c.lineWidth = 4; c.setLineDash([16, 12]); c.strokeRect(28, 28, w - 56, hh - 56);
    c.fillStyle = '#5d6b86'; c.font = FONT(500, 46, DISPLAY); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Your name here', w / 2, hh / 2);
  });
  for (let i = 0; i < 8; i++) {
    const p = PARTNERS[i], z = wz + 1.7 - (i % 4) * 1.133, y = i < 4 ? 1.82 : 1.02;
    const tex = p ? canvasTex(512, 320, (c, w, hh) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, hh); c.fillStyle = '#111c44'; c.font = FONT(700, 54); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(p.name, w / 2, hh / 2, w - 50); }) : free;
    box(0.04, 0.68, 1.03, M.frameBlack, xb - 0.07, y, z);
    panel(0.97, 0.62, lit(tex, 0.28), xb - 0.094, y, z, '-x', scene, { cast: false, receive: false });
  }
  // the ways to help, on the back wall over the meeting table
  wallScreen(3.4, 1.72, slideDraw(eyebrow, 'Ways to support us', boardItems(SPONSOR_WAYS), { cols: 2 }), (xa + xb) / 2, 1.85, back, '+z');
  roundTable(11.0, -7.35, 0.62, 4, { chairR: 1.12 });
  box(0.3, 0.02, 0.22, M.paintNavy, 10.85, 0.77, -7.3).rotation.y = 0.3;
  // by the windows: a sofa, an armchair, a coffee table on a rug; an airliner taking off from its plinth
  const rug = panel(3.0, 2.3, M.rug, 10.6, 0.012, -2.0, 'up'); rug.receiveShadow = true;
  { const s = sofa(2.2, { seats: 3, accent: true }); s.position.set(10.6, 0, -1.0); s.rotation.y = Math.PI; }
  { const a = sofa(0.9, { seats: 1 }); a.position.set(9.0, 0, -2.6); a.rotation.y = 1.15; }
  if (FURN.coffee_table) placeFurn('coffee_table', 10.6, 0, -2.3); else cyl(0.45, 0.45, 0.42, M.wood, 10.6, 0.21, -2.3, scene, 40);
  rbox(0.62, 0.95, 0.62, 0.02, M.deskWhite, 12.85, 0.475, -1.15);
  box(0.64, 0.03, 0.64, M.paintNavy, 12.85, 0.965, -1.15);
  cyl(0.008, 0.008, 0.36, M.metal, 12.85, 1.16, -1.15, scene, 8);
  { const pl = airliner(); pl.scale.setScalar(0.85); pl.position.set(12.85, 1.36, -1.15); pl.rotation.set(0, Math.PI * 0.8, 0.2); scene.add(pl); }
  kiosk(xa + 0.5, -7.3, Math.PI / 2, kioskDraw('G-09 · SPONSORS', 'Come forward', ['Support a student', 'Books and equipment', 'Share your expertise', 'Back an event', 'Partner with us']));
  plant(xa + 0.45, front - 0.55, { height: 1.4, spread: 0.4, leaves: 70, light: true });
  plant(xb - 0.5, back + 0.5, { height: 1.6, spread: 0.45, leaves: 80 });
}
/** the corridor, the lift lobby and the outside walls; holesN/holesS: openings in the corridor's walls [xa, xb, y0, y1] */
function upperShell(k, { holesN = [], holesS = [], accent = 0x18234f }) {
  const { h, x0, x1, front, back } = FF, { cn, cs, lx0, lz1 } = UF, xw = LOBBY.x1;
  const wall = new THREE.MeshStandardMaterial({ color: 0xebe8e2, roughness: 0.92, side: THREE.DoubleSide });
  const tiles = M.floor.clone(); tiles.map = repeatOf(M.floor.map, (x1 - x0) / 2.4, (cn - cs) / 2.4);
  const rect = (xa, xb, za, zb, mat, y, face, parent) => panel(xb - xa, za - zb, mat, (xa + xb) / 2, y, (za + zb) / 2, face, parent);
  rect(x0, x1, cn, cs, tiles, 0.005, 'up'); rect(x0, x1, cn, cs, M.ceiling, h, 'down');
  rect(lx0, xw, cs, lz1, tiles, 0.005, 'up'); rect(lx0, xw, cs, lz1, M.ceiling, h, 'down');
  // the corridor's walls, its ends, the lift lobby's
  wallAlongX(x0, x1, cn, h, '-z', holesN, wall);
  wallAlongX(x0, lx0, cs, h, '+z', holesS, wall);
  wallAlongX(xw, x1, cs, h, '+z', [], wall);
  wallAlongZ(x0, cn, cs, h, '+x', [], wall);
  wallAlongZ(x1, cn, cs, h, '-x', [], wall);
  wallAlongZ(lx0, cs, lz1, h, '+x', [], wall);
  wallAlongX(lx0, xw, lz1, h, '+z', [], wall);
  wallAlongZ(xw, cs, lz1, h, '-x', [[LIFT.z + LIFT.door / 2, LIFT.z - LIFT.door / 2, 0, LIFT.dh]], wall);
  for (const [xa, xb, z, s] of [[x0, x1, cn, -1], [x0, lx0, cs, 1], [xw, x1, cs, 1], [lx0, xw, lz1, 1]]) box(xb - xa, 0.09, 0.015, M.skirting, (xa + xb) / 2, 0.045, z + s * 0.02);
  // the runner down the corridor (navy, the floor's accent along its edges) and the lights over it
  const runner = canvasTex(1024, 160, (c, w, hh) => {
    c.fillStyle = '#' + accent.toString(16).padStart(6, '0'); c.fillRect(0, 0, w, hh);
    c.strokeStyle = '#2b9fd0'; c.lineWidth = 5; c.strokeRect(14, 14, w - 28, hh - 28);
  });
  box(x1 - x0 - 1.2, 0.012, 1.3, new THREE.MeshStandardMaterial({ map: runner, roughness: 1 }), (x0 + x1) / 2, 0.011, (cn + cs) / 2, scene, { cast: false });
  for (let x = x0 + 1.6; x < x1 - 1; x += 3.2) {
    box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008, (cn + cs) / 2, scene, { cast: false, receive: false });
    box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, (cn + cs) / 2, scene, { cast: false, receive: false });
  }
  box(0.58, 0.01, 0.58, M.lightPanel, (lx0 + xw) / 2, h - 0.02, (cs + lz1) / 2, scene, { cast: false, receive: false });
  // the facade from inside: open where the ribbon windows are, boards under them, mullions (seen from the rooms)
  const win = [[-13.4, -4.4, 0.6, 3.8], [4.4, 13.4, 0.6, 3.8]];
  wallAlongX(x0, x1, front, h, '-z', win, wall);
  for (const [a, b2] of win) {
    box(b2 - a, 0.04, 0.3, M.deskWhite, (a + b2) / 2, 0.6, front - 0.15);
    for (let i = 0; i <= 6; i++) box(0.06, 3.2, 0.08, M.mullion, a + (b2 - a) * i / 6, 2.2, front + 0.02);
  }
  // the lift lobby: the floor's name by the lift, a plant
  const label = canvasTex(1024, 300, (g, w, hh) => {
    g.fillStyle = '#0e1840'; g.fillRect(0, 0, w, hh);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 34, "'JetBrains Mono', monospace"); g.fillText(FLOORS_INFO[k].label.toUpperCase(), 50, 80);
    g.fillStyle = '#f2f4f8'; g.font = FONT(600, 60); g.fillText(FLOORS_INFO[k].division, 50, 180, w - 100);
    g.fillStyle = '#00a2e5'; g.fillRect(0, hh - 10, w, 10);
  });
  panel(2.0, 2.0 * 300 / 1024, new THREE.MeshStandardMaterial({ map: label, emissive: 0xffffff, emissiveMap: label, emissiveIntensity: 0.3, roughness: 0.8 }), (lx0 + xw) / 2, 2.0, lz1 + 0.03, '+z');
  plant(lx0 + 0.45, lz1 + 0.45, { height: 1.4, spread: 0.45, leaves: 70, light: true });
  return wall;
}
/** a room's door on a corridor wall: hinged in an opening (open: true, for the furnished rooms) or shut against the wall */
function corridorDoor(code, x, side) {
  const r = roomOf(code), z = side > 0 ? UF.cs : UF.cn;
  roomDoor(r.id, r.name, x, z + side * 0.005, side > 0 ? '+z' : '-z', r.code);
  DOOR_SPOTS[r.id] ??= { floor: Math.round(scene.position.y / STOREY), x, z, side };
}
/** a sign hung over the corridor, both faces: a division and the way to it */
function hangingSign(x, text, accent = '#4cc3f2') {
  const tex = canvasTex(1024, 180, (g, w, h) => {
    g.fillStyle = '#0e1840'; g.fillRect(0, 0, w, h);
    g.fillStyle = accent; g.fillRect(0, 0, 14, h);
    g.fillStyle = '#f2f4f8'; g.font = FONT(600, 64); g.textBaseline = 'middle'; g.fillText(text, 50, h / 2 + 2, w - 80);
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.7 });
  const z = (UF.cn + UF.cs) / 2, y = FF.h - 0.55;
  box(2.3, 0.42, 0.05, M.frameBlack, x, y, z, scene, { cast: false });
  panel(2.24, 0.39, mat, x, y, z + 0.03, '+z', scene, { cast: false, receive: false });
  panel(2.24, 0.39, mat, x, y, z - 0.03, '-z', scene, { cast: false, receive: false });
  for (const dx of [-0.9, 0.9]) box(0.012, FF.h - y - 0.2, 0.012, M.metalDark, x + dx, (FF.h + y + 0.2) / 2, z, scene, { cast: false });
}
/** a board on a corridor's end wall (x = wallX, facing into the corridor): drawn on a canvas */
function endBoard(wallX, dir, draw, w = 2.2, hgt = 1.4) {
  const tex = canvasTex(1400, Math.round(1400 * hgt / w), draw);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.32, roughness: 0.75 });
  const z = (UF.cn + UF.cs) / 2;
  box(0.04, hgt + 0.08, w + 0.08, M.frameBlack, wallX + dir * 0.02, 1.7, z);
  panel(w, hgt, mat, wallX + dir * 0.045, 1.7, z, dir > 0 ? '+x' : '-x');
}
function directoryDraw(k) {
  return (g, w, h) => {
    g.fillStyle = '#0e1840'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 30, "'JetBrains Mono', monospace"); g.fillText(FLOORS_INFO[k].label.toUpperCase(), 60, 74);
    g.fillStyle = '#f2f4f8'; g.font = FONT(600, 52); g.fillText(FLOORS_INFO[k].division, 60, 140, w - 120);
    const rooms = CAMPUS_ROOMS.filter((r) => r.floor === FLOORS_INFO[k].key);
    const col = Math.ceil(rooms.length / 2);
    rooms.forEach((r, i) => {
      const x = 60 + (i >= col ? w / 2 : 0), y = 220 + (i % col) * Math.min(78, (h - 260) / col);
      g.fillStyle = '#4cc3f2'; g.font = FONT(600, 28, "'JetBrains Mono', monospace"); g.fillText(r.code, x, y);
      g.fillStyle = 'rgba(242,244,248,0.9)'; g.font = FONT(500, 32); g.fillText(r.name, x + 120, y, w / 2 - 200);
    });
    g.fillStyle = '#00a2e5'; g.fillRect(0, h - 10, w, 10);
  };
}

/* 2F: Airline Career & Professional Development. North of the corridor, the simulator hall (A320 and B737, F2-07,
   F2-08) behind a glass wall; then the aircraft and type-rating rooms. South, the cadet programme's rooms, the
   airline preparation rooms. */
function secondFloor(k) {
  const { h, x0, front } = FF, { cn } = UF, hx1 = -0.2;
  const glass = [-11.6, -2.2], dA = -1.4, dB = -12.4;
  const wall = upperShell(k, {
    holesN: [[glass[0], glass[1], 0.9, 3.0], dh(dA), dh(dB), dh(3.0), dh(8.6)],
    holesS: [dh(-11.2), dh(-7.0), dh(-2.6)],
  });
  // the hall's glass wall onto the corridor
  panel(glass[1] - glass[0], 2.1, M.glass, (glass[0] + glass[1]) / 2, 1.95, cn, '-z', scene, { cast: false, receive: false });
  for (let x = glass[0]; x <= glass[1] + 0.01; x += (glass[1] - glass[0]) / 6) box(0.05, 2.1, 0.06, M.mullion, x, 1.95, cn);
  for (const y of [0.9, 3.0]) box(glass[1] - glass[0], 0.05, 0.08, M.mullion, (glass[0] + glass[1]) / 2, y, cn);
  corridorDoor('F2-07', dA, -1); corridorDoor('F2-08', dB, -1);
  // north, past the hall: type rating, the question banks; south: cadet selection, the aptitude lab, interviews
  corridorDoor('F2-09', 3.0, -1); corridorDoor('F2-06', 8.6, -1);
  corridorDoor('F2-01', -11.2, 1); corridorDoor('F2-03', -7.0, 1); corridorDoor('F2-04', -2.6, 1);
  hangingSign(-7.0, 'Cadet & Airline Preparation');
  hangingSign(5.8, 'Type Rating  ·  Question Banks');
  furnishSecond(wall);
  endBoard(x0, 1, directoryDraw(k));
  // the simulator hall: a dark resin floor, a dark ceiling with the rigs' lights, its own end wall
  const resin = new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.55, metalness: 0.1 });
  const hallCeil = new THREE.MeshStandardMaterial({ color: 0x1c1f25, roughness: 0.9 });
  const wallDark = new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.85, side: THREE.DoubleSide });
  panel(hx1 - x0, front - cn, resin, (x0 + hx1) / 2, 0.006, (front + cn) / 2, 'up');
  panel(hx1 - x0, front - cn, hallCeil, (x0 + hx1) / 2, h, (front + cn) / 2, 'down');
  wallAlongZ(hx1, front, cn, h, '-x', [], wallDark);
  wallAlongZ(x0 + 0.01, front, cn, h, '+x', [], wallDark);
  // yellow-and-black safety lines round each rig's footprint
  const hazard = canvasTex(256, 32, (g, w, hh) => { g.fillStyle = '#f2c230'; g.fillRect(0, 0, w, hh); g.fillStyle = '#16181c'; for (let x = -32; x < w; x += 32) { g.beginPath(); g.moveTo(x, hh); g.lineTo(x + 16, 0); g.lineTo(x + 32, 0); g.lineTo(x + 16, hh); g.fill(); } });
  hazard.wrapS = THREE.RepeatWrapping;
  // (each rig faces east, its stair coming down toward the corridor, where you come in)
  for (const [cx, label, stripe] of [[-4.6, 'A320', '#00a2e5'], [-10.0, 'B737', '#f2a33a']]) {
    const cz = RIG_Z;
    for (const [w2, d2, ox, oz, rot] of [[3.9, 0.12, 0, 2.0, 0], [3.9, 0.12, 0, -2.0, 0], [4.0, 0.12, 1.95, 0, Math.PI / 2], [4.0, 0.12, -1.95, 0, Math.PI / 2]]) {
      const m = new THREE.MeshStandardMaterial({ map: repeatOf(hazard, w2 / 0.6, 1), roughness: 0.8 });
      const p = panel(w2, d2, m, cx + ox, 0.009, cz + oz, 'up'); p.rotation.z = rot;
    }
    const rig = simRig(cx, cz, label, stripe); rig.rotation.y = Math.PI;
    rig.scale.setScalar(RIG_K);   // (a real one stands 9 m tall: here it's sized to the storey, the cab clear of the ceiling)
  }
  // the hall's screen: what the simulators are for, said carefully (blueprint: service disclosure)
  const scr = canvasTex(1600, 900, (g, w, hh) => {
    const gr = g.createLinearGradient(0, 0, w, hh); gr.addColorStop(0, '#0b163a'); gr.addColorStop(1, '#12306b'); g.fillStyle = gr; g.fillRect(0, 0, w, hh);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 40, "'JetBrains Mono', monospace"); g.fillText('F2-07 · F2-08  SIMULATOR HALL', 90, 140);
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 110, DISPLAY); g.fillText('Airbus A320', 90, 330); g.fillText('Boeing B737', 90, 470);
    g.fillStyle = 'rgba(242,244,248,0.78)'; g.font = FONT(500, 40);
    ['Simulator familiarisation and training details, as applicable.', 'For each service we state the provider, the location,', 'its approval status and exactly what is included.'].forEach((t, i) => g.fillText(t, 90, 620 + i * 60));
    g.fillStyle = '#00a2e5'; g.fillRect(0, hh - 14, w, 14);
  });
  rbox(0.07, 1.7, 3.0, 0.02, M.frameBlack, x0 + 0.05, 2.05, -4.6);
  panel(2.9, 1.63, new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.85, roughness: 0.3 }), x0 + 0.095, 2.05, -4.6, '+x');
  // an instructor's console by each rig, a few downlights on the rigs
  for (const cx of [-4.6, -10.0]) {
    const ix = cx + 2.0, iz = -7.7;
    box(1.5, 0.05, 0.7, M.deskWhite, ix, 0.75, iz);
    for (const sx of [-0.7, 0.7]) box(0.05, 0.73, 0.66, M.metalDark, ix + sx, 0.365, iz);
    const mon = new THREE.Group(); mon.position.set(ix, 0.775, iz - 0.1); scene.add(mon);
    for (const ox of [-0.32, 0.32]) { box(0.55, 0.33, 0.03, M.metalDark, ox, 0.36, 0, mon); box(0.52, 0.3, 0.004, M.screen, ox, 0.36, 0.017, mon, { cast: false }); }
    box(0.04, 0.25, 0.04, M.metalDark, 0, 0.12, 0, mon);
    const c = officeChair(); c.position.set(ix, 0, iz + 0.75); c.rotation.y = Math.PI;
    for (const dz of [-2.2, -5.4]) box(0.5, 0.01, 0.5, M.lightPanel, cx, h - 0.02, dz, scene, { cast: false, receive: false });
  }
}
/** a full-flight simulator: the cab (white, its visual system's dark dome at the front) on six jacks over a plinth,
 *  a bridge from a stair to the cab's door at the back, its type on the side in the brand's colours */
function simRig(cx, cz, label, stripe) {
  const g = new THREE.Group(); g.position.set(cx, 0, cz); scene.add(g);
  const white = new THREE.MeshStandardMaterial({ color: 0xeef0f2, roughness: 0.42, metalness: 0.15 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x8d939b, roughness: 0.5, metalness: 0.5 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.15, metalness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.6, metalness: 0.2 });
  box(4.4, 0.24, 4.4, grey, 0, 0.12, 0, g);
  const yCab = 2.05;
  // the jacks: three pairs, from the plinth's corners up to the cab's underside
  // (a Stewart platform: the jacks leave the plinth in pairs and splay apart to the cab, each meeting the next pair's)
  const lows = [0, 1, 2].flatMap((i) => [-1, 1].map((s) => i * 2.0944 + s * 0.22)), highs = [0, 1, 2].flatMap((i) => [-1, 1].map((s) => i * 2.0944 + s * 0.8));
  for (let i = 0; i < 6; i++) {
    const a = new THREE.Vector3(Math.cos(lows[i]) * 1.8, 0.24, Math.sin(lows[i]) * 1.8);
    const b = new THREE.Vector3(Math.cos(highs[i]) * 1.2, yCab - 0.3, Math.sin(highs[i]) * 1.2);
    const mid = a.clone().lerp(b, 0.55), len1 = a.distanceTo(mid), len2 = mid.distanceTo(b);
    for (const [p, q, r, mat] of [[a, mid, 0.13, dark], [mid, b, 0.07, chrome]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, p.distanceTo(q), 14).rotateX(Math.PI / 2), mat);
      m.position.copy(p).add(q).multiplyScalar(0.5); m.lookAt(q); m.castShadow = true; g.add(m);
    }
  }
  box(2.6, 0.2, 2.6, grey, 0, yCab - 0.2, 0, g);
  // the cab, its door at the back (+z), the dome over the front (-x)
  rbox(3.0, 2.5, 3.4, 0.25, white, 0.3, yCab + 1.25, 0, g);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.75, 40, 20, Math.PI / 2, Math.PI, 0, Math.PI / 2), dark);
  dome.scale.set(1.0, 0.8, 1.05); dome.position.set(-1.1, yCab + 0.95, 0); dome.castShadow = true; g.add(dome);
  box(0.2, 0.9, 3.65, white, -1.15, yCab + 0.5, 0, g);
  box(0.8, 1.9, 0.05, grey, 0.9, yCab + 1.0, 1.72, g);                              // the door
  // the type on both sides, with a band of the stripe colour
  const decal = canvasTex(1024, 256, (c, w, hh) => {
    c.clearRect(0, 0, w, hh);
    c.fillStyle = stripe; c.fillRect(0, hh * 0.72, w, hh * 0.08);
    c.fillStyle = '#111c44'; c.font = FONT(700, 150); c.textBaseline = 'alphabetic'; c.fillText(label, 30, hh * 0.62);
    c.font = FONT(600, 34, "'JetBrains Mono', monospace"); c.fillText('AVIATIONSPOT360 · FULL FLIGHT SIMULATOR', 30, hh * 0.95, w - 60);
  });
  const dm = new THREE.MeshStandardMaterial({ map: decal, transparent: true, roughness: 0.5 });
  for (const s of [1, -1]) panel(2.6, 0.65, dm, 0.3, yCab + 1.55, s * 1.705, s > 0 ? '+z' : '-z', g, { cast: false, receive: false });
  // the stair and the bridge to the door
  const steel = new THREE.MeshStandardMaterial({ color: 0x5b626b, roughness: 0.45, metalness: 0.7 });
  box(1.0, 0.08, 1.6, steel, 0.9, yCab + 0.0, 2.55, g);                              // the bridge, at the cab's floor
  for (let i = 0; i < 9; i++) box(1.0, 0.05, 0.28, steel, 0.9, (9 - i) * yCab / 10, 3.48 + i * 0.235, g);   // (down from the bridge to the floor)
  for (const sx of [0.42, 1.38]) {
    box(0.04, 0.04, 1.6, chrome, sx, yCab + 1.0, 2.55, g);
    // (the handrail along the stair's pitch: from the top step, z 3.35 at the cab's floor, down to the last, z 5.4)
    const run = 2.08, rise = yCab;
    const beam = box(0.05, 0.2, Math.hypot(run, rise), steel, sx < 0.9 ? 0.38 : 1.42, rise / 2 - 0.09, 3.35 + run / 2, g); beam.rotation.x = Math.atan2(rise, run);   // (the stringers the treads sit on)
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, Math.hypot(run, rise), 8), chrome);
    rail.position.set(sx, rise / 2 + 0.9, 3.35 + run / 2); rail.rotation.x = -Math.atan2(run, rise); g.add(rail);
    for (const [z, y] of [[3.35, yCab], [3.35 + run, 0]]) box(0.04, 0.9, 0.04, chrome, sx, y + 0.45, z, g);
    for (const z of [1.8, 3.3]) box(0.04, 1.0, 0.04, chrome, sx, yCab + 0.5, z, g);
  }
  return g;
}

/* 3F: Global Aviation & Airside Experience. North of the corridor, the flight-training rooms (F3-01..06), the flight
   experience zone and the hangar's aircraft explorer; on the corridor's end wall the Global Flight Training Centre's
   map; south, the ATC deck behind glass, looking out over the airfield through the back of the building. */
function thirdFloor(k) {
  const { h, x0, back } = FF, { cs, lx0 } = UF, dT = -3.0;
  const gl = [[-13.0, -3.8], [-2.2, 4.8]];
  const wall = upperShell(k, { accent: 0x14324a, holesS: [...gl.map(([a, b]) => [a, b, 0.9, 3.0]), dh(dT)], holesN: [dh(-11.2), dh(-6.6), dh(-2.0), dh(5.0)] });
  for (const [a, b] of gl) {
    panel(b - a, 2.1, M.glass, (a + b) / 2, 1.95, cs, '+z', scene, { cast: false, receive: false });
    for (let x = a; x <= b + 0.01; x += (b - a) / Math.round((b - a) / 1.5)) box(0.05, 2.1, 0.06, M.mullion, x, 1.95, cs);
    for (const y of [0.9, 3.0]) box(b - a, 0.05, 0.08, M.mullion, (a + b) / 2, y, cs);
  }
  corridorDoor('ATC', dT, 1);
  corridorDoor('F3-01', -11.2, -1); corridorDoor('F3-04', -6.6, -1); corridorDoor('F3-06', -2.0, -1);
  corridorDoor('HGR', 5.0, -1);
  hangingSign(-6.6, 'Global Flight Training Centre');
  hangingSign(9.4, 'Airside Experience Zone');
  furnishThird(wall);
  endBoard(x0, 1, worldBoard, 2.6, 1.5);
  endBoard(FF.x1, -1, directoryDraw(k));
  // the ATC deck: its floor and ceiling, the glass across the back, the consoles along it
  const deck = new THREE.MeshStandardMaterial({ color: 0x3b4250, roughness: 0.7 });
  const deckCeil = new THREE.MeshStandardMaterial({ color: 0x20252d, roughness: 0.9 });
  panel(lx0 - x0, cs - back, deck, (x0 + lx0) / 2, 0.006, (cs + back) / 2, 'up');
  panel(lx0 - x0, cs - back, deckCeil, (x0 + lx0) / 2, h, (cs + back) / 2, 'down');
  const wallDark = new THREE.MeshStandardMaterial({ color: 0x2d333d, roughness: 0.85, side: THREE.DoubleSide });
  wallAlongX(x0, lx0, back, h, '+z', [[-13.4, 5.4, 0.6, 3.8]], wallDark);
  wallAlongZ(lx0 - 0.01, UF.cs, back, h, '-x', [], wallDark);
  wallAlongZ(x0 + 0.01, UF.cs, back, h, '+x', [], wallDark);
  box(18.8, 0.05, 0.3, M.frameBlack, -4.0, 0.6, back + 0.15);
  // consoles: one long run along the glass, sloped tops with radar and strip displays, chairs facing out
  const radar = canvasTex(512, 512, radarDraw), strips = canvasTex(512, 320, stripsDraw);
  const rMat = new THREE.MeshStandardMaterial({ map: radar, emissive: 0xffffff, emissiveMap: radar, emissiveIntensity: 0.9, roughness: 0.3 });
  const sMat = new THREE.MeshStandardMaterial({ map: strips, emissive: 0xffffff, emissiveMap: strips, emissiveIntensity: 0.8, roughness: 0.3 });
  const cz = back + 1.25;
  box(17.2, 0.9, 0.8, M.frameBlack, -4.2, 0.45, cz);
  const top = box(17.2, 0.05, 0.9, new THREE.MeshStandardMaterial({ color: 0x31363f, roughness: 0.4 }), -4.2, 0.92, cz + 0.05); top.rotation.x = -0.12;
  for (let i = 0; i < 6; i++) {
    const x = -11.6 + i * 2.95;
    for (const [ox, mat] of [[-0.35, rMat], [0.35, sMat]]) {
      const m = box(0.6, 0.42, 0.03, M.metalDark, x + ox, 1.2, cz - 0.22); m.rotation.x = -0.2;
      const s2 = panel(0.56, 0.38, mat, x + ox, 1.2, cz - 0.2 + 0.018, '+z', scene, { cast: false, receive: false }); s2.rotation.x = -0.2;
    }
    const c = officeChair(); c.position.set(x, 0, cz + 0.95); c.rotation.y = Math.PI;
    if (PROPS.prop_headset) prop('prop_headset', x - 0.7, 0.95, cz + 0.15, rand() * 6.28, { x: 0.19 });
  }
  // the supervisor's desk behind, a big screen on the end wall, binoculars on the console
  box(2.4, 0.05, 0.9, M.deskWhite, -4.0, 0.76, back + 4.4);
  box(2.3, 0.72, 0.05, M.metalDark, -4.0, 0.38, back + 4.82);
  { const c = officeChair(); c.position.set(-4.0, 0, back + 5.1); c.rotation.y = Math.PI; }
  rbox(0.07, 1.6, 2.8, 0.02, M.frameBlack, x0 + 0.05, 2.05, (cs + back) / 2);
  const big = canvasTex(1600, 900, (g, w, hh) => {
    radarDraw(g, hh, hh); g.fillStyle = '#071019'; g.fillRect(hh, 0, w - hh, hh);
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 38, "'JetBrains Mono', monospace"); g.fillText('ATC TOWER · EDUCATIONAL', hh + 60, 120);
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 64); ['Identify aircraft', 'Find the runway in use', 'Follow the taxiways', 'Listen to the calls'].forEach((t, i) => g.fillText(t, hh + 60, 260 + i * 110, w - hh - 100));
    g.fillStyle = 'rgba(242,244,248,0.6)'; g.font = FONT(500, 30); g.fillText('For learning only: not an operational ATC system.', hh + 60, hh - 60, w - hh - 100);
  });
  panel(2.7, 1.52, new THREE.MeshStandardMaterial({ map: big, emissive: 0xffffff, emissiveMap: big, emissiveIntensity: 0.85, roughness: 0.3 }), x0 + 0.095, 2.05, (cs + back) / 2, '+x');
  for (const x of [-9.0, 1.5]) { const b = new THREE.Group(); b.position.set(x, 0.98, cz + 0.1); scene.add(b); for (const ox of [-0.05, 0.05]) cyl(0.03, 0.035, 0.16, M.metalDark, ox, 0.03, 0, b, 12).rotation.x = Math.PI / 2; }
  for (let x = -11; x <= 3; x += 3.5) box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, back + 4.5, scene, { cast: false, receive: false });
  plant(lx0 - 0.5, cs - 0.5, { height: 1.5, spread: 0.45, leaves: 70 });
}
function radarDraw(g, w, h) {
  g.fillStyle = '#04100c'; g.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.46;
  g.strokeStyle = 'rgba(80,220,140,0.45)'; g.lineWidth = Math.max(1, w / 300);
  for (let i = 1; i <= 4; i++) { g.beginPath(); g.arc(cx, cy, R * i / 4, 0, Math.PI * 2); g.stroke(); }
  for (let a = 0; a < 12; a++) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a * Math.PI / 6) * R, cy + Math.sin(a * Math.PI / 6) * R); g.stroke(); }
  const sw = g.createRadialGradient(cx, cy, 0, cx, cy, R); sw.addColorStop(0, 'rgba(80,255,150,0.35)'); sw.addColorStop(1, 'rgba(80,255,150,0)');
  g.fillStyle = sw; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -0.2, 0.55); g.fill();
  g.fillStyle = '#7dffb0'; g.font = `${Math.round(w / 34)}px monospace`;
  for (let i = 0; i < 7; i++) { const a = rand() * 6.28, r = R * (0.25 + rand() * 0.7), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; g.fillRect(x - w / 120, y - w / 120, w / 60, w / 60); g.fillText(['AXB', 'IGO', 'AIC', 'VTI', 'QP', 'SEJ', 'UK'][i] + (100 + ((rand() * 899) | 0)), x + w / 50, y - w / 80); }
}
function stripsDraw(g, w, h) {
  g.fillStyle = '#0b1118'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) {
    const y = 12 + i * 50; g.fillStyle = i % 2 ? '#e9e2c8' : '#d8e6f0'; g.fillRect(12, y, w - 24, 42);
    g.fillStyle = '#1a2230'; g.font = '600 24px monospace'; g.fillText(['IGO 6E214  A320', 'AIC AI805  A21N', 'VTI UK937  A20N', 'AXB IX112  B38M', 'QP 1407   B38M', 'SEJ SG161  B738'][i], 24, y + 29);
  }
}
function worldBoard(g, w, h) {
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0b163a'); gr.addColorStop(1, '#0f2a5c'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // a world of dots: a graticule and three pins, the countries the floor's rooms cover
  g.strokeStyle = 'rgba(76,195,242,0.18)'; g.lineWidth = 2;
  const mx = 60, my = 190, mw = w - 120, mh = h - 300;
  for (let i = 0; i <= 12; i++) { g.beginPath(); g.moveTo(mx + mw * i / 12, my); g.lineTo(mx + mw * i / 12, my + mh); g.stroke(); }
  for (let i = 0; i <= 6; i++) { g.beginPath(); g.moveTo(mx, my + mh * i / 6); g.lineTo(mx + mw, my + mh * i / 6); g.stroke(); }
  const at = (lon, lat) => [mx + (lon + 180) / 360 * mw, my + (90 - lat) / 180 * mh];
  for (const [name, lon, lat] of [['India', 78, 22], ['USA', -98, 39], ['South Africa', 24, -29]]) {
    const [x, y] = at(lon, lat);
    g.fillStyle = '#00a2e5'; g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,162,229,0.5)'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 32, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#f2f4f8'; g.font = FONT(600, 44); g.fillText(name, x + 44, y + 14);
  }
  g.fillStyle = '#4cc3f2'; g.font = FONT(600, 30, "'JetBrains Mono', monospace"); g.fillText('F3-01 – F3-06', 60, 74);
  g.fillStyle = '#f2f4f8'; g.font = FONT(600, 62); g.fillText('Global Flight Training Centre', 60, 145, w - 120);
  g.fillStyle = 'rgba(242,244,248,0.7)'; g.font = FONT(500, 32); g.fillText('Pathways, schools, costs and requirements, country by country', 60, h - 50, w - 120);
}

// ---------------------------------------------------------------- the campus's rooms, furnished (2F, 3F)
/* Every room off the upper corridors is a room you walk into: its floor and ceiling, its walls, its lights, its
   furniture and a screen or board that says what it's for. All lit live (no bake). */
const dh = (x) => [x - DOOR_W / 2, x + DOOR_W / 2, 0, DOOR_H];
function roomPlate(xa, xb, za, zb, floorMat, { lights = true, lamp = 0 } = {}) {
  const { h } = FF, w = xb - xa, d = za - zb;
  const fm = floorMat.clone(); fm.map = repeatOf(floorMat.map, w / 1.6, d / 1.6);
  if (lamp) { fm.emissive.copy(LAMP); fm.emissiveMap = fm.map; fm.emissiveIntensity = lamp; }
  panel(w, d, fm, (xa + xb) / 2, 0.006, (za + zb) / 2, 'up');
  panel(w, d, M.ceiling, (xa + xb) / 2, h, (za + zb) / 2, 'down');
  if (!lights) return;
  const nx = Math.max(1, Math.round(w / 2.6)), nz = Math.max(1, Math.round(d / 2.6));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = xa + w * (i + 0.5) / nx, z = za - d * (j + 0.5) / nz;
    box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008, z, scene, { cast: false, receive: false });
    box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, z, scene, { cast: false, receive: false });
  }
}
const FACE_N = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] };
/** a screen on a wall (or a board, glow 0.3): its frame, its picture drawn on a canvas */
function wallScreen(w, hgt, draw, x, y, z, facing, { glow = 0.8, px = 1600 } = {}) {
  const tex = canvasTex(px, Math.round(px * hgt / w), draw);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow, roughness: 0.32 });
  const [nx, nz] = FACE_N[facing], alongX = nx === 0;
  box(alongX ? w + 0.08 : 0.05, hgt + 0.08, alongX ? 0.05 : w + 0.08, M.frameBlack, x + nx * 0.04, y, z + nz * 0.04);   // (clear of the wall's other face)
  panel(w, hgt, mat, x + nx * 0.07, y, z + nz * 0.07, facing, scene, { cast: false, receive: false });
}
/** the house slide: an eyebrow, a title, a list (each a line or [title, line]) */
function slideDraw(eyebrow, title, items, { cols = 1, foot = null } = {}) {
  return (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#0f1b48'); bg.addColorStop(1, '#0a1336'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const k = w / 1600;
    g.fillStyle = '#4cc3f2'; g.font = FONT(600, 28 * k, "'JetBrains Mono', monospace"); g.fillText(eyebrow.toUpperCase(), 80 * k, 100 * k, w - 160 * k);
    g.fillStyle = '#f2f4f8'; g.font = FONT(500, 72 * k, DISPLAY); g.fillText(title, 80 * k, 200 * k, w - 160 * k);
    const per = Math.ceil(items.length / cols), colW = (w - 160 * k) / cols, rowH = Math.min(130 * k, (h - 300 * k - (foot ? 80 * k : 0)) / per);
    items.forEach((it, i) => {
      const [t, d] = Array.isArray(it) ? it : [it, null];
      const x = 80 * k + Math.floor(i / per) * colW, y = 300 * k + (i % per) * rowH;
      g.fillStyle = '#00a2e5'; g.fillRect(x, y - 30 * k, 8 * k, d ? 74 * k : 40 * k);
      g.fillStyle = '#f2f4f8'; g.font = FONT(700, 38 * k); g.fillText(t, x + 30 * k, y, colW - 60 * k);
      if (d) { g.fillStyle = 'rgba(242,244,248,0.72)'; g.font = FONT(500, 28 * k); g.fillText(d, x + 30 * k, y + 40 * k, colW - 60 * k); }
    });
    if (foot) { g.fillStyle = 'rgba(242,244,248,0.6)'; g.font = `italic ${FONT(500, 30 * k, DISPLAY)}`; g.fillText(foot, 80 * k, h - 60 * k, w - 160 * k); }
    g.fillStyle = '#00a2e5'; g.fillRect(0, h - 12 * k, w, 12 * k);
  };
}
/** a plain desk: a top, two end panels, a modesty panel on the side away from the sitter (facing: where the sitter looks) */
function desk(x, z, w, d, yaw = 0, { top = M.deskWhite, legs = M.metalDark } = {}) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; scene.add(g);
  box(w, 0.04, d, top, 0, 0.75, 0, g);
  for (const s2 of [-1, 1]) box(0.04, 0.73, d - 0.06, legs, s2 * (w / 2 - 0.04), 0.365, 0, g);
  box(w - 0.1, 0.4, 0.02, legs, 0, 0.5, d / 2 - 0.05, g);
  return g;
}
const faceTo = (o, x, z) => { o.rotation.y = Math.atan2(x - o.position.x, z - o.position.z); return o; };
function chairAt(x, z, lookX, lookZ) { const c = officeChair(); c.position.set(x, 0, z); return faceTo(c, lookX, lookZ); }
function roundTable(x, z, r, n, { chairR = r + 0.55 } = {}) {
  cyl(r, r, 0.04, M.deskWhite, x, 0.74, z, scene, 40);
  cyl(0.05, 0.06, 0.72, M.metalDark, x, 0.36, z, scene, 12);
  cyl(0.32, 0.36, 0.03, M.metalDark, x, 0.015, z, scene, 24);
  for (let i = 0; i < n; i++) { const a = (i + 0.5) * Math.PI * 2 / n; chairAt(x + Math.cos(a) * chairR, z + Math.sin(a) * chairR, x, z); }
}
/** a free-standing screen on a foot (a kiosk), facing the given way */
function kiosk(x, z, yaw, draw) {
  const t = new THREE.Group(); t.position.set(x, 0, z); t.rotation.y = yaw; scene.add(t);
  rbox(0.7, 1.75, 0.12, 0.03, new THREE.MeshStandardMaterial({ color: 0x18234f, roughness: 0.35, metalness: 0.3 }), 0, 0.9, 0, t);
  box(0.55, 0.05, 0.4, M.metalDark, 0, 0.025, 0, t);
  const tex = canvasTex(440, 1000, draw);
  panel(0.6, 1.36, new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.85, roughness: 0.3 }), 0, 1.05, 0.065, '+z', t, { cast: false, receive: false });
  return t;
}
const kioskDraw = (eyebrow, title, lines, accent = '#00a2e5') => (c, w, h) => {
  const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0e1840'); gr.addColorStop(1, '#13306a'); c.fillStyle = gr; c.fillRect(0, 0, w, h);
  c.fillStyle = accent; c.font = FONT(600, 34, "'JetBrains Mono', monospace"); c.fillText(eyebrow, 36, 96, w - 72);
  c.fillStyle = '#f2f4f8'; let fs = 62; c.font = FONT(500, fs, DISPLAY);
  const words = title.split(' '); while (fs > 36 && Math.max(...words.map((wd) => c.measureText(wd).width)) > w - 72) { fs -= 4; c.font = FONT(500, fs, DISPLAY); }
  let line = '', y = 200;
  for (const wd of words) { if (c.measureText(line + wd).width > w - 72 && line) { c.fillText(line.trim(), 36, y); y += fs * 1.15; line = ''; } line += wd + ' '; }
  c.fillText(line.trim(), 36, y);
  c.fillStyle = accent; c.fillRect(36, y + 36, 70, 6);
  c.font = FONT(500, 30); c.fillStyle = 'rgba(242,244,248,0.8)';
  lines.forEach((t, i) => c.fillText('· ' + t, 36, y + 110 + i * 52, w - 72));
};
function deskMonitor(x, z, yaw) { const m = monitorUnit(scene, 'desk'); m.position.set(x, 0.77, z); m.rotation.y = yaw; return m; }

/** 2F: the type-rating centre and the question banks (north), cadet selection, the aptitude lab, interviews (south) */
function furnishSecond(wall) {
  const { h, x0, x1, front, back } = FF, { cn, cs, lx0, lz1 } = UF, R = RT;
  const carpet = new THREE.MeshStandardMaterial({ map: R.carpet, roughness: 1 }), planks = new THREE.MeshStandardMaterial({ map: R.planks, roughness: 0.85 });
  // walls: the type-rating room's west side (over the simulator hall's dark wall), between the two north rooms, the
  // north-east end; the south rooms' back wall, their partitions, the end, the interview room's east side
  wallAlongZ(-0.18, front, cn, h, '+x', [], wall);
  wallAlongZ(5.6, front, cn, h, '+x', [], wall);
  wallAlongZ(x1, front, cn, h, '-x', [], wall);
  wallAlongX(x0, lx0, back, h, '+z', [], wall);
  wallAlongZ(x0, cs, back, h, '+x', [], wall);
  wallAlongZ(-9.0, cs, back, h, '+x', [], wall);
  wallAlongZ(-4.8, cs, back, h, '+x', [], wall);
  wallAlongZ(lx0, lz1, back, h, '-x', [], wall);
  roomPlate(-0.2, 5.6, front, cn, carpet); roomPlate(5.6, x1, front, cn, planks);
  roomPlate(x0, -9.0, cs, back, carpet); roomPlate(-9.0, -4.8, cs, back, carpet); roomPlate(-4.8, lx0, cs, back, planks);
  // (a solid slab behind the back wall and the west end: thin walls let the sun's shadow leak in at their joints)
  box(lx0 - x0 + 0.6, h + 0.4, 0.3, wall, (x0 + lx0) / 2, h / 2, back - 0.17);
  box(0.3, h + 0.4, cs - back + 0.6, wall, x0 - 0.17, h / 2, (cs + back) / 2);

  // F2-09 Type Rating Preparation Centre: a class facing the systems screen, a procedures trainer by the window
  wallScreen(3.0, 1.69, slideDraw('F2-09 · F2-10 · F2-11 · Type rating preparation', 'Systems, procedures, SOPs',
    [['Aircraft familiarisation', 'Cockpit layout, instruments, aircraft systems'], ['Technical & procedures', 'Aircraft technical learning, SOP familiarisation'], ['Type rating preparation', 'The pathway, its requirements, our service details']],
    { foot: 'Preparation for type rating: we say clearly what is and isn’t included.' }), 5.6, 1.85, -5.0, '-x');
  for (const dx of [1.0, 2.7]) for (const dz of [-3.9, -5.3, -6.7]) {
    const u = prop('prop_class_desk', dx, 0, dz, -Math.PI / 2 + (rand() - 0.5) * 0.04, { x: 1.15, y: 0.86, z: 1.2 });
    if (u) { const lx = dx + 0.28; prop('prop_laptop', lx, topOf(u, lx, dz, 0.76), dz, 0, { z: 0.33 }); }
  }
  { // the procedures trainer: a desk, the glareshield's displays, two seats facing out
    desk(1.6, -1.3, 2.4, 0.8, Math.PI);
    const panelTex = canvasTex(1600, 400, cockpitDraw);
    const gs = new THREE.Group(); gs.position.set(1.6, 1.08, -1.05); gs.rotation.y = Math.PI; scene.add(gs);   // (facing the seats)
    const tilt = new THREE.Group(); tilt.rotation.x = -0.35; gs.add(tilt);
    box(2.36, 0.64, 0.04, M.frameBlack, 0, 0, -0.025, tilt);
    panel(2.3, 0.58, new THREE.MeshStandardMaterial({ map: panelTex, emissive: 0xffffff, emissiveMap: panelTex, emissiveIntensity: 0.9, roughness: 0.3 }), 0, 0, 0.0, '+z', tilt, { cast: false, receive: false });
    for (const sx of [1.0, 2.2]) chairAt(sx, -2.05, sx, 0);
  }
  plant(5.1, -8.6, { height: 1.4, spread: 0.45, leaves: 70 });

  // F2-06 Question Banks: carrels along the windows, a pod of four screens, the bank's screen and shelves
  { const zc = front - 0.6;
    box(x1 - 6.2, 0.04, 0.6, M.wood, (6.0 + x1) / 2, 0.74, zc);
    for (let x = 6.1; x <= x1 - 0.2; x += 1.3) box(0.03, 0.45, 0.6, M.fabricAccent, x, 0.98, zc);
    for (let x = 6.75; x < x1 - 0.5; x += 1.3) { const c = studentChair(x, zc - 0.6); if (c) c.rotation.y = (rand() - 0.5) * 0.3; box(0.22, 0.012, 0.3, M.paper, x + 0.1, 0.765, zc + 0.05).rotation.y = (rand() - 0.5) * 0.5; } }
  for (const [ox, oz, yaw] of [[-0.62, -0.42, 0], [0.62, -0.42, 0], [-0.62, 0.42, Math.PI], [0.62, 0.42, Math.PI]]) {
    const x = 9.8 + ox, z = -5.4 + oz;
    desk(x, z, 1.2, 0.8, yaw);
    deskMonitor(x, z + (yaw ? 0.15 : -0.15), yaw ? Math.PI : 0);
    chairAt(x, z + (yaw ? 0.75 : -0.75), x, z);
  }
  box(0.03, 0.5, 1.6, M.fabricAccent, 9.8, 1.0, -5.4);
  wallScreen(2.8, 1.58, slideDraw('F2-06 · F2-12 · F2-16 · Question banks', 'Practice, in one place',
    [['Cadet selection', 'Practice material and question sets by stage'], ['Type rating', 'Practice questions and learning resources'], ['Airline preparation', 'Organised question practice']]), 5.6, 1.85, -5.2, '+x');
  bookshelf(x1, -6.9, -1, { bw: 2.4, tall: true, show: [{ shelf: 3, at: 0.5, w: 0.3, put: showTrophy() }] });
  plant(x1 - 0.5, -8.6, { height: 1.6, spread: 0.5, leaves: 80 });

  // F2-01 Cadet Selection Centre: the pathway on the end wall, a round table, a counsellor's desk at the back
  wallScreen(3.4, 1.9, slideDraw('F2-01 · F2-02 · Cadet selection', 'From eligibility to the right seat',
    [['Eligibility', 'Who can apply, and when'], ['Selection stages', 'Written, aptitude, interview, medical'], ['Airline programmes', 'Programme by programme, as verified'], ['Preparation', 'How we help, step by step']]), x0, 1.85, -16.6, '+x');
  roundTable(-11.3, -16.4, 0.55, 4);
  desk(-11.3, -20.7, 1.5, 0.75, Math.PI); deskMonitor(-11.3, -20.85, Math.PI);
  chairAt(-11.3, -21.55, -11.3, -20.7);
  for (const sx of [-11.75, -10.85]) chairAt(sx, -19.75, -11.3, -20.7);
  { const s = sofa(1.5, { seats: 2 }); s.position.set(-9.5, 0, -13.9); s.rotation.y = -Math.PI / 2; }
  plant(x0 + 0.45, -12.1, { height: 1.5, spread: 0.45, leaves: 70 });

  // F2-03 Aptitude & Psychometric Lab: a computer lab facing the practice screen on the back wall
  wallScreen(3.2, 1.8, slideDraw('F2-03 · Aptitude & psychometric lab', 'Practise the assessments',
    [['Aptitude exercises', 'Numerical, verbal, spatial, attention'], ['Psychometric practice', 'Personality and situational judgement'], ['Familiarisation', 'The formats, the timing, the interface']]), -6.9, 1.85, back, '+z');
  for (const x of [-7.95, -5.85]) for (const z of [-15.0, -16.8, -18.6, -20.4]) {
    desk(x, z, 1.3, 0.7, 0);
    deskMonitor(x, z - 0.15, 0);
    box(0.42, 0.015, 0.14, M.metalDark, x, 0.775, z + 0.12);
    chairAt(x, z + 0.72, x, z - 2);
  }

  // F2-04 Interview & Assessment Centre: the interview panel's table, a group-discussion table, a waiting sofa
  wallScreen(3.4, 1.9, slideDraw('F2-04 · F2-05 · F2-13 · F2-14 · F2-15', 'Interview & assessment',
    [['Interviews', 'HR, personal and technical'], ['Group discussion', 'Communication practice and feedback'], ['Airline interviews', 'Selection overview and preparation'], ['HR & personality', 'Presentation, communication, assessment']], { cols: 2 }), 1.8, 1.9, back, '+z');
  desk(1.8, -20.6, 2.8, 0.9, Math.PI, { top: M.wood });
  for (const ox of [-0.9, 0, 0.9]) chairAt(1.8 + ox, -21.4, 1.8 + ox, -19);
  chairAt(1.8, -19.4, 1.8, -21);
  roundTable(-2.0, -17.4, 0.95, 8);
  { const s = sofa(1.8, { seats: 3 }); s.position.set(lx0 - 0.5, 0, -15.0); s.rotation.y = -Math.PI / 2; }
  wallScreen(2.4, 1.35, slideDraw('Group discussion', 'Today’s topics', ['Is automation making pilots safer?', 'Should cadet training be state-funded?', 'Sustainable aviation: hype or plan?']), -4.8, 1.85, -17.4, '+x', { px: 1400 });
  plant(-4.3, -22.1, { height: 1.6, spread: 0.5, leaves: 80 });
  plant(lx0 - 0.45, -22.1, { height: 1.4, spread: 0.45, leaves: 70 });
}
/** a glass cockpit's displays across the glareshield: two PFDs, two NDs, the engine display in the middle */
function cockpitDraw(g, w, h) {
  g.fillStyle = '#16191f'; g.fillRect(0, 0, w, h);
  const scr = (x, kind) => {
    const s = h * 0.78, y = h * 0.11;
    g.fillStyle = '#05070a'; g.fillRect(x, y, s, s);
    if (kind === 'pfd') {
      g.fillStyle = '#2a6fd6'; g.fillRect(x + s * 0.18, y + s * 0.1, s * 0.64, s * 0.4);
      g.fillStyle = '#8a5a2b'; g.fillRect(x + s * 0.18, y + s * 0.5, s * 0.64, s * 0.4);
      g.strokeStyle = '#f2e21a'; g.lineWidth = 6; g.beginPath(); g.moveTo(x + s * 0.32, y + s * 0.5); g.lineTo(x + s * 0.68, y + s * 0.5); g.stroke();
      g.fillStyle = '#eee'; g.fillRect(x + s * 0.03, y + s * 0.15, s * 0.12, s * 0.7); g.fillRect(x + s * 0.85, y + s * 0.15, s * 0.12, s * 0.7);
    } else if (kind === 'nd') {
      g.strokeStyle = '#eee'; g.lineWidth = 3; g.beginPath(); g.arc(x + s / 2, y + s * 0.82, s * 0.62, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      g.strokeStyle = '#d23cd2'; g.lineWidth = 5; g.beginPath(); g.moveTo(x + s / 2, y + s * 0.82); g.lineTo(x + s * 0.62, y + s * 0.4); g.lineTo(x + s * 0.55, y + s * 0.16); g.stroke();
      g.fillStyle = '#f2e21a'; g.beginPath(); g.moveTo(x + s / 2, y + s * 0.76); g.lineTo(x + s * 0.47, y + s * 0.86); g.lineTo(x + s * 0.53, y + s * 0.86); g.fill();
    } else {
      g.strokeStyle = '#4fe07a'; g.lineWidth = 6;
      for (const cx of [0.3, 0.7]) for (const cy of [0.3, 0.62]) { g.beginPath(); g.arc(x + s * cx, y + s * cy, s * 0.13, Math.PI, Math.PI * 1.75); g.stroke(); }
      g.fillStyle = '#4fe07a'; g.fillRect(x + s * 0.1, y + s * 0.86, s * 0.8, 4);
    }
  };
  const s = h * 0.78, gap = (w - s * 5) / 6;
  ['pfd', 'nd', 'eng', 'nd', 'pfd'].forEach((k, i) => scr(gap + i * (s + gap), k));
}

/** 3F: flight training abroad, the FTO directory, admissions and the airside experience zone (north) */
function furnishThird(wall) {
  const { h, x0, x1, front } = FF, { cn } = UF, R = RT;
  const carpet = new THREE.MeshStandardMaterial({ map: R.carpet, roughness: 1 }), planks = new THREE.MeshStandardMaterial({ map: R.planks, roughness: 0.85 });
  wallAlongZ(x0, front, cn, h, '+x', [], wall);
  for (const x of [-8.8, -4.3, 0.4]) wallAlongZ(x, front, cn, h, '+x', [], wall);
  wallAlongZ(x1, front, cn, h, '-x', [], wall);
  roomPlate(x0, -8.8, front, cn, carpet); roomPlate(-8.8, -4.3, front, cn, carpet); roomPlate(-4.3, 0.4, front, cn, planks);
  roomPlate(0.4, x1, front, cn, new THREE.MeshStandardMaterial({ map: canvasTex(64, 64, (g) => { g.fillStyle = '#3a414c'; g.fillRect(0, 0, 64, 64); }), roughness: 0.6 }));

  // F3-01..03 Flight Training Abroad: the world on the end wall, a kiosk per country, a globe
  wallScreen(3.6, 2.08, worldBoard, x0, 1.85, -4.8, '+x', { glow: 0.7, px: 1400 });
  [['F3-01 · INDIA', 'India Flight Training', ['Training pathways', 'Available schools', 'Admission guidance']],
   ['F3-02 · USA', 'USA Flight Training', ['Training pathways', 'School information', 'Requirements']],
   ['F3-03 · SOUTH AFRICA', 'South Africa Flight Training', ['Training pathways', 'Licensing considerations']]].forEach(([e, t, l], i) => kiosk(-9.3, -2.2 - i * 2.2, -Math.PI / 2, kioskDraw(e, t, l)));
  cyl(0.4, 0.4, 0.04, M.wood, -11.4, 0.62, -5.4, scene, 32); cyl(0.04, 0.05, 0.6, M.metalDark, -11.4, 0.3, -5.4, scene, 12);
  deskGlobe(-11.4, 0.64, -5.4, 0.6, 0.44);
  for (const [x, z] of [[-12.2, -4.8], [-10.6, -6.0]]) chairAt(x, z, -11.4, -5.4);

  // F3-04, F3-05 FTO Directory & Comparison: a table for six, the comparison on the wall
  desk(-6.55, -4.6, 1.1, 3.2, 0, { top: M.wood });
  for (const sx of [-1, 1]) for (const z of [-3.5, -4.6, -5.7]) chairAt(-6.55 + sx * 0.95, z, -6.55, z);
  wallScreen(3.0, 1.69, compareDraw, -4.3, 1.85, -4.6, '-x');
  plant(-8.3, -1.0, { height: 1.4, spread: 0.45, leaves: 70 });

  // F3-06 International Admission Centre: two advisers' desks, the documents board, shelves
  for (const z of [-2.6, -6.0]) {
    desk(-2.0, z, 1.5, 0.75, Math.PI, { top: M.wood }); deskMonitor(-2.0, z + 0.15, Math.PI);
    chairAt(-2.0, z + 0.8, -2.0, z);
    for (const ox of [-0.42, 0.42]) chairAt(-2.0 + ox, z - 0.8, -2.0, z);
  }
  wallScreen(2.2, 1.24, slideDraw('F3-06 · International admissions', 'Your documents', ['Passport and visa guidance', 'Medical and licensing papers', 'Admission coordination'], { cols: 1 }), -4.3, 1.85, -4.3, '+x', { px: 1400, glow: 0.6 });
  bookshelf(0.4, -4.3, -1, { bw: 2.0, tall: true, show: [{ shelf: 3, at: -0.4, w: 0.34, put: showGlobe() }] });
  plant(0.0, -8.6, { height: 1.5, spread: 0.45, leaves: 70 });

  // HGR, FX Airside Experience Zone: a big model airliner, the game kiosks, a flight-experience seat
  { const pl = new THREE.Group(); pl.position.set(7.0, 0, -4.8); scene.add(pl);
    cyl(0.9, 1.0, 0.5, M.deskWhite, 0, 0.25, 0, pl, 40); cyl(0.92, 0.92, 0.02, M.cyanLine, 0, 0.5, 0, pl, 40, { cast: false });
    cyl(0.03, 0.03, 1.0, M.metal, 0, 1.0, 0, pl, 10);
    const plane = airliner(); plane.scale.setScalar(2.4); plane.position.set(0, 1.55, 0); plane.rotation.order = 'YZX'; plane.rotation.set(0, -0.7, 0.08); pl.add(plane); }
  { rbox(0.9, 0.8, 0.9, 0.02, M.deskWhite, 9.6, 0.4, -7.6); box(0.92, 0.03, 0.92, M.paintNavy, 9.6, 0.815, -7.6);   // the trainer, on its own plinth
    prop('c180', 9.6, 0.832, -7.6, 0.9, { x: 0.95 }); }
  [['LANDING CHALLENGE', 'Land it on the centreline', ['Crosswind, gusts, low cloud', 'Scored on touchdown'], '#ffc531'],
   ['ATC CHALLENGE', 'Clear the traffic', ['Sequence arrivals', 'Hold short, line up, cleared'], '#4fe07a'],
   ['QUIZ ARENA', 'Aviation quiz', ['Aircraft identification', 'Rules of the air'], '#4cc3f2']].forEach(([e, t, l, a], i) => kiosk(x1 - 0.5, -2.2 - i * 2.4, -Math.PI / 2, kioskDraw(e, t, l, a)));
  { // the flight-experience seat: three screens wrapped round a seat, facing the windows
    const sx = 2.6, sz = -2.4;
    for (const [ox, a] of [[-0.95, 0.6], [0, 0], [0.95, -0.6]]) {
      const tex = canvasTex(800, 450, (g, w, hh) => { const gr = g.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#5d9be0'); gr.addColorStop(0.55, '#cfe4f7'); gr.addColorStop(0.56, '#6b7d4a'); gr.addColorStop(1, '#3d4a2c'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); if (!ox) { g.fillStyle = '#2f3237'; g.beginPath(); g.moveTo(w * 0.47, hh); g.lineTo(w * 0.49, hh * 0.56); g.lineTo(w * 0.51, hh * 0.56); g.lineTo(w * 0.53, hh); g.fill(); } });
      const s = new THREE.Group(); s.position.set(sx + ox, 1.15, sz + 0.9 - Math.abs(ox) * 0.3); s.rotation.y = a + Math.PI; scene.add(s);
      box(1.0, 0.6, 0.04, M.frameBlack, 0, 0, -0.025, s);
      panel(0.96, 0.54, new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.8, roughness: 0.3 }), 0, 0, 0.0, '-z', s, { cast: false, receive: false });
    }
    cyl(0.03, 0.03, 0.9, M.metalDark, sx, 0.45, sz + 0.95, scene, 8);
    chairAt(sx, sz, sx, sz + 2);
    box(0.06, 0.3, 0.06, M.metalDark, sx + 0.25, 0.6, sz + 0.35);   // the sidestick
  }
  wallScreen(3.0, 1.69, slideDraw('HGR · FX · Airside experience zone · coming soon', 'Explore, fly, play',
    ['Aircraft Explorer', 'Cockpit Familiarisation', 'Flight Experience', 'Landing Challenge', 'ATC Challenge', 'Aircraft Identification', 'Aviation Quiz Arena'], { cols: 2, foot: 'Educational experiences and games: not operational flight training.' }), 0.4, 1.85, -5.2, '+x');
  plant(x1 - 0.5, -8.6, { height: 1.6, spread: 0.5, leaves: 80 });
}
function compareDraw(g, w, h) {
  g.fillStyle = '#0b163a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#4cc3f2'; g.font = FONT(600, 28, "'JetBrains Mono', monospace"); g.fillText('F3-04 · F3-05 · FTO DIRECTORY & COMPARISON', 70, 90);
  g.fillStyle = '#f2f4f8'; g.font = FONT(500, 64, DISPLAY); g.fillText('Schools, side by side', 70, 180);
  const cols = ['', 'School A', 'School B', 'School C'], rows = ['Location', 'Fleet', 'Pathway', 'Est. cost', 'Duration'];
  const cx = [70, 420, 820, 1220], y0 = 280, rh = 104;
  g.font = FONT(700, 34); cols.forEach((c, i) => { g.fillStyle = '#4cc3f2'; g.fillText(c, cx[i], y0); });
  rows.forEach((r, j) => {
    const y = y0 + 60 + j * rh;
    g.fillStyle = j % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.07)'; g.fillRect(50, y - 50, w - 100, rh - 10);
    g.fillStyle = '#f2f4f8'; g.font = FONT(600, 32); g.fillText(r, cx[0], y);
    for (let i = 1; i < 4; i++) { g.fillStyle = 'rgba(242,244,248,0.35)'; g.fillRect(cx[i], y - 18, 180 + ((i * 7 + j * 13) % 5) * 30, 14); }
  });
  g.fillStyle = 'rgba(242,244,248,0.55)'; g.font = FONT(500, 26); g.fillText('Verified profiles only. Figures shared on enquiry.', 70, h - 40);
}

/* The first floor's Learning Centre (campus.js: F1-03, F1-08, F1-09, F1-12): a corridor behind the landing hall,
   through the door at the hall's west end, and four rooms off it along the back of the building. Part of the baked
   interior (re-bake after changing it: tools/bake_lobby.md). */
const LC = { z0: -14.6, z1: -16.8, splits: [-1.3, 2.4, 6.1, 9.8, 13.6], door: -0.35 };
const LC_ROOMS = [['F1-03', 0.55], ['F1-08', 4.25], ['F1-09', 7.95], ['F1-12', 11.7]];
function learningCentre() {
  const { h, x1, back, mid, liftWall } = FF, R = RT, { z0, z1, splits } = LC;
  const wall = new THREE.MeshStandardMaterial({ color: 0xebe8e2, roughness: 0.92, side: THREE.DoubleSide });
  const rect = (xa, xb, za, zb, mat, y, face) => panel(xb - xa, za - zb, mat, (xa + xb) / 2, y, (za + zb) / 2, face);
  const tiles = M.floor.clone(); tiles.map = repeatOf(M.floor.map, (x1 - mid) / 2.4, (z0 - z1) / 2.4);
  const carpet = new THREE.MeshStandardMaterial({ map: repeatOf(R.carpet, 8, 3.5), roughness: 1 }); CARPET.push(carpet);
  const planks = new THREE.MeshStandardMaterial({ map: repeatOf(R.planks, 2, 3), roughness: 0.85 });
  // the corridor: its floor, ceiling and walls (the hall's back wall is its north side as far as the lift)
  rect(mid, x1, z0, z1, tiles, 0.005, 'up'); rect(mid, x1, z0, z1, M.ceiling, h, 'down');
  wallAlongX(liftWall, x1, z0, h, '-z', [], wall);
  wallAlongX(mid, x1, z1, h, '+z', LC_ROOMS.map(([, x]) => [x - DOOR_W / 2, x + DOOR_W / 2, 0, DOOR_H]), wall);
  wallAlongZ(x1, FF.studyBack, back, h, '-x', [], wall);
  for (const [xa, xb, z, s] of [[mid, x1, z1, 1], [liftWall, x1, z0, -1]]) box(xb - xa, 0.09, 0.015, M.skirting, (xa + xb) / 2, 0.045, z + s * 0.02);
  for (let x = 0.6; x < x1; x += 3.2) { box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008, (z0 + z1) / 2, scene, { cast: false, receive: false }); box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, (z0 + z1) / 2, scene, { cast: false, receive: false }); }
  // the rooms: back wall, partitions, floors, ceilings, lights, doors
  wallAlongX(mid, x1, back, h, '+z', [], wall);
  for (const x of splits.slice(1, -1)) wallAlongZ(x, z1, back, h, '+x', [], wall);
  splits.slice(0, -1).forEach((xa, i) => {
    const xb = splits[i + 1], mat = i === 3 ? planks : carpet;
    rect(xa, xb, z1, back, mat, 0.005, 'up'); rect(xa, xb, z1, back, M.ceiling, h, 'down');
    for (const z of [-18.4, -21.0]) { const x = (xa + xb) / 2; box(0.62, 0.02, 0.62, M.mullion, x, h - 0.008, z, scene, { cast: false, receive: false }); box(0.58, 0.01, 0.58, M.lightPanel, x, h - 0.02, z, scene, { cast: false, receive: false }); }
    box(xb - xa, 0.09, 0.015, M.skirting, (xa + xb) / 2, 0.045, back + 0.02);
  });
  for (const [code, x] of LC_ROOMS) {
    const r = roomOf(code);
    roomDoor(r.id, r.name, x, z1, '+z', r.code);
    DOOR_SPOTS[r.id] = { floor: 1, x, z: z1, side: 1 };
  }
  roomDoor('F1X', 'Learning Centre', LC.door, z0, '+z', 'F1');
  DOOR_SPOTS.F1X = { floor: 1, x: LC.door, z: z0, side: 1 };
  const bz = back + 0.02;

  // F1-03 Recorded Learning: a viewing room, desks facing the screen on the back wall
  lcScreen(2.9, 1.63, slideDraw('F1-03 · F1-04 · F1-07 · Recorded learning', 'Learn at your own pace',
    [['CPL recorded sessions', 'Course modules, sample lectures, access'], ['ATPL recorded sessions', 'Course modules, package details'], ['Recorded self-study', 'Guidance modules and demonstrations']]), 0.55, 1.75, bz, '+z');
  for (const dz of [-18.6, -20.0]) for (const dx of [-0.35, 1.45]) {
    box(1.4, 0.04, 0.6, M.deskWhite, dx, 0.74, dz);
    for (const sx of [-1, 1]) box(0.04, 0.72, 0.56, M.metalDark, dx + sx * 0.66, 0.36, dz);
    box(0.32, 0.012, 0.22, M.metal, dx, 0.765, dz - 0.05);
    const lid = box(0.32, 0.2, 0.012, M.metal, dx, 0.87, dz - 0.17); lid.rotation.x = -0.25;
    const c = studentChair(dx, dz + 0.55); if (c) c.rotation.y = Math.PI;
  }

  // F1-08 RTR Part II Simulation Centre: practice booths along both walls, the session screen, the disclaimer
  lcScreen(2.6, 1.46, rtrDraw, 4.25, 1.75, bz, '+z');
  for (const [wx, dir] of [[2.4, 1], [6.1, -1]]) for (const z of [-18.0, -19.4, -20.8]) {
    box(0.6, 0.04, 1.2, M.deskWhite, wx + dir * 0.32, 0.74, z);
    box(0.6, 0.5, 0.03, M.fabricAccent, wx + dir * 0.32, 1.0, z - 0.62);
    const m = monitorUnit(scene, 'desk'); m.position.set(wx + dir * 0.18, 0.76, z); m.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    cyl(0.07, 0.07, 0.05, M.metalDark, wx + dir * 0.45, 0.785, z + 0.4, scene, 16);
    const c = studentChair(wx + dir * 0.95, z); if (c) c.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
  }

  // F1-09 Question Practice & PAQ Centre: computer desks facing the practice screen
  lcScreen(2.9, 1.63, slideDraw('F1-09 · F1-10 · F1-11 · Question practice', 'Practise, test, review',
    [['Question practice', 'Topic-, chapter- and subject-wise, timed tests'], ['CPL & ATPL question bank', 'By licence level and subject'], ['PAQ archive', 'Previously attempted questions, where verified']]), 7.95, 1.75, bz, '+z');
  for (const dz of [-18.5, -20.1]) for (const dx of [7.05, 8.85]) {
    box(1.3, 0.04, 0.66, M.deskWhite, dx, 0.74, dz);
    for (const sx of [-1, 1]) box(0.04, 0.72, 0.6, M.metalDark, dx + sx * 0.61, 0.36, dz);
    const m = monitorUnit(scene, 'desk'); m.position.set(dx, 0.76, dz - 0.16);
    const c = studentChair(dx, dz + 0.6); if (c) c.rotation.y = Math.PI;
  }

  // F1-12 Study Material Library: shelves on the end and back walls, a reading table, an armchair and a lamp
  libCase(11.3, back, 2.3, '+z');           // on the back wall
  libCase(x1, -19.2, 3.6, '-x', 2);         // on the end wall
  box(1.8, 0.05, 0.9, M.wood, 11.2, 0.75, -18.6);
  for (const sx of [-1, 1]) box(0.06, 0.73, 0.8, M.woodDark, 11.2 + sx * 0.82, 0.365, -18.6);
  for (const [cx, cz] of [[10.7, -17.95], [11.7, -17.95], [10.7, -19.25], [11.7, -19.25]]) { const c = studentChair(cx, cz); if (c) c.rotation.y = cz > -18.6 ? Math.PI : 0; }
  for (const [bx, bz2, k] of [[10.9, -18.5, 2], [11.6, -18.75, 5]]) box(0.24, 0.04, 0.32, M.books[k], bx, 0.795, bz2);
  { const a = sofa(0.82, { seats: 1 }); a.position.set(10.9, 0, -21.3); a.rotation.y = 0.5; }
  cyl(0.2, 0.2, 0.02, M.metalDark, 10.4, 0.01, -21.95, scene, 20); cyl(0.015, 0.015, 1.5, M.metalDark, 10.4, 0.75, -21.95, scene, 8);
  cyl(0.12, 0.2, 0.22, M.lightWarm, 10.4, 1.55, -21.95, scene, 20, { cast: false });
  // the corridor's end wall: a framed chart
  box(0.04, 1.08, 1.5, M.frameBlack, x1 - 0.03, 1.6, (z0 + z1) / 2);
  panel(1.43, 1.0, new THREE.MeshStandardMaterial({ map: RT.chart, roughness: 0.7 }), x1 - 0.055, 1.6, (z0 + z1) / 2, '-x');
}
/** an open bookcase against a wall (wx, wz: the wall's line and the case's middle along it), five shelves of books */
function libCase(wx, wz, w, facing, seed = 0) {
  const g = new THREE.Group(), [nx, nz] = FACE_N[facing];
  g.position.set(wx, 0, wz); g.rotation.y = Math.atan2(nx, nz); scene.add(g);
  box(w, 2.1, 0.03, M.woodDark, 0, 1.05, 0.035, g);
  for (const sx of [-1, 1]) box(0.04, 2.1, 0.36, M.woodDark, sx * (w / 2 - 0.02), 1.05, 0.2, g);
  box(w, 0.04, 0.36, M.woodDark, 0, 2.1, 0.2, g);
  const n = Math.floor((w - 0.2) / 0.16);
  for (let i = 0; i < 5; i++) {
    const sy = 0.06 + i * 0.41;
    box(w - 0.08, 0.03, 0.34, M.wood, 0, sy, 0.2, g);
    for (let b2 = 0; b2 < n; b2++) {
      if ((b2 * 7 + i * 3 + seed) % 11 === 0) continue;     // a gap here and there
      const bh = 0.24 + ((b2 + seed) % 4) * 0.025;
      box(0.06 + ((b2 + i) % 3) * 0.015, bh, 0.24, M.books[(b2 + i * 3 + seed) % 8], -w / 2 + 0.17 + b2 * 0.16, sy + 0.015 + bh / 2, 0.2, g);
    }
  }
}
/** a screen on a first-floor wall (baked with the room): a frame and its picture */
function lcScreen(w, hgt, draw, x, y, z, facing) {
  const tex = canvasTex(1600, Math.round(1600 * hgt / w), draw);
  const [nx, nz] = FACE_N[facing], alongX = nx === 0;
  box(alongX ? w + 0.08 : 0.05, hgt + 0.08, alongX ? 0.05 : w + 0.08, M.frameBlack, x + nx * 0.04, y, z + nz * 0.04);
  panel(w, hgt, new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.8, roughness: 0.32 }), x + nx * 0.07, y, z + nz * 0.07, facing, scene, { cast: false, receive: false });
}
/** the RTR practice session: a timer, the question, the navigation, and what it is not */
function rtrDraw(g, w, h) {
  g.fillStyle = '#0b163a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#4cc3f2'; g.font = FONT(600, 28, "'JetBrains Mono', monospace"); g.fillText('F1-08 · RTR PART II · PRACTICE SESSION', 70, 80);
  g.fillStyle = '#f2f4f8'; g.font = FONT(600, 44); g.fillText('Q 14 / 40', 70, 170);
  g.fillStyle = '#ffc531'; g.font = FONT(700, 44, "'JetBrains Mono', monospace"); g.fillText('18:42', w - 230, 170);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(70, 210, w - 140, 250);
  g.fillStyle = '#f2f4f8'; g.font = FONT(500, 38); g.fillText('Which phrase is used to request a repeat of a message?', 100, 280, w - 200);
  ['A  Say again', 'B  Repeat', 'C  Confirm', 'D  Read back'].forEach((t, i) => { g.fillStyle = i === 0 ? '#00a2e5' : 'rgba(242,244,248,0.75)'; g.font = FONT(600, 32); g.fillText(t, 100 + (i % 2) * 560, 350 + Math.floor(i / 2) * 60); });
  for (let i = 0; i < 20; i++) { g.fillStyle = i < 13 ? '#2b9fd0' : i === 13 ? '#ffc531' : 'rgba(255,255,255,0.15)'; g.fillRect(70 + i * 70, 500, 54, 40); }
  g.fillStyle = 'rgba(242,244,248,0.6)'; g.font = FONT(500, 26); g.fillText('A practice simulation for learning: not an official DGCA examination portal.', 70, h - 40, w - 140);
}

export async function buildAcademy({ renderer: r }) {
  renderer = r;
  if (getKTX2()) gltfLoader.setKTX2Loader(getKTX2());   // (models whose textures are KTX2)
  MAX_ANISO = Math.min(4, r.capabilities.getMaxAnisotropy());
  scene = new THREE.Group();
  scene.name = 'academy';
  try { await Promise.all([FONT(500, 64), FONT(600, 30), FONT(500, 64, DISPLAY), FONT(700, 27)].map((f) => document.fonts.load(f))); } catch (e) { /* system fonts */ }
  let logoImg;
  try { logoImg = await loadImage('brand/logo-white.svg'); } catch (e) { logoImg = document.createElement('canvas'); }
  T = makeTextures(logoImg);
  LOGO_IMG = logoImg;
  M = makeMaterials(T);
  const tm = (l) => { if (/[?&]debug/.test(location.search)) (window.__loadLog ||= []).push(`  school ${l} ${(performance.now() / 1000).toFixed(1)}s`); };
  tm('start');
  await loadFurniture();
  tm('furniture');
  await loadProps();
  tm('props');
  buildExterior();
  tm('exterior');
  buildLobby();
  tm('lobby');
  scene.traverse((o) => { if (o.isMesh && (o.material === M.glass || o.material?.transparent)) o.castShadow = false; });
  cutWingDoors();
  const baked = await loadBakedLobby();
  tm('bake');
  if (SCHOOL_NEW) { if (baked) finishInterior(); buildWallArt(); }
  if (baked && FLOORS > 2) betterLibrary();
  buildWelcomeCentre(); groundWings(); buildUpperFloors();   // (the campus's ground-floor stands, second and third floors: after the bake, lit live)
  // ?bake=lobby: hand the static interior and its lights to tools/bake_receiver.py (then tools/bake_lobby.py in Blender)
  if (BAKE_MODE === 'lobby') { try { console.info('bake export:', await exportLobbyForBake(), 'parts sent'); } catch (e) { console.warn('bake export failed', e); } }
  dressScene();
  // the exterior's finish (hero.js): after the bake has matched its parts, so the baked lobby keeps its look
  const hero = heroFinish({ group: scene, M, renderer, lite: LITE });
  tm('hero');
  return {
    group: scene,
    DOORS,
    DOOR_X,
    LOBBY,
    entrance: doorLeaves,          // the sliding front doors (userData.closedX)
    exit: AIRSIDE.backLeaves,      // the sliding doors at the end of door C's corridor
    lift: LIFT_RIG, LIFT, updateLift, FLOORS, STOREY, UF, doorSpots: DOOR_SPOTS,   // the lift (main.js tweens LIFT_RIG.state and calls updateLift each frame)
    screens: SCREEN_AT,                 // where each room's screen is (main.js dives into them)
    clockHands: () => clockHands,
    tick(now, inRoom) { activeRoom = inRoom; tickScreens(now); hero.tick(); },
    captureProbes,                      // (main.js, once the interior's textures are up: lights the furniture by its room)
    updateTraffic,
  };
}
