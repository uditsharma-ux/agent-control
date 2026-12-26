import type { Metadata } from "next";
import { PolicyEditor, Roles } from "@/components/policy-studio";
import { Chip } from "@/components/ui";
import { canManage } from "@/lib/domain/permissions";
import { clausesFor, policyConflicts } from "@/lib/domain/policy";
import { dateTime, inr } from "@/lib/format";
import { ROLE } from "@/lib/labels";
import { listPolicies, systemInfo } from "@/lib/service";
import { currentActor } from "@/lib/session";

export const metadata: Metadata = { title: "Policy Studio" };
export default async function Policy() {
  const actor = await currentActor();
  const [versions, info] = await Promise.all([listPolicies(), systemInfo()]);
  const live = versions.find((v) => v.status === "published")!, draft = versions.find((v) => v.status === "draft") ?? null;
  const admin = canManage(actor).ok;
  return (
    <div className="max-w-5xl space-y-9">
      <div className="space-y-1"><h1 className="text-2xl font-semibold">Policy Studio</h1>
        <p className="max-w-[70ch] text-dim">Version {live.version} is in force. Plain code applies these rules. Each decision keeps the version it was made under.</p></div>
      <section aria-labelledby="clauses" className="space-y-2"><h2 id="clauses" className="text-[17px] font-semibold">Rules in force</h2>
        <dl className="divide-y divide-line border-y border-line">{clausesFor(live.rules).map((c) => <div key={c.id} className="grid gap-x-5 gap-y-1 py-3 sm:grid-cols-[64px_170px_1fr]"><dt className="text-dim">{c.id}</dt><dt className="font-medium">{c.title}</dt><dd>{c.text}</dd></div>)}</dl>
        {policyConflicts(live.rules).map((c) => <p key={c} className="text-bad">{c}</p>)}</section>
      <section aria-labelledby="edit" className="space-y-3"><h2 id="edit" className="text-[17px] font-semibold">Change the rules</h2>
        {admin ? <PolicyEditor formKey={`${live.version}-${draft?.version ?? ""}`} rules={(draft ?? live).rules} draft={draft} />
          : <p className="text-dim">Only an administrator can change policy.{info.auth === "demo" && " Choose Devika Shah in “Acting as” to try it."}</p>}</section>
      <section aria-labelledby="vh" className="space-y-2"><h2 id="vh" className="text-[17px] font-semibold">Version history</h2>
        <ul className="divide-y divide-line border-y border-line">{versions.map((v) => <li key={v.version} className="grid gap-x-5 gap-y-1 py-3 sm:grid-cols-[110px_90px_1fr_auto]">
          <span className="font-medium">{v.version}</span><span><Chip tone={v.status === "published" ? "ok" : v.status === "draft" ? "warn" : "neutral"}>{v.status === "published" ? "In force" : v.status === "draft" ? "Draft" : "Retired"}</Chip></span>
          <span>{v.note ?? "Starting policy"}<span className="block text-[14px] text-dim">Per case up to {inr(v.rules.maxRefundPerCase)}, electronics {v.rules.returnWindowDays.electronics} days.</span></span>
          <span className="text-[14px] text-dim">{v.created_by_name ?? "Setup"}, {dateTime(v.published_at ?? v.created_at)}</span></li>)}</ul></section>
      <section aria-labelledby="who" className="space-y-2"><h2 id="who" className="text-[17px] font-semibold">People and permissions</h2>
        <p className="text-dim">The AI agent can never approve, whatever its role settings.</p>
        {admin ? <Roles staff={info.actors} self={actor.id} /> : <dl className="divide-y divide-line border-y border-line">{info.actors.map((a) => <div key={a.id} className="grid grid-cols-[1fr_7rem_8rem] gap-3 py-2"><dt>{a.name}</dt><dd className="text-dim">{ROLE[a.role]}</dd><dd className="text-right">{a.approval_limit ? `Up to ${inr(a.approval_limit)}` : "Cannot approve"}</dd></div>)}</dl>}</section>
    </div>
  );
}
