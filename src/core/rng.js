// rng.js — seeded deterministic PRNG (mulberry32). Pure, Node-testable.
// The whole simulation draws randomness only from Rng instances, so runs
// with the same seed replay identically. No Math.random() anywhere in sim/.

export class Rng {
  constructor(seed) {
    this.state = seed >>> 0;
    this.calls = 0;
  }

  // mulberry32 — returns float in [0, 1)
  next() {
    this.state = (this.state + 0x6D2B79F5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    this.calls++;
    return v;
  }

  // float in [a, b)
  range(a, b) {
    return a + (b - a) * this.next();
  }

  // integer in [a, b] inclusive
  int(a, b) {
    return a + Math.floor(this.next() * (b - a + 1));
  }

  pick(arr) {
    return arr[this.int(0, arr.length - 1)];
  }

  chance(p) {
    return this.next() < p;
  }

  // Box-Muller normal, clamped to +/-3 sigma — used for pedestrian jitter etc.
  gauss(mean = 0, sigma = 1) {
    const u = Math.max(this.next(), 1e-9);
    const v = this.next();
    const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    return mean + sigma * Math.max(-3, Math.min(3, g));
  }
}
