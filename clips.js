// The room visits as video. Each walk from reception into a room's screen (and airside's walk out to the ramp) was
// filmed from the 3D scene itself (main.js ?record=rooms, frame by frame, far larger than shown; tools/encode_rooms.sh),
// so a visit plays the same walk at full quality on any device, without a stutter and without building anything.
// The way back is the same frames reversed. video/rooms.json lists the clips:
//   { v, fps, shapes: { '1440': [ids], '1080': [ids], p: [ids] }, dur: { A: s, ... } }
// '1440' and '1080' are 16:9; 'p' is filmed upright (1:2), for phones held upright, where the camera inside the school
// sees wider (main.js portraitFov); its R is reception itself, the view widening from the fly-in's.
//
// 'p720' is 'p' at two thirds the size, for phones whose screen it fills and for slow connections.
//
// createClips({ before, note, big, small }) -> {     (big: 1440 allowed, where the screen has the pixels)
//   ready: Promise<bool>       the list is here
//   has(id)                    a clip of this visit for this screen's shape
//   prefetch(ids)              the clips loading ahead, one after another (not on a phone, or with data saver: there
//                              each loads once a finger is on its button, warm)
//   warm(id)                   this visit's clip loading now (a finger down on its button)
//   play(id, dir, { fade, onShown }): Promise<bool>  'in' or 'out' plays over the page (onShown: once it covers it);
//                              true once it has played through. The clip stays on screen, on its last frame, until hide()
//   reception(): Promise<bool> (phones held upright, with no 3D) reception's own view, kept under the rest
//   hide(fade)                 every clip but reception's off the screen
//   skip()                     the clip playing jumps to its last frame (it ends there, as if played through)
//   through()                  the clip on top (ended, on its last frame) pushes on in, as the page takes over
// }

const once = (el, ev) => new Promise((r) => el.addEventListener(ev, r, { once: true }));

export function createClips({ before = null, note = () => () => {}, big = true, small = false } = {}) {
  const layer = document.createElement('div');
  layer.className = 'clips';
  layer.setAttribute('aria-hidden', 'true');
  if (before) before.before(layer); else document.body.prepend(layer);

  let man = null;
  const ready = fetch('video/rooms.json').then((r) => (r.ok ? r.json() : null)).then((m) => { man = m; return !!m; }).catch(() => false);
  const failed = new Set();
  // this screen's shape: upright (a portrait cut), else 16:9 at 1440 where the screen has the pixels for it
  const shape = () => {
    if (!man) return null;
    const W = innerWidth, H = innerHeight, d = devicePixelRatio || 1;
    if (H > W * 1.05 && man.shapes.p) return small && man.shapes.p720 ? 'p720' : 'p';   // (small: a screen 720p fills, or a slow connection)
    if (big && man.shapes['1440'] && (W * d > 2100 || H * d > 1200)) return '1440';   // (big: not on a phone)
    return man.shapes['1080'] ? '1080' : null;
  };
  /** the shape a room plays in: this screen's, or where it wasn't filmed that large, the next one down */
  const shapeOf = (id) => { const s = shape(); return s === '1440' && !man.shapes['1440'].includes(id) ? '1080' : s; };
  const url = (id, dir, s) => `video/r${id}-${dir}-${s}.mp4?v=${man.v}`;
  const has = (id, s = man && shapeOf(id)) => !!(s && man.shapes[s]?.includes(id) && !failed.has(id));

  // (ahead of time: each clip's video made and left to load, preload=auto, the browser buffering as it sees fit. Not on
  // a phone or with data saver on: every video element waiting holds a decoder and its frames (and even preload=metadata
  // fetches a couple of megabytes each), so there a visit's clip loads once a finger is on its button (warm), the
  // moment before the click, and only the rooms visited cost any data or memory)
  const light = !big || !!navigator.connection?.saveData;
  const els = new Map();
  async function prefetch(ids) {
    await ready;
    if (light) return;
    const s = shape();
    for (const id of ids) {
      const key = `${id}-in-${s}`;
      if (!has(id, s) || els.has(key)) continue;
      const v = video(url(id, 'in', s)); els.set(key, v);
      await Promise.race([once(v, 'canplaythrough'), once(v, 'error'), new Promise((r) => setTimeout(r, 12000))]);
    }
  }
  function warm(id) {
    if (!man) return;
    const s = shapeOf(id), key = `${id}-in-${s}`;
    if (!has(id, s)) return;
    let v = els.get(key);
    if (!v) { v = video(url(id, 'in', s)); els.set(key, v); }
    else if (v.preload !== 'auto') { v.preload = 'auto'; v.load(); }
  }
  let base = null;   // (reception's view, on a phone with no 3D)
  function video(src, preload = 'auto') {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = preload; v.disablePictureInPicture = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.src = src;
    layer.append(v);
    return v;
  }
  /** plays one clip from its start; resolves true when it has played through (it stays, on its last frame) */
  async function play(id, dir, { fade = false, rate = 1, onShown = () => {} } = {}) {
    await ready;
    const s = man && shapeOf(id);
    if (!has(id, s)) return false;
    const key = `${id}-${dir}-${s}`;
    let v = els.get(key);
    if (!v) { v = video(url(id, dir, s)); els.set(key, v); }
    else if (v.preload !== 'auto') { v.preload = 'auto'; v.load(); }   // (only its first bytes so far)
    let done = () => {};
    try {
      if (v.readyState < 3) {
        done = note();   // ("Opening the door…" while it loads, if it takes a moment)
        // (a video loaded ahead but never played may have been set aside by the browser, its loading stopped until it
        // plays: so it plays, unseen, until it can, and is wound back to its start below)
        v.play().catch(() => {});
        await Promise.race([once(v, 'canplay'), once(v, 'error'), new Promise((r) => setTimeout(r, 20000))]);
        v.pause();
      }
      if (v.error || v.readyState < 2) throw new Error('clip would not load: ' + key);
      if (v.currentTime !== 0) { v.currentTime = 0; await once(v, 'seeked'); }
      v.classList.toggle('is-fade', fade);
      if (id === 'R') layer.prepend(v); else layer.append(v);   // (on top of any clip already showing; reception under them all: a room may have been tapped already)
      v.playbackRate = rate;
      await v.play();
      // shown with its first frame on the screen (not a frame before)
      await new Promise((r) => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => r()) : setTimeout(r, 40)));
      done();
      v.classList.add('is-on');
      if (id === 'R') base = v;   // (from now, not once it has played: a visit begun meanwhile leaves it be)
      setTimeout(onShown, fade ? 300 : 0);   // (once it covers the screen)
      // the one under it (the way in, when this is the way back) let go of
      if (id !== 'R') for (const [k, o] of els) if (o !== v && o !== base && o.classList.contains('is-on')) setTimeout(() => { o.classList.remove('is-on'); o.pause(); }, 120);
      if (dir === 'in' && id !== 'R' && !els.has(`${id}-out-${s}`)) els.set(`${id}-out-${s}`, video(url(id, 'out', s)));   // (the way back, loading while this plays)
      if (id !== 'R' || !playing) playing = v;
      if (!v.ended) await Promise.race([once(v, 'ended'), once(v, 'error'), stall(v)]);
      if (playing === v) playing = null;
      if (v.error) throw v.error;
      return true;
    } catch (e) {
      done();
      console.warn('clip: the live walk instead', e);
      failed.add(id);
      v.classList.remove('is-on');
      return false;
    }
  }
  /** resolves if the clip stops moving (its stream stalls, now and then): nudged once; still stuck, it's taken as
   *  played through, so a visit never holds on one frame (the page, or reception, takes over). Not counted while the tab
   *  is in the background, where video pauses anyway */
  function stall(v) {
    return new Promise((res) => {
      let last = -1, still = 0, nudged = false;
      const iv = setInterval(() => {
        if (v.ended || v.error || !v.src) { clearInterval(iv); return; }
        if (document.visibilityState !== 'visible' || v.currentTime !== last) { last = v.currentTime; still = 0; return; }
        still += 0.5;
        if (!nudged && still >= 2.5) { nudged = true; still = 0; console.warn('clip stalled; nudging it'); v.currentTime = v.currentTime + 0.001; v.play().catch(() => {}); }
        else if (nudged && still >= 4) { console.warn('clip stuck; going on'); clearInterval(iv); v.pause(); res(); }
      }, 500);
    });
  }
  /** hides every clip but reception's (fade: over a quarter of a second, from the picture beneath taking over) */
  function hide(fade = false) {
    for (const [k, v] of els) {
      if (v === base) continue;
      v.classList.toggle('is-fade', fade);
      v.classList.remove('is-on');
      v.pause();
      // (a clip played lets go of its video memory; the next visit loads it again, from the browser's cache)
      setTimeout(() => { if (!v.classList.contains('is-on')) { v.removeAttribute('src'); v.load(); v.remove(); els.delete(k); } }, fade ? 600 : 50);
    }
  }
  // (a tab put in the background pauses its videos: back in front, the clip that was playing goes on)
  let playing = null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && playing && playing.paused && !playing.ended) playing.play().catch(() => {});
  });
  function skip() {
    const v = playing;
    if (!v || v.ended || !isFinite(v.duration)) return false;
    v.currentTime = v.duration;   // ('ended' follows, and the visit goes on from the last frame)
    if (v.paused) v.play().catch(() => {});
    return true;
  }
  function through() {
    const v = [...layer.children].reverse().find((o) => o !== base && o.classList.contains('is-on'));
    if (v) { void v.offsetWidth; v.classList.add('is-through'); }
  }
  async function reception() {
    await ready;
    const s = shape();
    if (!s?.startsWith('p') || !has('R', s)) return false;
    return play('R', 'in', { fade: true });
  }
  return { ready, has: (id) => !!man && has(id), prefetch, warm, play, hide, skip, through, reception, shape };
}
