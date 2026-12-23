import Link from 'next/link';
import type { WorkspaceRow } from '@/lib/queries';

export function WorkspaceSwitcher({
  workspaces,
  currentId,
  basePath,
}: {
  workspaces: Pick<WorkspaceRow, 'id' | 'name' | 'role'>[];
  currentId: string;
  basePath: string;
}) {
  if (workspaces.length <= 1) return null;

  return (
    <nav aria-label="Workspaces" className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
      {workspaces.map((workspace) => {
        const current = workspace.id === currentId;
        return (
          <Link
            key={workspace.id}
            href={`${basePath}?workspace=${encodeURIComponent(workspace.id)}`}
            className={current ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
            aria-current={current ? 'page' : undefined}
          >
            {workspace.name}
            {workspace.role === 'coach' ? ' · Coach' : ''}
          </Link>
        );
      })}
    </nav>
  );
}
