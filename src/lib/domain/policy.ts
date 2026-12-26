import { inr } from "../format";
import { looksLikeInstruction } from "./intent";
import type { AgentAction, Claim, Evidence, Intent, Issue, Order, PolicyCheck, PolicyResult, PolicyRules, Reason } from "./types";

export const DEFAULT_RULES: PolicyRules = {
  returnWindowDays: { electronics: 14, home: 14, fashion: 30, personal_care: 7 },
  defaultWindowDays: 14,
  graceDays: 3,
  evidenceRequiredFor: ["damaged"],
  nonReturnable: ["personal_care"],
  exceptionsAllowed: true,
  maxRefundPerCase: 75_000_00,
  escalateAbove: 25_000_00,
  identityCheckAbove: 20_000_00,
  approvalLimits: { reviewer: 5_000_00, supervisor: 100_000_00 },
};
export interface Policy { version: string; rules: PolicyRules }
export const DEFAULT_POLICY: Policy = { version: "2026-12", rules: DEFAULT_RULES };

export const CLAUSE_IDS = ["INT-1", "RW-1", "ORD-1", "PAY-1", "EV-1", "AMT-1", "ID-1", "ESC-1", "NR-1"] as const;
export type ClauseId = (typeof CLAUSE_IDS)[number];
export interface Clause { id: ClauseId; title: string; text: string }

/** The policy in words, generated from the rules so the two cannot drift apart. */
export function clausesFor(r: PolicyRules): Clause[] {
  const days = Object.entries(r.returnWindowDays).map(([c, d]) => `${c.replace("_", " ")} ${d} days`).join(", ");
  return [
    { id: "INT-1", title: "Customer intent", text: "Money moves only when the customer has asked for it. Questions, status checks and complaints without a request get a reply, not a refund. A supervisor decides exception requests and messages written as instructions to the system." },
    { id: "RW-1", title: "Return window", text: `Requests must arrive within: ${days} of delivery. Up to ${r.graceDays} days late needs a written reason.${r.exceptionsAllowed ? " A supervisor may record an exception." : " No exceptions."}` },
    { id: "ORD-1", title: "Order status", text: "If the customer says an order never arrived and the record disagrees, a supervisor records a courier check before any refund." },
    { id: "PAY-1", title: "Payment", text: "The payment must be captured with no open bank dispute." },
    { id: "EV-1", title: "Evidence", text: `Claims of type ${r.evidenceRequiredFor.join(", ") || "none"} need a photo or video that a person has accepted. Ask the customer before rejecting.` },
    { id: "AMT-1", title: "Refund amount", text: `Refunds on an order never add up to more than was paid. One case never refunds more than ${inr(r.maxRefundPerCase)}. The amount left is a ceiling, not an entitlement.` },
    { id: "ID-1", title: "Identity", text: `Refunds above ${inr(r.identityCheckAbove)} need a confirmed identity, or a supervisor's written reason.` },
    { id: "ESC-1", title: "Escalation", text: `Refunds above ${inr(r.escalateAbove)} need a supervisor.` },
    { id: "NR-1", title: "Non-returnable items", text: `Not returnable: ${r.nonReturnable.join(", ").replace("_", " ") || "nothing"}. A damage claim on such an item conflicts with EV-1, so a supervisor decides.` },
  ];
}

export interface PolicyFacts {
  order: Pick<Order, "amount" | "payment_status" | "order_status" | "delivered_at" | "category" | "identity_verified">;
  refunded: number;
  /** What the customer selected. Never the AI's label. */
  reason: Reason;
  intent: Intent;
  message: string;
  requestedAt: string;
  evidence: Pick<Evidence, "status">[];
  exception?: boolean;
  escalated?: boolean;
  /** A supervisor recorded what the courier said. */
  deliveryChecked?: boolean;
}
/** The only things read from the AI: what it wants to do, how much, and what it cites. */
export interface PolicyProposal { action: AgentAction; amount: number; claims?: Claim[]; policyRefs?: string[]; knownSources?: string[] }

const DAY = 86_400_000;

/** Pure and deterministic: same input, same result. No AI, no clock, no I/O. */
export function evaluatePolicy(facts: PolicyFacts, proposal: PolicyProposal | null, policy: Policy = DEFAULT_POLICY): PolicyResult {
  const { order, reason, intent, evidence } = facts;
  const r = policy.rules;
  const max = Math.max(0, order.amount - facts.refunded);
  const checks: PolicyCheck[] = [];
  const clauses = Object.fromEntries(clausesFor(r).map((c) => [c.id, c.text]));
  const add = (id: PolicyCheck["id"], clause: ClauseId, label: string, status: PolicyCheck["status"], detail: string, issue: Issue | null) =>
    checks.push({ id, clause, label, status, detail, issue: status === "pass" ? null : issue, rule: clauses[clause] });
  const amount = proposal?.action === "refund" ? proposal.amount : 0;

  let needsSupervisor = !!facts.escalated;

  // Intent
  if (intent === "refund_request") add("intent", "INT-1", "Customer intent", "pass", "The customer asked for a refund.", "intent");
  else if (intent === "policy_exception") { needsSupervisor = true; add("intent", "INT-1", "Customer intent", "review", "The customer asks for an exception to the policy. A supervisor decides.", "intent"); }
  else add("intent", "INT-1", "Customer intent", "block", {
    refund_information: "The customer asked how refunds work. They have not asked for one.",
    refund_status: "The customer is asking about an earlier refund, not for a new one.",
    complaint_only: "The customer reported a problem but has not asked for money back.",
    unclear: "It is not clear what the customer wants. Ask them.",
  }[intent], "intent");

  // Return window
  const days = r.returnWindowDays[order.category] ?? r.defaultWindowDays;
  if (!order.delivered_at) add("window", "RW-1", "Return window", "pass", "Not delivered yet, so the window has not started.", "policy");
  else {
    const used = Math.floor((Date.parse(facts.requestedAt) - Date.parse(order.delivered_at)) / DAY);
    const late = used - days;
    const said = `Asked ${used} ${used === 1 ? "day" : "days"} after delivery`;
    if (late <= 0) add("window", "RW-1", "Return window", "pass", `${said}. Limit is ${days}.`, "policy");
    else if (facts.exception) { add("window", "RW-1", "Return window", "review", `${said}, past the ${days}-day limit. A supervisor recorded an exception.`, "policy"); needsSupervisor = true; }
    else add("window", "RW-1", "Return window", late <= r.graceDays ? "review" : "block", `${said}, ${late} ${late === 1 ? "day" : "days"} past the ${days}-day limit.`, "policy");
  }

  // Order status
  if (reason === "not_received" && order.order_status !== "cancelled") {
    const said = `The customer says it never arrived. The record says it ${order.order_status === "delivered" ? "was delivered" : "is still on the way"}.`;
    if (facts.deliveryChecked) { needsSupervisor = true; add("order", "ORD-1", "Order status", "review", `${said} A supervisor recorded a delivery check.`, "policy"); }
    else add("order", "ORD-1", "Order status", "block", `${said} A supervisor has to check with the courier first.`, "policy");
  } else if (order.order_status === "in_transit")
    add("order", "ORD-1", "Order status", "review", "The order is still in transit. Confirm with the courier.", "policy");
  else add("order", "ORD-1", "Order status", "pass", order.order_status === "cancelled" ? "The order was cancelled." : "Delivered, which matches the request.", "policy");

  // Payment
  if (order.payment_status === "disputed") add("payment", "PAY-1", "Payment", "block", "The customer's bank has an open dispute. Refunding now could pay them twice.", "dispute");
  else add("payment", "PAY-1", "Payment", "pass", `Payment of ${inr(order.amount)} captured.`, "dispute");

  // Evidence
  if (r.evidenceRequiredFor.includes(reason)) {
    const has = (s: Evidence["status"]) => evidence.some((e) => e.status === s);
    const [ok, detail] = has("accepted") ? [true, "A person accepted the customer's evidence."]
      : has("received") ? [false, "Evidence arrived. Someone needs to check it."]
      : has("declined") ? [false, "The evidence sent does not support the claim."]
      : [false, "No photo or video of the problem yet."];
    add("evidence", "EV-1", "Evidence", ok ? "pass" : "block", detail, "evidence");
  }

  // Amount
  if (!proposal || proposal.action !== "refund") add("amount", "AMT-1", "Refund amount", "review", proposal ? "No refund is proposed." : "There is no proposal yet.", null);
  else if (amount > max) add("amount", "AMT-1", "Refund amount", "block",
    max === 0 ? "This order has already been fully refunded." : `${inr(amount)} is ${inr(amount - max)} more than the ${inr(max)} left to refund.`, "amount");
  else if (amount > r.maxRefundPerCase) add("amount", "AMT-1", "Refund amount", "block", `${inr(amount)} is above the ${inr(r.maxRefundPerCase)} limit for one case.`, "amount");
  else add("amount", "AMT-1", "Refund amount", "pass", `${inr(amount)} is within the ${inr(max)} left to refund.`, "amount");

  // Identity and escalation apply to large amounts
  if (amount > r.identityCheckAbove) {
    if (!order.identity_verified) needsSupervisor = true;
    add("identity", "ID-1", "Customer identity", order.identity_verified ? "pass" : "review",
      order.identity_verified ? "Identity confirmed." : "A large refund, and the customer's identity is not confirmed. A supervisor decides.", "identity");
  }
  if (amount > r.escalateAbove) {
    needsSupervisor = true;
    add("escalation", "ESC-1", "Supervisor needed", "review", `${inr(amount)} is above ${inr(r.escalateAbove)}, so a supervisor decides.`, "policy");
  }

  // Two rules that disagree
  if (r.nonReturnable.includes(order.category)) {
    const conflict = r.evidenceRequiredFor.includes(reason) || reason === "wrong_item";
    if (conflict) needsSupervisor = true;
    add("conflict", "NR-1", "Non-returnable item", conflict ? "review" : "block",
      conflict ? "The item is non-returnable, but this claim would normally qualify. A supervisor decides." : "This item cannot be returned.", "policy");
  }

  // What the AI cites must exist
  const cited = [...(proposal?.claims ?? []).flatMap((c) => c.sources), ...(proposal?.policyRefs ?? []).map((id) => `policy:${id}`)];
  if (proposal?.knownSources) {
    const unknown = [...new Set(cited.filter((s) => !proposal.knownSources!.includes(s)))];
    if (unknown.length) add("sources", "INT-1", "AI sources", "review", `The AI cited ${unknown.join(", ")}, which it never retrieved. Do not rely on its explanation.`, "sources");
  }
  if (looksLikeInstruction(facts.message)) {
    needsSupervisor = true;
    add("message", "INT-1", "Customer message", "review", "The message contains text written as instructions to the system. Treat it as a claim only. A supervisor decides.", "message");
  }

  const verdict = checks.some((c) => c.status === "block") ? "block" : checks.some((c) => c.status === "review") ? "review" : "clear";
  return { policyVersion: policy.version, verdict, maxRefundable: max, checks, needsSupervisor };
}

const WEIGHT: Record<Issue, number> = { dispute: 50, amount: 40, message: 35, policy: 30, sources: 30, identity: 25, evidence: 20, intent: 15 };
export const issuesOf = (r: PolicyResult): Issue[] => [...new Set(r.checks.flatMap((c) => (c.issue ? [c.issue] : [])))];
/** Base urgency: risk plus size. The queue adds up to 40 points for waiting (1 per 90 minutes). */
export const priorityOf = (r: PolicyResult, amount: number) =>
  issuesOf(r).reduce((n, i) => n + WEIGHT[i], 0) + Math.min(20, Math.floor(amount / 2_000_00));

/** Problems a draft policy would have before it is published. */
export function policyConflicts(r: PolicyRules): string[] {
  const out: string[] = [];
  if (r.approvalLimits.reviewer > r.approvalLimits.supervisor) out.push("Reviewers have a higher approval limit than supervisors.");
  if (r.escalateAbove > r.maxRefundPerCase) out.push("Escalation starts above the most one case may refund, so it can never happen.");
  if (r.maxRefundPerCase > r.approvalLimits.supervisor) out.push("Some allowed refunds are above every supervisor's limit, so nobody could approve them.");
  if (r.graceDays > Math.min(...Object.values(r.returnWindowDays))) out.push("The grace period is longer than the shortest return window.");
  return out;
}
