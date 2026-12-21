'use client';

import { discardWorkoutAction } from '@/lib/actions';

export function DiscardWorkoutButton({ sessionId }: { sessionId: string }) {
  return (
    <form
      action={discardWorkoutAction}
      onSubmit={(e) => {
        if (!window.confirm('Discard this workout and all sets logged in it?')) e.preventDefault();
      }}
    >
      <input type="hidden" name="sessionId" value={sessionId} />
      <button type="submit" className="btn btn-sm btn-ghost">Discard workout</button>
    </form>
  );
}
