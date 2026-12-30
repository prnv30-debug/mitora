import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUnit, toKg, fromKg, roundForInput, fmtKg, fmtWeight, fmtWeightValue } from './format.ts';

test('normalizeUnit falls back to kg', () => {
  assert.equal(normalizeUnit('lb'), 'lb');
  assert.equal(normalizeUnit('kg'), 'kg');
  assert.equal(normalizeUnit('stone'), 'kg');
  assert.equal(normalizeUnit(null), 'kg');
});

test('toKg and fromKg round trip pounds', () => {
  assert.equal(toKg(100, 'kg'), 100);
  assert.ok(Math.abs(fromKg(10, 'lb') - 22.046226218) < 1e-6);
  assert.ok(Math.abs(toKg(fromKg(42.5, 'lb'), 'lb') - 42.5) < 1e-9);
});

test('kg values format to one decimal without trailing zero', () => {
  assert.equal(fmtKg(42.5), '42.5');
  assert.equal(fmtKg(100), '100');
  assert.equal(fmtKg(Number.NaN), '-');
});

test('fmtWeight keeps kg default and converts for lb', () => {
  assert.equal(fmtWeight(42.5, 'kg'), '42.5 kg');
  assert.equal(fmtWeight(100, 'kg'), '100 kg');
  assert.equal(fmtWeight(100, 'lb'), '220.5 lb');
  assert.equal(fmtWeightValue(20, 'lb'), '44.1');
});

test('roundForInput keeps stored kg stable at one decimal', () => {
  assert.equal(roundForInput(42.5, 'kg'), 42.5);
  assert.equal(roundForInput(100, 'lb'), 220.5);
  assert.equal(roundForInput(0, 'kg'), 0);
});
