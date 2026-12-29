'use client';

import { useActionState } from 'react';
import { createWorkspaceAction, joinWorkspaceAction, type ActionState } from '@/lib/actions';

export function WorkspaceForms({
  compact,
  invitesEnabled = false,
}: {
  compact?: boolean;
  invitesEnabled?: boolean;
}) {
  const [createState, createAct, createPending] = useActionState<ActionState, FormData>(createWorkspaceAction, {});
  const [joinState, joinAct, joinPending] = useActionState<ActionState, FormData>(joinWorkspaceAction, {});

  return (
    <div className={invitesEnabled ? 'split-even' : undefined}>
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">{compact ? 'New workspace' : 'Create a workspace'}</h2>
          <span className="panel-sub">For coaches</span>
        </div>
        <div className="panel-body">
          <form action={createAct} className="form">
            {createState.error && <div className="banner-error" role="alert">{createState.error}</div>}
            <div className="field">
              <label className="label" htmlFor="wsName">Workspace name</label>
              <input className="inp" id="wsName" name="name" placeholder="e.g. Strength Lab" required />
            </div>
            <button type="submit" className="btn btn-primary" disabled={createPending}>
              {createPending ? 'Creating…' : 'Create workspace'}
            </button>
          </form>
        </div>
      </section>

      {invitesEnabled && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Join a workspace</h2>
            <span className="panel-sub">Invite code</span>
          </div>
          <div className="panel-body">
            <form action={joinAct} className="form">
              {joinState.error && <div className="banner-error" role="alert">{joinState.error}</div>}
              <div className="field">
                <label className="label" htmlFor="inviteCode">Invite code</label>
                <input className="inp" id="inviteCode" name="inviteCode" placeholder="e.g. ab12cd34" required />
              </div>
              <button type="submit" className="btn" disabled={joinPending}>
                {joinPending ? 'Joining…' : 'Join workspace'}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}
