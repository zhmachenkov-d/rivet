import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CreateOutcome,
  InspectResult,
  ProviderCard,
  StoredProject,
} from "@rivet/core";
import { Button } from "./components/ui/button";
import { Card } from "./components/ui/card";
import { Input } from "./components/ui/input";

type CapState = Record<string, { runCap: string; dailyCap: string }>;

export function Wizard({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (project: StoredProject) => void;
}) {
  const [step, setStep] = useState(1);
  const [pickedPath, setPickedPath] = useState("");
  const [inspect, setInspect] = useState<InspectResult | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [providers, setProviders] = useState<ProviderCard[]>([]);
  const [grants, setGrants] = useState<string[]>([]);
  const [caps, setCaps] = useState<CapState>({});
  const [guardrail, setGuardrail] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    document.getElementById("folder-path")?.focus();
    void window.rivet.providers().then(setProviders);
  }, []);

  async function discover(nextPath: string) {
    generation.current += 1;
    const token = generation.current;
    setInspect(null);
    setFieldError(null);
    if (!nextPath.trim()) {
      setDiscovering(false);
      return;
    }
    setDiscovering(true);
    try {
      const result = await window.rivet.inspect(nextPath);
      if (token !== generation.current) return;
      setInspect(result);
    } catch {
      if (token !== generation.current) return;
      setFieldError("This path cannot be read.");
    } finally {
      if (token === generation.current) setDiscovering(false);
    }
  }

  const continueReason = useMemo(() => {
    if (step === 1) {
      if (!pickedPath.trim()) return null;
      if (discovering) return "Wait for graph discovery.";
      if (inspect?.continueReason) return inspect.continueReason;
      if (inspect && !inspect.ok) return inspect.error;
      return null;
    }
    if (step === 2) {
      if (grants.length === 0) return "No provider is granted.";
      if (fieldError) return fieldError;
    }
    return null;
  }, [step, pickedPath, discovering, inspect, grants, fieldError]);

  const canContinue =
    step === 1
      ? Boolean(inspect?.ok) && !discovering
      : step === 2
        ? grants.length > 0 && !fieldError
        : true;

  async function browse() {
    const chosen = await window.rivet.browse();
    if (!chosen) return;
    setPickedPath(chosen);
    setStep(1);
    await discover(chosen);
  }

  async function submitPath() {
    setStep(1);
    await discover(pickedPath);
  }

  async function toggle(id: string) {
    const result = await window.rivet.toggleGrant(id);
    setGrants(result.grants);
  }

  function validateCaps(): boolean {
    for (const grant of grants) {
      const card = providers.find((item) => item.id === grant);
      const values = caps[grant] ?? { runCap: "", dailyCap: "" };
      const runName = card?.unit === "dollars" ? "Run cap (USD est.)" : "Run cap (Tokens)";
      const dailyName = card?.unit === "dollars" ? "Daily cap (USD est.)" : "Daily cap (Tokens)";
      if (values.runCap.trim() && !/^[0-9]+(\.[0-9]+)?$/.test(values.runCap.trim())) {
        setFieldError(`${runName} must be a number.`);
        return false;
      }
      if (values.dailyCap.trim() && !/^[0-9]+(\.[0-9]+)?$/.test(values.dailyCap.trim())) {
        setFieldError(`${dailyName} must be a number.`);
        return false;
      }
    }
    setFieldError(null);
    return true;
  }

  async function next() {
    if (step === 1 && canContinue) {
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!validateCaps()) return;
      setStep(3);
      return;
    }
    if (step === 3) {
      const outcome: CreateOutcome = await window.rivet.create({
        path: pickedPath,
        grants,
        caps: grants.map((providerId) => ({
          providerId,
          runCap: caps[providerId]?.runCap ?? "",
          dailyCap: caps[providerId]?.dailyCap ?? "",
        })),
        guardrail: guardrail.trim() ? { note: guardrail.trim() } : null,
      });
      if (outcome.ok) onCreated(outcome.project);
      else setFieldError(outcome.error ?? "No provider is granted.");
    }
  }

  async function back() {
    if (step === 1) return;
    generation.current += 1;
    setDiscovering(false);
    if (step === 2) {
      setInspect(null);
      setStep(1);
      if (pickedPath.trim()) await discover(pickedPath);
      return;
    }
    setStep(step - 1);
  }

  return (
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)_320px] gap-4 p-4">
      <Card>
        <div className="mb-4 inline-flex gap-1 rounded-full border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] p-1">
          {["1 Folder", "2 Providers", "3 Guardrails"].map((label, index) => (
            <span
              key={label}
              aria-current={step === index + 1 ? "step" : undefined}
              className={`rounded-full px-2.5 py-1 text-xs ${step === index + 1 ? "bg-white text-[var(--color-on-surface)]" : "text-[var(--color-on-surface-variant)]"}`}
            >
              {label}
            </span>
          ))}
        </div>

        {step === 1 && (
          <section>
            <p className="font-mono text-xs text-[var(--color-primary)]">Step 1 of 3 · Local contour</p>
            <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
              Create project from folder or repository
            </h1>
            <p className="text-[var(--color-on-surface-variant)]">
              One folder is one Project. Nested repositories of any kind stay one repo graph.
            </p>
            <label className="mt-3 mb-1.5 block font-semibold" htmlFor="folder-path">
              Local folder or git repository
            </label>
            <div className="flex gap-2">
              <Input
                id="folder-path"
                value={pickedPath}
                onChange={(event) => {
                  const nextPath = event.target.value;
                  setPickedPath(nextPath);
                  void discover(nextPath);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submitPath();
                }}
              />
              <Button variant="outline" type="button" onClick={() => void browse()}>
                Browse
              </Button>
              <Button variant="outline" type="button" onClick={() => void submitPath()}>
                Discover
              </Button>
            </div>
            {inspect?.stayOnStep1 && inspect.error && (
              <p className="mt-2 text-[var(--color-on-surface)]">{inspect.error}</p>
            )}
            {discovering && (
              <p className="mt-3 text-[var(--color-on-surface-variant)]">Discovering repo graph…</p>
            )}
            <div className="mt-3 grid gap-1.5">
              {inspect?.discovery?.repositories.map((repo) => (
                <div
                  key={repo.path}
                  className="flex justify-between rounded-md border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] px-2.5 py-2"
                >
                  <span className="font-mono text-xs">{repo.path}</span>
                  <span className="text-[var(--color-on-surface-variant)]">{repo.contour}</span>
                </div>
              ))}
            </div>
            {inspect?.discovery?.holes.map((hole) => (
              <div
                key={hole.path}
                className="mt-3 rounded-md bg-[var(--color-warning-container)] px-3 py-2.5 text-[var(--color-on-warning-container)]"
              >
                {hole.text}
              </div>
            ))}
            {inspect && !inspect.stayOnStep1 && inspect.error && (
              <p className="mt-2">{inspect.error}</p>
            )}
            {fieldError && step === 1 && (
              <p className="mt-2">{fieldError}</p>
            )}
          </section>
        )}

        {step === 2 && (
          <section>
            <p className="font-mono text-xs text-[var(--color-primary)]">Step 2 of 3 · Providers</p>
            <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
              Agent providers and optional caps
            </h1>
            <p className="text-[var(--color-on-surface-variant)]">
              Select a usable provider. Rivet grants it at once in this create session. Caps may stay empty.
            </p>
            {providers.map((card) => {
              const granted = grants.includes(card.id);
              const values = caps[card.id] ?? { runCap: "", dailyCap: "" };
              return (
                <Card
                  key={card.id}
                  className={`mt-3 ${card.usable ? "cursor-pointer" : "opacity-70"}`}
                  aria-disabled={!card.usable}
                  onClick={() => {
                    if (card.usable) void toggle(card.id);
                  }}
                >
                  <div className="flex items-center justify-between">
                    <strong>{card.name}</strong>
                    <span className="rounded-full bg-[var(--color-surface-low)] px-2 py-0.5 text-xs">
                      {granted ? "Granted" : "Not granted"}
                    </span>
                  </div>
                  <span className="mt-2 inline-flex rounded-full bg-[var(--color-surface-low)] px-2 py-0.5 text-xs">
                    {card.unit === "dollars" ? "CLI · USD (est.)" : "CLI · Tokens"}
                  </span>
                  {card.missingCliText && <p className="mt-2">{card.missingCliText}</p>}
                  {card.usable && (
                    <div
                      onClick={(event) => event.stopPropagation()}
                      className="mt-2"
                    >
                      <label className="mt-2 mb-1 block font-semibold">
                        {card.unit === "dollars" ? "Run cap (USD est.)" : "Run cap (Tokens)"}
                      </label>
                      <Input
                        value={values.runCap}
                        placeholder="Leave empty to skip"
                        onChange={(event) =>
                          setCaps((current) => ({
                            ...current,
                            [card.id]: { ...values, runCap: event.target.value },
                          }))
                        }
                      />
                      <label className="mt-2 mb-1 block font-semibold">
                        {card.unit === "dollars" ? "Daily cap (USD est.)" : "Daily cap (Tokens)"}
                      </label>
                      <Input
                        value={values.dailyCap}
                        placeholder="Leave empty to skip"
                        onChange={(event) =>
                          setCaps((current) => ({
                            ...current,
                            [card.id]: { ...values, dailyCap: event.target.value },
                          }))
                        }
                      />
                    </div>
                  )}
                </Card>
              );
            })}
          </section>
        )}

        {step === 3 && (
          <section>
            <p className="font-mono text-xs text-[var(--color-primary)]">Step 3 of 3 · Guardrails</p>
            <h1 className="mt-1 text-[22px] font-semibold tracking-tight">Optional guardrails</h1>
            <p className="text-[var(--color-on-surface-variant)]">
              Spend stop, human merge, and short-lived secrets stay on. Extra guardrails may stay unset.
            </p>
            <label className="mt-3 mb-1.5 block font-semibold" htmlFor="guardrail">
              Guardrail record
            </label>
            <Input
              id="guardrail"
              value={guardrail}
              placeholder="Leave empty to skip"
              onChange={(event) => setGuardrail(event.target.value)}
            />
            {fieldError && <p className="mt-2">{fieldError}</p>}
          </section>
        )}

        {inspect?.warnings.map((warning) => (
          <div
            key={warning}
            className="mt-3 rounded-md bg-[var(--color-warning-container)] px-3 py-2.5 text-[var(--color-on-warning-container)]"
          >
            {warning}
          </div>
        ))}

        <div className="mt-4 flex items-center justify-between border-t border-[var(--color-outline-variant)] pt-3">
          <Button variant="outline" type="button" disabled={step === 1} onClick={() => void back()}>
            Back
          </Button>
          <div className="flex items-center gap-2">
            {continueReason && (
              <span className="text-[var(--color-on-surface-variant)]">{continueReason}</span>
            )}
            <Button variant="outline" type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="button" disabled={!canContinue} onClick={() => void next()}>
              {step === 1
                ? "Continue to providers"
                : step === 2
                  ? "Continue to guardrails"
                  : "Create project"}
            </Button>
          </div>
        </div>
      </Card>
      <Card>
        <strong>Contour summary</strong>
        <dl className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <dt className="text-[var(--color-on-surface-variant)]">Path</dt>
          <dd className="m-0 text-right font-mono text-xs">{pickedPath || "—"}</dd>
          <dt className="text-[var(--color-on-surface-variant)]">Graph</dt>
          <dd className="m-0 text-right font-mono text-xs">
            {inspect?.discovery
              ? `${inspect.discovery.repositories.length} contours · ${inspect.discovery.holes.length} holes`
              : "—"}
          </dd>
          <dt className="text-[var(--color-on-surface-variant)]">Caps</dt>
          <dd className="m-0 text-right font-mono text-xs">No caps set</dd>
          <dt className="text-[var(--color-on-surface-variant)]">Guardrails</dt>
          <dd className="m-0 text-right font-mono text-xs">No guardrails set</dd>
        </dl>
      </Card>
    </div>
  );
}
