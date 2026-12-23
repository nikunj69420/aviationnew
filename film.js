// The intro as video: filmed from the 3D scene itself (main.js ?record=N, frame by frame; tools/frame_receiver.py;
// tools/encode_intro.sh), so a visit can start without building the whole city and airport on the visitor's machine.
//   a: the descent from the loading screen's street map to the opening view, and a few seconds over it while an
//      airliner takes off; played as it comes
//   c: the fly-in, from the opening view to reception (60 fps), moved along by the scroll, either way (a keyframe every
//      8 frames, so that any moment of it comes up at once: tools/quick_clips.py)
// There can be a few takes (other airlines on the jets, the traffic elsewhere); a visit gets one at random, not the
// one it had last time. video/intro.json lists them.
//
// createFilm({ after, small, portrait, onProgress }) -> {
//   ready: Promise<manifest>      both clips can play through
//   playDescent(): Promise<bool>  a starts; false if the browser won't play it (the fly-in's first frame stands in)
//   follow(t)                     each frame of the way in: c goes to t (s), where the scroll is
//   walkTime()                    where c is (s)
//   update(shown)                 each frame: whether the film is the picture (it fades off where the 3D takes over)
//   dropDescent()                 a let go of (at reception, where it's never shown again)
//   remove()
// }

const once = (el, ev) => new Promise((r) => el.addEventListener(ev, r, { once: true }));
const canPlay = (v) => (v.readyState >= 4 ? null : Promise.race([once(v, 'canplaythrough'), new Promise((r) => setTimeout(r, 15000))]));

export function createFilm({ after, small = false, portrait = false, onProgress = () => {} }) {
  const wrap = document.createElement('div');
  wrap.className = 'film';
  wrap.setAttribute('aria-hidden', 'true');
  const clip = () => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disablePictureInPicture = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    return v;
  };
  const a = clip(), c = clip();
  a.className = 'film__a'; c.className = 'film__c';
  wrap.append(c, a);                 // (a over c until the fly-in starts)
  after.after(wrap);

  let man = null;
  const prog = { a: 0, c: 0 };
  const watch = (v, k) => v.addEventListener('progress', () => {
    if (v.duration && v.buffered.length) { prog[k] = v.buffered.end(v.buffered.length - 1) / v.duration; onProgress(Math.min(0.98, 0.45 * prog.a + 0.55 * prog.c)); }
  });
  watch(a, 'a'); watch(c, 'c');

  const ready = fetch('video/intro.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('no video/intro.json')))).then(async (m) => {
    man = m;
    if (!m.c) throw new Error('film: no fly-in clip');
    const upright = portrait && m.portrait?.length > 0, takes = upright ? m.portrait : m.takes;
    let last = null;
    try { last = +localStorage.getItem('as360-take'); } catch (e) { /* private mode */ }
    const pool = takes.length > 1 ? takes.filter((t) => t !== last) : takes;
    const take = pool[(Math.random() * pool.length) | 0];
    try { localStorage.setItem('as360-take', String(take)); } catch (e) { /* private mode */ }
    const shape = upright ? (small && m.p720 ? 'p720' : 'p') : small ? '720' : '1080';
    man.take = take; man.shape = shape;
    a.src = `video/t${take}a-${shape}.mp4?v=${m.v}`;
    c.src = `video/t${take}c-${shape}.mp4?v=${m.v}`;
    await Promise.all([canPlay(a), canPlay(c)]);
    if (a.error || c.error) throw new Error('film: the browser can not play it');
    // the fly-in's decoder warmed now (a moment of it played, under a, and wound back): started cold on the click,
    // its first frames came half a second late
    try {
      await c.play();
      await new Promise((r) => (c.requestVideoFrameCallback ? c.requestVideoFrameCallback(() => r()) : setTimeout(r, 80)));
      c.pause(); c.currentTime = 0; await once(c, 'seeked');
    } catch (e) { /* (autoplay refused: it starts on the click instead) */ }
    onProgress(1);
    return man;
  });

  let shownLast = null;
  // following the scroll: forwards c plays, faster the further behind it is, so every frame of it is seen and it eases to
  // a stop where the scroll does; backwards (which no browser plays), it's set there, one step at a time. A browser that
  // won't play it (a battery saver) sets it both ways
  let playing = false, sets = false, under = false, stuckAt = -1, stuckFor = 0, last = 0;
  const halt = () => { if (playing) { playing = false; c.pause(); } };
  function set(t) { if (!c.seeking && Math.abs(c.currentTime - t) > 0.012) c.currentTime = t; }
  return {
    ready,
    get take() { return man?.take; },
    async playDescent() {
      a.currentTime = 0;
      try { await a.play(); return true; } catch (e) {
        // (autoplay refused, a battery saver: the fly-in's first frame stands in, the same view)
        a.style.opacity = '0'; return false;
      }
    },
    follow(t) {
      if (!man || !(c.duration > 0)) return;
      t = Math.max(0, Math.min(t, c.duration - 0.02));
      if (t > 0.02 && !under) { under = true; a.classList.add('is-gone'); setTimeout(() => a.pause(), 600); }   // (c is under it, on the same view: a fades off)
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000), d = t - c.currentTime; last = now;
      // (a stream that has stopped coming in: after a few seconds, straight to where the scroll is)
      stuckFor = d > 0.3 && c.currentTime === stuckAt && document.visibilityState === 'visible' ? stuckFor + dt : 0; stuckAt = c.currentTime;
      if (stuckFor > 3) { stuckFor = 0; sets = true; console.warn('film: the fly-in stalled; set along instead'); }
      if (d < 0.03 || sets) { halt(); if (sets || d < -0.03) set(t); return; }
      const rate = Math.min(4, Math.max(0.25, Math.round(d * 5 * 4) / 4));
      if (c.playbackRate !== rate) c.playbackRate = rate;
      if (!playing) { playing = true; c.play()?.catch((e) => { if (e.name === 'NotAllowedError') sets = true; playing = false; }); }
    },
    walkTime() { return c.currentTime; },
    update(shown) {
      if (shown !== shownLast) { shownLast = shown; wrap.classList.toggle('is-off', !shown); }
    },
    /** the descent let go of (at reception: it's never shown again, and its decoder and frames are memory a phone needs.
     *  Not while the fly-in plays, to keep anything from touching its stream) */
    dropDescent() { a.pause(); a.removeAttribute('src'); a.load(); },
    remove() { wrap.remove(); for (const v of [a, c]) { v.pause(); v.removeAttribute('src'); v.load(); } },
  };
}
