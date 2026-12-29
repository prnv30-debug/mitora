import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getWorkspacesForUser, getAssignmentsForWorkspace, getWorkspaceMembers, getWorkspaceAdherence } from '@/lib/queries';
import { fmtDate, initials } from '@/lib/format';
import { WorkspaceForms } from './workspace-forms';
import { InviteCopy } from './invite-copy';
import Link from 'next/link';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';
import { workspaceInvitesEnabled } from '@/lib/features';

export default async function CoachPage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  const user = await requireUser();
  const { workspace: requestedWorkspace } = await searchParams;
  const workspaceId = Array.isArray(requestedWorkspace) ? requestedWorkspace[0] : requestedWorkspace;
  const invitesEnabled = workspaceInvitesEnabled();
  const workspaces = await getWorkspacesForUser(user.id);
  const ws = workspaces.find((w) => w.id === workspaceId) ?? workspaces[0];

  if (!ws) {
    return (
      <AppShell active="/coach">
        <div className="topline">
          <span>Coach</span>
          <span>No workspace</span>
        </div>
        <div className="page-head">
          <div>
            <p className="eyebrow">Team setup</p>
            <h1 className="page-title">Start a <span className="accent">team.</span></h1>
            <p className="page-sub">
              Create a workspace for your athletes. Workspace invites are off
              right now, so new members cannot join with a code. Every
              workspace keeps its own blocks and roster.
            </p>
          </div>
        </div>
        <WorkspaceForms invitesEnabled={invitesEnabled} />
      </AppShell>
    );
  }

  const [members, assignments, adherence] = await Promise.all([
    getWorkspaceMembers(ws.id),
    getAssignmentsForWorkspace(ws.id),
    getWorkspaceAdherence(ws.id),
  ]);
  const activeAssignments = assignments.filter((a) => a.active);
  const roster = members.map((m) => ({
    ...m,
    ...(adherence.get(m.id) ?? { doneCount: 0, thisWeek: 0, lastDate: null }),
  }));
  const teamWeek = roster.reduce((n, m) => n + m.thisWeek, 0);

  return (
    <AppShell active="/coach">
      <div className="topline">
        <span>Coach · {ws.name}</span>
        <span>Role: {ws.role}</span>
      </div>

      <WorkspaceSwitcher workspaces={workspaces} currentId={ws.id} basePath="/coach" />

      <div className="page-head">
        <div>
          <p className="eyebrow">Roster</p>
          <h1 className="page-title">The <span className="accent">team.</span></h1>
          <p className="page-sub">
            Everyone in this workspace, their current block and recent
            adherence.{' '}
            {invitesEnabled
              ? 'Invite athletes with the code — assignments are made from the block page.'
              : 'Assignments are made from the block page.'}
          </p>
        </div>
      </div>

      <div className="readout">
        <div className="readout-cell">
          <div className="readout-k">Members</div>
          <div className="readout-v">{String(members.length).padStart(2, '0')}</div>
          <div className="readout-sub">Including you</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Active blocks</div>
          <div className="readout-v">{String(activeAssignments.length).padStart(2, '0')}</div>
          <div className="readout-sub">Running now</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Sessions · 7 days</div>
          <div className="readout-v">{String(teamWeek).padStart(2, '0')}</div>
          <div className="readout-sub">Team total</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Active assignments</div>
          <div className="readout-v">{String(activeAssignments.length).padStart(2, '0')}</div>
          <div className="readout-sub">Running now</div>
        </div>
      </div>

      {ws.role === 'coach' && invitesEnabled && (
        <div style={{ marginTop: 16 }}>
          <InviteCopy code={ws.invite_code} />
        </div>
      )}

      <section className="sec" aria-labelledby="roster-title">
        <div className="sec-head">
          <h2 id="roster-title" className="sec-title">Athletes</h2>
          <span className="sec-meta">Adherence · last 7 days</span>
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Athlete</th>
                <th>Role</th>
                {ws.role === 'coach' && <th>Email</th>}
                <th className="num">Sessions 7d</th>
                <th className="num">Total done</th>
                <th className="num">Last session</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <span className="avatar" aria-hidden="true">{initials(m.name)}</span>
                      {ws.role === 'coach' ? (
                        <Link
                          href={`/coach/${encodeURIComponent(m.id)}?workspace=${encodeURIComponent(ws.id)}`}
                          className="cell-title link"
                        >
                          {m.name}
                        </Link>
                      ) : (
                        <span className="cell-title">{m.name}</span>
                      )}
                    </div>
                  </td>
                  <td>
                    {m.role === 'coach'
                      ? <span className="chip chip-volt">Coach</span>
                      : <span className="chip">Athlete</span>}
                  </td>
                  {ws.role === 'coach' && (
                    <td className="mono dim" style={{ fontSize: 11 }}>{m.email}</td>
                  )}
                  <td className="num mono">{m.thisWeek}</td>
                  <td className="num mono">{m.doneCount}</td>
                  <td className="num mono">{m.lastDate ? fmtDate(m.lastDate) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sec" aria-labelledby="team-assignments">
        <div className="sec-head">
          <h2 id="team-assignments" className="sec-title">Assignments</h2>
          <span className="sec-meta">{assignments.length} total</span>
        </div>
        {assignments.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">Nothing assigned yet. Open a block in Plan and assign it.</p>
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
                    <td className="cell-title">{a.athlete_name}</td>
                    <td className="dim">{a.mesocycle_name}</td>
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

      <section className="sec" aria-labelledby="ws-tools">
        <div className="sec-head">
          <h2 id="ws-tools" className="sec-title">Workspace tools</h2>
          <span className="sec-meta">Create · join</span>
        </div>
        <div style={{ marginTop: 16 }}>
          <WorkspaceForms compact invitesEnabled={invitesEnabled} />
        </div>
      </section>
    </AppShell>
  );
}
