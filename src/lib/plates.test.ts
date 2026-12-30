import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlates } from './plates.ts';

test('kg plate breakdown matches each side', () => {
  const r = calculatePlates(100, 20, 'kg');
  assert.equal(r.hasInput, true);
  assert.deepEqual(r.perSide, [25, 15]);
  assert.equal(r.approximate, false);
  assert.equal(r.closest, 100);
});

test('kg plate breakdown uses small plates when needed', () => {
  const r = calculatePlates(102.5, 20, 'kg');
  assert.deepEqual(r.perSide, [25, 15, 1.25]);
  assert.equal(r.approximate, false);
});

test('lb plate breakdown uses pound plates', () => {
  const r = calculatePlates(225, 45, 'lb');
  assert.deepEqual(r.perSide, [45, 45]);
  assert.equal(r.approximate, false);
});

test('approximate load reports the closest reachable weight', () => {
  const r = calculatePlates(101, 20, 'kg');
  assert.equal(r.approximate, true);
  assert.equal(r.closest, 100);
  assert.equal(r.shortBy, 1);
});

test('target below bar and empty input are handled', () => {
  const light = calculatePlates(15, 20, 'kg');
  assert.equal(light.tooLight, true);
  assert.deepEqual(light.perSide, []);
  const empty = calculatePlates(Number.NaN, 20, 'kg');
  assert.equal(empty.hasInput, false);
  const badBar = calculatePlates(100, -5, 'kg');
  assert.equal(badBar.hasInput, false);
});

test('bar-only load needs no plates', () => {
  const r = calculatePlates(20, 20, 'kg');
  assert.equal(r.hasInput, true);
  assert.deepEqual(r.perSide, []);
  assert.equal(r.approximate, false);
});
