'use client';

import { useState } from 'react';
import type { WeightUnit } from '@/lib/format';

const PLATES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
};

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export function PlateCalculator({ unit }: { unit: WeightUnit }) {
  const barDefault = unit === 'lb' ? 45 : 20;
  const [target, setTarget] = useState('');
  const [bar, setBar] = useState(String(barDefault));
  const [open, setOpen] = useState(false);

  const targetNum = Number(target);
  const barNum = Number(bar);
  const hasInput = Number.isFinite(targetNum) && targetNum > 0 && Number.isFinite(barNum) && barNum >= 0;
  const perSide = hasInput ? Math.max(0, (targetNum - barNum) / 2) : 0;
  const plates: number[] = [];
  let left = perSide;
  if (hasInput) {
    for (const p of PLATES[unit]) {
      while (left >= p - 1e-9) {
        plates.push(p);
        left -= p;
      }
    }
  }
  const targetTooLight = hasInput && targetNum < barNum;
  const approximate = hasInput && left > 0.01 && !targetTooLight;

  return (
    <details
      className="plate-calc"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="plate-calc-summary">Plate calculator</summary>
      <div className="plate-calc-body">
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="field" style={{ minWidth: 130, flex: 1 }}>
            <label className="label" htmlFor="plate-target">Target weight ({unit})</label>
            <input
              id="plate-target"
              className="inp"
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={unit === 'kg' ? 'e.g. 100' : 'e.g. 225'}
            />
          </div>
          <div className="field" style={{ minWidth: 110 }}>
            <label className="label" htmlFor="plate-bar">Bar ({unit})</label>
            <input
              id="plate-bar"
              className="inp"
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              value={bar}
              onChange={(e) => setBar(e.target.value)}
            />
          </div>
        </div>
        {hasInput && (
          <div className="plate-calc-result" role="status">
            {targetTooLight ? (
              <span className="hint">Target is lighter than the bar.</span>
            ) : plates.length === 0 ? (
              <span className="hint">Use the bar only.</span>
            ) : (
              <>
                <span className="eyebrow">Per side</span>
                <div className="plate-chips">
                  {plates.map((p, i) => (
                    <span key={i} className="chip">{fmt(p)} {unit}</span>
                  ))}
                </div>
                {approximate && (
                  <span className="hint" style={{ marginTop: 6 }}>
                    Closest load: {fmt(targetNum - left * 2)} {unit} ({fmt(left * 2)} {unit} short).
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
