'use client';

import { useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { addWorkoutExerciseAction } from '@/lib/actions';
import { muscleLabel } from '@/lib/format';

type PickerExercise = {
  id: string;
  name: string;
  primary: string[];
  secondary: string[];
  equipment: string;
};

const FILTERS = [
  'all', 'chest', 'back', 'quads', 'hamstrings', 'glutes', 'front_delts', 'side_delts',
  'rear_delts', 'biceps', 'triceps', 'calves', 'abs', 'forearms',
];

function AddButton({ added }: { added: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`btn btn-sm${added ? '' : ' btn-primary'}`}
      disabled={added || pending}
      aria-label={added ? 'Exercise added' : 'Add exercise'}
    >
      {added ? 'Added' : pending ? 'Adding…' : 'Add'}
    </button>
  );
}

export function ExercisePicker({
  sessionId,
  exercises,
  addedIds,
}: {
  sessionId: string;
  exercises: PickerExercise[];
  addedIds: string[];
}) {
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState('all');
  const added = useMemo(() => new Set(addedIds), [addedIds]);
  const availableMuscles = useMemo(() => {
    const muscles = new Set<string>();
    for (const ex of exercises) {
      for (const m of ex.primary) muscles.add(m);
      for (const m of ex.secondary) muscles.add(m);
    }
    return FILTERS.filter((f) => f === 'all' || muscles.has(f));
  }, [exercises]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exercises.filter((ex) => {
      if (muscle !== 'all' && !ex.primary.includes(muscle) && !ex.secondary.includes(muscle)) return false;
      if (!q) return true;
      return ex.name.toLowerCase().includes(q)
        || ex.equipment.toLowerCase().includes(q)
        || ex.primary.some((m) => muscleLabel(m).toLowerCase().includes(q))
        || ex.secondary.some((m) => muscleLabel(m).toLowerCase().includes(q));
    });
  }, [exercises, muscle, query]);

  return (
    <div className="picker">
      <div className="picker-head">
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="sr-only" htmlFor={`exercise-search-${sessionId}`}>Search exercises</label>
          <input
            id={`exercise-search-${sessionId}`}
            className="inp grow"
            style={{ minWidth: 200, flex: '1 1 220px' }}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the full exercise library…"
            autoComplete="off"
          />
          <span className="hint">{filtered.length} of {exercises.length} exercises</span>
        </div>
        <div className="picker-filters" role="group" aria-label="Filter by muscle">
          {availableMuscles.map((m) => (
            <button
              key={m}
              type="button"
              className="chip picker-filter"
              data-active={muscle === m}
              aria-pressed={muscle === m}
              onClick={() => setMuscle(m)}
            >
              {m === 'all' ? 'All' : muscleLabel(m)}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="picker-empty">
          No exercises match that search. Try another name or muscle group.
        </div>
      ) : (
        <div className="picker-list">
          {filtered.map((ex) => {
            const isAdded = added.has(ex.id);
            return (
              <div key={ex.id} className="picker-item" data-added={isAdded}>
                <div style={{ minWidth: 0 }}>
                  <div className="picker-item-name">{ex.name}</div>
                  <div className="picker-item-meta">
                    {ex.primary.map(muscleLabel).join(' / ')} · {ex.equipment}
                  </div>
                </div>
                <form action={addWorkoutExerciseAction}>
                  <input type="hidden" name="sessionId" value={sessionId} />
                  <input type="hidden" name="exerciseId" value={ex.id} />
                  <AddButton added={isAdded} />
                </form>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
