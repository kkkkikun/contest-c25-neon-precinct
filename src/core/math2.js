// math2.js — pure 2D math helpers shared across sim and render layers.

export const TAU = Math.PI * 2;

/**
 * Clamps v to the closed interval [a, b].
 * @param {number} v
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/**
 * Linear interpolation between a and b by t.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Euclidean distance between (ax, ay) and (bx, by).
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @returns {number}
 */
export function dist(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.hypot(dx, dy);
}

/**
 * Squared Euclidean distance between (ax, ay) and (bx, by).
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @returns {number}
 */
export function dist2(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

/**
 * Shortest signed angular difference (b - a) wrapped into [-PI, PI].
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
export function angDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/**
 * Rounds a number to one decimal place.
 * @param {number} v
 * @returns {number}
 */
export function round1(v) {
  return Math.round(v * 10) / 10;
}
