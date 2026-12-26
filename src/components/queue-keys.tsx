"use client";
import { useEffect } from "react";
import { useSend } from "./use-send";

/** j and k move between cases, / focuses search. Enter opens the focused link as usual. */
export function QueueKeys() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input,textarea,select,dialog[open]")) return;
      if (e.key === "/") { e.preventDefault(); document.querySelector<HTMLInputElement>('input[name="q"]')?.focus(); return; }
      if (e.key !== "j" && e.key !== "k") return;
      const rows = [...document.querySelectorAll<HTMLElement>("[data-row]")].filter((r) => r.offsetParent);
      if (!rows.length) return;
      const i = rows.indexOf(document.activeElement as HTMLElement);
      rows[i < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, i + (e.key === "j" ? 1 : -1)))].focus();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
  return <p className="hidden text-[13px] text-dim md:block">Keys: <kbd>j</kbd> and <kbd>k</kbd> move, <kbd>Enter</kbd> opens, <kbd>/</kbd> searches.</p>;
}
export function AssignSelect({ id, version, assignee, staff, disabled }: { id: string; version: number; assignee: string | null; staff: { id: string; name: string }[]; disabled: boolean }) {
  const { send, busy, error } = useSend();
  return (
    <label className="block space-y-1"><span className="text-[13px] text-dim">Assigned to</span>
      <select className="field" value={assignee ?? ""} disabled={disabled || busy} onChange={(e) => send(`/api/cases/${id}/actions`, { version, action: { type: "assign", assignee: e.target.value || null } })}>
        <option value="">Nobody</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>{error && <span role="alert" className="text-bad">{error}</span>}</label>
  );
}
