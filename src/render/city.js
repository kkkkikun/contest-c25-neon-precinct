// city.js — pre-renders the static city into 1024 px offscreen tiles once
// on demand, then blits only visible tiles per frame.
// Night-neon look: deep midnight ground, dark wet-asphalt corridors,
// intersection stop-bars, glowing district-coloured building rims,
// subtle rooftop details, lit windows, and parks.

import { DISTRICTS } from '../sim/world.js';

const TILE = 1024;

export class CityRenderer {
  /**
   * @param {import('../sim/world.js').World} world
   */
  constructor(world) {
    this.world = world;
    this.tilesW = Math.ceil(world.w / TILE);
    this.tilesH = Math.ceil(world.h / TILE);
    this.tiles = new Array(this.tilesW * this.tilesH).fill(null);
  }

  _ensureTile(tx, ty) {
    const idx = ty * this.tilesW + tx;
    if (this.tiles[idx]) return;
    const cv = document.createElement('canvas');
    cv.width = TILE;
    cv.height = TILE;
    const ctx = cv.getContext('2d');
    ctx.translate(-tx * TILE, -ty * TILE);
    this._paint(ctx, tx * TILE, ty * TILE, TILE, TILE);
    this.tiles[idx] = cv;
  }

  hueFor(block) {
    return DISTRICTS[block.district].hue;
  }

  _paint(ctx, x0, y0, w, h) {
    const world = this.world;
    const { half, spacing, gw, gh } = world;

    // deep midnight ground
    ctx.fillStyle = '#090c16';
    ctx.fillRect(x0, y0, w, h);

    // road corridors (only paint roads, preserving block ground contrast)
    ctx.fillStyle = '#131829';
    for (let i = 0; i <= gw; i++) {
      const rx = half + i * spacing - half;
      if (rx + half * 2 >= x0 && rx <= x0 + w) {
        ctx.fillRect(rx, Math.max(0, y0), half * 2, Math.min(world.h, y0 + h) - Math.max(0, y0));
      }
    }
    for (let j = 0; j <= gh; j++) {
      const ry = half + j * spacing - half;
      if (ry + half * 2 >= y0 && ry <= y0 + h) {
        ctx.fillRect(Math.max(0, x0), ry, Math.min(world.w, x0 + w) - Math.max(0, x0), half * 2);
      }
    }

    // lane centre dashes
    ctx.strokeStyle = '#2d385c';
    ctx.lineWidth = 2;
    ctx.setLineDash([26, 34]);
    ctx.beginPath();
    for (let i = 0; i <= gw; i++) {
      const x = half + i * spacing;
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y0 + h);
    }
    for (let j = 0; j <= gh; j++) {
      const y = half + j * spacing;
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + w, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // road edge lines
    ctx.strokeStyle = '#1e2746';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= gw; i++) {
      const x = half + i * spacing;
      ctx.moveTo(x - half + 5, y0);
      ctx.lineTo(x - half + 5, y0 + h);
      ctx.moveTo(x + half - 5, y0);
      ctx.lineTo(x + half - 5, y0 + h);
    }
    for (let j = 0; j <= gh; j++) {
      const y = half + j * spacing;
      ctx.moveTo(x0, y - half + 5);
      ctx.lineTo(x0 + w, y - half + 5);
      ctx.moveTo(x0, y + half - 5);
      ctx.lineTo(x0 + w, y + half - 5);
    }
    ctx.stroke();

    // crosswalks + crisp stop bars at each intersection
    ctx.fillStyle = '#3b4873';
    for (let i = 0; i <= gw; i++) {
      for (let j = 0; j <= gh; j++) {
        const x = half + i * spacing;
        const y = half + j * spacing;
        if (x + half + 24 < x0 || x - half - 24 > x0 + w || y + half + 24 < y0 || y - half - 24 > y0 + h) {
          continue;
        }
        for (let k = -2; k <= 2; k++) {
          ctx.fillRect(x + k * 14 - 4, y - half - 16, 8, 12);
          ctx.fillRect(x + k * 14 - 4, y + half + 4, 8, 12);
          ctx.fillRect(x - half - 16, y + k * 14 - 4, 12, 8);
          ctx.fillRect(x + half + 4, y + k * 14 - 4, 12, 8);
        }
      }
    }

    // blocks: sidewalks + content
    for (const b of world.blocks) {
      if (b.x + b.w + 16 < x0 || b.x - 16 > x0 + w || b.y + b.h + 16 < y0 || b.y - 16 > y0 + h) {
        continue;
      }
      const hue = this.hueFor(b);
      ctx.fillStyle = '#161b2c';
      ctx.fillRect(b.x - 10, b.y - 10, b.w + 20, b.h + 20);
      ctx.strokeStyle = '#242d48';
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x - 10, b.y - 10, b.w + 20, b.h + 20);

      if (b.type === 'park') {
        ctx.fillStyle = '#0d211a';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        if (b.pond) {
          const p = b.pond;
          const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.r);
          g.addColorStop(0, '#1a426b');
          g.addColorStop(1, '#0d2440');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#2f6899';
          ctx.stroke();
        }
        for (const t of b.trees) {
          ctx.fillStyle = '#123527';
          ctx.beginPath();
          ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `hsla(${140 + t.tone * 40}, 45%, 36%, 0.72)`;
          ctx.beginPath();
          ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (b.type === 'plaza') {
        ctx.fillStyle = '#12172a';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = `hsla(${hue}, 80%, 55%, 0.28)`;
        ctx.setLineDash([10, 14]);
        ctx.strokeRect(b.x + 8, b.y + 8, b.w - 16, b.h - 16);
        ctx.setLineDash([]);
        for (let k = 0; k < 4; k++) {
          const px = b.x + 40 + (k % 2) * (b.w - 80);
          const py = b.y + 40 + Math.floor(k / 2) * (b.h - 80);
          ctx.fillStyle = '#1b2340';
          ctx.beginPath();
          ctx.arc(px, py, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `hsla(${hue}, 90%, 62%, 0.55)`;
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        for (const bd of b.buildings) {
          const l = 14 + bd.tone * 22;
          ctx.fillStyle = `hsl(${hue}, 26%, ${l}%)`;
          ctx.fillRect(bd.x, bd.y, bd.w, bd.h);
          ctx.fillStyle = `hsla(${hue}, 30%, ${l + 6}%, 0.5)`;
          ctx.fillRect(bd.x + 6, bd.y + 6, bd.w - 12, bd.h - 12);
          // subtle rooftop mechanical unit on larger buildings
          if (bd.w > 90 && bd.h > 90) {
            ctx.fillStyle = `hsla(${hue}, 18%, ${l - 4}%, 0.8)`;
            ctx.fillRect(bd.x + bd.w - 28, bd.y + 12, 16, 12);
          }
          // neon rim glow
          ctx.strokeStyle = `hsla(${hue}, 95%, 60%, 0.88)`;
          ctx.lineWidth = 2;
          ctx.shadowColor = `hsl(${hue}, 95%, 60%)`;
          ctx.shadowBlur = 10;
          ctx.strokeRect(bd.x + 1, bd.y + 1, bd.w - 2, bd.h - 2);
          ctx.shadowBlur = 0;
          // deterministic window grid
          if (bd.windows && bd.w > 60 && bd.h > 60) {
            let s = bd.seed;
            const rnd = () => {
              s = (s * 1103515245 + 12345) & 0x7fffffff;
              return s / 0x7fffffff;
            };
            for (let wy = bd.y + 14; wy < bd.y + bd.h - 10; wy += 18) {
              for (let wx = bd.x + 14; wx < bd.x + bd.w - 10; wx += 18) {
                const r = rnd();
                ctx.fillStyle = r < 0.36
                  ? `hsla(${40 + rnd() * 20}, 90%, ${62 + rnd() * 18}%, ${0.5 + rnd() * 0.5})`
                  : 'rgba(180, 200, 255, 0.06)';
                ctx.fillRect(wx, wy, 5, 7);
              }
            }
          }
        }
      }
    }
  }

  draw(ctx, cam, viewW, viewH) {
    const x0 = cam.x - viewW / 2 / cam.zoom;
    const y0 = cam.y - viewH / 2 / cam.zoom;
    const x1 = cam.x + viewW / 2 / cam.zoom;
    const y1 = cam.y + viewH / 2 / cam.zoom;
    const tx0 = Math.max(0, Math.floor(x0 / TILE));
    const ty0 = Math.max(0, Math.floor(y0 / TILE));
    const tx1 = Math.min(this.tilesW - 1, Math.floor(x1 / TILE));
    const ty1 = Math.min(this.tilesH - 1, Math.floor(y1 / TILE));
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        this._ensureTile(tx, ty);
        ctx.drawImage(this.tiles[ty * this.tilesW + tx], tx * TILE, ty * TILE);
      }
    }
  }
}
