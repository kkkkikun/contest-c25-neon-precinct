import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Car, CAR_TUNING } from '../src/sim/car.js';
import { World } from '../src/sim/world.js';

const DT = 1 / 60;
const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
const world = new World(20261213);

test('throttle accelerates the car forward', () => {
  const c = new Car(1000, 1000, 0);
  for (let i = 0; i < 60; i++) c.step(DT, { ...IDLE, throttle: 1 }, world);
  assert.ok(c.vf > 120, `vf=${c.vf}`);
  assert.ok(Math.abs(c.vlat) < 30);
});

test('brake scrubbs speed fast (and reverse is a deliberate hold, capped)', () => {
  const c = new Car(1000, 1000, 0);
  for (let i = 0; i < 120; i++) c.step(DT, { ...IDLE, throttle: 1 }, world);
  const before = c.vf;
  assert.ok(before > 200);
  for (let i = 0; i < 30; i++) c.step(DT, { ...IDLE, brake: 1 }, world);
  assert.ok(Math.abs(c.vf) < 60, `half a second of brake should nearly stop: vf=${c.vf}`);
});

test('holding brake from standstill engages reverse, capped', () => {
  const c = new Car(1000, 1000, 0);
  for (let i = 0; i < 180; i++) c.step(DT, { ...IDLE, brake: 1 }, world);
  assert.ok(c.vf < -40, `vf=${c.vf}`);
  assert.ok(c.vf >= -CAR_TUNING.REVERSE_MAX - 1);
});

test('steering turns heading proportionally to speed; stationary car does not turn', () => {
  const moving = new Car(1000, 1000, 0);
  for (let i = 0; i < 120; i++) moving.step(DT, { ...IDLE, throttle: 1 }, world);
  const h0 = moving.h;
  for (let i = 0; i < 30; i++) moving.step(DT, { ...IDLE, throttle: 1, steer: 1 }, world);
  const turnRate = (moving.h - h0) / (30 * DT);
  assert.ok(turnRate > 1.2, `turnRate=${turnRate}`);

  const still = new Car(1000, 1000, 0);
  const hs = still.h;
  for (let i = 0; i < 30; i++) still.step(DT, { ...IDLE, steer: 1 }, world);
  assert.equal(still.h, hs);
});

test('handbrake slides: lateral velocity persists far longer than with grip', () => {
  const mk = () => {
    const c = new Car(1000, 1000, 0);
    for (let i = 0; i < 150; i++) c.step(DT, { ...IDLE, throttle: 1 }, world);
    return c;
  };
  const gripped = mk();
  for (let i = 0; i < 30; i++) gripped.step(DT, { throttle: 1, brake: 0, steer: 1, handbrake: 0 }, world);
  const drifting = mk();
  for (let i = 0; i < 30; i++) drifting.step(DT, { throttle: 1, brake: 0, steer: 1, handbrake: 1 }, world);
  assert.ok(Math.abs(drifting.vlat) > Math.abs(gripped.vlat) * 1.5, `drift=${drifting.vlat} grip=${gripped.vlat}`);
});

test('car can never end up inside a building collider', () => {
  // spawn heading straight into the middle of a building block
  const bc = world.blocks.find(b => b.type === 'buildings');
  const b0 = bc.buildings[0];
  const c = new Car(b0.x - 120, b0.y + b0.h / 2, 0);
  for (let i = 0; i < 600; i++) {
    c.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, world);
    for (const r of world.colliders) {
      const inside = c.x > r.x + 1 && c.x < r.x + r.w - 1 && c.y > r.y + 1 && c.y < r.y + r.h - 1;
      assert.ok(!inside, `car center inside collider at step ${i}`);
    }
  }
  assert.ok(c.speed < 40, 'car should be stuck/damped against the wall by the end');
});

test('collision produces a crash event above the impact threshold', () => {
  const bc = world.blocks.find(b => b.type === 'buildings');
  const b0 = bc.buildings[0];
  const c = new Car(b0.x - 220, b0.y + b0.h / 2, 0);
  for (let i = 0; i < 150; i++) c.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, world);
  const c2 = new Car(b0.x - 220, b0.y + b0.h / 2, 0);
  let sawCrash = false;
  for (let i = 0; i < 150 && !sawCrash; i++) {
    const ev = c2.step(DT, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, world);
    sawCrash = ev.some(e => e.type === 'crash');
  }
  assert.ok(sawCrash);
});

test('impede() cuts velocity (roadblock effect)', () => {
  const c = new Car(1000, 1000, 0);
  for (let i = 0; i < 120; i++) c.step(DT, { ...IDLE, throttle: 1 }, world);
  const s0 = c.speed;
  c.impede(0.25);
  assert.ok(c.speed < s0 * 0.3);
});
