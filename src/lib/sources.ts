import { clausesFor, type Policy } from "./domain/policy";
import type { CaseBundle } from "./domain/types";
import { dateTime, inr } from "./format";
import { REASON } from "./labels";

export interface SourceItem {
  id: string; title: string; kind: "record" | "claim" | "policy" | "document";
  rows?: [string, string][]; text?: string; picture?: "cracked" | "intact";
}
/** Everything a recommendation can point at, keyed by the same ids the agent's tools hand out. */
export function buildSources(b: CaseBundle, policy: Policy): Record<string, SourceItem> {
  const o = b.order;
  const list: SourceItem[] = [
    { id: "order", title: `Order ${o.id}`, kind: "record", rows: [["Item", o.item], ["Price", inr(o.amount)], ["Category", o.category.replace("_", " ")], ["Status", o.order_status.replace("_", " ")],
      ["Delivered", o.delivered_at ? dateTime(o.delivered_at) : "Not recorded"], ["Customer identity", o.identity_verified ? "Confirmed" : "Not confirmed"]] },
    { id: "payment", title: "Payment", kind: "record", rows: [["Paid", inr(o.amount)], ["When", dateTime(o.paid_at)], ["Status", o.payment_status === "disputed" ? "Disputed with the bank" : "Captured"]] },
    { id: "message", title: "Customer message", kind: "claim", text: b.case.message, rows: [["Reason chosen", REASON[b.case.reason]], ["Sent", dateTime(b.case.requested_at)]] },
    ...b.refunds.map((r, i): SourceItem => ({ id: `refund:${i + 1}`, title: "Refund on this order", kind: "record",
      rows: [["Amount", inr(r.amount)], ["When", dateTime(r.executed_at)], ["Case", r.case_id ?? "Before this system"], ["Type", "Simulated"]] })),
    ...clausesFor(policy.rules).map((c): SourceItem => ({ id: `policy:${c.id}`, title: `${c.id}: ${c.title}`, kind: "policy", text: c.text, rows: [["Policy version", policy.version]] })),
    ...b.evidence.map((e, i): SourceItem => ({ id: `evidence:${i + 1}`, title: e.label, kind: "document", text: e.description, picture: e.picture,
      rows: [["Received", dateTime(e.received_at)], ["Checked by a person", e.status === "received" ? "Not yet" : e.status], ["Note", "Synthetic drawing standing in for a photo"]] })),
  ];
  return Object.fromEntries(list.map((x) => [x.id, x]));
}
