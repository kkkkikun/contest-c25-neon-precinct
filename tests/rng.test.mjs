import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.js';

test('same seed reproduces the exact sequence', () => {
  const a = new Rng(12345), b = new Rng(12345);
  for (let i = 0; i < 1000; i++) assert.equal(a.next(), b.next());
});

test('different seeds diverge', () => {
  const a = new Rng(1), b = new Rng(2);
  assert.notEqual(a.next(), b.next());
});

test('next() stays in [0,1)', () => {
  const r = new Rng(99);
  for (let i = 0; i < 5000; i++) {
    const v = r.next();
    assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
  }
});

test('range() respects [a,b)', () => {
  const r = new Rng(7);
  for (let i = 0; i < 2000; i++) {
    const v = r.range(-3, 5);
    assert.ok(v >= -3 && v < 5);
  }
});

test('int() is inclusive on both ends', () => {
  const r = new Rng(31);
  let sawMin = false, sawMax = false;
  for (let i = 0; i < 3000; i++) {
    const v = r.int(2, 4);
    assert.ok(v >= 2 && v <= 4);
    if (v === 2) sawMin = true;
    if (v === 4) sawMax = true;
  }
  assert.ok(sawMin && sawMax);
});

test('pick() only returns members; chance() honours 0 and 1', () => {
  const r = new Rng(5);
  const arr = ['x', 'y', 'z'];
  for (let i = 0; i < 500; i++) assert.ok(arr.includes(r.pick(arr)));
  for (let i = 0; i < 100; i++) {
    assert.equal(r.chance(0), false);
    assert.equal(r.chance(1), true);
  }
});

test('gauss() stays within 3 sigma', () => {
  const r = new Rng(11);
  for (let i = 0; i < 2000; i++) {
    const g = r.gauss(10, 2);
    assert.ok(g >= 4 && g <= 16);
  }
});
