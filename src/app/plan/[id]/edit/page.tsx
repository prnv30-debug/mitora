import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import {
  getDays,
  getUserExercises,
  getMesocycle,
  getMesocycleUsage,
  getPrescriptionsForMeso,
  getWorkspacesForUser,
} from '@/lib/queries';
import { ensureBuiltinExercises } from '@/lib/seed';
import { roundForInput } from '@/lib/format';
import { BuilderForm, type BuilderDay, type BuilderRx } from '../../new/builder-form';
import { RenameBlockForm } from './rename-form';

export default async function EditMesocyclePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  await ensureBuiltinExercises();
  const meso = await getMesocycle(id);
  if (!meso) notFound();
  const workspaces = await getWorkspacesForUser(user.id);
  const ws = workspaces.find((w) => w.id === String(meso.workspace_id));
  if (!ws || ws.role !== 'coach') notFound();

  const [days, rxs, usage, exercises] = await Promise.all([
    getDays(id),
    getPrescriptionsForMeso(id),
    getMesocycleUsage(id),
    getUserExercises(user.id),
  ]);
  const unit = user.weightUnit;
  const locked = usage.assignments > 0 || usage.sessions > 0;
  const byDay = new Map<string, BuilderRx[]>();
  for (const rx of rxs) {
    const list = byDay.get(rx.day_id) ?? [];
    list.push({
      exerciseId: rx.exercise_id,
      sets: Number(rx.sets),
      repMin: Number(rx.rep_min),
      repMax: Number(rx.rep_max),
      loadKg: roundForInput(Number(rx.load_kg), unit),
      stepKg: roundForInput(Number(rx.step_kg), unit),
      restSec: Number(rx.rest_sec),
    });
    byDay.set(rx.day_id, list);
  }
  const initialDays: BuilderDay[] = days.map((d) => ({ name: d.name, rxs: byDay.get(d.id) ?? [] }));

  return (
    <AppShell active="/plan">
      <div className="topline">
        <Link href={`/plan/${id}`}>← Back to block</Link>
        <span>{String(meso.name)} · Edit</span>
        <span>{locked ? 'Locked' : 'Editable'}</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">Mesocycle · {ws.name}</p>
          <h1 className="page-title">{locked ? 'Rename' : 'Edit'} <span className="accent">block.</span></h1>
          <p className="page-sub">
            {locked
              ? 'This block is in use, so its program structure cannot be changed without breaking assignments or session history.'
              : 'No athletes are assigned and no sessions exist, so you can safely change the program in place.'}
          </p>
        </div>
      </div>

      {locked ? (
        <section className="sec" aria-labelledby="locked-title">
          <div className="sec-head">
            <h2 id="locked-title" className="sec-title">Program locked</h2>
            <span className="sec-meta">
              {usage.assignments} assignment{usage.assignments === 1 ? '' : 's'} · {usage.sessions} session{usage.sessions === 1 ? '' : 's'}
            </span>
          </div>
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-head">
              <h2 className="panel-title">Rename block</h2>
              <span className="panel-sub">Structure preserved</span>
            </div>
            <div className="panel-body stack">
              <p className="hint">
                You can still rename this block for future assignments. To change its days or
                exercises, duplicate it from the block page and edit the copy.
              </p>
              <RenameBlockForm blockId={id} initialName={String(meso.name)} />
            </div>
          </div>
        </section>
      ) : (
        <BuilderForm
          workspaceId={ws.id}
          unit={unit}
          exercises={exercises.map((e) => ({ id: e.id, name: e.name, primary: e.primary }))}
          mode="edit"
          mesocycleId={id}
          initial={{ name: String(meso.name), weeks: Number(meso.weeks), days: initialDays }}
        />
      )}
    </AppShell>
  );
}
