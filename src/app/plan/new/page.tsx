import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getWorkspacesForUser, getUserExercises } from '@/lib/queries';
import { ensureBuiltinExercises } from '@/lib/seed';
import { BuilderForm } from './builder-form';

export default async function NewMesocyclePage() {
  const user = await requireUser();
  await ensureBuiltinExercises();
  const workspaces = await getWorkspacesForUser(user.id);
  const ws = workspaces.find((w) => w.role === 'coach');
  if (!ws) {
    return (
      <AppShell active="/plan">
        <div className="topline">
          <span>Plan · New block</span>
          <span>No plan workspace</span>
        </div>
        <div className="empty" style={{ marginTop: 16 }}>
          <h2 className="empty-title">Plan workspace missing</h2>
          <p className="empty-sub" style={{ maxWidth: 460, margin: '0 auto 18px' }}>
            No plan workspace is attached to this account. Sign out and back in,
            or create a new account if this keeps happening.
          </p>
        </div>
      </AppShell>
    );
  }
  const exercises = await getUserExercises(user.id);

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
        unit={user.weightUnit}
        exercises={exercises.map((e) => ({ id: e.id, name: e.name, primary: e.primary }))}
      />
    </AppShell>
  );
}
