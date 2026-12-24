import { getAuthUser } from './auth';
import { getWorkspacesForUser, type WorkspaceRow } from './queries';
import { ensureBuiltinExercises } from './seed';

export type CurrentContext = {
  user: { id: string; name: string; email: string };
  workspaces: WorkspaceRow[];
  activeWorkspace: WorkspaceRow | null;
};

export async function getCurrentContext(): Promise<CurrentContext | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const [, workspaces] = await Promise.all([ensureBuiltinExercises(), getWorkspacesForUser(user.id)]);
  return { user, workspaces, activeWorkspace: workspaces[0] ?? null };
}
