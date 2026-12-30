// actors.js — draws dynamic entities: player/police/traffic vehicles,
// pedestrians, tyre skids, roadblock barriers, mission markers, and
// the police chief's live predicted interception route.

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// generic car painter in local space (heading along +x)
function paintCar(ctx, opts) {
  const { body, dark, glow, w, l, headlights, brake, lightbar, blink, underglow } = opts;
  if (underglow) {
    ctx.save();
    ctx.fillStyle = underglow;
    roundRect(ctx, -l / 2 - 4, -w / 2 - 4, l + 8, w + 8, 9);
    ctx.fill();
    ctx.restore();
  }
  ctx.shadowColor = glow;
  ctx.shadowBlur = 12;
  ctx.fillStyle = body;
  roundRect(ctx, -l / 2, -w / 2, l, w, 6);
  ctx.fill();
  ctx.shadowBlur = 0;
  // windshield
  ctx.fillStyle = dark;
  roundRect(ctx, -l * 0.12, -w / 2 + 4, l * 0.34, w - 8, 3);
  ctx.fill();
  // wheels
  ctx.fillStyle = '#05060a';
  ctx.fillRect(-l * 0.30, -w / 2 - 2, 9, 4);
  ctx.fillRect(-l * 0.30, w / 2 - 2, 9, 4);
  ctx.fillRect(l * 0.14, -w / 2 - 2, 9, 4);
  ctx.fillRect(l * 0.14, w / 2 - 2, 9, 4);
  // tail / brake lights
  ctx.fillStyle = brake ? '#ff3b3b' : '#7a1a1a';
  if (brake) { ctx.shadowColor = '#ff2222'; ctx.shadowBlur = 10; }
  ctx.fillRect(-l / 2 - 1, -w / 2 + 3, 3, 5);
  ctx.fillRect(-l / 2 - 1, w / 2 - 8, 3, 5);
  ctx.shadowBlur = 0;
  // headlights + beam cone
  if (headlights) {
    ctx.fillStyle = '#ffe9b0';
    ctx.fillRect(l / 2 - 2, -w / 2 + 3, 3, 5);
    ctx.fillRect(l / 2 - 2, w / 2 - 8, 3, 5);
    const g = ctx.createLinearGradient(l / 2, 0, l / 2 + 135, 0);
    g.addColorStop(0, 'rgba(255, 236, 170, 0.18)');
    g.addColorStop(1, 'rgba(255, 236, 170, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(l / 2 - 2, -w / 2 + 2);
    ctx.lineTo(l / 2 + 135, -46);
    ctx.lineTo(l / 2 + 135, 46);
    ctx.lineTo(l / 2 - 2, w / 2 - 2);
    ctx.closePath();
    ctx.fill();
  }
  // police lightbar
  if (lightbar) {
    const on = Math.floor(blink * 5) % 2 === 0;
    ctx.shadowBlur = 16;
    ctx.shadowColor = on ? '#ff3550' : '#3d7bff';
    ctx.fillStyle = on ? '#ff3550' : '#3d7bff';
    ctx.fillRect(-4, -w / 2 - 1, 8, 6);
    ctx.shadowColor = on ? '#3d7bff' : '#ff3550';
    ctx.fillStyle = on ? '#3d7bff' : '#ff3550';
    ctx.fillRect(-4, w / 2 - 5, 8, 6);
    ctx.shadowBlur = 0;
  }
}

export function drawPlayer(ctx, cam, game) {
  const p = game.player;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.h);
  paintCar(ctx, {
    body: '#18e0c8',
    dark: '#062a30',
    glow: '#12c9b4',
    underglow: 'rgba(24, 224, 200, 0.16)',
    w: p.w,
    l: p.l,
    headlights: true,
    brake: p.vf < -2 || game.inputBrakeHint === true,
    lightbar: false,
  });
  ctx.restore();
  if (game.bustMeter > 0.05) {
    ctx.strokeStyle = `rgba(255, 70, 70, ${0.35 + 0.5 * game.bustMeter})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 30 + game.bustMeter * 10, -Math.PI / 2, -Math.PI / 2 + game.bustMeter * Math.PI * 2);
    ctx.stroke();
  }
}

export function drawPolice(ctx, cam, cars) {
  for (const pc of cars) {
    ctx.save();
    ctx.translate(pc.x, pc.y);
    ctx.rotate(pc.h);
    paintCar(ctx, {
      body: '#e8ecf4',
      dark: '#12233f',
      glow: pc.lightsOn ? '#8fb0ff' : '#5a6b8f',
      w: pc.w + 1,
      l: pc.l + 2,
      headlights: true,
      brake: pc.vf < -2,
      lightbar: pc.lightsOn,
      blink: pc.blink,
    });
    ctx.restore();
  }
}

export function drawTraffic(ctx, cam, cars) {
  for (const t of cars) {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.h);
    const hue = t.hue;
    paintCar(ctx, {
      body: `hsl(${hue}, 32%, 30%)`,
      dark: 'rgba(10,14,26,0.9)',
      glow: `hsla(${hue}, 80%, 55%, 0.5)`,
      w: 20,
      l: 36,
      headlights: true,
      brake: t.speed < 12,
      lightbar: false,
    });
    ctx.restore();
  }
}

export function drawPeds(ctx, cam, peds, t) {
  for (const p of peds) {
    const bob = Math.sin(t * 6 + p.x) * 0.6;
    ctx.fillStyle = '#0b0f1c';
    ctx.beginPath();
    ctx.arc(p.x, p.y + 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `hsla(${(p.tone * 60 + 180) | 0}, 60%, ${40 + p.tone * 25}%, 1)`;
    ctx.beginPath();
    ctx.arc(p.x, p.y + bob, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawSkids(ctx, cam, skids, now) {
  ctx.lineWidth = 3;
  for (const s of skids) {
    const age = now - s.born;
    if (age > 7) continue;
    ctx.strokeStyle = `rgba(8, 10, 16, ${0.5 * (1 - age / 7)})`;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.h);
    ctx.beginPath();
    ctx.moveTo(-8, -10);
    ctx.lineTo(8, -10);
    ctx.moveTo(-8, 10);
    ctx.lineTo(8, 10);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawBarriers(ctx, game, now) {
  for (const b of game.barriers) {
    const age = now - b.bornAt;
    const alpha = age > 17 ? Math.max(0, 1 - (age - 17) / 3) : 1;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.shadowColor = '#ffb347';
    ctx.shadowBlur = 14;
    ctx.fillStyle = `rgba(255, 179, 71, ${0.85 * alpha})`;
    if (b.w > b.h) {
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.fillStyle = `rgba(20, 20, 30, ${alpha})`;
      for (let k = -b.w / 2 + 4; k < b.w / 2; k += 16) ctx.fillRect(k, -b.h / 2, 8, b.h);
    } else {
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.fillStyle = `rgba(20, 20, 30, ${alpha})`;
      for (let k = -b.h / 2 + 4; k < b.h / 2; k += 16) ctx.fillRect(-b.w / 2, k, b.w, 8);
    }
    ctx.restore();
  }
}

export function drawMission(ctx, game, now) {
  const m = game.mission;
  if (!m || m.done || m.failed) return;
  const target = game.missionTargetPos();
  if (!target) return;
  const isPickupPhase = m.kind !== 'checkpoint' && m.phase === 0;
  const color = m.kind === 'checkpoint' ? '#39c8ff' : isPickupPhase ? '#41ff8a' : '#ffd24a';
  const pulse = 1 + Math.sin(now * 4) * 0.12;
  ctx.save();
  ctx.translate(target.x, target.y);
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 34 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(0, 0, 10 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawPredictedRoute(ctx, game, dispatcher) {
  const plan = dispatcher.lastPlan;
  if (!plan || plan.length < 2) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 60, 200, 0.78)';
  ctx.shadowColor = '#ff3cc8';
  ctx.shadowBlur = 10;
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(plan[0].x, plan[0].y);
  for (let i = 1; i < plan.length; i++) ctx.lineTo(plan[i].x, plan[i].y);
  ctx.stroke();
  ctx.setLineDash([]);

  // directional midpoint chevrons along predicted segments
  ctx.fillStyle = 'rgba(255, 110, 220, 0.85)';
  for (let i = 0; i < plan.length - 1; i++) {
    const mx = (plan[i].x + plan[i + 1].x) * 0.5;
    const my = (plan[i].y + plan[i + 1].y) * 0.5;
    const ang = Math.atan2(plan[i + 1].y - plan[i].y, plan[i + 1].x - plan[i].x);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -6);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // pulsing X reticle marks the planned ambush node
  const last = plan[plan.length - 1];
  ctx.strokeStyle = 'rgba(255, 60, 90, 0.92)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(last.x - 12, last.y - 12);
  ctx.lineTo(last.x + 12, last.y + 12);
  ctx.moveTo(last.x + 12, last.y - 12);
  ctx.lineTo(last.x - 12, last.y + 12);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 60, 90, 0.45)';
  ctx.beginPath();
  ctx.arc(last.x, last.y, 20, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
