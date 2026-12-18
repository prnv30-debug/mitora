import { redirect } from 'next/navigation';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getWorkspacesForUser, getExercises } from '@/lib/queries';
import { ensureBuiltinExercises } from '@/lib/seed';
import { BuilderForm } from './builder-form';

export default async function NewMesocyclePage() {
  const user = await requireUser();
  await ensureBuiltinExercises();
  const workspaces = await getWorkspacesForUser(user.id);
  const ws = workspaces[0];
  if (!ws) redirect('/today');
  const exercises = await getExercises();

  return (
    <AppShell active="/plan">
      <div className="topline">
        <span>Plan · New block</span>
        <span>RIR 3 → 2 → 1 → deload</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">Mesocycle builder</p>
          <h1 className="page-title">Write a <span className="accent">block.</span></h1>
          <p className="page-sub">
            Weeks set the RIR curve; days hold the movements. Prescriptions are
            sets, rep range, starting load, step size and rest. The final week is
            always a deload.
          </p>
        </div>
      </div>

      <BuilderForm
        workspaceId={ws.id}
        exercises={exercises.map((e) => ({ id: e.id, name: e.name, primary: e.primary }))}
      />
    </AppShell>
  );
}
