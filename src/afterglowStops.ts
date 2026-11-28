/**
 * Afterglow colors, sampled from a physically based twilight simulation
 * (plane scene: 11 km, haze 2.5 km, sun -3.7 deg), 0 to 10 deg above the
 * visible horizon, square-root spacing. Index 0 is the horizon, index 5 the
 * sky. Generated 2026-11-26 by a sampling script. Do not edit by hand.
 */
export const AFTERGLOW_STOPS: readonly string[] = Object.freeze([
  "#ac3615",
  "#f27917",
  "#ffef7f",
  "#cbd5d9",
  "#697ea7",
  "#364264",
]);
