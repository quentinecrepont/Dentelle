/**
 * The lens: samples spread over a disc, or over a polygon with one side per
 * blade (`uBlades` >= 3, 0 for a disc). A per-pixel rotation of the pattern
 * (interleaved gradient noise) turns sampling ghosts into fine noise, and the
 * callers read a coarser mip level to fill the gaps between samples.
 *
 * A chunk spliced into full shaders: the GLSL minifier only rewrites strings
 * that start with `#version`, so it carries no comments.
 */
export const LENS = `
uniform float uBlades, uBladeAngle;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec2 lensSample(int i, int n, float spin) {
  float r = sqrt((float(i) + 0.5) / float(n));
  float a = float(i) * 2.39996323 + spin * 6.2831853;
  if (uBlades >= 3.0) {
    float seg = 6.2831853 / uBlades;
    r *= cos(seg * 0.5) / cos(mod(a + uBladeAngle, seg) - seg * 0.5);
  }
  return vec2(cos(a), sin(a)) * r;
}
`;

/**
 * Depth of field: each of the four layers through the lens at its own blur
 * radius, then added up. Exact, because the threads are additive light
 * without occlusion.
 */
export const DOF = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uSharp, uSoft, uBlurred, uVeryBlurred;
uniform vec2 uRes;
uniform vec3 uLevels; // blur radius of layers 1, 2 and 3, in pixels of this pass
uniform int uLensSamples; // at most 80
// Mip level of the layers that matches one pixel of this pass: 0, or 1 when
// this pass works at half resolution.
uniform float uSourceLod;
${LENS}
vec4 gather(sampler2D tex, float radius, vec2 uv, float spin) {
  float n = float(uLensSamples);
  float lod = uSourceLod + max(0.0, log2(radius * 1.7725 / sqrt(n)));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 80; i++) {
    if (i >= uLensSamples) break;
    sum += textureLod(tex, uv + lensSample(i, uLensSamples, spin) * radius / uRes, lod);
  }
  return sum / n;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float spin = ign(gl_FragCoord.xy);
  outColor = textureLod(uSharp, uv, uSourceLod)
    + gather(uSoft, uLevels.x, uv, spin)
    + gather(uBlurred, uLevels.y, uv, spin)
    + gather(uVeryBlurred, uLevels.z, uv, spin);
}
`;

/**
 * One direction of a separable Gaussian blur (halo and whole-image blur). It
 * reads a prefiltered image: without it, streaks appeared above horizontal
 * threads.
 */
export const GAUSS = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uRes, uDir;
uniform float uSigma;
// Mip level of the source that matches one pixel of this pass: 0, or 1 when
// the source has twice this pass's resolution.
uniform float uSourceLod;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float stepPx = max(1.0, uSigma * 3.0 / 24.0);
  // Texels twice as wide as the step between samples: no ripple between them.
  float lod = uSourceLod + max(0.0, log2(stepPx) + 1.0);
  vec4 sum = textureLod(uTex, uv, lod);
  float total = 1.0;
  for (int i = 1; i <= 24; i++) {
    float offset = float(i) * stepPx;
    float w = exp(-0.5 * pow(offset / uSigma, 2.0));
    vec2 d = uDir * offset / uRes;
    sum += (textureLod(uTex, uv + d, lod) + textureLod(uTex, uv - d, lod)) * w;
    total += 2.0 * w;
  }
  outColor = sum / total;
}
`;

/**
 * Bokeh blur of the whole image, in the shape of the blades: the brightest
 * points open into discs.
 */
export const BOKEH = `#version 300 es
precision highp float;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform float uRadius, uBoost;
// Mip level of the source that matches one pixel of this pass: 0, or 1 when
// the source has twice this pass's resolution.
uniform float uSourceLod;
${LENS}
const int N = 128;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float spin = ign(gl_FragCoord.xy);
  float lod = uSourceLod + max(0.0, log2(uRadius * 1.7725 / sqrt(float(N))));
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 c = textureLod(uTex, uv + lensSample(i, N, spin) * uRadius / uRes, lod).rgb;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float w = 1.0 + uBoost * 12.0 * luma * luma;
    sum += c * w;
    total += w;
  }
  outColor = vec4(sum / total, 1.0);
}
`;
