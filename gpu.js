// GPU-side helpers shared by the scene (main.js) and the school (academy.js).
import * as THREE from 'three';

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
      if (!t?.isTexture || t.isCompressedTexture || seen.has(t)) continue;   // (KTX2: already GPU-sized and compressed)
      seen.add(t);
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
