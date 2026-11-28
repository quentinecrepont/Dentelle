/** One triangle that covers the viewport, without a vertex buffer. */
export const FULL_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * Lays the light and its halo on the background. On a light background the
 * light lays down like ink instead of adding up.
 */
export const COMPOSE = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uLight, uBloom, uSharp;
uniform vec2 uRes;
uniform vec3 uBg;
uniform float uGlow;
uniform int uInk;
// 1 when the light was computed at half resolution: the fine detail of the
// sharp layer, lost there, is added back at full resolution.
uniform int uSharpDetail;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 light = texture(uLight, uv);
  if (uSharpDetail == 1) {
    light = max(light + textureLod(uSharp, uv, 0.0) - textureLod(uSharp, uv, 1.0), 0.0);
  }
  light += texture(uBloom, uv) * uGlow;
  vec3 color;
  if (uInk == 1) {
    float cover = 1.0 - exp(-light.a * 1.4);
    color = mix(uBg, light.rgb / max(light.a, 1e-4), clamp(cover, 0.0, 0.92));
  } else {
    color = uBg + light.rgb;
  }
  outColor = vec4(color, 1.0);
}
`;

/**
 * The screen: sRGB display encoding, film response, then grain at the screen's
 * own resolution and one level of dithering.
 */
export const OUTPUT = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform float uGrain, uGrainSize;
uniform float uKnee; // film response: display values above it roll off toward white
uniform vec3 uBg; // background, linear: it passes through the film response unchanged
uniform uint uFrame;
// Integer hash: a sine-based draw makes patterns on some graphics cards.
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
float rand(vec2 cell, uint salt) {
  return float(pcg3d(uvec3(uvec2(ivec2(cell) + 8192), uFrame * 4u + salt)).x) / 4294967295.0;
}
float grain(vec2 frag) {
  vec2 p = frag / uGrainSize;
  if (uGrainSize <= 1.05) return rand(floor(p), 0u) + rand(floor(p), 1u) - 1.0;
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = rand(i, 0u), b = rand(i + vec2(1, 0), 0u), c = rand(i + vec2(0, 1), 0u), d = rand(i + vec2(1, 1), 0u);
  return (mix(mix(a, b, f.x), mix(c, d, f.x), f.y) * 2.0 - 1.0) * 1.6;
}
// Linear light to display values with the exact sRGB curve (IEC 61966-2-1),
// the inverse of how the hex colors were decoded: a background comes out at
// its own hex. Values beyond white follow the curve on, for the film response.
vec3 srgbEncode(vec3 x) {
  return mix(1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, 12.92 * x, lessThan(x, vec3(0.0031308)));
}
// Light beyond white comes back into range with a soft shoulder, per channel:
// x below the knee k stays x, above it k + (1 - k)(1 - exp(-(x - k) / (1 - k))).
// The knee never sits below the background's own display value (sRGB
// encoded, like x), so the background passes through unchanged. A channel
// whose background is white leaves no room for a shoulder (span 0): it gives
// min(x, 1).
vec3 filmResponse(vec3 x) {
  vec3 knee = max(vec3(uKnee), srgbEncode(uBg));
  vec3 span = 1.0 - knee;
  return min(x, knee) + span * (1.0 - exp(-max(x - knee, 0.0) / max(span, 1e-6)));
}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 color = srgbEncode(max(texture(uTex, frag / uRes).rgb, 0.0));
  color = filmResponse(color);
  // Grain, mostly in the midtones and almost none in the blacks.
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float response = 0.12 + 2.6 * sqrt(luma) * (1.0 - luma);
  color += grain(frag) * uGrain * 0.07 * response;
  // One level of dithering against banding in dark gradients.
  color += (rand(floor(frag), 2u) - 0.5) / 255.0;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;
