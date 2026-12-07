// GPU-side helpers shared by the scene (main.js) and the school (academy.js).
import * as THREE from 'three';
import { texCap } from './tier.js';

// Matte ground. Dry grass, soil, concrete and asphalt hardly reflect: in the photo sets' roughness maps they came out
// half glossy, and with the sun low the whole airfield wore a bright sheen. A material marked matte(m) keeps a
// little of its specular (wet-looking tarmac would be wrong too, but a faint gloss reads as real) and no less than
// 0.9 roughness. (A define, so it works alongside any material's own onBeforeCompile.)
THREE.ShaderChunk.aomap_fragment = `#ifdef MATTE
  reflectedLight.directSpecular *= MATTE;
  reflectedLight.indirectSpecular *= MATTE;
#endif
` + THREE.ShaderChunk.aomap_fragment;
THREE.ShaderChunk.roughnessmap_fragment += `
#ifdef MATTE
  roughnessFactor = max(roughnessFactor, 0.9);
#endif
`;
/** mark a ground material matte: spec, the share of its specular it keeps */
export function matte(m, spec = 0.2) {
  m.defines = { ...(m.defines ?? {}), MATTE: spec.toFixed(3) };
  m.needsUpdate = true;
  return m;
}

/** A loaded glTF's textures no bigger than max px. Most supplied models carry 2K maps they never show at that size;
 *  smaller maps upload several times faster and take a fraction of the GPU's memory. Resized off the main thread
 *  (createImageBitmap), before anything is uploaded. Returns the glTF. */
export async function capTextures(gltf, max) {
  max = texCap(max);   // (half that on a light device: tier.js)
  const seen = new Set(), jobs = [];
  gltf.scene.traverse((o) => {
    // (glass that refracts, KHR_materials_transmission: a single such material anywhere in view makes three.js draw
    // the whole scene a second time, every frame, to refract it. It becomes solid, glossy glass: made see-through
    // instead, a building whose whole skin is that glass (building21) all but vanished, leaving a gap in the street)
    for (const m of [].concat(o.material ?? [])) if (m.transmission > 0) {
      m.transmission = 0; m.transparent = false; m.opacity = 1; m.depthWrite = true;
      m.roughness = Math.min(m.roughness, 0.15); m.metalness = Math.max(m.metalness, 0.3);
      if (!m.map) m.color.multiplyScalar(0.45);   // (untextured glass: a dark tint, as glass reads from outside)
    }
    for (const m of [].concat(o.material ?? [])) for (const t of Object.values(m)) {
      if (!t?.isTexture || seen.has(t)) continue;
      seen.add(t);
      if (t.isCompressedTexture) { dropMips(t, max); continue; }   // (KTX2: compressed; only its biggest levels go)
      const im = t.image, w = im?.width ?? 0, h = im?.height ?? 0;
      if (Math.max(w, h) <= max || typeof createImageBitmap === 'undefined') continue;
      const k = max / Math.max(w, h);
      jobs.push(createImageBitmap(im, { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: 'high' })
        .then((bm) => { im.close?.(); t.image = bm; t.needsUpdate = true; }).catch(() => {}));
    }
  });
  await Promise.all(jobs);
  return gltf;
}

/** a compressed texture's mip chain without the levels bigger than max px (each level dropped is three quarters of
 *  its memory). Only where the chain goes on down to max or below. */
export function dropMips(t, max) {
  const m = t.mipmaps;
  if (!m || m.length < 2) return t;
  let k = 0;
  while (k < m.length - 1 && Math.max(m[k].width, m[k].height) > max) k++;
  if (!k) return t;
  t.mipmaps = m.slice(k);
  t.image = { ...t.image, width: t.mipmaps[0].width, height: t.mipmaps[0].height };
  t.needsUpdate = true;
  return t;
}

/** Once a texture is on the GPU, the copy of its pixels in the page's own memory (a decoded image, a drawn canvas, a
 *  transcoded mip chain) is only needed to upload it again. Across the site those copies came to several hundred MB
 *  on top of the GPU's, and on a phone that is what got the tab killed. This lets go of them, for every texture under
 *  root whose every user is already uploaded and up to date. Left alone: any texture marked userData.live (a canvas
 *  that keeps being redrawn, or is drawn from: the classroom screens, the radar, the lift's floor display, the
 *  docking sign).
 *  (If the GPU is ever lost these can't be uploaded again: the page reloads instead, main.js.) Returns how many. */
export function releaseUploaded(renderer, root, extra = []) {
  const P = renderer.properties, bySource = new Map();
  const add = (v) => {
    if (!v?.isTexture || v.isRenderTargetTexture || !v.source) return;
    let list = bySource.get(v.source); if (!list) bySource.set(v.source, (list = new Set())); list.add(v);
  };
  // (a material's own maps, and a shader's uniforms: the window view's photographs are those. extra: materials not
  // in the scene right now, the window view's other floor)
  const scan = (m) => {
    for (const v of Object.values(m)) add(v);
    if (m.uniforms) for (const u of Object.values(m.uniforms)) { const v = u?.value; if (Array.isArray(v)) v.forEach(add); else add(v); }
  };
  root.traverse((o) => { for (const m of [].concat(o.material ?? [])) scan(m); });
  for (const m of extra) if (m) scan(m);
  let n = 0;
  for (const [src, texs] of bySource) {
    if (src.userData?.released) continue;
    const d = src.data;
    if (!d) continue;
    let ok = true;
    for (const t of texs) {
      const tp = P.get(t);
      if (t.userData?.live || !tp.__webglTexture || tp.__version !== t.version) { ok = false; break; }
    }
    if (!ok || P.get(src).__version !== src.version) continue;
    const isBitmap = typeof ImageBitmap !== 'undefined' && d instanceof ImageBitmap;
    const isCanvas = typeof HTMLCanvasElement !== 'undefined' && d instanceof HTMLCanvasElement;
    if (isBitmap) d.close();
    else if (isCanvas) { if (d.width * d.height <= 64 * 64) continue; d.width = d.height = 1; }
    else {
      // (a compressed texture: its own mip list without the data. Its levels' data is let go of once no other
      // texture holds them: a copy made of it before keeps its own list, and still has them)
      let freed = false;
      for (const t of texs) if (t.isCompressedTexture && t.mipmaps?.length) { t.mipmaps = t.mipmaps.map(({ width, height }) => ({ width, height, data: null })); freed = true; }
      if (!freed) continue;   // (an <img>: the browser keeps its own decoded copy, nothing to free here)
    }
    (src.userData ??= {}).released = true;
    // and nothing asks for it again: it would be uploaded from pixels no longer there (a later change of a setting
    // that needs an upload, its sharpness, is skipped: the texture stays as it was)
    for (const t of texs) Object.defineProperty(t, 'needsUpdate', { set() {}, configurable: true });
    n++;
  }
  return n;
}
