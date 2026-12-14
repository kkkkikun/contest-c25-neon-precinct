// fx.js — cosmetic particles (drift smoke, sparks, pick-up sparkles) and a
// vignette overlay. Particles are presentation-only: they never feed back
// into the simulation.

export class Particles {
  constructor() {
    this.list = [];
  }

  spawn(x, y, n, opts = {}) {
    const { color = 'rgba(200,200,210,0.5)', speed = 60, life = 0.7, size = 5, spread = 1 } = opts;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.list.push({
        x, y,
        vx: Math.cos(a) * v * spread,
        vy: Math.sin(a) * v * spread,
        life: life * (0.6 + Math.random() * 0.6),
        age: 0,
        size: size * (0.6 + Math.random() * 0.8),
        color,
      });
    }
    if (this.list.length > 600) this.list.splice(0, this.list.length - 600);
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      if (p.age >= p.life) { this.list.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }
  }

  draw(ctx, cam) {
    for (const p of this.list) {
      const a = 1 - p.age / p.life;
      ctx.globalAlpha = a * 0.8;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.8), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

export function drawVignette(ctx, vw, vh) {
  const g = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.42, vw / 2, vh / 2, Math.max(vw, vh) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(2, 4, 12, 0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, vw, vh);
}
