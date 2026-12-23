// A drop-in for THREE.TextureLoader that gets an image onto the GPU as cheaply as it can.
//
// 1. KTX2 first: images with a GPU-compressed copy (tools/ktx2_convert.py lists them in ktx2list.js) load that
//    instead. It transcodes in a worker to the GPU's own compressed format (BC on desktops, ETC/ASTC on phones), four
//    to eight times smaller than raw pixels, mipmaps included, so uploading it is little more than a copy.
// 2. Otherwise a bitmap: TextureLoader hands WebGL an <img>, and the browser decodes the JPEG or WebP only when the
//    texture is first uploaded, on the main thread, inside the upload. This decodes it off the main thread as it
//    arrives (createImageBitmap, via THREE.ImageBitmapLoader), so the upload is a plain copy.
// Same API and same result as TextureLoader: the texture comes back at once (filled in when its data arrives, so
// callers can set its colour space, wrapping and repeat straight away), it lies the same way up (a bitmap is flipped
// as it's decoded; a KTX2 copy is encoded flipped), alpha isn't premultiplied, colours aren't converted. Each keeps
// the source's address as image.src (academy.js matches baked parts by texture file names).
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { KTX2 } from './ktx2list.js';
import { LOW_MEM } from './tier.js';
import { dropMips } from './gpu.js';

// (a phone that shows the film and the filmed visits never draws the 3D: its textures aren't fetched until it's asked for)
let held = null;
export function holdTextures() { held ??= []; }
export function releaseTextures() { const h = held; held = null; h?.forEach((f) => f()); }
const whenWanted = (f) => { if (held) held.push(f); else f(); };

const supported = typeof createImageBitmap !== 'undefined' && typeof ImageBitmap !== 'undefined';
let ktx2 = null;

/** Set up KTX2 (needs the renderer, to learn which compressed formats the GPU takes); returns the KTX2Loader, which
 *  GLTFLoaders take too (setKTX2Loader), for models whose textures are KTX2. */
export function initKTX2(renderer) {
  if (ktx2) return ktx2;
  ktx2 = new KTX2Loader().setTranscoderPath(`https://cdn.jsdelivr.net/npm/three@0.${THREE.REVISION}.0/examples/jsm/libs/basis/`).detectSupport(renderer);
  return ktx2;
}
export const getKTX2 = () => ktx2;

const pageDir = new URL('.', document.baseURI).pathname;
/** the KTX2 copy's address for an image, if it has one */
function ktx2For(url) {
  try {
    const u = new URL(url, document.baseURI);
    if (!u.pathname.startsWith(pageDir)) return null;
    if (!KTX2.has(decodeURIComponent(u.pathname.slice(pageDir.length)))) return null;
    return u.pathname.replace(/\.[^./]+$/, '.ktx2') + u.search;
  } catch (e) { return null; }
}

export class BitmapTextureLoader extends THREE.Loader {
  constructor(manager) {
    super(manager);
    this.fallback = new THREE.TextureLoader(manager);
  }
  load(url, onLoad, onProgress, onError) {
    const src = (() => { try { return new URL(this.path + url, document.baseURI).href; } catch (e) { return url; } })();
    const k = ktx2 && ktx2For(this.path + url);
    if (k) {
      // a compressed texture from the start (three picks its upload path by type), filled when the transcode is done
      const tex = new THREE.CompressedTexture([], 0, 0);
      tex.flipY = false; tex.generateMipmaps = false;
      whenWanted(() => { this.manager.itemStart(url); ktx2.load(k, (t) => {
        tex.image = t.image; tex.image.src = src;
        tex.mipmaps = t.mipmaps; tex.format = t.format; tex.type = t.type;
        tex.minFilter = t.mipmaps.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        tex.userData.ktx2 = true;
        if (LOW_MEM) dropMips(tex, 512);   // (a light device, tier.js: the ground and wall photographs at 512 px)
        onLoad?.(tex);
        this.manager.itemEnd(url);
      }, onProgress, (e) => { console.warn('KTX2 failed, image left empty:', k, e); onError?.(e); this.manager.itemError(url); this.manager.itemEnd(url); }); });
      return tex;
    }
    if (!supported) return this.fallback.load(url, onLoad, onProgress, onError);
    const texture = new THREE.Texture();
    texture.flipY = false;   // (flipped at decode instead: WebGL can't flip an ImageBitmap on upload)
    const loader = new THREE.ImageBitmapLoader(this.manager);
    loader.setCrossOrigin(this.crossOrigin);
    loader.setPath(this.path);
    loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    whenWanted(() => loader.load(url, (bitmap) => {
      try { bitmap.src = src; } catch (e) { /* (an expando: best effort) */ }
      texture.image = bitmap;
      texture.needsUpdate = true;
      onLoad?.(texture);
    }, onProgress, onError));
    return texture;
  }
}
