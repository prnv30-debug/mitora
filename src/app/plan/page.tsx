import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getWorkspacesForUser, getMesocycles, getAssignmentsForWorkspace } from '@/lib/queries';
import { getDaySlots } from '@/lib/program';
import { ensureBuiltinExercises } from '@/lib/seed';
import { fmtDate } from '@/lib/format';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  const user = await requireUser();
  await ensureBuiltinExercises();
  const { workspace: requestedWorkspace } = await searchParams;
  const workspaceId = Array.isArray(requestedWorkspace) ? requestedWorkspace[0] : requestedWorkspace;
  const workspaces = await getWorkspacesForUser(user.id);
  const ws = workspaces.find((w) => w.id === workspaceId) ?? workspaces[0];
  if (!ws) {
    return (
      <AppShell active="/plan">
        <div className="topline"><span>Plan</span><span>No workspace</span></div>
        <div className="page-head">
          <div>
            <p className="eyebrow">Plan</p>
            <h1 className="page-title">Start a <span className="accent">workspace.</span></h1>
            <p className="page-sub">A workspace holds your blocks and the athletes running them.</p>
          </div>
          <Link href="/coach" className="btn btn-primary">Go to coach</Link>
        </div>
      </AppShell>
    );
  }

  const mesocycles = await getMesocycles(ws.id);
  const assignments = await getAssignmentsForWorkspace(ws.id);
  const active = assignments.filter((a) => a.active);
  const slotLists = await Promise.all(mesocycles.map((m) => getDaySlots(m.id)));
  const slotsByMeso = new Map(mesocycles.map((m, i) => [m.id, slotLists[i]]));
  const daysTotal = slotLists.reduce((n, d) => n + d.length, 0);

  return (
    <AppShell active="/plan">
      <div className="topline">
        <span>Plan · {ws.name}</span>
        <span>{mesocycles.length} blocks · {active.length} running</span>
      </div>

      <WorkspaceSwitcher workspaces={workspaces} currentId={ws.id} basePath="/plan" />

      <div className="page-head">
        <div>
          <p className="eyebrow">Block library</p>
          <h1 className="page-title">The <span className="accent">plan.</span></h1>
          <p className="page-sub">
            Written blocks with weekly RIR targets. Assign a block to any member
            of the workspace — one active block per athlete, always.
          </p>
        </div>
        <Link href={`/plan/new?workspace=${encodeURIComponent(ws.id)}`} className="btn btn-primary btn-lg">New mesocycle</Link>
      </div>

      <div className="readout">
        <div className="readout-cell">
          <div className="readout-k">Blocks</div>
          <div className="readout-v">{String(mesocycles.length).padStart(2, '0')}</div>
          <div className="readout-sub">In this workspace</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Training days</div>
          <div className="readout-v">{String(daysTotal).padStart(2, '0')}</div>
          <div className="readout-sub">Across all blocks</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Assignments</div>
          <div className="readout-v">{String(assignments.length).padStart(2, '0')}</div>
          <div className="readout-sub">All time</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Active now</div>
          <div className="readout-v">{String(active.length).padStart(2, '0')}</div>
          <div className="readout-sub">Athletes running</div>
        </div>
      </div>

      <section className="sec" aria-labelledby="library-title">
        <div className="sec-head">
          <h2 id="library-title" className="sec-title">Block library</h2>
          <span className="sec-meta">Weeks · days · assigned</span>
        </div>
        {mesocycles.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <h2 className="empty-title">Build the first block</h2>
            <p className="empty-sub" style={{ maxWidth: 440, margin: '0 auto 18px' }}>
              Choose weeks, training days, exercises, sets, rep ranges and loads.
              RIR targets scale automatically and the deload is written in.
            </p>
            <Link href={`/plan/new?workspace=${encodeURIComponent(ws.id)}`} className="btn btn-primary">New mesocycle</Link>
          </div>
        ) : (
          <div className="panel" style={{ marginTop: 16 }}>
            {mesocycles.map((m) => {
              const days = slotsByMeso.get(m.id) ?? [];
              return (
                <Link key={m.id} href={`/plan/${m.id}`} className="block-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="block-name">{m.name}</div>
                    <div className="block-meta">
                      {days.map((d) => d.dayName).join(' / ') || 'No days'}
                    </div>
                  </div>
                  <div className="block-stat"><span>Length</span>{m.weeks} wk</div>
                  <div className="block-stat"><span>Days</span>{days.length}/wk</div>
                  <div className="block-stat"><span>Assigned</span>{m.assignment_count}</div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="assignments-title">
        <div className="sec-head">
          <h2 id="assignments-title" className="sec-title">Assignments</h2>
          <span className="sec-meta">{assignments.length} total</span>
        </div>
        {assignments.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">Nothing assigned yet. Open a block and assign it to an athlete.</p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Athlete</th>
                  <th>Block</th>
                  <th>Start</th>
                  <th className="num">Status</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <div className="cell-title">{a.athlete_name}</div>
                      {ws.role === 'coach' && <div className="cell-sub">{a.athlete_email}</div>}
                    </td>
                    <td>
                      <Link href={`/plan/${a.mesocycle_id}`} className="link">{a.mesocycle_name}</Link>
                    </td>
                    <td className="mono">{fmtDate(a.start_date)}</td>
                    <td className="num">
                      {a.active ? <span className="chip chip-volt">Active</span> : <span className="chip">Retired</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
