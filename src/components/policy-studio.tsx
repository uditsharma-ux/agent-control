"use client";
import { useState } from "react";
import type { Actor, PolicyRules, Reason } from "@/lib/domain/types";
import { inr } from "@/lib/format";
import { REASON, ROLE } from "@/lib/labels";
import type { Preview } from "@/lib/service";
import { PRIMARY, SECONDARY } from "./ui";
import { useSend } from "./use-send";

const CATS = ["electronics", "home", "fashion", "personal_care"] as const;
const label = (c: string) => c[0].toUpperCase() + c.slice(1).replace("_", " ");

export function PolicyEditor({ rules, draft, formKey }: { rules: PolicyRules; draft: { version: string; note: string | null } | null; formKey: string }) {
  const { send, busy, error, router } = useSend();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [dirty, setDirty] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const num = (name: string, text: string, value: number, money = false, max = money ? 10_000_000 : 365) => (
    <label className="block space-y-1"><span className="text-[14px]">{text}</span>
      <input name={name} type="number" inputMode="numeric" min={0} max={max} required defaultValue={money ? value / 100 : value} className="field" /></label>);
  async function save(form: HTMLFormElement) {
    const d = new FormData(form);
    const n = (k: string) => Number(d.get(k)), paise = (k: string) => Math.round(n(k) * 100);
    const next: PolicyRules = {
      returnWindowDays: Object.fromEntries(CATS.map((c) => [c, n(`window_${c}`)])), defaultWindowDays: rules.defaultWindowDays, graceDays: n("graceDays"),
      evidenceRequiredFor: d.getAll("evidence") as Reason[], nonReturnable: d.getAll("nonReturnable") as string[], exceptionsAllowed: d.has("exceptions"),
      maxRefundPerCase: paise("maxRefundPerCase"), escalateAbove: paise("escalateAbove"), identityCheckAbove: paise("identityCheckAbove"),
      approvalLimits: { reviewer: paise("reviewer"), supervisor: paise("supervisor") },
    };
    setPreview(null); setDone(null);
    if (await send("/api/policy", { op: "save", rules: next, note: d.get("note") })) setDirty(false);
  }
  return (
    <div className="space-y-5">
      <form key={formKey} onSubmit={(e) => { e.preventDefault(); save(e.currentTarget); }} onChange={() => { setDirty(true); setPreview(null); }} className="space-y-5">
        <fieldset className="space-y-2"><legend className="font-semibold">Return window, days from delivery</legend>
          <div className="grid gap-3 sm:grid-cols-5">{CATS.map((c) => <div key={c}>{num(`window_${c}`, label(c), rules.returnWindowDays[c] ?? rules.defaultWindowDays)}</div>)}{num("graceDays", "Grace days", rules.graceDays, false, 30)}</div></fieldset>
        <fieldset className="space-y-2"><legend className="font-semibold">Amounts in rupees</legend>
          <div className="grid gap-3 sm:grid-cols-3">{num("maxRefundPerCase", "Most one case can refund", rules.maxRefundPerCase, true)}{num("escalateAbove", "Supervisor needed above", rules.escalateAbove, true)}{num("identityCheckAbove", "Confirm identity above", rules.identityCheckAbove, true)}
            {num("reviewer", "Reviewer approval limit", rules.approvalLimits.reviewer, true)}{num("supervisor", "Supervisor approval limit", rules.approvalLimits.supervisor, true)}</div></fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          <fieldset><legend className="mb-1 font-semibold">Evidence required for</legend>{(Object.keys(REASON) as Reason[]).map((r) => <label key={r} className="flex min-h-8 items-center gap-2"><input type="checkbox" name="evidence" value={r} defaultChecked={rules.evidenceRequiredFor.includes(r)} />{REASON[r]}</label>)}</fieldset>
          <fieldset><legend className="mb-1 font-semibold">Not returnable</legend>{CATS.map((c) => <label key={c} className="flex min-h-8 items-center gap-2"><input type="checkbox" name="nonReturnable" value={c} defaultChecked={rules.nonReturnable.includes(c)} />{label(c)}</label>)}
            <label className="mt-3 flex min-h-8 items-center gap-2"><input type="checkbox" name="exceptions" defaultChecked={rules.exceptionsAllowed} />A supervisor may grant window exceptions</label></fieldset>
        </div>
        <label className="block space-y-1"><span>What changed and why</span><input name="note" required minLength={3} maxLength={300} defaultValue={draft?.note ?? ""} className="field" /></label>
        <button className={dirty || !draft ? PRIMARY : SECONDARY} disabled={busy}>{busy ? "Working…" : "Save draft"}</button>
      </form>
      {draft && <div className="space-y-3 border-t border-line pt-4">
        <p><strong className="font-semibold">Draft {draft.version}</strong> is saved and not in force.{dirty && " You have unsaved changes above."}</p>
        <div className="flex flex-wrap gap-2">
          <button className={preview ? SECONDARY : PRIMARY} disabled={busy || dirty} onClick={async () => { const r = await send<Preview>("/api/policy", { op: "preview" }, false); if (r) setPreview(r); }}>Test against open cases</button>
          <button className={preview ? PRIMARY : SECONDARY} disabled={busy || dirty || !preview || preview.conflicts.length > 0}
            onClick={async () => { const r = await send<{ version: string; skipped: number }>("/api/policy", { op: "publish", version: preview!.version }, false); if (r) { setDone(`Version ${r.version} is now in force.${r.skipped ? ` ${r.skipped} cases changed while publishing and will be rechecked at approval.` : ""}`); setPreview(null); router.refresh(); } }}>Publish</button>
        </div>
      </div>}
      {preview && <div aria-live="polite" className="step-in space-y-2">
        {preview.conflicts.map((c) => <p key={c} className="text-bad">{c}</p>)}
        <p>{preview.changes.length ? `${preview.changes.length} of ${preview.checked} open cases would change.` : `No change to any of ${preview.checked} open cases.`}</p>
        {preview.changes.length > 0 && <div className="overflow-x-auto" tabIndex={0}><table className="w-full min-w-[600px] text-left text-[14px]"><thead className="text-dim"><tr>{["Case", "Now", "With the draft", "Because"].map((h) => <th key={h} scope="col" className="border-b border-line py-1.5 pr-3 font-normal">{h}</th>)}</tr></thead>
          <tbody>{preview.changes.map((c) => <tr key={c.id} className="border-b border-line"><th scope="row" className="py-2 pr-3 font-medium"><a className="underline underline-offset-4" href={`/cases/${c.id}`}>{c.id}</a></th><td className="pr-3">{c.from}</td><td className="pr-3">{c.to}</td><td>{c.why}</td></tr>)}</tbody></table></div>}
      </div>}
      {done && <p role="status" className="text-ok">{done}</p>}
      <p role="alert" className="text-bad empty:hidden">{error}</p>
    </div>
  );
}
export function Roles({ staff, self }: { staff: Actor[]; self: string }) {
  const { send, busy, error } = useSend();
  return (
    <div className="space-y-2"><ul className="divide-y divide-line border-y border-line">{staff.map((a) => (
      <li key={a.id} className="grid items-center gap-2 py-2 sm:grid-cols-[1fr_180px_140px]"><span>{a.name}</span>
        <select aria-label={`Role of ${a.name}`} className="field" value={a.role} disabled={busy || a.id === self} onChange={(e) => send("/api/roles", { targetId: a.id, role: e.target.value })}>
          {(["reviewer", "supervisor", "admin", "auditor"] as const).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select>
        <span className="text-dim sm:text-right">{a.approval_limit ? `Up to ${inr(a.approval_limit)}` : "Cannot approve"}</span></li>))}</ul>
      <p role="alert" className="text-bad empty:hidden">{error}</p></div>
  );
}
