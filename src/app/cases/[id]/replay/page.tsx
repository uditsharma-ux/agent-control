import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Replay, type ReplayStep } from "@/components/replay";
import type { StoredTrace } from "@/lib/domain/types";
import { dateTime, inr } from "@/lib/format";
import { EVENT, INTENT } from "@/lib/labels";
import { getCase } from "@/lib/service";
import { currentActor } from "@/lib/session";

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: `Replay ${(await params).id}` }; }

const TOOL: Record<string, string> = { get_order: "Read the order", get_payment_history: "Read the payment and refunds", get_policy: "Read the policy", get_evidence: "Looked for evidence" };
function summary(t: StoredTrace) {
  const o = (t.output ?? {}) as Record<string, any>;
  if (t.kind === "intent") return `${INTENT[o.intent as keyof typeof INTENT] ?? o.intent}. ${o.because ?? ""}`;
  if (t.kind === "recommendation") return o.action === "refund" ? `Recommended refunding ${inr(Number(o.amount))}.` : `Recommended: ${String(o.action).replaceAll("_", " ")}.`;
  if (t.kind === "validation") return o.not_retrieved?.length ? `Cited sources it never read: ${o.not_retrieved.join(", ")}.` : "Every cited source was one the agent had read.";
  if (t.kind === "policy") { const bad = (o.checks ?? []).filter((c: any) => c.status !== "pass"); return bad.length ? bad.map((c: any) => c.detail).join(" ") : "Every check passed."; }
  if (t.kind === "error") return String(o.error ?? "The run stopped.");
  return t.name === "get_payment_history" ? `${(o.earlier_refunds ?? []).length} earlier ${(o.earlier_refunds ?? []).length === 1 ? "refund" : "refunds"} found.` : t.name === "get_policy" ? `Policy ${o.version}, ${(o.clauses ?? []).length} clauses.`
    : t.name === "get_evidence" ? `${(o.items ?? []).length} items.` : "Order record returned.";
}

export default async function ReplayPage({ params }: Props) {
  const { id } = await params;
  await currentActor();
  const b = await getCase(id);
  if (!b) notFound();
  // Agent runs and the audit record, merged in the order they happened.
  const traces = b.traces.map((t) => ({ at: t.created_at, order: 0, step: {
    key: `t${t.id}`, who: t.kind === "policy" || t.kind === "validation" ? "safeguard" : "agent", title: t.kind === "tool" ? TOOL[t.name] ?? t.name : t.name,
    summary: summary(t), when: dateTime(t.created_at), ms: t.duration_ms, failed: !t.ok && t.kind === "error", input: t.input ?? undefined, output: t.output ?? undefined } as ReplayStep }));
  const events = b.events.filter((e) => e.type !== "agent.proposed").map((e) => ({ at: e.created_at, order: e.type === "request.received" ? -1 : 1, step: {
    key: `e${e.id}`, who: e.actor_role === "agent" ? "agent" : e.actor_role === "customer" || e.type === "request.received" ? "customer" : "person",
    title: EVENT[e.type] ?? e.type, summary: [e.actor_role === "agent" || e.actor_role === "customer" ? "" : `By ${e.actor_name}.`, String(e.detail.note ?? e.detail.message ?? e.detail.error ?? "")].filter(Boolean).join(" "),
    when: dateTime(e.created_at), ms: null, failed: e.type === "agent.failed", output: Object.keys(e.detail).length ? e.detail : undefined } as ReplayStep }));
  const first = events.filter((e) => e.order < 0), rest = [...traces, ...events.filter((e) => e.order >= 0)].sort((x, y) => x.at.localeCompare(y.at) || x.order - y.order);
  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-x-3">
        <Link href={`/cases/${id}`} aria-label="Back to the case" className="-ml-2 grid size-10 place-items-center rounded-md text-dim hover:bg-surface hover:text-ink"><ArrowLeft aria-hidden size={19} /></Link>
        <h1 className="text-2xl font-semibold">Agent replay</h1><p className="text-dim">{id}, {b.order.item}</p>
      </div>
      <p className="max-w-[75ch] text-dim">What was read, recommended, checked and decided. This records actions and results, not the model&apos;s private reasoning. {b.proposals[0]?.source === "simulated" && "These agent steps came from the simulated script."}</p>
      <Replay steps={[...first, ...rest].map((x) => x.step)} />
    </div>
  );
}
