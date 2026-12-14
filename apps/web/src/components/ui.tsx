// Small shared building blocks.
import { cloneElement, isValidElement, useCallback, useEffect, useId, useState, type ReactElement, type ReactNode } from "react";
import type { Issue } from "@mythos/engine";
import { ApiError } from "../api";

export function Banner({ kind = "info", children }: { kind?: "info" | "warn" | "error" | "good"; children: ReactNode }) {
  return <div className={`banner ${kind}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}

export function ErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof ApiError || error instanceof Error ? error.message : String(error);
  return <Banner kind="error">{message}</Banner>;
}

export function IssueList({ issues, empty }: { issues: Issue[]; empty?: string }) {
  if (!issues.length) return empty ? <p className="muted">{empty}</p> : null;
  const sorted = [...issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
  return (
    <ul className="issues">
      {sorted.map((i, n) => <li key={n} className={i.severity}>{i.message}</li>)}
    </ul>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  // Link the label to a lone input, select or textarea, so tapping the label focuses it.
  const autoId = useId();
  const control = isValidElement(children) && ["input", "select", "textarea"].includes(children.type as string)
    ? (children as ReactElement<{ id?: string }>)
    : null;
  const id = control ? control.props.id ?? autoId : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}{hint ? <span className="hint"> · {hint}</span> : null}</label>
      {control ? cloneElement(control, { id }) : children}
    </div>
  );
}

export function Stepper({ value, onChange, min, max, label }: { value: number; onChange: (v: number) => void; min: number; max: number; label: string }) {
  return (
    <div className="stepper" aria-label={label}>
      <button type="button" aria-label={`Lower ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <span className="value">{value}</span>
      <button type="button" aria-label={`Raise ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} key={o.value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Pick up to `max` from `options`. */
export function Chips({ options, selected, onToggle, max, locked = [] }: {
  options: { id: string; label: string }[];
  selected: string[];
  onToggle: (id: string) => void;
  max?: number;
  locked?: string[];
}) {
  const full = max !== undefined && selected.length >= max;
  return (
    <div className="choices">
      {options.map((o) => {
        const on = selected.includes(o.id) || locked.includes(o.id);
        return (
          <button type="button" key={o.id} aria-pressed={on} className={`chip ${on ? "on" : ""}`}
            disabled={locked.includes(o.id) || (!on && full)} onClick={() => onToggle(o.id)}>
            {o.label}{locked.includes(o.id) ? " ✓" : ""}
          </button>
        );
      })}
    </div>
  );
}

export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** Loads data, with reload. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await run());
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [run]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, setData, error, loading, reload };
}

export function Loading() {
  return <p className="muted center" aria-busy="true">Loading…</p>;
}

export function useToast() {
  const [toast, setToast] = useState<{ kind: "good" | "error" | "info" | "warn"; text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "error" ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);
  const node = toast ? <div className="toast"><Banner kind={toast.kind}>{toast.text}</Banner></div> : null;
  return { show: (kind: "good" | "error" | "info" | "warn", text: string) => setToast({ kind, text }), node };
}
