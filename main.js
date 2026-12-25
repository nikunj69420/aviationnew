// Airport scene + scroll-driven camera, ending inside the AviationSpot360 ground school at its three doors.
// World units are metres. +X east, +Y up, +Z south. Airside (aprons, taxiway A, runway 09/27) is north (-Z),
// landside (kerb, main road, car park, city) south (+Z).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createPainter, signBoard } from './markings.js';
import { buildAcademy, FLOORS as CAMPUS_FLOORS } from './academy.js';
import { ROOMS as CAMPUS, FLOORS_INFO, roomById, roomPageHTML, CONTACT } from './campus.js';
import { createTerrain, terrainGUI, TERRAIN_CONFIG, WIND } from './terrain.js';
import { citySteps, boxImpostor } from './city.js';
import { boxCitySteps, packCity } from './boxcity.js';
import { Crowd } from './crowd.js';
import { initPages, embeddedFontCSS } from './pages.js';
import { startStreets, orderStreets } from './streets.js';
import { gradeSky, buildLamps, buildClouds, buildBirds, createBloom } from './dusk.js';
import { buildOutskirts, FIELDS_GLSL } from './outskirts.js';
import { TOWN_BOUNDS, TOWN_GLSL, CITY_BIG } from './town.js';
import { capTextures, matte, releaseUploaded } from './gpu.js';
import { LOW_MEM, HANDHELD, markLowMemory, texCap } from './tier.js';
import { facadeFinish } from './facade.js';
import { BitmapTextureLoader, initKTX2, holdTextures, releaseTextures } from './bitmaps.js';
import { buildNewTerminal } from './terminal_new.js';
import { buildHangarsNew, lightUp, CLEAR as HANGAR_CLEAR } from './hangars_new.js';
import { buildRoadsNew, mouths as roadMouths, medianCuts, FOB_X, slipMarkings } from './roads_new.js';
import { createFilm } from './film.js';
import { createClips } from './clips.js';

const DEBUG = new URLSearchParams(location.search).has('debug');
// ?3d&debug&airlook: the whole site in airside's light (setLook) and the same traffic every time (AIR_SHOTS' moments), to
// film airside in (video/views, video/rC-*: tools/film_airside.py)
const AIRLOOK = DEBUG && new URLSearchParams(location.search).has('airlook');
// ?record=N: film the intro for the video version (take N), frame by frame, at a fixed size, each frame posted to
// tools/frame_receiver.py (port 5181); see recordTake. Each take salts the air traffic differently (which stand pushes
// back, which airline flies which jet), so the takes show different aircraft.
let REC = (() => {   // (or set by recordViews, on the site as a visitor has it)
  const q = new URLSearchParams(location.search), take = q.get('record');
  return take ? { take: Math.max(1, parseInt(take, 10) || 1), tag: take.replace(/\W/g, ''), w: +(q.get('w') || 1920), h: +(q.get('h') || 1080), fps: 30, cfps: 60, dt: 1 / 30, hold: 7, perSeg: 100,
    only: q.get('only') || 'ac',
    // ?record=rooms (16:9) / roomsp (upright): the room visits for the video walk-ins (recordRooms). ids: which; pw x ph:
    // the window the rooms' page snapshots are laid out for (the picture on each room's screen)
    rooms: take.startsWith('rooms'), ids: (q.get('ids') || 'A,B,D,S,C').split(','), rfps: 60,
    pw: +(q.get('pw') || 1280), ph: +(q.get('ph') || 720),
    sink: q.get('sink') || 'http://localhost:5181' } : null;
})();
// The intro as video (film.js): the descent and the scroll's way in to reception were filmed from this scene
// (?record=N), so a visit starts on a few megabytes of video instead of building the whole airport and town. The 3D
// loads behind it (not on a light device) and takes over at reception, for the rooms; airside is filmed too.
// ?3d: the live scene all the way, as before.
const FILM_WANTED = !REC && !/[?&](3d|bake)\b/.test(location.search) && !!document.createElement('video').canPlayType?.('video/mp4; codecs="avc1.640028"');
const FILM_PORTRAIT = true;                                                  // (is there a portrait cut, for phones held upright)
// the clip's shape and size for this screen: 720p where that's as sharp as the screen can show, or on a slow or metered
// connection (less than half the download), else 1080p
const SLOW_NET = (() => { const c = navigator.connection; return !!c && (!!c.saveData || /2g|3g/.test(c.effectiveType ?? '')); })();
const FILM_SHAPE = (() => {
  const W = innerWidth, H = innerHeight, portrait = FILM_PORTRAIT && H > W * 1.15;
  const vw = portrait ? 1080 : 1920, vh = portrait ? 2160 : 1080, k = Math.max(W / vw, H / vh);
  return { portrait, vw, vh, k, small: SLOW_NET || k * (devicePixelRatio || 1) * 1.5 <= 1.15 };
})();
let FILM = null, FILM_LIVE = false, READY3D = false;
// with the film, the world outside is seen only from airside: its ground, haze and sky are made for airside's light (the
// lights themselves are switched as the visitor goes out and comes back: setLook; the school keeps the ones it's baked for)
const AIR_ONLY = AIRLOOK || FILM_WANTED;
// The room visits as video (clips.js): from the button to the room's screen and into its page, and back, filmed from
// this scene (?record=rooms): smooth and at full quality on any device. A phone or a light device (LOW_MEM) with the
// film never builds the 3D at all: reception is the film's picture (upright: its own clip), and airside is filmed too.
const CLIPS = REC || /[?&](3d|bake)\b/.test(location.search) ? null
  : createClips({ before: document.querySelector('.vignette'), note: () => waitNote('Opening the door\u2026'), big: !HANDHELD, small: HANDHELD && FILM_SHAPE.small });
const NO3D = !!CLIPS && FILM_WANTED && LOW_MEM;
if (NO3D) holdTextures();   // (4 MB of ground, sky and light this device won't draw; load3D lets them through if it's ever needed)
// AIR_ALONE: on a phone or a light device airside is live too, built on its own (no school: airsideBehind) while the
// visitor is at reception. If the browser gives up on it (a tab killed while it loads or runs leaves its mark behind),
// that device gets airside's films instead, for a month.
const airMark = (() => { try { const s = localStorage; s.setItem('as360-probe', '1'); s.removeItem('as360-probe'); return s; } catch (e) { return null; } })();
const airGiveUp = () => airMark?.setItem('as360-air-off', String(Date.now()));
const airRunning = (on) => { if (on) airMark?.setItem('as360-air', '1'); else airMark?.removeItem('as360-air'); };
let AIR_ALONE = NO3D && !!airMark && !/[?&]airfilm\b/.test(location.search) && (navigator.deviceMemory ?? 8) >= 3 && (() => {
  if (airMark.getItem('as360-air')) { airMark.removeItem('as360-air'); airGiveUp(); }
  return Date.now() - Number(airMark.getItem('as360-air-off') || 0) > 30 * 24 * 3600 * 1000;
})();
if (AIR_ALONE) {   // (leaving, or going to another app, is no crash)
  addEventListener('pagehide', () => airRunning(false));
  document.addEventListener('visibilitychange', () => { if (AIR.p > 0 && !AIR.failed) airRunning(!document.hidden && (!AIR.ready || activeRoom === 'C')); });
}
const SKY_HELD = [], skyWanted = (f) => { if (NO3D) SKY_HELD.push(f); else f(); };
let CLIP_VISIT = null, clipCover = false;   // (a clip over the screen: the 3D isn't drawn)
// with the film, the way in is one way: once the walk reaches reception the scroll stays there (ARRIVED), and the film,
// done with, is let go of once the 3D has the picture (FILM_DONE)
let ARRIVED = false, FILM_DONE = false, FLYING = false, FLY_U = null;
// The fly-in (the film's clip c, filmed at 60 fps): the route from the opening view to reception, a stretch of time
// for each shot (seconds), through them without stopping (the scroll version eased to a halt at every one); u(t) is a
// monotone cubic through the shots, from rest and to rest. The live 3D follows the same u while it plays.
const FLY_PACE = REC ? 1 : 1.5;   // (its clip is cut to the same pace: tools/quick_clips.py)
const FLY_SEGS = [2.2, 1.9, 1.5, 1.1, 0.85, 0.9].map((s) => s / FLY_PACE), FLY_DUR = FLY_SEGS.reduce((a, b) => a + b, 0);
const flyU = (() => {
  const n = FLY_SEGS.length, T = [0], U = [0];
  for (let i = 0; i < n; i++) { T.push(T[i] + FLY_SEGS[i]); U.push((i + 1) / n); }
  const d = FLY_SEGS.map((h, i) => (U[i + 1] - U[i]) / h);
  const m = [0, ...d.slice(1).map((di, i) => 2 / (1 / d[i] + 1 / di)), 0];   // (harmonic means: never overshoots)
  return (t) => {
    if (t <= 0) return 0; if (t >= T[n]) return 1;
    let i = 0; while (t > T[i + 1]) i++;
    const h = FLY_SEGS[i], s = (t - T[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * U[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * U[i + 1] + (s3 - s2) * h * m[i + 1];
  };
})();
if (FILM_WANTED) document.documentElement.classList.add('has-film');   // (a shorter scroll: style.css)
if (FILM_WANTED) for (const b of document.querySelectorAll('[data-go="overview"], [data-go="school"]')) b.remove();
// the passenger terminal is built in code (terminal_new.js); ?terminal=old brings back the earlier terminal2 model
const TERMINAL_NEW = new URLSearchParams(location.search).get('terminal') !== 'old';
// the landside roads' layout (roads_new.js: crossroads, rounded mouths, crossings, signals, a foot overbridge); ?roads=old for the earlier one
const ROADS_NEW = new URLSearchParams(location.search).get('roads') !== 'old';
// the maintenance hangars, built in code with their interiors (hangars_new.js); ?hangars=old for the earlier model
const HANGARS_NEW = new URLSearchParams(location.search).get('hangars') !== 'old';
// ?bake=impostors: photograph the town's building models into impostors/ (with tools/bake_receiver.py running)
const BAKE_IMPOSTORS = new URLSearchParams(location.search).get('bake') === 'impostors';
const rnd = (() => { let a = 20241124; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------------------------------------------------------------- layout (metres)
// The terminal is 170 m long and about 44 m deep, centred on the origin: airside face z = -22, landside +22.
const AIR_FACE = -23, LAND_FACE = 23;
const L = {
  term: { len: 170 },
  apron: { x0: -88, x1: 200, z0: -175, lane: -150 },         // terminal apron (contact stands, then remote stands) and its taxilane
  twy: { z: -235, w: 23, x0: -1431.5, x1: 1431.5 },          // parallel taxiway A, ending where it turns into A1 and A5
  rwy: { z: -395, w: 45, x0: -1500, x1: 1500 },              // runway 09/27: 160 m north of taxiway A
  rwyLinks: [['A1', -1420], ['A2', -700], ['A3', 0], ['A4', 700], ['A5', 1420]],
  hold: -395 + 75,                                           // runway holding positions: 75 m from the centreline, 85 m from A
  kerb: { z0: LAND_FACE + 4, z1: LAND_FACE + 16 },
  road: { z: LAND_FACE + 44, w: 24 },
  access: [{ x: 230 }, { x: ROADS_NEW ? -283 : -260 }],   // (the newer layout: each opposite a gate road, a crossroads)
  cityRoad: { z: 420 },
  tower: { x: 245, z: -60, h: 60 },
  cargo: { x: 470, len: 150, h: 16, apron: [370, 570], link: ['C', 470] },
  mro: { xs: [-322, -244], doorZ: -72, h: 24, apron: [-368, -198], link: ['H', -283] },
  vor: { x: -900, z: -660 },
  services: { fire: { x: 640, z: -150 }, fuel: { x: 1180, z: -110 }, gen: { x: 1060, z: -60 }, radar: { x: 380, z: -660 } },
  fenceZ: 6,
};
const SERVICE_Z = -3;                                       // the airside service road, just inside the fence
const YARD = { x0: 560, x1: 652, z0: 10 };                  // the cargo terminal's container yard (landside)
// roads branching north off the main road to each facility (the terminal loop and the school's car park are their own)
L.branches = [
  { x: -283, w: 8, to: 'mro', label: 'MRO Hangars' },
  { x: ROADS_NEW ? 230 : 245, w: 7, to: 'tower', label: 'ATC Tower' },
  { x: 430, w: 9, to: 'cargo', label: 'Cargo Terminal' },
  { x: 520, w: 9, to: 'cargo', label: 'Cargo Terminal' },
];
// where the ground may roll (inside the airport fence; the city takes over beyond it)
L.active = { x0: -1850, x1: 1850, z0: L.rwy.z - 330, z1: L.road.z + L.road.w / 2 + 30 };
// the car park: two lots, one either side of the access road that runs south from the main road opposite the terminal
L.park = { x0: -96, x1: 96, gap: 11, z0: L.road.z + L.road.w / 2 + 18 };
L.park.z1 = L.park.z0 + 58;
const inLot = (x) => Math.abs(x) > L.park.gap;
// The ground school sits just west of the terminal: its forecourt meets the main road, door C opens onto its own ramp.
L.acad = { x: -140, z: L.road.z - L.road.w / 2 - 28 };
L.acad.back = L.acad.z - 23;
L.acad.ramp = { x0: -196, x1: -88, z0: L.acad.back - 2, z1: -175, link: ['K', -140] };

// ---------------------------------------------------------------- renderer, scene, camera
const canvas = document.getElementById('webgl');
// (a light device, tier.js: no texture over 1024 px, three.js scales anything bigger down as it uploads it; a phone or
// a tablet is also drawn without multisampling, at one pixel per CSS pixel)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !HANDHELD, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
// The drawing resolution on a computer: the screen's own density (up to 2: a Retina or 4K laptop screen was drawn at
// 1.5 and stretched, soft), and on a 1x or 1.25x screen, 1.5 while the frame rate has room (superSample, set by
// tuneResolution after the load): drawn larger and scaled down, edges, wires and fine markings come out smoother.
let superSample = false, resReady = false, airOut = false, airSharp = 2;   // (airOut: a phone out on the live airfield; airSharp: how finely a phone draws the live airside, less if it can't keep up)
const pixelRatio = () => {
  const d = devicePixelRatio || 1;
  if (REC) return 1;   // (recording: the frame's own size, set in fitCanvas)
  if (HANDHELD) return airOut ? Math.min(d, airSharp) : 1;
  return Math.min(2, superSample && !LOW_MEM ? Math.max(d, 1.5) : d);
};
renderer.setPixelRatio(pixelRatio());
if (LOW_MEM) renderer.capabilities.maxTextureSize = Math.min(renderer.capabilities.maxTextureSize, 1024);
// (three.js checks every shader's link status as it compiles: that waits on the GPU for each one, which undoes parallel
// compiling and slows the load; and its validation misreports the bloom's shaders. Kept for ?debug only.)
renderer.debug.checkShaderErrors = DEBUG;
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// (the logarithmic depth is written per pixel, from a value read at the pixel's centre; with multisampling, a pixel
// only partly covered by a triangle seen edge-on (the 20 km ground at the horizon) read it from outside the triangle,
// far off its real value: a 1 px line of the ground showed through walls at eye level. Centroid: read inside it.)
for (const k of ['logdepthbuf_pars_vertex', 'logdepthbuf_pars_fragment'])
  THREE.ShaderChunk[k] = THREE.ShaderChunk[k].replace('varying float vFragDepth;', 'centroid varying float vFragDepth;');
// The colour grade, inside every material's own output (no extra pass): the filmic curve, then a touch more colour,
// highlights a little warmer (the golden-hour light) and the shadows a little cooler, the darkest tones lifted a
// hair, as a photographer's grade would. (Render targets, the impostor bakes and the clouds, keep no tone mapping.)
{
  const stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (THREE.ShaderChunk.tonemapping_pars_fragment.includes(stub)) {
    THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(stub, `vec3 CustomToneMapping( vec3 color ) {
      vec3 c = ACESFilmicToneMapping( color * 1.04 );
      float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      c = mix( vec3( l ), c, 1.1 );
      c += vec3( 0.03, 0.012, -0.022 ) * smoothstep( 0.35, 0.95, l );
      c += vec3( -0.012, 0.0, 0.02 ) * ( 1.0 - smoothstep( 0.04, 0.4, l ) );
      c = c * 0.975 + 0.018;
      return clamp( c, 0.0, 1.0 );
    }`);
    renderer.toneMapping = THREE.CustomToneMapping;
  } else renderer.toneMapping = THREE.ACESFilmicToneMapping;
}
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
let BLOOM = null;   // (created with the scene and camera below)

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb4c0cb, AIR_ONLY ? 1000 : TERRAIN_CONFIG.fog.near, AIR_ONLY ? 7500 : TERRAIN_CONFIG.fog.far); // colour set from the sky below
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.08, 12000);
BLOOM = createBloom(renderer, scene, camera);

// golden hour: a low amber sun in the west (about 22 degrees up), a cool sky fill, warm bounce off the ground.
// LOOKS.day: the opening view, the way in, the school (a stronger sun over a weaker fill: the shadows read, and the
//   buildings have a lit side and a shaded one; long shadows that still leave the streets between them in sun)
// LOOKS.air: airside. The sun a little higher and round to the north-west, so the terminal's, the hangars' and the
//   city's faces that look onto the airfield are lit; softer, with more sky in the shade
const LOOKS = {
  day: { hemi: [0xa9bde6, 0x6b5440, 0.42], sun: [0xffb672, 5.2], dir: new THREE.Vector3(-0.9, 0.37, 0.12).normalize(), env: 0.3, map: 2048 },
  air: { hemi: [0xbfd0f0, 0x8a7a66, 0.62], sun: [0xffd0a0, 5], dir: new THREE.Vector3(-0.666, 0.485, -0.567).normalize(), env: 0.36, map: 4096 },
};
let look = null;
const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(), SUN_DIR = new THREE.Vector3();
scene.add(hemi);
sun.castShadow = true;
renderer.shadowMap.autoUpdate = false;   // (redrawn every second frame: see frame())
sun.shadow.bias = -0.00025;
sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
/** the light the scene is seen in (LOOKS): only its lights' colours, direction and shadow map change, no shader */
function setLook(k) {
  if (look === k) return;
  look = k; const q = LOOKS[k], size = texCap(q.map);
  hemi.color.setHex(q.hemi[0]); hemi.groundColor.setHex(q.hemi[1]); hemi.intensity = q.hemi[2];
  sun.color.setHex(q.sun[0]); sun.intensity = q.sun[1]; SUN_DIR.copy(q.dir);
  scene.environmentIntensity = q.env;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.setScalar(size); }
  renderer.shadowMap.needsUpdate = true;
}
setLook(AIRLOOK ? 'air' : 'day');
hemi.layers.enable(1); sun.layers.enable(1);   // (lit indoors too, where the camera sees only layer 1: cullOutside)

// ---------------------------------------------------------------- loading
const manager = new THREE.LoadingManager();
// ---- the loading screen: the city's real streets drawing themselves in, in a random order (streets.js)
const MAP_PROMISE = fetch('data/city_map.json').then((r) => r.json()).catch(() => null);
const INTRO_VIEW = { centre: [0, 140], range: 1500 };   // the world area the loading screen shows (m): the airfield and the town south of it, the map's longer side spanning 2 x range
// (it draws in a worker, on its own thread, and fetches the map itself, so it starts at once and never stutters)
// (paced to the last visit's load, so the map is still drawing, not sitting finished, when the load completes)
const LOAD_ETA = (() => { try { const v = +localStorage.getItem('as360-load-ms'); return v > 2000 && v < 60000 ? Math.min(v, 18000) : 9000; } catch (e) { return 9000; } })();
// a load that ran in a hidden tab crawls; its time would pace the next street map far too slowly
let LOAD_WAS_HIDDEN = document.visibilityState === 'hidden';
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') LOAD_WAS_HIDDEN = true; });
// (the loading screen's film grain: a tile of noise, style.css)
try {
  const n = Object.assign(document.createElement('canvas'), { width: 180, height: 180 }), ng = n.getContext('2d'), id = ng.createImageData(180, 180);
  for (let i = 0; i < id.data.length; i += 4) { const v = (Math.random() * 255) | 0; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
  ng.putImageData(id, 0, 0);
  document.getElementById('loader').style.setProperty('--grain', `url(${n.toDataURL()})`);
} catch (e) { /* no grain */ }
// (with the film: the map at the clip's own scale as the screen shows it, cropped to cover, so its streets land on the
// filmed ones; the 3D hand-over takes its height from the map's scale, so it matches either way)
const MAP_RANGE = FILM_WANTED ? Math.max(innerWidth, innerHeight) * INTRO_VIEW.range / (Math.max(FILM_SHAPE.vw, FILM_SHAPE.vh) * FILM_SHAPE.k) : INTRO_VIEW.range;
const streets = startStreets({ canvas: document.getElementById('streets'), mapUrl: CITY_BIG ? 'data/streets_3d_big.json' : 'data/streets_3d.json', ...INTRO_VIEW, range: MAP_RANGE, eta: FILM_WANTED ? 4500 : LOAD_ETA - performance.now() });
// the loading screen's own read-out (index.html .loader__ui): runway edge lights that come on as it loads, and a figure.
// It only ever moves forward (the stages report out of order now and then)
if (streets) {
  const lights = [...document.querySelectorAll('.loader__lights i')], pct = document.getElementById('loaderPct');
  let shown = 0;
  const base = streets.progress.bind(streets);
  streets.progress = (p) => {
    base(p);
    const v = Math.max(shown, Math.min(1, p || 0));
    if (v === shown) return;
    shown = v;
    lights.forEach((l, i) => l.classList.toggle('on', (i + 1) / lights.length <= v + 1e-6));
    if (pct) pct.textContent = String(Math.round(v * 100));
  };
}
manager.onProgress = (url, done, total) => { if (!FILM_WANTED) streets?.progress((done / total) * 0.45); };
/** a stage of the build: report it and let a frame through, so the streets keep drawing */
/** let the page breathe between loading steps without waiting for a frame: the loading screen draws in its own worker,
 *  so nothing on the page needs one, and a tab that's hidden or covered gets about one frame a second (the load would
 *  crawl if it waited on frames). After the hand-over, building in the background yields real frames (frameYield). */
const nextTurn = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
// (while the fly-in plays, the 3D's loading behind it waits: its warm-up held up the video's frames)
// (and with the school loaded first, the rest of the world, built while the visitor is inside, waits while a walk
// through the school plays: its building in between frames made the walk stutter)
let calmUntil = 0;   // (just arrived at reception: a door is about to be pressed)
const quiet = () => FLYING || performance.now() < calmUntil || (CLIP_VISIT && (mode === 'moving' || CLIP_VISIT === 'C'));
const flyGate = () => new Promise((r) => { const w = () => (quiet() ? setTimeout(w, 150) : r()); w(); });
const breathe = () => (quiet() ? flyGate() : nextTurn());
// (a frame where there is one; a covered window may get none, so never more than 60 ms)
const frameYield = () => (quiet() ? flyGate() : document.hidden ? nextTurn() : Promise.race([new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))), new Promise((r) => setTimeout(r, 60))]));
/** a generator's work (city.js citySteps) done a few milliseconds at a time, the page's frames in between; quicker while
 *  nothing's on screen to hold up (a room's page covers the 3D, or the loading screen does) */
async function inSlices(gen) {
  let t = performance.now();
  for (;;) {
    const r = gen.next(); if (r.done) return r.value;
    if (performance.now() - t > (WORLD_BEHIND && !pageOpen ? 8 : 30)) { await (WORLD_BEHIND ? frameYield() : breathe()); t = performance.now(); }
  }
}
const T0 = performance.now(); let tLast = T0;
const stage = (p, label = '') => {
  if (!FILM_LIVE && !FILM) streets?.progress(p);
  if (DEBUG) { const now = performance.now(); (window.__loadLog ||= []).push(`${label} ${((now - T0) / 1000).toFixed(1)}s (+${((now - tLast) / 1000).toFixed(1)})`); console.log(`[load] ${label} at ${((now - T0) / 1000).toFixed(1)} s (+${((now - tLast) / 1000).toFixed(1)})`); tLast = now; }
  return breathe();
};
const gltfLoader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(initKTX2(renderer));
initKTX2(renderer);   // (GPU-compressed textures where there are KTX2 copies: bitmaps.js, tools/ktx2_convert.py)
const texLoader = new BitmapTextureLoader(manager);   // (KTX2, else decodes off the main thread: bitmaps.js)

skyWanted(() => new RGBELoader(manager).load('tex/kloofendal_day_1k.hdr', (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = hdr;
}));
skyWanted(() => new THREE.TextureLoader(manager).load('tex/sky_day.jpg', (t) => {   // (an <img>, unflipped: it's drawn into a canvas to grade it) (t is reassigned to the graded sky below, for the haze colour)
  // graded to golden hour (dusk.js): warmer towards the horizon, a glow where the sun sits
  const graded = gradeSky(t.image, LOOKS[AIR_ONLY ? 'air' : 'day'].dir);
  const sky = new THREE.CanvasTexture(graded);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.colorSpace = THREE.SRGBColorSpace;
  scene.background = sky;
  scene.backgroundIntensity = 0.95;
  t.dispose();
  t = { image: graded };
  // haze = the photo's own colour just above the horizon, so the ground fades into the sky without a seam
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  g.drawImage(t.image, 0, 0, 256, 128);
  const px = g.getImageData(0, 61, 256, 2).data;
  let r = 0, gg = 0, b = 0;
  for (let i = 0; i < px.length; i += 4) { r += px[i]; gg += px[i + 1]; b += px[i + 2]; }
  const n = px.length / 4;
  scene.fog.color.setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace).multiplyScalar(0.95);
}));

function pbr(name, { color = 0xffffff, rough = 1, normalScale = 1 } = {}) {
  const set = (t, srgb) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return matte(new THREE.MeshStandardMaterial({     // (the ground and paving: matte, see gpu.js)
    color, roughness: rough,
    map: set(texLoader.load(`tex/${name}_diff.jpg`), true),
    normalMap: set(texLoader.load(`tex/${name}_nor.jpg`)),
    roughnessMap: set(texLoader.load(`tex/${name}_rough.jpg`)),
    normalScale: new THREE.Vector2(normalScale, normalScale),
  }));
}
/** The aprons' concrete. (It was a photograph of small staggered pavers, one tile every 7.5 m: from the air its joints
 *  drew a dense grid over the whole ramp.) Now it is drawn: an even pour with fine grit and the odd hairline crack, one
 *  tile 20 m (slabs and joints, even faint ones, read from the air as a grid ruled over the ramp, and went). Wide,
 *  soft patches of wear and oil, by where on the ground a point is, hide the tile's repeat. */
const APRON_TILE = 20;
function apronConcrete() {
  const N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  let sd = 11; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  // one even pour: no slabs and no joints (each slab a shade apart, or a seal line however faint, read from the air
  // as a grid ruled over the whole ramp); the variation is the wide, soft wear the shader lays on by world position
  g.fillStyle = 'rgb(150,150,148)'; g.fillRect(0, 0, N, N);
  // grit: tiny light and dark specks
  const id = g.getImageData(0, 0, N, N), d = id.data;
  for (let k = 0; k < d.length; k += 4) { const n = (r() - 0.5) * 14 + (r() < 0.012 ? (r() - 0.5) * 60 : 0); d[k] += n; d[k + 1] += n; d[k + 2] += n; }
  g.putImageData(id, 0, 0);
  // a hairline crack or two
  g.strokeStyle = 'rgba(40,40,40,0.18)'; g.lineWidth = 1;
  for (let k = 0; k < 5; k++) { let x = r() * N, y = r() * N; g.beginPath(); g.moveTo(x, y); for (let q = 0; q < 8; q++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; t.colorSpace = THREE.SRGBColorSpace;
  const m = matte(new THREE.MeshStandardMaterial({ map: t, color: AIR_ONLY ? 0xcfdbe8 : 0xb4b8bc, roughness: 0.95 }));
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vAW;
      float aH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float aN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(aH(i), aH(i + vec2(1, 0)), u.x), mix(aH(i + vec2(0, 1)), aH(i + vec2(1, 1)), u.x), u.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float wear = aN(vAW / 55.0) * 0.6 + aN(vAW / 17.0) * 0.4;
        diffuseColor.rgb *= 0.93 + 0.1 * wear;
        float oil = smoothstep(0.62, 0.8, aN(vAW / 9.0 + 31.0));
        diffuseColor.rgb *= 1.0 - 0.06 * oil;`);
  };
  m.customProgramCacheKey = () => 'apron-concrete';
  return m;
}
const MAT = {
  grass: pbr('leafy_grass', { color: 0x6f9650, normalScale: 0.6 }),
  dryGrass: pbr('withered_grass', { color: 0x8f9e6a, normalScale: 0.6 }),
  runway: pbr('aerial_asphalt_01', { color: AIR_ONLY ? 0xa3a79c : 0x8a8a8a }),
  taxi: pbr('aerial_asphalt_01', { color: AIR_ONLY ? 0xb0b3a8 : 0x9c9a96 }),
  apron: apronConcrete(),
  road: pbr('asphalt_02', { color: 0x7c7c7c }),
};
const parkTex = texLoader.load('tex/parking_asphalt.webp', (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; });
parkTex.colorSpace = THREE.SRGBColorSpace;
MAT.park = matte(new THREE.MeshStandardMaterial({ map: parkTex, roughness: 0.95, color: 0x9a9a9a }), 0.3);
const gumTex = texLoader.load('tex/tire_gum.png');
gumTex.colorSpace = THREE.SRGBColorSpace;
MAT.apronStain = makeApronStains();

// ---------------------------------------------------------------- helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

/** A flat rectangle (w along X, d along Z before `yaw`) with world-scaled UVs: one texture tile = `tile` metres. */
function rectGeo(w, d, x, z, { y = 0, yaw = 0, tile = 0 } = {}) {
  // big surfaces are cut into ~150 m cells: with a logarithmic depth buffer, one huge triangle loses depth precision
  // and the ground beneath shows through roads and paint laid a few centimetres above it
  const g = new THREE.PlaneGeometry(w, d, Math.max(1, Math.ceil(w / 150)), Math.max(1, Math.ceil(d / 150)));
  if (tile) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * d / tile); }
  g.rotateX(-Math.PI / 2);
  if (yaw) g.rotateY(yaw);
  g.translate(x, y, z);
  return g;
}
function surface(w, d, x, z, mat, y, tile) {
  const m = new THREE.Mesh(rectGeo(w, d, x, z, { y, tile }), mat);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
/** a surface given by its edges, x0..x1 and z0..z1 (either order) */
const area = (x0, x1, z0, z1, mat, y, tile) => surface(Math.abs(x1 - x0), Math.abs(z1 - z0), (x0 + x1) / 2, (z0 + z1) / 2, mat, y, tile);

/** a polygon [[x, z]...] with every corner (convex or concave) rounded to radius r */
function roundCorners(pts, r, seg = 8) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(r, la / 2, lb / 2);
    const s0 = [p[0] + (a[0] - p[0]) / la * k, p[1] + (a[1] - p[1]) / la * k], s1 = [p[0] + (b[0] - p[0]) / lb * k, p[1] + (b[1] - p[1]) / lb * k];
    for (let j = 0; j <= seg; j++) { const t = j / seg, u = 1 - t; out.push([u * u * s0[0] + 2 * u * t * p[0] + t * t * s1[0], u * u * s0[1] + 2 * u * t * p[1] + t * t * s1[1]]); }
  }
  return out;
}
/** one continuous pavement from an outline [[x, z]...]: cut into small triangles (for the log depth buffer) with
 *  world-space UVs, so every apron and link shares one consistent texture */
function pavement(pts, mat, y, tile) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  let g = new THREE.ShapeGeometry(shape).toNonIndexed();
  g = new TessellateModifier(25, 8).modify(g);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / tile; uv[i * 2 + 1] = -p.getZ(i) / tile; p.setY(i, y); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
  return m;
}
/** a taxiway link from z0 to z1 at x, w wide, flaring with curved fillets into the pavement at both ends */
function linkOutline(x, z0, z1, w, F = 22, straight = 0) {   // straight: -1 / 1, no flare on that side at z0
  const h = w / 2, d = Math.sign(z1 - z0), e = 1.5;
  const bez = (a, c, b, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]; });
  return [
    ...(straight < 0 ? [[x - h, z0 - d * e], [x - h, z0 + d * F]] : bez([x - h - F, z0 - d * e], [x - h, z0 - d * e], [x - h, z0 + d * F])),
    ...bez([x - h, z1 - d * F], [x - h, z1 + d * e], [x - h - F, z1 + d * e]),
    ...bez([x + h + F, z1 + d * e], [x + h, z1 + d * e], [x + h, z1 - d * F]),
    ...(straight > 0 ? [[x + h, z0 + d * F], [x + h, z0 - d * e]] : bez([x + h, z0 + d * F], [x + h, z0 - d * e], [x + h + F, z0 - d * e])),
  ];
}
/** Wrap a model: footprint centred on the origin, base on y = 0, scaled so `axis` measures `size` m (after `yaw`). */
function fit(src, axis, size, yaw = 0) {
  const model = SkeletonUtils.clone(src);
  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  model.rotation.y = yaw;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const dim = box.getSize(new THREE.Vector3());
  const s = size / dim[axis];
  const c = box.getCenter(new THREE.Vector3());
  model.position.set(-c.x * s, -box.min.y * s, -c.z * s);
  model.scale.multiplyScalar(s);
  const wrap = new THREE.Group();
  wrap.add(model);
  wrap.userData.size = dim.multiplyScalar(s);
  return wrap;
}
const place = (obj, x, z, rotY = 0, y = 0) => { obj.position.set(x, y, z); obj.rotation.y = rotY; scene.add(obj); return obj; };
/** yaw that turns a model whose nose is +X to travel along (dx, dz) */
const heading = (dx, dz) => Math.atan2(-dz, dx);

/** oil and rubber stains for the stands: a soft dark texture laid under each aircraft and along the lead-in */
function makeApronStains() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const x = 256 + (Math.random() - 0.5) * 300, y = 256 + (Math.random() - 0.5) * 420, r = 10 + Math.random() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(20,18,16,${0.05 + Math.random() * 0.12})`); gr.addColorStop(1, 'rgba(20,18,16,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
}

// ---------------------------------------------------------------- trees
// Real (instanced) trees, not cards: the fly-in looks down on them, and a camera-facing card seen from above was a
// thin, see-through sliver. Each kind is one merged mesh in a unit-high frame (scaled per tree), one draw each:
//  - two round shade trees (a neem's dense crown of lumps) and a wide umbrella tree (a rain tree's flat crown)
//  - a palm: a slightly leaning, tapered trunk and a crown of arching fronds
// The crowns are lumps of displaced spheres, darker underneath (their own shade), lit by the sun; they sway in the
// wind (the trunk stays). Their colour varies tree to tree.
const TREE_KINDS = ['round', 'round2', 'umbrella', 'palm'];
const treeGeos = {};
function treeGeometry(kind) {
  if (treeGeos[kind]) return treeGeos[kind];
  let seed = kind.length * 977 + kind.charCodeAt(0);
  const r1 = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hash = (x, y, z) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
  const paint = (geo, f) => {   // a colour per vertex: f(x, y, z) -> [r, g, b]
    const pos = geo.attributes.position, c = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) c.set(f(pos.getX(i), pos.getY(i), pos.getZ(i)), i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return geo;
  };
  const bare = (g) => { g.deleteAttribute('uv'); return g; };
  const parts = [];
  let leaves = null;
  const bark = [0.115, 0.085, 0.06];
  if (kind === 'palm') {
    // trunk: 10 rings, tapering, leaning over a little toward +x
    const tr = bare(new THREE.CylinderGeometry(0.019, 0.028, 0.86, 7, 10, true).translate(0, 0.43, 0));
    const tp = tr.attributes.position;
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + 0.05 * y * y); }
    parts.push(paint(tr, (x, y) => { const ring = 0.7 + 0.3 * Math.abs(Math.sin(y * 140)); return [0.29 * ring, 0.235 * ring, 0.17 * ring]; }));
    // fronds: arching out from the crown and drooping at their tips, every other one a little higher, each a strip
    // folded into a shallow V along its midrib and textured with its leaflets (a drawn frond: frondTexture), so the
    // light comes through between them
    const top = [0.05 * 0.86 * 0.86, 0.86, 0];
    const N = 16, S = 8, fronds = [];
    for (let f = 0; f < N; f++) {
      const a = (f / N) * Math.PI * 2 + r1() * 0.35, len = 0.32 + r1() * 0.08, lift = f % 2 ? 0.12 : 0.03;
      const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
      const verts = [], idx = [], uvs = [], col = [], nor = [];
      for (let k = 0; k <= S; k++) {
        const t = k / S, w = 0.105 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)) + 0.012;
        const out = len * t, y = top[1] + lift * t - (0.36 + lift) * t * t * len;
        const cx = top[0] + dx * out, cz = top[2] + dz * out, fold = w * 0.3;
        verts.push(cx + px * w, y + fold, cz + pz * w, cx, y, cz, cx - px * w, y + fold, cz - pz * w);
        uvs.push(0, t, 0.5, t, 1, t);
        const g = 0.7 + 0.35 * t;
        col.push(g, g, g, g * 0.9, g * 0.9, g * 0.9, g, g, g);
        for (let q = 0; q < 3; q++) nor.push(dx * 0.25, 0.95, dz * 0.25);   // (lit as a canopy: from above)
        if (k) { const b = (k - 1) * 3, c = k * 3; idx.push(b, b + 1, c, c, b + 1, c + 1, b + 1, b + 2, c + 1, c + 1, b + 2, c + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      fronds.push(g.toNonIndexed());
    }
    leaves = mergeGeometries(fronds);
    parts.push(paint(bare(new THREE.IcosahedronGeometry(0.035, 0).translate(top[0], top[1] - 0.01, 0)), () => [0.3, 0.3, 0.16]));
  } else {
    const umb = kind === 'umbrella', r2 = kind === 'round2';
    // where the crown sits: low on a stout trunk (a neem's crown starts a third of the way up), the umbrella tree's
    // wide and flat a little higher
    const crownY = umb ? 0.46 : r2 ? 0.38 : 0.34, RX = umb ? 0.5 : r2 ? 0.36 : 0.4, RY = umb ? 0.2 : r2 ? 0.34 : 0.3;
    const cy = crownY + RY * 0.85;
    parts.push(paint(bare(new THREE.CylinderGeometry(0.028, 0.05, cy, 7).translate(0, cy / 2, 0)), () => bark));
    for (let k = 0; k < (umb ? 5 : 3); k++) {   // boughs up into the crown
      const a = (k / (umb ? 5 : 3)) * Math.PI * 2 + r1(), b = bare(new THREE.CylinderGeometry(0.01, 0.022, RX * 0.85, 5).translate(0, RX * 0.42, 0));
      b.rotateZ(-(umb ? 1.05 : 0.7)).rotateY(a).translate(0, crownY - 0.04, 0);
      parts.push(paint(b, () => bark));
    }
    // the crown's dark inner mass (so it is never see-through), and round it the leaf cards (below)
    const tone = [[0.06, 0.1, 0.035], [0.07, 0.11, 0.04], [0.06, 0.095, 0.04]][TREE_KINDS.indexOf(kind) % 3];
    for (let k = 0; k < 3; k++) {   // (hidden by the leaves: a few coarse lumps are enough)
      const a = k * 2.1 + r1(), d = k ? RX * 0.3 : 0;
      let g = bare(new THREE.IcosahedronGeometry(1, 0));
      g.deleteAttribute('normal'); g = mergeVertices(g);
      g.scale(RX * 0.5, RY * 0.52, RX * 0.5).translate(Math.cos(a) * d, cy + (k ? (r1() - 0.5) * RY * 0.4 : 0), Math.sin(a) * d);
      g.computeVertexNormals();
      parts.push(paint(g, (px, py) => { const t = Math.max(0, Math.min(1, (py - cy + RY) / (2 * RY))); return tone.map((v) => v * (0.55 + 0.5 * t)); }));
    }
    // leaf cards: clusters of leaves (a drawn texture) in every direction through the crown's outer shell, each lit as
    // if it were the crown's rounded surface (its normals point out from the crown's middle), darker underneath
    const n = LOW_MEM ? (umb ? 56 : 48) : umb ? 110 : 90, cards = [];
    const e3 = new THREE.Euler(), q3 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), one = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const a = r1() * Math.PI * 2, u = r1() * 2 - 1, rad = 0.5 + 0.5 * Math.sqrt(r1());
      const ox = Math.sqrt(1 - u * u) * Math.cos(a) * RX * rad, oy = u * RY * rad * (u < 0 ? 0.75 : 1), oz = Math.sqrt(1 - u * u) * Math.sin(a) * RX * rad;
      const sz = (umb ? 0.24 : 0.23) + r1() * 0.14;
      const g = new THREE.PlaneGeometry(sz, sz);
      g.applyMatrix4(m4.compose(v3.set(ox, cy + oy, oz), q3.setFromEuler(e3.set(r1() * Math.PI, r1() * Math.PI * 2, r1() * Math.PI)), one.set(1, 1, 1)));
      const pp = g.attributes.position, nn = g.attributes.normal, c = new Float32Array(pp.count * 3);
      for (let i = 0; i < pp.count; i++) {
        v3.set(pp.getX(i) / RX, (pp.getY(i) - cy) / RY, pp.getZ(i) / RX).normalize();
        nn.setXYZ(i, v3.x, v3.y * 0.8 + 0.2, v3.z);
        const t = Math.max(0, Math.min(1, (pp.getY(i) - cy + RY) / (2 * RY))), sh = 0.55 + 0.55 * t, vv = 0.85 + 0.3 * hash(ox * 9, oy * 9, oz * 9);
        c.set([sh * vv, sh * vv, sh * vv * 0.95], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      cards.push(g.toNonIndexed());
    }
    leaves = mergeGeometries(cards);
  }
  for (const g of parts) if (!g.attributes.normal) g.computeVertexNormals();
  const wood = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }));
  return (treeGeos[kind] = { wood, leaves });
}
/** a palm frond, drawn once: the midrib up the middle (v from the crown to the tip) and the leaflets either side of
 *  it, long and narrow, sweeping toward the tip, shortest at both ends */
function frondTexture() {
  const W = 128, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  let sd = 3; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const greens = ['#4e6e2a', '#5b7d31', '#46632a', '#678a37', '#3f5a24'];
  g.lineCap = 'round';
  for (let k = 0; k < 70; k++) {
    const t = k / 70, y = H - t * H, len = (W / 2 - 4) * Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.95)) * (0.85 + r() * 0.15);
    for (const s of [-1, 1]) {
      g.strokeStyle = greens[(r() * greens.length) | 0]; g.lineWidth = 3 + r() * 2;
      g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + s * len * 0.6, y - 10, W / 2 + s * len, y - 22 - r() * 8); g.stroke();
    }
  }
  g.strokeStyle = '#5d5a32'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2, 0); g.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  return t;
}
/** the leaf texture: a cluster of small leaves, drawn once (a few shades of green, a little light on each) */
function leafTexture() {
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  let sd = 7; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  g.strokeStyle = 'rgba(70,55,40,0.9)'; g.lineWidth = 2;
  for (let k = 0; k < 7; k++) { const a = r() * Math.PI * 2; g.beginPath(); g.moveTo(N / 2, N / 2); g.lineTo(N / 2 + Math.cos(a) * 100, N / 2 + Math.sin(a) * 100); g.stroke(); }
  const greens = ['#56732f', '#638237', '#48622a', '#719240', '#3f5725', '#5e7c38', '#6a8a3c'];
  for (let k = 0; k < 230; k++) {
    const a = r() * Math.PI * 2, d = 112 * Math.sqrt(r()), x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d;
    if (d > 85 && r() < 0.3) continue;   // (a ragged edge)
    g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 1.2);
    const L2 = 13 + r() * 11, W = 5 + r() * 4;
    g.fillStyle = greens[(r() * greens.length) | 0];
    g.beginPath(); g.ellipse(0, 0, L2, W, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,220,0.12)'; g.beginPath(); g.ellipse(-L2 * 0.2, -W * 0.3, L2 * 0.6, W * 0.4, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO; t.userData.live = true;
  return t;
}
const TREE_MAT = {};
/** the trees' materials: 'wood' (trunks, boughs, the crowns' inner mass and the palms, painted per vertex) and 'leaf'
 *  (the leaf cards); both sway in the wind, the crown moving and the trunk staying */
function treeMaterial(kind) {
  if (TREE_MAT[kind]) return TREE_MAT[kind];
  const m = kind === 'leaf' || kind === 'frond'
    ? new THREE.MeshStandardMaterial({ map: kind === 'leaf' ? leafTexture() : frondTexture(), vertexColors: true, roughness: 0.85, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = WIND.time; sh.uniforms.uWind = WIND.strength;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 tp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float sway = max(0.0, transformed.y - 0.4) * max(0.0, transformed.y - 0.4) * uWind * 1.2;
        transformed.x += sin(uTime * 1.1 + tp.x * 0.07 + tp.z * 0.05) * sway;
        transformed.z += cos(uTime * 0.9 + tp.x * 0.05) * sway * 0.6;`);
  };
  m.customProgramCacheKey = () => 'tree-3d-' + kind;
  return (TREE_MAT[kind] = m);
}
const treeSpots = [];
// (none inside the airport's fence: the airfield is kept clear, grass to the fence; the landside verges, the car park
// and the school's garden keep theirs)
const airside = (x, z) => z < L.fenceZ + 2 && z > L.active.z0 - 2 && Math.abs(x) < L.active.x1 + 2;
const tree = (x, z, palm = rnd() < 0.3) => { if (!airside(x, z)) treeSpots.push([x, z, palm]); };
function flushTrees() {
  const c = new THREE.Color(), d = new THREE.Object3D();
  const kindOf = ([x, z, palm]) => (palm ? 'palm' : ['round', 'round2', 'umbrella'][Math.abs(Math.floor(x * 7.31 + z * 3.17)) % 3]);
  for (const kind of TREE_KINDS) {
    const palm = kind === 'palm';
    const list = treeSpots.filter((t) => kindOf(t) === kind);
    if (!list.length) continue;
    const { wood, leaves } = treeGeometry(kind);
    const ms = [new THREE.InstancedMesh(wood, treeMaterial('wood'), list.length)];
    if (leaves) ms.push(new THREE.InstancedMesh(leaves, treeMaterial(palm ? 'frond' : 'leaf'), list.length));
    list.forEach(([x, z], i) => {
      const h = palm ? 9 + rnd() * 6 : 7 + rnd() * 7, w = palm ? 1 : kind === 'umbrella' ? 0.95 + rnd() * 0.3 : 0.9 + rnd() * 0.25;
      d.position.set(x, (terrain?.heightAt(x, z) ?? 0) - 0.1, z); d.rotation.set(0, rnd() * Math.PI * 2, 0); d.scale.set(h * w, h, h * w); d.updateMatrix();
      const v = 0.82 + rnd() * 0.3;
      c.setRGB(v * (0.92 + rnd() * 0.16), v, v * (0.85 + rnd() * 0.2));
      for (const m of ms) { m.setMatrixAt(i, d.matrix); m.setColorAt(i, c); }
    });
    for (const m of ms) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
  }
  treeSpots.length = 0;   // (flushed: a later flush adds only the trees planted since)
}

// ---------------------------------------------------------------- the school's grounds
/** footpath along x at z (the sidewalk model, pieces end to end over each [x0, x1] run): 3.6 m wide, kerb rims raised
 *  15 cm; the model has no colours or texture coordinates of its own, so its material lays the paving photograph from
 *  above, in metres, and paints the rims as concrete kerb */
let FOOTPATH_MAT = null;
function layFootpath(runs, z, paving) {
  const src = models.sidewalk?.scene;
  if (!src) return;
  const PIECE = 6, W = 3.6, H = 0.15;
  let geo = null;
  src.updateMatrixWorld(true);
  src.traverse((o) => { if (o.isMesh && !geo) geo = floatGeometry(o.geometry).applyMatrix4(o.matrixWorld); });
  geo.computeBoundingBox();
  const b = geo.boundingBox, sx = W / (b.max.x - b.min.x), sy = H / (b.max.y - b.min.y), sz = PIECE / (b.max.z - b.min.z);
  geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2).scale(sx, sy, sz).rotateY(Math.PI / 2);   // (its length along x)
  geo.computeVertexNormals();
  if (!FOOTPATH_MAT) {
    FOOTPATH_MAT = matte(new THREE.MeshStandardMaterial({ map: paving.map, normalMap: paving.normalMap, roughnessMap: paving.roughnessMap, color: paving.color, roughness: 1, normalScale: paving.normalScale }));
    FOOTPATH_MAT.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFP;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          {
            vec4 wp = vec4(position, 1.0);
            #ifdef USE_INSTANCING
              wp = instanceMatrix * wp;
            #endif
            wp = modelMatrix * wp; vFP = wp.xyz;
            vec2 puv = wp.xz / 3.0;
            #ifdef USE_MAP
              vMapUv = puv;
            #endif
            #ifdef USE_NORMALMAP
              vNormalMapUv = puv;
            #endif
            #ifdef USE_ROUGHNESSMAP
              vRoughnessMapUv = puv;
            #endif
          }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFP;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          // (a touch darker where it stands proud: the model's raised edges read as kerb, not as white flecks)
          diffuseColor.rgb *= 1.0 - 0.18 * smoothstep(0.08, 0.14, vFP.y);`);
    };
    FOOTPATH_MAT.customProgramCacheKey = () => 'footpath';
  }
  // the model's pieces are irregular slabs (wider at one end, rounded ends): laid end to end they left gaps, so they
  // overlap by a fifth, over a continuous paved bed of the same paving, a little lower, that fills what's between
  const STEP = PIECE * 0.8, spots = [];
  for (const [x0, x1] of runs) {
    for (let x = x0 + PIECE / 2; x + PIECE / 2 <= x1 + 0.01; x += STEP) spots.push(x);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.08, W * 0.9), FOOTPATH_MAT);
    bed.position.set((x0 + x1) / 2, 0.05, z); bed.receiveShadow = true;
    scene.add(bed);
  }
  const fleet = makeFleet([{ geo, mat: FOOTPATH_MAT }], spots.length, { shadows: false });
  spots.forEach((x, i) => fleet.set(i, x, z, 0, 1, 0.01));
  fleet.commit();
}

/** The land round the school, between the airfield's fence and the main road: a paved footpath along the road; to the
 *  west, a garden with a gravel path from the car park to the school's side; to the east, a small park with a loop
 *  path, lawns, flower beds, benches and lamps round a Cessna on a plinth (a trainer: what the school is about). Real
 *  textures throughout (paving, gravel, grass photographs); every kind of thing is one merged or instanced mesh. */
function schoolGrounds(M) {
  const rz = L.road.z, kerbN = rz - L.road.w / 2, ax = L.acad.x, az = L.acad.z;
  const rep = (t, srgb) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const paving = pbr('rectangular_paving', { color: 0xc2b8a8, normalScale: 0.7 });
  const gravel = new THREE.MeshStandardMaterial({ color: 0xd9ccb4, roughness: 1,
    map: rep(texLoader.load('assets/hero/gravel_diff.webp'), true), normalMap: rep(texLoader.load('assets/hero/gravel_nor.webp')), roughnessMap: rep(texLoader.load('assets/hero/gravel_rough.webp')) });
  const lawn = pbr('leafy_grass', { color: 0x8fb46a, normalScale: 0.5 });   // (mown: brighter and finer than the field grass)
  const soil = pbr('withered_grass', { color: 0x6b5341, normalScale: 0.4 });

  // ---- footpaths both sides of the main road, the length the camera sees round the school (models/sidewalk.glb, a
  // paved walk between two raised kerb rims), broken at the car park's entrance and the terminal's junction
  const kerbS = rz + L.road.w / 2;
  layFootpath([[-472, -206], [-179, -94]], kerbN - 2.0, paving);
  layFootpath([[-472, -104], [-82, -40]], kerbS + 2.0, paving);

  // ---- lawns: the west garden and the east park
  const W = { x0: ax - 70, x1: ax - 17, z0: L.acad.back + 3, z1: az + 3 };      // beside the school, behind the car park
  const E = { x0: ax + 17, x1: -95, z0: L.acad.back + 3, z1: kerbN - 4.6 };     // between the school and the terminal's approach
  for (const g of [W, E]) area(g.x0, g.x1, g.z0, g.z1, lawn, 0.036, 6);

  // ---- paths: gravel, curving; the park's loop round its centrepiece, and its links to the plaza and the footpath
  const cx = (E.x0 + E.x1) / 2, cz = (E.z0 + E.z1) / 2, rx = (E.x1 - E.x0) / 2 - 4.5, rzz = (E.z1 - E.z0) / 2 - 5;
  const loop = []; for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; loop.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rzz]); }
  roadStrip(line3(loop), 2.4, gravel, 0.05, 3);
  roadStrip(line3([[ax + 15, az + 7], [cx - rx - 2, az + 6], [cx - rx, cz]]), 2.2, gravel, 0.051, 3);     // from the school's plaza
  roadStrip(line3([[cx, cz + rzz], [cx + 1.5, cz + rzz + 4], [cx + 1, kerbN - 2]]), 2.2, gravel, 0.051, 3);  // to the footpath
  roadStrip(line3([[ax - 22, az + 4], [ax - 26, az - 4], [ax - 18, az - 12], [ax - 15.5, az - 13]]), 2.0, gravel, 0.051, 3);  // car park to the school's side
  // the centrepiece's round paved apron
  const disc = new THREE.Mesh(new THREE.CircleGeometry(4.6, 40).rotateX(-Math.PI / 2).translate(cx, 0.055, cz), paving);
  { const uv = disc.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 3); }
  disc.receiveShadow = true; scene.add(disc);

  // ---- flower beds (soil, packed with small flowering shrubs) round the centrepiece and in the west garden
  const beds = [[cx - 6.5, cz - 7, 3.2, 1.8], [cx + 6.5, cz - 7, 3.2, 1.8], [cx - 6.5, cz + 7, 3.2, 1.8], [cx + 6.5, cz + 7, 3.2, 1.8],
    [W.x0 + 12, W.z0 + 9, 5, 2.6], [W.x0 + 28, W.z0 + 6, 4, 2.2], [W.x1 - 9, W.z1 - 8, 3.5, 2]];
  const bedGeos = [], blooms = [];
  for (const [x, z, a, b] of beds) {
    bedGeos.push(new THREE.CircleGeometry(1, 28).scale(a, b, 1).rotateX(-Math.PI / 2).translate(x, 0.06, z));
    for (let k = 0; k < a * b * 2.2; k++) { const t = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.88; blooms.push([x + Math.cos(t) * a * r, z + Math.sin(t) * b * r]); }
  }
  const bedMesh = new THREE.Mesh(mergeGeometries(bedGeos), soil); bedMesh.receiveShadow = true; scene.add(bedMesh);
  // mostly green, low shrubs, with the flowers small and few among them (all colour read as a toy box)
  const FLOWER = [0xd9566f, 0xf0c64a, 0xece6da, 0xc9689a, 0xef9a52];
  const GREEN = [0x4d7a35, 0x5f8a3c, 0x6b9545, 0x557f3a];
  for (let i = 0, n = blooms.length; i < n; i++) blooms.push([blooms[i][0] + (rnd() - 0.5) * 0.6, blooms[i][1] + (rnd() - 0.5) * 0.6]);   // (denser)
  const shrub = new THREE.IcosahedronGeometry(0.3, 1).scale(1, 0.7, 1).translate(0, 0.2, 0);
  const fl = new THREE.InstancedMesh(shrub, new THREE.MeshStandardMaterial({ roughness: 0.9 }), blooms.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  blooms.forEach(([x, z], i) => {
    const flower = rnd() < 0.3, k = flower ? 0.45 + rnd() * 0.3 : 0.8 + rnd() * 0.6;
    fl.setMatrixAt(i, m4.compose(p.set(x, flower ? 0.32 : 0.05, z), q, sc.set(k, k, k)));
    fl.setColorAt(i, col.setHex(flower ? FLOWER[(rnd() * FLOWER.length) | 0] : GREEN[(rnd() * GREEN.length) | 0]));
  });
  fl.castShadow = true; fl.receiveShadow = true; scene.add(fl);

  // ---- clipped hedges: along the park's road side (gaps for the path) and round the west garden
  const hedgeGeos = [];
  const hedge = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0); hedgeGeos.push(new THREE.BoxGeometry(len, 1.1, 0.9).translate(0, 0.55, 0).rotateY(-Math.atan2(z1 - z0, x1 - x0)).translate((x0 + x1) / 2, 0.04, (z0 + z1) / 2)); };
  hedge(E.x0 + 1, E.z1 - 0.6, cx - 2.5, E.z1 - 0.6); hedge(cx + 3.5, E.z1 - 0.6, E.x1 - 1, E.z1 - 0.6);
  hedge(W.x0 + 0.6, W.z0 + 0.6, W.x1 - 1, W.z0 + 0.6); hedge(W.x0 + 0.6, W.z0 + 0.6, W.x0 + 0.6, W.z1 - 1);
  const hedgeMat = pbr('leafy_grass', { color: 0x78a552, normalScale: 2.2 });   // (the leaf texture at hedge scale, lit: not a dark slab)
  for (const g of hedgeGeos) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 1.5); }
  const hedges = new THREE.Mesh(mergeGeometries(hedgeGeos), hedgeMat); hedges.castShadow = hedges.receiveShadow = true; scene.add(hedges);

  // ---- benches (teak slats on dark steel) and lamps (slim poles with warm heads), facing the paths
  const wood = [], steel = [], heads = [];
  const bench = (x, z, yaw) => {
    const g = (geo) => geo.rotateY(yaw).translate(x, 0.05, z);
    for (const dz of [-0.18, 0, 0.18]) wood.push(g(new THREE.BoxGeometry(1.8, 0.05, 0.14).translate(0, 0.45, dz)));
    wood.push(g(new THREE.BoxGeometry(1.8, 0.3, 0.05).translate(0, 0.72, -0.27)));
    for (const dx of [-0.75, 0.75]) steel.push(g(new THREE.BoxGeometry(0.06, 0.45, 0.5).translate(dx, 0.22, 0)));
  };
  const lamp = (x, z) => {
    steel.push(new THREE.CylinderGeometry(0.06, 0.08, 3.6, 8).translate(x, 1.85, z));
    heads.push(new THREE.CylinderGeometry(0.22, 0.16, 0.32, 12).translate(x, 3.75, z));
  };
  for (const a of [0.3, 1.9, 3.4, 4.9]) bench(cx + Math.cos(a) * (rx + 2.3), cz + Math.sin(a) * (rzz + 2.3), -a - Math.PI / 2);
  bench(W.x0 + 20, W.z0 + 12, Math.PI); bench(W.x0 + 34, W.z0 + 14, Math.PI);
  for (const a of [0.0, 1.05, 2.1, 3.15, 4.2, 5.25]) lamp(cx + Math.cos(a) * (rx + 1.6), cz + Math.sin(a) * (rzz + 1.6));
  for (let x = -460; x < -100; x += 28) lamp(x, kerbN - 3.6);                       // along the footpath
  const teak = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.7 }), dark = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5, metalness: 0.6 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffc98a, emissiveIntensity: 1.6, roughness: 0.4 });
  for (const [list, mat] of [[wood, teak], [steel, dark], [heads, glow]]) { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = mat !== glow; m.receiveShadow = true; scene.add(m); }

  // ---- trees: shade along the park's edges and the garden, a pair of palms at the park's entrance
  for (let k = 0; k < 7; k++) tree(E.x0 + 3 + rnd() * 2, E.z0 + 4 + k * ((E.z1 - E.z0 - 8) / 6), false);
  for (let k = 0; k < 6; k++) tree(E.x1 - 2.5 - rnd() * 2, E.z0 + 4 + k * ((E.z1 - E.z0 - 8) / 5), false);
  tree(cx - 5, E.z1 - 2.6, true); tree(cx + 6.5, E.z1 - 2.6, true);   // (either side of the path in, not on it)
  for (let k = 0; k < 8; k++) tree(W.x0 + 3 + rnd() * (W.x1 - W.x0 - 6), W.z0 + 2 + rnd() * 3, rnd() < 0.2);
  for (let k = 0; k < 3; k++) tree(W.x0 + 2.5, W.z0 + 8 + k * 6, false);

  // ---- the centrepiece: a trainer on a plinth, nose up a little as if climbing out (the model comes after the hand-over)
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.6, 20).translate(cx, 0.85, cz), pbr('concrete_pavement', { color: 0xb9b4ac, normalScale: 0.6 }));
  plinth.castShadow = plinth.receiveShadow = true; scene.add(plinth);
  later.push(() => {
    const c = place(fit(M('c180'), 'x', 8.2, Math.PI), cx, cz, 0.6, 2.7);
    c.rotateZ(0.12);
  });
}

// ---------------------------------------------------------------- vehicles (instanced: one InstancedMesh per part)
/** a plain float copy of a geometry: meshopt files arrive quantized (normalized int16 / int8, often interleaved),
 *  and transforming those in place clamps them to [-1, 1], which crumples the model */
function floatGeometry(src) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const n = a.count, k = a.itemSize, arr = new Float32Array(n * k);
    const get = [a.getX, a.getY, a.getZ, a.getW]; // (these un-normalize; getComponent hands back the raw integers)
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) arr[i * k + j] = get[j].call(a, i);
    g.setAttribute(name, new THREE.BufferAttribute(arr, k));
  }
  if (src.index) g.setIndex(src.index.clone());
  return g;
}
/** parts of a model, baked into its fitted frame (nose +X, base on y = 0); `mat` overrides every part's material */
function partsOf(wrap, mat = null) {
  wrap.updateMatrixWorld(true);
  const parts = [];
  wrap.traverse((o) => {
    if (!o.isMesh) return;
    parts.push({ geo: floatGeometry(o.geometry).applyMatrix4(o.matrixWorld), mat: mat ?? o.material });
  });
  return parts;
}
/** parts of a model at full detail (variant '') or as its light LOD ('_lod', '_far'), fitted like the full model;
 *  the LOD files are geometry only and borrow the full model's material */
function fitParts(name, axis, size, yaw = 0, variant = '') {
  if (variant && SAND_VEH[name]) return sandLod(name, axis, size, yaw);
  const full = fit(models[name].scene, axis, size, yaw);
  if (!variant) return partsOf(full);
  const inner = full.children[0];
  let fullMat = null;
  inner.traverse((o) => { if (o.isMesh && !fullMat) fullMat = o.material; });
  const lod = SkeletonUtils.clone(models[name + variant].scene);
  lod.position.copy(inner.position); lod.rotation.copy(inner.rotation); lod.scale.copy(inner.scale);
  const wrap = new THREE.Group(); wrap.add(lod);
  const parts = partsOf(wrap, fullMat);
  for (const p of parts) p.geo.computeVertexNormals(); // the full model's normals don't fit the simplified surface
  return parts;
}
/** a Sand3D vehicle's light LOD: its sides photographed onto a 12-triangle box (cut out round the silhouette), made
 *  once per model */
const SAND_LOD = {};
function sandLod(name, axis, size, yaw) {
  if (SAND_LOD[name]) return SAND_LOD[name];
  const { geometry, materials } = boxImpostor(renderer, fit(models[name].scene, axis, size, yaw), scene.environment, 256);
  for (const m of materials) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
  return (SAND_LOD[name] = [{ geo: geometry, mat: materials }]);
}
/** The Sand3D vehicles come as dozens of small pieces, with see-through glass (a transmission pass of its own, costly
 *  for hundreds of cars): the glass becomes a dark tinted, glossy finish and each model one mesh per material */
function finishSandVehicles() {
  const glass = new THREE.MeshPhysicalMaterial({ name: 'car_glass', color: 0x1b2530, roughness: 0.06, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3 });
  for (const n of Object.keys(SAND_VEH)) {
    const sc = models[n]?.scene;
    if (!sc) continue;
    sc.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => m.transmission > 0)) o.material = glass; });
    mergeByMaterial(sc);
  }
}
/** n instances of a set of parts; set(i, x, z, yaw, scale) places one, commit() uploads the changes */
function makeFleet(parts, n, { shadows = true } = {}) {
  const meshes = parts.map(({ geo, mat }) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.castShadow = shadows; m.receiveShadow = true; m.frustumCulled = false;
    m.count = n;
    scene.add(m);
    return m;
  });
  return {
    n,
    set(i, x, z, yaw, sc = 1, y = 0) {
      _p.set(x, y, z); _q.setFromEuler(_e.set(0, yaw, 0)); _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      for (const m of meshes) m.setMatrixAt(i, _m);
    },
    commit() { for (const m of meshes) m.instanceMatrix.needsUpdate = true; },
    /** draw only the first k (the rest are spare places) */
    count(k) { for (const m of meshes) m.count = k; },
  };
}

// ---------------------------------------------------------------- vehicle finishes
/** The vehicle models each come as one colour atlas with a flat, chalky finish (roughness 0.9, no other maps), so
 *  paint, glass, tyres and trim all look the same. From each atlas this derives a mask texture, read per texel as
 *  clearcoat (R), roughness (G) and metalness (B), and swaps in a physical material:
 *   - glass (dark and cool-tinted): near-mirror, clearcoated
 *   - rubber and black trim (near-black, grey): rough, no coat
 *   - bright, neutral parts (chrome, lamps, white trim): smooth and a little metallic
 *   - everything else is paint: a satin base under a glossy clearcoat, with a hint of metallic flake
 *  The scene's HDR environment then gives them real reflections. Maps also get full anisotropy, so they stay sharp
 *  at the grazing angles the cameras see cars from. Materials that already have their own PBR maps are left alone. */
function upgradeVehicleMaterials(names) {
  const done = new Map();
  const upgrade = (m) => {
    if (done.has(m)) return done.get(m);
    let out = m;
    const img = m.map?.image;
    // (a KTX2 map has no pixels to read here: such a model keeps its own material)
    if (m.isMeshStandardMaterial && img && !m.map.isCompressedTexture && !m.roughnessMap && !m.metalnessMap) {
      const S = Math.min(512, img.width || 512), c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, S, S);
      const d = g.getImageData(0, 0, S, S), px = d.data;
      for (let i = 0; i < px.length; i += 4) {
        const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = 0.2126 * r + 0.7152 * gg + 0.0722 * b, sat = mx ? (mx - mn) / mx : 0;
        let cc, ro, me;
        if (l < 0.42 && b > r + 0.03 && sat < 0.5) { cc = 1; ro = 0.06; me = 0; }          // glass
        else if (l < 0.13 && sat < 0.3) { cc = 0; ro = 0.82; me = 0; }                    // tyres, rubber, black plastic
        else if (l > 0.78 && sat < 0.07) { cc = 0.6; ro = 0.22; me = 0.35; }              // chrome, lamps, white trim
        else { cc = 1; ro = 0.38; me = 0.12; }                                            // paint
        px[i] = cc * 255; px[i + 1] = ro * 255; px[i + 2] = me * 255; px[i + 3] = 255;
      }
      g.putImageData(d, 0, 0);
      const mask = new THREE.CanvasTexture(c);
      mask.flipY = m.map.flipY; mask.anisotropy = MAX_ANISO;
      out = new THREE.MeshPhysicalMaterial({
        name: m.name, map: m.map, color: m.color, side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
        roughness: 1, roughnessMap: mask, metalness: 1, metalnessMap: mask,
        clearcoat: 1, clearcoatMap: mask, clearcoatRoughness: 0.07, envMapIntensity: 1.15,
      });
      m.map.anisotropy = MAX_ANISO; m.map.needsUpdate = true;
    } else if (m.map) { m.map.anisotropy = MAX_ANISO; m.map.needsUpdate = true; }
    done.set(m, out);
    return out;
  };
  for (const n of names) models[n]?.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(upgrade) : upgrade(o.material);
  });
}

// ---------------------------------------------------------------- build the world
// Real heights (about 3.2 m a floor) of every building model; the city is made only of these.
const BLD = { building1: 24, building2: 42, building3: 18, building4: 22, building6: 32, building7: 70, building8: 62, building9: 22, building10: 18, building11: 80, building12: 34, locality: 48,
  // (13-23: taken from the packs added on 28 Nov by tools/split_building.py: photo-textured offices, towers, walk-ups, low concrete blocks)
  building13: 40, building14: 45, building15: 70, building16: 85, building17: 22, building18: 9, building19: 9, building20: 9, building21: 14, building22: 10, building23: 80,
  // (24-31: from Sand3D (Sandflow, CC BY 4.0; models/CREDITS.md), added 1 Dec: a six-storey apartment block, a banded
  // office block, a slim hotel, a five-storey walk-up, a block with balconies, flats on stilts over parking, and two
  // three-storey blocks)
  building24: 20, building25: 13, building26: 21, building27: 16, building28: 19, building29: 18, building30: 11, building31: 11 };
const HOTELS = { hotel: 45, hotel2: 30, hotel3: 28 };
// Road vehicles: length (m) and the yaw that turns each file's nose to +X (most face +Z; the taxi and police car -X)
const VEH = {
  vehicle1: [3.9, Math.PI / 2], vehicle2: [4.6, Math.PI / 2], vehicle3: [4.6, Math.PI / 2], vehicle4: [2.7, Math.PI / 2],
  vehicle5: [3.9, Math.PI], vehicle6: [4.6, Math.PI / 2], vehicle7: [3.9, Math.PI], vehicle8: [3.9, Math.PI / 2], vehicle9: [4.6, Math.PI / 2],
};
// Road vehicles from Sand3D (Sandflow, CC BY 4.0; models/CREDITS.md), added 3 Dec: real-world length (m) and the yaw
// that turns the nose to +X (sedans, SUVs, taxi, pickup and scooter face +Z; the autorickshaw and van -Z).
// One file each, no LOD file: near the camera they're drawn as themselves (one mesh per material), and their light
// LOD is a box with their sides photographed onto it (sandLod)
const SAND_VEH = {
  car_sedan2: [4.7, Math.PI / 2], car_sedan3: [4.6, Math.PI / 2], car_suv: [4.9, Math.PI / 2],
  car_suv2: [4.9, Math.PI / 2], car_taxi: [4.4, Math.PI / 2], car_pickup: [5.2, Math.PI / 2], car_van: [5.0, -Math.PI / 2],
  car_auto: [2.9, -Math.PI / 2], car_scooter: [1.8, Math.PI / 2],
};
Object.assign(VEH, SAND_VEH);
// What the opening view needs loads first; the rest (road traffic, ground equipment, ramp crews, the hangar and
// cargo aircraft, the services, the cargo yard) loads and builds after the hand-over, in the background (runLater).
// The town's building models (and the roadside hotels) aren't needed to build it: its impostors are photographs in
// impostors/, and the models come after the hand-over, for the buildings along the camera's path.
// The town is built only from the Sand3D buildings (24-31); the older models stay on disk but aren't loaded
// (TOWN_NEW, the default: the photo-modelled Indian buildings instead (walk-ups with balconies, sunshades and AC units,
// apartment and office towers, the hotels): the Sand3D set's flat colour bands read as toy blocks. ?town=old for those.)
const TOWN_NEW = new URLSearchParams(location.search).get('town') !== 'old';
const TOWN_TYPES = TOWN_NEW
  // (the four low Sand3D blocks stay, for the plots under 18 m: the real map's footprints come with low heights, and a
  // real six-storey facade squashed to three storeys looks worse than a plain low block)
  ? ['building1', 'building4', 'building9', 'building10', 'building12', 'building2', 'building7', 'building8', 'building11', 'hotel', 'hotel2', 'hotel3',
    'building25', 'building27', 'building30', 'building31']
  : ['building24', 'building25', 'building26', 'building27', 'building28', 'building29', 'building30', 'building31'];
const TOWN_MODELS = TOWN_TYPES;
const NAMES = ['sidewalk', 'sand_bench', ...(TERMINAL_NEW ? [] : ['terminal2']), 'pickup', 'atc', ...(HANGARS_NEW ? [] : ['hangar']), 'b738', 'pushback', 'cargo', 'vor', ...(BAKE_IMPOSTORS ? TOWN_MODELS : [])];
const LATER_NAMES = [...(BAKE_IMPOSTORS ? [] : TOWN_MODELS), 'container', 'container2', 'container3', 'forklift', 'bus', 'c180', 'fueltruck', 'cateringtruck', 'stairtruck', 'ramp_worker', 'vlj', 'gse_cart', 'gse_tug', 'gse_dolly',
  'radarbottom', 'radartop', 'firestation', 'fuel', 'generator', ...Object.keys(VEH), ...Object.keys(VEH).filter((k) => !SAND_VEH[k]).map((k) => k + '_lod')];
/** jobs for after the hand-over: each (P) => void, P a painter of its own */
const later = [];
const AC_LEN = 39.5;
const FILLET = { apron: 22, runway: 30 };   // pavement fillet radii where links meet taxiway A (m)
const models = {};
const mixers = [], AIR_MOVERS = [];
const movers = []; // per-frame updaters: (t, dt) => void
const airMover = (f) => { movers.push(f); AIR_MOVERS.push(f); };   // (an aircraft's: where it is at any moment t, for nextMoment)
let academy = null, terrain = null;
/** the town's building models (the roadside hotels, and the real models along the camera's path): reflective glass,
 *  duller paint (facade.js); the impostors are photographed from unlit copies, so this doesn't touch them twice */
function finishTownModels() {
  for (const n of TOWN_MODELS) {
    const sc = models[n]?.scene;
    if (!sc) continue;
    mergeByMaterial(sc);
    sc.updateMatrixWorld(true);
    sc.traverse((o) => { if (o.isMesh) { [].concat(o.material).forEach((m) => facadeFinish(m)); calmNormals(o); } });
  }
}
/** A model built of many small pieces (the Sand3D buildings: up to 345 meshes, each its own draw) as one mesh per
 *  material, in the model's own frame. Done once; a model of a few meshes is left as it is. */
function mergeByMaterial(root) {
  if (root.userData.merged) return;
  root.userData.merged = true;
  root.updateMatrixWorld(true);
  const meshes = []; root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  if (meshes.length <= 12) return;
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), groups = new Map();
  for (const m of meshes) {
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const g = floatGeometry(m.geometry).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat).push(g.index ? g.toNonIndexed() : g);
  }
  for (const m of meshes) m.parent.remove(m);
  for (const [mat, geos] of groups) { const mesh = new THREE.Mesh(mergeGeometries(geos), mat); mesh.castShadow = mesh.receiveShadow = true; root.add(mesh); }
}
/** Walls that shade flat. The generated building models (building1-12, the locality block, the hotels) are scanned
 *  shapes: their walls are lumpy, and shaded smooth every lump caught the sun, so up close a plastered wall looked like
 *  crumpled foil. Their normals are drawn most of the way to the nearest of up, down and the four wall directions (the
 *  models stand square to their axes), so a wall is lit as one plane and the photo on it carries the detail; edges at
 *  a slant (a sloped roof) keep their own. The small hand-made ones are shaded flat, face by face (one was shaded
 *  smooth across its corners). Done once per geometry. */
function calmNormals(mesh) {
  const g = mesh.geometry;
  if (!g?.attributes.normal || g.userData.calm) return;
  const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
  if (tris < 5000) {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.computeVertexNormals();
    flat.userData.calm = true;
    if (flat !== g) { mesh.geometry = flat; g.dispose(); }
    return;
  }
  // in the model's own frame (its nodes may turn the mesh), then back
  const toModel = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld), back = toModel.clone().invert();
  const nr = g.attributes.normal, v = new THREE.Vector3(), a = new THREE.Vector3();
  for (let i = 0; i < nr.count; i++) {
    v.fromBufferAttribute(nr, i).applyMatrix3(toModel).normalize();
    const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z), m = Math.max(ax, ay, az);
    const w = THREE.MathUtils.smoothstep(m, 0.6, 0.85) * 0.9;
    if (w <= 0) continue;
    a.set(ax === m ? Math.sign(v.x) : 0, ay === m && ax !== m ? Math.sign(v.y) : 0, az === m && ax !== m && ay !== m ? Math.sign(v.z) : 0);
    v.lerp(a, w).applyMatrix3(back).normalize();
    nr.setXYZ(i, v.x, v.y, v.z);
  }
  nr.needsUpdate = true;
  g.userData.calm = true;
}
/** the town's impostor photographs (impostors/manifest.json, made with ?bake=impostors), loaded with the models */
let IMPOSTORS_P = null;
const IMPOSTORS = () => (IMPOSTORS_P ??= BAKE_IMPOSTORS ? Promise.resolve(null) : fetch('impostors/manifest.json').then((r) => (r.ok ? r.json() : null)).then(async (man) => {
  if (!man) return null;
  const tl = new BitmapTextureLoader(), out = {};
  await Promise.all(Object.entries(man.types).filter(([t]) => TOWN_TYPES.includes(t)).map(async ([t, e]) => {   // (only the types the town is built from)
    const faces = {};
    await Promise.all(Object.entries(e.faces).map(async ([f, file]) => {
      const tx = await tl.loadAsync(`impostors/${file}?v=${man.v}`);
      tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
      faces[f] = tx;
    }));
    out[t] = { size: new THREE.Vector3(...e.size), faces };
  }));
  return out;
}).catch((e) => { console.warn('impostors: photographing them live instead', e); return null; }));
let PATH_PTS = [];   // the scroll camera's path where it runs low (buildShots): the town's real models go along it

let LOAD3D = null, ready3D = null;
// LITE: the 3D loaded behind the film: the school first, all there is to see from reception; then airside's world (the
// airport, its traffic, the city), built behind it a few milliseconds at a time (airsideBehind)
let LITE = false, WORLD_BEHIND = false, BOXES = DEBUG && new URLSearchParams(location.search).has('boxes');   // BOXES: the town as plain boxes (boxcity.js)
const READY3D_P = new Promise((r) => { ready3D = r; });
/** the 3D scene: loaded, built and warmed; with the film it takes over quietly, without the descent of its own */
function load3D() {
  if (LOAD3D) return LOAD3D;
  releaseTextures(); SKY_HELD.splice(0).forEach((f) => f());
  LITE = FILM_LIVE;
  if (!LITE) IMPOSTORS();
  if (DEBUG) (window.__loadLog ||= []).push(`3D LOAD START${LITE ? ' (the school first)' : ''} ${((performance.now() - T0) / 1000).toFixed(1)}s`);
  if (LITE) { LOAD3D = schoolFirst().catch((e) => console.error(e)); LOAD3D.then(airsideBehind); return LOAD3D; }
  return (LOAD3D = loadWorld());
}
/** the school on its own: built where it stands, its window view on (cullOutside: nothing else is drawn from inside) */
async function buildSchool() {
  const a = await buildAcademy({ renderer });
  WIN_BOX.y = a.STOREY * a.FLOORS + 0.8;
  a.group.position.set(L.acad.x, 0.05, L.acad.z); // a step up off the ground plane, so its floors never fight it
  scene.add(a.group);
  LANDMARKS.push(a.group);
  academy = a;
  holdBackInterior();
  if (!REC) loadWindowView();   // (the view through its glass, for when the camera is inside: cullOutside)
}
/** With the film (LITE): the school, all the visitor sees of the 3D (the glass shows the window view), so its rooms open
 *  as soon as the fly-in lands */
async function schoolFirst() {
  buildShots();
  await buildSchool();
  stage(0.5, 'SCHOOL BUILT');
  await warmGPU(academy.group, () => {}, breathe);   // (the film covers the page: bigger slices)
  await loadWindowView();
  camInit = false;
  await warmDraw(null, breathe);
  renderer.shadowMap.needsUpdate = true;
  stage(0.7, 'SCHOOL WARM');
  await warmInterior(true).catch((e) => console.error('interior', e));
  stage(1, 'READY (THE SCHOOL)');
  resReady = true;   // (tuneResolution may supersample from here on)
  READY3D = true; ready3D();
  setTimeout(prefetchSnapshots, 1500);
}
/** Airside's world, loaded while the visitor is at reception or in the rooms: AIR.p is how far it is (0 to 1), AIR.ready
 *  that its door may open. The button by its name says so (airStatus), and pressed too soon, so does a note (airNotReady). */
const AIR = { p: 0, ready: false, failed: false, asked: false };
const airAt = (p) => { if (WORLD_BEHIND && p > AIR.p) { AIR.p = p; airStatus(); } };
let INSIDE_KIDS = null, OUT_KIDS = null;
async function airsideBehind() {
  if ((!academy && !AIR_ALONE) || AIR.p) return;
  if (AIR_ALONE) { LITE = true; airRunning(true); setLook('air'); releaseTextures(); SKY_HELD.splice(0).forEach((f) => f()); }
  INSIDE_KIDS = new Set(scene.children);   // (the school, its window view, the lights)
  WORLD_BEHIND = BOXES = true; airAt(0.01);
  boxFile().catch(() => {});
  try {
    await loadWorld();
    await warmDraw(null, frameYield);
    airAt(0.99);
    for (const f of movers) f(elapsed, 0.016);   // (the traffic set out: until it's run once there's no departure to ride)
    await ridesReady();
    await crowdUp();
    await findStill();
    for (const f of movers) f(elapsed, 0.016);   // (everyone where they are on their rounds)
    worldOut();
    AIR.ready = true; airAt(1);
    stage(1, 'AIRSIDE READY');
    if (AIR_ALONE && activeRoom !== 'C') airRunning(false);
  } catch (e) { console.error('airside', e); AIR.failed = true; airRunning(false); airStatus(); }
}
/** the school from outside, where it isn't built (AIR_ALONE): four white storeys with bands of glass */
function schoolStandIn() {
  const W = 27, D = 24, H = 4.4, wall = new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.9 }), glass = new THREE.MeshStandardMaterial({ color: 0x22344a, roughness: 0.15, metalness: 0.3 }), g = new THREE.Group();
  const box = (w, h, d, y, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.y = y; b.castShadow = b.receiveShadow = true; g.add(b); };
  box(W, H * 4 + 0.9, D, (H * 4 + 0.9) / 2, wall);
  for (let k = 0; k < 4; k++) box(W + 0.12, 2.1, D + 0.12, H * k + 2.3, glass);
  for (const x of [-9, -4.5, 0, 4.5, 9]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, H * 4, D + 0.3), wall); b.position.set(x, H * 2, 0); b.castShadow = true; g.add(b); }
  g.position.set(L.acad.x, 0.05, L.acad.z - 11.3); scene.add(g); LANDMARKS.push(g);
}
/** The big sets that stand still, drawn from here on only where they're in the picture (crowd.js) */
let CROWD = null;
async function crowdUp() {
  const sets = [], ver = new Map();
  scene.traverse((o) => { if (o.isInstancedMesh && !o.frustumCulled && !INSIDE_KIDS.has(o)) { ver.set(o, o.instanceMatrix.version + o.count * 1e6); sets.push(o); } });
  for (const k of [0.5, 1]) { for (const f of movers) f(elapsed + k, 0.5); await frameYield(); }   // (the fleets on the move give themselves away)
  const c = new Crowd();
  for (const o of sets) {
    const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (ver.get(o) !== o.instanceMatrix.version + o.count * 1e6 || tris * o.count < 8000 || o.count < 8) continue;
    o.updateWorldMatrix(true, false); c.add(o); await frameYield();
  }
  CROWD = c;
  if (DEBUG) (window.__loadLog ||= []).push(`  crowd: ${c.sets.length} of ${sets.length} sets, ${c.sets.reduce((n, q) => n + q.n, 0)} things`);
}
/** What stands still outdoors through the whole of the traffic's round has its place worked out once, not every frame */
const NOOP = () => {};
const freeze = (o) => { o.updateMatrixWorld(true); o.updateMatrixWorld = NOOP; }, thaw = (o) => { delete o.updateMatrixWorld; };
let STILL = [], stillAt = 0;
async function findStill() {
  const tops = scene.children.filter((o) => !INSIDE_KIDS.has(o) && !o.userData.inside && !o.isLight), crew = new Set(mixers.map((m) => m.getRoot()));
  const all = [];   // every mesh outdoors: [it, where it was (and whether shown), its top]
  for (const top of tops) if (!crew.has(top)) top.traverse((o) => { if (o.isMesh || !o.children.length) all.push([o, null, top]); });
  const shown = (o) => { for (let q = o; q && q !== scene; q = q.parent) if (!q.visible) return 0; return 1; };
  const at = (t) => { for (const f of movers) f(t, 0.016); CLOUDS?.update(new THREE.Vector3(t, 0, 0)); scene.updateMatrixWorld(true); };
  at(elapsed); for (const a of all) { a[1] = a[0].matrixWorld.elements.slice(); a[1].push(shown(a[0])); }
  const T = TRAFFIC.AIR.T, moved = new Set(), movedTop = new Set(crew);
  for (let k = 1; k <= 30; k++) {
    at(elapsed + (k / 30) * T * 1.03);
    for (const [o, w, top] of all) { if (moved.has(o)) continue; const e = o.matrixWorld.elements; let m = w[16] !== shown(o); for (let i = 0; i < 16 && !m; i++) m = Math.abs(e[i] - w[i]) > 1e-4; if (m) { moved.add(o); movedTop.add(top); } }
    await frameYield();
  }
  at(elapsed);
  const n = await joinStill(all.filter(([o]) => !moved.has(o)).map(([o]) => o));
  STILL.push(...tops.filter((o) => !movedTop.has(o))); for (const o of STILL) freeze(o);
  if (DEBUG) (window.__loadLog ||= []).push(`  still: ${STILL.length} of ${tops.length} things outdoors; ${n}`);
}
/** Small pieces that never move, of one material, near each other (the terminal's frames, the footbridge, kerbs, signs): one
 *  mesh, one draw. The pieces stay, hidden (the labels under the pointer still find them) */
async function joinStill(meshes) {
  const sets = new Map(), plain = THREE.Material.prototype.onBeforeCompile;
  for (const o of meshes) {
    const g = o.geometry, m = o.material;
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length || !o.visible || !m || Array.isArray(m) || m.transparent || m.onBeforeCompile !== plain || o.renderOrder || g.morphAttributes?.position || g.groups.length > 1) continue;
    const n = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3; if (!n || n > 3000 || o.matrixWorld.determinant() <= 0 || g.drawRange.count !== Infinity) continue;
    const e = o.matrixWorld.elements, key = [m.uuid, o.castShadow || !!o.userData.smallCaster, o.receiveShadow, Object.entries(g.attributes).map(([k, a]) => k + a.itemSize).sort().join(), Math.floor(e[12] / 300), Math.floor(e[14] / 300)].join('|');
    if (!sets.has(key)) sets.set(key, []); sets.get(key).push(o);
  }
  let joined = 0, into = 0, t = performance.now();
  for (const l of sets.values()) {
    if (l.length < 3) continue;
    const gs = l.map((o) => { const g = floatGeometry(o.geometry).applyMatrix4(o.matrixWorld); g.clearGroups(); return g.index ? g.toNonIndexed() : g; }), g = mergeGeometries(gs, false);
    if (!g) continue;
    const m = new THREE.Mesh(g, l[0].material); m.castShadow = l.some((o) => o.castShadow || o.userData.smallCaster); m.receiveShadow = l[0].receiveShadow; m.name = 'joined'; m.matrixAutoUpdate = false;
    for (const o of l) o.visible = false;
    scene.add(m); STILL.push(m); joined += l.length; into++;
    if (performance.now() - t > 8) { await frameYield(); t = performance.now(); }
  }
  return `${joined} pieces joined into ${into}`;
}
/** (each frame a few of the still things looked over: one that has moved after all is kept up to date from then on) */
function watchStill() {
  for (let k = Math.min(24, STILL.length); k > 0; k--) {
    const o = STILL[stillAt++ % STILL.length]; let off = false;
    if (o.name === 'joined') continue;
    o.traverse((q) => { if (off || !q.matrixAutoUpdate) return; const e = q.matrix.elements, p = q.position; off = Math.abs(p.x - e[12]) + Math.abs(p.y - e[13]) + Math.abs(p.z - e[14]) > 1e-3 || Math.abs((1 - 2 * (q.quaternion.y ** 2 + q.quaternion.z ** 2)) * q.scale.x - e[0]) > 1e-3; });
    if (off) { thaw(o); STILL.splice(STILL.indexOf(o), 1); }
  }
}
/** Out on the airfield the school is only its outside: what's in it isn't drawn or kept up to date, and nor is the
 *  building while it's out of the picture (never its lights: their number is part of every shader) */
let schoolOff = false, SHELL = null, shellOn = true;
function schoolAway(off) {
  if (off === schoolOff || !academy) return;
  schoolOff = off;
  for (const o of INSIDE_KIDS) if (!o.isLight && o !== sun.target && o !== camera && o.children.length) (off ? freeze : thaw)(o);
  if (!off) shellSeen(true);
}
function shellSeen(on) {
  if (on === shellOn) return;
  SHELL ??= academy.group.children.filter((o) => { let l = !!o.userData.dynamic; o.traverse((q) => { if (q.isLight || q.userData.dynamic) l = true; }); return !l && o.visible; });
  shellOn = on; for (const o of SHELL) o.visible = on;
}
const _fr = new THREE.Frustum(), _frM = new THREE.Matrix4(), SCHOOL_BALL = new THREE.Sphere(new THREE.Vector3(L.acad.x, 6, L.acad.z - 10), 34);
/** Indoors the world outside isn't in the scene at all (thousands of things, each looked at every frame, none of them
 *  seen: the glass shows the window view); it goes back in as the visitor walks out to airside */
function worldOut() {
  if (!INSIDE_KIDS || OUT_KIDS) return;
  const inn = (o) => INSIDE_KIDS.has(o) || o.userData.inside;
  OUT_KIDS = scene.children.filter((o) => !inn(o)); scene.children = scene.children.filter(inn);
}
function worldIn() { if (OUT_KIDS) { scene.children.push(...OUT_KIDS); OUT_KIDS = null; } }
/** the airport, the town, the country round them */
function loadWorld() {
  let got = 0;
  return (Promise.all(NAMES.map((n) => gltfLoader.loadAsync(`models/${n}.glb`).then((g) => capTextures(g, TEX_MAX(n))).then((g) => { models[n] = g; airAt(0.01 + 0.09 * ++got / NAMES.length); })))
  .then(finishTownModels)
  .then(() => stage(0.45, 'MODELS LOADED'))
  .then(build)
  .then(async () => {
    // the airport's and the town's shaders start compiling now, on the driver's own threads (parallel shader compile),
    // while the main thread builds the school; the warm-up below then finds most of them done
    await stage(0.8, 'BUILT');
    const early = compileSliced();
    await stage(0.82, 'COMPILE STARTED');
    // the school is built during the descent (it starts nearly 3 km up, too high to see it arrive): see behind()
    if (AIR_ALONE) schoolStandIn(); else if (!academy) DESCENT.push(buildSchool);
    if (!WORLD_BEHIND) buildShots();
    // the town's buildings nearest the scroll's camera path, where it runs low, are drawn as their real models (fixed
    // once: nothing swaps as the camera moves)
    const cleared = BOXES ? 0 : TOWN_CITY?.clearPath(posCurve.getSpacedPoints(900));   // (and nothing stands in its way)
    flushTrees();   // (the trees planted on the lots it left: city.js clearPath)
    if (WORLD_BEHIND) {   // (airside sees the city from the airfield and from above: its photographed blocks all through)
      await early; airAt(0.5);
      await warmGPU(scene, (u) => airAt(0.5 + 0.1 * u), frameYield);
      await behind(); airAt(0.7);
      await runLater();
      return;
    }
    PATH_PTS = posCurve.getSpacedPoints(400).filter((pt) => pt.y < 160);
    const n = BOXES ? 0 : TOWN_CITY?.fixReal(PATH_PTS);
    if (DEBUG) console.info('camera path: cleared', cleared, 'buildings; real models along it:', n);
    await stage(0.9, 'TEXTURES');
    await early;
    await warmGPU(scene, undefined, breathe);
    await stage(0.96, 'GPU WARM');
    // the school, the grass and rocks, the far villages: built now, behind the loading screen (a second or two more),
    // so the camera's descent has the main thread to itself and runs smooth (built during it, it stuttered)
    await behind();
    await stage(0.99, 'BEHIND');
    // (recording: everything, the rest of the models included, is in place before the first frame is filmed)
    if (REC) { await warmInterior().catch((e) => console.error('interior', e)); await runLater().catch((e) => console.error('later', e)); }
    if (FILM_LIVE) {
      await quietHandOver();
      await DESCENT_DONE;
      stage(1, 'READY (FILM)');
      // (the school's interior first: it's what the 3D is for now; the rest of the town after)
      await warmInterior().catch((e) => console.error('interior', e));
      READY3D = true; ready3D();
      runLater().catch((e) => console.error('later', e));
    } else {
      await handOver();
      await DESCENT_DONE;
      stage(1, 'HANDED OVER');
      READY3D = true; ready3D();
      if (REC?.rooms) recordRooms().catch((e) => { console.error(e); document.title = 'REC FAILED ' + e; });
      if (!REC) {
        warmInterior().catch((e) => console.error('interior', e));
        runLater().catch((e) => console.error('later', e));
      }
      deepLink();
    }
    setTimeout(prefetchSnapshots, 1500);
  })
  .catch((e) => { if (WORLD_BEHIND) throw e; console.error(e); streets?.progress(1); }));
}
// a room's own URL (#founder, #team, #dgca-classes, #self-study, #airside) goes straight there
// (the address the visitor came with, once: a room they've since opened themselves puts its own there)
let cameTo = location.hash;
function deepLink() {
  const deep = Object.entries(SLUG).find(([, v]) => '#' + v === cameTo)?.[0]; cameTo = '';
  if (deep) setTimeout(() => { if (mode === 'walk') goTo(deep); }, 600);
}
if (FILM_WANTED) {
  FILM = createFilm({ after: canvas, small: FILM_SHAPE.small, portrait: FILM_SHAPE.portrait, onProgress: (f) => streets?.progress(f) });
  filmHandOver().then(() => {
    deepLink();
    // the 3D behind the film, once its descent is over (the school only: LITE); a light device with
    // the visits filmed: none at all
    if (NO3D) CLIPS.ready.then((ok) => { if (!ok) load3D(); });
    else setTimeout(() => flyGate().then(load3D), 1200);   // (its steps are long ones: not while the way in is scrolled)
  }).catch((e) => {
    console.warn('film: the live scene instead', e);
    FILM?.remove(); FILM = null; FILM_LIVE = false;
    load3D();
  });
} else load3D();

// ---- if the browser takes the GPU away (memory pressure, a driver reset) and doesn't give it back, reload once
// rather than sit on a blank page
// The first loss reloads at full quality (a driver reset or the machine waking from sleep looks the same); losing it
// again in the same visit means memory really is running out: from then on the site loads light on this device
// (tier.js) and reloads light. (Back with the context, the textures whose pixels were let go of (releaseUploaded)
// couldn't be uploaded again, so a restored context reloads too.)
let glLost = false;
renderer.domElement.addEventListener('webglcontextlost', () => {
  glLost = true;
  if (AIR_ALONE) airGiveUp();   // (a phone the live airside was too much for: its films from now on)
  // reloads so far this visit: none → reload at full quality; one, at full quality → mark light and reload light;
  // otherwise stop (no reload loop)
  const n = Number(sessionStorage.getItem('as360-gl-reload') || 0), next = n === 0 ? 1 : n === 1 && !LOW_MEM ? 2 : 0;
  if (next === 2) markLowMemory();
  setTimeout(() => {
    if (!next || !renderer.getContext().isContextLost()) return;
    sessionStorage.setItem('as360-gl-reload', String(next));
    location.reload();
  }, 4000);
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  console.info('WebGL context restored');
  if (!sessionStorage.getItem('as360-gl-reload')) { sessionStorage.setItem('as360-gl-reload', '1'); location.reload(); }
});
// Every texture's pixels, once on the GPU, let go of in the page's own memory (gpu.js releaseUploaded): after the
// load, after the school's interior is up, and then now and then for whatever came since (the rooms, the traffic).
// (only once both the airport and the school are built: while things are still being placed, their textures change)
let releasedTex = 0, builtParts = 0;
const releaseNow = () => { if (glLost) return; try { releasedTex += releaseUploaded(renderer, scene, Object.values(WIN_MATS ?? {}).flatMap((m) => [m.g, m.f])); } catch (e) { console.warn('release', e); } };
const partBuilt = () => { if (++builtParts === 2) { releaseNow(); setInterval(releaseNow, 15000); } };
addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('as360-gl-reload'), 120000));

// ---- the GPU's share of the load, done gently: nothing is drawn while the loading screen covers the page (drawing the
// scene as it was being built made the GPU compile and upload in long bursts, and the loading screen stuttered with
// them); at the end the textures go up a few per frame and the shaders compile in parallel, off the main thread
let sceneHidden = true;
/** what a texture costs the GPU to take: its pixels (a compressed one, already mip-mapped, about a quarter) */
function texCost(t) {
  const img = t.image ?? t.source?.data, w = img?.width ?? t.mipmaps?.[0]?.width ?? 0, h = img?.height ?? t.mipmaps?.[0]?.height ?? 0;
  return t.isCompressedTexture ? w * h / 4 : w * h;
}

async function warmGPU(root = scene, onStep = (u) => streets?.progress(0.9 + 0.08 * u), yieldFn = breathe) {
  const texs = new Set();
  root.traverse((o) => {
    for (const m of [].concat(o.material ?? [])) for (const v of Object.values(m)) if (v?.isTexture && !v.isRenderTargetTexture && !DEFERRED_TEX.has(v)) texs.add(v);
  });
  const list = [...texs], tt = performance.now();
  for (let i = 0; i < list.length;) {
    const t0 = performance.now();
    // (a slice is limited by time on this thread and by size: an upload is quick here but the GPU's copy isn't, and
    // a few big ones queued at once stalled the street map, which draws through the same GPU process)
    let px = 0;
    while (i < list.length && px < 1.6e6 && performance.now() - t0 < (yieldFn === breathe ? 40 : 6)) px += texCost(list[i]), renderer.initTexture(list[i++]);
    onStep(i / list.length);
    await yieldFn();
  }
  const tc = performance.now();
  await compileSliced(root);
  if (DEBUG && root === scene) (window.__loadLog ||= []).push(`  warm: ${list.length} textures in ${((tc - tt) / 1000).toFixed(1)}s, compile ${((performance.now() - tc) / 1000).toFixed(1)}s, ${renderer.info.programs.length} programs`);
  onStep(1);
}

/** how big a model's maps need be: what the camera passes close keeps its file's 2K (the terminal, the tower, the
 *  stand equipment, the bus and the cars on the forecourt road: their one map covers the whole vehicle, and at 1K the
 *  lettering and grilles went soft up close); the town's buildings (seen close only as the few nearest, and photographed
 *  for their impostors at 512) and the far equipment 1K; people and containers half that. (A light device: half of
 *  each, tier.js texCap) */
const TEX_MAX = (n) => /^(terminal2|atc|pushback|pickup|stairtruck|cateringtruck|bus|vehicle\d)$/.test(n) ? 2048
  : /^(ramp_worker|container\d?)$|_lod$/.test(n) ? 512 : 1024;

/** Everything not in the opening view, after the hand-over: the deferred models load (their maps capped), then each
 *  job builds off-screen, its textures go up a few per frame and its shaders compile in parallel, and only then is it
 *  put in the scene, so the page never stalls on it. */
async function runLater() {
  const t0 = performance.now(), step = (s) => { if (DEBUG) window.__later = s; };
  step('loading');
  let got = 0;
  const names = BOXES ? LATER_NAMES.filter((n) => !TOWN_MODELS.includes(n)) : LATER_NAMES;
  await Promise.all(names.map((n) => gltfLoader.loadAsync(`models/${n}.glb`).then((g) => capTextures(g, TEX_MAX(n))).then((g) => { models[n] = g; step(`loaded ${++got}/${names.length}`); airAt(0.7 + 0.1 * got / names.length); })));
  for (const n of [...Object.keys(VEH), 'bus', 'stairtruck', 'cateringtruck', 'fueltruck', 'forklift']) { upgradeVehicleMaterials([n]); if (WORLD_BEHIND) await frameYield(); }
  finishSandVehicles();
  // first, the town's buildings along the camera's path become their real models (now the models are here)
  if (!BOXES) { finishTownModels(); later.unshift(() => { if (TOWN_CITY?.attachReal(models)) TOWN_CITY.fixReal(PATH_PTS); }); }
  const P2 = createPainter(scene, MAX_ANISO);
  for (const [ji, job] of later.entries()) {
    step(`job ${ji + 1}/${later.length}`); airAt(0.8 + 0.12 * ji / later.length);
    const n0 = scene.children.length;
    job(P2);
    const fresh = scene.children.slice(n0), hold = new THREE.Group();
    for (const o of fresh) hold.add(o);                  // (out of the scene while it warms up)
    await warmGPU(hold, () => {}, frameYield);
    for (const o of fresh) scene.add(o);
    await frameYield();
  }
  step('done');
  resReady = true;   // (tuneResolution may supersample from here on)
  partBuilt();
  const n0 = scene.children.length;
  P2.flush();
  if (DEBUG) console.log(`[load] the rest in ${((performance.now() - t0) / 1000).toFixed(1)} s after the hand-over (${later.length} jobs, ${scene.children.length - n0} paint meshes)`);
}

// ---- a flock across the opening view now and then: from one side of the frame to the other, 200-260 m out
let nextBirds = 6;
function flyBirds() {
  const p = new THREE.Vector3(...SHOTS.overview.p), f = new THREE.Vector3(...SHOTS.overview.t).sub(p).normalize();
  const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), s = Math.random() < 0.5 ? 1 : -1;
  const a = p.clone().addScaledVector(f, 210).addScaledVector(r, -260 * s).add(new THREE.Vector3(0, -38, 0));
  const b = p.clone().addScaledVector(f, 250).addScaledVector(r, 260 * s).add(new THREE.Vector3(0, -22, 0));
  BIRDS.fly(a, b, elapsed, 17);
}

// ---- what's built last, behind the loading screen (the school, the far villages and trees, the airfield's grass): each
// job builds out of the scene, its textures go up and its shaders compile a little at a time, then it's put in
const DESCENT = [];
let DESCENT_DONE = Promise.resolve();
/** The scene's shaders, compiled a few objects at a time: one compileAsync over the whole scene spent seconds
 *  creating every program before it returned, and the street map stalled with it. Each object's compile starts here
 *  (only new materials cost anything), a breath every few milliseconds; the GPU finishes them in parallel. */
async function compileSliced(root = scene) {
  // (one object per material and kind of geometry: the others share its program, and each compile call walks the whole
  // scene for its lights, so thousands of them took longer than the shaders themselves)
  const items = [], jobs = [], cam = WORLD_BEHIND ? OUT_CAM : camera, t0 = performance.now(), n0 = renderer.info.programs.length;
  root.traverseVisible((o) => {
    if (!o.material) return;
    const g = o.geometry?.attributes, sig = `${o.type}${o.isInstancedMesh ? 'i' : ''}${o.instanceColor ? 'c' : ''}${o.isSkinnedMesh ? 's' : ''}${o.morphTargetInfluences?.length ?? ''}|${g?.color?.itemSize ?? ''}${g?.tangent ? 't' : ''}`;
    let fresh = false;
    for (const m of [].concat(o.material)) { let k = COMPILED.get(m); if (!k) COMPILED.set(m, k = new Set()); if (!k.has(sig + m.version)) { k.add(sig + m.version); fresh = true; } }
    if (fresh) items.push(o);
  });
  let t = performance.now();
  for (const o of items) {
    jobs.push(renderer.compileAsync(o, cam, scene).catch(() => {}));
    if (performance.now() - t > 12) { await frameYield(); t = performance.now(); }
  }
  const t1 = performance.now();
  await Promise.all(jobs);
  if (DEBUG && items.length > 20) (window.__loadLog ||= []).push(`  compile: ${items.length} kinds, +${renderer.info.programs.length - n0} programs (${renderer.info.programs.length}), started in ${((t1 - t0) / 1000).toFixed(1)}s, done in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
const COMPILED = new WeakMap(), OUT_CAM = new THREE.PerspectiveCamera(42, 1.6, 0.3, 9000);   // (OUT_CAM: sees what's outdoors, lights too)

/** The scene's first real draw, paid in slices. Compiling the shaders isn't all of it: on Windows the browser's
 *  Direct3D layer finishes each shader on the first draw that uses it (and again for the shadow pass), which made the
 *  hand-over's first frame a stall of several seconds. So the scene is drawn once beforehand, a few objects at a
 *  time, into a single pixel (the canvas is still covered by the street map), with a breath between batches. */
const RENDERABLE = (o) => o.isMesh || o.isPoints || o.isLine || o.isSprite;
/** Draw just these objects, once, into a single pixel (everything else visible is hidden meanwhile), then put it all
 *  back as it was. Synchronous, so after the hand-over it runs right after a real frame, in the same task. */
function drawAlone(batch) {
  const others = [];
  scene.traverseVisible((o) => { if (RENDERABLE(o)) others.push(o); });
  for (const o of others) o.visible = false;
  const lifted = [];
  const keep = batch.map((o) => {
    for (let p = o.parent; p && p !== scene; p = p.parent) if (!p.visible) { p.visible = true; lifted.push(p); }
    const k = [o.visible, o.frustumCulled]; o.visible = true; o.frustumCulled = false; return k;
  });
  renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
  renderer.shadowMap.needsUpdate = true;                  // (the shadow pass has its own first draws)
  const t = performance.now(), mask = camera.layers.mask;
  camera.layers.mask = 1 | 2;                             // (the outside too while the camera is indoors: cullOutside)
  try { renderer.render(scene, camera); } finally {
    camera.layers.mask = mask;
    renderer.setScissorTest(false);
    batch.forEach((o, i) => { o.visible = keep[i][0]; o.frustumCulled = keep[i][1]; });
    for (const p of lifted) p.visible = false;
    for (const o of others) o.visible = true;
    renderer.shadowMap.needsUpdate = true;                // (the shadow map now holds only the batch: redrawn next frame)
  }
  return performance.now() - t;
}

/** Draw these objects (default: everything visible), batch by batch, each batch sized to stay short; `wait` between */
async function warmDraw(items = null, wait = frameYield) {
  if (!items) { items = []; scene.traverseVisible((o) => { if (RENDERABLE(o)) items.push(o); }); }
  // (behind reception: first one thing of each material, two at a time, as it's the new shaders that take long; then the rest)
  let first = 0;
  if (WORLD_BEHIND) { const seen = new Set(), a = [], b = []; for (const o of items) { const k = `${[].concat(o.material).map((m) => m?.uuid)}|${o.type}${!!o.isInstancedMesh}${!!o.isSkinnedMesh}${o.castShadow}`; if (seen.has(k)) b.push(o); else { seen.add(k); a.push(o); } } items = [...a, ...b]; first = a.length; }
  const t0 = performance.now(); let n = first ? 2 : 8, worst = 0, batches = 0;
  for (let i = 0; i < items.length;) {
    const batch = items.slice(i, i + n); i += batch.length;
    const dt = drawAlone(batch); batches++;
    if (dt > worst) { worst = dt; if (DEBUG) window.__worstBatch = batch.map((o) => `${o.name || o.type}<${o.parent?.name || ''}:${o.material?.name || o.material?.type}`).slice(0, 12); }
    n = i < first ? (dt < 12 ? Math.min(n * 2, 8) : 2) : dt < 25 ? Math.min(Math.max(8, n * 2), 512) : dt > 90 ? Math.max(2, n >> 1) : n;
    await wait();
  }
  if (DEBUG) (window.__loadLog ||= []).push(`  warm draw: ${items.length} objects, ${batches} batches in ${((performance.now() - t0) / 1000).toFixed(1)}s, longest ${worst | 0}ms`);
}

// ---- small things (cars, people, tugs, forklifts) cast no shadow while the camera is high: from up there a car's
// shadow is a few of the shadow map's texels, and drawing them all (tens of thousands of triangles each) into it
// doubled their cost. Only which objects enter the shadow pass changes, so no shader is rebuilt.
let SMALL = [], smallCount = -1, smallOn = true;
const _sph = new THREE.Sphere(), _box = new THREE.Box3();
function smallShadows(on) {
  if (scene.children.length !== smallCount && !OUT_KIDS && (AIR.ready || !WORLD_BEHIND)) {            // (the list is redone when things are added)
    smallCount = scene.children.length; SMALL = [];
    // (judged by the whole model a mesh belongs to, the node just under its top-level group, so a big building's small
    // parts keep theirs; a top-level instanced fleet by one of its cars: its geometry, not its own sphere, which spans
    // the fleet)
    const size = new Map();
    scene.traverse((o) => {
      // (and any refracting glass that came in some other way than capTextures, which flattens it: see gpu.js)
      for (const m of [].concat(o.material ?? [])) if (m.transmission > 0) { m.transmission = 0; m.transparent = false; m.opacity = 1; m.depthWrite = true; m.metalness = Math.max(m.metalness, 0.3); m.needsUpdate = true; }   // (solid glass: gpu.js)
      if (!o.isMesh || !(o.castShadow || o.userData.smallCaster)) return;
      let root = o, depth = 0;
      for (let n = o; n && n !== scene; n = n.parent) depth++;
      if (depth >= 3) { root = o; for (let k = 0; k < depth - 2; k++) root = root.parent; }
      let r = size.get(root);
      if (r === undefined) {
        if (root === o) { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); r = _sph.copy(g.boundingSphere).applyMatrix4(o.matrixWorld).radius; }
        else r = _box.setFromObject(root).getBoundingSphere(_sph).radius;
        size.set(root, r);
      }
      if (r < 7) { o.userData.smallCaster = true; SMALL.push(o); }
    });
    for (const o of SMALL) o.castShadow = smallOn;
  }
  if (on === smallOn) return;
  smallOn = on;
  for (const o of SMALL) o.castShadow = on;
  renderer.shadowMap.needsUpdate = true;
}

// ---- the school's interior (furniture, people, its posters and screens: most of the school's 200 MB of textures) is
// kept out of the load: hidden while the camera is far from it, its textures held back from the warm-up, then after
// the hand-over its shaders, textures and first draws go up one small piece per frame, right after the frame is drawn
const DEFERRED_TEX = new Set();
const AFTER_FRAME = [];                                   // (one runs after each drawn frame: see frame())
const nextDrawn = () => new Promise((r) => AFTER_FRAME.push(r));
function acadInterior() {
  return ACAD_INTERIOR ??= (() => { const out = []; academy.group.traverse((o) => { if (o.userData.dynamic && !o.parent?.userData.dynamic) out.push(o); }); return out; })();
}
function holdBackInterior() {
  const inner = acadInterior(), innerNodes = new Set();
  for (const r of inner) r.traverse((o) => innerNodes.add(o));
  const innerTex = new Set(), outerTex = new Set();
  academy.group.traverse((o) => {
    const into = innerNodes.has(o) ? innerTex : outerTex;
    for (const m of [].concat(o.material ?? [])) for (const v of Object.values(m)) if (v?.isTexture && !v.isRenderTargetTexture) into.add(v);
  });
  for (const t of innerTex) if (!outerTex.has(t)) DEFERRED_TEX.add(t);
  for (const r of inner) { r.userData.wasVisible = r.visible; r.visible = false; }
  interiorHidden = true;
}
// (fast: nothing else to wait for, the film covering the page (the school loaded first): the shaders all at once, the
// textures and first draws in slices of a few tens of milliseconds rather than one a frame)
async function warmInterior(fast = false) {
  if (!academy) { partBuilt(); return; }
  const t0 = performance.now(), roots = acadInterior();
  const shown = (r, f) => { const v = r.visible; r.visible = true; try { return f(); } finally { r.visible = v; } };
  // its shaders (most are the exterior's already), one part at a time
  const jobs = [];
  for (const r of roots) { if (!fast) await nextDrawn(); jobs.push(shown(r, () => renderer.compileAsync(r, camera, scene)).catch(() => {})); }
  await Promise.all(jobs);
  // its textures, one a frame
  let ts = performance.now();
  for (const t of DEFERRED_TEX) {
    if (!fast) await nextDrawn();
    renderer.initTexture(t);
    if (fast && performance.now() - ts > 30) { await breathe(); ts = performance.now(); }
  }
  DEFERRED_TEX.clear();
  // its first draws, in short batches
  const items = [];
  for (const r of roots) shown(r, () => r.traverseVisible((o) => { if (RENDERABLE(o)) items.push(o); }));
  await warmDraw(items, fast ? breathe : nextDrawn);
  // the furniture lit by its own room (academy.js captureProbes): a cube photograph of each baked room
  try { const n = await academy.captureProbes?.(scene, roots, nextDrawn); if (DEBUG) console.info('room probes:', n); } catch (e) { console.warn('room probes', e); }
  // (lit by them, the furniture's shaders are new ones: compiled and first drawn now too, or they stalled the first
  // frame at reception for a second)
  await Promise.all(roots.map((r) => shown(r, () => renderer.compileAsync(r, camera, scene)).catch(() => {})));
  await warmDraw(items, fast ? breathe : nextDrawn);
  partBuilt();
  if (DEBUG) (window.__loadLog ||= []).push(`  interior warm ${((performance.now() - t0) / 1000).toFixed(1)}s after the hand-over (${roots.length} parts, ${items.length} objects)`);
}

async function behind() {
  for (const job of DESCENT.splice(0)) {
    const n0 = scene.children.length;
    await job(WORLD_BEHIND ? frameYield : undefined);
    const fresh = scene.children.slice(n0), hold = new THREE.Group();
    for (const o of fresh) hold.add(o);
    await warmGPU(hold, () => {}, frameYield);
    for (const o of fresh) scene.add(o);
    await frameYield();
    if (DEBUG) (window.__loadLog ||= []).push(`  descent job done ${((performance.now() - T0) / 1000).toFixed(1)}s`);
  }
}

// ---- the opening overlay: what this is and a cue to scroll, filmed in as the camera settles; it fades as you scroll
const introEl = document.getElementById('intro');
let introShown = false;
function playIntro() {
  if (introShown || !introEl) return;
  introShown = true;
  introEl.classList.add('is-on');
  const title = introEl.querySelector('.intro__title');
  // the title's words, each in its own span (the accent keeps its italic)
  const walk = (node) => {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const part of ch.textContent.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); continue; }
          const w = document.createElement('span'); w.className = 'w'; w.textContent = part; frag.appendChild(w);
        }
        ch.replaceWith(frag);
      } else if (ch.nodeType === 1) walk(ch);
    }
  };
  walk(title);
  const words = [...title.querySelectorAll('.w')];
  if (REDUCED) { gsap.set([introEl.querySelector('.intro__eyebrow'), ...words, introEl.querySelector('.intro__lede'), introEl.querySelector('.intro__cue')], { opacity: 1 }); return; }
  gsap.timeline()
    .fromTo(introEl.querySelector('.intro__eyebrow'), { opacity: 0, letterSpacing: '0.5em' }, { opacity: 1, letterSpacing: '0.24em', duration: 1.1, ease: 'expo.out' }, 0)
    .fromTo(words, { opacity: 0, yPercent: 40, skewX: -8, filter: 'blur(8px)' }, { opacity: 1, yPercent: 0, skewX: 0, filter: 'blur(0px)', duration: 1.0, ease: 'expo.out', stagger: 0.07 }, 0.15)
    .fromTo(introEl.querySelector('.intro__lede'), { opacity: 0, y: 14, filter: 'blur(6px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.8, ease: 'expo.out' }, 0.75)
    .fromTo(introEl.querySelector('.intro__cue'), { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: 0.8, ease: 'expo.out' }, 1.1);
}

// ---- the hand-over from the loading screen to the film (film.js): the descent's clip under the street map, the map's
// ground fading and its lines dissolving onto the filmed streets exactly as onto the 3D ones (handOver)
async function filmHandOver() {
  const loader = document.getElementById('loader'), cv = document.getElementById('streets');
  const man = await FILM.ready;                              // (and the page's own setup, the scroll's, is done by then)
  lenis.stop(); window.scrollTo(0, 0);
  if (DEBUG) (window.__loadLog ||= []).push(`FILM READY take ${man.take} ${man.shape} ${((performance.now() - T0) / 1000).toFixed(1)}s`);
  if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
  if (streets) {
    const tilt = getComputedStyle(cv).transform;
    cv.style.animation = 'none';
    const flat = tilt && tilt !== 'none' && cv.animate ? cv.animate([{ transform: tilt }, { transform: 'none' }], { duration: 1100, easing: 'ease-in-out', fill: 'forwards' }).finished : null;
    await Promise.all([streets.finish(), flat]);
  }
  FILM_LIVE = true;
  loader.classList.add('is-handing');
  const playing = await FILM.playDescent();
  // (the way in follows the scroll; the cue can be pressed too, and scrolls it all the way)
  const cue = introEl?.querySelector('.intro__cue');
  if (cue) {
    cue.removeAttribute('aria-hidden');
    cue.innerHTML = '<button type="button" class="intro__go" id="flyIn"><span>Scroll to fly in</span><span class="intro__go-arrow" aria-hidden="true"></span></button>';
    cue.querySelector('button').addEventListener('click', flyIn);
  }
  const done = () => { streets?.stop(); loader.classList.add('is-done'); };
  const open = () => { playIntro(); flyMoved = performance.now(); if (!ARRIVED && mode === 'walk') lenis.start(); };   // (and the scroll with it)
  if (!playing || !streets) { done(); open(); return; }
  const st = { f: 1 }, tl = gsap.timeline();
  tl.to(st, { f: 0, duration: 2.0, ease: 'sine.inOut', onUpdate: () => streets.setFade(st.f) }, 0)
    .to(cv, { opacity: 0, duration: 2.3, ease: 'sine.inOut' }, 1.5)
    .call(open, null, 6.3)
    .call(done, null, man.descent);
  await tl;
}
/** the fly-in without scrolling it yourself (the cue pressed, or a room picked from Explore): the page scrolls down it at
 *  the film's own pace, from wherever it is */
function flyIn() {
  if (ARRIVED || !FILM_LIVE || mode !== 'walk') return;
  lenis.start();
  lenis.scrollTo(document.documentElement.scrollHeight - innerHeight, { duration: REDUCED ? 0.4 : Math.max(0.6, FLY_DUR * (1 - scrollP())), easing: (t) => t, lock: true });
}
/** how far down the way in the page is scrolled, 0 to 1 */
const scrollP = () => clamp01(window.scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight));
/** with the film: the 3D's first full frame paid behind it (no descent of its own: it's met at reception) */
async function quietHandOver() {
  LAMPS?.setOn(1);
  camInit = false;
  await warmDraw();
  renderer.compile(scene, camera);
  renderer.shadowMap.needsUpdate = true;
}

// ---- the hand-over from the loading screen to the 3D city
const intro = { pos: new THREE.Vector3(), look: new THREE.Vector3(), q: new THREE.Quaternion() };
const _bank = new THREE.Quaternion(), _zAxis = new THREE.Vector3(0, 0, 1);
/** The camera waits straight above the loading screen's centre, at the height where the ground shows at exactly the
 *  screen's scale, so the drawn streets lie on the real streets below. The dark ground fades out from under them,
 *  they dissolve onto the 3D ones, and the camera eases down into the opening shot, all overlapping, nothing abrupt. */
async function handOver() {
  const loader = document.getElementById('loader'), cv = document.getElementById('streets');
  if (!streets) { sceneHidden = false; mode = 'walk'; loader.classList.add('is-done'); playIntro(); return; }
  lenis.stop(); window.scrollTo(0, 0);
  // everything that costs time is done first, while the street map is still drawing: the pose the descent starts
  // from, the first full frame (geometry uploads, shadow maps), the clouds, the bloom's first use; then the map's
  // closing flourish, and the moment it's done the transition starts (it used to sit finished while these ran)
  if (REC) fitCanvas();
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  // (recording: the height for a frame of the recorded size, as streets.scale would give for a window that size)
  const Hc = REC ? REC.h * INTRO_VIEW.range / (Math.max(REC.w, REC.h) * tanV) : innerHeight / (2 * streets.scale * tanV);
  const [cx, cz] = INTRO_VIEW.centre;
  intro.pos.set(cx, Hc, cz); intro.look.set(cx, 0, cz - 0.01);
  const fog0 = { near: scene.fog.near, far: scene.fog.far };
  scene.fog.near = 4e4; scene.fog.far = 8e4;                 // (no haze from up there: the streets must read)
  // the camera's way down: a curve that leaves along the view (straight down, a dive) and arrives along the opening
  // shot's own view, so it never changes direction abruptly; the view turns with it, by slerp, not by a moving target
  const p0 = intro.pos.clone(), p1 = new THREE.Vector3(...SHOTS.overview.p), l1 = new THREE.Vector3(...SHOTS.overview.t);
  const dir1 = l1.clone().sub(p1).normalize(), span = p0.distanceTo(p1);
  const c1 = p0.clone().add(new THREE.Vector3(0, -0.42 * (p0.y - p1.y), 0));
  const c2 = p1.clone().addScaledVector(dir1, -0.38 * span);
  // (the arrival swings in from one side a little, like a turn onto final; the camera banks into it and levels out)
  const side = new THREE.Vector3().crossVectors(dir1, new THREE.Vector3(0, 1, 0)).normalize();
  c2.addScaledVector(side, -0.16 * span);
  const path = new THREE.CubicBezierCurve3(p0, c1, c2, p1);
  // cloud wisps the camera passes through on the way down (and far ones round the horizon)
  const wisps = [];
  for (let u = 0.2; u < 0.95; u += 0.025) { const v = path.getPoint(u); if (v.y > 450 && v.y < 1300) wisps.push(v); }
  CLOUDS = buildClouds(scene, wisps.filter((_, i) => i % 3 === 0).slice(0, 5)
    .map((v, i) => [v.x + (i % 2 ? 1 : -1) * 75, v.y - 15, v.z + (i % 2 ? -1 : 1) * 55]));
  LAMPS?.setOn(0);
  await warmDraw();
  const _p0 = renderer.info.programs.length, _t0 = performance.now();
  renderer.compile(scene, camera);   // (the clouds' shader now, not on the descent's first frame)
  const _t1 = performance.now(), _p1 = renderer.info.programs.length;
  camera.position.copy(intro.pos); camera.lookAt(intro.look); renderer.shadowMap.needsUpdate = true;
  BLOOM.render(0.42);
  if (DEBUG) { renderer.getContext().finish(); (window.__loadLog ||= []).push(`  hand-over compile ${(_t1 - _t0) | 0}ms (${_p0}->${_p1} programs), first frame ${(performance.now() - _t1) | 0}ms (${renderer.info.programs.length} programs, ${renderer.info.render.calls} calls)`); const _c = {}; for (const p of renderer.info.programs.slice(_p1)) { const k = p.name + (p.cacheKey.includes('isShadow') ? '' : '') ; _c[k] = (_c[k] || 0) + 1; } window.__newProgs = renderer.info.programs.map((p, i) => (i >= _p1 ? "NEW " : "OLD ") + p.name + " | " + p.cacheKey); (window.__loadLog ||= []).push('  first-frame programs: ' + JSON.stringify(_c)); }                                        // (the first frame, through the bloom it starts with)
  await stage(1, 'FIRST FRAME');
  // (loaded in a background tab: wait until it's looked at, so the hand-over is seen, not missed)
  if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
  // the load is done: remember how long it took (the next visit's street map paces itself to it), close the map
  if (!LOAD_WAS_HIDDEN) try { localStorage.setItem('as360-load-ms', String(Math.round(performance.now()))); } catch (e) { /* private mode */ }
  // the map's tilt flattens out as its last streets come in, so it lies exactly over the 3D view for the hand-over
  const tilt = getComputedStyle(cv).transform;
  cv.style.animation = 'none';
  const flat = tilt && tilt !== 'none' && cv.animate ? cv.animate([{ transform: tilt }, { transform: 'none' }], { duration: 1100, easing: 'ease-in-out', fill: 'forwards' }).finished : null;
  await Promise.all([streets.finish(), flat]);
  await stage(1, 'STREETS DONE');
  mode = 'intro'; camInit = false; sceneHidden = false;
  loader.classList.add('is-handing');
  const m = new THREE.Matrix4(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), q = intro.q, fwd = new THREE.Vector3();
  q0.setFromRotationMatrix(m.lookAt(p0, intro.look, camera.up));
  q1.setFromRotationMatrix(m.lookAt(p1, l1, camera.up));
  q.copy(q0);
  const st = { f: 1 }, tv = { u: 0 };
  // the traffic, moved on (unseen, under the map) so an airliner rolls and lifts off across the view ~3 s after the
  // camera arrives
  if (TRAFFIC.AIR?.takeoffIn) elapsed = Math.max(elapsed, TRAFFIC.AIR.takeoffIn(elapsed, 10.3));
  const tl = gsap.timeline();
  // (the camera holds still until the lines are mostly gone: while they're bright they lie exactly on their roads;
  // moving, it slid the 3D out from under them)
  tl.to(st, { f: 0, duration: 2.0, ease: 'sine.inOut', onUpdate: () => streets.setFade(st.f) }, 0)      // the ground goes
    .to(cv, { opacity: 0, duration: 2.3, ease: 'sine.inOut' }, 1.5)                                       // the lines dissolve
    .to(LAMPS ? { u: 0 } : {}, LAMPS ? { u: 1, duration: 2.6, ease: 'none', onUpdate() { LAMPS.setOn(this.targets()[0].u); } } : { duration: 0 }, 1.2)  // the street lamps strike, street by street
    .to(tv, { u: 1, duration: 5.2, ease: 'power2.inOut', onUpdate: () => {                              // the camera comes down
      path.getPoint(tv.u, intro.pos);
      // the view stays on the map a little longer, then turns to the horizon; the camera takes this rotation as it is
      // (frame()), roll and all, so the map turns gently as it tilts instead of snapping to a heading
      const v = THREE.MathUtils.smootherstep(tv.u, 0.08, 0.92);
      q.slerpQuaternions(q0, q1, v);
      // a gentle bank as it swings in (up to about 7 degrees), level again as it settles
      q.multiply(_bank.setFromAxisAngle(_zAxis, -0.12 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(tv.u, 0.25, 1)) * (1 - tv.u * 0.2)));
      fwd.set(0, 0, -1).applyQuaternion(q);
      intro.look.copy(intro.pos).addScaledVector(fwd, 200);
      const f = tv.u * tv.u;
      scene.fog.near = THREE.MathUtils.lerp(4e4, fog0.near, f); scene.fog.far = THREE.MathUtils.lerp(8e4, fog0.far, f);
    } }, 2.3);
  tl.call(playIntro, null, 6.3);   // (the overlay comes in as the camera settles)
  if (REC && !REC.rooms) { renderer.setAnimationLoop(null); tl.pause(0); recordTake(tl); }   // (the recorder steps it, frame by frame)
  await tl;
  scene.fog.near = fog0.near; scene.fog.far = fog0.far;
  intro.look.copy(l1);
  streets.stop(); loader.classList.add('is-done'); mode = 'walk'; lenis.start();
}

async function build() {
  const M = (n) => models[n].scene;
  const P = createPainter(scene, MAX_ANISO);
  upgradeVehicleMaterials(['pushback']);

  // ground: grass everywhere, drier grass on the airfield
  surface(40000, 40000, 0, 0, MAT.grass, -6, 6);          // far ground, below the terrain's deepest dips

  if (TERMINAL_NEW) LANDMARKS.push(buildNewTerminal({ scene, AIR_FACE, maxAniso: MAX_ANISO, movers, traffic: TRAFFIC, standGse: STAND_GSE, acLen: AC_LEN }).body);
  else LANDMARKS.push(place(fit(M('terminal2'), 'x', L.term.len), 0, 0));

  await stage(0.5, 'AIRFIELD');
  buildPavements();
  runwayMarkings(P);
  approachLights(P);
  taxiwayMarkings(P);

  // ---- terminal stands: three 737s nose-in, with ground handling
  const standsX = [-55, 0, 55];
  standsX.forEach((sx, i) => {
    const noseZ = AIR_FACE - 14;
    standMarkings(P, sx, AIR_FACE, `${21 + i}`, { walkway: i !== 1 });
    // the aircraft are placed by the air traffic (any of these stands may push back next); its ground equipment is
    // registered so it can clear away when that happens. The aircraft's left (L1 door side) is +X.
    const gse = STAND_GSE[sx] = [];
    gse.push(place(fit(M('pushback'), 'y', 2.6), sx, noseZ + 4.5, 0));
    later.push(() => {
      // (with the new terminal's jet bridges on the front doors, the stairs go to the rear door)
      if (i !== 1) gse.push(place(fit(M('stairtruck'), 'y', 4.6), sx + 4.6, TERMINAL_NEW ? noseZ - 31 : noseZ - 7, -0.35));
      if (i === 1) gse.push(place(fit(M('cateringtruck'), 'y', 4.2), sx - 5.5, noseZ - AC_LEN + 7, 0.2));   // (stand 21's and 23's come and go)
    });
  });
  // remote stands east of the terminal: passengers board by stairs at both doors
  [105, 160].forEach((sx, i) => {
    standMarkings(P, sx, AIR_FACE, `R${i + 1}`);
    if (i === 1) {   // (the second remote stand: an aircraft parked overnight, being cleaned and catered)
      const noseZ = AIR_FACE - 14;
      livery(place(fit(M('b738'), 'x', AC_LEN, Math.PI / 2), sx, noseZ - AC_LEN / 2, -Math.PI / 2), 3);
      turnKit(sx, noseZ, 5);
      later.push(() => {
        place(fit(M('stairtruck'), 'y', 4.6), sx + 4.6, noseZ - 7, -0.35);
        rampCrew(M, [[sx + 6.5, noseZ - 12, 1.2], [sx - 7, noseZ - 4, 2.4]]);
        kitCarts(sx, noseZ, 5);
      });
    }
    if (i === 0) {
      const noseZ = AIR_FACE - 14;
      livery(place(fit(M('b738'), 'x', AC_LEN, Math.PI / 2), sx, noseZ - AC_LEN / 2, -Math.PI / 2), 1);
      turnKit(sx, noseZ, 3);
      later.push(() => {
        place(fit(M('stairtruck'), 'y', 4.6), sx + 4.6, noseZ - 7, -0.35);
        place(fit(M('stairtruck'), 'y', 4.6), sx + 4.6, noseZ - 33, -0.35);
        rampCrew(M, [[sx + 7, noseZ - 10, 1.6], [sx - 6, noseZ - 20, -1]]);
        kitCarts(sx, noseZ, 3);
      });
    }
  });
  later.push(() => apronBuses(M));
  // docking guidance above every stand (contact stands on the terminal face, remote stands on poles)
  for (const [sx, i] of [[-55, 21], [0, 22], [55, 23]]) VGDS[i] = vgds(sx, AIR_FACE + 0.6);
  for (const [sx, i] of [[105, 'R1'], [160, 'R2']]) VGDS[i] = vgds(sx, AIR_FACE - 1.5, { pole: true });
  VGDS[21].show('B738', 'STOP'); VGDS[22].show('B738', 'STOP'); VGDS.R1.show('B738', 'STOP'); VGDS.R2.show('B738', 'STOP');
  // equipment parked in the GSE boxes beside the noses
  for (const sx of standsX) {
    place(fit(M('pushback'), 'y', 2.6), sx + 10.6, AIR_FACE - 7, 0);
  }
  // a turnaround's kit round each parked aircraft (cones, chocks, a ground power unit, belt loaders at both holds with
  // baggage carts beside them, and the crew working them): clears away with the stand's other equipment at pushback
  standsX.forEach((sx, i) => STAND_GSE[sx].push(turnKit(sx, AIR_FACE - 14, i)));
  later.push(() => standsX.forEach((sx, i) => {
    const n = AIR_FACE - 14, crew = rampCrew(M, [[sx - 8.2, n - 11.5, Math.PI / 2 + 0.4], [sx - 13.5, n - 27, -0.3 + i]]);
    STAND_GSE[sx].push(...crew, kitCarts(sx, n, i));
  }));
  apronMasts();
  await stage(0.56, 'TRAFFIC');
  const air = airTraffic(M);
  cargoTraffic(M, air);
  later.push(() => cargoRamp(M));
  later.push(() => apronActivity(M));
  later.push(() => rampCrew(M, [[-62, AIR_FACE - 19.2, 2.6], [-48, AIR_FACE - 40, 0.5], [6, AIR_FACE - 20, 3.2], [-4, AIR_FACE - 33, -1.4], [48, AIR_FACE - 19.2, 2.4], [62, AIR_FACE - 45, 1.2]]));
  later.push(() => trainerCircuit(M, air));
  later.push(() => schoolTrainers(M));
  later.push(() => hangarTraffic(M));

  // ---- control tower, cargo terminal, maintenance hangars, VOR
  LANDMARKS.push(place(fit(M('atc'), 'y', L.tower.h), L.tower.x, L.tower.z, -Math.PI / 2 + 0.3));
  buildCargo(M, P);
  buildMRO(M, P);
  place(fit(M('vor'), 'x', 30), L.vor.x, L.vor.z, 0);
  P.fill('white', P.arcPts(L.vor.x, L.vor.z, 34, 0, Math.PI * 2, 40)); // the gravel pad around the counterpoise
  buildAcademyRamp(P);
  later.push((P2) => buildServices(M, P2));
  buildFence();
  perimeterRoad(P);
  serviceRoad(M, P);
  // the terminal apron's shared markings: taxilane and the vehicle corridor behind the stands
  // the taxilane runs unbroken from the hangars to the remote stands, ending on the fillets into H1 and R2
  P.line('yellow', [L.mro.xs[0] - 18, L.apron.lane], [160 + 18, L.apron.lane], 0.3);
  vehicleCorridor(P, L.apron.x0, L.apron.x1, AIR_FACE - 66);
  apronEdges(P);

  // ---- landside
  await stage(0.62, 'ROADS');
  buildLandside(M, P);
  schoolGrounds(M);
  // the real streets east of Delhi IGI (OpenStreetMap, see tools/osm_to_city.py), for the city south of the airport
  if (!BOXES) CITY_MAP = await MAP_PROMISE;
  if (BOXES) { const buf = await boxFile(); await stage(0.68, 'CITY'); airAt(0.15); await inSlices(buildBoxCity(buf)); }
  else { IMPOSTOR_SET = await IMPOSTORS(); await stage(0.68, 'CITY'); await inSlices(buildCity(M, P)); }
  // the country beyond the city, out to the haze: fields, villages, satellite towns, trees (outskirts.js)
  // dusk: the town's street lamps, in the order the loading screen draws its streets (they switch on in the hand-over)
  // (the real streets switch on in the loading screen's order; the town's generated streets are scattered through it)
  // (the street lamps come on in the order the loading screen drew their streets: the same set, the same order)
  airAt(0.42); await frameYield();
  const net = streetNet(), lampStreets = orderStreets(net);
  if (DEBUG) fetch(CITY_BIG ? 'data/streets_3d_big.json' : 'data/streets_3d.json').then((r) => r.json()).then((f) => {
    if (JSON.stringify(f.lines) !== JSON.stringify(net.lines)) console.warn('loading map: data/streets_3d.json is out of date with the 3D streets (' + f.lines.length + ' lines saved, ' + net.lines.length + ' laid): save __dbg.streetNet() into it');
    else console.info('loading map: matches the 3D streets,', net.lines.length, 'lines');
  }).catch(() => console.warn('loading map: data/streets_3d.json missing'));
  LAMPS = buildLamps({ scene, streets: lampStreets, ok: (x, z) => z > L.road.z + 18 || z < L.rwy.z - 340 || Math.abs(x) > 1900 });
  LAMPS.setOn(1);
  BIRDS = buildBirds(scene);
  await stage(0.72, 'OUTSKIRTS');
  buildOutskirts({ scene, grassMat: MAT.grass, area, city: TOWN_BOUNDS, defer: (fn) => DESCENT.push(fn) });   // (its villages and trees: during the descent)
  await stage(0.76, 'TERRAIN');

  P.flush();
  // the rolling ground of the airfield, flat under everything built (see terrain.js / TERRAIN_CONFIG)
  terrain = await createTerrain({ scene, texLoader, gltfLoader, maxAniso: MAX_ANISO, exclusions: footprints(), active: L.active,
    mow: { box: [L.active.x0, L.active.x1, L.active.z0, -12], stripZ: L.rwy.z, stripHalf: 75 }, addTree: (x, z) => tree(x, z, false),
    defer: (fn) => DESCENT.push(fn), afterScatter: () => flushTrees() });   // (its grass and rocks: during the descent)
  if (new URLSearchParams(location.search).has('gui')) terrainGUI(terrain, scene);
  await stage(0.78, 'TERRAIN BUILT');
  flushTrees();
  trafficBookkeeping();   // last: measures everyone's speed after they have all moved
}
/** Everything that must stay flat: pavements, roads and building plots (rects x0..x1, z0..z1, in metres). Edit or
 *  add to these (or TERRAIN_CONFIG) to change where the ground may roll. */
function footprints() {
  const r = (x0, x1, z0, z1) => ({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1) });
  const tw = L.twy, rw = L.rwy, ap = L.apron, S = L.services, rz = L.road.z;
  return [
    r(rw.x0 - 60, rw.x1 + 60, rw.z - 75, rw.z + 75),                       // runway and its graded strip
    r(rw.x1, rw.x1 + 930, rw.z - 22, rw.z + 22), r(rw.x0 - 930, rw.x0, rw.z - 22, rw.z + 22),   // approach lights, both ends
    r(tw.x0 - 10, tw.x1 + 10, tw.z - 22, tw.z + 22),                       // taxiway A with its fillets
    ...L.rwyLinks.map(([, x]) => r(x - 30, x + 30, rw.z, tw.z)),
    ...[140, L.cargo.link[1], L.mro.link[1], L.acad.ramp.link[1], S.fire.x].map((x) => r(x - 30, x + 30, tw.z, ap.z0)),
    r(ap.x0, ap.x1, AIR_FACE + 6, ap.z0),                                   // terminal apron
    r(-L.term.len / 2 - 70, L.term.len / 2 + 70, AIR_FACE, rz),            // terminal, forecourt, the loop
    r(L.cargo.apron[0], L.cargo.apron[1], ap.z0, AIR_FACE),
    r(L.cargo.x - L.cargo.len / 2 - 12, L.cargo.x + L.cargo.len / 2 + 12, AIR_FACE, rz),
    r(L.mro.apron[0], L.mro.apron[1], ap.z0, L.mro.doorZ + 50),
    r(L.acad.ramp.x0, L.acad.ramp.x1, L.acad.ramp.z0, L.acad.ramp.z1),
    r(L.acad.x - 70, L.acad.x + 20, L.acad.back - 2, rz),                    // the school, forecourt, car park
    r(-126, -90, L.acad.back - 2, rz), r(-480, -90, 47, rz - 10), r(-550, -232, 6, 50),   // its park, the footpath, the small buildings
    r(-2600, 2600, rz - 14, rz + 14),                                       // main road
    r(L.park.x0 - 8, L.park.x1 + 8, rz, L.park.z1 + 8), r(-40, 10, rz, L.park.z0),
    ...L.access.map((a) => r(a.x - 10, a.x + 10, rz, rz + 1400)),
    r(L.tower.x - 28, L.tower.x + 28, L.tower.z - 28, L.tower.z + 28),
    r(S.fire.x - 42, S.fire.x + 42, S.fire.z - 14, S.fire.z + 14), r(S.fuel.x - 36, S.fuel.x + 36, S.fuel.z - 36, S.fuel.z + 36),
    r(S.gen.x - 20, S.gen.x + 20, S.gen.z - 20, S.gen.z + 20), r(S.radar.x - 18, S.radar.x + 18, S.radar.z - 18, S.radar.z + 18),
    r(L.vor.x - 36, L.vor.x + 36, L.vor.z - 36, L.vor.z + 36),
    r(-1850, 1850, L.fenceZ - 2, L.fenceZ + 2),                              // the fence line
    r(-1850, 1850, SERVICE_Z - 6, L.fenceZ),                                 // the airside service road
    r(84, 112, AIR_FACE - 6, SERVICE_Z), r(352, 386, AIR_FACE - 8, SERVICE_Z), r(552, 584, AIR_FACE - 8, SERVICE_Z),
    r(YARD.x0 - 4, YARD.x1 + 4, YARD.z0 - 2, rz - 12),                         // the container yard
    ...perimeter(9).slice(1).map((p2, i) => { const q2 = perimeter(9)[i]; return r(Math.min(p2[0], q2[0]) - 6, Math.max(p2[0], q2[0]) + 6, Math.min(p2[1], q2[1]) - 6, Math.max(p2[1], q2[1]) + 6); }), // the perimeter road
  ];
}

// ---------------------------------------------------------------- pavements
function buildPavements() {
  const ap = L.apron, tw = L.twy, rw = L.rwy;
  // the west aprons as one continuous slab: hangar apron, the school's ramp and the terminal apron, corners rounded
  const m = L.mro, r = L.acad.ramp;
  pavement(roundCorners([[m.apron[0], ap.z0], [m.apron[0], m.doorZ + 4], [r.x0, m.doorZ + 4], [r.x0, r.z0], [r.x1, r.z0],
    [r.x1, AIR_FACE + 6], [ap.x1, AIR_FACE + 6], [ap.x1, ap.z0]], 16), MAT.apron, 0.03, APRON_TILE);
  const c = L.cargo.apron;
  pavement(roundCorners([[c[0], AIR_FACE + 4], [c[1], AIR_FACE + 4], [c[1], ap.z0], [c[0], ap.z0]], 16), MAT.apron, 0.03, APRON_TILE);
  const S = L.services;
  pavement(roundCorners([[S.fire.x - 40, S.fire.z - 12], [S.fire.x + 40, S.fire.z - 12], [S.fire.x + 40, tw.z + tw.w / 2 + 2], [S.fire.x - 40, tw.z + tw.w / 2 + 2]], 10), MAT.apron, 0.03, APRON_TILE);
  // taxiway A with rounded ends: each end turns into its runway link (A1, A5) on a smooth curve, no stub
  pavement(roundCorners([[tw.x0, tw.z - tw.w / 2], [tw.x1, tw.z - tw.w / 2], [tw.x1, tw.z + tw.w / 2], [tw.x0, tw.z + tw.w / 2]], tw.w / 2, 12), MAT.taxi, 0.035, 12);
  area(rw.x0, rw.x1, rw.z - rw.w / 2, rw.z + rw.w / 2, MAT.runway, 0.04, 14);
  for (const s of [-1, 1]) surface(rw.x1 - rw.x0, 7.5, 0, rw.z + s * (rw.w / 2 + 3.75), MAT.taxi, 0.035, 14); // shoulders
  // links: apron -> taxiway A (B1, B2), taxiway A -> runway (A1..A5), with corner fillets
  // links, each one piece with curved fillets where it meets the apron and the taxiway (and the runway)
  for (const x of [140, L.cargo.link[1], L.mro.link[1], L.acad.ramp.link[1]]) pavement(linkOutline(x, ap.z0, tw.z + tw.w / 2, tw.w, FILLET.apron), MAT.apron, 0.03, APRON_TILE);
  // (A1 and A5 carry on from the taxiway's own rounded ends: no fillet on their outer sides there)
  for (const [, x] of L.rwyLinks) pavement(linkOutline(x, tw.z - tw.w / 2, rw.z + rw.w / 2 + 7.5, tw.w, FILLET.runway, x === tw.x0 + tw.w / 2 ? -1 : x === tw.x1 - tw.w / 2 ? 1 : 0), MAT.taxi, 0.036, 12);
  // stand stains, under each parked aircraft
  for (const sx of [-55, 0, 55]) surface(30, 60, sx, AIR_FACE - 36, MAT.apronStain, 0.05, 0);
  // tyre rubber in both touchdown zones
  const gum = new THREE.MeshBasicMaterial({ map: gumTex, transparent: true, opacity: 0.55, depthWrite: false, color: 0x222222 });
  for (const x of [rw.x1 - 450, rw.x0 + 450]) surface(600, 22, x, rw.z, gum, 0.06, 0);
}

// ---------------------------------------------------------------- runway
function runwayMarkings(P) {
  const { z, w, x0, x1 } = L.rwy;
  P.line('white', [x0 + 10, z - w / 2 + 1.2], [x1 - 10, z - w / 2 + 1.2], 0.9);      // edge lines
  P.line('white', [x0 + 10, z + w / 2 - 1.2], [x1 - 10, z + w / 2 - 1.2], 0.9);
  for (let x = x0 + 140; x < x1 - 140; x += 50) P.line('white', [x, z], [x + 30, z], 0.9); // centreline: 30 m stripe, 20 m gap
  for (const [end, dir] of [[x0, 1], [x1, -1]]) {
    const thr = end + dir * 12;
    for (let k = 0; k < 8; k++) {                                        // threshold "piano keys", 4 each side
      const off = (k < 4 ? -1 : 1) * (3.5 + (k % 4) * 3.6);
      P.rect('white', thr + dir * 15, z + off, 30, 1.8);
    }
    P.rect('white', thr, z, 1.8, w - 4);                                 // threshold bar
    designator(P, dir === 1 ? '09' : '27', thr + dir * 52, z, dir);
    P.rect('white', thr + dir * (300 + 22), z - 9.5, 45, 9);             // aiming point
    P.rect('white', thr + dir * (300 + 22), z + 9.5, 45, 9);
    for (const [d0, n] of [[150, 3], [450, 2], [600, 2], [750, 1], [900, 1]]) // touchdown zone
      for (let k = 0; k < n; k++) for (const s of [-1, 1]) P.rect('white', thr + dir * (d0 + 11), z + s * (6 + k * 3), 22, 1.8);
  }
}
/** runway number painted for an aircraft approaching along `dir` (+1 eastbound, -1 westbound) */
function designator(P, text, x, z, dir) {
  P.decal((g, w, h) => {
    g.fillStyle = '#f0f0ea'; g.font = `bold ${h * 0.82}px Arial Narrow, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h * 0.54);
  }, x, z, 18, 18, dir === 1 ? -Math.PI / 2 : Math.PI / 2);
}
/** Lighting for runway 09/27, after ALSF-II / ICAO CAT II practice, at both ends: 900 m of centreline barrettes on
 *  posts rising with the ground, a crossbar at 300 m, red side-row barrettes over the last 270 m, sequenced flashers
 *  (the "rabbit") running toward the threshold twice a second, green threshold lights and wing bars, a PAPI on the
 *  left of each touchdown zone, white edge lights and in-pavement centreline lights along the runway. */
function approachLights(P) {
  const { z, x0, x1, w } = L.rwy;
  const post = [], white = [], red = [], green = [], papiBox = [], papiW = [], papiR = [], edge = [];
  const bar = (list, x, zc, len, h) => list.push(new THREE.BoxGeometry(0.45, 0.32, len).translate(x, h + 0.16, zc));
  const flashers = [];
  for (const [thr, out] of [[x1 - 12, 1], [x0 + 12, -1]]) {          // 27 at the east end (lights extend +x), 09 at the west
    for (let k = 1; k <= 30; k++) {
      const x = thr + out * k * 30, h = 0.4 + k * 0.22;
      post.push(new THREE.BoxGeometry(0.22, h, 0.22).translate(x, h / 2, z));
      bar(white, x, z, 4.2, h);
      if (k === 10) { bar(white, x, z, 30, h); for (let sz = -14; sz <= 14; sz += 4) post.push(new THREE.BoxGeometry(0.18, h, 0.18).translate(x, h / 2, z + sz)); }
      if (k <= 9) for (const s2 of [-1, 1]) { bar(red, x, z + s2 * 6, 1.6, h); post.push(new THREE.BoxGeometry(0.16, h, 0.16).translate(x, h / 2, z + s2 * 6)); }
      if (k >= 10) flashers.push({ end: out, k, p: new THREE.Vector3(x, h + 0.5, z) });
    }
    // threshold: green lights across the runway, elevated wing bars either side
    for (let sz = -w / 2 + 1.5; sz <= w / 2 - 1.5; sz += 3) P.light('green', thr, z + sz);
    for (const s2 of [-1, 1]) for (let k = 0; k < 6; k++) green.push(new THREE.BoxGeometry(0.4, 0.3, 0.4).translate(thr, 0.15, z + s2 * (w / 2 + 2 + k * 1.5)));
    // PAPI 300 m in, on the left as the aircraft lands (for 27, heading -x, that's +z): two white, two red = on the slope
    const px = thr - out * 300, pz = z - out * (w / 2 + 15);
    for (let i = 0; i < 4; i++) {
      const bz = pz - out * i * 9;
      papiBox.push(new THREE.BoxGeometry(0.9, 0.7, 1.2).translate(px, 0.55, bz));
      (i < 2 ? papiR : papiW).push(new THREE.BoxGeometry(0.06, 0.4, 0.9).translate(px + out * 0.47, 0.6, bz));
    }
  }
  // edge lights every 60 m, centreline lights every 30 m
  for (let x = x0 + 12; x <= x1 - 12; x += 60) for (const s2 of [-1, 1]) edge.push(new THREE.CylinderGeometry(0.07, 0.09, 0.4, 6).translate(x, 0.2, z + s2 * (w / 2 + 1.5)));
  for (let x = x0 + 40; x <= x1 - 40; x += 30) P.light('white', x, z + 0.5);
  const add = (geos, mat, cast = true) => { if (!geos.length) return; const m = new THREE.Mesh(mergeGeometries(geos), mat); m.castShadow = cast; scene.add(m); };
  const glow = (c, k = 2) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k });
  add(post, new THREE.MeshStandardMaterial({ color: 0xd98b2b, roughness: 0.7 }));
  add(white, glow(0xfff4d8, 1.6)); add(red, glow(0xff3020, 1.6)); add(green, glow(0x2bd46a, 1.4));
  add(papiBox, new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 }));
  add(papiW, glow(0xffffff, 3), false); add(papiR, glow(0xff2a1a, 3), false);
  add(edge, glow(0xfff1cf, 1.6));
  // the rabbit: one bright flash per end running in toward the threshold, twice a second
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const halo = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xeaf2ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  for (const end of [1, -1]) {
    const list = flashers.filter((f) => f.end === end).sort((a, b) => b.k - a.k);  // far to near
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), flashMat));
    const sp = new THREE.Sprite(halo); sp.scale.set(14, 14, 1); g.add(sp);
    scene.add(g);
    movers.push((t) => { const i = Math.floor((t * 2 * list.length) % list.length); g.position.copy(list[i].p); g.visible = ((t * 2 * list.length) % 1) < 0.5; });
  }
}
let _glowTex = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (_glowTex = new THREE.CanvasTexture(c));
}

// ---------------------------------------------------------------- taxiways
/** Taxiway A and its links: yellow centrelines with fillets at every junction, double-yellow edges broken at the
 *  junctions, runway holding positions (two solid + two dashed lines, red stop bar, painted and board signs),
 *  intermediate holding positions where the apron links join A, green centreline studs. */
function taxiwayMarkings(P) {
  const tw = L.twy, rw = L.rwy, R = 32, half = tw.w / 2;
  const studs = (pts, every = 15) => { let acc = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc += d; if (acc >= every) { acc = 0; P.light('green', ...pts[i]); } } };
  const cl = (a, b) => { P.line('yellow', a, b, 0.3); const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 15)); studs(Array.from({ length: n + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]), 14); };
  const arc = (cx, cz, a0, a1) => { const pts = P.arcPts(cx, cz, R, a0, a1, 14); P.poly('yellow', pts, 0.3); studs(pts, 7); };

  // taxiway A centreline
  const ends = [L.rwyLinks[0][1], L.rwyLinks.at(-1)[1]];      // A1 and A5: the taxiway turns into these
  cl([ends[0] + R, tw.z], [ends[1] - R, tw.z]);   // from fillet to fillet: no stub past the turns at the ends
  // every junction on A: links heading north to the runway (A1..A5) and south to the aprons
  const north = L.rwyLinks.map(([, x]) => x);
  // links south to the aprons, each with the taxilane it joins
  const southLinks = [[140, L.apron.lane], [L.cargo.link[1], L.apron.lane], [L.mro.link[1], L.apron.lane], [L.acad.ramp.link[1], L.acad.ramp.z0 - 100]];
  const south = southLinks.map(([x]) => x);
  const gaps = [];
  for (const x of north) {
    cl([x, tw.z - R], [x, rw.z + R]);
    if (x !== ends[0]) arc(x - R, tw.z - R, Math.PI / 2, 0);                            // fillets off A (not past the ends)
    if (x !== ends[1]) arc(x + R, tw.z - R, Math.PI / 2, Math.PI);
    arc(x + R, rw.z + R, Math.PI, Math.PI * 1.5); arc(x - R, rw.z + R, 0, -Math.PI / 2); // lead-on to the runway, both ways
    gaps.push([x, -1]);
    holdingPosition(P, x);
  }
  for (const [x, lane] of southLinks) {
    const r2 = 20;
    cl([x, tw.z + R], [x, lane - r2]);
    P.poly('yellow', P.arcPts(x + r2, lane - r2, r2, Math.PI, Math.PI / 2, 10), 0.3);  // onto the taxilane, east
    P.poly('yellow', P.arcPts(x - r2, lane - r2, r2, 0, Math.PI / 2, 10), 0.3);        // and west
    arc(x - R, tw.z + R, -Math.PI / 2, 0); arc(x + R, tw.z + R, -Math.PI / 2, -Math.PI);
    gaps.push([x, 1]);
    // intermediate holding position where the link meets the apron: a single dashed yellow line
    P.dashed('yellow', [x - half, L.apron.z0 - 4], [x + half, L.apron.z0 - 4], 0.3, 1, 1);
  }
  // double-yellow edge lines along A: they leave the taxiway round each junction on the same curve as the pavement
  // fillet (FILLET.runway / FILLET.apron) and run on up the link, so the edges are one continuous, rounded line
  const bez = (a, c, b, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]; });
  const Fof = (side) => (side < 0 ? FILLET.runway : FILLET.apron);
  for (const side of [-1, 1]) {
    const zEdge = tw.z + side * (half - 0.6), F = Fof(side);
    const breaks = gaps.filter(([, s]) => s === side).map(([x]) => x).sort((a, b) => a - b);
    let x = side > 0 ? ends[0] : tw.x0 + 2;
    for (const bx of [...breaks, tw.x1 + 1e4]) {
      const e = Math.min(bx - half - F, side > 0 ? ends[1] : tw.x1 - 2);
      if (e > x) for (const o of [0, 0.45]) P.line('yellow', [x, zEdge - side * o], [e, zEdge - side * o], 0.15);
      x = bx + half + F;
    }
  }
  /** an edge line running up a link from z0 to the far pavement (the runway shoulder or the apron), then curving out
   *  on that end's fillet (as linkOutline cuts it) to lie along the far pavement's edge, where the apron edge lines
   *  (apronEdges) carry on: so every edge is one continuous line */
  function flareUp(xe, z0, sx, o, kind, x) {
    const F = FILLET[kind], zf = kind === 'runway' ? rw.z + rw.w / 2 + 7.5 : L.apron.z0, dz = Math.sign(zf - z0);
    const za = zf + dz * (0.6 + o);
    P.line('yellow', [xe, z0], [xe, zf - dz * F], 0.15);
    P.poly('yellow', bez([xe, zf - dz * F], [xe, za], [x + sx * (half + F), za]), 0.15);
  }
  for (const [x, side] of gaps) {
    const zEdge = tw.z + side * (half - 0.6), F = Fof(side);
    for (const sx of [-1, 1]) for (const o of [0, 0.45]) {
      if ((x === ends[0] && sx < 0) || (x === ends[1] && sx > 0)) continue;                    // the outer side of an end: below
      const xe = x + sx * (half - 0.6 - o), ze = zEdge - side * o;
      P.poly('yellow', bez([x + sx * (half + F), ze], [xe, ze], [xe, ze + side * F]), 0.15);   // round the corner
      flareUp(xe, ze + side * F, sx, o, side < 0 ? 'runway' : 'apron', x);                   // up the link, out round its far fillet
    }
  }
  // at each end of A the far edge swings round on the taxiway's own curve and runs up the outer side of the link
  for (const [ex, sx] of [[ends[0], -1], [ends[1], 1]]) for (const o of [0, 0.45]) {
    const zS = tw.z + half - 0.6 - o, xe = ex + sx * (half - 0.6 - o);
    P.poly('yellow', bez([ex, zS], [xe, zS], [xe, tw.z]), 0.15);
    flareUp(xe, tw.z, sx, o, 'runway', ex);
  }
  // blue edge lights on both sides of A every 45 m, kept clear of the junctions (their fillets reach R past the link)
  {
    const geos = [], clear = half + R + 6;
    for (let x = ends[0] + clear; x <= ends[1] - clear; x += 45) for (const side of [-1, 1]) {
      const near = (side < 0 ? north : south).some((lx) => Math.abs(x - lx) < clear);
      if (!near) geos.push(new THREE.CylinderGeometry(0.06, 0.08, 0.35, 6).translate(x, 0.18, tw.z + side * (half + 1.2)));
    }
    if (geos.length) {
      const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0x3d6bff, emissive: 0x2e5cff, emissiveIntensity: 1.4, roughness: 0.4 }));
      m.userData.duskGlow = 1.4; scene.add(m);
    }
  }
  // direction and location signs on A before each runway link (for traffic in both directions)
  L.rwyLinks.forEach(([name, x]) => {
    for (const dir of [1, -1]) {
      const b = signBoard([{ txt: 'A', fg: '#f2c21b', bg: '#151515', border: '#f2c21b' }, { txt: dir > 0 ? `${name} ↖` : `↗ ${name}`, fg: '#151515', bg: '#f2c21b' }], { maxAniso: MAX_ANISO });
      place(b, x - dir * 60, tw.z + half + 8, dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  });
}
/** Runway holding position on a link at x: pattern A (two solid lines on the taxiway side, two dashed on the
 *  runway side), a red stop bar of in-pavement lights, painted mandatory and location signs, and sign boards. */
function holdingPosition(P, x) {
  const z = L.hold, half = L.twy.w / 2, name = L.rwyLinks.find(([, v]) => v === x)[0];
  for (const o of [1.35, 0.75]) P.line('yellow', [x - half, z + o], [x + half, z + o], 0.3);
  for (const o of [0.15, -0.45]) P.dashed('yellow', [x - half, z + o], [x + half, z + o], 0.3, 1, 1);
  for (let k = -half + 1.5; k <= half - 1.5; k += 3) P.light('red', x + k, z + 2.6);
  // painted signs before the line, either side of the centreline: red "09-27" and the location
  const red = (g, w, h) => { g.fillStyle = '#c0262a'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f4f0'; g.font = `700 ${h * 0.62}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('09-27', w / 2, h * 0.55); };
  for (const s of [-1, 1]) P.decal(red, x + s * 4.2, z + 9, 7, 3);
  P.decal(P.textBox(name, '#f2c21b', '#151515'), x, z + 15, 4, 2.2);
  // boards: location + mandatory, both sides of the link, facing traffic heading for the runway
  for (const s of [-1, 1]) {
    const panels = [{ txt: name, fg: '#f2c21b', bg: '#151515', border: '#f2c21b' }, { txt: '09-27', fg: '#ffffff', bg: '#c0262a' }];
    place(signBoard(s < 0 ? panels : panels.slice().reverse(), { maxAniso: MAX_ANISO }), x + s * (half + 6), z + 1);
  }
}

// ---------------------------------------------------------------- stands (after the ICAO apron-marking references)
/** One nose-in stand at x = sx against a building face at `face` (aircraft nose toward +Z):
 *  red equipment restraint line (a "house": a narrow box round the nose, flaring out past the wingtips, straight
 *  back to the vehicle corridor), red hatched no-parking area, white GSE parking boxes, tie-down points, the yellow
 *  lead-in line from the taxilane, stop bars by type with their labels, and the stand number. */
function standMarkings(P, sx, face, num, { walkway = false, laneZ = L.apron.lane } = {}) {
  const top = face - 3, neck = face - 17, flare = face - 31, back = face - 62;
  P.poly('red', [[sx - 21, back], [sx - 21, flare], [sx - 7, neck], [sx - 7, top], [sx + 7, top], [sx + 7, neck], [sx + 21, flare], [sx + 21, back]], 0.25);
  // no-parking hatching west of the nose box (equipment must stay clear of the nose and the bridge/stair path)
  P.hatch('red', [[sx - 8.5, top], [sx - 8.5, neck - 1], [sx - 19.5, flare + 2], [sx - 19.5, top]], 2.2, Math.PI / 4, 0.2);
  // GSE parking: white boxes east of the nose box
  for (let k = 0; k < 3; k++) P.poly('white', [[sx + 9 + k * 3.6, top], [sx + 9 + k * 3.6, top - 8], [sx + 12.2 + k * 3.6, top - 8], [sx + 12.2 + k * 3.6, top]], 0.15, true);
  // lead-in line, from the taxilane to the nose box, with a fillet off the taxilane
  P.line('yellow', [sx, laneZ + 18], [sx, face - 8], 0.3);
  P.poly('yellow', P.arcPts(sx - 18, laneZ + 18, 18, 0, -Math.PI / 2, 10), 0.3);
  P.poly('yellow', P.arcPts(sx + 18, laneZ + 18, 18, Math.PI, Math.PI * 1.5, 10), 0.3);
  // stop bars: nose wheel positions by type (737-800 furthest in), each with a black label
  ['B738', 'A321', 'A320', 'A319'].forEach((t, k) => {
    const z = face - 19 - k * 1.6;
    P.line('yellow', [sx - 2.5, z], [sx + 2.5, z], 0.3);
    P.decal(P.textBox(t, '#f2c21b', '#151515'), sx + 4.3, z, 2.6, 1.1, Math.PI);
  });
  P.decal(P.textBox(num, '#f2c21b', '#151515'), sx, laneZ + 24, 4.5, 2.6, Math.PI);
  // tie-down / earthing points under the wings
  for (const [dx, dz] of [[-9, -30], [9, -30], [-9, -42], [9, -42]]) {
    P.rect('red', sx + dx, face + dz, 0.9, 0.9);
    P.fill('yellow', P.arcPts(sx + dx, face + dz, 0.28, 0, Math.PI * 2, 12));
  }
  // passenger walkway from the terminal to the stairs at the L1 door: two lines and a zebra between
  if (walkway) {
    const x0 = sx + 4.6 + 3.5;
    P.line('white', [x0 - 1.4, face - 1], [x0 - 1.4, face - 17], 0.15);
    P.line('white', [x0 + 1.4, face - 1], [x0 + 1.4, face - 17], 0.15);
    for (let z = face - 2; z > face - 17; z -= 1.2) P.line('white', [x0 - 1.3, z], [x0 + 1.3, z], 0.5);
  }
}
/** an open polyline with its inner corners rounded to radius r (quadratic curves, as roundCorners) */
function openRound(pts, r, seg = 8) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(r, la / 2, lb / 2);
    const s0 = [p[0] + (a[0] - p[0]) / la * k, p[1] + (a[1] - p[1]) / la * k], s1 = [p[0] + (b[0] - p[0]) / lb * k, p[1] + (b[1] - p[1]) / lb * k];
    for (let j = 0; j <= seg; j++) { const t = j / seg, u = 1 - t; out.push([u * u * s0[0] + 2 * u * t * p[0] + t * t * s1[0], u * u * s0[1] + 2 * u * t * p[1] + t * t * s1[1]]); }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
/** Double-yellow edge lines round the aprons' open sides (where pavement meets grass), rounded with the slabs'
 *  corners, broken only at the link mouths, where the links' own edge lines curve in on their fillets and join them
 *  (see flareUp in taxiwayMarkings). They end against the buildings: the hangars, the terminal and the cargo shed. */
function apronEdges(P) {
  const z0 = L.apron.z0, h = L.twy.w / 2, F = FILLET.apron, mouth = (x) => [x - h - F, x + h + F];
  const m = L.mro, r = L.acad.ramp, c = L.cargo.apron, cx = L.cargo.x, cl = L.cargo.len / 2;
  for (const o of [0.6, 1.05]) {
    const za = z0 + o, run = (pts) => P.poly('yellow', openRound(pts, 16 - o), 0.15);
    // west aprons (hangars, school, terminal): links H, K and the one at x 140 come in from taxiway A
    const [h0, h1] = mouth(m.link[1]), [k0, k1] = mouth(r.link[1]), [t0, t1] = mouth(140);
    run([[m.apron[0] + o, m.doorZ - 6], [m.apron[0] + o, za], [h0, za]]);
    run([[h1, za], [k0, za]]);
    run([[k1, za], [t0, za]]);
    run([[t1, za], [L.apron.x1 - o, za], [L.apron.x1 - o, AIR_FACE + 6 - o], [L.term.len / 2 + 4, AIR_FACE + 6 - o]]);
    // the school's ramp, west side: from the hangar row down to the fence
    run([[m.xs[1] + 30, m.doorZ + 4 - o], [r.x0 + o, m.doorZ + 4 - o], [r.x0 + o, SERVICE_Z - 6]]);   // (stops at the service road)
    // cargo apron: round from one end of the shed to the other, broken at link C
    const [c0, c1] = mouth(L.cargo.link[1]);
    run([[cx - cl, AIR_FACE + 4 - o], [c[0] + o, AIR_FACE + 4 - o], [c[0] + o, za], [c0, za]]);
    run([[c1, za], [c[1] - o, za], [c[1] - o, AIR_FACE + 4 - o], [cx + cl, AIR_FACE + 4 - o]]);
  }
}
/** the service road behind a row of stands: two white edge lines and a dashed centreline */
function vehicleCorridor(P, x0, x1, z) {
  P.line('white', [x0, z + 4], [x1, z + 4], 0.2);
  P.line('white', [x0, z - 4], [x1, z - 4], 0.2);
  P.dashed('white', [x0, z], [x1, z], 0.15, 3, 3);
}

// ---------------------------------------------------------------- airside ground traffic
// Every airside vehicle and aircraft is registered here. Each frame a vehicle looks at where it is about to go and
// stops (easing off, then pulling away again) when that would take it:
//  - into another vehicle ahead of it in its own path (a corridor as wide as both, as long as its stopping distance),
//  - or closer to an aircraft that is moving (aircraft always have right of way; parked ones are worked around).
// Two vehicles that block each other (a crossing) resolve by order: the one registered first goes.
// Vehicles run on their own clock (tau), which simply stands still while they wait, so every scripted run (its
// turns, docking, dwell) plays out the same, only later.
const TRAFFIC = { agents: [], AIR: null };
/** register something others must keep clear of. half: half its width (m); r: half its length; team: its own
 *  trailers share it and are ignored */
function trafficAgent(obj, { half = 1.2, r = 3, kind = 'vehicle', team = null } = {}) {
  const a = { id: TRAFFIC.agents.length, obj, half, r, kind, team: team ?? obj, v: 0, prev: obj.position.clone(), waitingFor: null };
  TRAFFIC.agents.push(a);
  return a;
}
function blockedBy(me, p0, p1) {
  const dx = p1.x - p0.x, dz = p1.z - p0.z, step = Math.hypot(dx, dz);
  if (step < 1e-4) return null;
  const fx = dx / step, fz = dz / step, look = me.r + 4 + me.v * 1.6;
  for (const o of TRAFFIC.agents) {
    if (o === me || o.team === me.team || !o.obj.visible || o.parked) continue;   // parked: off the lanes
    const q = o.obj.position, ox = q.x - p0.x, oz = q.z - p0.z;
    if (o.kind === 'aircraft') {
      if (o.v < 0.3) continue;
      const d = Math.hypot(ox, oz);
      if (d < o.r + me.r + 10 && Math.hypot(q.x - p1.x, q.z - p1.z) < d) return o;
      continue;
    }
    const along = ox * fx + oz * fz, side = Math.abs(ox * fz - oz * fx);
    if (along > 0 && along < look + o.r && side < me.half + o.half + 0.6) {
      if (o.waitingFor === me && o.id > me.id) continue;      // a mutual block: the lower id goes first
      return o;
    }
  }
  return null;
}
/** drive obj by fn(tau, obj) on its own clock, yielding as above. Returns the agent. */
function drive(obj, fn, opts = {}) {
  const me = trafficAgent(obj, opts);
  let tau = opts.start ?? 0, rate = 1;
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
  movers.push((t, dt) => {
    dt = Math.min(dt || 0.016, 0.1);
    if (opts.clock) tau = opts.clock(tau, t, dt);                // a run may re-sync its own clock (see apronActivity)
    fn(tau, obj); p0.copy(obj.position);
    fn(tau + 0.6, obj); p1.copy(obj.position);                   // where it will be in a moment
    const o = blockedBy(me, p0, p1);
    me.waitingFor = o;
    rate = o ? Math.max(0, rate - dt * 2.5) : Math.min(1, rate + dt * 0.8);
    tau += dt * rate;
    fn(tau, obj);
  });
  return me;
}
/** after every mover has run: measure each agent's speed for the next frame's checks */
function trafficBookkeeping() {
  movers.push((_t, dt) => {
    dt = Math.max(dt || 0.016, 1e-3);
    for (const a of TRAFFIC.agents) { a.v = a.v * 0.7 + 0.3 * a.obj.position.distanceTo(a.prev) / dt; a.prev.copy(a.obj.position); }
  });
}

// ---------------------------------------------------------------- apron life
function rampCrew(M, spots) {
  const worker = fit(M('ramp_worker'), 'y', 1.78);
  const clip = models.ramp_worker.animations[0];
  return spots.map(([x, z, r]) => {
    const w = place(SkeletonUtils.clone(worker), x, z, r);
    if (clip) { const mx = new THREE.AnimationMixer(w); mx.clipAction(clip).play(); mx.setTime(rnd() * 5); mixers.push(mx); }
    return w;
  });
}
/** Airline liveries for the 737s (invented airlines). The model has no textures: each part is a plain material, and
 *  the fuselage and wings share one. So: its tail fin and engine cowls take the airline's colours, and on the fuselage
 *  alone (by where a point is on the aircraft, in its own frame: nose +x, fuselage axis 3.65 m up, radius 1.95 m) a
 *  belly colour, a cheatline and a swoosh rising to the fin are painted in its shader; the airline's name runs along
 *  both sides on a thin curved decal. Each aircraft gets its own copies of those materials. */
const AIRLINES = [
  { name: 'SAFFRON AIR', a: 0xe0701c, b: 0x1d2c5e, belly: 0x1d2c5e },
  { name: 'INDUS SKYWAYS', a: 0x0f6e7a, b: 0xd9a21b, belly: 0xd5d8da },
  { name: 'MONSOON', a: 0x1c3f94, b: 0x4fb3e8, belly: 0x1c3f94 },
  { name: 'KESTREL', a: 0xb3202a, b: 0x2b2e33, belly: 0xd5d8da },
  { name: 'INDUS CARGO', a: 0x0f6e7a, b: 0xd9a21b, belly: 0x7d838a },
];
const _lvInv = new THREE.Matrix4();
function livery(root, k) {
  const L2 = AIRLINES[k % AIRLINES.length], A = new THREE.Color(L2.a), B = new THREE.Color(L2.b), BE = new THREE.Color(L2.belly);
  root.updateMatrixWorld(true);
  _lvInv.copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const n = o.material.name;
    if (n === 'Cylinder.013__0') { o.material = o.material.clone(); o.material.color.copy(A); }          // the fin and tailplane
    else if (n === 'Material.014') { o.material = o.material.clone(); o.material.color.copy(B); }        // the engine cowls
    else if (n === 'Material.080') {                                                                     // fuselage and wings
      const m = o.material = o.material.clone();
      const rel = new THREE.Matrix4().multiplyMatrices(_lvInv, o.matrixWorld);
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uRel: { value: rel }, uA: { value: A }, uB: { value: B }, uBelly: { value: BE } });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRel;\nvarying vec3 vRP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRP = (uRel * vec4(position, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uA, uB, uBelly;\nvarying vec3 vRP;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            if (abs(vRP.z) < 2.06 && vRP.x > -17.5 && vRP.x < 16.8) {
              float y = vRP.y;
              if (y < 2.05) diffuseColor.rgb = uBelly;
              else if (y < 2.4) diffuseColor.rgb = uB;
              if (vRP.x < -5.0 && y > 3.0 + (-5.0 - vRP.x) * 0.3) diffuseColor.rgb = uA;
              else if (vRP.x < -4.0 && y > 2.75 + (-4.0 - vRP.x) * 0.3) diffuseColor.rgb = uB;
            }`);
      };
      m.customProgramCacheKey = () => 'livery';
    }
  });
  // the name, on a strip of the fuselage's curve either side, ahead of the wing
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  g.font = 'italic 800 92px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#' + new THREE.Color(L2.a === 0xd5d8da ? L2.b : L2.a).getHexString(); g.fillText(L2.name, 512, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
  const strip = (side) => {
    const R = 1.98, x0 = 1.5, x1 = 12.5, a0 = 0.4, a1 = 0.8, NA = 6, pos = [], uv = [], idx = [];
    for (let i = 0; i <= 1; i++) for (let j = 0; j <= NA; j++) {
      const a = a0 + (a1 - a0) * (j / NA), x = side > 0 ? x0 + (x1 - x0) * i : x1 - (x1 - x0) * i;
      pos.push(x, 3.65 + R * Math.sin(a), side * R * Math.cos(a)); uv.push(i, j / NA);
    }
    for (let j = 0; j < NA; j++) { const p0 = j, p1 = j + 1, q0 = NA + 1 + j, q1 = q0 + 1; idx.push(p0, q0, p1, p1, q0, q1); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 1;
    return m;
  };
  root.add(strip(1), strip(-1));
  return root;
}
/** The ground equipment's own models (made with Tripo from a description: shape only, no colours), and their paint:
 *  each part's colour is set per vertex by where it is in the model (tyres at the bottom and the sides, the chassis
 *  above them, the body, the canvas or the container), one shared material. Nose to +X once fitted. */
const GSE_SPEC = {
  cart: { len: 3.0, yaw: 0 },              // (its tow handle is at +X)
  tug: { len: 3.0, yaw: -Math.PI / 2 },    // (the driver faces -Z)
  dolly: { len: 3.2, yaw: Math.PI / 2 },   // (its tow bar is at +Z)
};
const GSE_PAINT = {}, GSE_TARPS = [0x2f5d8a, 0x3f6e3a, 0x7d838a, 0x2f5d8a];
let GSE_MAT = null;
function gsePainted(kind, k = 0) {
  const key = kind + (kind === 'cart' ? k % GSE_TARPS.length : '');
  if (GSE_PAINT[key]) return GSE_PAINT[key];
  let src = null; models['gse_' + kind].scene.traverse((o) => { if (o.isMesh && !src) src = o.geometry; });
  const geo = src.clone(), pos = geo.attributes.position, n = pos.count;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox, sz = max.clone().sub(min);
  const U = (i) => [(pos.getX(i) - min.x) / sz.x, (pos.getY(i) - min.y) / sz.y, (pos.getZ(i) - min.z) / sz.z];
  const col = new Float32Array(n * 3), c = new THREE.Color();
  const TYRE = 0x1c1c1e, CHASSIS = 0x3a3c40, STEEL = 0x8d9196, YELLOW = 0xe0a81e, ALU = 0xbfc3c8, DARK = 0x2e3034;
  let box = null;   // (the dolly's container: the footprint of its top)
  if (kind === 'dolly') {
    box = [1, 0, 1, 0];
    for (let i = 0; i < n; i++) { const [x, y, z] = U(i); if (y > 0.88) { box[0] = Math.min(box[0], x); box[1] = Math.max(box[1], x); box[2] = Math.min(box[2], z); box[3] = Math.max(box[3], z); } }
  }
  for (let i = 0; i < n; i++) {
    const [x, y, z] = U(i);
    let h;
    if (kind === 'cart') h = y < 0.17 ? TYRE : y < 0.28 ? CHASSIS : y > 0.93 || x < 0.035 || x > 0.965 ? STEEL : GSE_TARPS[k % GSE_TARPS.length];
    else if (kind === 'tug') h = y < 0.4 && (x < 0.2 || x > 0.8) ? TYRE : y < 0.12 ? CHASSIS : y > 0.93 ? YELLOW : y > 0.58 ? DARK : YELLOW;
    else h = y < 0.13 ? TYRE : y < 0.24 ? CHASSIS : x > box[0] - 0.02 && x < box[1] + 0.02 && z > box[2] - 0.02 && z < box[3] + 0.02 ? ALU : YELLOW;
    c.setHex(h, THREE.SRGBColorSpace); col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return (GSE_PAINT[key] = geo);
}
function gseModel(kind, k = 0) {
  GSE_MAT ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12 });
  const { len, yaw } = GSE_SPEC[kind], g = fit(models['gse_' + kind].scene, 'x', len, yaw), geo = gsePainted(kind, k);
  g.traverse((o) => { if (o.isMesh) { o.geometry = geo; o.material = GSE_MAT; o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
/** the baggage carts parked beside a stand's two belt loaders (the real model), as one group for the stand's equipment */
function kitCarts(sx, n, seed) {
  const g = new THREE.Group();
  if (!models.gse_cart) return g;
  const row = (z0, count) => { for (let k = 0; k < count; k++) { const c = gseModel('cart', k + seed); c.position.set(sx - 10.6, 0, z0 - k * 3.7); c.rotation.y = -Math.PI / 2; g.add(c); } };
  row(n - 6.5, 3);
  row(n - 30.5, 2 + (seed % 2));
  scene.add(g);
  return g;
}
/** A turnaround's ground kit round a 737 parked nose-in at (sx, nose z n), its fuselage running back toward -z (its
 *  right side, the cargo doors' side, is -X), one merged mesh per material (a few draws per stand):
 *  - cones at both wingtips, in front of both engines and off the tail; chocks at the nose gear and both main gears
 *  - a ground power unit beside the nose gear, its cable on the ground to the aircraft's socket
 *  - a belt loader up to each hold door (forward and aft), with a row of baggage carts beside it (kitCarts)
 *  Returns the group (in the scene): main.js adds it to the stand's equipment, so it goes at pushback. */
let KIT_MATS = null;
function turnKit(sx, n, seed = 0) {
  const K = KIT_MATS ??= {
    orange: new THREE.MeshStandardMaterial({ color: 0xf26a1b, roughness: 0.6 }),
    white: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe8b622, roughness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.75 }),
    belt: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.9 }),
    tarp: new THREE.MeshStandardMaterial({ color: 0x3b5f86, roughness: 0.85 }),
    green: new THREE.MeshStandardMaterial({ color: 0x4d6b3a, roughness: 0.85 }),
    grey: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.2 }),
  };
  const parts = {};
  const add = (mat, geo, x, y, z, ry = 0, rz = 0) => {
    geo.rotateZ(rz).rotateY(ry).translate(x, y, z);
    (parts[mat] ??= []).push(geo);
  };
  // cones (orange, with a white reflective band)
  for (const [x, z] of [[sx - 18.6, n - 23], [sx + 18.6, n - 23], [sx - 4.9, n - 9.6], [sx + 4.9, n - 9.6], [sx, n - AC_LEN - 1.6]]) {
    add('orange', new THREE.ConeGeometry(0.19, 0.72, 10), x, 0.39, z);
    add('orange', new THREE.BoxGeometry(0.42, 0.04, 0.42), x, 0.02, z);
    add('white', new THREE.CylinderGeometry(0.105, 0.13, 0.12, 10), x, 0.46, z);
  }
  // chocks: either side of the nose wheel and of each main gear's wheels
  const chock = (x, z) => add('yellow', new THREE.BoxGeometry(0.55, 0.22, 0.26), x, 0.11, z);
  for (const dz of [0.55, -0.55]) chock(sx, n - 3.8 + dz);
  for (const s of [-1, 1]) for (const dz of [0.78, -0.78]) chock(sx + s * 2.86, n - 19.4 + dz);
  // ground power unit, its cable to the socket under the nose
  { const gx = sx - 3.6, gz = n - 1.2;
    add('white', new THREE.BoxGeometry(1.3, 1.15, 2.3), gx, 0.85, gz);
    add('dark', new THREE.BoxGeometry(1.36, 0.25, 2.36), gx, 0.2, gz);
    for (const [ox, oz] of [[-0.55, -0.8], [0.55, -0.8], [-0.55, 0.8], [0.55, 0.8]]) add('dark', new THREE.CylinderGeometry(0.2, 0.2, 0.14, 10).rotateZ(Math.PI / 2), gx + ox, 0.2, gz + oz);
    const cx0 = gx + 0.65, cz0 = gz - 0.4, cx1 = sx - 0.7, cz1 = n - 2.6, len = Math.hypot(cx1 - cx0, cz1 - cz0);
    add('dark', new THREE.CylinderGeometry(0.045, 0.045, len, 6).rotateZ(Math.PI / 2), (cx0 + cx1) / 2, 0.05, (cz0 + cz1) / 2, -Math.atan2(cz1 - cz0, cx1 - cx0));
  }
  // belt loaders: the chassis on the ground, the belt rising from its outer end to the hold's sill (1.9 m) at the
  // fuselage's side (x = sx - 1.95); angled a little off square, like they're parked
  const loader = (z, yaw) => {
    const L2 = 7.4, rise = Math.atan2(1.9 - 0.7, L2), ox = sx - 1.95, oz = z;
    const at = (u) => [ox - Math.cos(yaw) * u, oz + Math.sin(yaw) * u];   // u metres out from the fuselage
    const [mx, mz] = at(L2 / 2 + 0.4);
    add('white', new THREE.BoxGeometry(L2 - 1.2, 0.7, 1.9), mx, 0.62, mz, yaw);           // chassis
    add('dark', new THREE.BoxGeometry(L2 - 0.6, 0.3, 2.0), mx, 0.22, mz, yaw);
    add('belt', new THREE.BoxGeometry(L2, 0.14, 0.95), mx, 1.32, mz, yaw, rise);
    const [dx, dz] = at(L2 * 0.62);
    add('dark', new THREE.BoxGeometry(1.1, 1.0, 1.0), dx, 1.35, dz, yaw);                  // the driver's seat and guard
  };
  loader(n - 9.2, 0.18);
  loader(n - 27.4, -0.16);
  // (its baggage carts are the real model, laid out once it has loaded: kitCarts)
  const g = new THREE.Group();
  for (const [mat, geos] of Object.entries(parts)) {
    const m = new THREE.Mesh(mergeGeometries(geos), K[mat]);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  scene.add(g);
  return g;
}
/** Floodlight masts round the terminal apron: tall galvanised poles with a crown of lamps facing the stands, along the
 *  apron's south edge (clear of the taxilane's wingtips) and at its east end. One draw for the poles, one for the lamps. */
function apronMasts() {
  const steel = [], lamps = [], H = 28;
  const mast = (x, z, yaw) => {
    const put = (geo, y, list, tilt = 0, u = 0, v = 0) => {
      geo.rotateX(tilt).translate(u, y, v).rotateY(yaw).translate(x, 0, z);
      list.push(geo);
    };
    put(new THREE.BoxGeometry(1.5, 0.6, 1.5), 0.3, steel);                                 // plinth
    put(new THREE.CylinderGeometry(0.28, 0.55, H, 10), H / 2, steel);                      // pole
    put(new THREE.BoxGeometry(4.6, 0.22, 0.22), H + 0.9, steel, 0, 0, 0.3);                // the lamps' frame
    put(new THREE.BoxGeometry(4.6, 0.22, 0.22), H - 0.1, steel, 0, 0, 0.3);
    put(new THREE.BoxGeometry(1.2, 0.18, 1.2), H - 1.2, steel);                            // the service platform
    for (const row of [0, 1]) for (const k of [-1.5, 0, 1.5]) put(new THREE.BoxGeometry(1.05, 0.62, 0.28), H + 0.1 + row * 0.8, lamps, 0.45, k, 0.55);
  };
  // (the lamps face +z in the mast's own frame: yaw turns them to the apron)
  for (const x of [-60, 15, 90, 205]) mast(x, L.apron.z0 - 7, 0);   // (well clear of link B2 at x 140 and its fillets)
  mast(L.apron.x1 + 9, AIR_FACE - 30, -Math.PI / 2);
  const poles = new THREE.Mesh(mergeGeometries(steel), new THREE.MeshStandardMaterial({ color: 0x9a9fa5, roughness: 0.45, metalness: 0.55 }));
  const heads = new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.3, emissive: 0xfff1d6, emissiveIntensity: 0.35 }));   // (off: no glow, no light on the apron)
  poles.castShadow = true; poles.receiveShadow = true; heads.castShadow = true;
  scene.add(poles, heads);
}
/** VGDS (visual docking guidance) above a stand: an amber LED display on a bracket, facing the aircraft as it taxis
 *  in, with the aircraft type, the distance to go (counting down) or STOP, and a centreline arrow column. Mounted on
 *  the terminal face at contact stands, on a pole at remote ones. Returns { show(type, text) }. */
const VGDS = {};
function vgds(x, z, { pole = false, h = 7 } = {}) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const frame = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.4 });
  if (pole) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, h, 8).translate(0, h / 2, 0.6), frame));
  else g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 1.2).translate(0, h, 0.6), frame));   // bracket off the wall
  g.add(new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.6, 0.45).translate(0, h, 0), frame));
  const c = document.createElement('canvas'); c.width = 230; c.height = 260;
  const ctx = c.getContext('2d'), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO; tex.userData.live = true;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.4).rotateY(Math.PI).translate(0, h, -0.231),
    new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.4, roughness: 0.4 }));
  g.add(face);
  let last = '';
  const show = (type, text, frac = -1) => {
    const key = `${type}|${text}|${frac.toFixed(2)}`; if (key === last) return; last = key;
    ctx.fillStyle = '#0b0b0c'; ctx.fillRect(0, 0, 230, 260);
    ctx.fillStyle = '#ffb21a'; ctx.textAlign = 'center'; ctx.font = '700 44px Consolas, monospace';
    ctx.fillText(type, 115, 52);
    ctx.font = `700 ${text.length > 4 ? 40 : 52}px Consolas, monospace`; ctx.fillStyle = text === 'STOP' ? '#ff4020' : '#ffb21a';
    ctx.fillText(text, 115, 118);
    // closing-rate bar: shrinks as the aircraft nears the stop position
    if (frac >= 0) { ctx.fillStyle = '#ffb21a'; const n = Math.ceil(frac * 10); for (let i = 0; i < n; i++) ctx.fillRect(105, 238 - i * 11, 20, 8); }
    else { ctx.fillStyle = '#3a2a08'; for (let i = 0; i < 10; i++) ctx.fillRect(105, 238 - i * 11, 20, 8); }
    tex.needsUpdate = true;
  };
  show('B738', '- -');
  return { show };
}

/** Life on the terminal apron, on the vehicle corridor behind the stands (India keeps left: westbound on the
 *  terminal side, eastbound on the far side) and the equipment area at the east end:
 *  - catering trucks drive in to stands 21 and 23's rear doors, dock, back out and return to the equipment area;
 *  - a stair truck does the same at stand 22's front door; a fuel truck parks under stand 22's wing to refuel;
 *  - three baggage trains (a tug and four carts) loop between the baggage hall and the stands. */
function apronActivity(M) {
  const zc = AIR_FACE - 66, west = zc + 3, east = zc - 3, R = 14;
  // a service run: in along the westbound lane, a left turn into the stand, forward to the dock; then backing out on
  // a curve so the nose ends pointing east, forward along the eastbound lane, and a U-turn into the depot
  // each truck has its own spot in the equipment area at the corridor's east end, on its centreline (clear of both
  // lanes): hx. It pulls out onto the westbound lane, and comes home by a U-turn just past its spot.
  const service = (xd, zd, hx) => ({
    drive: route(hx, zc).line(hx - 8, west, { v: [1.5, 5] }).line(xd + R, west, { v: [5, 8] }).arc(xd + R, west + R, R, -Math.PI / 2, -Math.PI, { v: 4 }).line(xd, zd, { v: [4, 1] }).build(),
    back: route(xd, zd).line(xd, east + R, { v: 1.5 }).arc(xd - R, east + R, R, 0, -Math.PI / 2, { v: 1.5 }).build(),   // ends on the eastbound lane
    home: route(xd - R, east).line(hx + 8, east, { v: [3, 8] }).arc(hx + 8, zc, 3, -Math.PI / 2, Math.PI / 2, { v: 3 }).line(hx, zc, { v: [3, 0.5] }).build(),
  });
  // One run per traffic cycle: at the start of each cycle the truck picks a stand it may serve (never the one whose
  // aircraft is about to push back, which is also where the arrival will park), waits `delay`, does the run and
  // stays home until the next cycle. It drives on the traffic system's clock, so it gives way on the way.
  const STANDS = [-55, 0, 55], noseZ = AIR_FACE - 14;
  const run = (obj, dock, { dwell, delay, stands, home, half = 1.3, r = 4 }) => {
    const legsFor = STANDS.map((sx) => service(...dock(sx), home));
    const dur = (lg) => lg.drive.dur + dwell + lg.back.dur + 4 + lg.home.dur;
    let k = -1, si = -1;
    const at = (u, lg) => {
      me.parked = u < 0 || u >= dur(lg);
      if (u < 0) return lg.home.at(lg.home.dur, obj);                                  // at home, waiting
      if (u < lg.drive.dur) return lg.drive.at(u, obj);
      u -= lg.drive.dur;
      if (u < dwell) return lg.drive.at(lg.drive.dur, obj);                            // docked: loading
      u -= dwell;
      if (u < lg.back.dur) return lg.back.at(u, obj, { reverse: true });               // backing out
      u -= lg.back.dur;
      if (u < 4) return lg.back.at(lg.back.dur, obj, { reverse: true });
      u -= 4;
      lg.home.at(Math.min(u, lg.home.dur), obj);                                        // home
    };
    const me = drive(obj, (tau) => at(si < 0 ? -1 : tau - delay, legsFor[Math.max(0, si)]), {
      half, r,
      clock(tau, t) {
        const AIR = TRAFFIC.AIR, kNow = Math.floor(t / AIR.T);
        if (kNow === k || (si >= 0 && tau - delay < dur(legsFor[si]))) return tau;   // still on this cycle's run
        k = kNow;
        const free = stands.filter((i) => i !== AIR.depIndex(kNow));
        si = free.length ? free[kNow % free.length] : -1;                             // none free: sits this one out
        return 0;
      },
    });
  };
  // the catering truck works stand 21 and the stair truck stand 22 (the other stands keep theirs parked); the fuel
  // truck goes wherever is staying
  run(place(fit(M('cateringtruck'), 'y', 4.2, Math.PI / 2), 0, 0), (sx) => [sx - 5.5, noseZ - AC_LEN + 6], { dwell: 45, delay: 30, stands: [0], home: 168 });
  run(place(fit(M('cateringtruck'), 'y', 4.2, Math.PI / 2), 0, 0), (sx) => [sx - 5.5, noseZ - AC_LEN + 6], { dwell: 50, delay: 95, stands: [2], home: 139 });
  run(place(fit(M('stairtruck'), 'y', 4.6, -Math.PI / 2), 0, 0), (sx) => [sx + 4.6, TERMINAL_NEW ? noseZ - 31 : noseZ - 9], { dwell: 60, delay: 70, stands: [1], home: 150 });
  run(place(fit(M('fueltruck'), 'x', 11, Math.PI / 2), 0, 0), (sx) => [sx - 17, noseZ - 26], { dwell: 70, delay: 120, stands: [0, 1, 2], home: 186, half: 1.3, r: 5.5 });

  // ---- baggage trains (three, evenly spaced round the loop): tug + 4 carts, out from the hall at the terminal's east end, west along the corridor,
  //      U-turn past stand 21, back east and up to the hall again
  const hall = 80;
  const loop = route(hall - 5, AIR_FACE - 5).line(hall - 5, west + 11, { v: 5 }).arc(hall - 16, west + 11, 11, 0, -Math.PI / 2, { v: 4 })
    .line(-75, west, { v: 6 }).arc(-75, zc, 3, Math.PI / 2, Math.PI * 1.5, { v: 3 })
    .line(hall - 11, east, { v: 6 }).arc(hall - 11, east + 11, 11, -Math.PI / 2, 0, { v: 4 })
    .line(hall, AIR_FACE - 5, { v: 5 }).arc(hall - 2.5, AIR_FACE - 5, 2.5, 0, Math.PI, { v: 2 }).build();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xe8b622, roughness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 });
  const tarp = [0x2f5d8a, 0x3f6e3a, 0x8a8f96].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  const tugMesh = () => { if (models.gse_tug) { const t = gseModel('tug'); scene.add(t); return t; } const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 1.5).translate(0, 0.7, 0), yellow)); g.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 1.4).translate(-0.6, 1.7, 0), dark)); g.traverse((o) => { o.castShadow = true; }); return g; };
  const cartMesh = (k) => { if (models.gse_cart) return gseModel('cart', k); const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.25, 1.5).translate(0, 0.45, 0), dark)); g.add(new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 1.45).translate(0, 1.3, 0), tarp[k % 3])); g.traverse((o) => { o.castShadow = true; }); return g; };
  for (const [offset, stop, ti] of [0, 1, 2].map((k) => [k * (loop.dur + 25) / 3, 0, k])) {
    const tug = tugMesh(); scene.add(tug);
    const carts = [0, 1, 2, 3].map((k) => { const c = cartMesh(k + ti); scene.add(c); return c; });
    const P = loop.dur + 25;                      // ~25 s at the hall, loading
    for (const c of carts) trafficAgent(c, { half: 0.8, r: 1.6, team: tug });
    drive(tug, (tau) => {
      const u = ((tau + offset) % P);
      const d = loop.distAt(Math.min(u, loop.dur)) + stop;
      loop.atDist(d, tug);
      carts.forEach((c, k) => loop.atDist(d - 3.2 - k * 3.7, c));
    }, { half: 0.8, r: 1.6 });
  }
}
/** Apron buses for the remote stands: one shuttles between the bus gate at the terminal's east end and R1's front
 *  stairs (drive out, wait while passengers walk across, drive back, wait at the gate), one waits at R1's rear stairs. */
function apronBuses(M) {
  const BUS_LEN = 12;
  const gate = [70, AIR_FACE - 6], r1 = [105 + 13, AIR_FACE - 14 - 7];
  place(fit(M('bus'), 'x', BUS_LEN), 105 + 13, AIR_FACE - 14 - 33, Math.PI / 2);   // waiting by the rear stairs
  const path = line3([gate, [84, AIR_FACE - 8], [100, AIR_FACE - 10], [118, AIR_FACE - 12], r1]);
  const bus = place(fit(M('bus'), 'x', BUS_LEN), ...gate);
  const len = path.getLength(), ride = len / 6, dwell = 34, P = 2 * (ride + dwell);
  const p3 = new THREE.Vector3(), t3 = new THREE.Vector3();

  // passengers: at the gate they walk out of the terminal and board; at the aircraft they step off and climb the
  // front stairs. One instanced figure each (body, head), coloured clothes, a little bob as they walk.
  const N = 14, figure = mergeGeometries([new THREE.CapsuleGeometry(0.21, 0.95, 3, 8).translate(0, 0.7, 0), new THREE.SphereGeometry(0.13, 10, 8).translate(0, 1.55, 0)]);
  const pax = new THREE.InstancedMesh(figure, new THREE.MeshStandardMaterial({ roughness: 0.8 }), N);
  const CLOTHES = [0x2b4a7a, 0xb03a2e, 0xe6e1d3, 0x3d6b45, 0x7a5c99, 0x222222, 0xd9a441, 0x4f7fa6];
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) pax.setColorAt(i, col.setHex(CLOTHES[i % CLOTHES.length]));
  pax.castShadow = true; pax.frustumCulled = false; scene.add(pax);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  // walking lines: terminal door to the bus's door (its left side, India), bus door to the stairs and up to the L1 door
  const toBus = new THREE.CatmullRomCurve3([V3(gate[0] - 6, 0, AIR_FACE + 0.5), V3(gate[0] - 8, 0, AIR_FACE - 3), V3(gate[0] - 4, 0, gate[1] - 2.8)]);
  const toPlane = new THREE.CatmullRomCurve3([V3(r1[0] - 2.4, 0, r1[1] + 2), V3(r1[0] - 5, 0, r1[1] + 1), V3(113.5, 0, AIR_FACE - 14 - 7.5), V3(107.4, 3.4, AIR_FACE - 14 - 7)]);
  const walk = 9, gap = (dwell - walk - 4) / N;     // seconds a walk takes, and between one passenger and the next
  const hide = new THREE.Matrix4().makeScale(0, 0, 0), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), tp = new THREE.Vector3();
  const place2 = (i, curve, f, time) => {
    curve.getPointAt(f, p3); curve.getTangentAt(f, tp);
    p3.y += Math.abs(Math.sin(time * 9 + i)) * 0.04;
    pax.setMatrixAt(i, m4.compose(p3, q4.setFromEuler(e4.set(0, heading(tp.x, tp.z) - Math.PI / 2, 0)), one));
  };

  drive(bus, (t) => {
    const u = t % P;
    let s;
    if (u < dwell) s = 0;                                     // at the gate, boarding
    else if (u < dwell + ride) s = smooth((u - dwell) / ride);
    else if (u < 2 * dwell + ride) s = 1;                    // at the aircraft, passengers off and up the stairs
    else s = 1 - smooth((u - 2 * dwell - ride) / ride);
    path.getPointAt(s, p3); path.getTangentAt(s, t3);
    bus.position.set(p3.x, 0, p3.z);
    bus.rotation.y = heading(t3.x, t3.z);
    // passengers: walking during the two dwells, otherwise inside (hidden)
    const phase = u < dwell ? u : u >= dwell + ride && u < 2 * dwell + ride ? u - dwell - ride : -1;
    const curve = u < dwell ? toBus : toPlane;
    for (let i = 0; i < N; i++) {
      const f = phase < 0 ? -1 : (phase - 2 - i * gap) / walk;
      if (f < 0 || f > 1) pax.setMatrixAt(i, hide);
      else place2(i, curve, f, t);
    }
    pax.instanceMatrix.needsUpdate = true;
  }, { half: 1.3, r: 6 });
}
// ---------------------------------------------------------------- air traffic
// Every aircraft route is built from the same straight lines and arcs as the painted centrelines (taxiway fillets
// R = 32, apron fillets 20, stand lead-ins 18, the runway centreline), sampled every 2 m with a speed at each point.
const TAXI_R = 32;
/** route builder: .line(x, z, opts) and .arc(cx, cz, r, a0, a1, opts) from where the route is now;
 *  opts: v (m/s, or [from, to] to accelerate / slow down along the piece), y (height at the end of the piece) */
function route(x, z, y = 0) {
  const pts = [[x, y, z, 0]];
  const last = () => pts[pts.length - 1];
  const speed = (v, f) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * f : v);
  const api = {
    line(x2, z2, { v = 8, y: y2 = last()[1] } = {}) {
      const [x1, y1, z1] = last(), n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 2));
      for (let i = 1; i <= n; i++) { const f = i / n; pts.push([x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, z1 + (z2 - z1) * f, speed(v, f)]); }
      return api;
    },
    arc(cx, cz, r, a0, a1, { v = 5 } = {}) {
      const y1 = last()[1], n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * r / 2));
      for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([cx + Math.cos(a) * r, y1, cz + Math.sin(a) * r, speed(v, i / n)]); }
      return api;
    },
    build() {
      pts[0][3] = pts[1]?.[3] ?? 5;
      const dist = [0], time = [0];
      for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
        dist.push(dist[i - 1] + d); time.push(time[i - 1] + d / Math.max(0.6, (pts[i][3] + pts[i - 1][3]) / 2));
      }
      const _ha = [0, 0, 0], _hb = [0, 0, 0];
      /** the point d metres along the route, interpolated */
      const posAt = (d, out) => {
        let lo = 0, hi = dist.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (dist[m] < d) lo = m; else hi = m; }
        const f = (d - dist[lo]) / ((dist[hi] - dist[lo]) || 1), A = pts[lo], B = pts[hi];
        for (let k = 0; k < 3; k++) out[k] = A[k] + (B[k] - A[k]) * f;
        return out;
      };
      const r = {
        pts, dist, time, dur: time[time.length - 1], len: dist[dist.length - 1],
        /** time (s) at which the route first passes a point that satisfies test([x, y, z]) */
        timeWhere(test) { const i = pts.findIndex(test); return i < 0 ? r.dur : time[i]; },
        /** distance (m) along the route at time t */
        distAt(t) { t = Math.max(0, Math.min(r.dur, t)); let lo = 0, hi = time.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (time[m] < t) lo = m; else hi = m; } return dist[lo] + (dist[hi] - dist[lo]) * ((t - time[lo]) / ((time[hi] - time[lo]) || 1)); },
        /** put obj d metres along the route (for trailers following a tug) */
        atDist(d, obj) { d = ((d % r.len) + r.len) % r.len; let lo = 0, hi = dist.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (dist[m] < d) lo = m; else hi = m; } r.at(time[lo] + (time[hi] - time[lo]) * ((d - dist[lo]) / ((dist[hi] - dist[lo]) || 1)), obj); },
        /** put obj where the route is t seconds in; `reverse` faces it against the motion (a pushback) */
        at(t, obj, { reverse = false } = {}) {
          t = Math.max(0, Math.min(r.dur, t));
          let lo = 0, hi = time.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (time[m] < t) lo = m; else hi = m; }
          const f = (t - time[lo]) / ((time[hi] - time[lo]) || 1), A = pts[lo], B2 = pts[hi];
          obj.position.set(A[0] + (B2[0] - A[0]) * f, A[1] + (B2[1] - A[1]) * f, A[2] + (B2[2] - A[2]) * f);
          // heading from the chord between the points 6 m behind and 6 m ahead, both interpolated by distance, so it
          // turns continuously through the arcs instead of stepping from one 2 m sample to the next
          const d = dist[lo] + (dist[hi] - dist[lo]) * f;
          const P0 = posAt(Math.max(0, d - 6), _ha), P1 = posAt(Math.min(r.len, d + 6), _hb);
          const dx = P1[0] - P0[0], dy = P1[1] - P0[1], dz = P1[2] - P0[2];
          obj.rotation.set(0, heading(dx, dz) + (reverse ? Math.PI : 0), 0);
          obj.rotateZ((reverse ? -1 : 1) * Math.atan2(dy, Math.hypot(dx, dz)));
        },
      };
      return r;
    },
  };
  return api;
}

/** The runway sequence (one cycle, then the two airliners swap roles, so nothing ever jumps):
 *  1. the aircraft at stand 23 is pushed back, starts up and taxis out (B2, then A eastbound) to hold short at A5;
 *  2. while it holds, the other one lands on 27, rolls out on the centreline, vacates at A3 and taxis in to stand 23;
 *  3. once the arrival has left the runway, the holding aircraft lines up and takes off;
 *  and the trainer's touch-and-go is timed into a gap when the runway is free. */
function airTraffic(M) {
  const tw = L.twy.z, rz = L.rwy.z, lane = L.apron.lane, half = AC_LEN / 2, R = TAXI_R;
  const hold = L.hold + 6 + half;                                          // nose 6 m short of the hold line
  const b2 = 140, a5 = 1420, a3 = 0, STANDS = [-55, 0, 55], standZ = AIR_FACE - 14 - half;

  // routes per contact stand: pushback, taxi out, and the arrival's whole way from final to that stand
  const routes = STANDS.map((sx) => {
    const push = route(sx, standZ).line(sx, lane + 20, { v: 1.8 }).arc(sx - 20, lane + 20, 20, 0, -Math.PI / 2, { v: 1.4 }).build();
    const taxiOut = route(sx - 20, lane).line(b2 - 20, lane, { v: [3, 7] }).arc(b2 - 20, lane - 20, 20, Math.PI / 2, 0)
      .line(b2, tw + R, { v: 7 }).arc(b2 + R, tw + R, R, Math.PI, Math.PI * 1.5)
      .line(a5 - R, tw, { v: 12 }).arc(a5 - R, tw - R, R, Math.PI / 2, 0, { v: [6, 4] })
      .line(a5, hold, { v: [4, 1] }).build();
    const land = route(5200, rz, 210).line(1180, rz, { v: 72, y: 0 }).line(300, rz, { v: [70, 14] }).line(a3 + R, rz, { v: [14, 8] })
      .arc(a3 + R, rz + R, R, -Math.PI / 2, -Math.PI, { v: 7 }).line(a3, tw - R, { v: 8 })
      .arc(a3 + R, tw - R, R, Math.PI, Math.PI / 2, { v: 6 }).line(b2 - R, tw, { v: 8 })
      .arc(b2 - R, tw + R, R, -Math.PI / 2, 0, { v: 5 }).line(b2, lane - 20, { v: 7 })
      .arc(b2 - 20, lane - 20, 20, 0, Math.PI / 2, { v: 4 }).line(sx + 18, lane, { v: 6 })
      .arc(sx + 18, lane + 18, 18, -Math.PI / 2, -Math.PI, { v: 3 }).line(sx, standZ, { v: [3, 0.8] }).build();
    // the timetable for a cycle that uses this stand (seconds)
    const tPush = 10, tStart = tPush + push.dur, tTaxi = tStart + 15, tHold = tTaxi + taxiOut.dur;
    const tdOffset = land.timeWhere((p) => p[1] <= 0.01), offOffset = land.timeWhere((p) => p[2] > rz + L.rwy.w / 2 + 10);
    const tLand = tHold + 20 - tdOffset, tLineup = tLand + offOffset + 4;
    return { sx, push, taxiOut, land, tPush, tStart, tTaxi, tLand, tLineup, tdOffset };
  });
  // line up and take off: up the link onto the runway centreline, westbound, roll, rotate at ~75 m/s, climb out
  const takeoff = route(a5, hold).line(a5, rz + R, { v: [2, 5] }).arc(a5 - R, rz + R, R, 0, -Math.PI / 2, { v: 5 })
    .line(a5 - R - 40, rz, { v: [5, 12] }).line(500, rz, { v: [12, 75] }).line(150, rz, { v: 78, y: 6 })
    .line(-1500, rz, { v: 82, y: 150 }).line(-4500, rz, { v: 90, y: 480 }).build();
  const T = Math.max(...routes.map((r) => Math.max(r.tLineup + takeoff.dur, r.tLand + r.land.dur))) + 20;
  const runwayBusy = [Math.min(...routes.map((r) => r.tLand + r.tdOffset)) - 25, Math.max(...routes.map((r) => r.tLineup)) + takeoff.timeWhere((p) => p[1] > 20)];

  // four airliners: three on stands, one in the air; each cycle a stand is picked at random, its aircraft departs,
  // the airborne one lands and takes the stand that was freed, and the one that left becomes the next arrival
  const jets = [0, 1, 2, 3].map((k) => livery(place(fit(M('b738'), 'x', AC_LEN, Math.PI / 2), 0, 0), [0, 2, 3, 1][(k + (REC ? REC.take - 1 : 0)) % 4]));   // (each recorded take: the airlines on other jets)
  // (salted per visit: with a fixed sequence, every reload pushed back the same stand's aircraft first)
  const SALT = AIRLOOK ? 4 : REC ? REC.take * 7919 : (Math.random() * 1e6) | 0;
  const pick = (c) => (Math.imul(c + SALT, 2654435761) >>> 0) % 3;
  let cached = -1, occ = null, airborne = null;
  const stateFor = (k) => {
    if (k === cached) return;
    occ = [0, 1, 2]; airborne = 3;
    for (let c = 0; c < k; c++) { const s2 = pick(c), d = occ[s2]; occ[s2] = airborne; airborne = d; }
    cached = k;
  };
  for (const j of jets) trafficAgent(j, { kind: 'aircraft', r: 20, half: 18 });
  const fx = jets.map((j) => engineFx(j));
  TRAFFIC.AIR = {
    T, depIndex: pick,
    /** the traffic clock to jump to so that, `lead` s from now, this cycle's departure is rolling down the runway past
     *  the terminal (the hand-over sets it: an airliner takes off across the opening view as the camera arrives) */
    takeoffIn(t, lead) { const k = Math.floor(t / T), r = routes[pick(k)]; return k * T + r.tLineup + takeoff.timeWhere((p) => p[0] <= 320) - lead; },
  };
  const tug = place(fit(M('pushback'), 'y', 2.6, Math.PI / 2), 0, 0);
  const fw = new THREE.Vector3();
  airMover((t, dt) => {
    const k = Math.floor(t / T), u = t - k * T;
    stateFor(k);
    const si = pick(k), r = routes[si], dep = jets[occ[si]], arr = jets[airborne];
    // engines and lights: the departure's beacon goes on just before the push, its engines start during it, the
    // strobes come on as it lines up; the arrival's run from final to the stand, then shut down
    const onRwyArr = u - r.tLand < r.land.timeWhere((p) => p[2] > rz + L.rwy.w / 2 + 10);
    const parkedFor = u - r.tLand - r.land.dur;
    jets.forEach((j, i) => {
      if (j === dep) fx[i].update(dt, { beacon: u > r.tPush - 6, engines: u > r.tPush + r.push.dur * 0.45, strobes: u > r.tLineup });
      else if (j === arr && u >= r.tLand) fx[i].update(dt, { beacon: parkedFor < 25, engines: parkedFor < 6, strobes: onRwyArr });
      else fx[i].update(dt, {});
    });
    followers.departure = dep;
    // the aircraft that stay parked this cycle
    STANDS.forEach((sx, i) => {
      if (i === si) return;
      const j = jets[occ[i]]; j.visible = true; j.position.set(sx, 0, standZ); j.rotation.set(0, -Math.PI / 2, 0);
      for (const g of STAND_GSE[sx] ?? []) g.visible = true;
      VGDS[21 + i]?.show('B738', 'STOP');
    });
    // the departure (its phase is for the ride camera: followCam)
    dep.visible = true;
    const ph = u < r.tPush ? 'gate' : u < r.tTaxi ? 'push' : u < r.tLineup ? 'taxi' : 'takeoff';
    if (ph === 'gate' && dep.userData.phase !== 'gate') dep.userData.cam = null;    // (a new departure: the ride camera starts afresh)
    dep.userData.phase = ph;
    if (u < r.tPush) r.push.at(0, dep, { reverse: true });
    else if (u < r.tStart) r.push.at(u - r.tPush, dep, { reverse: true });
    else if (u < r.tTaxi) r.push.at(r.push.dur, dep, { reverse: true });                // start-up; the tug unhooks
    else if (u < r.tLineup) r.taxiOut.at(u - r.tTaxi, dep);                            // taxi, then hold short at A5
    else { takeoff.at(u - r.tLineup, dep); dep.visible = u - r.tLineup < takeoff.dur - 1; }
    for (const g of STAND_GSE[r.sx] ?? []) g.visible = u < r.tPush - 8;               // its equipment clears away
    fw.set(1, 0, 0).applyQuaternion(dep.quaternion);
    tug.visible = u >= r.tPush - 8 && u < r.tStart + 6;
    if (tug.visible) { tug.position.copy(dep.position).addScaledVector(fw, half + 3); tug.quaternion.copy(dep.quaternion); tug.rotateY(Math.PI); }
    // the arrival (hidden until it is on a long final, out past the city), docking at the stand just freed
    arr.visible = u >= r.tLand;
    if (arr.visible) r.land.at(u - r.tLand, arr);
    const g = VGDS[21 + si];
    if (g) {
      const toGo = u >= r.tLand ? r.land.len - r.land.distAt(u - r.tLand) : Infinity;
      if (u < r.tPush || toGo < 0.6) g.show('B738', 'STOP');
      else if (toGo < 40) g.show('B738', `${toGo.toFixed(1)}m`, toGo / 40);
      else g.show(toGo < 160 ? 'B738' : '', toGo < 160 ? 'WAIT' : '');
    }
  });
  return { T, runwayBusy, takeoff, hold, maxLineup: Math.max(...routes.map((r) => r.tLineup)) };
}

/** A training aircraft: a long local flight (out to the training area north of the field and back) ending in a
 *  right-hand circuit and a touch-and-go on 27, one lap per traffic cycle, timed so it uses the runway only while
 *  the airliners don't. */
function trainerCircuit(M, { T, runwayBusy }) {
  const z = L.rwy.z, plane = place(fit(M('c180'), 'x', 7.8, Math.PI), 0, 0);
  followers.trainer = plane;
  const path = new THREE.CatmullRomCurve3([
    // roll and lift off, a long ~5% climb straight out, the local flight, then a long, flat 3-4 degree final
    [900, 0.6, z], [450, 0.6, z], [100, 12, z], [-500, 45, z], [-1300, 110, z - 60], [-2100, 220, z - 600],
    [-2300, 380, z - 2200], [-900, 450, z - 3600], [1300, 450, z - 3400], [2700, 400, z - 1900], [3300, 300, z - 700],
    [3200, 200, z - 120], [2600, 110, z], [2000, 60, z], [1500, 25, z], [1250, 6, z], [1100, 0.6, z],
  ].map((p) => new THREE.Vector3(...p)), true, 'centripetal');
  const len = path.getLength(), v = len / T, p = new THREE.Vector3(), tn = new THREE.Vector3();
  // the touch-and-go happens near u = 0 (the start of the list): put it in the middle of the runway's free time
  const freeMid = (runwayBusy[1] + T + runwayBusy[0]) / 2 % T;
  const tn2 = new THREE.Vector3();
  let bank = 0;
  airMover((time, dt) => {
    const u = ((((time - freeMid) * v) % len) + len) % len / len;
    path.getPointAt(u, p); path.getTangentAt(u, tn); path.getTangentAt((u + 1 / len) % 1, tn2);   // 1 m further on
    // a coordinated turn: bank = atan(speed x turn rate / g), eased in and out, none on the ground, at most 35 degrees
    let dh = heading(tn2.x, tn2.z) - heading(tn.x, tn.z);
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const want = p.y < 3 ? 0 : THREE.MathUtils.clamp(Math.atan(v * (dh * v) / 9.81), -0.6, 0.6);
    bank += (want - bank) * Math.min(1, (dt || 0.016) * 1.5);
    plane.position.copy(p);
    plane.rotation.set(0, heading(tn.x, tn.z), 0);
    plane.rotateZ(Math.atan2(tn.y, Math.hypot(tn.x, tn.z)));
    plane.rotateX(-bank);                                     // turning left (heading increasing): left wing down
  });
}
const followers = {};
const ridesReady = async () => { while (!followers.trainer || !followers.departure) await new Promise((r) => setTimeout(r, 200)); };   // (the trainer joins the traffic a little after the airfield)
const STAND_GSE = {};

// ---------------------------------------------------------------- engines and lights
// On the airliner (b738, fitted 39.5 m long, nose +X): the intakes open 6.4 m ahead of the middle, 1.74 m up and
// 4.92 m either side, 0.86 m across (the lights: engineFx).
const ENG = { x: 5.95, y: 1.735, z: 4.915, r: 0.8 };   // (just inside the intake lip, ahead of the model's own spinner)
let ENG_MATS = null;
function engineMats() {
  if (ENG_MATS) return ENG_MATS;
  const disc = (blur) => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), R = 128;
    g.fillStyle = '#16181b'; g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.fill();
    if (blur) {   // spinning: the blades smear into a grey disc, darker at the hub
      const gr = g.createRadialGradient(R, R, 30, R, R, R);
      gr.addColorStop(0, '#3a3d42'); gr.addColorStop(0.7, '#5d6167'); gr.addColorStop(1, '#2a2c30');
      g.fillStyle = gr; g.beginPath(); g.arc(R, R, R - 3, 0, Math.PI * 2); g.fill();
    } else {      // 24 swept blades
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * Math.PI * 2;
        g.fillStyle = i % 2 ? '#7d828a' : '#6b7078';
        g.beginPath(); g.moveTo(R + Math.cos(a) * 34, R + Math.sin(a) * 34);
        g.quadraticCurveTo(R + Math.cos(a + 0.25) * 90, R + Math.sin(a + 0.25) * 90, R + Math.cos(a + 0.42) * 124, R + Math.sin(a + 0.42) * 124);
        g.lineTo(R + Math.cos(a + 0.6) * 124, R + Math.sin(a + 0.6) * 124);
        g.quadraticCurveTo(R + Math.cos(a + 0.4) * 90, R + Math.sin(a + 0.4) * 90, R + Math.cos(a + 0.16) * 34, R + Math.sin(a + 0.16) * 34);
        g.fill();
      }
    }
    // the spinner, with the white spiral painted on every one (how ground crews see an engine is turning)
    g.fillStyle = '#c9ccd0'; g.beginPath(); g.arc(R, R, 36, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1b1c1f'; g.lineWidth = 7; g.beginPath();
    for (let k = 0; k <= 40; k++) { const f = k / 40, a = f * Math.PI * 1.6, rr = 4 + f * 30; g[k ? 'lineTo' : 'moveTo'](R + Math.cos(a) * rr, R + Math.sin(a) * rr); }
    g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.35, transparent: true, depthWrite: !blur });
  };
  const glow = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    // (a small hot core and a short soft falloff: a lamp seen in daylight, not a halo)
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  // (real sizes, so they shrink with distance as real lamps do: a few pixels from the opening view, not a constant
  // blob on screen; and only a little brighter than the sunlit paint round them)
  const light = (color) => new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false, fog: true });
  return (ENG_MATS = { fan: disc(false), blur: disc(true), red: light(new THREE.Color(1.5, 0.1, 0.05)), nav: [light(new THREE.Color(1.0, 0.08, 0.05)), light(new THREE.Color(0.06, 1.0, 0.3))], strobe: light(new THREE.Color(1.9, 1.9, 2.0)) });
}
/** A jet's running engines and its lights: the fans spin up (blades, then a blur with the spinner's spiral turning
 *  in it), the red anti-collision beacons on top and underneath flash while the engines run, the wingtips show red
 *  and green, and the white strobes flash on the runway. update(dt, { beacon, engines, strobes }) each frame;
 *  nothing is drawn while it's all off. */
function engineFx(jet) {
  const M = engineMats(), g = new THREE.Group(); jet.add(g);
  const fan = new THREE.CircleGeometry(ENG.r, 32).rotateY(Math.PI / 2);
  const fans = [-1, 1].map((sd) => {
    const crisp = new THREE.Mesh(fan, M.fan.clone()), blur = new THREE.Mesh(fan, M.blur.clone());
    crisp.position.set(ENG.x, ENG.y, sd * ENG.z); blur.position.set(ENG.x + 0.02, ENG.y, sd * ENG.z);
    g.add(crisp, blur);
    return { crisp, blur };
  });
  // (each its own material, so each fades on its own; sizes in metres)
  const spr = (mat, x, y, z, s) => { const o = new THREE.Sprite(mat.clone()); o.position.set(x, y, z); o.scale.setScalar(s); g.add(o); return o; };
  // (measured on the model: the fuselage's crown 5.94 m up and its belly 1.04 m; the wingtips 15-15.6 m out, 4.4 m
  // up at the winglet's foot, its leading edge 2.4 m behind the middle; the tail cone's end 19.75 m back, 5.45 m up)
  const beacons = [spr(M.red, -0.5, 6.08, 0, 1.4), spr(M.red, 1.5, 0.92, 0, 1.4)];
  const navs = [spr(M.nav[0], -2.55, 4.55, -15.35, 0.9), spr(M.nav[1], -2.55, 4.55, 15.35, 0.9)];   // red left (-Z), green right
  const strobes = [spr(M.strobe, -3.1, 4.55, -15.45, 2.2), spr(M.strobe, -3.1, 4.55, 15.45, 2.2), spr(M.strobe, -19.85, 5.45, 0, 1.6)];
  let spool = 0, ang = 0, clock = Math.random() * 3;
  const all = [...beacons, ...navs, ...strobes];
  g.visible = false;
  return {
    update(dt, { beacon = false, engines = false, strobes: st = false } = {}) {
      dt = Math.min(dt || 0.016, 0.1);
      // spool up in ~25 s (the start-up), down in ~30 s
      spool = engines ? Math.min(1, spool + dt / 25) : Math.max(0, spool - dt / 30);
      g.visible = jet.visible && (beacon || spool > 0 || st);
      if (!g.visible) return;
      clock += dt;
      const blurK = THREE.MathUtils.smoothstep(spool, 0.15, 0.45);
      // (what the eye sees: the blades turning faster and faster, then a blur whose spiral turns at a steady rate)
      ang += dt * (blurK < 1 ? spool * 40 : 11);
      for (const f of fans) {
        f.crisp.visible = spool > 0 && blurK < 1; f.blur.visible = blurK > 0;
        f.crisp.material.opacity = 1 - blurK; f.blur.material.opacity = blurK;
        f.crisp.rotation.x = ang; f.blur.rotation.x = ang;
      }
      // beacons: a red pulse about 50 times a minute that swells and fades (a rotating or LED beacon, not a hard
      // blink), top and bottom out of step; nav lights steady and dim; strobes: a brief white double flash
      const on = beacon || spool > 0.02;
      const pulse = (t) => Math.exp(-((((t % 1.2) - 0.12) / 0.07) ** 2));
      beacons.forEach((b, i) => { const v = on ? pulse(clock + i * 0.6) : 0; b.visible = v > 0.02; b.material.opacity = v; });
      for (const n of navs) { n.visible = on || st; n.material.opacity = 0.8; }
      const ph = clock % 1.3, fl = ph < 0.05 ? 1 : ph > 0.13 && ph < 0.18 ? 0.8 : 0;
      for (const s of strobes) { s.visible = st && fl > 0; s.material.opacity = fl; }
    },
  };
}

// ---------------------------------------------------------------- cargo traffic
/** The cargo apron's own cycle, fitted round the airliners' (same period T): three freighters, two on the stands
 *  (C1, C2) and one away. Each cycle a stand is picked at random: its freighter is pushed back, starts up and taxis
 *  out (link C, then taxiway A east) to hold at A5 behind the airliner's departure; once that airliner is airborne the
 *  one away lands on 27, vacates at A4, taxis back along A and down link C, and takes the stand just freed; then the
 *  holding freighter lines up and goes. All of it falls in the runway's gap between the airliners (the trainer's
 *  touch-and-go comes after) and stays off taxiway A while an airliner is using it. CARGO_STANDS tells the ramp
 *  crews (cargoRamp) which stands have a freighter parked, and how long before it leaves. */
const CARGO_STANDS = [];
function cargoTraffic(M, air) {
  const { T, runwayBusy, takeoff, hold, maxLineup } = air;
  const tw = L.twy.z, rz = L.rwy.z, lane = L.apron.lane, half = AC_LEN / 2, R = TAXI_R, cx = L.cargo.link[1];
  const a4 = 700, a5 = 1420, STANDS = [L.cargo.x - 40, L.cargo.x + 40], standZ = AIR_FACE - 14 - half;
  const OFF = 150;   // the freighters' cycle starts this far into the airliners' (so all of it falls inside one)
  const routes = STANDS.map((sx) => {
    const west = sx < cx;   // C1 is west of link C (pushed back to face east), C2 east of it (to face west)
    const push = (west ? route(sx, standZ).line(sx, lane + 20, { v: 2.4 }).arc(sx - 20, lane + 20, 20, 0, -Math.PI / 2, { v: 1.8 })
      : route(sx, standZ).line(sx, lane + 20, { v: 2.4 }).arc(sx + 20, lane + 20, 20, Math.PI, Math.PI * 1.5, { v: 1.8 })).build();
    const out = (west ? route(sx - 20, lane).line(cx - 20, lane, { v: [2, 5] }).arc(cx - 20, lane - 20, 20, Math.PI / 2, 0, { v: 4 })
      : route(sx + 20, lane).line(cx + 20, lane, { v: [2, 5] }).arc(cx + 20, lane - 20, 20, Math.PI / 2, Math.PI, { v: 4 }))
      .line(cx, tw + R, { v: 6 }).arc(cx + R, tw + R, R, Math.PI, Math.PI * 1.5, { v: 6 })
      .line(a5 - R, tw, { v: 13 }).arc(a5 - R, tw - R, R, Math.PI / 2, 0, { v: [6, 4] }).line(a5, hold, { v: [4, 1] }).build();
    // final from out past the city, touchdown 120 m in, braking to vacate at A4, back west along A and down link C
    const land0 = route(5200, rz, 210).line(1380, rz, { v: 70, y: 0 }).line(a4 + R, rz, { v: [68, 10] })
      .arc(a4 + R, rz + R, R, -Math.PI / 2, -Math.PI, { v: 7 }).line(a4, tw - R, { v: 8 })
      .arc(a4 - R, tw - R, R, 0, Math.PI / 2, { v: 6 }).line(cx + R, tw, { v: 9 })
      .arc(cx + R, tw + R, R, -Math.PI / 2, -Math.PI, { v: 5 }).line(cx, lane - 20, { v: 6 });
    const land = (west ? land0.arc(cx - 20, lane - 20, 20, 0, Math.PI / 2, { v: 4 }).line(sx + 18, lane, { v: 5 }).arc(sx + 18, lane + 18, 18, -Math.PI / 2, -Math.PI, { v: 3 })
      : land0.arc(cx + 20, lane - 20, 20, Math.PI, Math.PI / 2, { v: 4 }).line(sx - 18, lane, { v: 5 }).arc(sx - 18, lane + 18, 18, -Math.PI / 2, 0, { v: 3 }))
      .line(sx, standZ, { v: [3, 0.8] }).build();
    // the timetable, in the airliners' cycle time: at A5 30 s after the airliner has gone from it, touchdown 15 s
    // after the airliner's departure is airborne, the freighter's own take-off once the arrival is off the runway
    const tHold = maxLineup + 30, tStart = 12, tPush = tHold - out.dur - tStart - push.dur, tTaxi = tPush + push.dur + tStart;
    const tdOff = land.timeWhere((p) => p[1] <= 0.01), offOff = land.timeWhere((p) => p[2] > rz + L.rwy.w / 2 + 10);
    const tLand = runwayBusy[1] + 15 - tdOff, tLineup = Math.max(tLand + offOff + 5, tHold + 5);
    return { sx, push, out, land, tPush, tTaxi, tHold, tLand, tLineup, offOff };
  });
  if (DEBUG) for (const r of routes) {
    const air2 = r.tLineup + takeoff.timeWhere((p) => p[1] > 20), parked = r.tLand + r.land.dur;
    console.info('cargo traffic: push', r.tPush | 0, 'hold', r.tHold | 0, 'touchdown', (r.tLand + r.land.timeWhere((p) => p[1] <= 0.01)) | 0, 'take-off airborne', air2 | 0, 'arrival parked', parked | 0,
      r.tPush < OFF || parked > OFF + T || air2 > T + runwayBusy[0] - 10 ? '(DOES NOT FIT)' : '(fits)');
  }
  const jets = [0, 1, 2].map(() => livery(place(fit(M('b738'), 'x', AC_LEN, Math.PI / 2), 0, 0), 4));   // (the freighters: the cargo airline)
  for (const j of jets) trafficAgent(j, { kind: 'aircraft', r: 20, half: 18 });
  const fx = jets.map((j) => engineFx(j));
  const SALT = (Math.random() * 1e6) | 0, pick = (c) => (Math.imul(c + SALT, 2246822519) >>> 0) % 2;
  let cached = null, occ = null, away = 0;
  const stateFor = (k) => {
    if (k === cached) return;
    occ = [0, 1]; away = 2;
    for (let c = -1; c < k; c++) { const s2 = pick(c), d = occ[s2]; occ[s2] = away; away = d; }
    cached = k;
  };
  const tug = place(fit(M('pushback'), 'y', 2.6, Math.PI / 2), 0, 0);
  const fw = new THREE.Vector3();
  STANDS.forEach((sx, i) => (CARGO_STANDS[i] = { sx, standZ, parked: true, leavesIn: Infinity }));
  airMover((t, dt) => {
    const k = Math.floor((t - OFF) / T), u = t - OFF - k * T + OFF;   // u: the airliners' cycle time, OFF .. OFF + T
    stateFor(k);
    const si = pick(k), r = routes[si], dep = jets[occ[si]], arr = jets[away];
    STANDS.forEach((sx, i) => {
      const st = CARGO_STANDS[i];
      if (i === si) {
        const inAt = r.tLand + r.land.dur + 10;
        st.parked = u < r.tPush - 4 || u > inAt;
        st.leavesIn = u < r.tPush ? r.tPush - u : Infinity;
        return;
      }
      const j = jets[occ[i]]; j.visible = true; j.position.set(sx, 0, standZ); j.rotation.set(0, -Math.PI / 2, 0);
      st.parked = true; st.leavesIn = Infinity;
    });
    dep.visible = true;
    if (u < r.tPush) r.push.at(0, dep, { reverse: true });
    else if (u < r.tTaxi) r.push.at(u - r.tPush, dep, { reverse: true });
    else if (u < r.tLineup) r.out.at(u - r.tTaxi, dep);
    else { takeoff.at(u - r.tLineup, dep); dep.visible = u - r.tLineup < takeoff.dur - 1; }
    fw.set(1, 0, 0).applyQuaternion(dep.quaternion);
    tug.visible = u >= r.tPush - 8 && u < r.tTaxi + 4;
    if (tug.visible) { tug.position.copy(dep.position).addScaledVector(fw, half + 3); tug.quaternion.copy(dep.quaternion); tug.rotateY(Math.PI); }
    arr.visible = u >= r.tLand;
    if (arr.visible) r.land.at(u - r.tLand, arr);
    const parkedFor = u - r.tLand - r.land.dur;
    jets.forEach((j, i) => {
      if (j === dep) fx[i].update(dt, { beacon: u > r.tPush - 6, engines: u > r.tPush + r.push.dur * 0.45, strobes: u > r.tLineup });
      else if (j === arr && arr.visible) fx[i].update(dt, { beacon: parkedFor < 25, engines: parkedFor < 6, strobes: u - r.tLand < r.offOff });
      else fx[i].update(dt, {});
    });
  });
}
/** The cargo ramp at work, at whichever stand has a freighter parked: a main-deck loader at the forward cargo door
 *  (left side), a belt loader at the aft hold (right side), a fuel truck under the right wing, a crew of three, and a
 *  tug towing three ULD dollies between the shed and the loader. It all clears away before the freighter is pushed
 *  back, and comes back once the next one is on the stand. */
function cargoRamp(M) {
  const yellow = new THREE.MeshStandardMaterial({ color: 0xe0ad1f, roughness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9ea4, roughness: 0.5, metalness: 0.5 });
  const uldMat = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.45, metalness: 0.6 });
  const box = (g, mat, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  // a main-deck loader (local +X away from the aircraft): chassis, cab, the platform raised to the door sill, scissors
  const loader = () => {
    const g = new THREE.Group();
    box(g, yellow, 8.5, 0.9, 3.0, 4.6, 0.75, 0); box(g, dark, 1.6, 1.4, 1.4, 8.2, 1.9, 0.6);
    box(g, steel, 3.4, 0.25, 3.0, 1.7, 2.75, 0);
    for (const s of [-1, 1]) { const a = box(g, dark, 3.6, 0.15, 0.15, 1.9, 1.85, s * 1.3); a.rotation.z = 0.5; const b = box(g, dark, 3.6, 0.15, 0.15, 1.9, 1.85, s * 1.3); b.rotation.z = -0.5; }
    box(g, uldMat, 1.53, 1.63, 2.0, 1.4, 3.7, 0);
    return g;
  };
  const belt = () => {   // a belt loader: a low chassis and the belt inclined up to the hold door
    const g = new THREE.Group();
    box(g, yellow, 6, 0.8, 1.9, 0, 0.6, 0);
    const b = box(g, dark, 6.6, 0.18, 0.8, -0.6, 1.2, 0); b.rotation.z = -0.18;
    return g;
  };
  const train = () => {
    if (models.gse_tug && models.gse_dolly) {   // (the real tractor and container dollies)
      const tug = gseModel('tug'), carts = [0, 1, 2].map((k) => { const d = gseModel('dolly', k); scene.add(d); return d; });
      scene.add(tug);
      return { tug, carts };
    }
    const tugG = new THREE.Group(); box(tugG, yellow, 2.6, 1.0, 1.5, 0, 0.7, 0); box(tugG, dark, 1.1, 1.0, 1.4, -0.6, 1.7, 0);
    const carts = [0, 1, 2].map(() => { const g = new THREE.Group(); box(g, dark, 3.2, 0.3, 2.0, 0, 0.45, 0); box(g, uldMat, 1.53, 1.63, 2.0, 0, 1.45, 0); scene.add(g); return g; });
    scene.add(tugG);
    return { tug: tugG, carts };
  };
  const worker = models.ramp_worker ? fit(M('ramp_worker'), 'y', 1.78) : null, clip = models.ramp_worker?.animations[0];
  for (const st of CARGO_STANDS) {
    const { sx, standZ } = st;
    // the aircraft's frame: lx forward along it (+Z here), lz to its right (-X here)
    const W = (lx, lz) => [sx - lz, standZ + lx];
    const kit = new THREE.Group(); scene.add(kit);
    const [ldx, ldz] = W(11.5, -1.95), ld = loader(); ld.position.set(ldx + 0.15, 0, ldz); kit.add(ld);
    const bl = belt(); bl.position.set(W(-8, 1.95)[0] - 3.4, 0, W(-8, 1.95)[1]); bl.rotation.y = Math.PI; kit.add(bl);
    if (models.fueltruck) { const ft = fit(M('fueltruck'), 'x', 11, Math.PI / 2); ft.position.set(sx - 11, 0, standZ - 1); ft.rotation.y = -Math.PI / 2; kit.add(ft); }
    if (worker) for (const [lx, lz, r] of [[9, -5.5, 1.2], [-9.5, 4.8, -2], [2, 7.5, 0.4]]) {
      const w = SkeletonUtils.clone(worker); const [x, z] = W(lx, lz); w.position.set(x, 0, z); w.rotation.y = r; kit.add(w);
      if (clip) { const mx = new THREE.AnimationMixer(w); mx.clipAction(clip).play(); mx.setTime(rnd() * 5); mixers.push(mx); }
    }
    kit.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // the dolly train's loop: from the shed's face north beside the loader, a wait while the ULDs go up, round and back
    const af = AIR_FACE;
    const route0 = () => route(sx + 19.5, af - 3).arc(sx + 19.5, af - 9, 6, Math.PI / 2, Math.PI, { v: 3 }).line(sx + 13.5, standZ + 4, { v: [4, 1.5] });
    const out = route0().build();
    const loop = route0().arc(sx + 19.5, standZ + 4, 6, Math.PI, Math.PI * 2, { v: 3 }).line(sx + 25.5, af - 9, { v: [4, 2] }).arc(sx + 19.5, af - 9, 6, 0, Math.PI / 2, { v: 2 }).build();
    const DW1 = 40, DW2 = 30, P = loop.dur + DW1 + DW2, back = loop.dur - out.dur;
    const tr = train();
    trafficAgent(tr.carts[0], { half: 1, r: 1.6, team: tr.tug }); trafficAgent(tr.carts[1], { half: 1, r: 1.6, team: tr.tug }); trafficAgent(tr.carts[2], { half: 1, r: 1.6, team: tr.tug });
    let base = 0;   // tau at the start of the current trip
    const me = drive(tr.tug, (tau) => {
      const u = tau - base;
      const tt = u < out.dur ? u : u < out.dur + DW1 ? out.dur : u < out.dur + DW1 + back ? u - DW1 : loop.dur;
      const d = Math.min(loop.distAt(tt), loop.len - 0.01);
      loop.atDist(d, tr.tug);
      tr.carts.forEach((c, k) => loop.atDist(d - 3.3 - k * 3.6, c));
    }, {
      half: 1, r: 2,
      // at home, a new trip only if there's a freighter here and time for the whole trip before it leaves
      start: P,   // (waiting at home to begin with)
      clock(tau) {
        if (tau - base < P) { me.parked = false; return tau; }
        if (st.parked && st.leavesIn > P + 20) { base = tau; me.parked = false; return tau; }
        me.parked = true;
        return base + P;
      },
    });
    let shown = false;
    movers.push(() => {
      const want = st.parked && st.leavesIn > 12;
      if (want !== shown) { kit.visible = shown = want; }
    });
  }
}

// ---------------------------------------------------------------- cargo terminal
function buildCargo(M, P) {
  const c = L.cargo, [x0, x1] = c.apron;
  // the building: 150 m long, docks landside (+Z), squashed to a real 16 m warehouse height
  const b = fit(M('cargo'), 'x', c.len);
  b.scale.y = c.h / b.userData.size.y;
  const depth = b.userData.size.z;
  LANDMARKS.push(place(b, c.x, AIR_FACE + depth / 2));
  // truck yard between the docks and the main road
  area(c.x - c.len / 2 - 10, c.x + c.len / 2 + 10, AIR_FACE + depth, L.road.z - L.road.w / 2, MAT.road, 0.03, 8);
  for (let x = c.x - c.len / 2 + 6; x < c.x + c.len / 2 - 4; x += 5) P.line('white', [x, AIR_FACE + depth + 2], [x, AIR_FACE + depth + 18], 0.15);
  // two freighter stands and a taxilane
  P.line('yellow', [c.x - 40 - 18, L.apron.lane], [c.x + 40 + 18, L.apron.lane], 0.3);   // C1's fillet to C2's
  vehicleCorridor(P, x0, x1, AIR_FACE - 66);
  [c.x - 40, c.x + 40].forEach((sx, i) => {
    standMarkings(P, sx, AIR_FACE, `C${i + 1}`, { walkway: false });
    // (the freighters on them come and go: cargoTraffic)
  });
  // ULD containers on dollies waiting by the building
  const uld = new THREE.BoxGeometry(1.53, 1.63, 2.0), dolly = new THREE.BoxGeometry(1.8, 0.4, 2.4);
  const uMat = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.45, metalness: 0.6 });
  const dMat = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.7 });
  for (let k = 0; k < 10; k++) {
    const x = c.x + 10 + k * 2.6, z = AIR_FACE - 6;
    place(new THREE.Mesh(dolly, dMat), x, z, 0, 0.2).castShadow = true;
    place(new THREE.Mesh(uld, uMat), x, z, 0, 0.4 + 0.815).castShadow = true;
  }
  // a forklift working the dollies, and the container yard (after the hand-over)
  later.push((P2) => { place(fit(M('forklift'), 'y', 2.3), c.x + 4, AIR_FACE - 9, Math.PI / 2); cargoYard(M, P2); });
}
/** The container yard east of the cargo shed's truck yard: 20 ft boxes (the three supplied liveries) in two blocks,
 *  stacked one to three high, a forklift lane between them with one forklift shuttling along it and two parked. */
function cargoYard(M, P) {
  const Y = YARD, z1 = L.road.z - L.road.w / 2 - 3;
  area(L.cargo.x + L.cargo.len / 2 + 10, Y.x1, Y.z0, z1, MAT.road, 0.03, 8);
  for (const e of [[Y.x1, Y.z0, Y.x1, z1], [L.cargo.x + L.cargo.len / 2 + 10, Y.z0, Y.x1, Y.z0]]) kerbAlong(line3([[e[0], e[1]], [e[2], e[3]]]), 0);
  const CL = 6.06, CW = 2.44, CH = 2.59, kinds = ['container', 'container2', 'container3'];
  // each livery as a box impostor (its sides photographed onto 12 triangles: the supplied models are 60k each, and the
  // yard holds dozens), squashed to an ISO box's 2.59 m
  const parts = kinds.map((k) => {
    const mdl = fit(models[k].scene, 'x', CL, Math.PI / 2);
    mdl.scale.y *= CH / new THREE.Box3().setFromObject(mdl).getSize(new THREE.Vector3()).y;
    const { geometry, materials } = boxImpostor(renderer, mdl, scene.environment, 512);
    return [{ geo: geometry, mat: materials }];
  });
  const spots = [];   // [kind, x, z, level]
  const blocks = [Y.z0 + 3, Y.z0 + 3 + CW + 0.3, Y.z0 + 22, Y.z0 + 22 + CW + 0.3];
  for (const z of blocks) for (let x = Y.x0 + 4; x + CL / 2 < Y.x1 - 3; x += CL + 0.5) {
    const n = 1 + ((rnd() * 3) | 0);
    for (let k = 0; k < n; k++) spots.push([(rnd() * 3) | 0, x, z, k]);
  }
  const fleets = parts.map((p, i) => makeFleet(p, spots.filter((s) => s[0] === i).length));
  const next = [0, 0, 0];
  for (const [k, x, z, lv] of spots) fleets[k].set(next[k]++, x, z, (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.02, 1, lv * CH);
  fleets.forEach((f) => f.commit());
  // a painted lane between the blocks; forklifts
  const lane = Y.z0 + 14.5;
  P.dashed('white', [Y.x0, lane], [Y.x1 - 4, lane], 0.15, 3, 3);
  place(fit(M('forklift'), 'y', 2.3), Y.x1 - 8, lane + 3, Math.PI);
  place(fit(M('forklift'), 'y', 2.3), Y.x0 + 2, z1 - 4, -Math.PI / 2);
  const fk = place(fit(M('forklift'), 'y', 2.3), Y.x0, lane);
  const a = Y.x0 + 2, b = Y.x1 - 14, T = 2 * ((b - a) / 3 + 6);
  movers.push((t) => {      // drives along the lane to a stack, stops to lift, back again
    const u = t % T, half = T / 2, f = u < half ? Math.min(1, u / (half - 6)) : 1 - Math.min(1, (u - half) / (half - 6));
    fk.position.set(a + (b - a) * smooth(f), 0, lane - 1.2 * (u < half ? 1 : -1));
    fk.rotation.y = u < half ? 0 : Math.PI;
  });
}

// ---------------------------------------------------------------- maintenance hangars
function buildMRO(M, P) {
  const m = L.mro, [x0, x1] = m.apron;
  if (HANGARS_NEW) LANDMARKS.push(...buildHangarsNew({ scene, L, maxAniso: MAX_ANISO }).groups);
  m.xs.forEach((hx, i) => {
    if (!HANGARS_NEW) {
      // the model's doors are on its long +X side; turned to face north, 24 m tall, made 45 m deep for a 737
      const h = fit(M('hangar'), 'y', m.h);
      h.scale.x = 45 / h.userData.size.x;
      LANDMARKS.push(place(h, hx, m.doorZ - 22.5 + 45, Math.PI / 2));
    }
    // lead-in line into the door (the new hangars' own floors carry it on inside)
    const cx = HANGARS_NEW ? hx + (HANGAR_CLEAR[i][0] + HANGAR_CLEAR[i][1]) / 2 : hx;   // (hangar 2's opening is off-centre)
    P.line('yellow', [cx, L.apron.lane], [cx, m.doorZ + 2], 0.3);
    for (const s2 of [-1, 1]) P.poly('yellow', P.arcPts(cx + s2 * 18, L.apron.lane + 18, 18, s2 < 0 ? 0 : Math.PI, s2 < 0 ? -Math.PI / 2 : Math.PI * 1.5, 10), 0.3);
    P.decal(P.textBox(`H${i + 1}`, '#f2c21b', '#151515'), cx, L.apron.z0 + 6, 4, 2.4, Math.PI);
  });
  if (HANGARS_NEW) {
    // in hangar 1 a 737 in for a check, nose up to the back shop, on its platforms; in hangar 2 a business jet, the
    // door half open; the tug that brought the 737 in parked by the door, engineers at work (lit by the hangar: lightUp)
    later.push(() => {
      const zd = m.doorZ, [h1, h2] = m.xs, bjX = h2 + (HANGAR_CLEAR[1][0] + HANGAR_CLEAR[1][1]) / 2;
      lightUp(place(fit(M('b738'), 'x', AC_LEN, Math.PI / 2), h1, zd + 40 - AC_LEN / 2, -Math.PI / 2));
      lightUp(place(fit(M('vlj'), 'x', 10.6, Math.PI / 2), bjX, zd + 30 - 10.6 / 2, Math.PI / 2));   // (its nose is -x in the file)
      place(fit(M('pushback'), 'y', 2.6), h1 + 27, zd - 9, -Math.PI / 2 + 0.2);
      place(fit(M('stairtruck'), 'y', 4.6), h2 + 26, zd - 12, 0.5);
      for (const w of rampCrew(M, [[h1 + 6, zd + 30, 2.6], [h1 - 8.8, zd + 25.6, 0.4], [h1 + 8.9, zd + 26.2, -1.2], [h1 - 25, zd + 19, 1.6],
        [h1 + 31, zd + 14, -1.6], [bjX + 3, zd + 22, -2.2], [bjX - 4.5, zd + 18, 0.9], [h2 + 28, zd + 31, 3.0]])) lightUp(w);
      rampCrew(M, [[h1 + 20, zd - 14, -0.6], [h2 + 20, zd - 8, 2.2]]);
    });
  } else {
    // a 737 being towed in (nose just inside the first hangar), a business jet outside the second
    later.push(() => {
      place(fit(M('b738'), 'x', AC_LEN, Math.PI / 2), m.xs[0], m.doorZ + 12 - AC_LEN / 2, -Math.PI / 2);
      place(fit(M('pushback'), 'y', 2.6), m.xs[0], m.doorZ + 6, 0);
      place(fit(M('vlj'), 'x', 10.6, Math.PI / 2), m.xs[1] + 6, m.doorZ - 14, -Math.PI / 2 + 0.3);
      place(fit(M('stairtruck'), 'y', 4.6), m.xs[0] + 5, m.doorZ - 8, -0.4);
      rampCrew(M, [[m.xs[0] - 6, m.doorZ - 16, 1.2], [m.xs[0] + 8, m.doorZ - 22, -2.4], [m.xs[1] + 2, m.doorZ - 18, 0.4]]);
    });
  }
}

// ---------------------------------------------------------------- the ground school's ramp
function buildAcademyRamp(P) {
  const r = L.acad.ramp, cx = L.acad.x;
  // two rows of trainer parking spots (yellow "T" tie-downs), nose toward the taxilane, and the taxilane itself
  const rowZ = [r.z0 - 40, r.z0 - 75];
  for (const z of rowZ) for (let x = r.x0 + 18; x <= r.x1 - 18; x += 15) {
    P.line('yellow', [x, z], [x, z - 9], 0.2);       // nose-wheel line
    P.line('yellow', [x - 5.5, z - 3], [x + 5.5, z - 3], 0.2); // wing line
    P.rect('red', x - 5.5, z - 3, 0.5, 0.5); P.rect('red', x + 5.5, z - 3, 0.5, 0.5); P.rect('red', x, z + 1.5, 0.5, 0.5);
  }
  // its taxilane: K's fillets in the middle, and at each end a turn north onto the apron taxilane (no loose ends)
  const lz = r.z0 - 100, lane = L.apron.lane, q = 16;
  P.line('yellow', [r.link[1] - 20, lz], [r.link[1] + 20, lz], 0.3);
  for (const s2 of [-1, 1]) {
    const xe = r.link[1] + s2 * 20, xv = xe + s2 * q;               // where the lane turns, and the north leg
    P.poly('yellow', P.arcPts(xe, lz - q, q, Math.PI / 2, s2 < 0 ? Math.PI : 0, 8), 0.3);
    P.line('yellow', [xv, lz - q], [xv, lane + q], 0.3);
    for (const s3 of [-1, 1]) P.poly('yellow', P.arcPts(xv + s3 * q, lane + q, q, s3 < 0 ? 0 : Math.PI, s3 < 0 ? -Math.PI / 2 : Math.PI * 1.5, 8), 0.3);
  }
  P.line('yellow', [r.link[1], r.z0 - 100], [r.link[1], r.z1 - 2], 0.3);
  P.line('white', [r.x0 + 2, r.z0 - 2], [r.x1 - 2, r.z0 - 2], 0.2);
}

/** The school's own trainers: some on their tie-downs with the crew about, and two always taxiing, round the ramp's lane
 *  and the apron's on the painted lines (buildAcademyRamp), stopping on the way out for the run-up checks. (The airside
 *  view opens on this ramp, and the airliners never come by it.) */
function schoolTrainers(M) {
  const r = L.acad.ramp, x = r.link[1], lz = r.z0 - 100, lane = L.apron.lane, q = 16, w = x - 36, e = x + 36;
  const plane = () => place(fit(M('c180'), 'x', 7.8, Math.PI), 0, 0);
  // parked, nose to the lane (the tie-downs: every 15 m from x0 + 18, in two rows)
  for (const [row, k] of [[1, 0], [1, 1], [1, 4], [0, 1], [0, 3], [0, 4]]) {
    const p = plane(); p.position.set(r.x0 + 18 + k * 15, 0, r.z0 - [40, 75][row] - 3); p.rotation.y = Math.PI / 2;
    trafficAgent(p, { kind: 'aircraft', r: 5, half: 5.5 });
  }
  rampCrew(M, [[r.x0 + 21, r.z0 - 84, 2.4], [r.x0 + 37.5, r.z0 - 72, -1.9], [r.x0 + 73, r.z0 - 85, 0.4]]);
  const disc = new THREE.MeshBasicMaterial({ color: 0x20242a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const loop = route(x, lane).line(w + q, lane, { v: 6 }).arc(w + q, lane + q, q, -Math.PI / 2, -Math.PI, { v: 4 })
    .line(w, lz - q, { v: 5 }).arc(w + q, lz - q, q, Math.PI, Math.PI / 2, { v: 4 }).line(e - q, lz, { v: 5 })
    .arc(e - q, lz - q, q, Math.PI / 2, 0, { v: 4 }).line(e, lane + q, { v: 5 }).arc(e - q, lane + q, q, 0, -Math.PI / 2, { v: 4 }).line(x, lane, { v: 6 }).build();
  const HOLD = 9, EASE = 3, T = loop.dur + HOLD + EASE, at = loop.timeWhere((p) => p[0] > x && p[2] > lz - 1);   // (on the ramp's lane, midway)
  for (const off of [0, 0.5]) {
    const p = plane(), prop = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24).rotateY(Math.PI / 2), disc);
    prop.position.set(3.85, 1.25, 0); p.add(prop);
    trafficAgent(p, { kind: 'aircraft', r: 5, half: 5.5 });
    airMover((t) => {
      const u = (t + off * T) % T, a = u - at;
      // (it slows to its stop and pulls away again, over EASE seconds either side)
      const tau = a < -EASE ? u + EASE / 2 : a < 0 ? at - a * a / EASE / 2 : a < HOLD ? at : a < HOLD + EASE ? at + (a - HOLD) ** 2 / EASE / 2 : u - HOLD - EASE / 2;
      loop.at(tau % loop.dur, p);
    });
  }
}

/** In front of the hangars: a business jet taxiing in and round on the painted lines, a tug and a fuel truck about their
 *  work the other half of the way round (the airliners never come this far west) */
function hangarTraffic(M) {
  const m = L.mro, [h1, h2] = m.xs, lane = L.apron.lane, zf = m.doorZ - 32, q = 18, c = 12;
  // up hangar 2's centreline, west along the lane, down hangar 1's, and back east past the doors
  const mid = (h1 + h2) / 2, loop = route(mid, lane).line(h1 + q, lane, { v: 6 }).arc(h1 + q, lane + q, q, -Math.PI / 2, -Math.PI, { v: 4 })
    .line(h1, zf - c, { v: 4 }).arc(h1 + c, zf - c, c, Math.PI, Math.PI / 2, { v: 3 }).line(h2 - c, zf, { v: 5 })
    .arc(h2 - c, zf - c, c, Math.PI / 2, 0, { v: 3 }).line(h2, lane + q, { v: 4 }).arc(h2 - q, lane + q, q, 0, -Math.PI / 2, { v: 4 }).line(mid, lane, { v: 6 }).build();
  for (const [off, obj, kind] of [[0, fit(M('vlj'), 'x', 10.6, -Math.PI / 2), 'aircraft'], [0.42, fit(M('pushback'), 'y', 2.6, Math.PI / 2), 'vehicle'], [0.6, fit(M('fueltruck'), 'x', 11, Math.PI / 2), 'vehicle']]) {
    place(obj, 0, 0);
    trafficAgent(obj, { kind, r: 5.5, half: kind === 'aircraft' ? 5.5 : 1.4 });
    (kind === 'aircraft' ? airMover : (f) => movers.push(f))((t) => loop.at((t + off * loop.dur) % loop.dur, obj));
  }
}

// ---------------------------------------------------------------- airport services
/** Fire station (on a link to taxiway A so the tenders reach the runway fast), fuel farm, generator yard and the
 *  surveillance radar (a lattice tower with its antenna turning on top, out on the north side of the field). */
function buildServices(M, P) {
  const S = L.services;
  // fire station: 50 m long, bays facing the taxiway, squashed to a real 13 m
  const fs = fit(M('firestation'), 'z', 50);
  fs.scale.y = 13 / fs.userData.size.y;
  place(fs, S.fire.x, S.fire.z, Math.PI / 2);
  P.line('yellow', [S.fire.x, S.fire.z - 14], [S.fire.x, L.twy.z + L.twy.w / 2], 0.3);
  P.decal(P.textBox('FIRE', '#ffffff', '#c0262a'), S.fire.x, S.fire.z - 22, 6, 2.4, Math.PI);
  // fuel farm and its bund wall, generator yard beside it
  place(fit(M('fuel'), 'x', 50), S.fuel.x, S.fuel.z, 0);
  area(S.fuel.x - 34, S.fuel.x + 34, S.fuel.z - 34, S.fuel.z + 34, MAT.road, 0.025, 8);
  place(fit(M('generator'), 'x', 26), S.gen.x, S.gen.z, Math.PI);
  area(S.gen.x - 18, S.gen.x + 18, S.gen.z - 18, S.gen.z + 18, MAT.apron, 0.025, 7.5);
  // radar: tower then the turning antenna on its platform
  const tower = place(fit(M('radarbottom'), 'y', 30), S.radar.x, S.radar.z);
  const head = fit(M('radartop'), 'x', 8.5);
  const spin = new THREE.Group();
  spin.add(head);
  spin.position.set(S.radar.x, tower.userData.size.y - 0.6, S.radar.z);
  scene.add(spin);
  movers.push((t) => { spin.rotation.y = t * (Math.PI * 2 / 4.8); }); // one turn every 4.8 s, like an ASR
  P.fill('white', P.arcPts(S.radar.x, S.radar.z, 16, 0, Math.PI * 2, 32));
}

// ---------------------------------------------------------------- airside fence
/** The airport perimeter fence: chain-link on posts with barbed wire, right round the airfield (along the edges of
 *  L.active, where the ground is flat) and along the landside boundary, where the buildings themselves close the gaps. */
/** The airside perimeter as a polyline from the landside boundary in the west, round the field, back to it in the
 *  east, with a bay out round each approach light system; `inset` moves it inward (for the perimeter road). */
function perimeter(inset = 0) {
  const A = L.active, z = L.fenceZ, rz = L.rwy.z, bayX = L.rwy.x1 + 12 + 900 + 45, bayZ = 46, i = inset;
  return [
    [A.x0 + i, z - i], [A.x0 + i, rz + bayZ - i], [-bayX + i, rz + bayZ - i], [-bayX + i, rz - bayZ + i], [A.x0 + i, rz - bayZ + i],
    [A.x0 + i, A.z0 + i], [A.x1 - i, A.z0 + i],
    [A.x1 - i, rz - bayZ + i], [bayX - i, rz - bayZ + i], [bayX - i, rz + bayZ - i], [A.x1 - i, rz + bayZ - i], [A.x1 - i, z - i],
  ];
}
/** the perimeter road: a 6 m patrol road just inside the fence, all the way round, past the approach lights */
function perimeterRoad(P) {
  // mown grass inside the two approach-light bays (outside the terrain, which ends at the main fence)
  const bayX = L.rwy.x1 + 12 + 900 + 45;
  for (const s2 of [-1, 1]) area(s2 * (L.active.x1 - 2), s2 * bayX, L.rwy.z - 46, L.rwy.z + 46, MAT.grass, 0.02, 6);
  const pts = perimeter(9);
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = Math.sign(bx - ax) * 3, dz = Math.sign(bz - az) * 3;
    const c = line3([[ax - dx, az - dz], [bx + dx, bz + dz]]);     // each run overlaps the corner, so they join
    roadStrip(c, 6, MAT.highway, 0.034, 8);
    curveLine(P, c, 2.6, { w: 0.12 }); curveLine(P, c, -2.6, { w: 0.12 });
  }
}
/** The airside service road: a 7 m two-lane road just inside the landside fence, linking the terminal to the
 *  hangars (west), the control tower and the cargo terminal (east), and carrying on at both ends into the perimeter
 *  road. White edge lines and a dashed white centreline (airside road practice); where it crosses the school's ramp
 *  it is paint only. The tower and hangar gate roads cross it. Two ops vehicles run along it, keeping left. */
function serviceRoad(M, P) {
  const z = SERVICE_Z, W = 7, ramp = L.acad.ramp;
  const paint = (c) => { curveLine(P, c, W / 2 - 0.4, { w: 0.15 }); curveLine(P, c, -(W / 2 - 0.4), { w: 0.15 }); curveLine(P, c, 0, { dash: 3, gap: 3 }); };
  const road = (c) => { roadStrip(c, W, MAT.highway, 0.034, 8); paint(c); };
  // west: from the perimeter road's corner, past the hangar gate road, to the school's ramp; then painted across the
  // ramp and up to the terminal's north-west corner
  road(line3([[-1844, z], [ramp.x0, z]]));
  const west = line3([[ramp.x0, z], [-130, z], [-104, z - 2], [-94, z - 10], [-91, AIR_FACE - 2]]);
  paint(west);
  // east: off the terminal apron at its east end, past the tower, into the cargo apron west of the shed
  const east = line3([[92, AIR_FACE - 4], [95, z - 10], [106, z], [330, z], [358, z - 3], [372, z - 12], [377, AIR_FACE - 6]]);
  road(east);
  // and on from the cargo apron's east side to the perimeter road
  road(line3([[563, AIR_FACE - 6], [567, z - 12], [580, z], [1844, z]]));

  // ops vehicles: out on the left lane, a pause, back on the other, a pause
  const runs = [
    { pts: [[-91, AIR_FACE - 4], [-94, z - 10], [-106, z - 1.5], [-140, z], [-270, z], [-281, z - 6], [-283, z - 16], [-283, -30]], car: 'vehicle6', off: 0 },
    { pts: [[94, AIR_FACE - 6], [96, z - 10], [108, z], [236, z], [243, z - 6], [245, z - 16], [245, -36]], car: 'vehicle9', off: 20 },
    { pts: [[94, AIR_FACE - 6], [96, z - 10], [108, z], [330, z], [358, z - 3], [372, z - 12], [378, AIR_FACE - 10], [384, -40]], car: 'vehicle8', off: 55 },
  ];
  later.push(() => { for (const r of runs) {
    // one closed loop: out on the left lane, a tight turn at the far end, back on the other lane, turn at home
    const c = line3(r.pts), pts = [...offsetPts(c, 1.75, 4), ...offsetPts(c, -1.75, 4).reverse()];
    const loop = new THREE.CatmullRomCurve3(pts.map(([x, z2]) => new THREE.Vector3(x, 0, z2)), true, 'centripetal');
    const car = place(fit(models[r.car].scene, 'x', VEH[r.car][0], VEH[r.car][1]), ...r.pts[0]);
    const T = loop.getLength() / 8;
    const p3 = new THREE.Vector3(), t3 = new THREE.Vector3();
    drive(car, (t) => {
      const f = ((t + r.off) % T) / T;
      loop.getPointAt(f, p3); loop.getTangentAt(f, t3);
      car.position.set(p3.x, 0, p3.z); car.rotation.y = heading(t3.x, t3.z);
    }, { half: 1, r: 2.4 });
  } });
}
function buildFence() {
  const z = L.fenceZ, A = L.active;
  const gaps = [[-L.term.len / 2 - 2, L.term.len / 2 + 2], [L.acad.x - 15, L.acad.x + 15], [L.cargo.x - L.cargo.len / 2 - 2, L.cargo.x + L.cargo.len / 2 + 2],
    ...L.branches.filter((b) => b.to !== 'cargo').map((b) => [b.x - b.w / 2 - 0.5, b.x + b.w / 2 + 0.5])];   // gates
  const segs = [];
  let x = A.x0;
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) { segs.push([[x, z], [a, z]]); x = b; }
  segs.push([[x, z], [A.x1, z]]);
  // round the field, out round both approach light systems (the fence protects them too)
  const ring = perimeter(0);
  for (let i = 1; i < ring.length; i++) segs.push([ring[i - 1], ring[i]]);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(150,156,160,1)'; g.lineWidth = 2;
  for (let k = -64; k < 128; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO;
  const mesh = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 });
  const panels = [], wire = [], posts = [];
  for (const [[ax, az], [bx, bz]] of segs) {
    const len = Math.hypot(bx - ax, bz - az), yaw = heading(bx - ax, bz - az), cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const pg = new THREE.PlaneGeometry(len, 2.6);
    const uv = pg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.9, uv.getY(i) * 2.6 / 0.9);
    pg.translate(0, 1.3, 0).rotateY(yaw).translate(cx, 0, cz);
    panels.push(pg);
    for (let k = 0; k < 3; k++) wire.push(new THREE.BoxGeometry(len, 0.02, 0.02).translate(0, 2.75 + k * 0.14, -k * 0.08).rotateY(yaw).translate(cx, 0, cz));
    for (let d = 0; d <= len; d += 3) posts.push([ax + (bx - ax) * d / len, az + (bz - az) * d / len]);
  }
  scene.add(new THREE.Mesh(mergeGeometries(panels), mesh));
  scene.add(new THREE.Mesh(mergeGeometries(wire), new THREE.MeshStandardMaterial({ color: 0x6a6e72, metalness: 0.6 })));
  const pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.05, 3.1, 6).translate(0, 1.55, 0), new THREE.MeshStandardMaterial({ color: 0x8d9298, metalness: 0.6, roughness: 0.5 }), posts.length);
  posts.forEach(([px, pz], i) => pm.setMatrixAt(i, _m.makeTranslation(px, 0, pz)));
  scene.add(pm);
}

// ---------------------------------------------------------------- roads
// Indian highway practice (after the reference photos): smooth grey asphalt, white solid edge lines, white dashed
// lane lines, a raised median with black-and-white kerbs and palms. Curves are splines, so every road is continuous.
MAT.highway = pbr('aerial_asphalt_01', { color: 0xa3a3a1, normalScale: 0.5 });
const KERBS = [];                                       // [x, z, yaw, white]
/** points along a curve (THREE.Curve in the XZ plane, y ignored) offset sideways by `off` (left of travel = +) */
function offsetPts(curve, off, step = 2) {
  const len = curve.getLength(), n = Math.max(2, Math.ceil(len / step)), out = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    curve.getPointAt(i / n, p); curve.getTangentAt(i / n, t);
    out.push([p.x + t.z * off, p.z - t.x * off]);   // left normal of (tx, tz) is (tz, -tx)
  }
  return out;
}
/** a road surface along a curve, w metres wide, with UVs that run along it */
function roadStrip(curve, w, mat = MAT.highway, y = 0.03, tile = 10) {
  if (w >= 3) NET.push([offsetPts(curve, 0), w, 'road']);
  const L2 = offsetPts(curve, w / 2), R2 = offsetPts(curve, -w / 2), n = L2.length;
  const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    if (i) s += Math.hypot(L2[i][0] + R2[i][0] - L2[i - 1][0] - R2[i - 1][0], L2[i][1] + R2[i][1] - L2[i - 1][1] - R2[i - 1][1]) / 2;
    pos.set([L2[i][0], y, L2[i][1], R2[i][0], y, R2[i][1]], i * 6);
    uv.set([0, s / tile, w / tile, s / tile], i * 4);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { g.index.array.reverse(); g.computeVertexNormals(); }
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
  return m;
}
/** solid or dashed paint along a curve at a sideways offset */
function curveLine(P, curve, off, { col = 'white', w = 0.15, dash = 0, gap = 0 } = {}) {
  const pts = offsetPts(curve, off, 1);
  if (!dash) return P.poly(col, pts, w);
  let acc = 0, on = true, seg = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (on) seg.push(pts[i]);
    if (acc >= (on ? dash : gap)) { if (on) P.poly(col, seg, w); acc = 0; on = !on; seg = [pts[i]]; }
  }
}
/** a kerb of alternating black and yellow stones (1 m) along a curve's offset line, broken wherever skip(x, z) says
 *  (junction mouths, crossings): roads run on, kerbs stop */
function kerbAlong(curve, off, skip = null) {
  const pts = offsetPts(curve, off, 1);
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], x = (ax + bx) / 2, z = (az + bz) / 2;
    if (skip?.(x, z)) continue;
    KERBS.push([x, z, Math.atan2(-(bz - az), bx - ax), i % 2]);
  }
}
const inRange = (v, ranges) => ranges.some(([a, b]) => v > a && v < b);
function flushKerbs() {
  const g = new THREE.BoxGeometry(1, 0.22, 0.3).translate(0, 0.11, 0);
  const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.8 }), KERBS.length);
  const c = new THREE.Color();
  KERBS.forEach(([x, z, yaw, w], i) => {
    m.setMatrixAt(i, _m.makeRotationY(yaw).setPosition(x, 0, z));
    m.setColorAt(i, c.setHex(w ? 0xe4a400 : 0x1d1e20));   // (black and yellow, as the divider)
  });
  m.receiveShadow = true;
  scene.add(m);
}
const line3 = (pts) => new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');

// ---------------------------------------------------------------- the loading screen's map
// The loading screen (streets.js) draws exactly what the 3D scene lays, so that at the hand-over every line lands on
// its road: each road as it's laid (roadStrip here, the town's streets in city.js), the facility roads, and the
// airfield (runway, taxiway A and its links, the aprons and their taxilanes, the terminal). The loading screen can't
// wait for the scene to be built, so the set is saved in data/streets_3d.json; with ?debug the live set is checked
// against the file after the build, and a warning says when it needs saving again (copy(JSON.stringify(
// __dbg.streetNet())) in the console, into that file).
const NET = [];   // [[x, z] points, width (m), tone]
const LANDMARKS = [];   // the airport's buildings and the school (their footprints go on the loading screen's map)
function streetNet() {
  const out = [], rd = (v) => Math.round(v * 10) / 10;
  const add = (pts, w, tone) => {
    // drop points closer than 6 m to the last one kept (straight runs need only their ends; curves keep their shape)
    const keep = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [x, z] = pts[i], [lx, lz] = keep[keep.length - 1];
      if (i === pts.length - 1 || Math.hypot(x - lx, z - lz) > 6) keep.push(pts[i]);
    }
    if (keep.length > 1) out.push([tone, rd(w), ...keep.flatMap(([x, z]) => [rd(x), rd(z)])]);
  };
  for (const [pts, w, tone] of NET) add(pts, w, tone);
  for (const [pts, w] of TOWN_CITY?.roadNet ?? []) add(pts, w, 'road');
  const edge = L.road.z - L.road.w / 2;
  for (const b of L.branches) add([[b.x, edge], [b.x, b.to === 'cargo' ? edge - 12 : b.to === 'mro' ? L.mro.doorZ + 45 : L.tower.z + 24]], b.w, 'road');
  // the airfield
  const rz = L.rwy.z, tw = L.twy.z, ap = L.apron;
  add([[L.rwy.x0, rz], [L.rwy.x1, rz]], L.rwy.w, 'runway');
  add([[L.twy.x0, tw], [L.twy.x1, tw]], L.twy.w, 'airport');
  for (const [, x] of L.rwyLinks) add([[x, rz], [x, tw]], L.twy.w, 'airport');
  for (const x of [140, L.cargo.link[1], L.mro.link[1], L.acad.ramp.link[1]]) add([[x, tw], [x, ap.z0]], 18, 'airport');
  const rect = (x0, x1, z0, z1, w = 2) => add([[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]], w, 'airport');
  rect(ap.x0, ap.x1, ap.z0, AIR_FACE); rect(L.cargo.apron[0], L.cargo.apron[1], ap.z0, AIR_FACE);
  rect(L.mro.apron[0], L.mro.apron[1], ap.z0, L.mro.doorZ); rect(L.acad.ramp.x0, L.acad.ramp.x1, L.acad.ramp.z1, L.acad.ramp.z0);
  add([[ap.x0, ap.lane], [ap.x1, ap.lane]], 3, 'airport');
  add([[L.cargo.x - 58, ap.lane], [L.cargo.x + 58, ap.lane]], 3, 'airport');
  rect(-L.term.len / 2, L.term.len / 2, AIR_FACE, LAND_FACE, 3);
  // the buildings, as rectangles on the ground [x, z, yaw, w, d]: the town's, then the airport's and the school
  // (tone 1: drawn a little brighter)
  const feet = (TOWN_CITY?.footprints() ?? []).map(([x, z, yaw, w, d]) => [rd(x), rd(z), +yaw.toFixed(3), rd(w), rd(d), 0]);
  const bx = new THREE.Box3(), c3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  for (const o of LANDMARKS) { bx.setFromObject(o).getCenter(c3); bx.getSize(s3); feet.push([rd(c3.x), rd(c3.z), 0, rd(s3.x), rd(s3.z), 1]); }
  // the airport chart: runway numbers, taxiway letters, the stands (number, aircraft nose to the building), place names
  const mid = (rz + tw) / 2, lk = (tw + ap.z0) / 2, noseZ = AIR_FACE - 14;
  const chart = {
    rwy: [L.rwy.x0, L.rwy.x1, rz, L.rwy.w, '09', '27'],
    letters: [...[-1000, -400, 330, 1050].map((x) => ['A', x, tw]), ...L.rwyLinks.map(([n, x]) => [n, x, mid]),
      ['B2', 140, lk], ['C', L.cargo.link[1], lk], ['H', L.mro.link[1], lk], ['K', L.acad.ramp.link[1], lk]],
    stands: [[-55, noseZ, '21'], [0, noseZ, '22'], [55, noseZ, '23'], [105, noseZ, 'R1'], [160, noseZ, 'R2'],
      [L.cargo.x - 40, noseZ, 'C1'], [L.cargo.x + 40, noseZ, 'C2']],
    // [text, x, z, label offset dx, dy (px), the school?]
    names: [['Maintenance hangars', L.mro.xs[0] + 39, L.mro.doorZ, -40, -88], ['Terminal', 0, AIR_FACE - 2, 0, -128], ['ATC tower', L.tower.x, L.tower.z, 46, -112],
      ['Cargo terminal', L.cargo.x, AIR_FACE - 2, 30, -122], ['AviationSpot360 Ground School', L.acad.x, L.acad.z, -70, 150, 1]],
    // the landing that stands for the load's progress: in from the east on 27, touching down, rolling out
    land: [1900, 1050, 620, rz],
  };
  return { v: 2, lines: out, feet, chart };
}

// ---------------------------------------------------------------- landside: roads, kerb, car parks, traffic
// Main road: a dual carriageway along x at L.road.z, 24 m: a 3 m raised median, then on each side two 3.5 m lanes
// and a paved shoulder. India keeps left, so eastbound (+x) runs on the north carriageway (-z), westbound on the south.
const LANE = { inner: 3.85, outer: 7.35 };
// The terminal loop: leaves the eastbound carriageway west of the terminal, curves up to the departures kerb, runs
// along it and curves back down to rejoin the main road east of the terminal (one way, eastbound).
function terminalLoop() {
  const zL = L.road.z - LANE.outer, kz = L.kerb.z1 - 3;
  return line3([[-460, zL], [-260, zL], [-128, zL], [-104, zL - 3], [-90, zL - 11], [-80, kz + 2], [-64, kz],
    [64, kz], [80, kz + 2], [90, zL - 11], [104, zL - 3], [128, zL], [260, zL], [460, zL]]);
}
function buildLandside(M, P) {
  const rz = L.road.z, kerbMid = (L.kerb.z0 + L.kerb.z1) / 2, pk = L.park;

  // ---- main road
  const main = line3([[-2600, rz], [2600, rz]]);
  roadStrip(main, L.road.w);
  const ac0 = L.acad.x;
  const BR = L.branches;
  for (const s of [-1, 1]) {
    curveLine(P, main, s * 2.1);                                   // median-side edge line
    curveLine(P, main, s * 5.6, { dash: 3, gap: 4.5 });           // lane line
    if (!ROADS_NEW) curveLine(P, main, s * 9.1, { w: 0.2 });       // outer edge line, shoulder beyond (roads_new.js breaks it at the mouths)
  }
  const MO = roadMouths(L);
  // edge kerbs, open at every junction mouth and crossing: north side (offset +12 is north of a +x road)
  kerbAlong(main, 12, (x) => inRange(x, [[-136, -94], [94, 136], [ac0 - 66, ac0 - 36], ...BR.map((b) => [b.x - b.w / 2 - 9, b.x + b.w / 2 + 9])]));
  kerbAlong(main, -12, (x) => inRange(x, ROADS_NEW ? MO.south : [[-40, 8], ...L.access.map((a) => [a.x - 9, a.x + 9])]));
  // the central divider: a continuous concrete barrier of the New Jersey profile (a sloped foot, a near-vertical upper
  // face), painted in the black and yellow blocks of Indian road dividers, half a metre each, unbroken from junction to
  // junction and open only at the gaps. (It was the "Road Divider Indian Version" model laid segment after segment:
  // each segment's sloped ends left a notch between neighbours, so it read as a row of separate blocks.)
  const gaps = [[-12, 12], [L.access[0].x - 12, L.access[0].x + 12], [L.access[1].x - 12, L.access[1].x + 12], ...(ROADS_NEW ? medianCuts(L) : [])].sort((a, b) => a[0] - b[0]);
  const runs = [];   // [x0, x1]: the divider's stretches between the gaps
  let x = -2600;
  for (const [a, b] of [...gaps, [2600, 2600]]) { if (a > x) runs.push([x, a]); x = Math.max(x, b); }
  const stripe = document.createElement('canvas'); stripe.width = 64; stripe.height = 8;
  const sg = stripe.getContext('2d'); sg.fillStyle = '#e49400'; sg.fillRect(0, 0, 32, 8); sg.fillStyle = '#1d1e20'; sg.fillRect(32, 0, 32, 8);
  const stripeTex = new THREE.CanvasTexture(stripe); stripeTex.colorSpace = THREE.SRGBColorSpace; stripeTex.wrapS = THREE.RepeatWrapping;
  stripeTex.anisotropy = MAX_ANISO; stripeTex.generateMipmaps = true;
  const painted = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.7 });
  // the profile across the barrier (half-width, height), metres: a 0.6 m foot, a 7.5 cm kerb, the slope to 0.33 m,
  // then the upper face to a 0.16 m top at 0.8 m
  const prof = [[0.3, 0], [0.3, 0.075], [0.2, 0.33], [0.08, 0.8]];
  const shape = new THREE.Shape();
  shape.moveTo(-prof[0][0], 0);
  for (const [hw, y] of prof) shape.lineTo(hw, y);
  for (const [hw, y] of [...prof].reverse()) shape.lineTo(-hw, y);
  for (const [x0, x1] of runs) {
    if (x1 - x0 < 1) continue;
    const len = x1 - x0, g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false, curveSegments: 1 });
    // (extruded along +z: turned to run along +x, from x0; the stripes by the distance along it, 1 m a yellow-black pair)
    g.rotateY(Math.PI / 2).translate(x0, 0, rz);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) - x0, pos.getY(i));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, painted);
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }

  // ---- terminal loop and the departures kerb
  const loop = terminalLoop();
  roadStrip(loop, 7.5, MAT.highway, 0.032);
  surface(140, L.kerb.z1 - L.kerb.z0, 0, kerbMid, MAT.highway, 0.031, 10);      // kerb apron: drop-off lanes
  const kerbRoad = line3([[-66, kerbMid], [66, kerbMid]]);
  curveLine(P, kerbRoad, 0, { dash: 3, gap: 3 });
  curveLine(P, kerbRoad, 5.6, { w: 0.2 }); curveLine(P, kerbRoad, -5.6, { w: 0.2 });
  // the curves' edges and kerbs, and the chevroned gore where each slip leaves the main road
  const slipIn = line3([[-128, rz - LANE.outer], [-104, rz - LANE.outer - 3], [-90, rz - LANE.outer - 11], [-80, L.kerb.z1 + 1], [-64, L.kerb.z1 - 3]]);
  const slipOut = line3([[64, L.kerb.z1 - 3], [80, L.kerb.z1 + 1], [90, rz - LANE.outer - 11], [104, rz - LANE.outer - 3], [128, rz - LANE.outer]]);
  const onMain = (_x, z) => z > rz - 12.5;                       // no kerb where a slip still runs on the main road
  for (const c of [slipIn, slipOut]) {
    if (ROADS_NEW) slipMarkings({ P, curve: c, L, offsetPts });   // (the diverge and merge marked as such: roads_new.js)
    else { curveLine(P, c, 3.4, { w: 0.2 }); curveLine(P, c, -3.4, { w: 0.2 }); }
    kerbAlong(c, 3.9, onMain); kerbAlong(c, -3.9, onMain);
  }
  kerbAlong(line3([[-70, L.kerb.z0 - 0.3], [70, L.kerb.z0 - 0.3]]), 0);
  kerbAlong(line3([[-64, L.kerb.z1 + 0.3], [64, L.kerb.z1 + 0.3]]), 0);
  // the forecourt: paving from the terminal's doors to the kerb, and a paved island between the kerb and the main road
  const paving = pbr('rectangular_paving', { color: 0xdcd6cc, normalScale: 0.5 });
  area(-L.term.len / 2, L.term.len / 2, LAND_FACE - 3, L.kerb.z0, paving, 0.04, 3);
  area(-64, 64, L.kerb.z1, rz - 12, paving, 0.036, 3);
  // pick-up shelters on the island beyond the kerb lanes
  for (const x of [-45, 0, 45]) place(fit(M('pickup'), 'z', 20), x, L.kerb.z1 + 3.2, Math.PI / 2);

  // ---- the big car park south of the road, its access road curving in from the westbound carriageway
  area(pk.x0, -pk.gap, pk.z0, pk.z1, MAT.park, 0.032, 12);
  area(pk.gap, pk.x1, pk.z0, pk.z1, MAT.park, 0.032, 12);
  const pkIn = ROADS_NEW ? line3([[0, rz + L.road.w / 2], [0, pk.z1 + 8]])   // (the newer layout: square to the main road, roads_new.js)
    : line3([[-30, rz + LANE.outer], [-10, rz + 12], [0, rz + 18], [0, pk.z1 + 8]]);   // between the two lots
  roadStrip(pkIn, 8, MAT.highway, 0.033);
  // (the newer layout leaves the lots open to it: the cars drive in off it, which kerbs the length of it stopped)
  const pkKerb = (_x, z) => z < rz + 12.5 || (ROADS_NEW && z > pk.z0 + 1 && z < pk.z1 - 1);
  kerbAlong(pkIn, 4.3, pkKerb); kerbAlong(pkIn, -4.3, pkKerb);
  const rows = [];
  for (let z = pk.z0 + 8; z + 5 < pk.z1 - 4; z += 16) rows.push(z, z + 5);
  for (const rz2 of rows) for (let x2 = pk.x0 + 4; x2 <= pk.x1 - 4; x2 += 2.5) if (Math.abs(x2) > pk.gap + 6) P.line('white', [x2, rz2], [x2, rz2 + 5], 0.12);
  for (const sgn of [-1, 1]) {   // each lot kerbed on its three outer sides, open to the access road between them
    const a = sgn * pk.gap, b = sgn * pk.x1;
    kerbAlong(line3([[a, pk.z0], [b, pk.z0]]), 0); kerbAlong(line3([[a, pk.z1], [b, pk.z1]]), 0); kerbAlong(line3([[b, pk.z0], [b, pk.z1]]), 0);
  }

  // ---- the ground school's car park, beside its forecourt, entered from the eastbound carriageway
  const ac = L.acad, ap = { x0: ac.x - 66, x1: ac.x - 20, z0: ac.z + 4, z1: rz - L.road.w / 2 - 3 };
  area(ap.x0, ap.x1, ap.z0, ap.z1, MAT.park, 0.034, 12);
  const apIn = line3([[ac.x - 60, rz - LANE.outer], [ac.x - 50, rz - 12], [ac.x - 44, ap.z1 - 2]]);
  roadStrip(apIn, 6.5, MAT.highway, 0.035);
  const apRows = [ap.z0 + 2, ap.z1 - 7];
  for (const z of apRows) for (let x2 = ap.x0 + 2; x2 <= ap.x1 - 2; x2 += 2.5) P.line('white', [x2, z], [x2, z + 5], 0.12);
  for (const e of [[ap.x0, ap.z0, ap.x1, ap.z0], [ap.x0, ap.z0, ap.x0, ap.z1], [ap.x1, ap.z0, ap.x1, ap.z1]]) kerbAlong(line3([[e[0], e[1]], [e[2], e[3]]]), 0);

  // ---- access and city roads (two-lane, straight, marked)
  for (const a of L.access) {
    const c = line3([[a.x, rz + 12], [a.x, rz + 1400]]);
    roadStrip(c, 14, MAT.highway, 0.031);
    if (!ROADS_NEW) { curveLine(P, c, 0, { dash: 3, gap: 4.5 }); curveLine(P, c, 6.2); curveLine(P, c, -6.2); }   // (roads_new.js: broken at the junctions)
  }
  const city = line3([[-2600, L.cityRoad.z], [2600, L.cityRoad.z]]);
  roadStrip(city, 14, MAT.highway, 0.031);
  if (!ROADS_NEW) { curveLine(P, city, 0, { dash: 3, gap: 4.5 }); curveLine(P, city, 6.2); curveLine(P, city, -6.2); }

  later.push(() => {
  // ---- vehicles: full detail where you see them close (main road, kerb, the school), light LODs elsewhere
  // (the supplied cars and the Sand3D ones: hatchbacks, sedans, SUVs, a pickup, a van)
  const CARS = ['vehicle1', 'vehicle2', 'vehicle3', 'vehicle6', 'vehicle7', 'vehicle8', 'vehicle9',
    'car_sedan2', 'car_sedan3', 'car_suv', 'car_suv2', 'car_pickup', 'car_van'];
  const pick = (list) => list[(rnd() * list.length) | 0];
  const taxi = () => (rnd() < 0.5 ? 'vehicle7' : 'car_taxi'), rick = () => (rnd() < 0.6 ? 'car_auto' : 'vehicle4');
  const SLOW = { vehicle4: 0.6, car_auto: 0.6, car_scooter: 0.75 };
  // (filming, ?record: every vehicle at full detail, all the time. A moving car swapped from its light LOD (a box with
  // its sides photographed on, blocky from an angle) to its model as the camera came near, and in the film a van-like
  // box turned into a car on the main road. Cost is no matter there)
  const FULL = !!REC, lod = (v) => (FULL ? '' : v);
  const placed = [];   // [type, variant, x, z, yaw] (airside, BOXES: the roads and car parks are far off, light cars only)
  // terminal kerb: taxis, a police car, private cars dropping off
  for (let x2 = -60; x2 < 60; x2 += 7 + rnd() * 5) placed.push([rnd() < 0.4 ? taxi() : pick(CARS), '', x2, L.kerb.z0 + 2.2, 0]);
  placed.push(['vehicle5', '', 62, L.kerb.z0 + 2.2, 0]);
  // the school's car park: full detail, it's on the walk in
  for (const z of apRows) for (let x2 = ap.x0 + 3.25; x2 <= ap.x1 - 3; x2 += 2.5) if (rnd() < 0.7) placed.push([pick(CARS), '', x2, z + 2.5, z === apRows[0] ? Math.PI / 2 : -Math.PI / 2]);
  // the big car park: light LODs
  for (const rz2 of rows) for (let x2 = pk.x0 + 5.25; x2 <= pk.x1 - 5; x2 += 2.5) if (Math.abs(x2) > pk.gap + 7 && rnd() < 0.72) placed.push([pick(CARS), lod('_lod'), x2, rz2 + 2.5, rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2]);

  // moving traffic: straight lanes, plus cars going round the terminal loop
  const lanes = [
    // (busier than it was: about a car every 90 m a lane on the main road, nearer 60 m in its slow lanes)
    { a: [-2400, rz - LANE.inner], b: [2400, rz - LANE.inner], n: 52, v: 17, v0: '' },          // eastbound
    { a: [-2400, rz - LANE.outer], b: [2400, rz - LANE.outer], n: 76, v: 13, v0: '' },
    { a: [2400, rz + LANE.inner], b: [-2400, rz + LANE.inner], n: 52, v: 17, v0: '' },          // westbound
    { a: [2400, rz + LANE.outer], b: [-2400, rz + LANE.outer], n: 76, v: 13, v0: '' },
    ...L.access.flatMap((r) => [
      // (India keeps left: southbound, away from the main road, on the east half; the earlier layout had them on the right)
      { a: [r.x + (ROADS_NEW ? 3.4 : -3.4), rz + 14], b: [r.x + (ROADS_NEW ? 3.4 : -3.4), rz + 1400], n: 34, v: 11, rick: 0.3, v0: '_lod' },
      { a: [r.x - (ROADS_NEW ? 3.4 : -3.4), rz + 1400], b: [r.x - (ROADS_NEW ? 3.4 : -3.4), rz + 14], n: 34, v: 11, rick: 0.3, v0: '_lod' },
    ]),
    { a: [-2400, L.cityRoad.z - 3.4], b: [2400, L.cityRoad.z - 3.4], n: 44, v: 10, rick: 0.4, v0: '_lod' },
    { a: [2400, L.cityRoad.z + 3.4], b: [-2400, L.cityRoad.z + 3.4], n: 44, v: 10, rick: 0.4, v0: '_lod' },
  ];
  const cars = [];
  for (const ln of lanes) {
    const len = Math.hypot(ln.b[0] - ln.a[0], ln.b[1] - ln.a[1]), yaw = heading(ln.b[0] - ln.a[0], ln.b[1] - ln.a[1]);
    for (let k = 0; k < ln.n; k++) {
      // (autorickshaws, more of them on the town's roads; scooters, as Indian traffic has; the rest cars)
      const r2 = rnd(), type = r2 < (ln.rick ?? 0.08) ? rick() : r2 < (ln.rick ?? 0.08) + 0.12 ? 'car_scooter' : pick(CARS);
      cars.push({ ln, len, yaw, type, variant: lod(ln.v0), s: (k + rnd() * 0.6) / ln.n * len, v: ln.v * (SLOW[type] ?? 0.85 + rnd() * 0.3) });
    }
  }
  const loopLen = loop.getLength();
  for (let k = 0; k < 11; k++) cars.push({ loop: true, len: loopLen, type: rnd() < 0.4 ? taxi() : pick(CARS), variant: '', s: (k / 11) * loopLen, v: 8 + rnd() * 2 });

  // one fleet per (type, detail), sized for everything that may use it: a moving car that drives at full detail near
  // the camera has a place in its type's light LOD fleet too, and swaps between them each frame (see below)
  const counts = {};
  const key = (t, v) => t + v;
  const add = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
  if (BOXES) { for (const c of cars) c.variant = '_lod'; for (const q of placed) q[1] = '_lod'; }
  for (const c of cars) { add(key(c.type, c.variant)); if (!c.variant && !FULL) add(key(c.type, '_lod')); }
  for (const [t, v] of placed) add(key(t, v));
  const fleets = {}, next = {};
  for (const k of Object.keys(counts)) {
    const t = k.replace(/_lod$/, ''), v = k.endsWith('_lod') ? '_lod' : '';
    fleets[k] = makeFleet(fitParts(t, 'x', VEH[t][0], VEH[t][1], v), counts[k], { shadows: !v });
    next[k] = 0;
  }
  // the parked cars take the first places in each fleet; the moving ones fill the rest, every frame
  for (const [t, v, x2, z, r] of placed) fleets[key(t, v)].set(next[key(t, v)]++, x2, z + (rnd() - 0.5) * 0.2, r + (rnd() - 0.5) * 0.05);
  const base = { ...next }, used = {};
  const NEAR2 = 90 * 90;     // within this of the camera (in 3D: from the opening view, 124 m up, none are near) a car is drawn at full detail
  const p3 = new THREE.Vector3(), t3 = new THREE.Vector3();
  // car following: each lane (and the loop) keeps its order; a car closes up behind the one ahead, never through it
  const groups = new Map();
  for (const c of cars) { const g = c.loop ? 'loop' : c.ln; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); c.cur = c.v; }
  const follow = (dt) => {
    for (const g of groups.values()) {
      g.sort((a, b) => b.s - a.s);
      g.forEach((c, i) => {
        const lead = g[i ? i - 1 : g.length - 1];
        if (lead === c) { c.cur = c.v; return; }
        const gap = i ? lead.s - c.s : lead.s + c.len - c.s;
        const want = gap < 7 ? 0 : gap < 18 ? Math.min(c.v, lead.cur * (gap - 7) / 6) : c.v;
        c.cur += (want - c.cur) * Math.min(1, dt * 3);
        if (gap < 6) c.cur = 0;
      });
    }
  };
  movers.push((_t, dt) => {
    follow(Math.min(dt || 0.016, 0.1));
    for (const k in fleets) used[k] = base[k];
    const cp = camera.position;
    for (const c of cars) {
      c.s = (c.s + Math.max(0, c.cur) * dt) % c.len;
      let x, z, yaw;
      if (c.loop) { loop.getPointAt(c.s / c.len, p3); loop.getTangentAt(c.s / c.len, t3); x = p3.x; z = p3.z; yaw = heading(t3.x, t3.z); }
      else { const u = c.s / c.len, { a, b } = c.ln; x = a[0] + (b[0] - a[0]) * u; z = a[1] + (b[1] - a[1]) * u; yaw = c.yaw; }
      const d2 = (x - cp.x) ** 2 + (z - cp.z) ** 2 + cp.y * cp.y, near = d2 < NEAR2;
      if (!FULL && d2 > 750 * 750) continue;   // (past here a car is a pixel or two: not drawn; filming, every one is, so none pops in)
      const k = key(c.type, FULL || c.variant || near ? c.variant : '_lod');
      fleets[k].set(used[k]++, x, z, yaw);
    }
    for (const k in fleets) { fleets[k].count(used[k]); fleets[k].commit(); }
  });

  });

  // street lights in the median, along the loop and in the car parks
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.12, 0.16, 10, 6).translate(0, 5, 0),
    new THREE.BoxGeometry(0.15, 0.15, 2.4).translate(0, 9.9, 1.1),
    new THREE.BoxGeometry(0.5, 0.18, 0.9).translate(0, 9.8, 2.2),
  ]);
  const poles = [];
  for (let x2 = -2400; x2 <= 2400; x2 += 36) if (!gaps.some(([a, b]) => x2 > a - 3 && x2 < b + 3)) { poles.push([x2, rz, 0]); poles.push([x2 + 0.01, rz, Math.PI]); }
  for (let x2 = pk.x0 + 10; x2 <= pk.x1 - 10; x2 += 32) if (inLot(x2)) for (const rz2 of rows.filter((_r, k) => k % 2)) poles.push([x2, rz2 + 8, 0]);
  const pm = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.5, metalness: 0.6 }), poles.length);
  poles.forEach(([x2, z, r], i) => pm.setMatrixAt(i, _m.makeRotationY(r).setPosition(x2, 0, z)));
  pm.castShadow = true;
  scene.add(pm);

  // trees: verges of the main road (clear of the school's frontage and the loop), car park islands, access roads
  const clear = (x2) => Math.abs(x2 - ac.x + 20) > 50 && !(x2 > -135 && x2 < 135);
  const offMouth = (x2, rs) => !ROADS_NEW || (!inRange(x2, rs) && Math.abs(x2 - FOB_X) > 6);   // (not on a road's mouth, or the footbridge)
  for (let x2 = -2400; x2 <= 2400; x2 += 14 + rnd() * 10) {
    if (clear(x2) && !(x2 > YARD.x0 - 12 && x2 < YARD.x1 + 6) && offMouth(x2, MO.north)) tree(x2, rz - L.road.w / 2 - 5);   // (not in the container yard)
    if (offMouth(x2 + 7, MO.south)) tree(x2 + 7, rz + L.road.w / 2 + 5);
  }
  for (let x2 = pk.x0 + 4; x2 <= pk.x1; x2 += 10) if (Math.abs(x2) > pk.gap + 4) { tree(x2, pk.z0 - 4, false); tree(x2, pk.z1 + 4, false); }
  for (let z = pk.z0; z <= pk.z1; z += 10) { tree(pk.x0 - 5, z, false); tree(pk.x1 + 5, z, false); }
  for (const a of L.access) for (let z = rz + 30; z < rz + 1300; z += 16 + rnd() * 8) { tree(a.x - 11, z); tree(a.x + 11, z + 6); }
  for (const [dx, dz] of [[24, 10], [26, 20], [22, -4], [-70, 0], [-72, 14]]) tree(ac.x + dx, ac.z + dz, false);
  for (let z = ap.z0; z <= ap.z1; z += 8) tree(ap.x0 - 4, z, false);
  for (let x2 = -110; x2 <= 110; x2 += 20) tree(x2, L.kerb.z1 + 6, true); // palms between the kerb and the main road
  // the airfield boundary
  for (let x2 = -1700; x2 <= 1700; x2 += 9 + rnd() * 9) tree(x2, L.rwy.z - 160 - rnd() * 60, false);
  for (let z = L.rwy.z - 200; z < rz; z += 10 + rnd() * 8) { tree(-1700 - rnd() * 40, z, false); tree(1700 + rnd() * 40, z, false); }
  facilityRoads(M, P);
  roadSigns();
  if (ROADS_NEW) buildRoadsNew({ scene, P, L, LANE, movers, pavement, kerbAlong, line3, tree, roadMat: MAT.highway, parkMat: MAT.park, maxAniso: MAX_ANISO });
  flushKerbs();
}

/** Branch roads from the main road (north side) to the facilities: each a short two-lane road with flared mouths,
 *  kerbs, a staff car park or yard, and where it meets the airport fence, a gate with a guard booth and boom barrier. */
function facilityRoads(M, P) {
  const rz = L.road.z, edge = rz - L.road.w / 2, fz = L.fenceZ;
  const boom = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), red = new THREE.MeshStandardMaterial({ color: 0xd0302a, roughness: 0.6 });
  const booth = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.85 }), glass = new THREE.MeshStandardMaterial({ color: 0x5c7790, roughness: 0.15, metalness: 0.4 });
  const gate = (x) => {   // guard booth on the right, a red-and-white boom across the road
    const g = new THREE.Group(); g.position.set(x, 0, fz + 3); scene.add(g);
    const b = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 2.6).translate(7, 1.4, 0), booth); b.castShadow = true; g.add(b);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.9, 2.65).translate(7, 1.9, 0), glass));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 3.2).translate(7, 2.95, 0), booth));
    for (let k = 0; k < 8; k++) g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.12, 0.12).translate(-4.5 + k + 0.5, 1.05, 0), k % 2 ? red : boom));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.1, 0.4).translate(4.6, 0.55, 0), red));
  };
  for (const b of L.branches) {
    if (b.to === 'cargo') {     // straight into the truck yard: a flared mouth through the kerb
      pavement(linkOutline(b.x, edge + 0.5, edge - 12, b.w, 8), MAT.highway, 0.034, 10);
      continue;
    }
    const top = b.to === 'mro' ? 10 : fz;
    pavement(linkOutline(b.x, edge + 0.5, top, b.w, 9), MAT.highway, 0.034, 10);
    P.dashed('white', [b.x, edge - 2], [b.x, top + 4], 0.15, 3, 3);
    kerbAlong(line3([[b.x - b.w / 2 - 0.3, edge - 9], [b.x - b.w / 2 - 0.3, top + 2]]), 0);
    kerbAlong(line3([[b.x + b.w / 2 + 0.3, edge - 9], [b.x + b.w / 2 + 0.3, top + 2]]), 0);
    gate(b.x);
    // and on, inside the fence, to the building itself
    const to = b.to === 'mro' ? L.mro.doorZ + 45 : L.tower.z + 24;
    pavement(linkOutline(b.x, fz + 0.5, to, b.w, 6), MAT.highway, 0.034, 10);
  }
  // the hangars' staff car park, west of their gate, between the fence and the main road
  const mx = L.branches[0].x, p0 = { x0: mx - 75, x1: mx - 8, z0: 12, z1: edge - 4 };
  area(p0.x0, p0.x1, p0.z0, p0.z1, MAT.park, 0.034, 12);
  for (const z of [p0.z0 + 2, p0.z1 - 7]) for (let x = p0.x0 + 2; x <= p0.x1 - 2; x += 2.5) P.line('white', [x, z], [x, z + 5], 0.12);
  for (const e of [[p0.x0, p0.z0, p0.x1, p0.z0], [p0.x0, p0.z0, p0.x0, p0.z1], [p0.x0, p0.z1, p0.x1 - 10, p0.z1]]) kerbAlong(line3([[e[0], e[1]], [e[2], e[3]]]), 0);
  const CARS = ['vehicle1', 'vehicle2', 'vehicle3', 'vehicle6', 'vehicle8', 'vehicle9', 'car_sedan2', 'car_sedan3', 'car_suv', 'car_suv2'];
  // (as light LODs, a fleet per model: the camera never comes near, and at full detail these twenty-odd cars, 60k
  // triangles each, cost as much to draw as the town)
  later.push(() => {
    const spots = {};
    for (const z of [p0.z0 + 2, p0.z1 - 7]) for (let x = p0.x0 + 3.25; x <= p0.x1 - 3; x += 2.5) {
      if (rnd() > 0.6) continue;
      const t = CARS[(rnd() * CARS.length) | 0];
      (spots[t] ||= []).push([x, z + 2.5, z === p0.z0 + 2 ? Math.PI / 2 : -Math.PI / 2]);
    }
    for (const [t, list] of Object.entries(spots)) {
      const fleet = makeFleet(fitParts(t, 'x', VEH[t][0], VEH[t][1], REC ? '' : '_lod'), list.length);   // (filming: full detail)
      list.forEach(([x, z, r], i) => fleet.set(i, x, z, r)); fleet.commit();
    }
  });
}

/** Road signs after Indian practice: green overhead gantries on the main road with white lettering and arrows for
 *  the airport's destinations, and blue roadside direction signs at each branch. */
function roadSigns() {
  const rz = L.road.z;
  const board = (lines, { w, h, bg = '#0b6b3a' }) => {
    const c = document.createElement('canvas'); c.width = Math.round(w * 64); c.height = Math.round(h * 64);
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(8, 8, c.width - 16, c.height - 16);
    g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
    const rowH = (c.height - 24) / lines.length;
    lines.forEach(([txt, arrow], i) => {
      const y = 12 + rowH * (i + 0.5);
      g.font = `700 ${Math.round(rowH * 0.5)}px Arial, sans-serif`; g.textAlign = 'left'; g.fillText(txt, 30, y);
      if (arrow) { g.textAlign = 'right'; g.font = `700 ${Math.round(rowH * 0.62)}px Arial, sans-serif`; g.fillText(arrow, c.width - 30, y); }
    });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 });
  };
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.45, metalness: 0.7 });
  /** an overhead gantry spanning one carriageway, its boards facing traffic coming from `from` (-1: from the west) */
  const gantry = (x, side, from, boards) => {
    const g = new THREE.Group(); scene.add(g);
    const zA = rz + side * 1.8, zB = rz + side * 12.6, H = 7.2;
    for (const z of [zA, zB]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, H + 1.2, 10).translate(x, (H + 1.2) / 2, z), steel); p.castShadow = true; g.add(p); }
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, Math.abs(zB - zA) + 0.6).translate(x, H + 0.9, (zA + zB) / 2), steel));
    let zc = Math.min(zA, zB) + 0.8;
    for (const [lines, w] of boards) {
      const h = 0.95 * lines.length + 0.5, m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), board(lines, { w, h }));
      m.position.set(x + from * 0.3, H - h / 2 + 0.6, zc + w / 2); m.rotation.y = from < 0 ? -Math.PI / 2 : Math.PI / 2;
      m.castShadow = true; g.add(m); zc += w + 0.4;
    }
  };
  // eastbound (north carriageway), approaching the airport from the west; westbound from the east
  gantry(-520, -1, -1, [[[['Aviation Academy', '↖'], ['MRO Hangars', '↖']], 5.2], [[['Departures', '↖'], ['Arrivals', '↖']], 4.6]]);
  gantry(720, 1, 1, [[[['Cargo Terminal', '↗'], ['ATC Tower', '↗']], 5.2], [[['Departures', '↗'], ['Arrivals', '↗']], 4.6]]);
  gantry(70, 1, 1, [[[['Airport Parking', 'P ↙']], 5.0]]);
  // blue direction signs at each branch, on the near verge
  const post = (x, z, lines, rot) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 3.6, 8).translate(0, 1.8, 0), steel));
    const w = 3.4, h = 0.8 * lines.length + 0.4, m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), board(lines, { w, h, bg: '#0d4a9a' }));
    m.position.set(0, 3.6 - h / 2, 0.08); g.add(m);
  };
  const edge = rz - L.road.w / 2;
  // (eastbound traffic on the north carriageway turns left into each branch: the sign faces it, i.e. west)
  for (const b of L.branches) post(b.x - b.w / 2 - 22, edge - 2.5, [[b.label, '↑']], -Math.PI / 2);
  post(L.acad.x - 72, edge - 2.5, [['Aviation Academy', '↑'], ['Visitor Parking', 'P']], -Math.PI / 2);
  post(-150, edge - 2.5, [['Departures', '↑'], ['Arrivals', '↑']], -Math.PI / 2);
}

// ---------------------------------------------------------------- the city: only the supplied building models
/** Hotels and landmark blocks at full detail near the airport, then every plot of a street grid filled with one of
 *  the building models at its real height, instanced: the 6k-triangle LOD within ~800 m, the 900-triangle one beyond.
 *  The odd plot stays open (a park, with trees). */
let CITY_MAP = null, IMPOSTOR_SET = null;
/** the town's ground, round the airport's fence; the fenced rectangle comes back */
function townGround(rz) {
  // city ground (dusty paving) outside the airport fence
  const fence = { x0: -1850, x1: 1850, z0: L.rwy.z - 330, z1: rz + L.road.w / 2 + 30 };
  const urban = pbr('concrete_pavement', { color: 0xc2beb6, normalScale: 0.4 });   // dusty paved grey, not bare earth (the same tone as the plots, so they don't show as patches)
  // break the open ground up: dusty, darker worn and greener patches at two scales, so it never reads as one colour
  urban.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vUW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vUW;
      float uH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float uN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(uH(i), uH(i + vec2(1, 0)), u.x), mix(uH(i + vec2(0, 1)), uH(i + vec2(1, 1)), u.x), u.y); }
      ${TOWN_GLSL}
      ${FIELDS_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float texL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        float n1 = uN(vUW / 160.0), n2 = uN(vUW / 37.0 + 11.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.85, 0.83), smoothstep(0.55, 0.85, n1));      // worn, darker patches (grey, not brown earth)
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.80, 0.92, 0.70), smoothstep(0.7, 0.95, n2) * 0.8); // weedy patches
        diffuseColor.rgb *= 0.94 + 0.12 * n2;
        // the paving photo has a warm cast that read as brown between the buildings: most of the way to neutral grey
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.3);
        // where the town runs out (town.js), the ground is the countryside's fields (outskirts.js), the very same
        // pattern, so the town ends in fields a few blocks out, with a ragged edge, and meets the country without a seam
        float tw = townAt(vUW);
        // the quieter parts of town (towards its edge, where the lots are spread out among gardens): open ground between
        // them is dusty scrub, olive grass worn through to earth in patches, not paving (paved only where it's busy)
        float busyK = smoothstep(0.5, 0.78, tw + (uN(vUW / 41.0) - 0.5) * 0.18);
        vec3 scrub = mix(vec3(0.36, 0.37, 0.22), vec3(0.47, 0.41, 0.3), smoothstep(0.35, 0.75, uN(vUW / 13.0 + 3.0))) * (0.75 + 0.5 * texL);
        diffuseColor.rgb = mix(scrub, diffuseColor.rgb, busyK);
        float tm = smoothstep(0.03, 0.3, tw + (uN(vUW / 23.0) - 0.5) * 0.14);
        vec3 fc = fieldLin(fieldColour(vUW)) * (0.8 + 0.5 * smoothstep(0.05, 0.45, texL * 1.25));
        diffuseColor.rgb = mix(fc, diffuseColor.rgb, tm);`);
  };
  urban.customProgramCacheKey = () => 'urban-ground-3';
  const T = TOWN_BOUNDS;   // (the town and its fringe, town.js; the country beyond is outskirts.js)
  for (const [x0, x1, z0, z1] of [[T.x0, T.x1, fence.z1, T.z1], [T.x0, T.x1, T.z0, fence.z0], [T.x0, fence.x0, fence.z0, fence.z1], [fence.x1, T.x1, fence.z0, fence.z1]]) area(x0, x1, z0, z1, urban, 0.015, 14);
  return fence;
}
let BOX_P = null;
const boxFile = () => (BOX_P ??= fetch('data/boxcity.bin').then((r) => { if (!r.ok) throw new Error('boxcity ' + r.status); return r.arrayBuffer(); }));
/** airside's town: plain boxes standing where the full city's buildings do (boxcity.js) */
function* buildBoxCity(buf) {
  townGround(L.road.z);
  yield;
  TOWN_CITY = yield* boxCitySteps({ scene, buf, roadMat: MAT.highway, tree });
}
const CITY_TREES = [];
function* buildCity(M, P) {
  const rz = L.road.z;
  // (a spot is free for a roadside block when no real street of the map passes within r of it)
  const mapRoads = (CITY_MAP?.roads ?? []).map((r) => { const pts = []; for (let k = 1; k < r.length; k += 2) pts.push([r[k], r[k + 1]]); return { hw: Math.max(4, r[0]) / 2, pts }; });
  const offStreet = (x, z, r) => !mapRoads.some(({ hw, pts }) => pts.some((a, i) => {
    if (!i) return false; const b = pts[i - 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < r + hw;
  }));
  const hero = [
    // airport hotels across the main road from the terminal, fronts to the road
    // (the Sand3D buildings: the hotel, the apartment and office blocks)
    ['building26', 320, rz + 52, Math.PI], ['building25', 470, rz + 60, Math.PI],
    ['building28', 600, rz + 46, Math.PI + 0.1], ['building24', 190, rz + 300, 0.3],
    ['building28', -420, rz + 150, Math.PI], ['building27', 140, rz + 200, 0],
  ];
  // (TOWN_NEW: the real hotels and blocks in their places)
  const HERO_NEW = { building26: 'hotel2', building25: 'hotel3', building28: 'hotel3', building24: 'building12', building27: 'building4' };
  if (TOWN_NEW) hero.forEach((h) => { h[0] = HERO_NEW[h[0]] ?? h[0]; });
  // round the ground school only low-rise (up to about four storeys): a tall landmark near it becomes a low block
  const QUIET_R = 420, quiet = (x, z) => Math.hypot(x - L.acad.x, z - L.acad.z) < QUIET_R;
  const LOW = TOWN_NEW ? ['building10', 'building4', 'building10', 'building9'] : ['building30', 'building31', 'building27'];
  const MID = TOWN_NEW ? ['building4', 'building10', 'building1', 'building9'] : ['building26', 'building28', 'building27', 'building30'];   // (all under 15 m across: they fit the rows; TOWN_NEW: up to 20)
  const LOW_H = TOWN_NEW ? 22 : 16;   // (the real walk-ups are five to six storeys: 18-22 m)
  // The part of the town the opening view looks at (the overview shot's footprint on the ground, as a 2.2:1 window
  // sees it, with a margin): built up densely there, and only there (city.js; everything more is load and draw time)
  const VIEW = [[-580, rz + 8], [150, rz + 8], [140, 150], [-290, 300]];
  const inOpeningView = (x, z) => { let c = false; for (let i = 0, j = VIEW.length - 1; i < VIEW.length; j = i++) { const [xi, zi] = VIEW[i], [xj, zj] = VIEW[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  // Rows of buildings along a road, the way an Indian high street is built: side by side, 1.5 m apart, fronts on one
  // line (they stood 24 m apart with bare paving between, and read as scattered). Each one clears only its own lot
  // (its 5th entry: the radius the town's plots keep from it), so the town fills in right behind the row.
  const SZ = (t) => IMPOSTOR_SET?.[t]?.size ?? { x: 15, z: 15 };
  // which model next in a row: any that suits the spot (low round the school: o.quiet), never the same as either of
  // the two before it, so a row never shows a pattern (cycling a short list repeated one model every other building)
  const H = { ...HOTELS, ...BLD }, NARROW = (t) => (IMPOSTOR_SET?.[t]?.size?.x ?? 99) <= 21 && (IMPOSTOR_SET?.[t]?.size?.z ?? 99) <= 22;
  const POOL_LOW = TOWN_TYPES.filter((t) => (H[t] ?? 99) <= LOW_H && NARROW(t)), POOL_MID = TOWN_TYPES.filter((t) => (H[t] ?? 99) <= 26 && NARROW(t));
  const rowPick = (prev) => (x, z) => {
    const pool = (quiet(x, z) ? POOL_LOW : POOL_MID).filter((t) => !prev.includes(t));
    const t = pool.length ? pool[(rnd() * pool.length) | 0] : LOW[0];
    prev.unshift(t); prev.length = 2;
    return t;
  };
  const row = ({ z, x0, x1, yaw, pick, ok = () => true }) => {
    const dir = Math.sign(x1 - x0);
    for (let c = x0, k = 0; dir * (x1 - c) > 0;) {
      const t = pick(k, c, z), { x: w, z: d } = SZ(t), x = c + dir * w / 2;
      if (dir * (x1 - (c + dir * w)) < 0) break;
      if (!ok(x, z, w, d)) { c += dir * 4; continue; }
      hero.push([t, x, z, yaw, Math.hypot(w, d) / 2 + 2]);
      c += dir * (w + 1.5); k++;
    }
  };
  // the opening view's foreground: a row on the airport side of the main road, between the hangars' fence and the
  // road, fronts to the road: west of the hangars' staff car park (x -358..-291) and its gate road (-283), and a short
  // one between that road and the school's car park (-210)
  { const pk = rowPick([]); row({ z: 30, x0: -364, x1: -552, yaw: 0, pick: (k, x) => pk(x, 30) }); }
  { const pk = rowPick([]); row({ z: 30, x0: -277, x1: -214, yaw: 0, pick: (k, x) => pk(x, 30) }); }
  // and across the road, the town's frontage: a row facing the main road, and a second behind the back lane that runs
  // parallel to it (z 141), facing the lane. Not on the access roads, the terminal's car park (x -96..96) or any of
  // the map's streets.
  const clearT = (x, w) => L.access.every((a) => Math.abs(x - a.x) > 12 + w / 2) && (x + w / 2 < L.park.x0 - 10 || x - w / 2 > L.park.x1 + 10);
  // (and not across the road from the school: the camera comes down to street level there on its way to the doors, so
  // anything built there was cleared off its path again and left bare lots in the foreground)
  const descent = (x, z, w) => z < rz + 70 && Math.abs(x - L.acad.x) < 42 + w / 2;
  const okT = (x, z, w, d) => inOpeningView(x, z) && clearT(x, w) && !descent(x, z, w) && offStreet(x, z, Math.max(w, d) / 2 + 1);
  for (const z of [rz + 40, rz + 94]) { const pk = rowPick([]); row({ z, x0: -580, x1: 150, yaw: Math.PI, ok: okT, pick: (k, x) => pk(x, z) }); }
  hero.forEach((h, i) => { const ht = { ...HOTELS, ...BLD }[h[0]] ?? 99; if (quiet(h[1], h[2]) && ht > LOW_H) h[0] = LOW[i % LOW.length]; });
  // ?city=big (filmed for the intro): towers wherever the business districts are (a few broad clusters, ragged at
  // their edges), never round the school or under the approach paths; mid-rise everywhere else
  const bigTowers = (x, z) => {
    if (quiet(x, z) || Math.hypot(x - L.acad.x, z - L.acad.z) < 600 || (Math.abs(x) > L.rwy.x1 - 200 && Math.abs(z - L.rwy.z) < 650)) return false;
    const n = 0.55 * Math.sin(x / 520 + 0.7) * Math.sin(z / 430 - 1.1) + 0.3 * Math.sin(x / 233 - z / 317 + 2.1) + 0.15 * Math.sin(x / 97 + z / 113);
    return n > 0.12;
  };
  // (these join the town as impostors, at their real size, and become their real models along the camera's path)
  const keep = hero.map(([, x, z, , r]) => [x, z, r ?? 32]);

  const fence = townGround(rz);

  // the blocks, streets, parks, football grounds and lakes (city.js)
  yield;
  const city = yield* citySteps({
    impostors: IMPOSTOR_SET, exportImpostors: BAKE_IMPOSTORS, hero, types: TOWN_TYPES,
    // (Sand3D's bench, for the gardens and parks: its parts, 1.8 m long)
    bench: models.sand_bench ? partsOf(fit(M('sand_bench'), 'x', 1.8)) : null,
    scene, renderer, models, fit, partsOf, rnd, roadStrip, curveLine, line3, tree: DEBUG ? (x, z, p) => { CITY_TREES.push([x, z, p]); tree(x, z, p); } : tree, P, roadMat: MAT.highway,
    // (footpaths and lanes a dusty mid-grey: the light cream they were read as white strips in the sun)
    sidewalkMat: pbr('rectangular_paving', { color: 0xb3ada2, normalScale: 0.5 }),   // (light grey pavers, kerbed: city.js)
    laneMat: pbr('concrete_pavement', { color: 0xb5ada0, normalScale: 0.5 }),   // (galis: light worn concrete, not dark strips)
    // the industrial edge: a band along the airport fence on both sides and either end
    industrial: (x, z) => (z > rz + 45 && z < rz + 330 && Math.abs(x) > 600) || (z < L.rwy.z - 330 && z > L.rwy.z - 600) || Math.abs(x) > 1850 && Math.abs(x) < 2150,
    inAirport: (x, z) => x > fence.x0 && x < fence.x1 && z > fence.z0 && z < fence.z1,
    keepOut: (x, z, r = 0) => (Math.abs(z - L.rwy.z) < 58 + r && Math.abs(x) < L.rwy.x1 + 990)       // the fenced approach-light bays
      || Math.abs(z - rz) < 14 + r || Math.abs(z - L.cityRoad.z) < 8 + r                            // the main road, the city road
      || L.access.some((a) => z > rz && Math.abs(x - a.x) < 8 + r)                                   // the access roads
      || (x > L.park.x0 - 10 - r && x < L.park.x1 + 10 + r && z > L.park.z0 - 10 - r && z < L.park.z1 + 10 + r)
      || keep.some(([kx, kz, kr]) => Math.hypot(x - kx, z - kz) < kr + r),
    // under and beside the approach paths only low-rise (no towers), and lower still the closer to the centreline
    lowRise: (x, z) => Math.abs(x) > L.rwy.x1 - 200 && Math.abs(z - L.rwy.z) < 650,
    // the real map covers the city south of the main road
    map: CITY_MAP, inMap: (x, z) => z > rz + 30 && z < 2950 && Math.abs(x) < 3300,
    // a mid-sized town: busy along the main road, round the school and for a few hundred metres south of the road (the
    // way into town from the airport); quieter and lower beyond; its towers in two clusters, east and west of the school
    busy: CITY_BIG ? () => 1 : (x, z) => Math.max(1 - THREE.MathUtils.smoothstep(Math.abs(z - rz), 160, 420),
      z > rz ? 1 - THREE.MathUtils.smoothstep(z - rz, 380, 760) : 0,
      1 - THREE.MathUtils.smoothstep(Math.hypot(x - L.acad.x, z - L.acad.z), 300, 650)),
    towers: CITY_BIG ? bigTowers : (x, z) => !quiet(x, z) && (Math.hypot(x - 620, z - (rz + 330)) < 380 || Math.hypot(x + 950, z - (rz + 260)) < 260),
    // (?city=big: built up plot after plot everywhere, its towers in business districts across the city)
    quiet, inView: CITY_BIG ? () => true : inOpeningView, big: CITY_BIG,
  });
  if (DEBUG) { window.__city = city; window.__boxExport = () => packCity({ b: city.boxes(), r: city.roadNet, t: CITY_TREES.filter(([x, z]) => !airside(x, z)) }); }   // (saved as data/boxcity.bin)
  TOWN_CITY = city;   // (its buildings along the camera's path become real models once the path exists: buildShots)
}

// ---------------------------------------------------------------- camera shots (one per <section class="shot">)
// p: camera position, t: where it looks. A smooth spline through every shot, one screen of scroll apart.
// The ground school's shots are in building space (facade on z = 0 facing +z) and moved to where it stands.
const A = (x, y, z) => [L.acad.x + x, y, L.acad.z + z];
const SHOTS = {
  // the page opens over the town's edge by the main road: the school in the middle of the frame, the terminal to its
  // right, the hangars and the runway beyond, the town in the foreground (the frame chosen on the site, 28 Nov)
  overview:      { p: [-43, 124, 280],    t: [-150, 0, -2] },
  // then the scroll brings you down to the school, across the road and in through its doors
  'academy-air': { p: A(90, 70, 150),     t: A(0, 6, -10) },
  'academy-street': { p: A(0, 5, 62),     t: A(0, 4.6, 0) },
  forecourt:     { p: A(0, 1.75, 13),     t: A(0, 3.2, 0) },
  entrance:      { p: A(0, 1.63, 0.6),    t: A(0, 1.6, -8) },
  lobby:         { p: A(0, 1.62, -2.2),   t: A(0, 1.45, -8.8) },
  // the walk ends at the reception desk, where you choose where to go (the chooser lists every room)
  reception:     { p: A(0, 1.62, -4.3),   t: A(0, 1.4, -8.8) },
};
let STREETS_FINISHED = null;
let posCurve = null, tgtCurve = null, segs = Math.max(1, document.querySelectorAll('.shot').length - 1), TOWN_CITY = null, LAMPS = null, BIRDS = null, CLOUDS = null;
function buildShots() {
  const order = [...document.querySelectorAll('.shot')].map((s) => SHOTS[s.dataset.shot]);
  posCurve = new THREE.CatmullRomCurve3(order.map((s) => new THREE.Vector3(...s.p)), false, 'centripetal');
  tgtCurve = new THREE.CatmullRomCurve3(order.map((s) => new THREE.Vector3(...s.t)), false, 'centripetal');
  segs = order.length - 1;
}
// settle at each shot: ease the parameter inside every segment so the camera slows into each keyframe
function shotParam(p) {
  const f = Math.min(p * segs, segs - 1e-6), i = Math.floor(f), u = f - i;
  const e = u - Math.sin(2 * Math.PI * u) / (2 * Math.PI) * 0.75;
  return (i + e) / segs;
}

// ---------------------------------------------------------------- where reception sends you
// The walk ends at reception, straight ahead of the entrance, and its chooser lists every room. A visit is one gsap
// timeline, so Back plays it in reverse:
//   walk round the reception desk [-> the lift: doors open, step in, turn round, doors close, ride, doors open ->
//   walk on upstairs] -> the room -> into its screen -> the room's page (a plain web page, no 3D).
// Airside (C) stays a 3D tour, with its card of viewpoints and ride-alongs. Paths are in building space.
const WALK = 1.4;   // metres per second: a brisk, easy walk
const _dispLook = new THREE.Vector3();
const LIFT_IN = [[2.9, 1.62, -6.4], [3.8, 1.62, -10.6], [5.6, 1.62, -12.45], [6.8, 1.62, -12.6]];
const ROOMS = {
  A: { walk: [[-2.9, 1.62, -6.4], [-3.0, 1.62, -10.4], [-1.85, 1.62, -12.5], [-1.65, 1.62, -13.9], [-2.3, 1.62, -15.0]], view: [-2.9, 1.62, -15.7], door: 'A' },
  B: { walk: [[2.9, 1.62, -6.4], [3.0, 1.62, -10.4], [1.85, 1.62, -12.5], [1.65, 1.62, -13.9], [2.5, 1.62, -15.0]], view: [3.6, 1.62, -15.8], door: 'B' },
  D: { lift: true, walk: [[6.4, 6.02, -12.6], [3.2, 6.02, -12.3], [0.4, 6.02, -12.6], [-1.3, 6.02, -12.6], [-2.6, 6.02, -12.2]], view: [-4.4, 6.05, -10.4], door: 'D' },
  S: { lift: true, walk: [[6.4, 6.02, -12.6], [4.7, 6.02, -12.2], [3.5, 6.02, -11.2], [3.5, 6.02, -10.1]], view: [6.4, 6.02, -7.3], door: 'S' },
};
/* The campus's other rooms (campus.js): a plan made from where academy.js put each one's door (doorSpots): up in the
   lift to its floor, along the corridor to the door; the furnished rooms (fit) you walk into; then the room's page
   fades in where the door was. Ground-floor rooms are stands and signs in the lobby, a few steps away. */
const LIFT_KEYS = ['G', 'F', '2', '3'];
const DIRECT = { G03: 1, G04: 1, G05: 1, G06: 1, G07: 1 };
// the two rooms in the ground floor's wings: the walk across the lobby to the door, in, and what you look at
const WING_IN = {
  G08: { walk: [[-2.9, 0, -6.4], [-3.3, 0, -10.2], [-4.6, 0, -12.7]], view: [-6.4, 0, -13.15], in: [[-8.6, 0, -13.15], [-9.7, 0, -12.7], [-10.0, 0, -12.1]], look: [-12.1, 1.35, -6.4] },
  G09: { walk: [[1.9, 0, -2.9], [4.4, 0, -3.15], [5.7, 0, -4.4]], view: [6.4, 0, -4.95], in: [[8.6, 0, -4.95], [9.2, 0, -5.4], [9.3, 0, -5.8]], look: [13.5, 1.5, -3.9] },
};
const WALK_IN = {   // the furnished rooms: where you walk to inside, and what you look at
  F207: { in: [[-1.2, 0, -8.3], [-1.0, 0, -7.7]], look: [-4.6, 2.1, -3.7] },
  F208: { in: [[-12.4, 0, -8.3], [-12.7, 0, -7.9]], look: [-10.0, 2.1, -3.7] },
  ATC: { in: [[-3.0, 0, -13.0], [-3.5, 0, -15.8]], look: [-4.0, 0.9, -24] },
  F209: { in: [[3.0, 0, -8.3], [3.7, 0, -7.7]], look: [5.6, 1.6, -5.0] },
  F206: { in: [[8.6, 0, -8.3], [8.1, 0, -7.8]], look: [10.2, 1.0, -3.4] },
  F201: { in: [[-11.2, 0, -12.6], [-11.0, 0, -13.5]], look: [-13.6, 1.7, -16.6] },
  F203: { in: [[-7.0, 0, -12.6], [-6.9, 0, -13.4]], look: [-6.9, 1.5, -22.6] },
  F204: { in: [[-2.6, 0, -12.6], [-1.4, 0, -13.7]], look: [1.6, 1.1, -19.6] },
  F301: { in: [[-11.2, 0, -8.3], [-10.4, 0, -7.7]], look: [-13.6, 1.7, -4.8] },
  F304: { in: [[-6.6, 0, -8.3], [-6.2, 0, -7.9]], look: [-4.3, 1.7, -4.6] },
  F306: { in: [[-2.0, 0, -8.3], [-1.0, 0, -7.7]], look: [-2.0, 1.0, -2.6] },
  HGR: { in: [[5.0, 0, -8.3], [4.8, 0, -7.5]], look: [7.0, 1.5, -4.8] },
};
function campusPlan(id) {
  const r = roomById(id);
  if (!r || !academy) return null;
  const spots = academy.doorSpots ?? {};
  const sp = spots[id] ?? (r.floor === '1' ? spots.F1X : null);
  if (!sp) return null;
  const k = sp.floor, y = (academy.STOREY ?? 4.4) * k + 1.62;
  if (k === 0) {
    if (/^G0[345]$/.test(id)) {
      const d = [Math.sin(Math.PI / 2 - 0.35), Math.cos(Math.PI / 2 - 0.35)];
      return { floor: 0, walk: [[-2.6, y, sp.z + 1.2]], view: [sp.x + d[0] * 1.9, y, sp.z + d[1] * 1.9], look: [sp.x, 1.2, sp.z] };
    }
    const wing = WING_IN[id], up = ([x, , z]) => [x, y, z];
    if (wing) return { floor: 0, walk: wing.walk.map(up), view: up(wing.view), look: [sp.x, y - 0.2, sp.z], door: id, inside: wing.in.map(up), insideLook: wing.look };
    if (id === 'G06') return { floor: 0, walk: [[1.6, y, -3.4]], view: [2.4, y, -3.6], look: [5.6, 2.0, -6.6] };
    return { floor: 0, walk: [[0.4, y, -4.6]], view: [0, y, -5.6], look: [0, 1.0, -7.3] };   // G07: the counter
  }
  if (k === 1) {
    // the Learning Centre: across the hall to its door, along the corridor behind, into the room
    const lc = spots.F1X, plan = { floor: 1, walk: [[6.4, y, -12.6], [3.2, y, -12.6], [0.6, y, -13.3]], view: [lc.x, y, -13.5], look: [lc.x, y - 0.25, lc.z], door: 'F1X' };
    if (sp === lc) return { ...plan, flush: true };
    const inside = [[lc.x, -15.2], [lc.x + 0.4, -15.7]];
    if (sp.x - 0.9 > lc.x + 0.8) inside.push([sp.x - 0.9, -15.7]);
    inside.push([sp.x, -16.2], [sp.x, -17.6], [sp.x, -18.2]);
    const LOOK = { F103: [0.55, 1.5, -22.6], F108: [4.25, 1.5, -22.6], F109: [7.95, 1.5, -22.6], F112: [10.6, 1.3, -22.6] };
    const [lx, ly, lz] = LOOK[id] ?? [sp.x, 1.5, -22.6];
    return { ...plan, inside: inside.map(([x, z]) => [x, y, z]), insideLook: [lx, y - 1.62 + ly, lz], door2: id, door2At: inside.findIndex((q) => q[1] === -16.2) };
  }
  // 2F, 3F: out of the lift lobby into the corridor, along to the door; stand back from it a little
  const vz = sp.side > 0 ? -9.95 : -10.85, walk = [[7.0, y, -12.6], [6.7, y, -11.3]];
  if (Math.abs(sp.x - 6.7) > 1.6) walk.push([6.7 + Math.sign(sp.x - 6.7) * 1.1, y, -10.4]);
  const plan = { floor: k, walk, view: [sp.x, y, vz], look: [sp.x, y - 0.2, sp.z], door: id, flush: !WALK_IN[id] };
  if (WALK_IN[id]) { plan.inside = WALK_IN[id].in.map(([x, , z]) => [x, y, z]); const [lx, ly, lz] = WALK_IN[id].look; plan.insideLook = [lx, y - 1.62 + ly, lz]; }
  return plan;
}
const isRoomId = (id) => !!ROOMS[id] || id === 'C' || !!roomById(id);
/** the room's page section: hand-written in index.html, or made here from campus.js */
function ensurePage(id) {
  if (pageEl.querySelector(`[data-page="${id}"]`)) return;
  const r = roomById(id); if (!r) return;
  const sec = Object.assign(document.createElement('section'), { hidden: true });
  sec.dataset.page = id; sec.className = 'rp-campus'; sec.innerHTML = roomPageHTML(r);
  const foot = pageEl.querySelector('.rp-foot');
  if (foot) foot.before(sec); else pageEl.append(sec);
}
const COURSES = {
  // (out of the back doors, up over the parked trainers and round to look along the apron at the terminal)
  C: { via: [[2.9, 1.62, -6.4], [3.0, 1.62, -10.6], [0.9, 1.62, -12.4], [0, 1.62, -13.4], [0, 1.62, -14.3], [0, 1.64, -18.5], [0, 1.66, -22.6], [0, 1.8, -27], [-3, 4, -42], [-19, 10, -82]],
    pos: [-47, 5.5, -128], look: [40, 9.5, -90], lookP: [30, 9.5, -66], doorLook: [0, 1.7, -40], dur: 14 },
};
// airside's card (the rooms have pages instead)
const CARDS = {
  C: { eyebrow: 'Door C · Airside', title: 'Out on the airfield',
    lede: 'Step out onto the airfield: the apron, taxiways, runway, hangars and tower. Watch the traffic move, then explore flight training organisations in different countries upstairs, side by side.',
    points: ['Choose a viewpoint, or ride along with an aircraft', 'Point at a building to see what it does', 'Flight Training Abroad and the FTO Directory are on the third floor'],
    // world positions: where to fly the camera, what to look at
    views: [
      { label: 'School ramp', still: 'ramp', pos: null, look: null },
      { label: 'By the runway', still: 'runway', pos: [190, 6, L.rwy.z - 58], look: [700, 14, L.rwy.z] },
      { label: 'Final approach', still: 'approach', pos: [2790, 92, L.rwy.z - 37], look: [2400, 55, L.rwy.z] },
      { label: 'Terminal & stands', still: 'terminal', pos: [-34, 5.5, -112], look: [48, 10, -72], posP: [-12, 6, -158], lookP: [55, 12, -111] },
      { label: 'Control tower', still: 'tower', pos: [30, 38, -215], look: [232, 20, -66] },
      { label: 'Cargo terminal', still: 'cargo', pos: [461, 5.5, -130], look: [514, 9, -74], posP: [448, 6, -140], lookP: [508, 11, -96] },
      { label: 'Hangars', still: 'hangars', pos: [-347, 5, -136], look: [-284, 12, -76], posP: [-345, 6, -172], lookP: [-318, 14, -76] },
    ],
    // ride along with an aircraft: the camera follows it (followCam)
    rides: [{ label: 'Trainer circuit', follow: 'trainer' }, { label: 'Airliner departure', follow: 'departure' }] },
};
// hover labels airside: [x, y, z, name, what it is]
const PLACES = () => [
  [L.tower.x, 58, L.tower.z, 'Control tower', 'Air traffic control clears every take-off and landing: you will learn the radio calls in ground school.'],
  [0, 20, 0, 'Passenger terminal', 'Airline flights: the career most cadets train for.'],
  [L.acad.x, 6, L.acad.z - 10, 'AviationSpot360 ground school', 'Classrooms, a mentor and a door straight out to the airfield.'],
  [(L.acad.ramp.x0 + L.acad.ramp.x1) / 2, 2, L.acad.ramp.z0 - 60, 'The school\u2019s ramp', 'Where the trainers park: every flight starts with a walk-round here.'],
  [L.cargo.x, 14, AIR_FACE + 20, 'Cargo terminal', 'Freighters load and unload here; the containers go out by road.'],
  [L.mro.xs[0], 24, L.mro.doorZ + 20, 'Maintenance hangars', 'Engineers keep the fleet airworthy: checks, inspections, repairs.'],
  [L.services.fire.x, 10, L.services.fire.z, 'Fire station', 'Airport rescue and fire-fighting cover, on call whenever aircraft fly.'],
  [L.services.fuel.x, 12, L.services.fuel.z, 'Fuel farm', 'Avgas for the trainers, Jet A-1 for the airliners.'],
  [L.services.radar.x, 32, L.services.radar.z, 'Surveillance radar', 'Sweeps the sky every few seconds so approach control can see every aircraft.'],
  [L.vor.x, 10, L.vor.z, 'DVOR beacon', 'A radio beacon pilots navigate by: you will fly VOR radials in instrument training.'],
  [L.rwy.x1 + 450, 6, L.rwy.z, 'Approach lights', 'Lead pilots to the runway in poor visibility.'],
  [0, 3, L.hold, 'Runway holding point', 'Never cross without a clearance: stop at the bars until the tower says line up.'],
  ...(followers.trainer ? [[followers.trainer.position.x, followers.trainer.position.y + 3, followers.trainer.position.z, 'Trainer on a circuit', 'Take-off, crosswind, downwind, base, final: the first lessons in the air.']] : []),
];
const backBtn = document.getElementById('back');
const html = document.documentElement;
let mode = 'walk';        // 'walk' | 'moving' | 'room'
let activeRoom = null, roomTl = null, hovered = null;
const roomCam = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const toWorld = (v) => new THREE.Vector3(L.acad.x + v[0], v[1], L.acad.z + v[2]);
const pageEl = document.getElementById('roomPage');
let PAGES = null;   // the pages' motion (pages.js), set up once gsap is ready
let pageOpen = false;     // a room's page fills the screen: the 3D scene stops drawing

function startVisit(id) {
  // hold the camera exactly where it is until the visit's timeline takes over
  roomCam.pos.copy(camera.position); roomCam.look.copy(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(5).add(camera.position));
  mode = 'moving'; activeRoom = id;
  setHover(null); lenis.stop(); html.classList.add('in-room');
}
function endVisit() { showSkip(false); if (screenFaces[activeRoom]) screenFaces[activeRoom].visible = false; mode = 'walk'; roomTl = null; activeRoom = null; html.classList.remove('in-room'); if (!ARRIVED) lenis.start(); }

async function enterRoom(id) {
  if (mode !== 'walk') return;
  // airside is live, its traffic running: it loads while the visitor is indoors, and until it's there its door says so
  if (id === 'C' && (LITE || (FILM_LIVE && !READY3D)) && !NO3D) return AIR.ready ? enterAirside() : airNotReady();
  if (AIR_ALONE && id === 'C' && !AIR.failed) return AIR.ready ? enterAirAlone() : airNotReady();
  const live = READY3D && academy && !NO3D, campus = !ROOMS[id] && id !== 'C';
  // (filmed: every room, smoother than the live walk on most computers; on a very large screen, which would show the film's 1080
  //  lines, the later rooms are walked live once the 3D is there)
  if (CLIPS?.has(id) && (!campus || !live || CLIPS.shape() !== '1440')) {
    if (campus) ensurePage(id);
    if (!NO3D && !READY3D) flyGate().then(load3D);   // (after the walk)
    return clipVisit(id);
  }
  if (NO3D && id === 'C') return airsideStills();
  if (NO3D) return enterCampus(id, true);   // (its film wouldn't load: its page straight away)
  if (FILM_LIVE && !READY3D && roomById(id) && id !== 'C') { load3D(); return enterCampus(id, true); }
  if (FILM_LIVE && !READY3D) return filmRoom(id);
  if (!academy) return;
  if (id === 'C') return enterAirside();
  if (!ROOMS[id]) return enterCampus(id);
  startVisit(id);
  try { await dressScreen(id); } catch (e) { console.warn('screen snapshot', e); }   // (the room's own screen stays if it fails)
  roomTl = buildVisit(id);
  pace(roomTl);
  showSkip(true);
}
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** a campus room: its page straight away where there's no 3D to walk in (a phone with the visits filmed), else the walk */
let directPage = false;
function enterCampus(id, direct = false) {
  if (!roomById(id)) return;
  ensurePage(id);
  const plan = !direct && academy && CAMPUS_FLOORS > 2 ? campusPlan(id) : null;
  if (!plan) { startVisit(id); mode = 'room'; directPage = true; openPage(id, { fade: true }); return; }
  startVisit(id);
  roomTl = buildVisit(id, plan);
  pace(roomTl);
  showSkip(true);
}
/** plays a visit, or its way back, quickly: the walks are laid out at an easy pace and played at several times that
 *  (4 seconds to a room on this floor, 6 to one upstairs, about half that coming back; the filmed visits are cut to the
 *  same: tools/quick_clips.py). The lift's ride is left out: a quick dip from stepping in to the doors opening */
const PACE = { air: 4, airBack: 6, in: 3, up: 4, back: 4.5, upBack: 6 };
let dipEl = null;
function pace(tl, back = false, at = 0) {
  const cut = tl.data?.cut, rate = REDUCED ? 12 : at ? at : back ? (cut ? PACE.upBack : PACE.back) : (cut ? PACE.up : PACE.in);
  tl.timeScale(rate);
  if (back) tl.reverse(); else tl.play();
  if (!cut) return;
  if (!dipEl) { dipEl = Object.assign(document.createElement('div'), { className: 'dip' }); document.querySelector('.vignette').before(dipEl); }
  let dipped = false;
  const lead = 0.11 * rate;   // (the dip closes just as it gets there)
  tl.eventCallback('onUpdate', () => {
    const t = tl.time();
    if (dipped || t <= cut[0] - lead || t >= cut[1] + lead || (back ? t > cut[1] + lead : false)) return;
    dipped = true;
    gsap.to(dipEl, { opacity: 1, duration: 0.11, ease: 'none', onComplete: () => {
      if (roomTl === tl && mode === 'moving') { const now = tl.time(); if (now > cut[0] - lead * 2 && now < cut[1] + lead * 2) tl.time(back ? cut[0] : cut[1]); }
      gsap.to(dipEl, { opacity: 0, duration: 0.22, delay: 0.03, ease: 'power1.out' });
    } });
  });
}

/** One room visit as a timeline: every step is a pure function of its own progress, so it reverses exactly. */
function buildVisit(id, plan = null) {
  const r = plan ?? ROOMS[id], LS = academy.lift.state, sc = plan ? null : academy.screens[id];
  const floor = plan ? plan.floor : r.lift ? 1 : 0, key = LIFT_KEYS[floor];
  const tl = gsap.timeline({ paused: true, onComplete: () => { mode = 'room'; openPage(id, { fade: !!plan }); }, onReverseComplete: endVisit });
  let t = 0, lastLook = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(5).add(camera.position);
  const seg = (dur, update, ease = 'sine.inOut', at = t) => { const st = { u: 0 }; tl.to(st, { u: 1, duration: dur, ease, onUpdate: () => update(st.u) }, at); return at; };
  // walk a smooth path, looking a few metres ahead, settling on endLook as it arrives
  const walk = (pts, endLook) => {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), dur = Math.max(1.8, curve.getLength() / WALK);
    const from = lastLook.clone(), ahead = new THREE.Vector3();
    const at = seg(dur, (u) => {
      curve.getPointAt(u, roomCam.pos);
      curve.getPointAt(Math.min(1, u + 0.1), ahead); ahead.sub(roomCam.pos).setY(0);
      if (ahead.lengthSq() < 1e-6) ahead.subVectors(endLook, roomCam.pos).setY(0);
      ahead.normalize().multiplyScalar(4).add(roomCam.pos); ahead.y = roomCam.pos.y - 0.12;
      roomCam.look.copy(from).lerp(ahead, smooth(clamp01(u / 0.22))).lerp(endLook, smooth(clamp01((u - 0.7) / 0.3)));
    });
    t += dur; lastLook = endLook.clone();
    return { at, dur };
  };
  // hold the camera still at pos while looking from lastLook round to look
  const turn = (pos, look, dur) => {
    const from = lastLook.clone(), p = pos.clone();
    seg(dur, (u) => { roomCam.pos.copy(p); roomCam.look.lerpVectors(from, look, u); });
    t += dur; lastLook = look.clone();
  };
  const P = toWorld, start = camera.position.clone();
  let w;
  const roomLook = plan ? P(plan.inside ? plan.insideLook : plan.look) : toWorld(sc.c);
  if (floor > 0) {
    const L0 = P([6.8, 1.62, -12.6]), car = P([academy.LIFT.x + 0.05, 1.62, -12.6]), doorsG = P([8.6, 1.5, -12.6]);
    walk([start, ...LIFT_IN.map(P)], doorsG);
    // the call button lights as you arrive; a beat later the doors part (quick off the mark, cushioned at the end)
    tl.to(LS, { callG: 1, duration: 0.15, ease: 'none' }, t - 1.4);
    tl.to(LS, { openG: 1, duration: 1.5, ease: 'power2.out' }, t - 0.7);
    tl.to(LS, { callG: 0, duration: 0.3, ease: 'none' }, t - 0.6); t += 0.9;
    // step in, looking into the car
    { const from = lastLook.clone(), into = P([10.6, 1.55, -12.6]);
      seg(1.5, (u) => { roomCam.pos.lerpVectors(L0, car, u); roomCam.look.lerpVectors(from, into, smooth(clamp01(u * 1.5))); }); t += 1.5; lastLook = into; }
    const cutIn = t;   // (from here to the doors upstairs: left out when it plays, see pace)
    // turn round to face the doors (the long way past the side wall, as people do)
    { const c0 = car.clone();
      seg(1.3, (u) => { const a = Math.PI * u; roomCam.pos.copy(c0); roomCam.look.set(c0.x + Math.cos(a) * 2, 1.55, c0.z + Math.sin(a) * 2); }); t += 1.3; lastLook = P([academy.LIFT.x - 1.95, 1.55, -12.6]); }
    tl.to(LS, { openG: 0, duration: 1.6, ease: 'power1.inOut' }, t - 0.5); t += 1.3;
    // the ride, as a lift moves: a jerk-limited start (smootherstep), a steady climb, a gentle stop that settles a
    // few millimetres onto the floor level; a faint hum in the camera while it moves; partway up you glance at the
    // floor display beside the doors (G, then 1, the arrow blinking), then back to the doors
    { const c0 = car.clone(), look0 = lastLook.clone(), ff = (academy.STOREY ?? academy.LIFT.ff) * floor, D = 5.2 + 2.4 * (floor - 1);
      const disp = P([academy.LIFT.x - academy.LIFT.w / 2 + 0.1, 1.5, -12.6 + academy.LIFT.door / 2 + 0.14]);
      const ease5 = (x) => x * x * x * (x * (x * 6 - 15) + 10);
      seg(D, (u) => {
        const k = clamp01(u / 0.93), settle = u > 0.93 ? -0.012 * Math.sin(Math.PI * (u - 0.93) / 0.07) : 0;
        LS.y = ff * ease5(k) + settle; LS.blink = u * D;
        const speed = 30 * k * k * (1 - k) * (1 - k), hum = 0.0018 * speed;      // (speed: 0 at rest, 1.9 at the middle)
        roomCam.pos.set(c0.x + Math.sin(u * 410) * hum * 0.5, c0.y + LS.y + Math.sin(u * 530) * hum, c0.z + Math.sin(u * 290) * hum * 0.4);
        const glance = smooth(clamp01((u - 0.15) / 0.2)) * (1 - smooth(clamp01((u - 0.72) / 0.2)));
        roomCam.look.set(look0.x, look0.y + LS.y, look0.z).lerp(_dispLook.set(disp.x, disp.y + LS.y, disp.z), glance * 0.55);
      }, 'none'); t += D;
      lastLook = look0.clone().setY(look0.y + ff); }
    t += 0.45;   // (arrived: a beat before the doors open)
    tl.data = { cut: [cutIn, t + 0.08] };
    tl.to(LS, { ['open' + key]: 1, duration: 1.5, ease: 'power2.out' }, t); t += 1.0;
    w = walk([P([academy.LIFT.x + 0.05, (academy.STOREY ?? academy.LIFT.ff) * floor + 1.62, -12.6]), ...r.walk.map(P), P(r.view)], plan ? P(plan.look) : roomLook);
  } else {
    w = walk([start, ...r.walk.map(P), P(r.view)], plan ? P(plan.look) : roomLook);
  }
  if (plan) {
    // a campus room: in through its door (the furnished ones), or a step up to it as its page comes up
    if (plan.inside) {
      tl.to(academy.DOORS[plan.door], { open: 1, duration: 1.3, ease: 'sine.inOut' }, t - 0.6); t += 0.4;
      const pts = [P(plan.view), ...plan.inside.map(P)], w2 = walk(pts, roomLook);
      if (plan.door2 && academy.DOORS[plan.door2]) {
        // (when the walk is a little short of that door: its share of the path's length)
        let to = 0, all = 0; for (let i = 1; i < pts.length; i++) { const d = pts[i].distanceTo(pts[i - 1]); all += d; if (i <= plan.door2At + 1) to += d; }
        tl.to(academy.DOORS[plan.door2], { open: 1, duration: 1.2, ease: 'sine.inOut' }, w2.at + w2.dur * Math.max(0, to / all - 0.18));
      }
      { const p0 = P(plan.inside.at(-1)), look0 = roomLook.clone();
        seg(1.4, (u) => { roomCam.pos.copy(p0).lerp(look0, 0.06 * u); roomCam.look.copy(look0); }, 'power1.in', t); t += 1.4; }
    } else {
      const p0 = P(plan.view), look0 = P(plan.look);
      seg(1.2, (u) => { roomCam.pos.copy(p0).lerp(look0, 0.35 * u); roomCam.look.copy(look0); }, 'power1.in', t); t += 1.2;
    }
    return tl;
  }
  // the room's door swings open as you reach it
  if (academy.DOORS[r.door]) tl.to(academy.DOORS[r.door], { open: 1, duration: 1.3, ease: 'sine.inOut' }, w.at + w.dur * (floor ? 0.3 : 0.4));
  // into the screen, to exactly the pose the screen's picture of the page was laid out for (diveEnd)
  { const { center, end } = diveEnd(id), from = P(r.view), look0 = lastLook.clone();
    seg(2.4, (u) => {
      roomCam.pos.lerpVectors(from, end, u); roomCam.look.lerpVectors(look0, center, smooth(clamp01(u * 1.8)));
      diving = u > 0;
    }, 'power2.inOut', t + 0.2);
    t += 2.6; }
  return tl;
}

// ---- the room pages. Each room's screen shows the page's own first frame: a snapshot of the real page at this
//      window's size, laid out on the screen exactly where the window will sit when the camera arrives (diveEnd).
//      So when the camera reaches the screen, the page takes the place of an identical picture of itself.
const SLUG = { A: 'founder', B: 'team', D: 'dgca-classes', S: 'self-study', C: 'airside' };
for (const r of CAMPUS) SLUG[r.id] ??= (r.code + '-' + r.name).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
let diving = false;
/** where the dive ends: close enough that the screen overfills the window */
function diveEnd(id) {
  const sc = academy.screens[id], center = toWorld(sc.c), n = new THREE.Vector3(...sc.n), tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const dist = Math.min((sc.h / 2) / tanV, (sc.w / 2) / (tanV * camera.aspect)) * 0.8;
  return { center, n, end: center.clone().addScaledVector(n, dist) };
}
const dataURL = (url) => fetch(url).then((r) => r.blob()).then((b) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }));
let _css = null, _fonts = null;
/** the room's page, first screen, rendered to a canvas: its own markup and stylesheet drawn through an SVG */
const SNAPS = {};
/** a cached snapshot per room and window size (made ahead of time, see prefetchSnapshots) */
function snapshotFor(id) { const key = `${id}:${innerWidth}x${innerHeight}`; return (SNAPS[key] ??= pageSnapshot(id)); }
/** once the site is up, make every room's snapshot in the background, one after another */
async function prefetchSnapshots() { for (const id of ['A', 'B', 'D', 'S']) { try { await snapshotFor(id); } catch (e) { /* made on demand instead */ } await new Promise((r) => setTimeout(r, 300)); } }
async function pageSnapshot(id) {
  const W = REC ? REC.pw : innerWidth, H = REC ? REC.ph : innerHeight, k = REC ? REC.w / REC.pw : Math.min(HANDHELD ? 1.5 : 2, devicePixelRatio || 1);   // (as sharp as the screen: up to 2x on a computer; recording, the frame's)
  _css ??= (await fetch('style.css').then((r) => r.text())).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  // the page's fonts go in with it (an SVG image can't fetch them), once they're loaded, so the screen shows the same type
  await document.fonts.ready;
  _fonts ??= (await embeddedFontCSS()).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const wrap = document.createElement('div');
  wrap.className = 'room-page is-open is-snapshot';
  // (the page's base font and colour come from <body>, which the snapshot doesn't have: set them here, the same)
  wrap.setAttribute('style', `position:relative;inset:auto;width:${W}px;height:${H}px;overflow:hidden;opacity:1;font:16px/1.5 'Plus Jakarta Sans',system-ui,sans-serif;color:#eef3ff;box-sizing:border-box`);
  wrap.innerHTML = pageEl.innerHTML;
  for (const sec of wrap.querySelectorAll('[data-page]')) { if (sec.dataset.page === id) sec.removeAttribute('hidden'); else sec.remove(); }
  for (const img of wrap.querySelectorAll('img')) img.setAttribute('src', await dataURL(img.getAttribute('src')));
  const xml = new XMLSerializer().serializeToString(wrap);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${_fonts}${_css}</style>${xml}</div></foreignObject></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
  const g = c.getContext('2d'); g.scale(k, k); g.drawImage(img, 0, 0, W, H);
  return c;
}
/** a plane just in front of the room's screen showing the snapshot, placed so that from the dive's end pose it
 *  covers the window exactly; the rest of the screen continues the page's navy */
const screenFaces = {};
async function dressScreen(id) {
  const VW = REC ? REC.pw : innerWidth, VH = REC ? REC.ph : innerHeight, CAP = REC ? 4096 : 2048;
  const shot = await snapshotFor(id), sc = academy.screens[id], { center, n, end } = diveEnd(id);
  const cam = camera.clone(); cam.position.copy(end); cam.lookAt(center); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const up = new THREE.Vector3(0, 1, 0), rt = new THREE.Vector3().crossVectors(up, n).normalize(), p = new THREE.Vector3();
  const px = (sx, sy) => { p.copy(center).addScaledVector(rt, sx * sc.w / 2).addScaledVector(up, sy * sc.h / 2).project(cam); return [(p.x + 1) / 2 * VW, (1 - p.y) / 2 * VH]; };
  const [L, T] = px(-1, 1), [R, B] = px(1, -1), sw = R - L, sh = B - T;      // the screen's outline in window pixels
  const S = Math.min(CAP / sw, CAP / sh, shot.width / VW * 1.0);
  const cv = document.createElement('canvas'); cv.width = Math.round(sw * S); cv.height = Math.round(sh * S);
  const g = cv.getContext('2d');
  g.fillStyle = '#0b163a'; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(shot, -L * S, -T * S, VW * S, VH * S);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  let face = screenFaces[id];
  if (!face) {
    face = screenFaces[id] = new THREE.Mesh(new THREE.PlaneGeometry(sc.w, sc.h), new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }));
    face.position.copy(center).addScaledVector(n, 0.006); face.lookAt(center.clone().addScaledVector(n, 2));
    face.layers.enable(1);   // (drawn indoors: cullOutside)
    face.userData.inside = true; scene.add(face);
  }
  face.material.map?.dispose(); face.material.map = tex; face.material.needsUpdate = true; face.visible = true;
}
function openPage(id, { fade = false } = {}) {
  ensurePage(id); if (!CLIP_VISIT) showSkip(false);
  for (const sec of pageEl.querySelectorAll('[data-page]')) sec.hidden = sec.dataset.page !== id;
  pageEl.hidden = false; pageEl.scrollTop = 0;
  // (from a clip: its last frame shows the page laid out for another window's size, larger than life, so it can't line up
  // with the page itself. The clip carries on into the screen (clips.js through) as the page settles over it from a
  // little larger: one push through the screen, not two pictures of the page)
  if (fade && !REDUCED) {
    pageEl.style.transition = 'none'; pageEl.style.opacity = '0'; pageEl.style.transform = 'scale(1.06)'; void pageEl.offsetWidth;
    pageEl.style.transition = 'opacity .3s ease-out, transform .45s cubic-bezier(.2,.6,.25,1)';
    pageEl.style.transform = '';
    CLIPS?.through();
    setTimeout(() => { if (pageOpen) pageEl.style.transition = ''; }, 500);
  } else pageEl.style.transition = '';
  pageEl.style.opacity = '1';
  pageEl.classList.add('is-open'); pageOpen = true; diving = false;
  PAGES?.play(id);
  history.replaceState(null, '', '#' + SLUG[id]);
  pageEl.querySelector(`[data-page="${id}"] h1`)?.focus?.({ preventScroll: true });
}
function closePage() {
  pageEl.scrollTop = 0; pageEl.classList.remove('is-open'); pageEl.hidden = true; pageOpen = false;
  if (activeRoom) PAGES?.reset(activeRoom);
  history.replaceState(null, '', location.pathname + location.search);
}
pageEl.addEventListener('click', (e) => { if (e.target.closest('[data-page-back]')) leaveRoom(); });

function leaveRoom() {
  if (html.classList.contains('is-airside') && mode === 'room') return leaveAirAlone();
  if (CLIP_VISIT && mode === 'room') return leaveClip();
  if (directPage && mode === 'room') { directPage = false; if (activeRoom === 'C') { backBtn.hidden = true; hideCard(); showStill(null); } closePage(); endVisit(); return; }
  if (!roomTl || mode !== 'room') return;
  backBtn.hidden = true;
  hideCard(); hideTip();
  follow = null; airEnd();
  if (activeRoom !== 'C') {
    closePage();                       // the screen behind it shows the same picture: nothing jumps
    mode = 'moving';
    pace(roomTl, true);
    showSkip(true);
    return;
  }
  // airside: if a viewpoint or a ride moved the camera, fly back to where the path ended, then retrace it
  const c = COURSES.C, endPos = toWorld(c.pos), endLook = toWorld(LITE && airTall() ? c.lookP : c.look);
  mode = 'moving';
  const back = () => { pace(roomTl, true, LITE ? PACE.airBack : 0); showSkip(true); };
  if (LITE && roomCam.pos.distanceTo(endPos) > 60) {   // (from a viewpoint far off: a dip, not a flight back)
    airDip(true);
    setTimeout(() => { roomCam.pos.copy(endPos); roomCam.look.copy(endLook); camInit = false; requestAnimationFrame(() => requestAnimationFrame(() => { airDip(false); back(); })); }, 260);
    return;
  }
  if (roomCam.pos.distanceTo(endPos) < 1) return back();
  flyTo(endPos, endLook, back);
}

/** a room chosen before the 3D is here (it loads behind the film): a word that it's coming, then the walk in */
let filmWait = null;
/** airside's button says how far it is */
function airStatus() {
  const el = document.querySelector('#doors [data-room="C"] .doors__body span'); if (!el || (NO3D && !AIR_ALONE)) return;
  el.dataset.was ??= el.textContent;
  const t = AIR.ready ? el.dataset.was : AIR.failed ? 'Not available right now' : `Getting ready${AIR.p > 0.015 ? ` \u00b7 ${Math.round(AIR.p * 100)}%` : '\u2026'}`;
  if (el.textContent !== t) el.textContent = t;
  if (AIR.ready) { if (AIR.asked && activeRoom !== 'C') { AIR.asked = false; airNotReady(); } }
  else if (airNote?.isConnected && airNote.querySelector('i')) airNote.querySelector('i').textContent = airPct();
}
let airNote = null, airNoteT = 0;
const airPct = () => (AIR.p > 0.015 ? `: ${Math.round(AIR.p * 100)}%` : '\u2026');
/** pressed before it's there: a note that it isn't ready, how far it is, and (if it's still showing when it is) the way in */
function airNotReady() {
  if (AIR_ALONE) airsideBehind(); else if (!READY3D) load3D();
  AIR.asked = !AIR.ready;
  airNote?.remove(); clearTimeout(airNoteT);
  airNote = Object.assign(document.createElement('div'), { className: 'film-wait air-note glass', role: 'status' });
  airNote.innerHTML = AIR.ready ? '<b>Airside is ready.</b> <button type="button">Go out</button>'
    : AIR.failed ? '<b>Airside isn\u2019t available right now.</b> Reload the page to try again.'
    : `<b>Airside isn\u2019t ready right now.</b> It\u2019s still loading<i>${airPct()}</i>`;
  const note = airNote, close = () => { note.classList.remove('is-on'); setTimeout(() => note.remove(), 350); };
  note.querySelector('button')?.addEventListener('click', () => { close(); enterRoom('C'); });
  document.body.append(note); requestAnimationFrame(() => note.classList.add('is-on'));
  airNoteT = setTimeout(close, AIR.ready ? 9000 : 6000);
}
/** a note at the top while something the visitor asked for loads; returns its remover (shown only after a moment) */
function waitNote(text) {
  let el = null;
  const t = setTimeout(() => {
    el = Object.assign(document.createElement('div'), { className: 'film-wait glass', role: 'status', textContent: text });
    document.body.append(el);
    requestAnimationFrame(() => el?.classList.add('is-on'));
  }, 250);
  return () => { clearTimeout(t); el?.remove(); el = null; };
}
/** A visit as video (clips.js): the walk in plays over the scene and ends on the room's screen, where its page fades in
 *  (airside: the card). If the clip can't play, the live walk instead. */
/** a Skip button while a walk plays (the upstairs rooms are half a minute away): straight to where it ends */
let skipBtn = null;
function showSkip(on) {
  if (!skipBtn) {
    skipBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'clip-skip glass', hidden: true, innerHTML: 'Skip <span aria-hidden="true">&rsaquo;</span>' });
    skipBtn.setAttribute('aria-label', 'Skip the walk');
    skipBtn.addEventListener('click', skipWalk);
    document.body.append(skipBtn);
  }
  clearTimeout(skipBtn._t);
  if (on) skipBtn._t = setTimeout(() => { skipBtn.hidden = false; requestAnimationFrame(() => skipBtn.classList.add('is-on')); }, 500);   // (once the walk is under way)
  else { skipBtn.classList.remove('is-on'); skipBtn.hidden = true; }
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && skipBtn && !skipBtn.hidden) { e.stopImmediatePropagation(); skipWalk(); } });   // (not also out of the room it lands in)
/** Skip: a filmed visit to its end; a live walk (in, or back out) straight to where it ends, its last step run */
function skipWalk() {
  showSkip(false);
  if (CLIP_VISIT) return CLIPS.skip();
  const tl = roomTl;
  if (!tl || mode !== 'moving') return;
  if (!tl.reversed()) return void tl.progress(1);
  tl.progress(0);
  if (roomTl === tl && mode === 'moving') tl.eventCallback('onReverseComplete')?.();   // (in case the jump didn't fire it)
}
async function clipVisit(id) {
  startVisit(id); CLIP_VISIT = id;   // (the camera held where it is, under the clip as it fades in)
  showSkip(true);
  const ok = await CLIPS.play(id, 'in', { fade: !NO3D, rate: REDUCED ? 2 : 1, onShown: () => { if (CLIP_VISIT === id) clipCover = true; } });
  showSkip(false);
  if (!ok) {
    CLIPS.hide(); clipCover = false; CLIP_VISIT = null; mode = 'walk'; activeRoom = null; html.classList.remove('in-room');
    enterRoom(id);   // (CLIPS.has is false for it now: the live walk, or on a phone its page)
    return;
  }
  mode = 'room';
  if (id === 'C') { backBtn.hidden = false; showCard('C', { still: true }); history.replaceState(null, '', '#airside'); showStill('ramp'); fetchStills(); }
  else openPage(id, { fade: true });
}
/** How each viewpoint's loop is filmed (recordViews), and where its camera is as it plays (the labels: airTip).
 *  at: the second it starts at, on a traffic clock that's the same every time (AIRLOOK); fov: [wide screen, upright];
 *  sway: how far the camera drifts out and back over the loop, in metres; cam(s, out): a camera that goes with an aircraft
 *  instead. s runs from 0 to the loop's length (LOOP + the second that dissolves into the start) */
const AIR_T0 = 12000, LOOP = 15;
const jetOn = (test) => TRAFFIC.agents.find((a) => a.kind === 'aircraft' && a.r >= 20 && a.obj.visible && Math.abs(a.obj.position.z - L.rwy.z) < 6 && test(a.obj.position))?.obj;
const AIR_SHOTS = {
  ramp: { at: 155, fov: [42, 54], sway: [5, 0.8, 1] },
  terminal: { at: 146, fov: [40, 54], sway: [6, 0.6, -2] },
  tower: { at: 212, fov: [44, 48], sway: [7, 2, 0] },
  cargo: { at: 152, fov: [42, 56], sway: [4, 0.5, 4] },
  hangars: { at: 62, fov: [44, 58], sway: [6, 0.6, 0] },
  // beside the runway as an airliner takes off, zooming as a spotter would
  runway: { at: 501, fps: 60, cam(s, o, tall) {
    const j = followers.departure.position, d = Math.hypot(j.x - 190, j.z - (L.rwy.z - 58));
    o.pos.set(190, 6, L.rwy.z - 58); o.look.set(j.x, Math.max(6, j.y + 3) + 0.035 * d, j.z);
    const f = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(34 / d)), 15, 40);
    o.fov = tall ? 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(f / 2)) * 1.7)) : f;
  } },
  // behind an airliner, over the rooftops and down to the runway
  approach: { at: 366, len: 17, fps: 60, cam(s, o, tall) {
    const j = jetOn((p) => p.x > 500) ?? { position: { x: 2600, y: 74 } }, { x, y } = j.position;
    if (tall) { o.pos.set(x + 96, y * 1.08 + 10, L.rwy.z - 15); o.look.set(x - 200, y * 0.7 + 2, L.rwy.z + 2); } else { o.pos.set(x + 88, y * 1.08 + 9, L.rwy.z - 30); o.look.set(x - 300, y * 0.66 + 2, L.rwy.z + 4); } o.fov = tall ? 60 : 44;
  } },
  // the rides: alongside, a little behind, the airport going by beyond the aircraft
  departure: { len: 16, fps: 60, cam(s, o, tall) {
    const j = followers.departure.position; o.fov = tall ? 62 : 42;
    if (tall) { o.pos.set(j.x + 58, j.y + 12, j.z - 60); o.look.set(j.x - 2, j.y + 4, j.z + 2); } else { o.pos.set(j.x + 40, j.y + 9, j.z - 46); o.look.set(j.x - 16, j.y + 4, j.z + 4); }
  } },
  trainer: { len: 16, fps: 60, cam(s, o, tall) {
    const j = followers.trainer.position; o.fov = tall ? 60 : 42;
    if (tall) { o.pos.set(j.x + 19, j.y + 5, j.z - 17); o.look.set(j.x - 1, j.y + 1.4, j.z + 1); } else { o.pos.set(j.x + 13, j.y + 3.6, j.z - 13); o.look.set(j.x - 6, j.y + 1.6, j.z + 2); }
  } },
};
const _sw = new THREE.Vector3();
function airShot(v, s, o, tall = camera.aspect < 0.95) {
  const c = COURSES.C, k = AIR_SHOTS[v.still ?? v.follow];
  if (k.cam) return k.cam(s, o, tall);
  const p = (tall && v.posP) || v.pos, l = (tall && v.lookP) || v.look;   // (…P: upright)
  o.pos.copy(p ? _sw.set(...p) : toWorld(c.pos)); o.look.copy(l ? _sw.set(...l) : toWorld(tall ? c.lookP : c.look));
  o.pos.addScaledVector(_sw.set(...k.sway), Math.sin(Math.PI * s / LOOP) ** 2); o.fov = k.fov[tall ? 1 : 0];
}
// ---- airside, live. AIR_LIVE: the viewpoint or ride the visitor is at: v, s (seconds there), o (where airShot has the
// camera), pos/look/fov (eased towards it)
let AIR_LIVE = null, airTok = 0;
const airTall = () => camera.aspect < 0.95;
const isJet = (a) => a.kind === 'aircraft' && a.r >= 20 && a.obj.visible;
const onRunway = (p) => Math.abs(p.z - L.rwy.z) < 6;
/** What each viewpoint waits for, so there's something to see when the visitor gets there: true at the moment it starts
 *  (moved(a): how far aircraft a has gone in the last two seconds). The others: any aircraft moving in the picture */
const AIR_WHEN = {
  runway: () => { const d = followers.departure, p = d.position; return d.visible && d.userData.phase === 'takeoff' && p.x < 860 && p.x > 500 && onRunway(p); },
  approach: () => TRAFFIC.agents.some((a) => isJet(a) && onRunway(a.obj.position) && a.obj.position.x > 2300 && a.obj.position.x < 2700),
  departure: () => { const d = followers.departure, p = d.position; return d.visible && d.userData.phase === 'takeoff' && p.x < 1390 && p.x > 1100 && onRunway(p); },
  trainer: () => { const p = followers.trainer.position; return onRunway(p) && p.x > 1150 && p.x < 1500; },
};
const _wp = new THREE.Vector3(), _wo = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 42 }, _wCam = new THREE.PerspectiveCamera(42, 1, 0.1, 9000);
/** The next moment on the traffic's clock (from `from` on, within one of its cycles) with something to see from v: the
 *  aircraft's routes run ahead two seconds at a time (they're where the clock puts them, so nothing's disturbed) */
function nextMoment(v, from) {
  const k = v.still ?? v.follow, T = TRAFFIC.AIR.T, craft = TRAFFIC.agents.filter((a) => a.kind === 'aircraft'), at = craft.map(() => new THREE.Vector3());
  let test = AIR_WHEN[k];
  if (!test) {
    airShot(v, 0, _wo, airTall());
    _wCam.fov = _wo.fov; _wCam.aspect = camera.aspect; _wCam.position.copy(_wo.pos); _wCam.lookAt(_wo.look); _wCam.updateProjectionMatrix(); _wCam.updateMatrixWorld(true);
    test = (moved) => craft.some((a, i) => {
      if (!a.obj.visible || moved[i] < 2.5 || moved[i] > 200 || a.obj.position.distanceTo(_wo.pos) > (a.r >= 20 ? 480 : 160)) return false;
      _wp.copy(a.obj.position); _wp.y += 3; _wp.project(_wCam); return _wp.z < 1 && Math.abs(_wp.x) < 0.8 && Math.abs(_wp.y) < 0.9;
    });
  }
  const set = (t) => { for (const f of AIR_MOVERS) f(t, 0.001); };
  let best = from; set(from - 2); craft.forEach((a, i) => at[i].copy(a.obj.position));
  for (let t = from; t < from + 2.2 * T; t += 2) {
    set(t);
    const moved = craft.map((a, i) => { const d = a.obj.position.distanceTo(at[i]); at[i].copy(a.obj.position); return d; });
    if (test(moved)) { best = t; break; }
  }
  set(elapsed);
  return best;
}
/** the aircraft a spotter by the runway watches: the nearest one rolling, landing or lifting off, else one taxiing by */
function spotted(star) {
  let best = null, bd = Infinity;
  for (const a of TRAFFIC.agents) {
    if (a.kind !== 'aircraft' || !a.obj.visible || a.v < 1) continue;
    const p = a.obj.position, rolling = Math.abs(p.z - L.rwy.z) < 90 && p.y < 260 && Math.abs(p.x - 190) < 2600, taxiing = !rolling && Math.abs(p.z - L.twy.z) < 60 && Math.abs(p.x - 190) < 900;
    if (!rolling && !taxiing) continue;
    const d = Math.abs(p.x - 190) + (taxiing ? 3000 : 0) + (a.r < 20 ? 1500 : 0) + (a === star ? -500 : 0);   // (the airliners first)
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}
const _af = new THREE.Vector3(), _as = new THREE.Vector3();
/** where the camera is wanted now (o), for the viewpoint or ride AIR_LIVE is at; false: its moment is over, on to the next */
function liveShot(A, dt) {
  const k = A.v.still ?? A.v.follow, tall = airTall(), o = A.o;
  if (k === 'runway') {
    const c = A.v.pos; A.star = spotted(A.star);
    const p = A.star?.obj.position ?? _af.set(A.v.look[0], 4, A.v.look[2]), d = Math.hypot(p.x - c[0], p.z - c[2]);
    const f = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan((A.star?.r < 20 ? 22 : 46) / d)), 7, 40);
    o.pos.set(...c); o.look.set(p.x, Math.max(4, p.y + 3) + d * 0.3 * Math.tan(THREE.MathUtils.degToRad(f / 2)), p.z);   // (a little below the middle)
    o.fov = tall ? 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(f / 2)) * 1.7)) : f;
    return true;
  }
  if (k === 'approach') {   // (behind it down to the runway and along it as it slows; then the next one coming in)
    A.star ??= TRAFFIC.agents.find((a) => isJet(a) && onRunway(a.obj.position) && a.obj.position.x > 600);
    if (!A.star) return false;
    const { x, y, z } = A.star.obj.position;
    if (Math.abs(z - L.rwy.z) > 12 || x < 320 || !A.star.obj.visible) return A.s < 4;
    if (tall) { o.pos.set(x + 96, y * 1.08 + 10, L.rwy.z - 15); o.look.set(x - 200, y * 0.7 + 2, L.rwy.z + 2); } else { o.pos.set(x + 88, y * 1.08 + 9, L.rwy.z - 30); o.look.set(x - 300, y * 0.66 + 2, L.rwy.z + 4); }
    o.fov = tall ? 60 : 44;
    return true;
  }
  if (A.v.follow) {   // (alongside, a little behind, off its right side, turning with it)
    const j = followers[A.v.follow], p = j.position, big = A.v.follow === 'departure';
    if (big && (!j.visible || p.y > 330)) return false;
    _af.set(1, 0, 0).applyQuaternion(j.quaternion).setY(0).normalize();
    A.fwd ??= _af.clone(); A.fwd.lerp(_af, Math.min(1, dt * 1.2)).normalize();
    _as.set(-A.fwd.z, 0, A.fwd.x);   // (its right)
    const [b, h, r, a, y, q, f] = big ? (tall ? [58, 12, 60, 2, 4, 2, 62] : [40, 9, 46, 16, 4, 4, 42]) : (tall ? [19, 5, 17, 1, 1.4, 1, 60] : [13, 3.6, 13, 6, 1.6, 2, 42]);
    o.pos.copy(p).addScaledVector(A.fwd, -b).addScaledVector(_as, r); o.pos.y += h;
    o.look.copy(p).addScaledVector(A.fwd, a).addScaledVector(_as, -q); o.look.y += y; o.fov = f;
    return true;
  }
  airShot(A.v, A.s, o, tall);   // (still, but for a slow drift out and back)
  return true;
}
/** each frame at airside: the camera on its shot (a moving aircraft's exactly; a spotter's pan eased) */
function airCam(dt) {
  const A = AIR_LIVE; A.s += dt;
  if (!liveShot(A, dt) && !A.over) { A.over = true; airGo(A.v, true); return; }
  if (A.over) return;
  airKeepUp(dt);
  const pan = (A.v.still === 'runway') && !A.first ? Math.min(1, dt * 3.2) : 1; A.first = false;
  roomCam.pos.copy(A.o.pos); roomCam.look.lerp(A.o.look, pan); A.fov += (A.o.fov - A.fov) * Math.min(1, dt * 2.5);
}
let airDipEl = null;
const airDip = (on) => { airDipEl ??= document.querySelector('.vignette').insertAdjacentElement('beforebegin', Object.assign(document.createElement('div'), { className: 'air-dip' })); void airDipEl.offsetWidth; airDipEl.classList.toggle('is-on', on); };
/** to a viewpoint or a ride. Where nothing's about to happen there, the traffic's clock moves on to when it does,
 *  behind a short dip through the haze; else the camera flies across */
async function airGo(v, next = false) {
  const tok = ++airTok, k = v.still ?? v.follow, tall = airTall(), t = nextMoment(v, elapsed + (next ? 4 : 0)), moving = AIR_WHEN[k];
  const make = () => { const A = { v, s: 0, o: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 42 }, star: null, fov: 42, first: true }; return A; };
  hideTip();
  if (!moving && t - elapsed < 7) {
    AIR_LIVE = null; const A = make(); liveShot(A, 0); A.fov = A.o.fov; airFov = A.o.fov;
    return flyTo(A.o.pos, A.o.look, () => { if (tok === airTok && activeRoom === 'C' && mode === 'room') AIR_LIVE = A; });
  }
  airDip(true); await new Promise((r) => setTimeout(r, 260));
  if (tok !== airTok || activeRoom !== 'C' || mode !== 'room') return;
  gsap.killTweensOf(airFly); elapsed = Math.max(elapsed, t);
  for (const f of movers) f(elapsed, 0.016);
  const A = make(); AIR_LIVE = A; liveShot(A, 0); A.fov = airFov = A.o.fov;
  roomCam.pos.copy(A.o.pos); roomCam.look.copy(A.o.look); camera.fov = A.fov; camera.updateProjectionMatrix(); camInit = false;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (tok === airTok) airDip(false);
}
let airFov = null;   // (the angle of view airside, in degrees: portraitFov)
/** With no school to walk through (AIR_ALONE): reception's picture dips to the ramp, and back */
async function enterAirAlone() {
  startVisit('C'); airNote?.remove(); airRunning(true);
  const tok = ++airTok, v = CARDS.C.views[0];
  airDip(true); await new Promise((r) => setTimeout(r, 260));
  worldIn(); setLook('air'); html.classList.add('is-airside'); airOut = true; fitCanvas();
  elapsed = Math.max(elapsed, nextMoment(v, elapsed)); for (const f of movers) f(elapsed, 0.016);
  mode = 'room'; airArrived(); const A = AIR_LIVE; A.fov = airFov;
  roomCam.pos.copy(A.o.pos); roomCam.look.copy(A.o.look); camInit = false;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
  if (tok !== airTok) return;
  airDip(false); backBtn.hidden = false; showCard('C'); history.replaceState(null, '', '#airside');
}
async function leaveAirAlone() {
  backBtn.hidden = true; hideCard(); hideTip(); mode = 'moving'; airTok++;
  airDip(true); await new Promise((r) => setTimeout(r, 260));
  AIR_LIVE = null; airFov = null; html.classList.remove('is-airside'); worldOut();
  history.replaceState(null, '', location.pathname + location.search);
  airOut = false; endVisit(); fitCanvas(); airDip(false); airRunning(false);
}
/** a phone that can't keep the live airside smooth draws it a little less finely (each step after three slow seconds) */
const airPace = { t: 0, n: 0 };
function airKeepUp(dt) {
  if (!AIR_ALONE || !AIR_LIVE || mode !== 'room' || dt > 0.3) return;
  airPace.t += dt; airPace.n++;
  if (airPace.t < 3) return;
  const slow = airPace.t / airPace.n > 0.036; airPace.t = airPace.n = 0;
  if (slow && airSharp > 1) { airSharp = airSharp > 1.5 ? 1.5 : airSharp > 1.25 ? 1.25 : 1; fitCanvas(); }
}
/** out on the ramp, the walk's end: the first viewpoint, from where the camera is */
function airArrived() {
  const v = CARDS.C.views[0], A = AIR_LIVE = { v, s: 0, o: { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 42 }, star: null, fov: camera.fov, first: true };
  liveShot(A, 0); airFov = A.o.fov;
  schoolAway(true);
}
/** leaving airside: the camera is let go of where it is */
function airEnd() { schoolAway(false); airTok++; AIR_LIVE = null; airFov = null; airDip(false); }
/** airside's viewpoints and rides as filmed loops, the traffic moving (video/views, tools/film_airside.py).
 *  k: a viewpoint's `still` or a ride's `follow`, null for none. The loop's first frame shows straight away, the loop
 *  over it as soon as it plays (with reduced motion, or where the phone won't autoplay, that picture stays) */
let stillEl = null, stillNow = null, viewNow = null;
const stillURL = (k) => `video/views/${k}-${innerWidth >= innerHeight ? (!HANDHELD && !SLOW_NET && !AIR_SHOTS[k].fps && Math.max(innerWidth / 1920, innerHeight / 1080) * (devicePixelRatio || 1) > 1.15 ? 'l1440' : 'l') : HANDHELD && FILM_SHAPE.small ? 'p720' : 'p'}`;
async function showStill(k) {
  stillNow = k;
  const drop = (els, ms) => setTimeout(() => els.forEach((o) => { const v = o.querySelector('video'); if (v) { v.pause(); v.removeAttribute('src'); v.load(); } o.remove(); }), ms);
  const old = stillEl ? [...stillEl.children] : [];
  if (!k) { old.forEach((o) => o.classList.remove('is-on')); drop(old, 450); return; }
  if (!stillEl) { stillEl = Object.assign(document.createElement('div'), { className: 'stills' }); document.querySelector('.vignette').before(stillEl); }
  const url = stillURL(k), box = Object.assign(document.createElement('div'), { className: 'still' }), im = Object.assign(new Image(), { alt: '', src: url + '.webp' });
  box.dataset.url = url;
  try { await im.decode(); } catch { return; }
  if (stillNow !== k || activeRoom !== 'C') return;
  box.append(im); stillEl.append(box); void box.offsetWidth; box.classList.add('is-on');
  drop(old, 450);
  if (REDUCED) return;
  const v = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto', src: url + '.mp4' });
  v.addEventListener('playing', () => v.classList.add('is-on'), { once: true });
  box.append(v); v.play().catch(() => {});
}
addEventListener('resize', () => { if (stillNow && stillEl?.lastElementChild?.dataset.url !== stillURL(stillNow)) showStill(stillNow); });
/** the other viewpoints' first frames fetched ahead, one at a time (not on a slow connection: each when it's asked for) */
async function fetchStills() {
  if (SLOW_NET) return;
  for (const v of [...CARDS.C.views, ...CARDS.C.rides]) { if (activeRoom !== 'C') return; try { await Object.assign(new Image(), { src: stillURL(v.still ?? v.follow) + '.webp' }).decode(); } catch { return; } }
}
/** airside where the film of the way out won't load: straight to the ramp's loop and the card */
function airsideStills() {
  startVisit('C'); mode = 'room'; directPage = true;
  showStill('ramp'); backBtn.hidden = false; showCard('C', { still: true }); fetchStills();
  history.replaceState(null, '', '#airside');
}
/** back from a visit as video: the way in reversed, then reception (the live 3D drawn again under it, or its picture) */
async function leaveClip() {
  const id = CLIP_VISIT;
  backBtn.hidden = true; hideCard(); hideTip(); follow = null; showStill(null);
  if (id !== 'C') closePage(); else history.replaceState(null, '', location.pathname + location.search);
  mode = 'moving';
  showSkip(true);
  await CLIPS.play(id, 'out', { rate: REDUCED ? 2 : 1, onShown: () => { if (CLIP_VISIT === id) clipCover = true; } });
  showSkip(false);
  clipCover = false;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  CLIPS.hide(!NO3D);
  CLIP_VISIT = null; mode = 'walk'; activeRoom = null; html.classList.remove('in-room');
}
function filmRoom(id) {
  if (filmWait) return;
  filmWait = Object.assign(document.createElement('div'), { className: 'film-wait glass', role: 'status', textContent: 'Opening the door\u2026' });
  document.body.append(filmWait);
  requestAnimationFrame(() => filmWait?.classList.add('is-on'));
  load3D();
  READY3D_P.then(() => {
    filmWait.remove(); filmWait = null;
    // (the film fades off the same view first)
    setTimeout(() => { if (mode === 'walk' && smoothP > 1 - 0.4 / segs) enterRoom(id); }, 250);
  });
}

/** at reception (the fly-in landed): the visits' clips fetched ahead; on a phone upright with no 3D, reception's own
 *  view (filmed wider than the fly-in's, as the live camera widens: portraitFov) */
function arrivedClips() {
  if (!CLIPS) return;
  airStatus();
  // (upright, reception's own clip covers the film's last frame: the film is let go of, its videos' memory with it)
  if (NO3D) { FILM?.dropDescent(); CLIPS.reception().then((ok) => { if (ok) FILM?.remove(); }); }
  setTimeout(() => CLIPS.prefetch(NO3D && !AIR_ALONE ? ['A', 'B', 'D', 'S', 'C'] : ['A', 'B', 'D', 'S']), 1500);
  if (AIR_ALONE && !SLOW_NET) setTimeout(airsideBehind, 2500);   // (on a slow or metered connection: when airside's button is pressed)
}
/** door C: down the corridor, out of the back doors and up over the school's ramp */
function enterAirside() {
  const c = COURSES.C;
  startVisit('C');
  airNote?.remove();
  worldIn();
  if (LITE) {   // (its light, and the traffic's clock where there's something to see as the walk ends)
    setLook('air');
    elapsed = Math.max(elapsed, nextMoment(CARDS.C.views[0], elapsed) - c.dur / PACE.air);
    for (const f of movers) f(elapsed, 0.016);
  }
  const startLook = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(5).add(camera.position);
  const curve = new THREE.CatmullRomCurve3([camera.position.clone(), ...c.via.map(toWorld), toWorld(c.pos)], false, 'centripetal');
  const endLook = toWorld(camera.aspect < 0.95 ? c.lookP : c.look), st = { t: 0 }, ahead = new THREE.Vector3();
  const apply = () => {
    curve.getPointAt(st.t, roomCam.pos);
    // look where it's going (40 m out along the direction of travel, a little below eye level), then onto the view
    curve.getPointAt(Math.min(1, st.t + 0.04), ahead);
    ahead.sub(roomCam.pos).setY(0);
    if (ahead.lengthSq() < 1e-4) ahead.set(0, 0, -1);
    ahead.normalize().multiplyScalar(40).add(roomCam.pos);
    ahead.y = roomCam.pos.y - 2 - roomCam.pos.y * 0.25;
    roomCam.look.lerpVectors(startLook, ahead, smooth(clamp01(st.t / 0.12))).lerp(endLook, smooth(clamp01((st.t - 0.5) / 0.5)));
  };
  apply();
  roomTl = gsap.timeline({ onComplete: () => { mode = 'room'; backBtn.hidden = false; showCard('C'); history.replaceState(null, '', '#airside'); if (LITE) airArrived(); },
    onReverseComplete: () => { history.replaceState(null, '', location.pathname + location.search); endVisit(); if (LITE) { setLook('day'); worldOut(); } } });
  roomTl.timeScale(REDUCED ? 12 : LITE ? PACE.air : PACE.in);
  showSkip(true);
  roomTl.to(academy.DOORS.C, { open: 1, duration: 1.6, ease: 'sine.inOut' }, 3.2)
    .to(st, { t: 1, duration: c.dur, ease: 'sine.inOut', onUpdate: apply }, 0);
}

// ---------------------------------------------------------------- the card, viewpoints, rides and labels
const card = document.getElementById('card'), tip = document.getElementById('tip');
const field = (k) => card.querySelector(`[data-f="${k}"]`);
let follow = null;
function showCard(id, { still = false, picked = null } = {}) {   // (still: the viewpoints and rides are filmed loops, showStill)
  const c = CARDS[id];
  viewNow = picked;
  if (!CLIP_VISIT) showSkip(false);
  field('eyebrow').textContent = c.eyebrow; field('title').textContent = c.title; field('lede').textContent = c.lede;
  field('points').replaceChildren(...c.points.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  const btns = (list, onPick) => list.map((v, i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: v.label });
    b.setAttribute('aria-pressed', String(picked ? v === picked : i === 0 && list === c.views));
    b.addEventListener('click', () => { card.querySelectorAll('.card__grid button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); onPick(v); if (matchMedia('(max-width: 700px), (max-height: 500px)').matches) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });   // (a phone's rows scroll: the picked one in sight)
    return b;
  });
  field('views-wrap').hidden = !c.views; field('rides-wrap').hidden = !c.rides;
  if (c.views) field('views').replaceChildren(...btns(c.views, (v) => { follow = null; viewNow = v; card.classList.toggle('is-compact', !!v.pos); if (still) return showStill(v.still); if (LITE) return void airGo(v); flyTo(v.pos ? new THREE.Vector3(...v.pos) : toWorld(COURSES.C.pos), v.look ? new THREE.Vector3(...v.look) : toWorld(COURSES.C.look)); }));
  if (c.rides) field('rides').replaceChildren(...btns(c.rides, (v) => { viewNow = v; card.classList.add('is-compact'); if (still) return showStill(v.follow); if (LITE) return void airGo(v); follow = v.follow; }));
  card.classList.toggle('is-compact', !!(picked?.pos || picked?.follow));
  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('is-open'));
}
function hideCard() { card.classList.remove('is-open'); setTimeout(() => { if (!card.classList.contains('is-open')) card.hidden = true; }, 400); }
const airFly = { t: 0 };   // (one flight at a time: a new one takes over from where the camera is)
/** fly the camera between viewpoints: up and over in an arc, turning as it goes */
function flyTo(pos, look, done) {
  const p0 = roomCam.pos.clone(), l0 = roomCam.look.clone(), st = airFly;
  const lift = Math.min(160, p0.distanceTo(pos) * 0.25);
  gsap.killTweensOf(airFly); airFly.t = 0;
  gsap.to(airFly, { t: 1, duration: 1.7, ease: 'power2.inOut', onUpdate: () => {
    roomCam.pos.lerpVectors(p0, pos, st.t); roomCam.pos.y += Math.sin(Math.PI * st.t) * lift;
    roomCam.look.lerpVectors(l0, look, smooth(st.t));
  }, onComplete: done });
}
const _fw = new THREE.Vector3();
/** chase camera behind a moving aircraft */
/** The ride camera. An airliner is followed in polar terms round it (an angle, a distance, a height), so the camera
 *  can never cut through it, whatever it does: on the ground (at the gate, pushing back, taxiing, holding short) it
 *  circles slowly, high and well clear; for the take-off it swings round to behind and above and follows the climb.
 *  Every one of those numbers eases, so there are no jumps. The trainer keeps a plain chase. */
const _cc = new THREE.Vector3();
function followCam(obj, dt) {
  _fw.set(1, 0, 0).applyQuaternion(obj.quaternion);     // the models' noses are +X
  const phase = obj.userData.phase;
  if (!phase) {
    const want = obj.position.clone().addScaledVector(_fw, -28).add(new THREE.Vector3(0, 7, 0));
    roomCam.pos.lerp(want, Math.min(1, dt * 3));
    roomCam.look.lerp(obj.position.clone().addScaledVector(_fw, 30), Math.min(1, dt * 4));
    return;
  }
  const c = (obj.userData.cam ??= { a: null, r: 64, h: 26, centre: obj.position.clone() });
  c.centre.lerp(obj.position, Math.min(1, dt * 2.2));
  const yaw = Math.atan2(-_fw.z, _fw.x);                // the aircraft's heading (angle of its nose in x / -z)
  const behind = yaw + Math.PI;
  if (c.a === null) c.a = phase === 'gate' || phase === 'push' ? Math.PI / 2 : behind + 0.9;   // (first frame: over the apron, or off the tail)
  const air = phase === 'takeoff';
  if (air) {
    // swing round to behind, the short way, and close in a little: the departure seen from behind and above
    const d = Math.atan2(Math.sin(behind - c.a), Math.cos(behind - c.a));
    c.a += d * Math.min(1, dt * 0.8);
    c.r += (78 - c.r) * Math.min(1, dt * 0.6); c.h += (20 - c.h) * Math.min(1, dt * 0.6);
  } else if (phase === 'gate' || phase === 'push') {
    // by the terminal: sweep slowly to and fro on the apron side only (north, -z), never over the terminal behind
    c.t = (c.t ?? 0) + dt;
    const want = Math.PI / 2 + 1.05 * Math.sin(c.t * 0.11);
    c.a += Math.atan2(Math.sin(want - c.a), Math.cos(want - c.a)) * Math.min(1, dt * 0.8);
    c.r += (62 - c.r) * Math.min(1, dt * 0.6); c.h += (26 - c.h) * Math.min(1, dt * 0.6);
  } else {
    c.a += dt * 0.07;                                    // out on the taxiway: a slow circle (a turn in about 90 s)
    c.r += (62 - c.r) * Math.min(1, dt * 0.6); c.h += (26 - c.h) * Math.min(1, dt * 0.6);
  }
  _cc.set(c.centre.x + Math.cos(c.a) * c.r, c.centre.y + c.h, c.centre.z - Math.sin(c.a) * c.r);
  roomCam.pos.lerp(_cc, Math.min(1, dt * 4));
  _cc.copy(c.centre).addScaledVector(_fw, air ? 45 : 0).add(new THREE.Vector3(0, air ? 4 : 2.5, 0));
  roomCam.look.lerp(_cc, Math.min(1, dt * 3));
}
function hideTip() { tip.style.opacity = '0'; }
/** is the pointer over the page's own controls (the card, the back button)? */
const onUI = (e) => !!e.target.closest?.('button, .card, a');
const _tp = new THREE.Vector3(), _tipCam = new THREE.PerspectiveCamera(42, 1, 0.1, 9000), _tc = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 42 };
addEventListener('pointermove', (e) => {
  if (onUI(e)) return hideTip();
  if (activeRoom !== 'C' || mode !== 'room') return hideTip();
  // (over a filmed viewpoint: its camera where the loop has it now, the picture's sides cropped as object-fit does)
  let cam = camera, kx = 1, ky = 1;
  if (stillNow) {
    const v = CARDS.C.views.find((q) => q.still === stillNow); if (!v || AIR_SHOTS[v.still].cam) return hideTip();
    const tall = innerWidth < innerHeight, a = tall ? 0.5 : 16 / 9, o = _tc; cam = _tipCam;
    airShot(v, stillEl?.lastElementChild?.querySelector('video')?.currentTime || 0, o, tall);
    cam.fov = o.fov; cam.aspect = a; cam.position.copy(o.pos); cam.lookAt(o.look); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    kx = Math.max(1, innerHeight * a / innerWidth); ky = Math.max(1, innerWidth / a / innerHeight);
  }
  let best = null, bd = 48;
  for (const pl of PLACES()) {
    _tp.set(pl[0], pl[1], pl[2]).project(cam);
    if (_tp.z > 1) continue;
    const d = Math.hypot((_tp.x * kx + 1) / 2 * innerWidth - e.clientX, (1 - _tp.y * ky) / 2 * innerHeight - e.clientY);
    if (d < bd) { bd = d; best = pl; }
  }
  if (!best) return hideTip();
  tip.innerHTML = `<strong>${best[3]}</strong>${best[4]}`;
  tip.style.left = Math.min(innerWidth - 280, e.clientX + 16) + 'px'; tip.style.top = e.clientY + 16 + 'px'; tip.style.opacity = '1';
});
backBtn.addEventListener('click', leaveRoom);
// the browser's own Back (or a cleared hash) leaves the room too
addEventListener('hashchange', () => { if (!location.hash && mode === 'room') leaveRoom(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') leaveRoom(); });

// pointer picking on the door leaves, once the walk has arrived in front of them
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function doorAt(x, y) {
  if (!academy || mode !== 'walk' || smoothP < 1 - 0.35 / segs) return null;
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const ids = ['A', 'B', 'C', 'G08', 'G09'];
  const hit = ray.intersectObjects(ids.map((k) => academy.DOORS[k]?.leaf).filter(Boolean), false)[0];
  return hit ? hit.object.userData.room : null;
}
function setHover(id) {
  if (id === hovered) return;
  hovered = id;
  canvas.style.cursor = id ? 'pointer' : '';
  for (const [k, d] of Object.entries(academy?.DOORS ?? {})) gsap.to(d, { hover: k === id ? 1 : 0, duration: 0.35 });
}
// ---------------------------------------------------------------- door chooser and Explore menu (as on the Ground School site)
const doorsNav = document.getElementById('doors'), exploreNav = document.getElementById('explore'), exploreToggle = document.getElementById('exploreToggle');
doorsNav.addEventListener('click', (e) => {
  const f = e.target.closest('[data-floor]'); if (f) return showFloor(f.dataset.floor);
  const b = e.target.closest('[data-room]'); if (b) enterRoom(b.dataset.room);
});
/* The campus directory (CAMPUS_FLOORS > 2): reception's chooser becomes the building's directory, a tab per floor and
   a button per room (its code, its name, what it is); the Explore menu lists the floors. */
const escH = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
if (CAMPUS_FLOORS > 2) {
  const floors = FLOORS_INFO.slice(0, CAMPUS_FLOORS);
  const roomBtn = (r) => `<button type="button" data-room="${escH(r.id)}"><span class="doors__tag${r.floor !== 'G' ? ' doors__tag--up' : ''}">${escH(r.code)}</span><span class="doors__body"><strong>${escH(r.name)}</strong><span>${escH(r.sub ?? r.group ?? ({ A: 'Capt. Choudhary Sourabh, his story', B: 'Who we are and how we work', C: 'Out onto the airfield' }[r.id] ?? r.info.split(/[,.]/)[0]))}${r.status === 'planned' ? ' · coming soon' : ''}</span></span></button>`;
  doorsNav.classList.add('doors--campus');
  doorsNav.setAttribute('data-lenis-prevent', '');   // (its list scrolls under a finger, the page itself held still)
  doorsNav.innerHTML = `<p class="doors__title"><span>Reception · </span>where would you like to go?</p>
    <div class="doors__tabs" role="tablist" aria-label="Floors">${floors.map((f, i) => `<button type="button" role="tab" data-floor="${f.key}" aria-selected="${i === 0}"><b>${f.short}</b><span>${escH(f.division)}</span></button>`).join('')}</div>
    ${floors.map((f, i) => `<div class="doors__floor" role="tabpanel" data-floor-panel="${f.key}"${i ? ' hidden' : ''}><p class="doors__purpose">${escH(f.label)} · ${escH(f.purpose)}</p><div class="doors__rooms">${CAMPUS.filter((r) => r.floor === f.key).map(roomBtn).join('')}</div></div>`).join('')}`;
  const list = document.getElementById('exploreList');
  list.querySelectorAll('[data-go]:not([data-go="overview"]):not([data-go="school"]):not([data-go="lobby"])').forEach((b) => b.remove());
  list.insertAdjacentHTML('beforeend', floors.map((f) => `<button type="button" data-go="floor-${f.key}"><span class="explore__tag">${f.short}</span>${escH(f.division)}</button>`).join(''));
}
function showFloor(key) {
  for (const t of doorsNav.querySelectorAll('[data-floor]')) t.setAttribute('aria-selected', String(t.dataset.floor === key));
  for (const p of doorsNav.querySelectorAll('[data-floor-panel]')) p.hidden = p.dataset.floorPanel !== key;
  moreRooms(); setTimeout(moreRooms, 900);   // (and once its buttons have risen into place)
}
/** on a phone the rooms scroll inside the panel: its lower edge fades while there are more below */
function moreRooms() {
  for (const l of doorsNav.querySelectorAll('.doors__rooms')) if (l.clientHeight) l.classList.toggle('has-more', l.scrollHeight - l.scrollTop - l.clientHeight > 6);
}
doorsNav.addEventListener('scroll', moreRooms, { passive: true, capture: true });
addEventListener('resize', moreRooms);
// Enquire (on every room's page): the Help & Support Centre's page, the room already chosen in its form
pageEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-enquire]'); if (!b) return;
  openPage('G07');
  const sel = pageEl.querySelector('[data-page="G07"] select[name="service"]');
  if (sel) { sel.value = b.dataset.enquire; sel.closest('form')?.querySelector('input[name="name"]')?.focus({ preventScroll: true }); }
  sel?.closest('form')?.scrollIntoView({ block: 'center' });
});
pageEl.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-enquiry-form]'); if (!f) return;
  e.preventDefault();
  if (!CONTACT.email) return;
  const d = new FormData(f), kind = f.dataset.enquiryForm || 'Enquiry';
  const extra = [['experience', 'Experience'], ['organisation', 'Organisation']].filter(([k]) => d.get(k)).map(([k, l]) => `${l}: ${d.get(k)}`);
  const body = [d.get('message') || '', ...extra, `${d.get('name')}\n${d.get('contact')}`].filter(Boolean).join('\n\n');
  location.href = `mailto:${CONTACT.email}?subject=${encodeURIComponent(`${kind}: ${d.get('service')}`)}&body=${encodeURIComponent(body)}`;
});
// (a finger down on a room's button: its clip starts loading in full, the moment before the click; on a phone only the
// first bytes of each were loaded ahead, clips.js warm)
let warmT = 0;
addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('[data-room], [data-go]'), id = b?.dataset.room || b?.dataset.go;
  if (!id || !CLIPS || (id === 'C' && !NO3D)) return;
  // (a finger may only be scrolling the list: it has to stay a moment, or the clip's megabytes would load for nothing)
  if (e.pointerType === 'touch') { clearTimeout(warmT); warmT = setTimeout(() => CLIPS.warm(id), 160); } else CLIPS.warm(id);
}, { passive: true, capture: true });
addEventListener('pointercancel', () => clearTimeout(warmT), { passive: true, capture: true });   // (it scrolls)
function setDoorsVisible(on) {
  if (on === !doorsNav.hidden && doorsNav.classList.contains('is-open') === on) return;
  if (on) { doorsNav.hidden = false; requestAnimationFrame(() => { doorsNav.classList.add('is-open'); moreRooms(); }); setTimeout(moreRooms, 900); }
  else { doorsNav.classList.remove('is-open'); setTimeout(() => { if (!doorsNav.classList.contains('is-open')) doorsNav.hidden = true; }, 450); }
}
exploreToggle.addEventListener('click', () => { const on = !exploreNav.classList.contains('is-open'); exploreNav.classList.toggle('is-open', on); exploreToggle.setAttribute('aria-expanded', String(on)); });
/** scroll to a shot by name, then (for A/B/C) open that door once the walk has arrived */
function goTo(where) {
  exploreNav.classList.remove('is-open'); exploreToggle.setAttribute('aria-expanded', 'false');
  if (mode !== 'walk') { if (mode === 'room') { leaveRoom(); const wait = () => (mode === 'walk' ? goTo(where) : setTimeout(wait, 200)); setTimeout(wait, 200); } return; }
  const shots = [...document.querySelectorAll('.shot')].map((el) => el.dataset.shot);
  const name = { overview: 'overview', school: 'academy-street', lobby: 'reception' }[where] ?? 'reception';
  const max = document.documentElement.scrollHeight - innerHeight;
  if (FILM_LIVE) flyIn(); else if (!ARRIVED) lenis.scrollTo(max * shots.indexOf(name) / (shots.length - 1), { duration: 2.2 });
  if (where.startsWith('floor-')) { const wait = () => (smoothP > 0.995 ? showFloor(where.slice(6)) : setTimeout(wait, 150)); setTimeout(wait, 400); return; }
  if (isRoomId(where)) { const wait = () => (smoothP > 0.995 ? enterRoom(where) : setTimeout(wait, 150)); setTimeout(wait, 400); }
}
document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) goTo(g.dataset.go); });

// cursor parallax: at a viewpoint or in a room, the view drifts gently with the pointer
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
addEventListener('pointermove', (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; });

// (on the window: the scroll sections lie over the canvas and would swallow canvas events)
addEventListener('pointermove', (e) => setHover(onUI(e) ? null : doorAt(e.clientX, e.clientY)));
addEventListener('click', (e) => { if (onUI(e)) return; const id = doorAt(e.clientX, e.clientY); if (id) enterRoom(id); });

// ---------------------------------------------------------------- scroll: Lenis + ScrollTrigger
const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);
PAGES = initPages(pageEl, gsap);
const lenis = new Lenis({ duration: 1.5, smoothWheel: true, wheelMultiplier: 0.9 });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((time) => lenis.raf(time * 1000));
gsap.ticker.lagSmoothing(0);

const state = { p: 0 };
ScrollTrigger.create({
  trigger: '#story', start: 'top top', end: 'bottom bottom', scrub: 1.2,
  onUpdate: (self) => { if (!FILM_WANTED) state.p = self.progress; },   // (with the film, the film sets it: frame)
});
const dbg = document.getElementById('debug');
if (DEBUG) {
  dbg.hidden = false;
  window.__dbg = { lowMem: LOW_MEM, res: () => ({ superSample, pixelRatio: renderer.getPixelRatio(), RES }), released: () => releasedTex, traffic: TRAFFIC,
    scene, camera, renderer, L, enterRoom, get academy() { return academy; },
    view(p, t) { mode = 'moving'; roomCam.pos.set(...p); roomCam.look.set(...t); }, // park the camera anywhere
    walk() { mode = 'walk'; },
    setTime(t) { elapsed = t; },
    get ready3d() { return READY3D && !sceneHidden; }, get crowd() { return CROWD; }, stillCheck: () => { const m = new THREE.Matrix4(), out = []; for (const o of STILL) o.traverse((q) => { if (!q.matrixAutoUpdate) return; m.compose(q.position, q.quaternion, q.scale); if (m.elements.some((v, i) => Math.abs(v - q.matrix.elements[i]) > 1e-3)) out.push(q.name || q.type); }); return [STILL.length, out.length, out.slice(0, 8)]; }, get air() { return { ...AIR, view: AIR_LIVE?.v.label, s: AIR_LIVE?.s }; }, get models() { return models; },
    filmRooms: (o) => recordWalks(o).catch((e) => { console.error(e); document.title = 'REC FAILED ' + e; }),
    filmViews: (o) => recordViews(o).catch((e) => { console.error(e); document.title = 'REC FAILED ' + e; }),
    bakeWindows, get indoors() { return indoors; },
    streetNet,                                                                     // the loading map's data, live                                                   // jump the traffic's clock (s)
  };
}

// ---------------------------------------------------------------- frame loop
const clock = new THREE.Clock();
const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), local = new THREE.Vector3(), _right = new THREE.Vector3();
let flyMoved = 0, smoothP = 0, elapsed = 0, entranceOpen = 0, exitOpen = 0, camInit = false;
const sPos = new THREE.Vector3(), sTgt = new THREE.Vector3();
let interiorHidden = false, ACAD_INTERIOR = null, frameNo = 0;
const _shLast = new THREE.Vector3(), _shC = new THREE.Vector3(), _shT = new THREE.Vector3(), _shX = new THREE.Vector3(), _shY = new THREE.Vector3();   // (the shadow box's centre)
// Supersampling, decided from the frame rate: frames timed over three seconds once the load is over; on while they
// average under 20 ms, and then kept for the visit (switched off again, the picture went visibly softer). Not on a screen already at 1.5x or more, a handheld or a light device. (A frame over 200 ms is a hidden or
// stalled tab: not counted.)
const RES = { t: 0, n: 0, sum: 0, last: 0 };
function tuneResolution() {
  const now = performance.now(), d = now - RES.last;
  RES.last = now;
  if (!resReady || HANDHELD || LOW_MEM || (devicePixelRatio || 1) >= 1.5 || d > 200) return;
  RES.sum += d; RES.n++;
  if (now - RES.t < 3000 || RES.n < 30) return;
  const avg = RES.sum / RES.n;
  RES.t = now; RES.sum = RES.n = 0;
  if (!superSample && avg < (activeRoom === 'C' ? 12 : 20)) { superSample = true; fitCanvas(); }   // (on, never back off: the picture never gets softer during a visit)
}

// ---- small things far off are not drawn: a mesh whose radius would cover under ~2.5 pixels (a desk inside the school
// seen from the sky, a forklift across the field, a headset on a desk). Done with render layers, not `visible`, so it
// never fights the code that shows and hides things; a slice of the list is checked each frame, rescanned every 4 s.
const CULL = { list: [], i: 0, scanAt: 0, off: new Set() };
const _cullC = new THREE.Vector3();
function detailCull() {
  if (mode === 'room' && !(LITE && activeRoom === 'C')) {                           // (in a room: everything, as it was)
    if (CULL.off.size) { for (const m of CULL.off) m.layers.mask = (m.userData.lm ?? 1) | (m.userData.inside ? 2 : 0); CULL.off.clear(); }
    return;
  }
  if (elapsed > CULL.scanAt) {
    CULL.scanAt = elapsed + 4; CULL.list.length = 0;
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.frustumCulled || o.userData.noCull) return;
      const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
      const r = g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
      if (r > 0 && r < 14) { o.userData.cullR = r; CULL.list.push(o); }
    });
  }
  const N = CULL.list.length; if (!N) return;
  const f = (renderer.domElement.height / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), cpx = 2.5;
  for (let k = REC ? N : Math.min(N, 900); k > 0; k--) {
    const o = CULL.list[CULL.i++ % N];
    _cullC.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld);
    const px = o.userData.cullR * f / Math.max(1, _cullC.distanceTo(camera.position)), off = CULL.off.has(o);
    if (!off && px < cpx) { o.userData.lm = o.layers.mask; o.layers.set(31); CULL.off.add(o); }
    else if (off && px > cpx + 0.5) { o.layers.mask = (o.userData.lm ?? 1) | (o.userData.inside ? 2 : 0); CULL.off.delete(o); }
  }
}
// ---- inside the school the world beyond its grounds isn't drawn: at reception it was 95% of the triangles (6.2
// million, 15 fps; without it 274 thousand, 41 fps). The camera sees only layer 1 there: the school, its lights, what
// stands within NEAR metres of it (the grounds, the car park, the trees outside the windows: drawn as ever, sharp and
// in their place), and beyond them a photograph of the rest from each floor (data/windows/, baked without the near
// things: __dbg.bakeWindows). The photograph is laid on a shell round the building whose floor is the ground itself, so
// the roads and fields outside move as they should as you walk; what stands up far off is laid on its dome, 160 m out.
// (A big instanced set that runs past the school, the trees of the whole town, is drawn indoors as a copy of only its
// near instances.)
const INSIDE = 1;
const WIN_BOX = { x: 13.8, z0: 0.3, z1: -22.9, y: 9.6 };              // (y: raised to the campus's top floor once the school is built)              // the building in its own space (academy.js FF)
const WIN_SPOTS = { g: [0, 1.7, -3], f: [0, 6.0, -6] };                // where each floor's view is photographed from
const NEAR = 90;                                                       // (m from the building's middle)
// (the front, where the glass is, the sharpest; behind, only door C looks out; straight down is the school's own floor)
const WIN_FACES = [['px', [1, 0, 0], [0, 1, 0], 1536], ['nx', [-1, 0, 0], [0, 1, 0], 1536], ['py', [0, 1, 0], [0, 0, -1], 512],
  ['ny', [0, -1, 0], [0, 0, 1], 256], ['pz', [0, 0, 1], [0, 1, 0], 2048], ['nz', [0, 0, -1], [0, 1, 0], 1024]];
const WIN_V = 4;
const WIN_BASIS = WIN_FACES.map(([, d, u]) => {   // each photograph's camera: its right, up and forward
  const c = new THREE.PerspectiveCamera(90, 1, 0.1, 10); c.up.set(...u); c.lookAt(...d); c.updateMatrixWorld();
  const e = c.matrixWorld.elements;
  return { x: new THREE.Vector3(e[0], e[1], e[2]), y: new THREE.Vector3(e[4], e[5], e[6]), d: new THREE.Vector3(...d) };
});
const WIN_C = new THREE.Vector3(L.acad.x, 3, L.acad.z - 10);
const winSpot = (k) => new THREE.Vector3(L.acad.x + WIN_SPOTS[k][0], 0.05 + WIN_SPOTS[k][1], L.acad.z + WIN_SPOTS[k][2]);
let WINDOW_VIEW = null, WINDOW_VIEW_P = null, WIN_MATS = {}, indoors = false, insideTag = 0, BAKING = false;
function windowMaterial(faces, spot) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uC: { value: spot }, uD: { value: WIN_BASIS.map((b) => b.d) }, uX: { value: WIN_BASIS.map((b) => b.x) }, uY: { value: WIN_BASIS.map((b) => b.y) },
      f0: { value: faces[0] }, f1: { value: faces[1] }, f2: { value: faces[2] }, f3: { value: faces[3] }, f4: { value: faces[4] }, f5: { value: faces[5] },
    },
    vertexShader: `varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uC; uniform vec3 uD[6]; uniform vec3 uX[6]; uniform vec3 uY[6];
      uniform sampler2D f0; uniform sampler2D f1; uniform sampler2D f2; uniform sampler2D f3; uniform sampler2D f4; uniform sampler2D f5;
      varying vec3 vW;
      void main() {
        // which photograph (px nx py ny pz nz): as weights, no loops or branches (Windows' shader compiler spent a
        // minute and a half on the looped, branching version)
        vec3 d = normalize(vW - uC), a = abs(d);
        float sx = step(a.y, a.x) * step(a.z, a.x), sy = (1.0 - sx) * step(a.z, a.y), sz = 1.0 - sx - sy;
        float w0 = sx * step(0.0, d.x), w1 = sx - w0, w2 = sy * step(0.0, d.y), w3 = sy - w2, w4 = sz * step(0.0, d.z), w5 = sz - w4;
        vec3 D = w0 * uD[0] + w1 * uD[1] + w2 * uD[2] + w3 * uD[3] + w4 * uD[4] + w5 * uD[5];
        vec3 X = w0 * uX[0] + w1 * uX[1] + w2 * uX[2] + w3 * uX[3] + w4 * uX[4] + w5 * uX[5];
        vec3 Y = w0 * uY[0] + w1 * uY[1] + w2 * uY[2] + w3 * uY[3] + w4 * uY[4] + w5 * uY[5];
        vec2 uv = 0.5 + 0.5 * vec2(dot(d, X), dot(d, Y)) / dot(d, D);
        vec2 gx = dFdx(uv), gy = dFdy(uv);
        float seam = step(0.01, max(dot(gx, gx), dot(gy, gy)));   // (where two photographs meet: no blur from the jump)
        gx *= 1.0 - seam; gy *= 1.0 - seam;
        vec3 c = w0 * textureGrad(f0, uv, gx, gy).rgb + w1 * textureGrad(f1, uv, gx, gy).rgb + w2 * textureGrad(f2, uv, gx, gy).rgb
          + w3 * textureGrad(f3, uv, gx, gy).rgb + w4 * textureGrad(f4, uv, gx, gy).rgb + w5 * textureGrad(f5, uv, gx, gy).rgb;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide, fog: false, toneMapped: false,   // (the photographs are the finished picture already)
  });
}
/** One set of photographs: 'full' (everything but the school: what the windows show with the
 *  school alone) or 'far' (without the near things, where they're drawn live) */
async function windowSet(set) {
  const tl = new BitmapTextureLoader();
  const floor = (k) => Promise.all(WIN_FACES.map(([n]) => tl.loadAsync(`data/windows/${set}${LOW_MEM ? '_low' : ''}/${k}_${n}.jpg?v=${WIN_V}`).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
  })));
  const [g, f] = await Promise.all([floor('g'), floor('f')]);
  const mats = { g: windowMaterial(g, winSpot('g')), f: windowMaterial(f, winSpot('f')), tex: [...g, ...f] };
  for (const t of mats.tex) { renderer.initTexture(t); await breathe(); }
  return mats;
}
let WIN_SET = 'far', NEAR_LIVE = false;
/** the photographs (once the school is built): the shell, on layer 1 only, so only the indoor camera draws it */
function loadWindowView() {
  return (WINDOW_VIEW_P ??= (async () => {
    // (the world built first, without the film: its near things are ready to draw from the start)
    WIN_SET = LITE ? 'full' : 'far'; NEAR_LIVE = !LITE;
    WIN_MATS = { [WIN_SET]: await windowSet(WIN_SET) };
    const M = WIN_MATS[WIN_SET], R = 160, shell = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 32), M.g);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(R * 0.995, 96).rotateX(-Math.PI / 2).translate(0, -0.08, 0), M.g);   // (under the lawns and paths drawn live)
    shell.add(dome, ground);
    shell.position.set(WIN_C.x, 0, WIN_C.z);
    shell.traverse((o) => { o.layers.set(INSIDE); o.castShadow = o.receiveShadow = false; o.frustumCulled = false; o.userData.noCull = true; });
    shell.name = 'window view';
    scene.add(shell);
    // (its shaders compiled now, in parallel, not on the first frame indoors)
    for (const m of [M.g, M.f]) { ground.material = m; await renderer.compileAsync(ground, camera, scene).catch(() => {}); }
    ground.material = M.g;
    WINDOW_VIEW = shell;
    return shell;
  })().catch((e) => { console.warn('window view: the outside drawn instead', e); return null; }));
}
/** what's drawn indoors (layer 1): the school, and of the rest, by roleOf, the near things and near copies */
function roleOf(o) {
  if (o.userData.role) return o.userData.role;
  let role = 'far';
  if (o.isMesh && !o.userData.noCull) {
    if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); _sph.copy(o.boundingSphere); }
    else { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); _sph.copy(g.boundingSphere); }
    _sph.applyMatrix4(o.matrixWorld);
    const d = _sph.center.distanceTo(WIN_C);
    const g = o.geometry, tris = ((g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3) * (o.isInstancedMesh ? o.count : 1);
    if (d - _sph.radius > NEAR) role = 'far';
    // (light things only: the parked cars are 120 thousand triangles each, a million between them through the
    // upstairs windows, and still: the photograph has them)
    else if (_sph.radius < 100) role = tris < 30000 ? 'near' : 'far';
    // (a big set of many, still and plain: trees, lamps, the town's blocks; a few cars of a fleet move, and stay far)
    else if (o.isInstancedMesh && o.count > 30 && !Object.values(o.geometry.attributes).some((a) => a.isInstancedBufferAttribute)) role = 'split';
  }
  return (o.userData.role = role);
}
const _nm = new THREE.Matrix4(), _np = new THREE.Vector3(), _nc = new THREE.Color();
/** an instanced set's instances within NEAR of the school, as their own mesh, drawn only indoors */
function nearCopy(o) {
  const keep = [];
  for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, _nm); _np.setFromMatrixPosition(_nm).applyMatrix4(o.matrixWorld); if (_np.distanceTo(WIN_C) < NEAR + 15) keep.push(i); }
  if (!keep.length) return null;
  const c = new THREE.InstancedMesh(o.geometry, o.material, keep.length);
  keep.forEach((i, k) => { o.getMatrixAt(i, _nm); c.setMatrixAt(k, _nm); if (o.instanceColor) { o.getColorAt(i, _nc); c.setColorAt(k, _nc); } });
  c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.updateMatrixWorld(true);
  c.castShadow = o.castShadow; c.receiveShadow = o.receiveShadow;
  c.customDepthMaterial = o.customDepthMaterial; c.customDistanceMaterial = o.customDistanceMaterial;
  c.computeBoundingSphere();
  c.layers.set(INSIDE); c.userData.role = 'copy'; c.userData.noCull = true; c.userData.of = keep;
  return c;
}
/** every mesh outside the school (not the window view, not the near copies), with its role */
function eachOutside(fn) {
  const walk = (o) => {
    if (o === academy?.group || o === WINDOW_VIEW || o.userData.role === 'copy') return;
    if (o.isMesh) fn(o, roleOf(o));
    for (const c of o.children) walk(c);
  };
  walk(scene);
}
function markInside() {
  academy.group.traverse((a) => { a.userData.inside = true; if (!CULL.off.has(a)) a.layers.enable(INSIDE); });
  if (!NEAR_LIVE) return;   // (the near things not drawn yet: the 'full' photographs show them)
  const copies = [];
  eachOutside((o, r) => {
    if (r === 'near') { o.userData.inside = true; if (!CULL.off.has(o)) o.layers.enable(INSIDE); }
    else if (r === 'split' && !o.userData.copy) { const c = nearCopy(o); o.userData.copy = c ?? 'none'; if (c) copies.push(c); }
  });
  for (const c of copies) scene.add(c);
}
/** whether the camera is within the school's walls */
function inSchool() {
  if (!academy) return false;
  const x = camera.position.x - L.acad.x, z = camera.position.z - L.acad.z;
  return Math.abs(x) < WIN_BOX.x && z < WIN_BOX.z0 && z > WIN_BOX.z1 && camera.position.y < WIN_BOX.y;
}
/** whether the camera is inside the school (with its window view ready): then only layer 1 is drawn */
function cullOutside() {
  let want = false;
  if (WINDOW_VIEW && academy && !REC && !BAKING && activeRoom !== 'C') {   // (on the way out to airside: the world itself through the glass)
    want = inSchool();
  }
  // (what's added as the load goes on, the room's screens: sorted too, looked for every two seconds)
  if (want && (!indoors || elapsed > insideTag)) { insideTag = elapsed + 2; markInside(); }
  if (want) { const M = WIN_MATS[WIN_SET], m = camera.position.y > 4.4 ? M.f : M.g; for (const o of WINDOW_VIEW.children) o.material = m; }
  if (want === indoors) return;
  indoors = want;
  camera.layers.set(want ? INSIDE : 0);
  renderer.shadowMap.needsUpdate = true;
}
/** (?debug, the film's load, everything loaded) both sets of the window view photographed, each floor's six faces
 *  posted to tools/frame_receiver.py (its folder's window_full_g_px.jpg ...): copy them into data/windows/full/ and
 *  data/windows/far/ as g_px.jpg ..., and raise WIN_V */
async function bakeWindows(sink = 'http://localhost:5181') {
  if (!academy) return 'no school yet';
  BAKING = true; cullOutside();
  renderer.setAnimationLoop(null);
  const pr = renderer.getPixelRatio(), cam = new THREE.PerspectiveCamera(90, 1, 0.3, camera.far);
  cam.layers.enable(31);                                    // (and the small things culled for the main camera)
  const live = NEAR_LIVE; NEAR_LIVE = true; markInside();   // (every role and near copy settled)
  const hidden = [], shrunk = [], zero = new THREE.Matrix4().makeScale(0, 0, 0);
  academy.group.visible = false; if (WINDOW_VIEW) WINDOW_VIEW.visible = false;
  renderer.shadowMap.needsUpdate = false;                   // (the shadows as they are: the school's own on the ground)
  const out = [];
  const shoot = async (set) => {
    for (const k of ['g', 'f']) {
      cam.position.copy(winSpot(k));
      for (const [n, d, u, size] of WIN_FACES) {
        renderer.setPixelRatio(1); renderer.setSize(size, size, false);
        cam.up.set(...u); cam.lookAt(cam.position.x + d[0], cam.position.y + d[1], cam.position.z + d[2]); cam.updateMatrixWorld();
        renderer.render(scene, cam);
        const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.92));
        await fetch(`${sink}/file?name=window_${set}_${k}_${n}.jpg`, { method: 'POST', body: blob });
        out.push(`${set} ${k}_${n} ${(blob.size / 1024) | 0} KB`);
      }
    }
  };
  try {
    await shoot('full');
    // (then without the near things, drawn live indoors: the near instances of the big sets shrunk to nothing)
    scene.traverse((o) => {
      if (o.userData.role === 'near' && o.visible) hidden.push(o);
      if (o.userData.role === 'split' && o.userData.copy?.isMesh) {
        const m = []; for (const i of o.userData.copy.userData.of) { o.getMatrixAt(i, _nm); m.push([i, _nm.clone()]); o.setMatrixAt(i, zero); }
        o.instanceMatrix.needsUpdate = true; shrunk.push([o, m]);
      }
    });
    for (const o of hidden) o.visible = false;
    out.push(`${hidden.length} near things and ${shrunk.length} sets' near instances left out of 'far'`);
    await shoot('far');
  } finally {
    academy.group.visible = true; if (WINDOW_VIEW) WINDOW_VIEW.visible = true;
    for (const o of hidden) o.visible = true;
    for (const [o, m] of shrunk) { for (const [i, mx] of m) o.setMatrixAt(i, mx); o.instanceMatrix.needsUpdate = true; }
    NEAR_LIVE = live;
    renderer.setPixelRatio(pr); BAKING = false; fitCanvas();
    renderer.setAnimationLoop(frame);
  }
  return out;
}
function frame() {
  if (!REC) tuneResolution();
  const dt = REC ? REC.dt : Math.min(clock.getDelta(), 0.05);   // (recording: exactly one frame of time each)
  elapsed += dt;
  smoothP = REC ? state.p : smoothP + (state.p - smoothP) * Math.min(1, dt * 4.5);
  if (FILM_LIVE && !ARRIVED && mode === 'walk') {   // (flying in: the film goes where the scroll is, the walk is where the film is)
    const p = scrollP(), t0 = FILM.walkTime();
    FILM.follow(p * FLY_DUR);
    const t = FILM.walkTime();
    if (flyMoved && (t !== t0 || Math.abs(p * FLY_DUR - t) > 0.05)) flyMoved = performance.now();
    // (the 3D's loading behind the film waits, its steps would show in the scroll: from when the scroll opens to reception,
    //  unless nothing has moved for a while: flyGate)
    FLYING = flyMoved > 0 && performance.now() - flyMoved < 8000;
    FLY_U = flyU(t); smoothP = state.p = FLY_U;
    if (p > 0.995 && t >= FLY_DUR - 0.06) { FLYING = false; FLY_U = null; smoothP = state.p = 1; calmUntil = performance.now() + 5000; }
  } else if (FLYING) {   // (a door pressed in the last moment of the landing: it's over all the same, the loading may go on)
    FLYING = false;
    if (ARRIVED) { FLY_U = null; smoothP = state.p = 1; }
  }
  if (introShown) { const f = 1 - THREE.MathUtils.smoothstep(smoothP, 0.004, 0.04); if (introEl.style.opacity !== String(f)) introEl.style.opacity = String(f); }
  if (mode === 'walk' && posCurve) {
    const u = FLY_U ?? shotParam(smoothP);
    posCurve.getPoint(u, camPos);
    tgtCurve.getPoint(u, camTgt);
  } else if (mode === 'intro') {
    camPos.copy(intro.pos); camTgt.copy(intro.look);
  } else if (mode !== 'walk') {
    if (AIR_CAM) { airShot(AIR_CAM.view, AIR_CAM.s, AIR_CAM); roomCam.pos.copy(AIR_CAM.pos); roomCam.look.copy(AIR_CAM.look); }
    else if (AIR_LIVE && mode === 'room') airCam(dt);
    else if (follow && followers[follow]) followCam(followers[follow], dt);
    camPos.copy(roomCam.pos); camTgt.copy(roomCam.look);
  } else {
    camPos.set(300, 210, 640); camTgt.set(-90, 15, -90);
  }
  // the gentle drift with the cursor (not while riding along: the chase camera is already moving)
  mouse.sx += (mouse.x - mouse.sx) * Math.min(1, dt * 2.5); mouse.sy += (mouse.y - mouse.sy) * Math.min(1, dt * 2.5);
  if (mode === 'room' && !follow && !(AIR_LIVE && (AIR_LIVE.v.follow || AIR_LIVE.v.still === 'approach'))) {
    const k = THREE.MathUtils.clamp(camPos.distanceTo(camTgt) * 0.025, 0.04, 6);
    _right.subVectors(camTgt, camPos).cross(camera.up).normalize();
    camPos.addScaledVector(_right, mouse.sx * k).addScaledVector(camera.up, -mouse.sy * k * 0.5);
  } else if (mode === 'walk' && !REDUCED && !REC) {
    // and on the scroll's way in: the camera sways a little with the cursor (about a metre and a half up at the
    // opening view, a few centimetres down at the doors), so the scene feels alive before the first scroll
    const k = THREE.MathUtils.clamp(camPos.y * 0.012, 0.03, 1.6);
    _right.subVectors(camTgt, camPos).cross(camera.up).normalize();
    camPos.addScaledVector(_right, mouse.sx * k).addScaledVector(camera.up, -mouse.sy * k * 0.5);
  }
  // one more layer of damping on top of every move: nothing starts or stops abruptly
  if (!camInit) { sPos.copy(camPos); sTgt.copy(camTgt); camInit = true; }
  const kd = diving || mode === 'intro' || REC || (AIR_LIVE && !AIR_LIVE.over) ? 1 : 1 - Math.exp(-dt * (mode === 'walk' ? 6 : 8));
  sPos.lerp(camPos, kd); sTgt.lerp(camTgt, kd);
  camera.position.copy(sPos);
  camera.lookAt(sTgt);
  if (mode === 'intro') camera.quaternion.copy(intro.q);
  portraitFov(dt);
  setDoorsVisible(mode === 'walk' && (!!academy || FILM_LIVE) && smoothP > 1 - 0.25 / segs);
  // with the film: it's the picture on the way in; the 3D at reception (drawing a little before, under the film, so it's
  // ready when the film fades off it), in the rooms and airside; both show the same view where they meet
  if (FILM_LIVE && !FILM_DONE) {
    const walking = mode === 'walk';
    // (with the school loaded first, the film holds until the camera is through the glass: outside, nothing yet)
    const there = READY3D && (indoors || !LITE);
    sceneHidden = !(READY3D && (!walking || smoothP > 1 - 0.7 / segs));
    FILM.update(!(there && (!walking || smoothP > 1 - 0.4 / segs)));
    // at reception: no going back out; and once the 3D has taken over, the film is let go of
    if (!ARRIVED && walking && state.p > 0.998) { ARRIVED = true; lenis.stop(); arrivedClips(); }
    if (ARRIVED && there && smoothP > 1 - 0.4 / segs) {
      FILM_DONE = true; sceneHidden = false;
      setTimeout(() => FILM.remove(), 800);   // (after its fade)
    }
  }

  if (AIR_ALONE) sceneHidden = !html.classList.contains('is-airside');
  // the school's doors: front doors slide open as you reach them, door C's leaves swing, the back doors slide
  // the school's interior (its furniture, people, the lift car: 1.6M triangles, 235 draws) only when the camera is
  // near it; from the opening view and the way down it can't be seen
  if (academy) {
    const far = ((mode === 'walk' || mode === 'intro') && camPos.distanceTo(academy.group.position) > 130) || schoolOff;
    if (far !== interiorHidden) {
      interiorHidden = far;
      for (const o of acadInterior()) { if (far) { o.userData.wasVisible = o.visible; o.visible = false; } else o.visible = o.userData.wasVisible ?? true; }
    }
  }
  if (academy) {
    local.copy(camPos).sub(academy.group.position);
    const nearFront = Math.abs(local.x) < 5 && local.z < 7 && local.z > -4 && local.y < 4;
    entranceOpen += ((nearFront ? 1 : 0) - entranceOpen) * Math.min(1, dt * 8);
    for (const leaf of academy.entrance) leaf.position.x = leaf.userData.closedX + Math.sign(leaf.userData.closedX) * 1.36 * smooth(entranceOpen);
    const nearBack = activeRoom === 'C' && local.z < -17 && local.z > -30;
    exitOpen += ((nearBack ? 1 : 0) - exitOpen) * Math.min(1, dt * 14);
    for (const g of academy.exit) g.position.x = g.userData.closedX + Math.sign(g.userData.closedX) * 0.75 * smooth(exitOpen);
    for (const d of Object.values(academy.DOORS)) {
      d.pivot.rotation.y = d.sign * smooth(d.open) * (d.pivot2 ? 1.5 : 1.75);
      if (d.pivot2) d.pivot2.rotation.y = -d.sign * smooth(d.open) * 1.5;
      d.leafMat.emissiveIntensity = d.hover * 0.12;
    }
    academy.updateLift();   // the lift follows LIFT_RIG.state, which the room visits tween
    const hands = academy.clockHands();
    if (hands) {
      const now = new Date(), s = now.getSeconds() + now.getMilliseconds() / 1000, m = now.getMinutes() + s / 60, h = (now.getHours() % 12) + m / 60;
      hands.s.rotation.z = -(s / 60) * Math.PI * 2; hands.m.rotation.z = -(m / 60) * Math.PI * 2; hands.h.rotation.z = -(h / 12) * Math.PI * 2;
    }
    if (local.length() < 60) { academy.tick(performance.now(), activeRoom); academy.updateTraffic?.(performance.now(), true); }
  }

  // shadows over what the camera sees: centred between the ground under the camera and the point it looks at (from
  // high up, the town in front of the camera is most of the picture, not only the point looked at), wide enough to
  // reach both; the normal bias grows with the texel, so the coarser map of an aerial doesn't speckle
  _shC.set(camPos.x, 0, camPos.z).lerp(_shT.set(camTgt.x, 0, camTgt.z), 0.5);
  const reach = Math.hypot(camPos.x - camTgt.x, camPos.z - camTgt.z);
  // (without shimmer: the shadows' extent changes only in steps of an eighth, not a metre at a time, and their centre
  // moves only by whole texels of the shadow map, across the sun's view. Sliding it smoothly with the camera, and
  // rescaling it every frame of a descent, made every shadow edge and the shading on every wall crawl and flicker.)
  const want = THREE.MathUtils.clamp(Math.max(camPos.y * 2.2 + 60, reach * 0.62 + camPos.y * 0.8), 40, 1600);
  const span = Math.min(1600, 40 * Math.pow(1.125, Math.ceil(Math.log(want / 40) / Math.log(1.125))));
  const sc = sun.shadow.camera;
  if (Math.abs(sc.right - span) > 0.01) {
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.far = 4000; sc.updateProjectionMatrix();
    sun.shadow.normalBias = Math.max(0.6, (2 * span / sun.shadow.mapSize.x) * 1.6);
  }
  {
    const texel = (2 * span) / sun.shadow.mapSize.x;
    _shX.set(0, 1, 0).cross(SUN_DIR).normalize(); _shY.copy(SUN_DIR).cross(_shX);   // (the shadow camera's own axes)
    const u = Math.round(_shC.dot(_shX) / texel) * texel, v = Math.round(_shC.dot(_shY) / texel) * texel, w = _shC.dot(SUN_DIR);
    _shC.copy(_shX).multiplyScalar(u).addScaledVector(_shY, v).addScaledVector(SUN_DIR, w);
  }
  sun.target.position.copy(_shC);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 1600);

  if (!LITE || activeRoom === 'C') {   // (airside's traffic, its crews, the wind in the grass: while there's anyone to see them)
    terrain?.update(elapsed);
    for (const f of movers) f(elapsed, dt);
    for (const m of mixers) {   // (the crews: up close they move; far off, a few pixels tall, they stand)
      const w = m.getRoot(), off = LITE && w.position.distanceToSquared(camera.position) > 220 * 220;
      if (LITE && off !== !!m.off) { m.off = off; (off ? freeze : thaw)(w); }
      if (!off) m.update(dt);
    }
    watchStill();
    if (schoolOff) { _fr.setFromProjectionMatrix(_frM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); shellSeen(_fr.intersectsSphere(SCHOOL_BALL)); }
  }
  if (DEBUG) dbg.textContent = `shot ${(smoothP * segs).toFixed(2)} / ${segs}  ${mode}  cam ${camPos.toArray().map((v) => v.toFixed(1)).join(', ')}`;
  // the bloom is for the high views (the opening, the way down): it's gone by the time the camera is low, so the dive
  // into a room's screen is drawn plainly and its picture still matches the page exactly
  CLOUDS?.update(camera.position);
  BIRDS?.update(elapsed);
  if (BIRDS && mode === 'walk' && smoothP < 0.04 && elapsed > nextBirds) { nextBirds = elapsed + 26; flyBirds(); }
  const bloomK = mode === 'walk' || mode === 'intro' ? 0.42 * THREE.MathUtils.smoothstep(camera.position.y, 70, 170) : 0;
  cullOutside();
  // shadows every second frame (the sun doesn't move); indoors, where they're the school's own and only the doors and
  // the lift move, while a visit plays or the shadow box has moved, else twice a second
  ++frameNo;
  if (REC || (indoors ? (frameNo % 2 === 0 && (mode === 'moving' || !_shLast.equals(_shC))) || frameNo % 30 === 0 : frameNo % 2 === 0)) {
    renderer.shadowMap.needsUpdate = true; _shLast.copy(_shC);
  }
  smallShadows(camera.position.y < 70);
  const _fp = renderer.info.programs.length, _ft = performance.now(), _sh = renderer.shadowMap.needsUpdate;
  detailCull();
  if (CROWD && activeRoom === 'C') CROWD.update(camera, renderer.domElement.height);
  // (while a room's page or a film covers the screen, or the scene is hidden, it draws only for a warm-up waiting on a frame)
  if ((!pageOpen && !clipCover && !sceneHidden) || (AFTER_FRAME.length && !quiet())) { BLOOM.render(bloomK); AFTER_FRAME.shift()?.(); }
  if (DEBUG && performance.now() - _ft > 150) (window.__loadLog ||= []).push(`  slow frame ${((performance.now() - T0) / 1000).toFixed(1)}s: ${(performance.now() - _ft) | 0}ms, mode ${mode}, +${renderer.info.programs.length - _fp} programs, shadows ${_sh}, ${renderer.info.render.calls} calls, cam y ${camera.position.y | 0}`);
}
renderer.setAnimationLoop(frame);

// (the screen's pixel density is read again on every resize, and whenever it changes without one (the window moved to
// another screen, the browser zoomed): read once at the start, a page opened in a hidden or 100% window stayed blurry)
/** A phone held upright: at 42° up and down, the rooms are a slit (a plant, a corner of the logo). Inside the school,
 *  the view widens to about what a 0.95-wide screen sees across (at most 68° up and down). Changed only while walking
 *  or out at airside: a room visit's dive is laid out for the fov it starts with (diveEnd), and the film is framed at
 *  42°, so it waits until the film is gone. A screen wider than tall is never changed. */
const FOV = 42;
let AIR_CAM = null;   // (filming a viewpoint: its camera, airShot)
function portraitFov(dt) {
  const a = camera.aspect;
  let want = AIR_CAM ? AIR_CAM.fov : FOV;
  if (AIR_CAM && mode === 'room') { camera.fov = want; camera.updateProjectionMatrix(); return; }
  if (activeRoom === 'C' && a < 0.95 && !AIR_CAM && (REC?.rooms || LITE)) want = AIR_SHOTS.ramp.fov[1];
  if (activeRoom === 'C' && mode === 'room' && airFov !== null) {
    want = AIR_LIVE ? AIR_LIVE.fov : airFov;
    if (AIR_LIVE) { if (camera.fov !== want) { camera.fov = want; camera.updateProjectionMatrix(); } return; }
  }
  if (a < 0.95 && (REC ? inSchool() && REC.rooms : indoors) && (!FILM_LIVE || FILM_DONE)) want = Math.min(68, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * 0.95 / a)));
  if (mode !== 'walk' && activeRoom !== 'C') return;
  if (Math.abs(camera.fov - want) < 0.01) { if (camera.fov !== want) { camera.fov = want; camera.updateProjectionMatrix(); } return; }
  camera.fov += (want - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();
}
function fitCanvas() {
  const w = REC ? REC.w : innerWidth, h = REC ? REC.h : innerHeight;   // (recording: the frame's size, whatever the window)
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(w, h, !REC);
  BLOOM.setSize(w, h);
}

/** Films one take of the intro (?record=N), each frame posted to tools/frame_receiver.py as a JPEG:
 *  a: the descent from the loading screen's map to the opening view (the hand-over's own timeline, seeked frame by
 *     frame), then `hold` seconds over the opening view (the airliner that takes off ~3 s after the camera settles);
 *     played as a video at its own speed
 *  b: the scroll's way down to the school and in to reception, at even steps of scroll progress (perSeg frames for
 *     each screen of scroll), the traffic moving on one frame of time per frame; scrubbed by the scroll
 *  The air traffic's clock runs one frame of time per frame throughout, so b starts where a ends. */
async function recordTake(tl) {
  const R = REC, inFlight = [];
  const grab = () => new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.93));   // (right after the draw)
  const shoot = async (seg, i) => {
    frame();
    const blob = await grab();
    inFlight.push(fetch(`${R.sink}/frame?take=${R.tag}&seg=${seg}&i=${i}`, { method: 'POST', body: blob }));
    if (inFlight.length > 6) await inFlight.shift();
    if (i % 25 === 0) document.title = `REC ${R.tag} ${seg} ${i}`;
  };
  const dur = tl.duration();
  let i = 0;
  for (let k = 0; k <= Math.round(dur * R.fps); k++) { tl.seek(k / R.fps, false); await shoot('a', i++); }
  tl.progress(1, false);
  await nextTurn(); await nextTurn();                        // (the hand-over finishes: the walk takes over)
  mode = 'walk';                                             // (and if its promise didn't settle, the walk anyway)
  state.p = 0;
  for (let k = 0; k < R.hold * R.fps; k++) await shoot('a', i++);
  const nB = R.only.includes('b') ? R.perSeg * segs + 1 : 0;
  for (let k = 0; k < nB; k++) { state.p = k / (nB - 1); await shoot('b', k); }
  // c: the fly-in, at 60 fps along flyU (the traffic moving on a sixtieth of a second a frame)
  const nC = R.only.includes('c') ? Math.round(FLY_DUR * R.cfps) + 1 : 0;
  R.dt = 1 / R.cfps;
  for (let k = 0; k < nC; k++) { FLY_U = flyU(k / R.cfps); state.p = FLY_U; await shoot('c', k); }
  FLY_U = null;
  await Promise.all(inFlight);
  await fetch(`${R.sink}/done?take=${R.tag}`, { method: 'POST', body: JSON.stringify({ a: i, b: nB, c: nC, fps: R.fps, cfps: R.cfps, w: R.w, h: R.h, descent: dur, hold: R.hold, segs, flyDur: FLY_DUR }) });
  document.title = `RECORDED ${R.tag}`;
}
/** ?record=rooms: films the room visits for the video walk-ins (clips.js, video/rooms.json), each frame posted to
 *  tools/frame_receiver.py, at 60 fps, from reception as the fly-in leaves it:
 *  R  (upright only) reception itself: the view widening from the fly-in's 42° (portraitFov), then held
 *  A, B, D, S  each room's walk (buildVisit, seeked frame by frame) into its screen, which shows the page laid out for a
 *     window of pw x ph (where the page takes over)
 *  C  airside's walk out of the back doors to the ramp (enterAirside), then a few seconds there, the traffic moving
 *  The way back out is the same frames reversed (tools/encode_rooms.sh). Best one visit per page load (?ids=A). */
async function recordRooms() {
  const R = REC, inFlight = [];
  renderer.setAnimationLoop(null);
  R.dt = 1 / R.rfps;
  const shoot = async (seg, i) => {
    frame();
    const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.95));
    inFlight.push(fetch(`${R.sink}/frame?take=${R.tag}&seg=${seg}&i=${i}`, { method: 'POST', body: blob }));
    if (inFlight.length > 6) await inFlight.shift();
    if (i % 25 === 0) document.title = `REC ${R.tag} ${seg} ${i}`;
  };
  // at reception, as the fly-in ends: settled (a few seconds of frames unfilmed: the doors, the fov)
  const atReception = (fov) => {
    roomTl?.kill();
    mode = 'walk'; activeRoom = null; roomTl = null; FLY_U = null; follow = null; diving = false; state.p = 1;
    // (everything a visit moved, as it was: the doors shut, the lift down, the page and card away)
    Object.assign(academy.lift.state, { y: 0, openG: 0, openF: 0, callG: 0, callF: 0, blink: 0 });
    for (const d of Object.values(academy.DOORS)) d.open = 0;
    for (const f of Object.values(screenFaces)) f.visible = false;
    closePage(); hideCard(); backBtn.hidden = true; html.classList.remove('in-room');
    if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    for (let k = 0; k < (fov ? 2 : 300); k++) frame();
  };
  const counts = {};
  for (const id of R.ids) {
    let n = 0;
    if (id === 'R') {
      atReception(42);
      for (; n < 2.5 * R.rfps; n++) await shoot('R', n);
    } else {
      atReception();
      if (id === 'C') enterAirside();
      else { startVisit(id); await dressScreen(id); roomTl = buildVisit(id); }
      const tl = roomTl;
      tl.pause(0);
      const last = Math.round(tl.duration() * R.rfps);
      for (; n <= last; n++) {
        tl.seek(n / R.rfps, false);
        if (pageOpen) closePage();   // (at the end the page opens, and the 3D isn't drawn under it: the frame drawn regardless)
        await shoot(id, n);
      }
      if (id === 'C') for (let k = 0; k < 6 * R.rfps; k++) await shoot(id, n++);   // (on the ramp, the traffic moving)
    }
    counts[id] = n;
  }
  await Promise.all(inFlight);
  await fetch(`${R.sink}/done?take=${R.tag}`, { method: 'POST', body: JSON.stringify({ clips: counts, fps: R.rfps, w: R.w, h: R.h, pw: R.pw, ph: R.ph }) });
  document.title = `RECORDED ${R.tag}`;
}
/** __dbg.filmRooms({ ids, shape }) (?debug, at reception, the 3D there): films the walks into the campus rooms, at the
 *  pace the site plays them (pace), for where there's no 3D to walk in (clips.js; tools/film_rooms.py receives and
 *  encodes them). A hundred and twentieth of a second a step, only the steps used: every second one makes the way in,
 *  every third the way back, reversed. The lift's ride is left out (`cut`: the step it's left out at) */
async function recordWalks({ ids = '', shape = '', sink = 'http://localhost:5181' } = {}) {
  const R = REC = { take: 1, tag: 'rooms', rooms: true, w: 1920, h: 1080, dt: 1 / 120, sink }, inFlight = [];
  renderer.setAnimationLoop(null);
  const post = async (path, body) => { for (let k = 0; ; k++) try { return await fetch(`${R.sink}/${path}`, { method: 'POST', body }); } catch (e) { if (k > 8) throw e; await new Promise((r) => setTimeout(r, 200 + 300 * k)); } };
  const list = ids.split(',').filter((id) => id === 'C' || campusPlan(id));
  for (const id of list) for (const [tag, w, h] of [['l', 1920, 1080], ['p', 1080, 2160]]) {
    if (shape && shape !== tag) continue;
    R.w = w; R.h = h; fitCanvas();
    // at reception, everything a visit moves as it was, settled
    roomTl?.kill(); mode = 'walk'; activeRoom = null; roomTl = null; FLY_U = null; follow = null; diving = false; state.p = 1;
    Object.assign(academy.lift.state, { y: 0, openG: 0, openF: 0, open2: 0, open3: 0, callG: 0, callF: 0, blink: 0 });
    for (const d of Object.values(academy.DOORS)) d.open = 0;
    closePage(); html.classList.remove('in-room'); camInit = false;
    R.dt = 1 / 30; for (let k = 0; k < 90; k++) { frame(); if (k % 30 === 0) await nextTurn(); } R.dt = 1 / 120;
    if (id === 'C') { enterAirside(); elapsed = AIR_T0 + AIR_SHOTS.ramp.at + 1 - COURSES.C.dur / PACE.in; } else startVisit(id);   // (its last frame: the ramp's loop's first)
    const tl = id === 'C' ? roomTl.timeScale(1) : roomTl = buildVisit(id, campusPlan(id)), cut = tl.data?.cut, rate = cut ? PACE.up : PACE.in, step = rate / 120, end = tl.duration() - 0.002;
    tl.pause(0);
    const seg = `${id}-${tag}`; let t = 0, j = 0, cutAt = -1;
    for (; t < end; j++, t += step) {
      if (cut && cutAt < 0 && t >= cut[0]) {   // (through the ride, unfilmed: the doors, the car, the display as they'd be)
        for (let q = cut[0]; q < cut[1]; q += 0.1) tl.seek(q, false);
        t = cut[1]; cutAt = j;
      }
      tl.seek(t, false);
      if (j % 2 && j % 3) { elapsed += R.dt; continue; }
      frame();
      const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.94));
      inFlight.push(post(`frame?seg=${seg}&i=${j}`, blob)); if (inFlight.length > 4) await inFlight.shift();
    }
    await Promise.all(inFlight.splice(0));
    document.title = `REC ${seg}`;
    await post(`end?seg=${seg}&n=${j}&cut=${cutAt}`, '');   // (answered once it's encoded: one thing at a time)
  }
  await post('done', ''); document.title = 'RECORDED rooms';
}
/** __dbg.filmViews({ ids, shape }) (?3d&debug&airlook, once everything is in): films airside's viewpoints (AIR_SHOTS) and
 *  its two rides, the traffic moving, as loops (video/views; tools/film_airside.py receives, cuts and encodes them) */
async function recordViews({ ids = '', shape = '', sink = 'http://localhost:5181', still = 0 } = {}) {
  await ridesReady();
  const only = ids ? ids.split(',') : null, inFlight = [];
  const R = REC = { take: 1, tag: 'views', w: 1920, h: 1080, dt: 1 / 30, sink };   // (from here on: exactly the frame's size, and one frame of time each)
  renderer.setAnimationLoop(null);
  const post = async (path, body) => { for (let k = 0; ; k++) try { return await fetch(`${R.sink}/${path}`, { method: 'POST', body }); } catch (e) { if (k > 8) throw e; await new Promise((r) => setTimeout(r, 200 + 300 * k)); } };
  const T = TRAFFIC.AIR.T, list = [...CARDS.C.views, ...CARDS.C.rides].filter((v) => !only || only.includes(v.still ?? v.follow));
  roomTl?.kill(); roomTl = null; startVisit('C'); mode = 'room'; html.classList.add('in-room');
  const run = async (from, to) => { elapsed = from; R.dt = 1 / 30; clipCover = true; for (let k = 0; elapsed < to - 0.001; k++) { frame(); if (k % 60 === 0) await nextTurn(); } clipCover = false; };
  for (const [tag, w, h] of [['l', 2560, 1440], ['p', 1080, 2160]]) {
    if (shape && shape !== tag) continue;
    R.w = w; R.h = h; fitCanvas();
    for (const v of list) {
      const shot = AIR_SHOTS[v.still ?? v.follow], fps = shot.fps ?? 30, len = shot.len ?? LOOP + 1;
      let start = AIR_T0 + shot.at;
      if (v.follow === 'departure') start = TRAFFIC.AIR.takeoffIn(AIR_T0, 11);                       // (its roll, lift-off and climb)
      else if (v.follow) {   // (short final, the touch and go)
        for (start = AIR_T0; start < AIR_T0 + T; start++) { for (const f of movers) f(start, 0.05); const t = followers.trainer.position; if (Math.abs(t.z - L.rwy.z) < 5 && t.x < 1400 && t.x > 1100) break; }
      }
      AIR_CAM = { view: v, s: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: FOV };
      await run(start - 3, start);   // (a run-up, not drawn: the vehicles on their clocks)
      R.dt = 1 / fps; const n = Math.round(len * fps), seg = `${v.still ?? v.follow}-${tag}`;
      for (let i = 0; i < n; i++) {
        // (s: 0 where the loop starts, a second in: the first second is what its end dissolves into)
        if (AIR_CAM) AIR_CAM.s = i / fps - 1;
        const skip = still && i % Math.round(still * fps); clipCover = !!skip;   // (a contact sheet: a frame every `still` seconds, the others not drawn)
        frame();
        if (skip) { if (i % 60 === 0) await nextTurn(); continue; }
        const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.95));
        inFlight.push(post(`frame?seg=${seg}&i=${still ? i / Math.round(still * fps) : i}&fps=${fps}`, blob)); if (inFlight.length > 4) await inFlight.shift();
      }
      await Promise.all(inFlight.splice(0));
      await post(`end?seg=${seg}&n=${n}`, ''); document.title = `REC ${seg}`;
    }
  }
  AIR_CAM = null; follow = null;
  await post('done', ''); document.title = 'RECORDED views';
}
addEventListener('resize', () => { fitCanvas(); ScrollTrigger.refresh(); });
(function watchDensity() {
  const mq = matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`);
  mq.addEventListener('change', () => { fitCanvas(); watchDensity(); }, { once: true });
})();
