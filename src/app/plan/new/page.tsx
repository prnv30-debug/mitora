import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getWorkspacesForUser, getExercises } from '@/lib/queries';
import { ensureBuiltinExercises } from '@/lib/seed';
import { BuilderForm } from './builder-form';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';

export default async function NewMesocyclePage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  const user = await requireUser();
  await ensureBuiltinExercises();
  const { workspace: requestedWorkspace } = await searchParams;
  const workspaceId = Array.isArray(requestedWorkspace) ? requestedWorkspace[0] : requestedWorkspace;
  const workspaces = await getWorkspacesForUser(user.id);
  const coachWorkspaces = workspaces.filter((w) => w.role === 'coach');
  const ws = coachWorkspaces.find((w) => w.id === workspaceId) ?? coachWorkspaces[0];
  if (!ws) {
    return (
      <AppShell active="/plan">
        <div className="topline">
          <span>Plan · New block</span>
          <span>No coach workspace</span>
        </div>
        <div className="empty" style={{ marginTop: 16 }}>
          <h2 className="empty-title">Set up a workspace first</h2>
          <p className="empty-sub" style={{ maxWidth: 460, margin: '0 auto 18px' }}>
            Blocks belong to a workspace. Create your own or join one with an
            invite code, then come back to the builder.
          </p>
          <Link href="/coach" className="btn btn-primary">Go to coach</Link>
        </div>
      </AppShell>
    );
  }
  const exercises = await getExercises();

  return (
    <AppShell active="/plan">
      <div className="topline">
        <span>Plan · New block</span>
        <span>RIR 3 → 2 → 1 → deload</span>
      </div>

      <WorkspaceSwitcher workspaces={coachWorkspaces} currentId={ws.id} basePath="/plan/new" />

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
