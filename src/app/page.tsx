import Link from "next/link";
import { ago, dateTime } from "@/lib/format";
import { SOURCE } from "@/lib/labels";
import { metrics, systemInfo } from "@/lib/service";
import { currentActor } from "@/lib/session";

const RULE: Record<string, string> = {
  intent: "No refund was asked for", window: "Return window", order: "Order status", payment: "Payment dispute", evidence: "Missing evidence",
  amount: "Amount above what is left", identity: "Identity", escalation: "Escalation", conflict: "Rules disagree", sources: "Unverifiable source", message: "Suspicious message",
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "No data");

export default async function CommandCenter() {
  await currentActor();
  const [m, info] = await Promise.all([metrics(), systemInfo()]);
  const n = (...s: (keyof typeof m.byStatus)[]) => s.reduce((t, k) => t + (m.byStatus[k] ?? 0), 0);
  // Where every case is right now, in the order it has to pass through.
  const gates = [
    { label: "Blocked by a safeguard", n: n("blocked"), tone: "bg-bad", text: "text-bad", href: "/queue", note: "Cannot be approved until the problem is fixed" },
    { label: "Waiting for the customer", n: n("awaiting_evidence", "awaiting_clarification"), tone: "bg-warn", text: "text-warn", href: "/queue?tab=waiting", note: "Asked for evidence or an answer" },
    { label: "Needs a person's judgement", n: n("needs_review", "received"), tone: "bg-warn/60", text: "text-warn", href: "/queue", note: "Flagged, or the agent gave no answer" },
    { label: "Ready for approval", n: n("ready"), tone: "bg-ok", text: "text-ok", href: "/queue?issue=none", note: "All checks pass. A person still decides" },
  ];
  const open = gates.reduce((t, g) => t + g.n, 0);
  const rules = Object.entries(m.violations).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...rules.map(([, v]) => v));
  return (
    <div className="max-w-6xl space-y-9">
      <div className="space-y-1"><h1 className="text-2xl font-semibold">Command Center</h1>
        <p className="text-dim">Computed from the records stored right now. {info.auth === "demo" && "These are invented demonstration cases, not business results."}</p></div>

      <section aria-labelledby="where" className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-3"><h2 id="where" className="text-[17px] font-semibold">{open} {open === 1 ? "refund is" : "refunds are"} waiting on someone</h2>
          <p className="text-[14px] text-dim">{m.oldestOpen ? `The oldest open case has waited ${ago(m.oldestOpen)}.` : "Nothing is waiting."}{m.escalated > 0 && ` ${m.escalated} escalated.`} {m.unassigned} unassigned.</p></div>
        <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-line">{gates.map((g) => g.n > 0 && <div key={g.label} className={`grow ${g.tone}`} style={{ flexGrow: g.n, flexBasis: 0 }} />)}</div>
        <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
          {gates.map((g) => <li key={g.label} className="bg-canvas"><Link href={g.href} className="block h-full p-4 transition-colors hover:bg-surface">
            <span className={`block text-3xl font-semibold ${g.n ? g.text : "text-dim"}`}>{g.n}</span><span className="block font-medium">{g.label}</span><span className="block text-[14px] text-dim">{g.note}</span></Link></li>)}
        </ul>
      </section>

      <div className="grid gap-x-10 gap-y-9 lg:grid-cols-2">
        <section aria-labelledby="quality" className="space-y-2">
          <h2 id="quality" className="text-[17px] font-semibold">How good is the agent?</h2>
          <dl className="divide-y divide-line border-y border-line">
            {(["claude", "simulated"] as const).map((src) => {
              const e = m.evaluations.find((x) => x.source === src);
              return <div key={src} className="flex items-start justify-between gap-4 py-3"><dt><span className="font-medium">{src === "claude" ? "Claude" : "Simulated script"} on designed scenarios</span>
                <span className="block text-[14px] text-dim">{e ? `Right answers in the last run, ${dateTime(e.at)}, policy ${e.policy_version}.` : "Not evaluated yet."}{src === "simulated" && " This says nothing about Claude."}</span></dt>
                <dd className="whitespace-nowrap text-xl font-semibold">{e ? `${e.agent_right} of ${e.cases}` : <Link href="/lab" className="text-[15px] font-medium text-ai underline">Run it</Link>}</dd></div>;
            })}
            <div className="flex items-start justify-between gap-4 py-3"><dt><span className="font-medium">People overrode the agent</span><span className="block text-[14px] text-dim">{m.decided ? `${m.overridden} of ${m.decided} decided cases ended differently from its first answer.` : "No case has been decided yet."}</span></dt>
              <dd className="whitespace-nowrap text-xl font-semibold">{pct(m.overridden, m.decided)}</dd></div>
            <div className="flex items-start justify-between gap-4 py-3"><dt><span className="font-medium">Proposals the safeguards blocked</span><span className="block text-[14px] text-dim">{m.blockedProposals} of {m.proposals} first proposals broke a rule.</span></dt>
              <dd className="whitespace-nowrap text-xl font-semibold">{pct(m.blockedProposals, m.proposals)}</dd></div>
          </dl>
        </section>
        <section aria-labelledby="rules" className="space-y-2">
          <h2 id="rules" className="text-[17px] font-semibold">Which rules stopped the agent</h2>
          {rules.length === 0 ? <p className="text-dim">No proposal has broken a rule.</p> : (
            <table className="w-full"><caption className="sr-only">Cases per blocking rule</caption><tbody>{rules.map(([id, v]) => <tr key={id} className="border-b border-line">
              <th scope="row" className="py-2 pr-3 text-left font-normal">{RULE[id] ?? id}</th><td aria-hidden className="w-2/5"><div className="grow h-2 rounded-sm bg-bad/70" style={{ width: `${(v / top) * 100}%` }} /></td><td className="w-10 text-right font-medium">{v}</td></tr>)}</tbody></table>)}
          <p className="text-[14px] text-dim">Counted on the agent&apos;s first proposal. One case can break several rules.</p>
        </section>
      </div>

      <section aria-labelledby="agent" className="space-y-1 border-t border-line pt-4">
        <h2 id="agent" className="text-[17px] font-semibold">Agent availability</h2>
        <p>{info.agent === "claude" ? `Live: ${info.model}.` : "Live AI is off. The simulated script answers, and it is labelled everywhere it appears."}</p>
        <p className="text-[14px] text-dim">Last 24 hours: {m.agent.ok24h} runs answered, {m.agent.failed24h} failed.{m.agent.last ? ` Last run ${ago(m.agent.last.created_at)} ago by ${m.agent.last.source === "claude" ? "Claude" : SOURCE.simulated.toLowerCase()}${m.agent.last.ok ? "" : `, which failed: ${m.agent.last.error}`}.` : " No new run since the data was loaded."}</p>
      </section>
    </div>
  );
}
