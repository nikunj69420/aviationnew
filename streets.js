// The loading screen: the city's real streets (OpenStreetMap) drawing themselves in, one street at a time in a random
// order, as the site loads. There is nothing else on the screen. Each street is a short piece of motion: a spark runs
// along it, leaves the line behind, and the line settles to a calm tone as its glow fades.
// When everything is in, the streets lie exactly over a top-down view of the same streets in 3D (main.js puts the
// camera there), the dark ground fades out from under them, they dissolve onto the 3D ones, and the camera comes down.
//
// It runs in a worker on its own thread (an OffscreenCanvas), so the drawing stays smooth while the main thread is
// busy parsing models and building the city. Its pace is its own too: the streets come in at an even rate, held a
// little ahead of the real progress, never in bursts. (Without OffscreenCanvas it runs on the page, the same code.)
//
// startStreets({ canvas, mapUrl, centre: [x, z], range, extra }) -> { scale, progress(p), finish(), setFade(f), stop() }
//   centre and range (m): the screen's longer side spans 2 * range of the world, centred on centre.
//   This same file is the worker's script.

import { townAt } from './town.js';

const TAU = Math.PI * 2;
const easeOut = (u) => 1 - Math.pow(1 - u, 3);
const newCanvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

/** The streets in the order the loading screen draws them: only those the town has (town.js), a seeded shuffle (the
 *  same page always draws the same way), the runways and main roads a little early so the picture has a skeleton to
 *  fill. Each gets .at, its place in the order (0..0.97). Exported: main.js lights the street lamps in the same order. */
export function orderStreets(map, extra = []) {
  const streets = [];
  const add = (pts, w, tone) => { if (pts.length > 1) streets.push({ pts, w, tone }); };
  // data/streets_3d.json (main.js: streetNet): exactly the roads and airfield the 3D scene lays, [tone, w, x, z, ...]
  for (const l of map?.lines ?? []) { const pts = []; for (let i = 2; i < l.length; i += 2) pts.push([l[i], l[i + 1]]); add(pts, l[1], l[0]); }
  // the town's own streets ('road': the ones the 3D town lays, so they land on each other at the hand-over) and,
  // fainter, the wider area's ('region': the real map round the town, which the loading screen shows for context)
  for (const r of map?.roads ?? []) {
    let run = [], inside = null;
    for (let i = 1; i <= r.length; i += 2) {
      const here = i < r.length ? townAt(r[i], r[i + 1]) > 0.04 : null;
      if (here === inside && i < r.length) { run.push([r[i], r[i + 1]]); continue; }
      if (run.length) { if (i < r.length) run.push([r[i], r[i + 1]]); add(run, r[0], inside ? 'road' : 'region'); }
      run = i < r.length ? [[r[i], r[i + 1]]] : []; inside = here;
    }
  }
  for (const e of extra) add(e.pts, e.w, e.tone);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = streets.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [streets[i], streets[j]] = [streets[j], streets[i]]; }
  const skeleton = (s) => s.tone === 'runway' || s.tone === 'airport' || (s.tone === 'road' && s.w >= 14);
  streets.sort((a, b) => skeleton(b) - skeleton(a));
  streets.forEach((s, i) => { s.at = (i / streets.length) * 0.97; });
  return streets;
}

/** the drawing itself: the same in the worker and on the page */
function createEngine(canvas, { centre, range, extra = [], eta = 9000 }, raf, onFinished, onStats = null) {
  // (the 3D scene draws nothing while this is up, so the GPU is free for it: measured smoother than a CPU canvas)
  const g = canvas.getContext('2d', { alpha: true });
  let W = 1, H = 1, DPR = 1, k = 1;
  const layer = newCanvas(1, 1), lg = layer.getContext('2d');      // the streets already drawn and settled
  const ground = newCanvas(1, 1), gg = ground.getContext('2d');    // the dark ground (redrawn only on resize)
  const feetL = newCanvas(1, 1), fg = feetL.getContext('2d');      // the buildings that have filled in
  const chartL = newCanvas(1, 1), cg = chartL.getContext('2d');    // the airport chart (drawn once, faded in)
  let feet = [], chart = null, names = [], chartDrawn = false;
  const spark = newCanvas(48, 48), sg = spark.getContext('2d');    // the head of a street being drawn
  const sgr = sg.createRadialGradient(24, 24, 0, 24, 24, 24);
  sgr.addColorStop(0, 'rgba(235,250,255,1)'); sgr.addColorStop(0.25, 'rgba(170,230,255,0.55)'); sgr.addColorStop(1, 'rgba(120,210,255,0)');
  sg.fillStyle = sgr; sg.fillRect(0, 0, 48, 48);

  const project = (x, z) => [W / 2 + (x - centre[0]) * k, H / 2 + (z - centre[1]) * k];
  let streets = [];
  const style = (s) => s.tone === 'runway' ? [242, 246, 255, 0.9] : s.tone === 'airport' ? [150, 220, 255, 0.6] : s.tone === 'region' ? [80, 140, 190, 0.3]
    : s.w >= 14 ? [205, 235, 255, 0.85] : s.w >= 7 ? [120, 200, 245, 0.62] : [90, 170, 225, 0.4];
  const width = (s) => Math.max(0.6, Math.min(3.2, s.w * k * 0.9 + 0.35));
  const shape = (s) => {
    const p = s.pts.map(([x, z]) => project(x, z)), c = [0];
    for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    s.sp = p; s.sc = c; s.len = c[c.length - 1];
    s.dur = Math.min(1.6, Math.max(0.5, s.len / 520));   // a long avenue takes longer than a lane
    const [r, gr, b, a] = style(s);
    s.ink = `rgba(${r},${gr},${b},${a})`; s.hot = `rgba(${r},${gr},${b},0.95)`; s.lw = width(s);
  };
  const trace = (ctx, s, upto) => {
    const { sp: p, sc: c } = s;
    ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
    let hx = p[0][0], hy = p[0][1];
    for (let i = 1; i < p.length; i++) {
      if (c[i] <= upto) { ctx.lineTo(p[i][0], p[i][1]); hx = p[i][0]; hy = p[i][1]; continue; }
      const f = (upto - c[i - 1]) / (c[i] - c[i - 1] || 1);
      hx = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f; hy = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f;
      ctx.lineTo(hx, hy);
      break;
    }
    return [hx, hy];
  };
  const commit = (s) => {
    lg.setTransform(DPR, 0, 0, DPR, 0, 0); lg.lineCap = 'round'; lg.lineJoin = 'round';
    lg.strokeStyle = s.ink; lg.lineWidth = s.lw; trace(lg, s, s.len); lg.stroke();
  };

  function setMap(map) {
    streets = orderStreets(map, extra);
    for (const s of streets) { s.t0 = -1; s.done = false; shape(s); }
    // each building fills in just after the streets round it have drawn (the earliest street within ~60 m)
    const C = 60, near = new Map(), key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
    for (const s of streets) for (const [x, z] of s.pts) { const k = key(x, z); near.set(k, Math.min(near.get(k) ?? 1, s.at)); }
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    feet = (map?.feet ?? []).map(([x, z, yaw, w, d, tone]) => {
      let at = 1;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) at = Math.min(at, near.get(key(x + i * C, z + j * C)) ?? 1);
      const c = Math.cos(yaw), sn = Math.sin(yaw), corner = (u, v) => [x + u * c + v * sn, z - u * sn + v * c];
      return { at: Math.min(0.97, (at < 1 ? at : 0.3 + rnd() * 0.6) + 0.02 + rnd() * 0.05), world: [corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(w / 2, d / 2), corner(-w / 2, d / 2)], tone, t0: -1, done: false };
    }).sort((a, b) => a.at - b.at);
    chart = map?.chart ?? null; chartDrawn = false;
    // the place names come in one after another over the second half, the school last
    names = (chart?.names ?? []).map(([text, x, z, dx, dy, school], i, all) => ({ text, x, z, dx, dy, school: !!school, at: 0.42 + 0.4 * i / Math.max(1, all.length - 1), t0: -1 }));
  }
  // ---- the buildings: a soft fill and a fine outline, like a city plan
  const footPath = (ctx, f) => { ctx.beginPath(); f.world.forEach(([x, z], i) => { const [px, py] = project(x, z); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); ctx.closePath(); };
  const drawFoot = (ctx, f, a) => {
    footPath(ctx, f);
    ctx.fillStyle = f.tone ? `rgba(90,170,235,${0.34 * a})` : `rgba(60,118,182,${0.24 * a})`; ctx.fill();
    ctx.strokeStyle = f.tone ? `rgba(160,220,255,${0.75 * a})` : `rgba(120,190,245,${0.36 * a})`; ctx.lineWidth = f.tone ? 1 : 0.6; ctx.stroke();
  };
  // ---- the airport chart: the runway's edges, centreline, threshold bars and numbers; taxiway letters in yellow
  // boxes; the stands, each with its number and an airliner parked nose-in
  const planeShape = (ctx, x, y, len, ang) => {
    // top view, nose to +x, in units of half the length (wings swept back, tailplane)
    const P = [[1, 0], [0.9, 0.07], [0.25, 0.08], [-0.2, 0.9], [-0.33, 0.9], [-0.12, 0.08], [-0.78, 0.07], [-0.95, 0.34], [-1.02, 0.34], [-0.96, 0.04], [-1, 0]];
    const h = len / 2, c = Math.cos(ang), sn = Math.sin(ang);
    ctx.beginPath();
    [...P, ...P.slice(0, -1).reverse().map(([u, v]) => [u, -v])].forEach(([u, v], i) => { const px = x + (u * c - v * sn) * h, py = y + (u * sn + v * c) * h; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.closePath();
  };
  function drawChart(ctx) {
    if (!chart) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const [x0, x1, rz, rw, n0, n1] = chart.rwy, half = rw / 2;
    const [ax, ay] = project(x0, rz - half), [bx, by] = project(x1, rz + half), th = by - ay;
    ctx.fillStyle = 'rgba(20,40,80,0.55)'; ctx.fillRect(ax, ay, bx - ax, th);
    ctx.strokeStyle = 'rgba(235,245,255,0.75)'; ctx.lineWidth = 1; ctx.strokeRect(ax, ay, bx - ax, th);
    ctx.setLineDash([9, 7]); ctx.beginPath(); ctx.moveTo(ax + 40, (ay + by) / 2); ctx.lineTo(bx - 40, (ay + by) / 2);
    ctx.strokeStyle = 'rgba(235,245,255,0.6)'; ctx.stroke(); ctx.setLineDash([]);
    for (const [ex, dir] of [[ax, 1], [bx, -1]]) for (let i = 0; i < 6; i++) {                  // threshold "piano keys"
      const yy = ay + th * (0.12 + i * 0.14) + (i > 2 ? th * 0.06 : 0);
      ctx.fillStyle = 'rgba(235,245,255,0.7)'; ctx.fillRect(ex + dir * 6 - (dir < 0 ? 14 : 0), yy, 14, Math.max(1, th * 0.07));
    }
    ctx.font = `700 ${Math.max(11, Math.min(18, th * 0.75))}px Consolas, "Courier New", monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(240,248,255,0.95)';
    for (const [t, ex, rot] of [[n0, ax + 36, Math.PI / 2], [n1, bx - 36, -Math.PI / 2]]) { ctx.save(); ctx.translate(ex, (ay + by) / 2); ctx.rotate(rot); ctx.fillText(t, 0, 0); ctx.restore(); }
    // taxiway letters
    ctx.font = '700 9px "Segoe UI", Arial, sans-serif';
    for (const [t, x, z] of chart.letters) {
      const [px, py] = project(x, z), w = 7 + t.length * 6;
      ctx.fillStyle = 'rgba(250,206,40,0.95)'; ctx.beginPath(); ctx.roundRect?.(px - w / 2, py - 6, w, 12, 2); if (!ctx.roundRect) ctx.rect(px - w / 2, py - 6, w, 12); ctx.fill();
      ctx.fillStyle = '#10141c'; ctx.fillText(t, px, py + 0.5);
    }
    // stands: an airliner parked nose-in (to +z, the building), its number in front of it
    for (const [x, z, t] of chart.stands) {
      const [px, py] = project(x, z - 19.75), len = Math.max(14, 39.5 * k);
      planeShape(ctx, px, py, len, Math.PI / 2);
      ctx.fillStyle = 'rgba(205,232,255,0.82)'; ctx.fill();
      ctx.font = '600 8px "Segoe UI", Arial, sans-serif'; ctx.fillStyle = 'rgba(250,206,40,0.9)';
      ctx.fillText(t, px, py - len / 2 - 6);
    }
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }

  function resize(w, h, dpr) {
    W = w; H = h; DPR = Math.min(1.5, dpr || 1);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    layer.width = canvas.width; layer.height = canvas.height;
    ground.width = canvas.width; ground.height = canvas.height;
    for (const c of [feetL, chartL]) { c.width = canvas.width; c.height = canvas.height; }
    k = Math.max(W, H) / (2 * range);
    gg.setTransform(DPR, 0, 0, DPR, 0, 0);
    const bg = gg.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) * 0.6);
    bg.addColorStop(0, 'rgb(9,22,58)'); bg.addColorStop(1, 'rgb(3,8,24)');
    gg.fillStyle = bg; gg.fillRect(0, 0, W, H);
    // a faint blueprint grid on the ground, in world metres (every 100 m, stronger every 500 m), and a little grain
    for (let m = -6000; m <= 6000; m += 100) {
      const major = m % 500 === 0;
      gg.strokeStyle = major ? 'rgba(110,170,240,0.09)' : 'rgba(110,170,240,0.04)'; gg.lineWidth = major ? 1 : 0.6;
      const [vx] = project(centre[0] + m, 0), [, hy] = project(0, centre[1] + m);
      if (vx > -2 && vx < W + 2) { gg.beginPath(); gg.moveTo(vx, 0); gg.lineTo(vx, H); gg.stroke(); }
      if (hy > -2 && hy < H + 2) { gg.beginPath(); gg.moveTo(0, hy); gg.lineTo(W, hy); gg.stroke(); }
    }
    {
      const n = newCanvas(160, 160), ng = n.getContext('2d'), id = ng.createImageData(160, 160);
      for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 10; }
      ng.putImageData(id, 0, 0);
      gg.fillStyle = gg.createPattern(n, 'repeat'); gg.fillRect(0, 0, W, H);
    }
    for (const s of streets) { shape(s); if (s.done) commit(s); }
    fg.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const f of feet) if (f.done) drawFoot(fg, f, 1);
    chartDrawn = false;
  }

  // ---- `shown`: how far down the street list the drawing has got (the pace itself: see HOLD and TAU below)
  let target = 0, shown = 0, speed = 0, finRate = 0, fade = 1, live = true, last = -1, finished = false;
  // the pace is the drawing's own, by time (about four seconds to draw most of the map), not the load's: tied to the
  // load, a fast load drew almost nothing before the hand-over and the animation read as missing
  // the pace: the map draws over about as long as the page takes to load (eta, ms: the last visit's load, main.js),
  // easing out as it goes (most of it early, the rest coming in ever more slowly), so it's still drawing, not sitting
  // finished, when the load completes; the last tenth is kept for that moment (finish(): a brisk close, then 3D)
  const HOLD = 0.9, TAU = Math.max(2.5, eta / 1000 / 2.2);
  let t0 = -1;
  const active = [], st = { n: 0, gap: 0, t: 0, work: 0 };

  function frame(now) {
    if (!live) return;
    if (onStats && last >= 0) {               // (frame timing, for ?debug: the longest gap between frames each second)
      st.n++; st.gap = Math.max(st.gap, now - last);
      if (now - st.t > 1000) { onStats({ fps: Math.round(st.n * 1000 / (now - st.t)), maxGapMs: Math.round(st.gap), workMs: +st.work.toFixed(1), active: active.length, shown: +shown.toFixed(3) }); st.n = 0; st.gap = 0; st.work = 0; st.t = now; }
    }
    const dt = last < 0 ? 0 : Math.min(0.05, (now - last) / 1000); last = now;
    // the last share of the streets is kept for the end (a closing flourish once everything is in); until then the
    // pace follows the load, a little ahead of it, and where it catches up it slows to a creep, never to a stop
    if (t0 < 0 && streets.length) t0 = now;
    if (finRate) {
      speed += (finRate - speed) * Math.min(1, dt * 6);              // a quick but eased close
      shown = Math.min(1, shown + speed * dt);
    } else if (t0 >= 0) {
      const goal = HOLD * (1 - Math.exp(-(now - t0) / 1000 / TAU));
      shown += (goal - shown) * Math.min(1, dt * 4);                 // (smoothly after it: never a jump)
    }
    for (const s of streets) {
      if (s.t0 >= 0) continue;
      if (s.at > shown) break;
      s.t0 = now; active.push(s);
      if (finRate) s.dur = Math.min(s.dur, 0.6);      // (the closing flourish is brisk)
    }

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (fade > 0) { g.globalAlpha = fade; g.drawImage(ground, 0, 0); g.globalAlpha = 1; }
    // the buildings filling in behind the streets (settled ones on their own layer)
    g.drawImage(feetL, 0, 0);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const f of feet) {
      if (f.done) continue;
      if (f.at > shown) break;
      if (f.t0 < 0) f.t0 = now;
      const a = Math.min(1, (now - f.t0) / 600);
      if (a >= 1) { f.done = true; fg.setTransform(DPR, 0, 0, DPR, 0, 0); drawFoot(fg, f, 1); }
      else drawFoot(g, f, easeOut(a));
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    // the airport chart fades in with the airfield's first lines
    const chartA = Math.min(1, Math.max(0, (shown - 0.06) / 0.12));
    if (chart && chartA > 0) {
      if (!chartDrawn) { cg.setTransform(1, 0, 0, 1, 0, 0); cg.clearRect(0, 0, chartL.width, chartL.height); drawChart(cg); chartDrawn = true; }
      g.globalAlpha = chartA; g.drawImage(chartL, 0, 0); g.globalAlpha = 1;
    }
    g.drawImage(layer, 0, 0);

    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = active.length - 1; i >= 0; i--) {
      const s = active[i], t = (now - s.t0) / 1000 / s.dur;
      if (t < 1) {
        const u = easeOut(t);
        // a soft halo under a bright core (two plain strokes: canvas shadows are too slow for hundreds of lines)
        const [hx, hy] = trace(g, s, s.len * u);
        g.strokeStyle = 'rgba(120,210,255,0.16)'; g.lineWidth = s.lw + 5; g.stroke();
        g.strokeStyle = s.hot; g.lineWidth = s.lw + 0.5; g.stroke();
        const r = (5 + s.lw * 3) * Math.min(1, 0.4 + s.len / 160) * (1 - t * 0.6);
        g.globalAlpha = Math.min(1, t * 6);
        g.drawImage(spark, hx - r, hy - r, r * 2, r * 2);
        g.globalAlpha = 1;
        continue;
      }
      if (!s.done) { s.done = true; commit(s); }
      const glow = 1 - (t - 1) * s.dur / 0.9;                 // 0.9 s of afterglow
      if (glow <= 0) { active.splice(i, 1); continue; }
      trace(g, s, s.len);
      g.strokeStyle = `rgba(150,220,255,${0.22 * glow})`; g.lineWidth = s.lw + 4 * glow; g.stroke();
    }

    drawLanding(now);
    drawNames(now);
    if (onStats) st.work = Math.max(st.work, performance.now() - now);
    // (finished once every street is under way: the last ones finish into the dissolve)
    if (finRate && !finished && streets.every((s) => s.t0 >= 0)) { finished = true; onFinished(); }
    raf(frame);
  }
  /** the load's progress as a landing: an airliner in on the approach from the east, its shadow closing in as it
   *  descends, touching down as the load completes and rolling out as the map hands over */
  function drawLanding(now) {
    if (!chart?.land) return;
    const [xA, xT, xR, z] = chart.land;
    const p = Math.min(1, shown / HOLD), q = Math.max(0, (shown - HOLD) / (1 - HOLD));
    const air = p < 1 ? 1 - easeOut(p) * 0.92 : 0.08 * (1 - Math.min(1, q * 4));   // height, 1 far out .. 0 on the ground
    const x = p < 1 ? xA + (xT - xA) * (1 - Math.pow(1 - p, 1.3)) : xT + (xR - xT) * easeOut(q);
    const [px, py] = project(x, z), len = 30 + 22 * air;
    if (px < -60 || px > W + 60) return;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    // the shadow on the ground, off to the side by the height; then the aircraft, its landing lights, a glow trail
    planeShape(g, px + 26 * air, py + 34 * air, 30, Math.PI); g.fillStyle = 'rgba(0,6,20,0.45)'; g.fill();
    const tr = g.createLinearGradient(px, py, px + 120, py);
    tr.addColorStop(0, 'rgba(140,215,255,0.35)'); tr.addColorStop(1, 'rgba(140,215,255,0)');
    g.strokeStyle = tr; g.lineWidth = 2.5; g.beginPath(); g.moveTo(px + len * 0.4, py); g.lineTo(px + 120, py); g.stroke();
    planeShape(g, px, py, len, Math.PI); g.fillStyle = 'rgba(245,250,255,0.96)'; g.fill();
    g.strokeStyle = 'rgba(120,200,255,0.9)'; g.lineWidth = 1; g.stroke();
    const blink = (now / 1000) % 1 < 0.5 ? 1 : 0.35, r = 10;
    g.globalAlpha = blink; g.drawImage(spark, px - len / 2 - r, py - r, r * 2, r * 2); g.globalAlpha = 1;
  }
  /** the place names: a dot on the place, a fine line out to the name; the school's dot keeps pulsing */
  function drawNames(now) {
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const n of names) {
      if (n.at > shown && n.t0 < 0) continue;
      if (n.t0 < 0) n.t0 = now;
      const t = (now - n.t0) / 1000, [px, py] = project(n.x, n.z), u = easeOut(Math.min(1, t / 0.7)), ex = px + n.dx * u, ey = py + n.dy * u;
      const col = n.school ? '95,208,255' : '220,238,255';
      if (n.school) for (let k2 = 0; k2 < 2; k2++) {           // the pulse: rings going out from the school
        const ph = ((t + k2 * 0.8) % 1.6) / 1.6;
        g.beginPath(); g.arc(px, py, 6 + ph * 34, 0, Math.PI * 2); g.strokeStyle = `rgba(${col},${0.7 * (1 - ph)})`; g.lineWidth = 1.5; g.stroke();
      }
      g.beginPath(); g.arc(px, py, n.school ? 4.5 : 3, 0, Math.PI * 2); g.fillStyle = `rgba(${col},${Math.min(1, t * 3)})`; g.fill();
      g.beginPath(); g.moveTo(px, py); g.lineTo(ex, ey); g.strokeStyle = `rgba(${col},0.7)`; g.lineWidth = 1; g.stroke();
      const a = Math.max(0, Math.min(1, (t - 0.45) / 0.5));
      if (a <= 0) continue;
      g.font = n.school ? '700 15px "Segoe UI", Arial, sans-serif' : '600 11px "Segoe UI", Arial, sans-serif';
      if ('letterSpacing' in g) g.letterSpacing = n.school ? '0.06em' : '0.16em';
      const txt = n.school ? n.text : n.text.toUpperCase(), tw = g.measureText(txt).width, left = n.dx < 0 ? ex - tw - 8 : ex + 8;
      g.fillStyle = `rgba(3,8,24,${0.6 * a})`; g.fillRect(left - 5, ey - (n.school ? 13 : 10), tw + 10, n.school ? 20 : 16);
      g.fillStyle = `rgba(${col},${a})`; g.fillText(txt, left, ey + (n.school ? 2 : 1));
      if ('letterSpacing' in g) g.letterSpacing = '0px';
    }
  }
  raf(frame);

  return {
    setMap, resize,
    progress(p) { target = Math.max(target, Math.min(1, p)); },
    finish() {
      target = 1;
      finRate = Math.max(0.15, (1 - shown) / 0.7);    // the rest in under a second
      if (!streets.length) { finished = true; onFinished(); }
    },
    setFade(f) { fade = f; },
    stop() { live = false; },
  };
}

// ---------------------------------------------------------------- the worker
const IN_WORKER = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
if (IN_WORKER) {
  // a frame when the browser gives one; if it doesn't within 50 ms (a worker's frames can stall: a covered window, a
  // busy compositor), a timer stands in, so the streets always draw
  const raf = (f) => {
    let done = false;
    const go = (t) => { if (done) return; done = true; try { f(t ?? performance.now()); } catch (e) { self.postMessage({ type: 'error', message: String(e?.message ?? e), stack: String(e?.stack ?? '') }); } };
    if (self.requestAnimationFrame) self.requestAnimationFrame(go);
    setTimeout(() => go(performance.now()), 50);
  };
  let eng = null;
  self.onmessage = ({ data: m }) => {
    if (m.type === 'init') {
      eng = createEngine(m.canvas, m, raf, () => self.postMessage({ type: 'finished' }), m.debug ? (x) => self.postMessage({ type: 'stats', x }) : null);
      self.postMessage({ type: 'ready' });
      eng.resize(m.w, m.h, m.dpr);
      fetch(m.mapUrl).then((r) => r.json()).then((map) => eng.setMap(map)).catch(() => eng.setMap(null));
    } else if (m.type === 'resize') eng?.resize(m.w, m.h, m.dpr);
    else if (m.type === 'progress') eng?.progress(m.p);
    else if (m.type === 'finish') eng?.finish();
    else if (m.type === 'fade') eng?.setFade(m.f);
    else if (m.type === 'stop') { eng?.stop(); self.close(); }
  };
}

// ---------------------------------------------------------------- the page's side
export function startStreets({ canvas, mapUrl, centre, range, extra = [], eta = 9000 }) {
  let done = null;
  const finished = new Promise((r) => { done = r; });
  let send;
  const size = () => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 });
  let worker = null;
  if (canvas.transferControlToOffscreen && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./streets.js', import.meta.url), { type: 'module' });
      const off = canvas.transferControlToOffscreen();
      worker.onmessage = ({ data }) => { if (data.type === 'finished') done(); else if (data.type === 'stats') (window.__streetsStats ||= []).push({ t: performance.now() | 0, ...data.x }); };
      worker.postMessage({ type: 'init', canvas: off, mapUrl: new URL(mapUrl, location.href).href, centre, range, extra, eta, debug: /[?&]debug/.test(location.search), ...size() }, [off]);
      send = (m) => worker.postMessage(m);
    } catch (e) { worker = null; }
  }
  if (!worker) {   // no OffscreenCanvas: the same drawing, on the page
    const eng = createEngine(canvas, { centre, range, extra, eta }, requestAnimationFrame, () => done());
    eng.resize(innerWidth, innerHeight, devicePixelRatio);
    fetch(mapUrl).then((r) => r.json()).then((m) => eng.setMap(m)).catch(() => eng.setMap(null));
    send = (m) => {
      if (m.type === 'resize') eng.resize(m.w, m.h, m.dpr); else if (m.type === 'progress') eng.progress(m.p);
      else if (m.type === 'finish') eng.finish(); else if (m.type === 'fade') eng.setFade(m.f); else if (m.type === 'stop') eng.stop();
    };
  }
  const onResize = () => send({ type: 'resize', ...size() });
  addEventListener('resize', onResize);
  return {
    get scale() { return Math.max(innerWidth, innerHeight) / (2 * range); },
    progress(p) { send({ type: 'progress', p }); },
    /** the load is done: the rest of the streets come in (a couple of seconds); resolves when they've settled */
    // (never waits long for the last streets: the worker's frames are the browser's to give)
    finish() { send({ type: 'finish' }); return Promise.race([finished, new Promise((r) => setTimeout(r, 1000))]); },
    setFade(f) { send({ type: 'fade', f }); },
    stop() { removeEventListener('resize', onResize); send({ type: 'stop' }); },
  };
}
