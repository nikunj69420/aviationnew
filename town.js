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

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 0..1: how built-up the land is at (x, z) */
export function townAt(x, z) {
  const ax = Math.abs(x);
  let d, D, k = 1;
  if (z > RZ) { d = z - RZ - 12; D = 470 - 230 * smooth(250, 1900, ax); }          // south: deepest by the terminal
  else if (z < ZN) { d = ZN - z; D = 200 - 90 * smooth(400, 1900, ax); k = 0.55; }  // north: a thin, sparse edge
  else if (ax > XE) { d = ax - XE; D = 170; k = 0.8; }                               // beyond the runway's ends
  else return 0;                                                                     // (the airfield itself)
  const wob = 0.3 * D * (0.6 * Math.sin(x / 260 + z / 410) + 0.4 * Math.sin(x / 130 - z / 190 + 2));
  const edge = 1 - smooth(0.45 * D, D, d + wob);
  // clumps and gaps (sums of sines: the same in the ground's shader), busiest by the terminal
  const clump = 0.62 + 0.38 * (0.6 * Math.sin(x / 210 + 1.3) * Math.sin(z / 170 - 0.4) + 0.4 * Math.sin(x / 97 - z / 133 + 0.7));
  const near = 1 - smooth(250, 1150, Math.hypot(x, z - RZ));
  return edge * Math.max(clump, near) * k;
}

/** the same, in GLSL: float townAt(vec2 p), p = (x, z) */
export const TOWN_GLSL = `
  float townSm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float townAt(vec2 p) {
    float x = p.x, z = p.y, ax = abs(x), d, D, k = 1.0;
    if (z > ${RZ.toFixed(1)}) { d = z - ${RZ.toFixed(1)} - 12.0; D = 470.0 - 230.0 * townSm(250.0, 1900.0, ax); }
    else if (z < ${ZN.toFixed(1)}) { d = ${ZN.toFixed(1)} - z; D = 200.0 - 90.0 * townSm(400.0, 1900.0, ax); k = 0.55; }
    else if (ax > ${XE.toFixed(1)}) { d = ax - ${XE.toFixed(1)}; D = 170.0; k = 0.8; }
    else return 0.0;
    float wob = 0.3 * D * (0.6 * sin(x / 260.0 + z / 410.0) + 0.4 * sin(x / 130.0 - z / 190.0 + 2.0));
    float edge = 1.0 - townSm(0.45 * D, D, d + wob);
    float clump = 0.62 + 0.38 * (0.6 * sin(x / 210.0 + 1.3) * sin(z / 170.0 - 0.4) + 0.4 * sin(x / 97.0 - z / 133.0 + 0.7));
    float nearT = 1.0 - townSm(250.0, 1150.0, length(vec2(x, z - ${RZ.toFixed(1)})));
    return edge * max(clump, nearT) * k;
  }`;

/** the outer bounds of anything built (and of the town's paved ground; past them it's fields) */
export const TOWN_BOUNDS = { x0: -(XE + 260), x1: XE + 260, z0: ZN - 290, z1: RZ + 12 + 470 + 160 };
