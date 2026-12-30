'use client';

import { useActionState, useMemo, useState } from 'react';
import {
  createMesocycleAction,
  updateMesocycleAction,
  type ActionState,
} from '@/lib/actions';
import { muscleLabel, type WeightUnit } from '@/lib/format';

type Ex = { id: string; name: string; primary: string[] };
export type BuilderRx = { exerciseId: string; sets: number; repMin: number; repMax: number; loadKg: number; stepKg: number; restSec: number };
export type BuilderDay = { name: string; rxs: BuilderRx[] };
type Day = BuilderDay;

export type BuilderInitial = { name: string; weeks: number; days: BuilderDay[] };

const DEFAULT_RX = (exerciseId: string, unit: WeightUnit): BuilderRx => ({
  exerciseId, sets: 3, repMin: 6, repMax: 10,
  loadKg: unit === 'lb' ? 95 : 40, stepKg: unit === 'lb' ? 5 : 2.5, restSec: 150,
});

type TemplateKind = 'ppl' | 'upper_lower' | 'full';

const TEMPLATE_DAYS: Record<TemplateKind, Array<{ name: string; lifts: string[] }>> = {
  ppl: [
    { name: 'Push', lifts: ['Barbell Bench Press', 'Overhead Press', 'Triceps Pushdown'] },
    { name: 'Pull', lifts: ['Pull-Up', 'Barbell Row', 'Lat Pulldown', 'Dumbbell Curl'] },
    { name: 'Legs', lifts: ['Barbell Back Squat', 'Romanian Deadlift', 'Leg Press', 'Standing Calf Raise'] },
  ],
  upper_lower: [
    { name: 'Upper', lifts: ['Barbell Bench Press', 'Barbell Row', 'Overhead Press', 'Lat Pulldown'] },
    { name: 'Lower', lifts: ['Barbell Back Squat', 'Romanian Deadlift', 'Leg Press', 'Standing Calf Raise'] },
  ],
  full: [
    { name: 'Full body A', lifts: ['Barbell Back Squat', 'Barbell Bench Press', 'Barbell Row'] },
    { name: 'Full body B', lifts: ['Romanian Deadlift', 'Overhead Press', 'Lat Pulldown'] },
    { name: 'Full body C', lifts: ['Leg Press', 'Incline Dumbbell Press', 'Seated Cable Row'] },
  ],
};

const SCALE = 30;

function num(v: string, fallback: number, min: number, max: number) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function rirPreview(weeks: number): number[] {
  const training = Math.max(1, weeks - 1);
  return Array.from({ length: training }, (_, i) => {
    const pos = i / Math.max(training - 1, 1);
    if (pos < 0.34) return 3;
    if (pos < 0.67) return 2;
    return 1;
  });
}

export function BuilderForm({
  workspaceId,
  exercises,
  mode = 'create',
  mesocycleId,
  initial,
  unit,
}: {
  workspaceId: string;
  exercises: Ex[];
  mode?: 'create' | 'edit';
  mesocycleId?: string;
  initial?: BuilderInitial;
  unit: WeightUnit;
}) {
  const maxLoad = unit === 'lb' ? 2205 : 1000;
  const maxStep = unit === 'lb' ? 220 : 100;
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    mode === 'edit' ? updateMesocycleAction : createMesocycleAction,
    {},
  );
  const [name, setName] = useState(initial?.name ?? 'Hypertrophy Block');
  const [weeks, setWeeks] = useState(initial?.weeks ?? 5);
  const first = exercises[0]?.id ?? '';
  const bench = exercises.find((e) => e.name === 'Barbell Bench Press')?.id ?? first;
  const row = exercises.find((e) => e.name === 'Barbell Row')?.id ?? first;
  const squat = exercises.find((e) => e.name === 'Barbell Back Squat')?.id ?? first;
  const [days, setDays] = useState<Day[]>(() => (initial?.days.length
    ? initial.days
    : [
      { name: 'Push', rxs: [DEFAULT_RX(bench, unit)] },
      { name: 'Pull', rxs: [DEFAULT_RX(row, unit)] },
      { name: 'Legs', rxs: [DEFAULT_RX(squat, unit)] },
    ]));

  const byId = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  function updateDay(i: number, patch: Partial<Day>) {
    setDays((d) => d.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  }
  function applyTemplate(kind: TemplateKind) {
    setDays(TEMPLATE_DAYS[kind].map((day) => ({
      name: day.name,
      rxs: day.lifts.map((lift) => DEFAULT_RX(exercises.find((e) => e.name === lift)?.id ?? first, unit)),
    })));
  }
  function addDay() {
    setDays((d) => [...d, { name: `Day ${d.length + 1}`, rxs: [DEFAULT_RX(first, unit)] }]);
  }
  function removeDay(i: number) {
    setDays((d) => d.filter((_, idx) => idx !== i));
  }
  function addRx(dayI: number) {
    setDays((d) => d.map((day, idx) => (idx === dayI ? { ...day, rxs: [...day.rxs, DEFAULT_RX(first, unit)] } : day)));
  }
  function removeRx(dayI: number, rxI: number) {
    setDays((d) => d.map((day, idx) => (idx === dayI ? { ...day, rxs: day.rxs.filter((_, j) => j !== rxI) } : day)));
  }
  function updateRx(dayI: number, rxI: number, patch: Partial<BuilderRx>) {
    setDays((d) => d.map((day, idx) => (idx === dayI
      ? { ...day, rxs: day.rxs.map((r, j) => (j === rxI ? { ...r, ...patch } : r)) }
      : day)));
  }

  const totalSets = days.reduce((n, d) => n + d.rxs.reduce((m, r) => m + r.sets, 0), 0);
  const curve = rirPreview(weeks);
  const muscleVolume = useMemo(() => {
    const map = new Map<string, number>();
    for (const day of days) {
      for (const rx of day.rxs) {
        const ex = byId.get(rx.exerciseId);
        if (!ex) continue;
        for (const m of ex.primary) map.set(m, (map.get(m) ?? 0) + rx.sets);
      }
    }
    return [...map.entries()]
      .map(([muscle, sets]) => ({ muscle, sets }))
      .sort((a, b) => b.sets - a.sets)
      .slice(0, 8);
  }, [days, byId]);

  return (
    <form action={formAction}>
      {state.error && <div className="banner-error" role="alert" style={{ marginBottom: 18 }}>{state.error}</div>}
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="weightUnit" value={unit} />
      {mode === 'edit' && <input type="hidden" name="mesocycleId" value={mesocycleId ?? ''} />}
      {days.map((day, i) => <input key={`dn-${i}`} type="hidden" name="dayName" value={day.name} />)}
      {days.map((day, i) => <input key={`dp-${i}`} type="hidden" name="dayPayload" value={JSON.stringify(day.rxs)} />)}

      <div className="split">
        <div className="stack-lg">
          <section aria-labelledby="block-title">
            <div className="sec-head">
              <h2 id="block-title" className="sec-title">Block details</h2>
              <span className="sec-meta">Name · length</span>
            </div>
            <div className="panel" style={{ marginTop: 16 }}>
              <div className="panel-body stack">
                <div className="form-row">
                  <div className="field">
                    <label className="label" htmlFor="name">Block name</label>
                    <input id="name" name="name" className="inp" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="weeks">Weeks — including deload</label>
                    <input
                      id="weeks" name="weeks" className="inp inp-num" type="number" min={3} max={8}
                      value={weeks}
                      onChange={(e) => setWeeks(num(e.target.value, 5, 3, 8))}
                      required
                    />
                    <span className="hint">RIR auto-plans 3 → 2 → 1; the final week is a deload</span>
                  </div>
                </div>
                <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {curve.map((rir, i) => (
                    <span key={i} className="chip">W{String(i + 1).padStart(2, '0')} · RIR {rir}</span>
                  ))}
                  <span className="chip chip-warn">W{String(weeks).padStart(2, '0')} · DL</span>
                </div>
              </div>
            </div>
          </section>

          <section aria-labelledby="days-title">
            <div className="sec-head">
              <h2 id="days-title" className="sec-title">Training days</h2>
              <span className="sec-meta">{days.length} days · {totalSets} sets / week</span>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
              <span className="eyebrow" style={{ marginRight: 4, alignSelf: 'center' }}>Templates</span>
              <button type="button" className="btn btn-sm" onClick={() => applyTemplate('ppl')}>Push / Pull / Legs</button>
              <button type="button" className="btn btn-sm" onClick={() => applyTemplate('upper_lower')}>Upper / Lower</button>
              <button type="button" className="btn btn-sm" onClick={() => applyTemplate('full')}>Full body</button>
            </div>
            <div className="stack" style={{ marginTop: 16 }}>
              {days.map((day, di) => (
                <div key={di} className="builder-day">
                  <div className="builder-day-head">
                    <div className="row grow">
                      <span className="mono dim" style={{ fontSize: 10, whiteSpace: 'nowrap' }}>DAY {String(di + 1).padStart(2, '0')}</span>
                      <input
                        className="inp"
                        style={{ maxWidth: 260, height: 34 }}
                        value={day.name}
                        onChange={(e) => updateDay(di, { name: e.target.value })}
                        aria-label={`Name of training day ${di + 1}`}
                        required
                        maxLength={40}
                      />
                    </div>
                    <div className="row" style={{ gap: 8 }}>
                      <button type="button" className="btn btn-sm" onClick={() => addRx(di)}>+ Lift</button>
                      {days.length > 1 && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeDay(di)}>Remove day</button>
                      )}
                    </div>
                  </div>

                  <div className="tbl-wrap">
                    <table className="rx-table">
                      <thead>
                        <tr>
                          <th style={{ minWidth: 180 }}>Exercise</th>
                          <th className="rx-num">Sets</th>
                          <th className="rx-num">Rep min</th>
                          <th className="rx-num">Rep max</th>
                          <th className="rx-num">Load {unit}</th>
                          <th className="rx-num">Step {unit}</th>
                          <th className="rx-rest">Rest s</th>
                          <th className="rx-del"><span className="sr-only">Remove</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {day.rxs.map((rx, ri) => (
                          <tr key={ri}>
                            <td>
                              <select
                                className="select"
                                value={rx.exerciseId}
                                onChange={(e) => updateRx(di, ri, { exerciseId: e.target.value })}
                                aria-label={`Exercise ${ri + 1} for ${day.name}`}
                              >
                                {exercises.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                              </select>
                            </td>
                            <td>
                              <input className="inp inp-num" type="number" min={1} max={10} value={rx.sets}
                                onChange={(e) => updateRx(di, ri, { sets: num(e.target.value, rx.sets, 1, 10) })}
                                aria-label="Sets" />
                            </td>
                            <td>
                              <input className="inp inp-num" type="number" min={1} max={50} value={rx.repMin}
                                onChange={(e) => updateRx(di, ri, { repMin: num(e.target.value, rx.repMin, 1, 50) })}
                                aria-label="Repetition minimum" />
                            </td>
                            <td>
                              <input className="inp inp-num" type="number" min={1} max={50} value={rx.repMax}
                                onChange={(e) => updateRx(di, ri, { repMax: num(e.target.value, rx.repMax, 1, 50) })}
                                aria-label="Repetition maximum" />
                            </td>
                            <td>
                              <input className="inp inp-num" type="number" min={0} max={maxLoad} step={0.5} value={rx.loadKg}
                                onChange={(e) => updateRx(di, ri, { loadKg: num(e.target.value, rx.loadKg, 0, maxLoad) })}
                                aria-label={`Starting load in ${unit === 'kg' ? 'kilograms' : 'pounds'}`} />
                            </td>
                            <td>
                              <input className="inp inp-num" type="number" min={0} max={maxStep} step={0.5} value={rx.stepKg}
                                onChange={(e) => updateRx(di, ri, { stepKg: num(e.target.value, rx.stepKg, 0, maxStep) })}
                                aria-label={`Load step in ${unit === 'kg' ? 'kilograms' : 'pounds'}`} />
                            </td>
                            <td className="rx-rest">
                              <input className="inp inp-num" type="number" min={30} max={600} step={15} value={rx.restSec}
                                onChange={(e) => updateRx(di, ri, { restSec: num(e.target.value, rx.restSec, 30, 600) })}
                                aria-label="Rest in seconds" />
                            </td>
                            <td className="rx-del">
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 28, height: 28 }}
                                aria-label={`Remove ${byId.get(rx.exerciseId)?.name ?? 'exercise'}`}
                                onClick={() => removeRx(di, ri)}
                                disabled={day.rxs.length === 1}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                  <path d="M3 6h18M8 6V4h8v2m-9 0 1 14h10l1-14" />
                                </svg>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
              <button type="button" className="btn" onClick={addDay} style={{ alignSelf: 'flex-start' }}>
                + Add training day
              </button>
            </div>
          </section>
        </div>

        <aside className="rx-summary">
          <div className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Summary</h2>
              <span className="panel-sub">Live</span>
            </div>
            <div className="panel-body stack">
              <div className="readout" style={{ gridTemplateColumns: '1fr 1fr', border: 0 }}>
                <div className="readout-cell" style={{ padding: '0 0 10px' }}>
                  <div className="readout-k">Days / week</div>
                  <div className="readout-v" style={{ fontSize: 30 }}>{String(days.length).padStart(2, '0')}</div>
                </div>
                <div className="readout-cell" style={{ padding: '0 0 10px', borderLeft: 0 }}>
                  <div className="readout-k">Sets / week</div>
                  <div className="readout-v" style={{ fontSize: 30 }}>{String(totalSets).padStart(2, '0')}</div>
                </div>
                <div className="readout-cell" style={{ padding: '10px 0 0', borderTop: '1px solid var(--line)' }}>
                  <div className="readout-k">Block length</div>
                  <div className="readout-v" style={{ fontSize: 30 }}>{String(weeks).padStart(2, '0')}<small>wk</small></div>
                </div>
                <div className="readout-cell" style={{ padding: '10px 0 0', borderLeft: 0, borderTop: '1px solid var(--line)' }}>
                  <div className="readout-k">Exposures</div>
                  <div className="readout-v" style={{ fontSize: 30 }}>{String(totalSets * weeks).padStart(3, '0')}</div>
                </div>
              </div>

              <div>
                <div className="eyebrow" style={{ marginBottom: 10 }}>Weekly volume · primary sets</div>
                {muscleVolume.length === 0 ? (
                  <p className="hint">Add lifts to preview volume.</p>
                ) : (
                  <div className="volume-mini">
                    {muscleVolume.map((v) => (
                      <div key={v.muscle} className="volume-mini-row">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{muscleLabel(v.muscle)}</span>
                        <div className="volume-mini-track">
                          <div
                            className="volume-mini-fill"
                            data-zone={v.sets > 22 ? 'high' : v.sets >= 8 ? 'in' : undefined}
                            style={{ width: `${Math.min(100, (v.sets / SCALE) * 100)}%` }}
                          />
                        </div>
                        <span className="tnum">{v.sets}</span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="hint" style={{ marginTop: 10 }}>MEV 8 · MAV 16 · MRV 22</p>
              </div>

              <button type="submit" className="btn btn-primary btn-block" disabled={pending}>
                {mode === 'edit'
                  ? pending ? 'Saving block…' : 'Save changes'
                  : pending ? 'Writing block…' : 'Create mesocycle'}
              </button>
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}
