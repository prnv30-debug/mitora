import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import {
  getAthleteAdherence,
  getAssignmentsForWorkspace,
  getDays,
  getMesocycles,
  getSessionsForAssignment,
  getSharedCoachWorkspace,
  getWorkspaceMembers,
  getWorkspaceSessionsForAthlete,
  getWorkspacesForUser,
} from '@/lib/queries';
import { getWeekNumber } from '@/lib/program';
import { fmtDate, initials } from '@/lib/format';
import { todayDate } from '@/lib/db';
import { AthleteAssignForm } from './assign-form';

const statusLabel: Record<string, string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  done: 'Done',
  skipped: 'Skipped',
};

function statusClass(status: string): string {
  if (status === 'done') return 'chip chip-done';
  if (status === 'in_progress') return 'chip chip-volt';
  if (status === 'skipped') return 'chip chip-warn';
  return 'chip';
}

export default async function CoachAthletePage({
  params,
  searchParams,
}: {
  params: Promise<{ athleteId: string }>;
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  const user = await requireUser();
  const { athleteId } = await params;
  const { workspace: requestedWorkspace } = await searchParams;
  const workspaceId = Array.isArray(requestedWorkspace) ? requestedWorkspace[0] : requestedWorkspace;
  const ws = await getSharedCoachWorkspace(user.id, athleteId, workspaceId);
  if (!ws) notFound();

  const [workspaces, blocks, members, athleteAssignments, adherence7, adherence28, adherenceAll, recentSessions] =
    await Promise.all([
      getWorkspacesForUser(user.id),
      getMesocycles(ws.id),
      getWorkspaceMembers(ws.id),
      getAssignmentsForWorkspace(ws.id).then((rows) => rows.filter((a) => a.athlete_id === athleteId)),
      getAthleteAdherence(athleteId, 7),
      getAthleteAdherence(athleteId, 28),
      getAthleteAdherence(athleteId, 3650),
      getWorkspaceSessionsForAthlete(athleteId, ws.id, 8),
    ]);
  const member = members.find((m) => m.id === athleteId);
  if (!member) notFound();

  const activeAssignment = athleteAssignments.find((a) => a.active);
  let activeProgress: {
    week: number; totalWeeks: number; isUpcoming: boolean; isComplete: boolean;
    doneThisWeek: number; trainingDays: number; doneTotal: number;
  } | null = null;
  if (activeAssignment) {
    const today = todayDate();
    const week = getWeekNumber(activeAssignment.start_date, today, activeAssignment.weeks);
    const [days, sessions] = await Promise.all([
      getDays(activeAssignment.mesocycle_id),
      getSessionsForAssignment(activeAssignment.id),
    ]);
    const isUpcoming = today < activeAssignment.start_date;
    const isComplete = week > activeAssignment.weeks;
    const clampedWeek = Math.min(week, activeAssignment.weeks);
    activeProgress = {
      week: clampedWeek,
      totalWeeks: Number(activeAssignment.weeks),
      isUpcoming,
      isComplete,
      doneThisWeek: sessions.filter((s) => s.status === 'done' && s.week === clampedWeek).length,
      trainingDays: days.length,
      doneTotal: sessions.filter((s) => s.status === 'done').length,
    };
  }

  const rosterWorkspace = workspaces.find((w) => w.id === ws.id);
  const backHref = `/coach?workspace=${encodeURIComponent(ws.id)}`;

  return (
    <AppShell active="/coach">
      <div className="topline">
        <Link href={backHref}>← Roster</Link>
        <span>{rosterWorkspace?.name ?? ws.name} · Athlete</span>
        <span>{member.role === 'coach' ? 'Coach' : 'Athlete'}</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">Athlete · {rosterWorkspace?.name ?? ws.name}</p>
          <h1 className="page-title">
            <span className="row" style={{ gap: 14 }}>
              <span className="avatar" aria-hidden="true">{initials(member.name)}</span>
              {member.name}
            </span>
          </h1>
          <p className="page-sub">
            {member.email} · Joined {fmtDate(String(member.joined_at).slice(0, 10))}
          </p>
        </div>
        <Link href={backHref} className="btn">Back to roster</Link>
      </div>

      <div className="readout">
        <div className="readout-cell">
          <div className="readout-k">Sessions · 7 days</div>
          <div className="readout-v">{String(adherence7.thisWeek).padStart(2, '0')}</div>
          <div className="readout-sub">Completed</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Sessions · 28 days</div>
          <div className="readout-v">{String(adherence28.doneCount).padStart(2, '0')}</div>
          <div className="readout-sub">Completed</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Total done</div>
          <div className="readout-v">{String(adherenceAll.doneCount).padStart(2, '0')}</div>
          <div className="readout-sub">All time</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Last session</div>
          <div className="readout-v" style={{ fontSize: 24, paddingTop: 6 }}>
            {adherenceAll.lastDate ? fmtDate(adherenceAll.lastDate) : '—'}
          </div>
          <div className="readout-sub">Completed</div>
        </div>
      </div>

      <section className="sec" aria-labelledby="active-block-title">
        <div className="sec-head">
          <h2 id="active-block-title" className="sec-title">Current block</h2>
          <span className="sec-meta">One active assignment per athlete</span>
        </div>
        {activeAssignment && activeProgress ? (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-head">
              <h2 className="panel-title">{activeAssignment.mesocycle_name}</h2>
              <span className="panel-sub">
                {activeProgress.isUpcoming
                  ? `Starts ${fmtDate(activeAssignment.start_date)}`
                  : activeProgress.isComplete
                    ? 'Block complete'
                    : `Week ${activeProgress.week} of ${activeProgress.totalWeeks}`}
              </span>
            </div>
            <div className="panel-body">
              <div className="row" style={{ flexWrap: 'wrap', gap: 22 }}>
                <div>
                  <div className="eyebrow">Started</div>
                  <div className="mono" style={{ marginTop: 6 }}>{fmtDate(activeAssignment.start_date)}</div>
                </div>
                <div>
                  <div className="eyebrow">Sessions this week</div>
                  <div className="mono" style={{ marginTop: 6 }}>
                    {activeProgress.doneThisWeek} / {activeProgress.trainingDays} training days
                  </div>
                </div>
                <div>
                  <div className="eyebrow">Block sessions done</div>
                  <div className="mono" style={{ marginTop: 6 }}>
                    {activeProgress.doneTotal} / {activeProgress.trainingDays * activeProgress.totalWeeks}
                  </div>
                </div>
                <div>
                  <div className="eyebrow">Block</div>
                  <div style={{ marginTop: 6 }}>
                    <Link href={`/plan/${activeAssignment.mesocycle_id}`} className="link">
                      View program →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No active block in this workspace. Assign one from a block in Plan.</p>
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="assign-block-title">
        <div className="sec-head">
          <h2 id="assign-block-title" className="sec-title">Assign a block</h2>
          <span className="sec-meta">One active block</span>
        </div>
        {blocks.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">
              No blocks in this workspace yet.{' '}
              <Link href={`/plan/new?workspace=${encodeURIComponent(ws.id)}`} className="link">Build a block →</Link>
            </p>
          </div>
        ) : (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-head">
              <h2 className="panel-title">Assign to {member.name}</h2>
              <span className="panel-sub">Retires current</span>
            </div>
            <div className="panel-body">
              <AthleteAssignForm
                athleteId={athleteId}
                blocks={blocks.map((b) => ({ id: b.id, name: b.name }))}
                currentBlockId={activeAssignment?.mesocycle_id}
              />
            </div>
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="assignment-history-title">
        <div className="sec-head">
          <h2 id="assignment-history-title" className="sec-title">Assignment history</h2>
          <span className="sec-meta">{athleteAssignments.length} total</span>
        </div>
        {athleteAssignments.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No blocks assigned in this workspace yet.</p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Block</th>
                  <th>Start</th>
                  <th className="num">Status</th>
                </tr>
              </thead>
              <tbody>
                {athleteAssignments.map((a) => (
                  <tr key={a.id}>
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

      <section className="sec" aria-labelledby="recent-adherence-title">
        <div className="sec-head">
          <h2 id="recent-adherence-title" className="sec-title">Recent sessions</h2>
          <span className="sec-meta">Assigned blocks in this workspace</span>
        </div>
        {recentSessions.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No sessions logged from workspace blocks yet.</p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Session</th>
                  <th>Block</th>
                  <th className="num">Status</th>
                </tr>
              </thead>
              <tbody>
                {recentSessions.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{fmtDate(s.date)}</td>
                    <td className="cell-title">{s.day_name}</td>
                    <td className="dim">{s.mesocycle_name}</td>
                    <td className="num">
                      <span className={statusClass(s.status)}>{statusLabel[s.status] ?? s.status}</span>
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
