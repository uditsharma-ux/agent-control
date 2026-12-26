"use client";
import { PRIMARY } from "./ui";
import { useSend } from "./use-send";
export function LoginForm() {
  const { send, busy, error, router } = useSend();
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const d = new FormData(e.currentTarget);
      if (await send("/api/auth", { op: "login", email: d.get("email"), password: d.get("password") }, false)) { router.push("/"); router.refresh(); }
    }}>
      <label className="block space-y-1"><span>Email</span><input name="email" type="email" autoComplete="username" required className="field" /></label>
      <label className="block space-y-1"><span>Password</span><input name="password" type="password" autoComplete="current-password" required className="field" /></label>
      {error && <p role="alert" className="text-bad">{error}</p>}
      <button className={`${PRIMARY} w-full`} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
