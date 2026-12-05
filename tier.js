// How much the device can hold. The full site takes about a gigabyte of textures on the GPU; a phone, a tablet or a
// laptop with little memory can't hold that, and the browser kills the tab (Safari: "A problem repeatedly occurred",
// after reloading it a few times; Chrome: "Aw, Snap!" or a lost WebGL context). On those the site loads light:
// textures at half size and smaller shadow maps (and on a phone or tablet, a lower drawing resolution).
//
// LOW_MEM is decided once, before anything loads:
//  - ?quality=low / ?quality=high force it either way
//  - phones and tablets (iOS, or a touch screen under 820 px), or a browser reporting 4 GB or less, are light
//  - a computer otherwise always loads at full quality. Only a GPU lost twice in one visit (the reload after the first
//    loss lost it again: memory really is running out) makes it light, for that visit and the next three days. A single
//    loss (a driver reset, the machine waking from sleep) and visits that didn't close cleanly (reloading or leaving
//    while the page loads) no longer count: each used to cost a capable machine its resolution.

const KEY_LOST = 'as360-gpu-lost2', DAYS3 = 3 * 24 * 3600 * 1000;
const store = (() => { try { localStorage.setItem('as360-probe', '1'); localStorage.removeItem('as360-probe'); return localStorage; } catch (e) { return null; } })();
// (the earlier rules' marks: one unclean exit, three of them, or a single lost GPU each made a computer light)
for (const k of ['as360-low', 'as360-gpu-lost', 'as360-strikes', 'as360-running']) store?.removeItem(k);

/** a phone or a tablet (iOS, Android, or a touch screen under 820 px): drawn at one pixel per CSS pixel, without
 *  multisampling (a computer, even a light one, keeps its screen's density: the textures are what fill its memory) */
export const HANDHELD = (() => {
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && touch);
  const small = Math.min(screen.width, screen.height) < 820;
  return ios || (touch && small) || /Android/.test(ua);
})();

function decide() {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'low') return true;
  if (q === 'high') return false;
  if (HANDHELD) return true;
  if ((navigator.deviceMemory ?? 8) <= 4) return true;
  const lost = Number(store?.getItem(KEY_LOST) || 0);
  return !!lost && Date.now() - lost < DAYS3;
}

export const LOW_MEM = decide();

/** the GPU was taken away again after the reload that followed the first loss: load light on this device for three
 *  days (main.js calls this only on a second loss in one visit) */
export function markLowMemory() { store?.setItem(KEY_LOST, String(Date.now())); }

/** a texture size limit for this device: max on a full device, half of it (no less than 256) on a light one */
export const texCap = (max) => (LOW_MEM ? Math.max(256, max >> 1) : max);
