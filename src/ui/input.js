// input.js — merges keyboard, gamepad, and touch into one CarControls object
// {throttle, brake, steer, handbrake} that feeds Game.step(). Keyboard is the
// canonical path for scripted capture (real key events).

export class InputController {
  /**
   * @param {Document} root
   */
  constructor(root) {
    this.keys = Object.create(null);
    this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.gamepadActive = false;
    this.touch = { steer: 0, throttle: 0, brake: 0, handbrake: 0, active: false };
    this.onAction = null; // (action: 'start'|'pause'|'mute'|'panel'|'lang') => void
    this._prevPadStart = false;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.code;
      this.keys[k] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
      if (k === 'Enter') this._emit('start');
      else if (k === 'KeyP' || k === 'Escape') this._emit('pause');
      else if (k === 'KeyM') this._emit('mute');
      else if (k === 'KeyL') this._emit('panel');
      else if (k === 'KeyC') this._emit('lang');
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => {
      this.keys = Object.create(null);
      this.touch.steer = 0;
      this.touch.throttle = 0;
      this.touch.brake = 0;
      this.touch.handbrake = 0;
    });

    this._initTouch(root);
  }

  _emit(a) {
    if (this.onAction) this.onAction(a);
  }

  _initTouch(root) {
    const zone = root.querySelector('#touch-zone');
    if (!zone) return;
    const btnA = root.querySelector('#touch-gas');
    const btnB = root.querySelector('#touch-brake');
    const btnH = root.querySelector('#touch-drift');
    const active = (el, on) => el && el.classList.toggle('pressed', on);

    const setSteer = (x) => {
      this.touch.active = true;
      this.touch.steer = Math.max(-1, Math.min(1, (x - window.innerWidth / 2) / (window.innerWidth * 0.28)));
    };
    const onSteerTouch = (e) => {
      if (!e.touches || !e.touches.length) return;
      setSteer(e.touches[0].clientX);
      e.preventDefault();
    };
    const clearSteer = () => { this.touch.steer = 0; };
    zone.addEventListener('touchmove', onSteerTouch, { passive: false });
    zone.addEventListener('touchstart', onSteerTouch, { passive: false });
    zone.addEventListener('touchend', clearSteer);
    zone.addEventListener('touchcancel', clearSteer);
    const hold = (el, prop) => {
      if (!el) return;
      const release = () => { this.touch[prop] = 0; active(el, false); };
      el.addEventListener('touchstart', (e) => { this.touch[prop] = 1; active(el, true); e.preventDefault(); }, { passive: false });
      el.addEventListener('touchend', release);
      el.addEventListener('touchcancel', release);
    };
    hold(btnA, 'throttle');
    hold(btnB, 'brake');
    hold(btnH, 'handbrake');
  }

  pollGamepad() {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const ax = gp.axes[0] || 0;
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
      const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      const a = Boolean(gp.buttons[0] && gp.buttons[0].pressed);
      const startBtn = Boolean(gp.buttons[9] && gp.buttons[9].pressed);
      const dead = Math.abs(ax) > 0.18;
      if (rt > 0.05 || lt > 0.05 || dead || a || startBtn) {
        this.gamepadActive = true;
        return { steer: dead ? ax : 0, throttle: rt, brake: lt, handbrake: a ? 1 : 0, startBtn };
      }
    }
    return null;
  }

  update() {
    const k = this.keys;
    let steer = 0;
    let throttle = 0;
    let brake = 0;
    let handbrake = 0;
    if (k.KeyA || k.ArrowLeft) steer -= 1;
    if (k.KeyD || k.ArrowRight) steer += 1;
    if (k.KeyW || k.ArrowUp) throttle = 1;
    if (k.KeyS || k.ArrowDown) brake = 1;
    if (k.Space) handbrake = 1;

    const gp = this.pollGamepad();
    const padStart = Boolean(gp && gp.startBtn);
    if (padStart && !this._prevPadStart) this._emit('start');
    this._prevPadStart = padStart;

    if (gp) {
      if (gp.steer) steer = gp.steer;
      if (gp.throttle) throttle = Math.max(throttle, gp.throttle);
      if (gp.brake) brake = Math.max(brake, gp.brake);
      if (gp.handbrake) handbrake = 1;
    }

    if (this.touch.active) {
      if (this.touch.steer) steer = this.touch.steer;
      if (this.touch.throttle) throttle = 1;
      if (this.touch.brake) brake = 1;
      if (this.touch.handbrake) handbrake = 1;
    }

    this.controls.throttle = throttle;
    this.controls.brake = brake;
    this.controls.steer = steer;
    this.controls.handbrake = handbrake;
    return this.controls;
  }
}
