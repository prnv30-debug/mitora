import type { Prescription, ProgressionDecision, SetLog } from './types';

export interface ExposureInput {
  prescription: Pick<Prescription, 'repMin' | 'repMax' | 'rirByWeek' | 'loadKg' | 'stepKg'>;
  week: number; // 1-based
  sets: Pick<SetLog, 'weightKg' | 'reps' | 'rir' | 'completed'>[];
  /** previous exposure sets for same prescription+week slot (for stall detection) */
  previousSets?: Pick<SetLog, 'weightKg' | 'reps' | 'rir' | 'completed'>[];
}

function isDeloadWeek(prescription: ExposureInput['prescription'], week: number): boolean {
  return week > prescription.rirByWeek.length;
}

function targetRir(prescription: ExposureInput['prescription'], week: number): number {
  const idx = Math.min(Math.max(week - 1, 0), prescription.rirByWeek.length - 1);
  return prescription.rirByWeek[idx] ?? 2;
}

function completedSets(sets: ExposureInput['sets']) {
  return sets.filter((s) => s.completed);
}

function hitTopRange(
  sets: ExposureInput['sets'],
  repMax: number,
  targetRir: number,
): boolean {
  const done = completedSets(sets);
  if (done.length === 0) return false;
  return done.every((s) => s.reps >= repMax && s.rir <= targetRir);
}

function hitFloor(
  sets: ExposureInput['sets'],
  repMin: number,
): boolean {
  const done = completedSets(sets);
  if (done.length === 0) return false;
  return done.every((s) => s.reps >= repMin);
}

function wasFailed(sets: ExposureInput['sets'] | undefined, repMin: number, targetRir: number): boolean {
  if (!sets || sets.length === 0) return false;
  const done = completedSets(sets);
  if (done.length === 0) return true;
  return done.some((s) => s.reps < repMin || s.rir >= targetRir + 2);
}

export function roundLoad(kg: number): number {
  // round to nearest 0.5
  return Math.round(kg * 2) / 2;
}

export function computeProgression(input: ExposureInput): ProgressionDecision {
  const { prescription, week, sets, previousSets } = input;
  const target = targetRir(prescription, week);
  const { repMin, repMax, loadKg, stepKg } = prescription;
  const nextRepTarget = `${repMin}-${repMax}`;

  if (isDeloadWeek(prescription, week)) {
    return {
      action: 'deload',
      nextLoadKg: roundLoad(loadKg * 0.95),
      nextRepTarget,
      reason: `Deload week: reduce load 5% to ${roundLoad(loadKg * 0.95)}kg, keep RIR easy (3-4).`,
    };
  }

  const done = completedSets(sets);
  if (done.length === 0) {
    return {
      action: 'hold',
      nextLoadKg: loadKg,
      nextRepTarget,
      reason: 'No completed sets logged — load held.',
    };
  }

  const top = hitTopRange(sets, repMax, target);
  const floor = hitFloor(sets, repMin);
  const failed = !floor || done.some((s) => s.rir >= target + 2);
  const prevFailed = wasFailed(previousSets, repMin, target);

  if (top) {
    const next = roundLoad(loadKg + stepKg);
    return {
      action: 'increase',
      nextLoadKg: next,
      nextRepTarget,
      reason: `+${stepKg}kg: all ${done.length} sets hit ${repMax} reps at RIR <= ${target} (week ${week} target RIR ${target}). Next ${next}kg.`,
    };
  }

  if (failed) {
    if (prevFailed) {
      const next = roundLoad(loadKg * 0.95);
      return {
        action: 'reduce',
        nextLoadKg: next,
        nextRepTarget,
        reason: `Stall (2 failed exposures): reduce load 5% to ${next}kg and rebuild. Consider rep-range/variant change.`,
      };
    }
    return {
      action: 'hold',
      nextLoadKg: loadKg,
      nextRepTarget,
      reason: `Missed target (reps below ${repMin} or RIR >= ${target + 2}): hold ${loadKg}kg, aim for ${repMin}-${repMax} @RIR ${target}.`,
    };
  }

  // In range, not at top
  const minReps = Math.min(...done.map((s) => s.reps));
  const maxReps = Math.max(...done.map((s) => s.reps));
  return {
    action: 'hold_reps',
    nextLoadKg: loadKg,
    nextRepTarget,
    reason: `In range (${minReps}-${maxReps} reps) @~RIR ${target}: keep ${loadKg}kg, add reps toward ${repMax}.`,
  };
}

export function epley1RM(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return weightKg;
  return roundLoad(weightKg * (1 + reps / 30));
}

export function setVolumeKg(weightKg: number, reps: number): number {
  return roundLoad(weightKg * reps);
}

export function isHardSet(rir: number): boolean {
  return rir <= 3;
}
