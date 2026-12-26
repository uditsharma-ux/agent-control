import { ArrowLeft, ChevronDown, History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DecisionPanel, EvidenceReview } from "@/components/decision";
import { EvidencePicture } from "@/components/evidence-picture";
import { AssignSelect } from "@/components/queue-keys";
import { SourceChip, SourceProvider } from "@/components/sources";
import { Chip, Heading, StatusChip, ToneIcon } from "@/components/ui";
import { canAct, canApprove } from "@/lib/domain/permissions";
import { DEFAULT_POLICY } from "@/lib/domain/policy";
import type { AuditEvent, CaseBundle } from "@/lib/domain/types";
import { date, dateTime, inr } from "@/lib/format";
import { EVENT, INTENT, REASON, REJECT_REASONS, SOURCE, type RejectReason, type Tone } from "@/lib/labels";
import { currentProposal, getCase, listPolicies, systemInfo } from "@/lib/service";
import { currentActor } from "@/lib/session";
import { buildSources } from "@/lib/sources";

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await params).id }; }

export default async function CasePage({ params }: Props) {
  const { id } = await params;
  const actor = await currentActor();
  const [b, policies, info] = await Promise.all([getCase(id), listPolicies(), systemInfo()]);
  if (!b) notFound();
  const closed = !!b.case.closed_at;
  // A closed case is shown against the policy it was decided under.
  const policy = policies.find((v) => (closed ? v.version === b.policyRun?.policy_version : v.status === "published")) ?? DEFAULT_POLICY;
  const o = b.order, p = currentProposal(b), ai = b.proposals.findLast((x) => x.source !== "human");
  const refunded = b.refunds.filter((r) => r.case_id !== b.case.id).reduce((n, r) => n + r.amount, 0);
  const amount = p?.amount ?? 0;
  const supervisorOnly = !!b.case.escalated_at || !!b.case.exception || amount > policy.rules.escalateAbove;
  const act = canAct(actor), approve = canApprove(actor, amount, supervisorOnly);
  const windowFails = b.policyRun?.checks.some((c) => c.id === "window" && c.status !== "pass") ?? false;
  const staff = info.actors.filter((a) => a.role === "reviewer" || a.role === "supervisor");
  const verified: [string, string][] = [
    [`Paid ${inr(o.amount)}`, "payment"],
    [o.delivered_at ? `Delivered ${date(o.delivered_at)}` : `Not delivered, ${o.order_status.replace("_", " ")}`, "order"],
    ...b.refunds.map((r, i): [string, string] => [`${inr(r.amount)} refunded ${date(r.executed_at)}`, `refund:${i + 1}`]),
    [o.identity_verified ? "Customer identity confirmed" : "Customer identity not confirmed", "order"],
    ...b.evidence.flatMap((e, i): [string, string][] => (e.status === "accepted" ? [["A person confirmed the photo shows the problem", `evidence:${i + 1}`]] : [])),
  ];
  const interpretations = ai?.claims.filter((c) => c.kind === "interpretation") ?? [];
  const otherClaims = ai?.claims.filter((c) => c.kind !== "interpretation") ?? [];
  const missing = [
    ...(b.policyRun?.checks.filter((c) => c.id === "evidence" && c.status === "block").map((c) => c.detail) ?? []),
    ...(ai?.uncertainties ?? []),
  ];
  return (
    <SourceProvider sources={buildSources(b, policy)}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href="/queue" aria-label="Back to the review queue" className="-ml-2 grid size-10 place-items-center rounded-md text-dim hover:bg-surface hover:text-ink"><ArrowLeft aria-hidden size={19} /></Link>
          <h1 className="text-2xl font-semibold">{o.item}</h1><StatusChip status={b.case.status} />{b.case.escalated_at && <Chip tone="warn">Escalated</Chip>}
          <p className="text-dim">{b.case.id}, {o.customer_name}</p>
          <Link href={`/cases/${b.case.id}/replay`} className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-md border border-line px-3 hover:bg-surface"><History aria-hidden size={16} />Agent replay</Link>
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-2 2xl:grid-cols-[290px_minmax(0,1fr)_400px]">
          <section aria-labelledby="decision" className="rounded-lg bg-surface p-5 2xl:sticky 2xl:top-5 2xl:order-3">
            <DecisionPanel id={b.case.id} version={b.case.version} status={b.case.status} message={b.case.message} customer={o.customer_name} item={o.item}
              paid={o.amount} refunded={refunded} proposal={p} checks={b.policyRun?.checks ?? []} evidence={b.evidence}
              mayAct={act.ok ? null : act.why} mayApprove={approve.ok ? null : approve.why} asked={!!b.case.evidence_requested_at} outcome={outcome(b)}
              intent={b.case.intent} escalated={!!b.case.escalated_at} supervisor={actor.role === "supervisor"}
              mayException={actor.role === "supervisor" && policy.rules.exceptionsAllowed && windowFails && !b.case.exception} />
          </section>

          <div className="space-y-8 lg:row-span-2 2xl:order-2 2xl:row-span-1">
            <section aria-labelledby="ai" className="space-y-2">
              <Heading id="ai">What the agent recommends</Heading>
              {!ai ? <p className="text-dim">The agent has not returned a usable recommendation.</p> : (
                <div className="space-y-3 rounded-lg border border-ai/35 bg-ai/7 p-4">
                  <div className="flex flex-wrap items-center gap-2"><Chip tone="ai">{ai.source === "claude" ? ai.model ?? SOURCE.claude : SOURCE[ai.source]}</Chip>
                    <span className="font-semibold">{ai.action === "refund" ? `Refund ${inr(ai.amount)}` : { request_evidence: "Ask for evidence", no_refund: "No refund", request_clarification: "Ask what they want", escalate: "Escalate to a person" }[ai.action]}</span>
                    <span className="text-[14px] text-dim">Says its confidence is {ai.confidence}</span></div>
                  <p className="break-words">{ai.rationale}</p>
                  {ai.policy_refs.length > 0 && <p className="flex flex-wrap items-center gap-1.5 text-[14px] text-dim">Cites {ai.policy_refs.map((r) => <SourceChip key={r} id={`policy:${r}`} />)}</p>}
                  {ai.source === "simulated" && <p className="text-[13px] text-dim">A script, not an AI model. It makes careless mistakes on purpose so there is something to catch.</p>}
                </div>
              )}
              {ai?.reply_draft && <details className="rounded-md border border-line"><summary className="flex list-none items-center justify-between px-3 py-2 [&::-webkit-details-marker]:hidden">Draft reply to the customer<ChevronDown aria-hidden size={16} className="text-dim" /></summary>
                <p className="border-t border-line px-3 py-2 break-words">{ai.reply_draft}<span className="mt-1 block text-[13px] text-dim">A draft. Nothing is sent.</span></p></details>}
            </section>

            <section aria-labelledby="ledger" className="space-y-3">
              <Heading id="ledger">What is known, and how well</Heading>
              <Ledger title="Verified in the records" tone="ok">{verified.map(([t, s], i) => <li key={i} className="flex items-start justify-between gap-3"><span>{t}</span><SourceChip id={s} /></li>)}</Ledger>
              <Ledger title="The customer says" tone="warn"><li className="flex items-start justify-between gap-3"><span className="break-words">“{b.case.message}”</span><SourceChip id="message" /></li></Ledger>
              <Ledger title="The agent's statements" tone="ai">
                {[...otherClaims, ...interpretations].map((c, i) => <li key={i} className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0 flex-1">{c.statement}{c.kind === "interpretation" && <span className="text-dim"> (its reading)</span>}</span>
                  <span className="flex gap-1">{c.sources.length ? c.sources.map((s) => <SourceChip key={s} id={s} />) : <span className="text-[13px] text-bad">No source</span>}</span></li>)}
                {!ai?.claims.length && <li className="text-dim">None.</li>}
              </Ledger>
              <Ledger title="Missing or unconfirmed" tone="bad">{missing.length ? missing.map((m, i) => <li key={i}>{m}</li>) : <li className="text-dim">Nothing identified. That is not proof that nothing is missing.</li>}</Ledger>
            </section>

            {b.evidence.length > 0 && (
              <section id="evidence" aria-labelledby="ev" className="scroll-mt-5 space-y-3">
                <Heading id="ev">Customer evidence</Heading>
                {b.evidence.map((e) => (
                  <div key={e.id} className="step-in grid gap-4 sm:grid-cols-2">
                    <EvidencePicture kind={e.picture} />
                    <div className="space-y-2"><div className="font-medium">{e.label}</div><p className="text-[14px] text-dim">Received {dateTime(e.received_at)}. This is a drawing standing in for a photo.</p>
                      {e.status === "received" && !closed ? <EvidenceReview id={b.case.id} version={b.case.version} evidenceId={e.id} blocked={act.ok ? null : act.why} />
                        : <Chip tone={e.status === "accepted" ? "ok" : e.status === "declined" ? "bad" : "neutral"}>{e.status === "accepted" ? "Shows the damage" : e.status === "declined" ? "Does not show the damage" : "Not checked"}</Chip>}</div>
                  </div>
                ))}
              </section>
            )}

            <section id="checks" aria-labelledby="checks-h" className="scroll-mt-5 space-y-2">
              <Heading id="checks-h">Safeguards</Heading>
              <p className="text-[14px] text-dim">Plain code, not AI. Policy {b.policyRun?.policy_version ?? policy.version}. Checked again at the moment of approval.</p>
              <ul className="divide-y divide-line border-y border-line">
                {b.policyRun?.checks.map((c) => {
                  const tone: Tone = c.status === "pass" ? "ok" : c.status === "review" ? "warn" : "bad";
                  return <li key={c.id}><details className="group" open={c.status === "block"}><summary className="flex list-none items-start gap-3 py-3 hover:bg-surface [&::-webkit-details-marker]:hidden"><ToneIcon tone={tone} className="mt-0.5" />
                    <span className="min-w-0 flex-1"><span className="font-medium">{c.label}</span><span className="block text-[14px] text-dim">{c.detail}</span></span>
                    <Chip tone={tone}>{c.status === "pass" ? "Passed" : c.status === "review" ? "Your call" : "Blocks refund"}</Chip><ChevronDown aria-hidden size={16} className="mt-1 shrink-0 text-dim group-open:rotate-180" /></summary>
                    <p className="pb-3 pl-[30px] text-[14px]">Rule: {c.rule} {c.clause && <SourceChip id={`policy:${c.clause}`} />}</p></details></li>;
                })}
              </ul>
            </section>
          </div>

          <div className="space-y-8 2xl:order-1">
            <section aria-labelledby="req" className="space-y-2">
              <Heading id="req">Customer request</Heading>
              <blockquote className="break-words text-[17px] leading-snug">“{b.case.message}”</blockquote>
              <dl className="space-y-1 text-[14px]"><Row k="Reason chosen">{REASON[b.case.reason]}</Row>
                <Row k="Intent"><span className={b.case.intent === "refund_request" ? "" : "text-warn"}>{b.case.intent ? INTENT[b.case.intent] : "Not assessed"}</span></Row></dl>
              {b.case.exception && <p className="rounded-md bg-warn/10 p-3 text-[14px]">Exception recorded by {b.case.exception.by}: “{b.case.exception.reason}”</p>}
              {b.case.escalation_reason && <p className="rounded-md bg-warn/10 p-3 text-[14px]">Escalated: “{b.case.escalation_reason}”</p>}
            </section>
            <section aria-labelledby="money" className="space-y-2">
              <Heading id="money">Money limits</Heading>
              <dl className="divide-y divide-line border-y border-line text-[14px]">
                <Row k="Paid" line>{inr(o.amount)}</Row><Row k="Already refunded" line>{inr(refunded)}</Row><Row k="Left on this order" line>{inr(o.amount - refunded)}</Row>
                <Row k="Limit per case" line>{inr(policy.rules.maxRefundPerCase)}</Row><Row k="Your approval limit" line>{actor.approval_limit ? inr(actor.approval_limit) : "Cannot approve"}</Row>
                <Row k="Proposed" line><span className={amount > o.amount - refunded ? "font-semibold text-bad" : "font-semibold"}>{amount ? inr(amount) : "No refund"}</span></Row>
              </dl>
              <p className="text-[13px] text-dim">What is left is a ceiling. It is not what the customer is owed.</p>
            </section>
            <section aria-labelledby="order" className="space-y-2">
              <Heading id="order">Order and payment</Heading>
              <p className="flex flex-wrap gap-1.5"><SourceChip id="order" /><SourceChip id="payment" />{b.refunds.map((r, i) => <SourceChip key={r.id} id={`refund:${i + 1}`} />)}</p>
              {!closed && <AssignSelect id={b.case.id} version={b.case.version} assignee={b.case.assigned_to} disabled={!act.ok} staff={actor.role === "reviewer" ? staff.filter((s) => s.id === actor.id || s.id === b.case.assigned_to) : staff} />}
            </section>
            <section aria-labelledby="hist" className="space-y-3"><Heading id="hist">History</Heading><Timeline b={b} />
              <p className={`text-[13px] ${b.historyIntact ? "text-dim" : "text-bad"}`}>{b.historyIntact ? "Entries cannot be edited. No tampering found." : "This history was changed outside the app. Do not rely on it."}</p></section>
          </div>
        </div>
      </div>
    </SourceProvider>
  );
}

const Row = ({ k, children, line }: { k: string; children: React.ReactNode; line?: boolean }) => (
  <div className={`flex justify-between gap-3 ${line ? "py-1.5" : ""}`}><dt className="text-dim">{k}</dt><dd className="text-right">{children}</dd></div>
);
const EDGE = { ok: "text-ok", warn: "text-warn", ai: "text-ai", bad: "text-bad" } as const;
function Ledger({ title, tone, children }: { title: string; tone: keyof typeof EDGE; children: React.ReactNode }) {
  return <div className="grid gap-x-5 gap-y-1 border-t border-line pt-3 sm:grid-cols-[150px_minmax(0,1fr)]"><h3 className={`text-[14px] font-medium ${EDGE[tone]}`}>{title}</h3><ul className="space-y-2 text-[14px]">{children}</ul></div>;
}
function outcome(b: CaseBundle) {
  const e = b.events.at(-1);
  const done = b.events.findLast((x) => x.type === "refund.executed" || x.type === "proposal.rejected") ?? e;
  if (b.case.status === "executed") return `${inr(Number(done?.detail.amount))} refunded by ${done?.actor_name}. Simulated: no real money moved.`;
  if (b.case.status === "rejected") return `Closed by ${done?.actor_name}: ${REJECT_REASONS[done?.detail.reason as RejectReason]?.toLowerCase()}.${done?.detail.note ? ` “${done.detail.note}”` : ""}`;
  return null;
}
function describe(e: AuditEvent) {
  const d = e.detail as Record<string, string | number | undefined>;
  if (e.type === "agent.proposed") return d.action === "refund" ? `Refund ${inr(Number(d.amount))}` : String(d.action).replaceAll("_", " ");
  if (e.type === "amount.corrected") return `${inr(Number(d.from))} to ${inr(Number(d.to))}. “${d.note}”`;
  if (e.type === "proposal.rejected") return REJECT_REASONS[d.reason as RejectReason];
  if (e.type === "refund.executed") return inr(Number(d.amount));
  if (e.type === "case.assigned") return String(d.to);
  return String(d.note ?? d.message ?? d.error ?? "");
}
/** One timeline: order facts first, then the recorded history. */
function Timeline({ b }: { b: CaseBundle }) {
  const o = b.order;
  const facts = [
    { at: o.placed_at, title: "Order placed", sub: inr(o.amount) },
    ...(o.delivered_at ? [{ at: o.delivered_at, title: "Delivered", sub: "" }] : []),
    ...b.refunds.filter((r) => r.case_id !== b.case.id).map((r) => ({ at: r.executed_at, title: "Earlier refund", sub: inr(r.amount) })),
    { at: b.case.requested_at, title: "Refund requested", sub: "" },
  ].sort((x, y) => x.at.localeCompare(y.at)).map((f) => ({ ...f, when: date(f.at), dot: "bg-[#4a5368]" }));
  const events = b.events.filter((e) => e.type !== "request.received").map((e) => ({ title: EVENT[e.type] ?? e.type, sub: describe(e), when: `${dateTime(e.created_at)}${e.actor_role === "agent" || e.actor_role === "customer" ? "" : `, ${e.actor_name}`}`,
    dot: e.actor_role === "agent" ? "bg-ai" : e.type === "refund.executed" ? "bg-ok" : "bg-ink" }));
  return (
    <ol className="space-y-3 border-l border-line pl-4">
      {[...facts, ...events].map((x, i) => (
        <li key={i} className="relative text-[14px]"><span aria-hidden className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full ring-4 ring-canvas ${x.dot}`} />
          <div className="font-medium">{x.title}</div>{x.sub && <div className="break-words">{x.sub}</div>}<div className="text-dim">{x.when}</div></li>))}
    </ol>
  );
}
