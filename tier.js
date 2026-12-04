// How much the device can hold. The full site takes about a gigabyte of textures on the GPU; a phone, a tablet or a
// laptop with little memory can't hold that, and the browser kills the tab (Safari: "A problem repeatedly occurred",
// after reloading it a few times; Chrome: "Aw, Snap!" or a lost WebGL context). On those the site loads light:
// textures at half size, a lower drawing resolution, smaller shadow maps.
//
// LOW_MEM is decided once, before anything loads:
//  - ?quality=low / ?quality=high force it either way
//  - phones and tablets (iOS, or a touch screen under 820 px), or a browser reporting 4 GB or less, are light
//  - and so is a device where the site has really crashed: a lost WebGL context (the GPU taken away, nearly always
//    memory running out) keeps it light for three days. A visit that didn't close cleanly counts only as a strike:
//    reloading or leaving while the page loads (as in development, or a user who gives up waiting) looks the same as
//    a crash, and one of those must not cost a capable machine its resolution for weeks. Three strikes in a row (with
//    no visit in between that ran for four minutes) count as a crash.

const KEY_RUN = 'as360-running', KEY_STRIKES = 'as360-strikes', KEY_LOST = 'as360-gpu-lost', DAYS3 = 3 * 24 * 3600 * 1000;
const store = (() => { try { localStorage.setItem('as360-probe', '1'); localStorage.removeItem('as360-probe'); return localStorage; } catch (e) { return null; } })();
store?.removeItem('as360-low');   // (the earlier rule's two-week mark: a single unclean exit set it)

function decide() {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'low') return true;
  if (q === 'high') return false;
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && touch);
  const small = Math.min(screen.width, screen.height) < 820;
  if (ios || (touch && small) || /Android/.test(ua)) return true;
  if ((navigator.deviceMemory ?? 8) <= 4) return true;
  if (store) {
    const lost = Number(store.getItem(KEY_LOST) || 0);
    if (lost && Date.now() - lost < DAYS3) return true;
    let strikes = Number(store.getItem(KEY_STRIKES) || 0);
    if (store.getItem(KEY_RUN)) store.setItem(KEY_STRIKES, String(++strikes));   // (the last visit didn't close cleanly)
    if (strikes >= 3) return true;
  }
  return false;
}

export const LOW_MEM = decide();

if (store) {
  const run = () => store.setItem(KEY_RUN, String(Date.now())), stop = () => store.removeItem(KEY_RUN);
  run();
  // (closed cleanly: the page hidden or left; the tab killed by the OS while hidden is not the site's crash)
  addEventListener('pagehide', stop);
  addEventListener('beforeunload', stop);
  addEventListener('pageshow', run);   // (back from the page cache)
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? stop() : run()));
  // four minutes up without a crash: the device copes, forget the strikes
  setTimeout(() => store.removeItem(KEY_STRIKES), 4 * 60 * 1000);
}

/** the GPU was taken away: load light on this device for three days (the reload that follows, and later visits) */
export function markLowMemory() { store?.setItem(KEY_LOST, String(Date.now())); }

/** a texture size limit for this device: max on a full device, half of it (no less than 256) on a light one */
export const texCap = (max) => (LOW_MEM ? Math.max(256, max >> 1) : max);
