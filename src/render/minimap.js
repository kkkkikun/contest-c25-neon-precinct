// minimap.js — corner map: road grid, learned-route heat overlay, player,
// police, mission target, and active ambush nodes.

import { LEARNER_CELL } from '../sim/learner.js';

export class Minimap {
  /**
   * @param {import('../sim/world.js').World} world
   * @param {HTMLCanvasElement} canvas
   * @param {{showHeat?: boolean}} [opts]
   */
  constructor(world, canvas, opts = {}) {
    this.world = world;
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = canvas.width;
    this.h = canvas.height;
    this.scale = Math.min(this.w / world.w, this.h / world.h);
    this.showHeat = opts.showHeat !== false;
  }

  toMap(x, y) {
    return [
      (x - this.world.w / 2) * this.scale + this.w / 2,
      (y - this.world.h / 2) * this.scale + this.h / 2,
    ];
  }

  draw(game, learner) {
    const ctx = this.ctx;
    const { half, spacing, gw, gh } = this.world;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = 'rgba(8, 11, 22, 0.85)';
    ctx.fillRect(0, 0, this.w, this.h);

    // roads
    ctx.strokeStyle = '#2b3557';
    ctx.lineWidth = Math.max(1.5, this.scale * 22);
    ctx.beginPath();
    for (let i = 0; i <= gw; i++) {
      const [x] = this.toMap(half + i * spacing, 0);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.h);
    }
    for (let j = 0; j <= gh; j++) {
      const [, y] = this.toMap(0, half + j * spacing);
      ctx.moveTo(0, y);
      ctx.lineTo(this.w, y);
    }
    ctx.stroke();

    // learned-route heat overlay
    if (this.showHeat && learner && learner.runningMaxCell > 0) {
      const cell = LEARNER_CELL * this.scale;
      for (let cy = 0; cy < learner.ch; cy++) {
        for (let cx = 0; cx < learner.cw; cx++) {
          const v = learner.cell[cy * learner.cw + cx] / learner.runningMaxCell;
          if (v < 0.06) continue;
          const [x, y] = this.toMap(cx * LEARNER_CELL, cy * LEARNER_CELL);
          ctx.fillStyle = `hsla(${300 - v * 140}, 95%, 55%, ${0.12 + v * 0.5})`;
          ctx.fillRect(x - cell / 2, y - cell / 2, cell + 1, cell + 1);
        }
      }
    }

    // active ambush markers
    for (const a of game.ambushes) {
      if (a.expired) continue;
      const [x, y] = this.toMap(a.x, a.y);
      ctx.fillStyle = a.hit ? 'rgba(255, 90, 90, 0.95)' : 'rgba(255, 90, 90, 0.6)';
      ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
    }

    // police dots
    for (const pc of game.police) {
      const [x, y] = this.toMap(pc.x, pc.y);
      ctx.fillStyle = pc.lightsOn ? '#4d8dff' : '#7d8db0';
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // mission target
    const mt = game.missionTargetPos();
    if (mt) {
      const [x, y] = this.toMap(mt.x, mt.y);
      ctx.fillStyle = '#ffd24a';
      ctx.beginPath();
      ctx.arc(x, y, 3.5 + Math.sin(performance.now() / 300) * 1, 0, Math.PI * 2);
      ctx.fill();
    }

    // player chevron
    const [px, py] = this.toMap(game.player.x, game.player.y);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(game.player.h);
    ctx.fillStyle = '#18e0c8';
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
