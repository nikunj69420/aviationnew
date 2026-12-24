// Golden hour: the scene's look for the opening and the way down to the school.
//  - the sky photo graded to late afternoon: warmer towards the horizon, a glow where the sun sits low in the west
//  - street lamps along the town's streets that switch on, street by street, in the order the loading screen drew
//    those streets (orderStreets in streets.js), as the drawn lines dissolve onto the 3D ones
//  - soft cloud wisps the descent passes through, and that hang far off over the town afterwards
//  - a small flock of birds that crosses the opening view now and then
//  - a soft bloom on what's brightest (sunlit glass, the runway's sheen, the lamps), for the high views only
import * as THREE from 'three';

/** equirectangular (u, v) of a direction, as three.js maps it (u from atan2(z, x), v up from the bottom) */
const equirect = (d) => [Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5, Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) / Math.PI + 0.5];

/** The day sky photo, graded to golden hour, pixel by pixel (a canvas to use as the background): near the horizon its
 *  brightness is remapped through a gold ramp (the haze and the low clouds turn peach and gold), overhead it stays a
 *  clear blue, a glow spreads round the low sun, and the photo's own high sun is toned down. */
export function gradeSky(image, sunDir) {
  const W = 2048, H = 1024, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, W, H);
  const id = g.getImageData(0, 0, W, H), d = id.data;
  const sx = sunDir.x, sy = sunDir.y, sz = sunDir.z;
  const cosPhi = new Float32Array(W), sinPhi = new Float32Array(W);
  for (let x = 0; x < W; x++) { const phi = ((x + 0.5) / W - 0.5) * 2 * Math.PI; cosPhi[x] = Math.cos(phi); sinPhi[x] = Math.sin(phi); }
  for (let y = 0; y < H; y++) {
    const el = (0.5 - (y + 0.5) / H) * Math.PI, ce = Math.cos(el), se = Math.sin(el);
    const hz = Math.exp(-Math.abs(el) / 0.15);                 // 1 at the horizon, fading by about 18 degrees up
    const gold = 0.68 * hz;
    for (let x = 0; x < W; x++) {
      const k = (y * W + x) * 4;
      let r = d[k], gg = d[k + 1], b = d[k + 2];
      const lum = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
      if (lum > 200 && el > 0.25) {   // (the photo's own midday sun, high up; eased in, or it draws a contour round every bright cloud)
        const k1 = Math.min(1, (lum - 200) / 55), k2 = Math.min(1, (el - 0.25) / 0.2), dim = 1 - 0.14 * k1 * k1 * (3 - 2 * k1) * k2;
        r *= dim; gg *= dim; b *= dim;
      }
      // overhead: a touch deeper and clearer
      const deep = 1 - hz;
      r *= 1 - 0.1 * deep; gg *= 1 - 0.05 * deep;
      // near the horizon: the brightness through a gold ramp
      const gr = Math.min(255, lum * 1.12 + 52), ggo = Math.min(255, lum * 0.96 + 26), gb = Math.min(255, lum * 0.74 + 12);
      r += (gr - r) * gold; gg += (ggo - gg) * gold; b += (gb - b) * gold;
      // the sun's glow: a tight bright core and a wide warm bloom round it
      const dot = Math.max(0, ce * cosPhi[x] * sx + se * sy + ce * sinPhi[x] * sz);
      const core = Math.pow(dot, 220), halo = Math.pow(dot, 9) * 0.55 + Math.pow(dot, 40) * 0.5;
      r += (255 - r) * Math.min(1, core + halo * 0.9); gg += (226 - gg) * Math.min(1, core + halo * 0.7); b += (170 - b) * Math.min(1, core * 0.9 + halo * 0.45);
      d[k] = r; d[k + 1] = gg; d[k + 2] = b;
    }
  }
  g.putImageData(id, 0, 0);
  return c;
}

/** a soft round glow (for lamps) or a cloud puff, drawn once */
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,235,200,0.9)'); r.addColorStop(0.45, 'rgba(255,190,120,0.25)'); r.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** a lamp's halo: wide and faint, no hot core (the lamp's own point is the core) */
function haloTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,214,160,0.55)'); r.addColorStop(0.3, 'rgba(255,190,120,0.22)'); r.addColorStop(0.65, 'rgba(255,170,90,0.06)'); r.addColorStop(1, 'rgba(255,160,80,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// how strongly the lamps glow (what the bloom's strength was: 0 down low, 0.42 up high); set by createBloom's render
const GLOW = { value: 0 };
function cloudTexture(seed) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 22; i++) {                 // overlapping soft puffs, denser in the middle, flatter underneath
    const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.7) * S * 0.28;
    const x = S / 2 + Math.cos(a) * d * 1.3, y = S / 2 + Math.sin(a) * d * 0.55, r = S * (0.1 + rnd() * 0.14);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Street lamps along the town's streets, switching on street by street.
 * @param o.streets  orderStreets(map, extra) (each { pts, w, tone, at })
 * @param o.ok       (x, z) => whether a lamp may stand there (off the airfield)
 * @returns { setOn(u) } u: 0 (all off) .. 1 (all on), in the streets' order
 */
export function buildLamps({ scene, streets, ok }) {
  const pos = [], at = [];
  for (const s of streets) {
    if (s.tone !== 'road' || s.w < 5) continue;  // (lanes go unlit)
    const off = s.w / 2 + 1.8;
    let carry = 0, side = 1;
    for (let i = 1; i < s.pts.length; i++) {
      const [ax, az] = s.pts[i - 1], [bx, bz] = s.pts[i], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.01) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let d = 34 - carry; d < L; d += 34) {
        const x = ax + ux * d + uz * off * side, z = az + uz * d - ux * off * side;
        side = -side;
        if (!ok(x, z)) continue;
        pos.push(x, 8.6, z); at.push(s.at);
      }
      carry = (carry + L) % 34;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aOn', new THREE.Float32BufferAttribute(at, 1));
  const mat = new THREE.PointsMaterial({ map: glowTexture(), color: 0xffcf8a, size: 10, sizeAttenuation: true, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  const uOn = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOn = uOn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aOn;\nvarying float vOn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOn = aOn;')
      // a lamp's glow is a few pixels across whatever the distance: sized in metres, the near ones swelled into big
      // white balls; this way they stay points of light up close and still show from the air
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n  gl_PointSize = clamp(gl_PointSize, 3.0, 13.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uOn;\nvarying float vOn;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  float on = smoothstep(vOn, vOn + 0.035, uOn);\n  diffuseColor.a *= on;\n  diffuseColor.rgb *= 1.0 + 0.6 * (1.0 - smoothstep(vOn + 0.035, vOn + 0.12, uOn));   // (a lamp flares as it strikes)');
  };
  mat.color.setRGB(2.6, 1.75, 0.9);              // (brighter than white: they glow against the late sun, and the bloom catches them)
  mat.customProgramCacheKey = () => 'dusk-lamps-2';
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 2;
  scene.add(pts);
  // the glow round each lamp, seen from the air: a wider, fainter point drawn in the scene itself (depth-tested, so
  // buildings hide it), in place of a bloom pass, which re-drew the whole scene off-screen with a second set of shaders
  const hmat = new THREE.PointsMaterial({ map: haloTexture(), size: 34, sizeAttenuation: true, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  hmat.color.setRGB(1.5, 1.0, 0.55);
  hmat.onBeforeCompile = (sh) => {
    sh.uniforms.uOn = uOn; sh.uniforms.uGlow = GLOW;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + 'attribute float aOn;' + String.fromCharCode(10) + 'varying float vOn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + String.fromCharCode(10) + 'vOn = aOn;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>' + String.fromCharCode(10) + '  gl_PointSize = clamp(gl_PointSize, 10.0, 44.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + 'uniform float uOn;' + String.fromCharCode(10) + 'uniform float uGlow;' + String.fromCharCode(10) + 'varying float vOn;')
      .replace('#include <color_fragment>', '#include <color_fragment>' + String.fromCharCode(10) + '  diffuseColor.a *= smoothstep(vOn, vOn + 0.06, uOn) * uGlow / 0.42;');
  };
  hmat.customProgramCacheKey = () => 'dusk-halo-1';
  const halo = new THREE.Points(geo, hmat);
  halo.frustumCulled = false; halo.renderOrder = 2;
  scene.add(halo);
  // and the pool each lamp throws on the street below (warm, faint against the late sun)
  const pools = lightPools(scene, at.map((a, i) => ({ x: pos[i * 3], z: pos[i * 3 + 2], w: 15, d: 15, on: a })), { color: [0.34, 0.22, 0.1], uOn });
  return { count: at.length, pools, setOn(u) { uOn.value = u; } };
}

let _poolTex = null;
function poolTexture() {
  if (_poolTex) return _poolTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.55)'); r.addColorStop(0.7, 'rgba(255,255,255,0.14)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (_poolTex = new THREE.CanvasTexture(c));
}
/** Pools of light on the ground: one additive quad each, all in one draw. `list`: { x, z, w, d, yaw?, y?, on? }
 *  (`on`: where in the uOn ramp this one switches on). Returns the mesh. */
export function lightPools(scene, list, { color = [0.6, 0.45, 0.25], uOn = { value: 1 }, y = 0.12 } = {}) {
  if (!list.length) return null;
  const pos = [], uv = [], on = [], idx = [];
  list.forEach((p, i) => {
    const c = Math.cos(p.yaw ?? 0), s = Math.sin(p.yaw ?? 0), py = p.y ?? y;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const lx = (u - 0.5) * p.w, lz = (v - 0.5) * p.d;
      pos.push(p.x + lx * c + lz * s, py, p.z - lx * s + lz * c); uv.push(u, v); on.push(p.on ?? 0);
    }
    const b = i * 4; idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aOn', new THREE.Float32BufferAttribute(on, 1));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mat.color.setRGB(...color);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOn = uOn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aOn;
varying float vOn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vOn = aOn;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uOn;
varying float vOn;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= smoothstep(vOn, vOn + 0.05, uOn);`);
  };
  mat.customProgramCacheKey = () => 'light-pools';
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 1; m.frustumCulled = false;
  scene.add(m);
  return m;
}

/** soft cloud wisps: a few the descent passes through, more far off over the town; they fade out up close */
export function buildClouds(scene, through = []) {
  const tex = [cloudTexture(3), cloudTexture(17), cloudTexture(41)];
  let s = 5;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const list = [];
  const add = (x, y, z, size, op) => {
    const m = new THREE.SpriteMaterial({ map: tex[list.length % 3], color: 0xfff0e2, transparent: true, depthWrite: false, opacity: op, fog: true });
    const sp = new THREE.Sprite(m); sp.position.set(x, y, z); sp.scale.set(size, size * 0.42, 1); sp.renderOrder = 3;
    sp.userData.op = op; scene.add(sp); list.push(sp);
  };
  for (const [x, y, z] of through) add(x, y, z, 260 + rnd() * 160, 0.55);
  for (let i = 0; i < 26; i++) {                 // far off, round the horizon, low enough to sit in the haze
    const a = rnd() * Math.PI * 2, d = 2600 + rnd() * 3200;
    add(Math.cos(a) * d, 380 + rnd() * 420, Math.sin(a) * d, 700 + rnd() * 900, 0.4 + rnd() * 0.25);
  }
  const _v = new THREE.Vector3();
  return {
    update(cam) {
      for (const sp of list) {
        const d = _v.copy(sp.position).sub(cam).length(), near = sp.scale.x * 0.35;
        sp.material.opacity = sp.userData.op * THREE.MathUtils.smoothstep(d, near * 0.25, near);   // (thin out as you fly in)
      }
    },
  };
}

/** a flock that crosses a view now and then: each bird a flat silhouette whose wings beat (in the vertex shader) */
export function buildBirds(scene, n = 22) {
  // one bird: a slim body and two swept wings (x across the wings, z along the body, nose +z)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.45, -0.07, 0, -0.35, 0.07, 0, -0.35,             // body
    0, 0, 0.15, -1.0, 0, -0.18, 0, 0, -0.2,                  // left wing
    0, 0, 0.15, 0, 0, -0.2, 1.0, 0, -0.18,                   // right wing
  ], 3));
  g.computeVertexNormals();
  const ph = new Float32Array(n); for (let i = 0; i < n; i++) ph[i] = i * 1.7;
  g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1));
  const uTime = { value: 0 };
  const mat = new THREE.MeshBasicMaterial({ color: 0x1b1712, side: THREE.DoubleSide, fog: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPhase;\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += abs(position.x) * sin(uTime * 11.0 + aPhase) * 0.75;');
  };
  mat.customProgramCacheKey = () => 'dusk-birds';
  const flock = new THREE.InstancedMesh(g, mat, n);
  flock.frustumCulled = false; flock.visible = false;
  scene.add(flock);
  const offs = [];
  for (let i = 0; i < n; i++) { const row = Math.floor((i + 1) / 2), side = i % 2 ? 1 : -1; offs.push([side * row * 2.6 + (Math.sin(i * 7.1) * 1.4), Math.sin(i * 3.3) * 1.6, -row * 2.2 + Math.cos(i * 5.3) * 1.2]); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(1.4, 1.4, 1.4), dir = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let a = null, b = null, t0 = -1;
  return {
    /** fly once from a to b over `dur` seconds (world positions), starting now */
    fly(from, to, now, dur = 16) { a = from.clone(); b = to.clone(); t0 = now; this.dur = dur; flock.visible = true; },
    update(now) {
      uTime.value = now;
      if (!flock.visible) return;
      const u = (now - t0) / this.dur;
      if (u >= 1) { flock.visible = false; return; }
      dir.copy(b).sub(a).normalize(); side.crossVectors(up, dir).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      for (let i = 0; i < n; i++) {
        const [ox, oy, oz] = offs[i];
        p.copy(a).lerp(b, u).addScaledVector(side, ox + Math.sin(now * 0.7 + i) * 0.6).addScaledVector(dir, oz).add(up.clone().multiplyScalar(oy + Math.sin(now * 1.3 + i * 2.1) * 0.5));
        flock.setMatrixAt(i, m4.compose(p, q, sc));
      }
      flock.instanceMatrix.needsUpdate = true;
    },
  };
}

/** the bloom: none as post-processing. (Tried 3 Dec: a half-float, multisampled composer with bloom and a grade made
 *  the GPU drop its context while the scene's shaders warmed up, and the browser then blocked WebGL for the page; this
 *  scene is too heavy for it. The lamps' halos stand in for the bloom, and the CSS .vignette darkens the corners.) */
export function createBloom(renderer, scene, camera) {
  // (no post-processing: one set of shaders, straight to the screen; the lamps' halos stand in for the bloom)
  return {
    render(strength) { GLOW.value = Math.max(0, strength); renderer.render(scene, camera); },
    setSize() {},
  };
}
