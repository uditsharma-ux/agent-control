import { classifyIntent } from "../domain/intent";
import { inr } from "../format";
import { needsInvestigation, replyOnly, toProposal, type AgentContext, type AgentRun } from "./schema";
import { runTool, TOOLS, type ToolName } from "./tools";

const REPLY: Record<string, string> = {
  refund_information: "Thanks for asking. Once a return is approved, the money goes back to the original payment method. Nothing has been started on your order.",
  refund_status: "Thanks for checking. We are looking at the refund record for your order and will confirm what we find.",
  complaint_only: "Sorry about that. Would you like a replacement, a repair or a refund?",
  unclear: "Thanks for writing. Could you tell us what you would like us to do with this order?",
};

/**
 * Offline stand-in used when live AI is off. It is a script, not an AI model.
 * Intent comes from the shared rules. Its amounts carry a seeded mistake: it proposes what the customer
 * asked for, or the full price, and ignores earlier refunds, the return window and missing evidence.
 */
export function simulatedAgent(c: AgentContext): AgentRun {
  const runId = crypto.randomUUID();
  const { intent, because } = classifyIntent(c.message, c.reason);
  const run: AgentRun = { runId, steps: [], intent, knownSources: ["message"], proposal: null, error: null, usage: { input: 0, output: 0 } };
  run.steps.push({ kind: "intent", name: "Intent check", input: { message: c.message, reason: c.reason }, output: { intent, because, method: "keyword rules" } });
  const base = { source: "simulated" as const, model: null, runId, intent };

  if (!needsInvestigation(intent)) {
    run.proposal = replyOnly(base, because, REPLY[intent]);
    run.steps.push({ kind: "recommendation", name: "Reply without a refund", output: { action: run.proposal.action, reply: run.proposal.replyDraft } });
    return run;
  }
  for (const name of Object.keys(TOOLS) as ToolName[]) {
    const r = runTool(name, c);
    run.knownSources.push(...r.sources);
    run.steps.push({ kind: "tool", name, input: {}, output: r.output });
  }
  const asked = Number(c.message.match(/₹\s?([\d,]+)/)?.[1]?.replace(/,/g, "") ?? 0) * 100;
  const amount = asked || c.order.amount;
  const out = toProposal({
    action: "refund", amount_inr: amount / 100, confidence: "high", missing: [],
    explanation: asked ? `The customer asked for ${inr(amount)} on the ${c.order.item}. Refund what they asked for.`
      : `The customer wants a refund for the ${c.order.item}. The price was ${inr(c.order.amount)}, so refund it in full.`,
    claims: [
      { statement: "The customer is asking for money back.", kind: "customer_claim", source_ids: ["message"] },
      { statement: `${c.order.item} cost ${inr(c.order.amount)}.`, kind: "record", source_ids: ["order"] },
    ],
    policy_clause_ids: ["AMT-1"],
    reply_draft: "Thanks for getting in touch. We have your request and a member of our team is checking it.",
  }, base);
  if (!out.ok) { run.error = out.error; return run; }
  run.proposal = out.proposal;
  run.steps.push({ kind: "recommendation", name: "Recommendation", output: out.proposal });
  return run;
}
