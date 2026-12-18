import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeProgression, epley1RM, setVolumeKg, isHardSet, roundLoad } from './progression.ts';
import type { Prescription } from './types.ts';

const base: Pick<Prescription, 'repMin' | 'repMax' | 'rirByWeek' | 'loadKg' | 'stepKg'> = {
  repMin: 6,
  repMax: 10,
  rirByWeek: [3, 2, 1],
  loadKg: 100,
  stepKg: 5,
};

const set = (reps: number, rir: number, weightKg = 100, completed = true) => ({ weightKg, reps, rir, completed });

test('deload week when beyond RIR plan', () => {
  const d = computeProgression({ prescription: base, week: 4, sets: [set(10, 1)] });
  assert.equal(d.action, 'deload');
  assert.equal(d.nextLoadKg, 95);
});

test('no completed sets holds load', () => {
  const d = computeProgression({ prescription: base, week: 2, sets: [set(8, 2, 100, false)] });
  assert.equal(d.action, 'hold');
  assert.equal(d.nextLoadKg, 100);
});

test('all sets at rep max and target RIR increases load by step', () => {
  const d = computeProgression({ prescription: base, week: 2, sets: [set(10, 2), set(10, 1), set(10, 2)] });
  assert.equal(d.action, 'increase');
  assert.equal(d.nextLoadKg, 105);
});

test('in-range exposure holds load and recommends reps', () => {
  const d = computeProgression({ prescription: base, week: 2, sets: [set(8, 2), set(7, 2)] });
  assert.equal(d.action, 'hold_reps');
  assert.equal(d.nextLoadKg, 100);
});

test('single failed exposure holds, second consecutive failure reduces 5%', () => {
  const first = computeProgression({ prescription: base, week: 2, sets: [set(5, 4)] });
  assert.equal(first.action, 'hold');
  const second = computeProgression({ prescription: base, week: 2, sets: [set(5, 4)], previousSets: [set(5, 4)] });
  assert.equal(second.action, 'reduce');
  assert.equal(second.nextLoadKg, 95);
});

test('epley1RM uses reps and rounds to 0.5kg', () => {
  assert.equal(epley1RM(100, 1), 100);
  assert.equal(epley1RM(100, 10), 133.5);
  assert.equal(epley1RM(0, 10), 0);
});

test('volume, hard-set and rounding helpers', () => {
  assert.equal(setVolumeKg(102.5, 8), 820);
  assert.equal(isHardSet(3), true);
  assert.equal(isHardSet(4), false);
  assert.equal(roundLoad(101.24), 101);
  assert.equal(roundLoad(101.26), 101.5);
});
