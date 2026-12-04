// A building's finish, for the town's buildings (their impostors in city.js, and the real models seen close and along
// the main road). The supplied models' textures are painted, not photographed: clean, saturated, and the windows are
// just dark or blue paint. This makes them read more like the real thing:
//  - glass: the dark and blue-tinted panes turn smooth and partly metallic, so they reflect the real sky and sun
//    (the scene's environment map) like glazing does, and the walls stay matte;
//  - colour: pulled a quarter of the way to grey, the way sun, dust and age dull paint and plaster;
//  - surface: the grain of real rendered plaster (ambientCG Plaster001, a photograph, CC0) laid over the walls in
//    metres, in their colour and, on the impostors, in their relief (its normal map), so the sun picks it out;
//  - weather (impostors): rain streaks running down from the ledges, patchy repainting, grime and the ground's shadow
//    at the foot of the walls, a darker parapet line.
// Colours here are linear (after the map's sRGB decode).
import * as THREE from 'three';
import { BitmapTextureLoader } from './bitmaps.js';

const NOISE = `
  float fGlass = 0.0;
  float fcH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fcN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(fcH(i), fcH(i + vec2(1, 0)), u.x), mix(fcH(i + vec2(0, 1)), fcH(i + vec2(1, 1)), u.x), u.y); }`;

const TILE = 2.2;      // metres per repeat of the plaster photograph
const GRAIN = 0.665;   // its mean (linear) luminance: the grain is taken as variation about this

let DETAIL = null;
const detail = () => {
  if (DETAIL) return DETAIL;
  const tl = new BitmapTextureLoader(), ld = (f, srgb) => { const t = tl.load(`tex/${f}`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return (DETAIL = { diff: ld('acg_render_diff.jpg', true), nor: ld('acg_render_nor.jpg') });
};

/**
 * @param mat       a MeshStandardMaterial with a colour map
 * @param impostor  true for an impostor's wall (its box carries the aH attribute: 0 at the ground, 1 at the roof)
 */
export function facadeFinish(mat, { impostor = false } = {}) {
  if (!mat?.isMeshStandardMaterial || !mat.map || mat.userData.facade) return mat;
  mat.userData.facade = true;
  const D = detail();
  // the impostors take the plaster's relief too (they have no normal map of their own); the models keep theirs
  if (impostor && !mat.normalMap) { mat.normalMap = D.nor; mat.normalScale = new THREE.Vector2(0.7, 0.7); }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: D.diff };
    // where on the wall, in metres: the box's own coordinates scaled by the instance (impostors), or the world
    // position across the face's dominant axis (the models)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      ${impostor ? 'attribute float aH;\nvarying float vH;' : ''}
      varying vec2 vDetUv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      ${impostor ? 'vH = aH;' : ''}`)
      // (computed in uv_vertex, the first chunk, so it's there before the normal map's uv is set)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
      {
        ${impostor ? `
        vec3 bsc = vec3(1.0);
        #ifdef USE_INSTANCING
          bsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        vec3 lp = position * bsc, an = abs(normal);` : `
        vec4 dwp = vec4(position, 1.0);
        vec3 dn = normal;
        #ifdef USE_INSTANCING
          dwp = instanceMatrix * dwp; dn = mat3(instanceMatrix) * dn;
        #endif
        vec3 lp = (modelMatrix * dwp).xyz, an = abs(mat3(modelMatrix) * dn);`}
        vDetUv = (an.x > max(an.y, an.z) ? lp.zy : an.z > an.y ? lp.xy : lp.xz) / ${TILE.toFixed(2)};
        ${impostor ? `
        #ifdef USE_NORMALMAP
          vNormalMapUv = vDetUv;
        #endif` : ''}
      }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${impostor ? 'varying float vH;' : ''}\nvarying vec2 vDetUv;\nuniform sampler2D detailMap;${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 a = diffuseColor.rgb;
        float lum = dot(a, vec3(0.2126, 0.7152, 0.0722));
        // glazing: the darkest panes, and panes tinted blue or teal
        float blue = smoothstep(0.012, 0.07, a.b - max(a.r, a.g));
        float dark = 1.0 - smoothstep(0.022, 0.06, lum);
        fGlass = clamp(max(dark, blue * smoothstep(0.02, 0.15, lum)), 0.0, 1.0);
        a = mix(vec3(lum), a, 0.74);
        // the plaster's photographed grain (its variation, about four times over: the photo itself is very even)
        float dl = dot(texture2D(detailMap, vDetUv).rgb, vec3(0.2126, 0.7152, 0.0722));
        a *= clamp(1.0 + (dl - ${GRAIN.toFixed(3)}) * ${impostor ? '3.2' : '2.4'} * (1.0 - fGlass), 0.7, 1.3);
        ${impostor ? `
        float st = fcN(vec2(vMapUv.x * 70.0, vMapUv.y * 2.6));
        a *= 1.0 - 0.16 * smoothstep(0.5, 0.95, st) * (1.0 - fGlass);
        a *= 0.92 + 0.16 * fcN(vMapUv * vec2(7.0, 4.0) + 3.0);
        a *= mix(0.5, 1.0, smoothstep(0.0, 0.11, vH)) * mix(1.0, 0.86, smoothstep(0.9, 1.0, vH));` : ''}
        // glass keeps a little of its tint and lets the reflection do the rest
        diffuseColor.rgb = mix(a, mix(a * 1.5, vec3(0.16, 0.2, 0.23), 0.5), fGlass);
      }`)
      // (no plaster relief on the glass)
      .replace('#include <normal_fragment_maps>', impostor ? `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, fGlass));` : '#include <normal_fragment_maps>')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(max(roughnessFactor, 0.78), 0.06, fGlass);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(min(metalnessFactor, 0.05), 0.6, fGlass);');
  };
  mat.customProgramCacheKey = () => (impostor ? 'facade-impostor-2' : 'facade-2');
  mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1, 0.9);
  mat.needsUpdate = true;
  return mat;
}
