import test from 'node:test';
import assert from 'node:assert/strict';

import { Synth } from '../src/audio/synth.js';
import { InputController } from '../src/ui/input.js';

function makeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    classList: {
      toggle() {},
    },
  };
}

test('Synth resumes suspended AudioContext on re-init and unmute', () => {
  const synth = new Synth();
  let resumes = 0;
  synth.ctx = {
    state: 'suspended',
    resume() {
      resumes++;
      this.state = 'running';
      return Promise.resolve();
    },
  };
  synth.master = { gain: { value: 0.5 } };

  assert.equal(synth.init(), true);
  assert.equal(resumes, 1);

  synth.ctx.state = 'suspended';
  synth.setMuted(true);
  assert.equal(synth.master.gain.value, 0);
  assert.equal(resumes, 1);

  synth.setMuted(false);
  assert.equal(synth.master.gain.value, 0.5);
  assert.equal(resumes, 2);
});

test('InputController releases touch controls on touchcancel and window blur', () => {
  const prevWindow = globalThis.window;
  const fakeWindow = makeEventTarget();
  fakeWindow.innerWidth = 1000;
  globalThis.window = fakeWindow;

  try {
    const zone = makeEventTarget();
    const gas = makeEventTarget();
    const brake = makeEventTarget();
    const drift = makeEventTarget();
    const map = {
      '#touch-zone': zone,
      '#touch-gas': gas,
      '#touch-brake': brake,
      '#touch-drift': drift,
    };
    const root = { querySelector: (sel) => map[sel] || null };

    const input = new InputController(root);
    zone.dispatch('touchstart', { touches: [{ clientX: 800 }], preventDefault() {} });
    gas.dispatch('touchstart', { preventDefault() {} });
    assert.ok(input.update().steer > 0);
    assert.equal(input.update().throttle, 1);

    // touchcancel must clear steer and throttle cleanly
    zone.dispatch('touchcancel');
    gas.dispatch('touchcancel');
    assert.equal(input.update().steer, 0);
    assert.equal(input.update().throttle, 0);

    // blur must clear both held keys and touch state
    fakeWindow.dispatch('keydown', { code: 'KeyW', repeat: false, preventDefault() {} });
    brake.dispatch('touchstart', { preventDefault() {} });
    assert.equal(input.update().throttle, 1);
    assert.equal(input.update().brake, 1);

    fakeWindow.dispatch('blur');
    assert.equal(input.update().throttle, 0);
    assert.equal(input.update().brake, 0);
  } finally {
    globalThis.window = prevWindow;
  }
});
