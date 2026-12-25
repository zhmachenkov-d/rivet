import { useEffect, useState } from "react";
import { ControlPlane } from "./control-plane";
import { Wizard } from "./wizard";
import type { StoredProject } from "@rivet/core";

export function App() {
  const [view, setView] = useState<"control" | "wizard">("control");
  const [project, setProject] = useState<StoredProject | null>(null);

  useEffect(() => {
    void window.rivet.currentProject().then(setProject);
  }, []);

  if (view === "wizard") {
    return (
      <Wizard
        onCancel={async () => {
          await window.rivet.cancelSession();
          setView("control");
        }}
        onCreated={async (created) => {
          setProject(created);
          setView("control");
        }}
      />
    );
  }

  return (
    <ControlPlane
      project={project}
      onNewProject={() => setView("wizard")}
    />
  );
}
