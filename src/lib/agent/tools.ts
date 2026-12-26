import { clausesFor } from "../domain/policy";
import type { AgentContext } from "./schema";

/**
 * The agent's only access to data. All four are read-only, take no arguments and are bound to one case,
 * so a message cannot talk the model into reading another customer's order.
 */
export const TOOLS = {
  get_order: "The order on this case: item, price, delivery and identity status.",
  get_payment_history: "The payment for this order and every earlier refund on it.",
  get_policy: "The refund policy clauses in force now.",
  get_evidence: "Photos or documents the customer has sent, and whether a person has checked them.",
} as const;
export type ToolName = keyof typeof TOOLS;

export function runTool(name: ToolName, c: AgentContext): { output: unknown; sources: string[] } {
  const o = c.order;
  switch (name) {
    case "get_order":
      return { sources: ["order"], output: { source_id: "order", item: o.item, category: o.category, price_inr: o.amount / 100, order_status: o.order_status,
        delivered_at: o.delivered_at, customer_identity_confirmed: o.identity_verified, request_received_at: c.requestedAt, reason_customer_selected: c.reason } };
    case "get_payment_history": {
      const refunds = c.refunds.map((r, i) => ({ source_id: `refund:${i + 1}`, amount_inr: r.amount / 100, date: r.executed_at }));
      return { sources: ["payment", ...refunds.map((r) => r.source_id)], output: { payment: { source_id: "payment", paid_inr: o.amount / 100, status: o.payment_status }, earlier_refunds: refunds } };
    }
    case "get_policy": {
      const clauses = clausesFor(c.policy.rules).map((x) => ({ source_id: `policy:${x.id}`, title: x.title, text: x.text }));
      return { sources: clauses.map((x) => x.source_id), output: { version: c.policy.version, clauses } };
    }
    case "get_evidence": {
      const items = c.evidence.map((e, i) => ({ source_id: `evidence:${i + 1}`, label: e.label, description: e.description, checked_by_person: e.status }));
      return { sources: items.map((x) => x.source_id), output: { items } };
    }
  }
}
