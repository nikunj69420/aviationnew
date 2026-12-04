// Motion for the room pages. Each page's hero is a short film written to the HyperFrames contract: one paused GSAP
// timeline, every visible property a function of its time, registered on window.__timelines. Its first frame (t = 0)
// is a composed still (the aurora, the radar at rest, the title as a faint ghost of itself), and that still is what
// the room's screen shows in 3D (main.js snapshots the page before any of this plays). So when the camera reaches the
// screen, the film simply starts from the picture you were looking at (onetake: one continuous shot, no cut).
//
// Motion craft (HyperFrames): arrivals on long-tailed ease-outs (expo, power4); every hero's title enters its own way
// (a name letter by letter, words rising and inking in, words out of a blur, one line sliding up), then holds dead
// still; the accent word gets a light sweeping across it and a hand-drawn swoosh; the numbers roll like an odometer;
// something carries across the frame (the flight path, drawn by a small airliner flying it). Around the film, live
// loops keep the page breathing: the radar's sweep, its pulses and contacts, the caret, the plane's next pass.

const NS = 'http://www.w3.org/2000/svg';

/** the logo's 360 radar, as a scope: rings, bearing ticks, cross hairs, a sweep wedge, pulse rings and four contacts */
function radarSVG() {
  let ticks = '';
  for (let d = 0; d < 360; d += 10) {
    const a = (d / 180) * Math.PI, r0 = d % 30 ? 47 : 45.5;
    ticks += `<line x1="${50 + Math.cos(a) * r0}" y1="${50 + Math.sin(a) * r0}" x2="${50 + Math.cos(a) * 49}" y2="${50 + Math.sin(a) * 49}"/>`;
  }
  const blips = [[38, 22], [64, 31], [71, 66], [30, 63]].map(([x, y], i) => `<circle class="rp-blip" data-i="${i}" cx="${x}" cy="${y}" r="1.1"/>`).join('');
  return `<svg viewBox="0 0 100 100" xmlns="${NS}">
    <defs><linearGradient id="rp-sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4cc3f2" stop-opacity="0"/><stop offset="1" stop-color="#4cc3f2" stop-opacity=".35"/></linearGradient></defs>
    <g class="rp-radar__face" fill="none" stroke="#4cc3f2" stroke-width=".25" opacity=".55">
      <circle cx="50" cy="50" r="49"/><circle cx="50" cy="50" r="36.75"/><circle cx="50" cy="50" r="24.5"/><circle cx="50" cy="50" r="12.25"/>
      <line x1="1" y1="50" x2="99" y2="50" opacity=".5"/><line x1="50" y1="1" x2="50" y2="99" opacity=".5"/>
      <g stroke-width=".35">${ticks}</g>
    </g>
    <circle class="rp-pulse" cx="50" cy="50" r="4"/><circle class="rp-pulse" cx="50" cy="50" r="4"/>
    ${blips}
    <g class="rp-radar__sweep" style="transform-origin:50px 50px"><path d="M50 50 L99 50 A49 49 0 0 0 92.4 25.5 Z" fill="url(#rp-sw)"/><line x1="50" y1="50" x2="99" y2="50" stroke="#a6ebff" stroke-width=".4"/></g>
  </svg>`;
}

/** a small airliner seen from above, nose to +x */
const PLANE = `<svg class="rp-plane" viewBox="-16 -16 32 32" xmlns="${NS}" aria-hidden="true"><path d="M14 0c0-1.2-1-1.6-2.2-1.6H4L-4-12h-3l4 10.4h-6.4L-12-5h-2.4l1.6 5-1.6 5H-12l2.6-3.4H-3L-7 12h3l8-10.4h7.8C13 1.6 14 1.2 14 0z"/></svg>`;

/** wrap a title's words (or letters) in spans, keeping inline markup such as the accent word */
function split(el, mode) {
  const walk = (node) => {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const p of ch.textContent.split(/(\s+)/)) {
          if (!p) continue;
          if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); continue; }
          const s = document.createElement('span'); s.className = 'w'; frag.appendChild(s);
          if (mode !== 'letters') { s.textContent = p; continue; }
          s.style.whiteSpace = 'nowrap';                    // (a word's letters stay together: a name wraps between words)
          for (const c of p) { const l = document.createElement('span'); l.className = 'l'; l.textContent = c; s.appendChild(l); }
        }
        ch.replaceWith(frag);
      } else if (ch.nodeType === 1) walk(ch);
    }
  };
  walk(el);
  return [...el.querySelectorAll(mode === 'letters' ? '.l' : '.w')];
}

/** a brush-like swoosh under an accent word: one stroke, thicker in the middle (two passes) */
function addSwoosh(el) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'rp-swoosh'); svg.setAttribute('viewBox', '0 0 200 20'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M3 13 C 40 6, 90 4, 130 8 S 185 15, 197 7"/><path d="M14 15 C 60 9, 110 8, 150 11 S 182 14, 192 11" style="stroke-width:3;opacity:.55"/>';
  el.appendChild(svg);
  return [...svg.querySelectorAll('path')];
}

/** an odometer: each digit of the final figure becomes a column of 0-9 (twice round) that rolls to its digit */
function odometer(el) {
  const final = el.dataset.count, suffix = el.dataset.suffix || '';
  const text = Number(final).toLocaleString('en-IN') + suffix;
  el.textContent = '';
  el.setAttribute('aria-label', text);
  const cols = [];
  for (const ch of text) {
    if (/\d/.test(ch)) {
      const box = document.createElement('span'); box.className = 'rp-odo'; box.setAttribute('aria-hidden', 'true');
      const col = document.createElement('span'); col.className = 'rp-odo__col';
      for (let k = 0; k < 20; k++) { const d = document.createElement('span'); d.textContent = String(k % 10); col.appendChild(d); }
      const d = document.createElement('span'); d.textContent = ch; col.appendChild(d);   // the 21st: the figure itself
      box.appendChild(col); el.appendChild(box); cols.push(col);
    } else {
      const s = document.createElement('span'); s.className = 'rp-odo__sep'; s.setAttribute('aria-hidden', 'true'); s.textContent = ch; el.appendChild(s);
    }
  }
  return { cols, seps: [...el.querySelectorAll('.rp-odo__sep')] };
}

/** the page fonts as @font-face rules with the files inlined (latin subsets only), for the screen snapshot: main.js
 *  draws the page's first frame through an SVG image, and an SVG image can't fetch fonts of its own */
let FONT_CSS = null;
export function embeddedFontCSS() {
  FONT_CSS ??= (async () => {
    const link = document.querySelector('link[href*="fonts.googleapis.com/css2"]');
    if (!link) return '';
    const css = await fetch(link.href).then((r) => r.text());
    const blocks = css.split(/(?=\/\*\s*[\w-]+\s*\*\/)/).filter((b) => /^\/\*\s*latin\s*\*\//.test(b));
    const toData = async (url) => {
      const buf = await fetch(url).then((r) => r.arrayBuffer());
      let bin = ''; const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return `data:font/woff2;base64,${btoa(bin)}`;
    };
    const out = [];
    for (const b of blocks) {
      const m = b.match(/url\((https:[^)]+)\)/);
      out.push(m ? b.replace(m[1], await toData(m[1])) : b);
    }
    return out.join(String.fromCharCode(10));
  })().catch(() => '');
  return FONT_CSS;
}

export function initPages(pageEl, gsap) {
  window.__timelines = window.__timelines || {};
  // the films are set up with the page laid out but invisible: GSAP measures an element inside display:none by
  // lifting it out and putting it back before the next element, which moves the spaces between a title's words
  const wasHidden = pageEl.hidden, secs = [...pageEl.querySelectorAll('[data-page][hidden]')];
  pageEl.style.visibility = 'hidden'; pageEl.hidden = false; for (const sec of secs) sec.hidden = false;
  const films = {}, loops = {};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  for (const hero of pageEl.querySelectorAll('[data-hero]')) {
    const id = hero.dataset.hero;
    hero.querySelector('.rp-radar').innerHTML = radarSVG();
    const tl = gsap.timeline({ paused: true });
    const q = (sel) => hero.querySelector(sel), qa = (sel) => [...hero.querySelectorAll(sel)];
    const title = q('.rp-title'), mode = title.dataset.split;
    const path = q('.rp-flight path'), len = path.getTotalLength();

    // ---- the shared opening: the flight path draws across the frame, the radar comes up to strength
    gsap.set(path, { strokeDasharray: len, strokeDashoffset: len });
    tl.to(path, { strokeDashoffset: 0, duration: 1.6, ease: 'power2.inOut' }, 0);
    gsap.set(q('.rp-radar'), { opacity: 0.35, scale: 0.92 });
    tl.to(q('.rp-radar'), { opacity: 1, scale: 1, duration: 1.2, ease: 'expo.out' }, 0.15);

    // ---- the eyebrow types itself in, like a transmission, behind a caret
    const eb = q('.rp-eyebrow'), ebText = eb.textContent;
    eb.setAttribute('aria-label', ebText);
    eb.innerHTML = `<span class="rp-eyebrow__t" aria-hidden="true"></span><span class="rp-caret" aria-hidden="true"></span>`;
    const ebT = eb.firstChild, ebSt = { n: 0 };
    const typeOn = () => { ebT.textContent = ebText.slice(0, Math.round(ebSt.n)); };
    typeOn();
    tl.to(ebSt, { n: ebText.length, duration: Math.min(1.1, ebText.length * 0.025), ease: 'none', onUpdate: typeOn }, 0.05);

    // ---- the title: a ghost of itself at t = 0, then its own entrance, landing still
    if (mode === 'letters') {                         // a name: letter by letter, rising out of a blur
      const ls = split(title, 'letters');
      gsap.set(ls, { opacity: 0.16, yPercent: 22, filter: 'blur(6px)' });
      tl.to(ls, { opacity: 1, yPercent: 0, filter: 'blur(0px)', duration: 0.7, ease: 'expo.out', stagger: 0.035 }, 0.2);
    } else if (mode === 'words') {                    // word by word, rising and inking in, with a lean that straightens
      const ws = split(title, 'words');
      gsap.set(ws, { opacity: 0.16, yPercent: 30, skewX: -9, filter: 'blur(5px)', transformOrigin: '0% 100%' });
      tl.to(ws, { opacity: 1, yPercent: 0, skewX: 0, filter: 'blur(0px)', duration: 0.85, ease: 'expo.out', stagger: 0.075 }, 0.25);
    } else if (mode === 'ink') {                      // word by word, out of a deep blur, scaling down into place
      const ws = split(title, 'words');
      gsap.set(ws, { opacity: 0.1, scale: 1.12, filter: 'blur(12px)', transformOrigin: '50% 70%' });
      tl.to(ws, { opacity: 1, scale: 1, filter: 'blur(0px)', duration: 0.6, ease: 'power4.out', stagger: 0.07 }, 0.3);
    } else {                                          // the whole line slides up through a blur
      const ws = split(title, 'words');
      gsap.set(ws, { opacity: 0.14, yPercent: 60, filter: 'blur(10px)' });
      tl.to(ws, { opacity: 1, yPercent: 0, filter: 'blur(0px)', duration: 1.0, ease: 'expo.out', stagger: 0.04 }, 0.35);
    }

    // ---- the accent: a light sweeps across it, and a swoosh is drawn under it
    const accent = q('.rp-title .rp-accent') ?? q('.rp-alias .rp-accent');
    if (accent) {
      const glints = accent.closest('.rp-title') ? [...accent.querySelectorAll('.w, .l')] : [accent];
      tl.to(glints, { backgroundPosition: '0% 0', duration: 1.2, ease: 'power2.inOut', stagger: 0.08 }, 1.0);
      const strokes = addSwoosh(glints.length > 1 || accent.closest('.rp-title') ? glints[glints.length - 1] : accent);   // (under the last word: an accent may wrap)
      for (const s of strokes) { const l = s.getTotalLength(); gsap.set(s, { strokeDasharray: l, strokeDashoffset: l }); }
      tl.to(strokes, { strokeDashoffset: 0, duration: 0.7, ease: 'power3.inOut', stagger: 0.12 }, 1.15);
    }

    // ---- the supporting lines, through a short blur, overlapping the title's tail
    const support = qa('.rp-alias, .rp-lede, .rp-tag');
    gsap.set(support, { opacity: 0, y: 14, filter: 'blur(8px)' });
    tl.to(support, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.6, ease: 'expo.out', stagger: 0.12 }, 1.0);

    // ---- each page's own moment
    if (id === 'A') {
      const wrap = q('.rp-portrait-wrap'), img = q('.rp-portrait');
      gsap.set(wrap, { clipPath: 'inset(100% 0% 0% 0% round 18px)' }); gsap.set(img, { scale: 1.14 });
      tl.to(wrap, { clipPath: 'inset(0% 0% 0% 0% round 18px)', duration: 1.1, ease: 'expo.out' }, 0.6)
        .to(img, { scale: 1, duration: 1.6, ease: 'expo.out' }, 0.6);
      const chips = qa('.rp-chips li');
      gsap.set(chips, { opacity: 0, y: 10, scale: 0.9 });
      tl.to(chips, { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: 'back.out(1.6)', stagger: 0.07 }, 1.45);
    }
    if (id === 'B') {
      const num = q('[data-count]'), { cols, seps } = odometer(num);
      gsap.set(cols, { y: 0 }); gsap.set(seps, { opacity: 0.25 });
      cols.forEach((c, i) => tl.to(c, { yPercent: -100 * (20 / 21), duration: 1.6 + i * 0.12, ease: 'expo.out' }, 0.5 + i * 0.06));
      tl.to(seps, { opacity: 1, duration: 0.4, ease: 'power2.out' }, 1.4);
      const cap = q('.rp-bignum > span'); gsap.set(cap, { opacity: 0, y: 8 });
      tl.to(cap, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' }, 1.6);
    }
    if (id === 'D') {
      // split-flap: each cell rolls through letters (seeded by its position, so every frame is repeatable), then lands
      const cells = qa('[data-flap]'), CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';
      cells.forEach((c, i) => {
        const final = c.dataset.flap, st = { u: 0 }, row = Math.floor(i / 2);
        const draw = () => {
          let s = '';
          for (let k = 0; k < final.length; k++) {
            const done = st.u * (final.length + 6) - k > 6;
            s += done ? final[k] : CH[(Math.floor(st.u * 40) * 7 + k * 13 + i * 5) % CH.length];
          }
          c.textContent = st.u <= 0 ? ' '.repeat(final.length) : s;
        };
        draw();
        tl.to(st, { u: 1, duration: 0.75, ease: 'none', onUpdate: draw }, 0.55 + row * 0.13 + (i % 2) * 0.05);
      });
    }
    if (id === 'S') {
      const route = q('.rp-plan__route'), rl = route.getTotalLength(), plane = q('.rp-plan__plane'), wps = qa('.rp-plan__wp');
      gsap.set(route, { strokeDasharray: `${rl} ${rl}`, strokeDashoffset: rl });
      gsap.set(wps, { opacity: 0.25, transformOrigin: 'center', transformBox: 'fill-box' });
      const st = { u: 0 };
      const fly = () => {
        const p = route.getPointAtLength(st.u * rl), p2 = route.getPointAtLength(Math.min(rl, st.u * rl + 1));
        plane.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${(Math.atan2(p2.y - p.y, p2.x - p.x) * 180) / Math.PI + 90})`);
        route.style.strokeDashoffset = String(rl * (1 - st.u));
        for (const w of wps) w.style.opacity = st.u >= +w.dataset.at - 0.01 ? '1' : '0.25';
      };
      fly();
      tl.to(st, { u: 1, duration: 2.4, ease: 'power2.inOut', onUpdate: fly }, 0.55);
    }

    // ---- the airliner flies the flight path as it draws (in the film), then again every so often (a live loop)
    hero.insertAdjacentHTML('beforeend', PLANE);
    const plane = hero.lastElementChild, svgEl = q('.rp-flight'), fp = { u: 0 };
    const placePlane = () => {
      const w = svgEl.clientWidth, h = svgEl.clientHeight, sx = w / 1600, sy = h / 900;
      const p = path.getPointAtLength(fp.u * len), p2 = path.getPointAtLength(Math.min(len, fp.u * len + 2));
      const ang = Math.atan2((p2.y - p.y) * sy, (p2.x - p.x) * sx) * 180 / Math.PI;
      plane.style.transform = `translate(${p.x * sx}px, ${p.y * sy}px) rotate(${ang}deg)`;
      plane.style.opacity = fp.u <= 0 || fp.u >= 1 ? '0' : String(Math.min(1, fp.u * 12, (1 - fp.u) * 12));
    };
    placePlane();
    tl.to(fp, { u: 1, duration: 1.6, ease: 'power2.inOut', onUpdate: placePlane }, 0);

    tl.progress(0);
    films[id] = tl;
    window.__timelines['page-' + id] = tl;

    // ---- the live loops (outside the film): the sweep turns and the contacts flare as it passes; pulses ripple out;
    //      the caret blinks; the plane makes another pass every 9 s
    const sweepEl = q('.rp-radar__sweep'), blips = qa('.rp-blip'), pulses = qa('.rp-pulse');
    const blipAng = blips.map((b) => (Math.atan2(+b.getAttribute('cy') - 50, +b.getAttribute('cx') - 50) * 180 / Math.PI + 360) % 360);
    const sw = { a: 0 };
    const sweep = gsap.to(sw, { a: 360, duration: 4.8, ease: 'none', repeat: -1, paused: true, onUpdate: () => {
      sweepEl.style.transform = `rotate(${sw.a}deg)`;
      blips.forEach((b, i) => { const since = (sw.a - blipAng[i] + 360) % 360; b.style.opacity = String(0.15 + 0.85 * Math.max(0, 1 - since / 140)); });
    } });
    const pulse = gsap.timeline({ repeat: -1, paused: true });
    pulses.forEach((c, i) => pulse.fromTo(c, { attr: { r: 4 }, opacity: 0.7 }, { attr: { r: 49 }, opacity: 0, duration: 3.2, ease: 'power1.out' }, i * 1.6));
    const caret = gsap.to(q('.rp-caret'), { opacity: 0, duration: 0.5, ease: 'steps(1)', repeat: -1, yoyo: true, paused: true });
    const again = gsap.timeline({ repeat: -1, repeatDelay: 9, delay: 9, paused: true });
    again.fromTo(fp, { u: 0 }, { u: 1, duration: 6, ease: 'none', onUpdate: placePlane });
    loops[id] = [sweep, pulse, caret, again];
  }

  for (const sec of secs) sec.hidden = true;
  pageEl.hidden = wasHidden; pageEl.style.visibility = '';

  // ---- the photos: each slot shows only once its file is there (photos/README.md lists them), so a page without its
  //      photo has no empty frame
  for (const fig of pageEl.querySelectorAll('figure[data-photo]')) {
    const img = fig.querySelector('img');
    img.addEventListener('load', () => { fig.hidden = false; }, { once: true });
    img.src = fig.dataset.photo;
  }

  // ---- the read below the hero: blocks rise into place as they come into view; the route fills as you read
  const blocks = [...pageEl.querySelectorAll('.rp-body > *, .rp-cards li, .rp-stats > div, .rp-timeline li')];
  for (const b of blocks) b.classList.add('rp-reveal');
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } },
    { root: pageEl, rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  const fill = pageEl.querySelector('.rp-route__fill');
  const onScroll = () => {
    const max = pageEl.scrollHeight - pageEl.clientHeight;
    fill.style.transform = `scaleY(${max > 0 ? Math.min(1, pageEl.scrollTop / max) : 0})`;
    const line = pageEl.clientHeight * 0.62;
    for (const h of pageEl.querySelectorAll('section:not([hidden]) .rp-body h2')) h.classList.toggle('is-reached', h.getBoundingClientRect().top < line);
  };
  pageEl.addEventListener('scroll', onScroll, { passive: true });

  return {
    /** the camera has reached the screen: run this page's film from its first frame, start its live loops */
    play(id) {
      onScroll();
      for (const b of pageEl.querySelectorAll(`section[data-page="${id}"] .rp-reveal`)) { if (reduced) b.classList.add('is-in'); else io.observe(b); }
      if (!films[id]) return;
      films[id].progress(0);
      if (reduced) { films[id].progress(1); return; }
      films[id].play();
      for (const l of loops[id]) l.restart(true);
    },
    /** the page has closed: back to the first frame, so the screen and the page agree again */
    reset(id) {
      films[id]?.pause().progress(0);
      for (const l of loops[id] ?? []) l.pause(0);
      for (const b of pageEl.querySelectorAll(`section[data-page="${id}"] .rp-reveal`)) { b.classList.remove('is-in'); io.unobserve(b); }
      fill.style.transform = 'scaleY(0)';
    },
  };
}
