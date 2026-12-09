// The town round the airport: how built-up the land is at any point (0..1). One definition, shared by the city
// (city.js), the loading screen's streets (streets.js, in its worker), the street lamps, and the ground (main.js, in
// GLSL: TOWN_GLSL), so they all agree where town stops and the fields begin.
//
// A mid-sized town that grew round the airport: it hugs the airfield's edges and runs out after a few blocks.
//  - south of the main road (the way in from the terminal, the real streets of Mahipalpur and Aerocity) it is deepest:
//    about 470 m by the terminal, narrowing to about 240 m towards the runway's ends;
//  - beyond the runway's ends, a short way; on the far (north) side of the field, a thin, sparse edge only;
//  - it is busiest by the terminal, and comes in clumps with gaps between them, so the edge is ragged, not a line.

const RZ = 67;        // the main road (the town's front, south of the terminal)
const ZN = -725;      // the airfield's north fence
const XE = 1850;      // the fence's east and west ends

// A big, dense city, built up for kilometres on every side of the airfield (since 9 Dec: the intro was filmed over it,
// and the live scene's stand-in town and loading map are saved from it). ?city=town: the mid-sized town as it was.
// (in a worker, streets.js, the page's address isn't there: always the city)
export const CITY_BIG = !(typeof location !== 'undefined' && /[?&]city=town(&|$)/.test(location.search));
// how deep the town runs (m): south of the main road (by the terminal, and less towards the runway's ends), north of
// the field, beyond the runway's ends; how built-up the north and the ends are; the least any clump is built up
const SD = CITY_BIG ? [2400, 650] : [470, 230], ND = CITY_BIG ? [1500, 300] : [200, 90], NK = CITY_BIG ? 1 : 0.55;
const ED = CITY_BIG ? 1400 : 170, EK = CITY_BIG ? 1 : 0.8, CLUMP0 = CITY_BIG ? 0.88 : 0;
const f1 = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));   // (a GLSL float, exactly)

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 0..1: how built-up the land is at (x, z) */
export function townAt(x, z) {
  const ax = Math.abs(x);
  let d, D, k = 1;
  if (z > RZ) { d = z - RZ - 12; D = SD[0] - SD[1] * smooth(250, 1900, ax); }      // south: deepest by the terminal
  else if (z < ZN) { d = ZN - z; D = ND[0] - ND[1] * smooth(400, 1900, ax); k = NK; } // north: a thin, sparse edge
  else if (ax > XE) { d = ax - XE; D = ED; k = EK; }                                 // beyond the runway's ends
  else return 0;                                                                     // (the airfield itself)
  const wob = 0.3 * D * (0.6 * Math.sin(x / 260 + z / 410) + 0.4 * Math.sin(x / 130 - z / 190 + 2));
  const edge = 1 - smooth(0.45 * D, D, d + wob);
  // clumps and gaps (sums of sines: the same in the ground's shader), busiest by the terminal
  const clump = 0.62 + 0.38 * (0.6 * Math.sin(x / 210 + 1.3) * Math.sin(z / 170 - 0.4) + 0.4 * Math.sin(x / 97 - z / 133 + 0.7));
  const near = 1 - smooth(250, 1150, Math.hypot(x, z - RZ));
  return edge * Math.max(clump, near, CLUMP0) * k;
}

/** the same, in GLSL: float townAt(vec2 p), p = (x, z) */
export const TOWN_GLSL = `
  float townSm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float townAt(vec2 p) {
    float x = p.x, z = p.y, ax = abs(x), d, D, k = 1.0;
    if (z > ${RZ.toFixed(1)}) { d = z - ${RZ.toFixed(1)} - 12.0; D = ${f1(SD[0])} - ${f1(SD[1])} * townSm(250.0, 1900.0, ax); }
    else if (z < ${ZN.toFixed(1)}) { d = ${ZN.toFixed(1)} - z; D = ${f1(ND[0])} - ${f1(ND[1])} * townSm(400.0, 1900.0, ax); k = ${f1(NK)}; }
    else if (ax > ${XE.toFixed(1)}) { d = ax - ${XE.toFixed(1)}; D = ${f1(ED)}; k = ${f1(EK)}; }
    else return 0.0;
    float wob = 0.3 * D * (0.6 * sin(x / 260.0 + z / 410.0) + 0.4 * sin(x / 130.0 - z / 190.0 + 2.0));
    float edge = 1.0 - townSm(0.45 * D, D, d + wob);
    float clump = 0.62 + 0.38 * (0.6 * sin(x / 210.0 + 1.3) * sin(z / 170.0 - 0.4) + 0.4 * sin(x / 97.0 - z / 133.0 + 0.7));
    float nearT = 1.0 - townSm(250.0, 1150.0, length(vec2(x, z - ${RZ.toFixed(1)})));
    return edge * max(max(clump, nearT), ${CLUMP0.toFixed(2)}) * k;
  }`;

/** the outer bounds of anything built (and of the town's paved ground; past them it's fields) */
export const TOWN_BOUNDS = { x0: -(XE + ED + 90), x1: XE + ED + 90, z0: ZN - ND[0] - 90, z1: RZ + 12 + SD[0] + 160 };
