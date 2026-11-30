import { FOCAL, FULL_LENGTH, REF_ASPECT, TAN_HALF_MAX_HFOV } from "../projection.js";
import { NOISE } from "./noise.js";

/** A number as a GLSL float literal: GLSL ES never converts an int to a float. */
const float = (value: number): string =>
  Number.isInteger(value) ? value.toFixed(1) : String(value);

/**
 * Threads: triangle strips of constant screen width, one instance per thread.
 * Depth of field is not drawn here: each thread only reports how far it is
 * from the focal plane, and goes to the matching blur layer.
 */
export const LINE_VERT = `#version 300 es
precision highp float;
${NOISE}
uniform vec2 uRes;
uniform float uTime, uSpeed, uAmp, uNoiseSize, uWidth, uTwist, uTurb, uTurbSize, uCurve, uHeight;
uniform float uLength; // in block widths at distance 1
uniform float uEndFade; // the share of each half that fades out
uniform float uTilt, uTurn, uRoll, uDistance, uAperture, uFocusDepth, uFocusZone, uMaxCoc, uLineWidth;
uniform int uMode, uThreads, uSegments;
out float vDist, vSigma, vEnergy, vAcross, vAlong, vAngle, vCoc;
flat out float vThreadRandom; // this thread's own place in the palette, 0 to 1

const float FOCAL = ${float(FOCAL)}; // 1 / tan(20 deg): 40 deg vertical field
const float FULL_LENGTH = ${float(FULL_LENGTH)}; // the longest ribbon, in block widths
const float REF_ASPECT = ${float(REF_ASPECT)}; // the 16:9 hero the presets were tuned on
// Wide blocks (a footer band) would need a fish-eye field: the horizontal
// field is capped at 75 deg by using a longer focal length instead.
float focal() { return max(FOCAL, (uRes.x / uRes.y) / ${float(TAN_HALF_MAX_HFOV)}); }

// A random value from 0 to 1 for each thread, from its index alone: it never
// changes over time, and every device draws the same one. An integer hash
// (PCG, after Jarzynski and Olano): a sine-based draw makes patterns on some
// graphics cards.
float threadRandom(int thread) {
  uint v = uint(thread) * 747796405u + 2891336453u;
  v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return float((v >> 22u) ^ v) / 4294967295.0;
}

vec3 ribbonPoint(float u, float across, float thread, out float angle) {
  float t = uTime * uSpeed;
  float flow = (uMode == 0 || uMode == 2) ? t : 0.0;
  float evolve = (uMode == 1 || uMode == 2) ? abs(t) : 0.0;
  float aspect = uRes.x / uRes.y;
  // At distance 1 the block spans x in -aspect to aspect: the ribbon spans
  // uLength block widths, centered.
  float x = (u - 0.5) * 2.0 * uLength * aspect;
  // Noise at the scale of the block's height: a wide band shows more waves
  // rather than stretched ones. In a 16:9 block this is the page position.
  // It follows x, not u: a shorter ribbon is cut, its waves stay in place.
  float pu = x / (2.0 * REF_ASPECT) + 0.5;
  float f = 2.0 / uNoiseSize;
  vec3 p = vec3(x,
    uAmp * fbm(vec2(pu * f * 2.0 - flow, evolve * 0.5 + 3.7)),
    uAmp * 0.7 * fbm(vec2(pu * f * 1.6 - flow + 21.0, evolve * 0.5 + 8.1)));
  angle = uTwist * (pu * 4.0 + 2.2 * fbm(vec2(pu * f * 1.2 - flow * 0.8 + 5.1, evolve * 0.35 + 7.7)));
  p.y += across * uWidth * cos(angle);
  p.z += across * uWidth * sin(angle);
  // Turbulence moves each thread with its own noise, not the image.
  float tf = 6.0 / uTurbSize;
  vec2 q = vec2(pu * tf - flow * 1.3, thread * 0.61 + evolve * 0.9);
  p.y += uTurb * 0.25 * noise(q);
  p.z += uTurb * 0.25 * noise(q + vec2(40.0, 13.0));
  p.y -= uCurve * 0.22 * x * x / (aspect * aspect);
  return p;
}
vec3 toView(vec3 p) {
  float ct = cos(uTilt), st = sin(uTilt);
  p = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct);
  float cr = cos(uTurn), sr = sin(uTurn);
  p = vec3(p.x * cr + p.z * sr, p.y, -p.x * sr + p.z * cr);
  float cz = cos(uRoll), sz = sin(uRoll);
  p = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
  return p + vec3(0.0, (1.0 - 2.0 * uHeight) * uDistance, -uDistance * focal());
}
vec4 project(vec3 v) {
  float aspect = uRes.x / uRes.y;
  return vec4(v.x * focal() / aspect, v.y * focal(), 0.0, -v.z);
}

void main() {
  int thread = gl_InstanceID;
  // Before any early return: every vertex of the thread carries the same value.
  vThreadRandom = threadRandom(thread);
  float side = (gl_VertexID % 2 == 0) ? -1.0 : 1.0;
  float u = float(gl_VertexID / 2) / float(uSegments);
  float du = 1.0 / float(uSegments);
  float across = uThreads > 1 ? float(thread) / float(uThreads - 1) * 2.0 - 1.0 : 0.0;

  float angle, unused;
  vec3 v0 = toView(ribbonPoint(u, across, float(thread), angle));
  vec3 v1 = toView(ribbonPoint(min(u + du, 1.0 + du), across, float(thread), unused));
  vec4 c0 = project(v0), c1 = project(v1);
  if (c0.w < 0.05 || c1.w < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  // Direction over a span of at least a few pixels: far away, a single
  // segment is under a pixel and its own direction is noise (starbursts).
  vec2 dir = vec2(1.0, 0.0);
  for (int k = 0; k < 5; k++) {
    float span = du * pow(4.0, float(k));
    vec4 ca = project(toView(ribbonPoint(u - span, across, float(thread), unused)));
    vec4 cb = project(toView(ribbonPoint(u + span, across, float(thread), unused)));
    if (ca.w < 0.05 || cb.w < 0.05) break;
    vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * 0.5 * uRes;
    if (length(d) > 1e-4) dir = normalize(d);
    if (length(d) >= 6.0) break;
  }
  vec2 normal = vec2(-dir.y, dir.x);

  float core = 0.5 * uLineWidth;
  float sigma = core * 0.65 + 0.35;
  float reach = sigma * 3.0 + 1.0;
  // What comes close to the camera fades out instead of being clipped.
  float fade = smoothstep(0.05, 0.6, min(c0.w, c1.w));
  // The ends fade out over uEndFade of each half, and at least over one
  // segment of the full-length ribbon, a few pixels: a clean cut would alias.
  float ramp = max(0.5 * uEndFade, du * FULL_LENGTH / uLength);
  fade *= smoothstep(0.0, ramp, u) * smoothstep(1.0, 1.0 - ramp, u);
  // A segment under a pixel fades out: at the vanishing point, strokes
  // would pile up into a blob. It is measured at the full length's scale: a
  // shorter ribbon has shorter segments, not farther ones.
  float segmentPx = length(c1.xy / c1.w - c0.xy / c0.w) * 0.5 * uRes.y * (FULL_LENGTH / uLength);
  fade *= smoothstep(0.25, 1.5, segmentPx);

  // Circle of confusion, in pixels: how blurred this point is. Within
  // uFocusZone of the focal plane, on either side, it stays sharp.
  float depth = -v0.z;
  float defocus = max(0.0, abs(depth - uFocusDepth) - uFocusZone);
  vCoc = min(uAperture * 0.6 * uRes.y * defocus / depth, uMaxCoc);

  c0.xy += normal * side * reach / (0.5 * uRes) * c0.w;
  gl_Position = c0;
  vDist = side * reach;
  vSigma = sigma;
  vEnergy = fade;
  vAcross = across;
  // In block widths, like x: the iridescence stays in place on a shorter ribbon.
  vAlong = (u - 0.5) * uLength + 0.5;
  vAngle = angle;
}
`;

/**
 * Gaussian light profile across each thread, colored by the stops, and split
 * between the four blur layers (sharp, soft, blurred, very blurred) around the
 * point's circle of confusion. The light is additive: the layers can be
 * blurred apart and added back exactly.
 */
export const LINE_FRAG = `#version 300 es
precision highp float;
precision highp int;
in float vDist, vSigma, vEnergy, vAcross, vAlong, vAngle, vCoc;
flat in float vThreadRandom;
layout(location = 0) out vec4 outSharp;
layout(location = 1) out vec4 outSoft;
layout(location = 2) out vec4 outBlurred;
layout(location = 3) out vec4 outVeryBlurred;
uniform float uIntensity, uIris, uTime;
uniform float uColorMix; // 0: each thread at its place across the ribbon, 1: at its own random place
uniform vec3 uLevels; // blur radius of layers 1, 2 and 3, in pixels
uniform int uThreads;
// Colors from one edge of the ribbon to the other, in OKLCH: L, C, h (radians).
uniform vec3 uStops[6];
uniform int uStopCount;

vec3 iridescent(float t) { return vec3(0.5) + vec3(0.5) * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67))); }

vec3 oklchToOklab(vec3 lch) { return vec3(lch.x, lch.y * cos(lch.z), lch.y * sin(lch.z)); }

// OKLab to linear sRGB, with Bjorn Ottosson's matrices: the inverse of
// hexToOklch in color.ts.
vec3 oklabToLinear(vec3 lab) {
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}

// Position s (0 to 1) across the ribbon, between two stops. Two colorful
// stops interpolate in OKLCH: L and C linearly, h along the shortest arc. A
// nearly grey stop has no meaningful hue, and sweeping toward it would invent
// colors along the way (a yellow to blue-grey pair turned green): there the
// path is a straight line in OKLab. The two paths blend on the smaller chroma
// of the pair, from 0.02 (OKLab) to 0.08 (OKLCH), so the color stays
// continuous along the ribbon and as a stop changes. Both paths pass through
// the stops exactly.
vec3 stopColor(float s) {
  if (uStopCount < 2) return oklabToLinear(oklchToOklab(uStops[0]));
  float x = clamp(s, 0.0, 1.0) * float(uStopCount - 1);
  int i = min(int(x), uStopCount - 2);
  float t = x - float(i);
  vec3 a = uStops[i], b = uStops[i + 1];
  vec3 straight = mix(oklchToOklab(a), oklchToOklab(b), t);
  float dh = mod(b.z - a.z + 3.14159265, 6.28318531) - 3.14159265;
  vec3 arc = oklchToOklab(vec3(mix(a.x, b.x, t), mix(a.y, b.y, t), a.z + dh * t));
  float w = smoothstep(0.02, 0.08, min(a.y, b.y));
  // Between two colors of the gamut, the path can leave it slightly.
  return max(oklabToLinear(mix(straight, arc, w)), 0.0);
}

void main() {
  float d = vDist / vSigma;
  float profile = exp(-0.5 * d * d);
  float s = vAcross * 0.5 + 0.5;
  // Both places are in 0 to 1, so the mix stays inside the palette. At 0 it
  // is s exactly. The iridescence keeps following the geometry: s.
  vec3 color = stopColor(mix(s, vThreadRandom, uColorMix));
  color = mix(color, iridescent(vAlong * 0.6 + s * 0.25 + vAngle * 0.08 + uTime * 0.01), uIris);
  float share = 3.0 / pow(float(uThreads), 0.75);
  float a = profile * vEnergy * share * uIntensity;
  vec4 light = vec4(color * a, a);
  // Split between the two blur layers around this point's blur radius.
  vec4 w = vec4(0.0);
  float c = vCoc;
  if (c <= uLevels.x) { float t = uLevels.x > 0.0 ? c / uLevels.x : 0.0; w = vec4(1.0 - t, t, 0.0, 0.0); }
  else if (c <= uLevels.y) { float t = (c - uLevels.x) / (uLevels.y - uLevels.x); w = vec4(0.0, 1.0 - t, t, 0.0); }
  else { float t = clamp((c - uLevels.y) / (uLevels.z - uLevels.y), 0.0, 1.0); w = vec4(0.0, 0.0, 1.0 - t, t); }
  outSharp = light * w.x;
  outSoft = light * w.y;
  outBlurred = light * w.z;
  outVeryBlurred = light * w.w;
}
`;
