// Server-only feature flags. Workspace invites stay off unless explicitly enabled.
export function workspaceInvitesEnabled(): boolean {
  return process.env.WORKSPACE_INVITES_ENABLED === '1';
}
