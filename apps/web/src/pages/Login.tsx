import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { User } from "../types";
import { ErrorBanner, Field, Segmented } from "../components/ui";

export function Login({ onSignedIn }: { onSignedIn: (u: User) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ user: User }>(mode === "login" ? "/api/auth/login" : "/api/auth/register", { username, password });
      onSignedIn(r.user);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <div className="hero">
        <div className="brand">MYTHOS</div>
        <p className="muted">The magic of Enchala</p>
      </div>
      <form className="card stack" onSubmit={submit}>
        <Segmented value={mode} onChange={setMode} options={[{ value: "login", label: "Sign in" }, { value: "register", label: "Create account" }]} />
        <Field label="Username" hint={mode === "register" ? "3–32 letters, numbers, . - _" : undefined}>
          <input autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} required />
        </Field>
        <Field label="Password" hint={mode === "register" ? "at least 8 characters" : undefined}>
          <input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorBanner error={error} />
        <button className="primary block" disabled={busy || !username || !password}>
          {busy ? "One moment…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>
    </main>
  );
}
