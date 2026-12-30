import type { WeightUnit } from './format';

export const PLATES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
};

export type PlateResult = {
  hasInput: boolean;
  perSide: number[];
  tooLight: boolean;
  approximate: boolean;
  closest: number;
  shortBy: number;
};

export function calculatePlates(target: number, bar: number, unit: WeightUnit): PlateResult {
  const hasInput = Number.isFinite(target) && target > 0 && Number.isFinite(bar) && bar >= 0;
  if (!hasInput) {
    return { hasInput: false, perSide: [], tooLight: false, approximate: false, closest: 0, shortBy: 0 };
  }
  const tooLight = target < bar;
  const perSide: number[] = [];
  let left = Math.max(0, (target - bar) / 2);
  if (!tooLight) {
    for (const plate of PLATES[unit]) {
      while (left >= plate - 1e-9) {
        perSide.push(plate);
        left -= plate;
      }
    }
  }
  const shortBy = left * 2;
  const approximate = !tooLight && shortBy > 0.01;
  return {
    hasInput: true,
    perSide,
    tooLight,
    approximate,
    closest: target - shortBy,
    shortBy,
  };
}
