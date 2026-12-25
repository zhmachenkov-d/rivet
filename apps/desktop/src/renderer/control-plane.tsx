import type { StoredProject } from "@rivet/core";
import { Button } from "./components/ui/button";
import { Card } from "./components/ui/card";

export function ControlPlane({
  project,
  onNewProject,
}: {
  project: StoredProject | null;
  onNewProject: () => void;
}) {
  return (
    <div className="grid min-h-screen grid-cols-[248px_minmax(0,1fr)_400px]">
      <aside className="border-r border-[var(--color-outline-variant)] bg-[var(--color-surface-bright)] p-4">
        <strong>Rivet</strong>
        <p className="mt-4 text-[var(--color-on-surface-variant)]">
          {project ? project.displayName : "No Project yet"}
        </p>
        <Button className="mt-4" type="button" onClick={onNewProject}>
          New project
        </Button>
      </aside>
      <main className="p-4">
        <h1 className="text-[22px] font-semibold tracking-tight">Control plane</h1>
        {!project ? (
          <Card className="mt-4">
            <p>No Project yet.</p>
            <Button className="mt-3" type="button" onClick={onNewProject}>
              New project
            </Button>
          </Card>
        ) : (
          <Card className="mt-4">
            <div className="mb-3 inline-flex rounded-full border border-[var(--color-outline-variant)] px-3 py-1 text-xs">
              Project
            </div>
            <h2 className="text-[17px] font-semibold">{project.displayName}</h2>
            <dl className="mt-3 grid gap-2">
              <div>
                <dt className="text-[var(--color-on-surface-variant)]">Folder</dt>
                <dd className="m-0 font-mono text-xs">{project.folderRealpath}</dd>
              </div>
              <div>
                <dt className="text-[var(--color-on-surface-variant)]">Graph</dt>
                <dd className="m-0">
                  {project.repositories.map((repo) => (
                    <div key={repo.path} className="font-mono text-xs">
                      {repo.path} · {repo.contour}
                    </div>
                  ))}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--color-on-surface-variant)]">Providers</dt>
                <dd className="m-0">
                  {project.grants.map((grant) => grant.providerId).join(", ")}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--color-on-surface-variant)]">Caps</dt>
                <dd className="m-0">{project.capsSummary}</dd>
              </div>
              <div>
                <dt className="text-[var(--color-on-surface-variant)]">Guardrails</dt>
                <dd className="m-0">{project.guardrailsSummary}</dd>
              </div>
            </dl>
          </Card>
        )}
      </main>
      <aside className="border-l border-[var(--color-outline-variant)] p-4">
        <strong>Inspector</strong>
        <p className="mt-2 text-[var(--color-on-surface-variant)]">
          Create holds the Project on this Control plane.
        </p>
      </aside>
    </div>
  );
}
