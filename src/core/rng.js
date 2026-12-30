// rng.js — seeded deterministic PRNG (mulberry32). Pure, Node-testable.
// All simulation randomness flows exclusively through Rng instances so
// identical seeds and inputs replay bit-identically. Zero Math.random().

/**
 * Deterministic 32-bit PRNG backed by mulberry32.
 */
export class Rng {
  /**
   * @param {number} seed - 32-bit unsigned seed value.
   */
  constructor(seed) {
    if (typeof seed !== 'number' || !Number.isFinite(seed)) {
      throw new TypeError(`Rng seed must be a finite number, got ${seed}`);
    }
    this.state = seed >>> 0;
    this.calls = 0;
  }

  /**
   * Returns a uniform float in [0, 1).
   * @returns {number}
   */
  next() {
    this.state = (this.state + 0x6D2B79F5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    this.calls++;
    return v;
  }

  /**
   * Returns a uniform float in [a, b).
   * @param {number} a
   * @param {number} b
   * @returns {number}
   */
  range(a, b) {
    return a + (b - a) * this.next();
  }

  /**
   * Returns a uniform integer in [a, b] inclusive.
   * @param {number} a
   * @param {number} b
   * @returns {number}
   */
  int(a, b) {
    return a + Math.floor(this.next() * (b - a + 1));
  }

  /**
   * Picks a uniform element from a non-empty array.
   * @template T
   * @param {readonly T[]} arr
   * @returns {T}
   */
  pick(arr) {
    if (!arr || arr.length === 0) {
      throw new RangeError('Rng.pick requires a non-empty array');
    }
    return arr[this.int(0, arr.length - 1)];
  }

  /**
   * Returns true with probability p in [0, 1].
   * @param {number} p
   * @returns {boolean}
   */
  chance(p) {
    return this.next() < p;
  }

  /**
   * Box-Muller normal sample clamped to +/-3 sigma.
   * @param {number} [mean=0]
   * @param {number} [sigma=1]
   * @returns {number}
   */
  gauss(mean = 0, sigma = 1) {
    const u = Math.max(this.next(), 1e-9);
    const v = this.next();
    const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    return mean + sigma * Math.max(-3, Math.min(3, g));
  }
}
