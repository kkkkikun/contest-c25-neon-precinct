// camera.js — smooth follow camera with speed-based zoom and shake.

export class Camera {
  constructor(vw, vh) {
    this.x = 0;
    this.y = 0;
    this.vw = vw;
    this.vh = vh;
    this.zoom = 1;
    this.shake = 0;
  }

  resize(vw, vh) {
    this.vw = vw;
    this.vh = vh;
  }

  follow(player, dt) {
    const lead = 0.35;
    const tx = player.x + player.vx * lead;
    const ty = player.y + player.vy * lead;
    const k = Math.min(1, dt * 4.5);
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
    const targetZoom = 1.04 - 0.22 * Math.min(1, player.speed / 350);
    this.zoom += (targetZoom - this.zoom) * Math.min(1, dt * 2);
    this.shake = Math.max(0, this.shake - dt * 3.2);
  }

  addShake(amount) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  // world -> screen with a bit of shake jitter
  ox() {
    return this.vw / 2 - this.x * this.zoom + (Math.random() * 2 - 1) * this.shake * 14;
  }

  oy() {
    return this.vh / 2 - this.y * this.zoom + (Math.random() * 2 - 1) * this.shake * 14;
  }
}
