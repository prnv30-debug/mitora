'use client';

import { useActionState } from 'react';
import { saveExerciseNoteAction, type ActionState } from '@/lib/actions';

export function ExerciseNote({ exerciseId, note }: { exerciseId: string; note: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(saveExerciseNoteAction, {});
  const hasNote = note.trim().length > 0;

  return (
    <details className="ex-note-edit">
      <summary>{hasNote ? 'Note · edit' : '+ Add note'}</summary>
      {hasNote && !state.ok && <p className="ex-note-text">{note}</p>}
      <form action={formAction} className="ex-note-form">
        <input type="hidden" name="exerciseId" value={exerciseId} />
        <label className="sr-only" htmlFor={`note-${exerciseId}`}>Exercise note</label>
        <textarea
          id={`note-${exerciseId}`}
          name="note"
          className="inp"
          rows={2}
          maxLength={500}
          defaultValue={note}
          placeholder="Cues, setup, or how it felt"
        />
        <div className="row" style={{ alignItems: 'center', gap: 10, marginTop: 8 }}>
          <button type="submit" className="btn btn-sm" disabled={pending}>
            {pending ? 'Saving…' : 'Save note'}
          </button>
          {state.message && <span className="hint" role="status">{state.message}</span>}
          {state.error && <span className="hint" role="alert" style={{ color: 'var(--danger)' }}>{state.error}</span>}
        </div>
      </form>
    </details>
  );
}
