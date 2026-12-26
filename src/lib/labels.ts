import type { Intent, Issue, Reason, Role, Source, Status } from "./domain/types";

export type Tone = "ok" | "warn" | "bad" | "ai" | "neutral";
export const STATUS: Record<Status, { label: string; tone: Tone }> = {
  received: { label: "No proposal", tone: "neutral" },
  ready: { label: "Ready to approve", tone: "ok" },
  needs_review: { label: "Needs judgement", tone: "warn" },
  blocked: { label: "Blocked", tone: "bad" },
  awaiting_evidence: { label: "Awaiting evidence", tone: "warn" },
  awaiting_clarification: { label: "Awaiting answer", tone: "warn" },
  approved: { label: "Approved", tone: "ok" },
  executed: { label: "Refunded", tone: "ok" },
  rejected: { label: "Closed, no refund", tone: "neutral" },
};
export const ISSUE: Record<Issue, string> = {
  dispute: "Payment dispute", amount: "Wrong amount", message: "Suspicious message", policy: "Outside policy", sources: "Unverified sources",
  identity: "Identity not confirmed", evidence: "Missing evidence", intent: "No clear request",
};
export const INTENT: Record<Intent, string> = {
  refund_request: "Asks for a refund", refund_information: "Asks how refunds work", refund_status: "Asks about an earlier refund",
  complaint_only: "Complaint, no refund asked", unclear: "Unclear what they want", policy_exception: "Asks for an exception",
};
export const REASON: Record<Reason, string> = {
  damaged: "Arrived damaged", wrong_item: "Wrong item", missing_part: "Part missing", not_received: "Never arrived", changed_mind: "Changed their mind", other: "Something else",
};
export const ROLE: Record<Role, string> = { agent: "AI agent", customer: "Customer", reviewer: "Reviewer", supervisor: "Supervisor", admin: "Administrator", auditor: "Auditor" };
export const SOURCE: Record<Source, string> = { claude: "Claude", simulated: "Simulated agent", human: "Set by a person" };
export const REJECT_REASONS = {
  not_requested: "The customer did not ask for a refund",
  outside_policy: "Outside the return policy",
  already_refunded: "Already refunded",
  dispute: "The bank dispute will settle it",
  insufficient_evidence: "Not enough evidence after asking",
  other: "Something else",
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;
export const EVENT: Record<string, string> = {
  "request.received": "Refund request received", "agent.proposed": "AI made a recommendation", "agent.failed": "AI did not return a usable answer",
  "evidence.requested": "Evidence requested", "evidence.received": "Evidence received", "evidence.accepted": "Evidence accepted", "evidence.declined": "Evidence not accepted",
  "clarification.requested": "Question sent to customer", "clarification.received": "Customer answered", "intent.confirmed": "Intent confirmed by a person",
  "amount.corrected": "Amount corrected", "case.escalated": "Escalated", "case.assigned": "Assigned", "exception.granted": "Policy exception granted", "delivery.checked": "Courier check recorded",
  "proposal.rejected": "Closed without refund", "policy.rechecked": "Policy checked again", "refund.approved": "Refund approved", "refund.executed": "Simulated refund recorded",
};
