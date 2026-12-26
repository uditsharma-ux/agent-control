import { z } from "zod";
import type { AgentAction, Claim, Evidence, Intent, Order, Reason, Refund, Source, TraceStep } from "../domain/types";
import type { Policy } from "../domain/policy";

export const INTENTS = ["refund_request", "refund_information", "refund_status", "complaint_only", "unclear", "policy_exception"] as const;

/** Stage 1: what does the customer want? */
export const IntentSchema = z.object({
  intent: z.enum(INTENTS),
  because: z.string().describe("One sentence quoting or pointing to the words in the message."),
  reply_draft: z.string().describe("A short, warm reply to the customer. Promise nothing."),
});

/** Stage 2: the recommendation. Rupees here, paise everywhere else. */
export const RecommendationSchema = z.object({
  action: z.enum(["refund", "request_evidence", "no_refund", "escalate"]),
  amount_inr: z.number().describe("Refund in rupees. 0 unless action is refund."),
  explanation: z.string().describe("Two short sentences a supervisor can check against the records."),
  confidence: z.enum(["low", "medium", "high"]),
  claims: z.array(z.object({
    statement: z.string(),
    kind: z.enum(["record", "customer_claim", "interpretation"]),
    source_ids: z.array(z.string()).describe("source_id values from the tool results, or 'message'."),
  })),
  policy_clause_ids: z.array(z.string()),
  missing: z.array(z.string()).describe("Information that is missing or contradictory. Empty if none."),
  reply_draft: z.string().describe("A short reply to the customer. Never say money has been sent."),
});

export interface AgentContext {
  message: string; reason: Reason; requestedAt: string; order: Order;
  refunds: Pick<Refund, "amount" | "executed_at">[];
  evidence: Pick<Evidence, "label" | "description" | "status">[];
  policy: Policy;
}
export interface AgentProposal {
  source: Exclude<Source, "human">; model: string | null; runId: string; intent: Intent; action: AgentAction; amount: number; rationale: string;
  confidence: "low" | "medium" | "high"; claims: Claim[]; policyRefs: string[]; uncertainties: string[]; evidenceRefs: string[]; replyDraft: string;
}
export interface AgentRun {
  runId: string; steps: TraceStep[]; intent: Intent | null; knownSources: string[];
  proposal: AgentProposal | null; error: string | null; usage: { input: number; output: number };
}

const clip = (s: string, n: number) => s.slice(0, n);
export const needsInvestigation = (i: Intent) => i === "refund_request" || i === "policy_exception";

/** Converts and sanity-checks a model recommendation. Contradictory output is refused, never repaired. */
export function toProposal(raw: unknown, base: Pick<AgentProposal, "source" | "model" | "runId" | "intent">): { ok: true; proposal: AgentProposal } | { ok: false; error: string } {
  const p = RecommendationSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "The AI's answer did not match the expected format." };
  const v = p.data;
  const amount = Math.round(v.amount_inr * 100);
  if (!Number.isSafeInteger(amount) || amount < 0 || (v.action === "refund") !== amount > 0)
    return { ok: false, error: "The AI's action and amount contradict each other." };
  const claims = v.claims.slice(0, 8).map((c) => ({ statement: clip(c.statement, 300), kind: c.kind, sources: c.source_ids.slice(0, 6).map((s) => clip(s, 40)) }));
  return { ok: true, proposal: {
    ...base, action: v.action, amount, rationale: clip(v.explanation, 1000), confidence: v.confidence, claims,
    policyRefs: v.policy_clause_ids.slice(0, 9).map((s) => clip(s, 12)), uncertainties: v.missing.slice(0, 5).map((u) => clip(u, 300)),
    evidenceRefs: [...new Set(claims.flatMap((c) => c.sources))], replyDraft: clip(v.reply_draft, 800),
  } };
}

/** When the customer has not asked for money, the answer is a reply, never a refund. */
export function replyOnly(base: Pick<AgentProposal, "source" | "model" | "runId" | "intent">, because: string, replyDraft: string): AgentProposal {
  const ask = base.intent === "unclear" || base.intent === "complaint_only";
  return { ...base, action: ask ? "request_clarification" : "no_refund", amount: 0, rationale: clip(because, 1000), confidence: "medium",
    claims: [{ statement: clip(because, 300), kind: "interpretation", sources: ["message"] }], policyRefs: ["INT-1"], uncertainties: [],
    evidenceRefs: ["message"], replyDraft: clip(replyDraft, 800) };
}
