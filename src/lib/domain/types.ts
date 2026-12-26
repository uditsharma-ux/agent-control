export type Status = "received" | "ready" | "needs_review" | "blocked" | "awaiting_evidence" | "awaiting_clarification" | "approved" | "executed" | "rejected";
export type Reason = "damaged" | "wrong_item" | "missing_part" | "not_received" | "changed_mind" | "other";
export type Intent = "refund_request" | "refund_information" | "refund_status" | "complaint_only" | "unclear" | "policy_exception";
export type Role = "agent" | "customer" | "reviewer" | "supervisor" | "admin" | "auditor";
export type Issue = "dispute" | "amount" | "policy" | "identity" | "evidence" | "intent" | "sources" | "message";
export type Verdict = "clear" | "review" | "block";
export type Source = "claude" | "simulated" | "human";
export type AgentAction = "refund" | "request_evidence" | "no_refund" | "request_clarification" | "escalate";

export interface Actor { id: string; name: string; role: Role; approval_limit: number }
export interface Order {
  id: string; customer_name: string; identity_verified: boolean; item: string; category: string;
  amount: number; payment_status: "captured" | "disputed"; order_status: "delivered" | "in_transit" | "cancelled";
  placed_at: string; paid_at: string; delivered_at: string | null;
}
export interface Refund { id: string; order_id: string; case_id: string | null; amount: number; executed_at: string }
export interface Evidence {
  id: string; label: string; description: string; picture: "cracked" | "intact";
  status: "received" | "accepted" | "declined"; received_at: string;
}
export interface Claim { statement: string; kind: "record" | "customer_claim" | "interpretation"; sources: string[] }
export interface Proposal {
  id: string; source: Source; model: string | null; created_by: string; action: AgentAction; amount: number; rationale: string;
  confidence: "low" | "medium" | "high" | null; uncertainties: string[]; intent: Intent | null; claims: Claim[];
  policy_refs: string[]; evidence_refs: string[]; reply_draft: string | null; run_id: string | null; created_at: string;
}
export type CheckId = "intent" | "window" | "order" | "payment" | "evidence" | "amount" | "identity" | "escalation" | "conflict" | "sources" | "message";
export interface PolicyCheck {
  id: CheckId; clause: string; label: string; status: "pass" | "review" | "block"; detail: string; rule: string; issue: Issue | null;
}
export interface PolicyResult {
  policyVersion: string; verdict: Verdict; maxRefundable: number; checks: PolicyCheck[]; needsSupervisor: boolean;
}
export interface PolicyRules {
  returnWindowDays: Record<string, number>; defaultWindowDays: number; graceDays: number;
  evidenceRequiredFor: Reason[]; nonReturnable: string[]; exceptionsAllowed: boolean;
  maxRefundPerCase: number; escalateAbove: number; identityCheckAbove: number;
  approvalLimits: { reviewer: number; supervisor: number };
}
export interface PolicyVersion {
  version: string; rules: PolicyRules; status: "draft" | "published" | "retired"; note: string | null;
  created_by_name: string | null; created_at: string; published_at: string | null; previewed_at: string | null;
}
export interface CaseRow {
  id: string; order_id: string; reason: Reason; intent: Intent | null; message: string; requested_at: string; status: Status; version: number;
  issues: Issue[]; priority: number; evidence_requested_at: string | null; closed_at: string | null;
  assigned_to: string | null; assignee_name: string | null; escalated_at: string | null; escalation_reason: string | null;
  exception: { reason: string; by: string } | null;
  delivery_check: { note: string; by: string } | null;
}
export interface AuditEvent {
  id: number; case_id: string; seq: number; actor_id: string; actor_name: string; actor_role: Role; type: string;
  from_status: Status | null; to_status: Status | null; detail: Record<string, unknown>; created_at: string; hash: string;
}
export interface TraceStep {
  kind: "intent" | "tool" | "recommendation" | "validation" | "policy" | "error";
  name: string; input?: unknown; output?: unknown; ok?: boolean; ms?: number;
}
export interface StoredTrace extends TraceStep { id: number; run_id: string; seq: number; duration_ms: number | null; created_at: string }
export interface CaseBundle {
  case: CaseRow; order: Order; refunds: Refund[]; proposals: Proposal[]; evidence: Evidence[]; traces: StoredTrace[];
  policyRun: { verdict: Verdict; max_refundable: number; checks: PolicyCheck[]; policy_version: string; created_at: string } | null;
  events: AuditEvent[]; historyIntact: boolean;
}
export interface QueueRow {
  id: string; status: Status; issues: Issue[]; reason: Reason; intent: Intent | null; message: string; requested_at: string; closed_at: string | null;
  customer_name: string; item: string; proposed: number | null; source: Source | null; score: number;
  assigned_to: string | null; assignee_name: string | null; escalated: boolean;
}
export interface QueuePage {
  rows: QueueRow[]; total: number; tabs: Record<"open" | "waiting" | "closed", number>; issues: Partial<Record<Issue | "none" | "escalated", number>>;
}
export interface Metrics {
  byStatus: Partial<Record<Status, number>>; escalated: number; unassigned: number; oldestOpen: string | null;
  decided: number; overridden: number; violations: Record<string, number>; blockedProposals: number; proposals: number;
  agent: { last: { source: string; model: string | null; ok: boolean; error: string | null; created_at: string } | null; ok24h: number; failed24h: number };
  evaluations: { source: "claude" | "simulated"; model: string | null; run_id: string; policy_version: string; at: string; cases: number; agent_right: number }[];
}
