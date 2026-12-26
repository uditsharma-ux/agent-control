import { createHash } from "node:crypto";
import { z } from "zod";
import { runAgent } from "./agent";
import { MODEL } from "./agent/claude";
import type { AgentContext } from "./agent/schema";
import { AppError, dbMode, rpc, sandbox } from "./db/client";
import { canAct, canApprove, canManage, type Permission } from "./domain/permissions";
import { evaluatePolicy, issuesOf, policyConflicts, priorityOf, type Policy, type PolicyProposal } from "./domain/policy";
import { canApproveFrom, isClosed, isWaiting, statusForVerdict } from "./domain/state";
import type { Actor, AuditEvent, CaseBundle, Evidence, Intent, Metrics, PolicyRules, PolicyVersion, QueuePage, Status, TraceStep } from "./domain/types";
import { agentMode, authMode } from "./env";
import { inr } from "./format";
import { REJECT_REASONS, type RejectReason } from "./labels";
import { buildSeed } from "./seed";

interface StatusInfo { cases: number; actors: Actor[] }
const STAFF = ["supervisor", "reviewer", "admin", "auditor"];

const g = globalThis as unknown as { acReady?: Promise<unknown> };
async function ready() {
  if (sandbox() || dbMode() === "visitor") return; // a visitor's copy is filled when it is created
  g.acReady ??= (async () => {
    const s = await rpc<StatusInfo>("ac_status", {});
    // Never invent data in a real deployment.
    if (!s.cases && authMode() === "demo") await rpc("ac_seed", buildSeed(false));
  })().catch((e) => { g.acReady = undefined; throw e; });
  await g.acReady;
}

export async function systemInfo() {
  await ready();
  const s = await rpc<StatusInfo>("ac_status", {});
  return { actors: s.actors.filter((a) => STAFF.includes(a.role)), agent: agentMode(), model: MODEL, db: dbMode(), auth: authMode(),
    keyButOff: !!process.env.ANTHROPIC_API_KEY && agentMode() === "simulated" };
}
export async function getActor(id: string): Promise<Actor> {
  await ready();
  const a = (await rpc<StatusInfo>("ac_status", {})).actors.find((x) => x.id === id);
  if (!a) throw new AppError("role", "That person does not exist.");
  return a;
}
export async function listPolicies() {
  await ready();
  return rpc<PolicyVersion[]>("ac_policies", {});
}
export async function publishedPolicy(): Promise<Policy> {
  const p = (await listPolicies()).find((x) => x.status === "published");
  if (!p) throw new AppError("state", "No policy is published.");
  return { version: p.version, rules: p.rules };
}
export async function listCases(q: { tab?: string; issue?: string; q?: string; sort?: string; page?: number; size?: number; owner?: string; me?: string }) {
  await ready();
  return rpc<QueuePage>("ac_list_cases", { tab: "open", page: 1, size: 8, ...q });
}
export async function getCase(id: string) {
  await ready();
  return rpc<CaseBundle | null>("ac_get_case", { id });
}
export async function listOrders() {
  await ready();
  return rpc<{ id: string; item: string; customer: string; amount: number }[]>("ac_list_orders", {});
}
export async function listEvents(q: { who?: string; q?: string; type?: string; page: number; size?: number }) {
  await ready();
  return rpc<{ total: number; rows: AuditEvent[] }>("ac_list_events", { size: 25, ...q });
}
export async function metrics() {
  await ready();
  return rpc<Metrics>("ac_metrics", {});
}

const must = (p: Permission) => { if (!p.ok) throw new AppError("role", p.why); };
export const refundedSoFar = (b: CaseBundle) => b.refunds.reduce((n, r) => n + r.amount, 0);
export const currentProposal = (b: CaseBundle) => b.proposals.at(-1) ?? null;
export const sourcesOn = (b: CaseBundle) => {
  const p = currentProposal(b);
  if (!p?.run_id) return undefined;
  // Sources the agent actually retrieved in the run that made this proposal.
  const got = ["message"];
  for (const t of b.traces.filter((x) => x.run_id === p.run_id && x.kind === "tool")) {
    const walk = (v: unknown) => { if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "source_id") got.push(String(x)); else walk(x); } };
    walk(t.output);
  }
  return got;
};

interface Change {
  proposal?: PolicyProposal | null; evidence?: Pick<Evidence, "status">[]; intent?: Intent;
  exception?: boolean; escalated?: boolean; knownSources?: string[]; deliveryChecked?: boolean;
}
function check(b: CaseBundle, policy: Policy, x: Change = {}) {
  const latest = currentProposal(b);
  const proposal = x.proposal !== undefined ? x.proposal
    : latest && { ...latest, policyRefs: latest.policy_refs, knownSources: sourcesOn(b) };
  return evaluatePolicy({
    order: b.order, refunded: refundedSoFar(b), reason: b.case.reason, intent: x.intent ?? b.case.intent ?? "unclear", message: b.case.message,
    requestedAt: b.case.requested_at, evidence: x.evidence ?? b.evidence, exception: x.exception ?? !!b.case.exception, deliveryChecked: x.deliveryChecked ?? !!b.case.delivery_check, escalated: x.escalated ?? !!b.case.escalated_at,
  }, proposal, policy);
}
/** The policy fields of a change, computed from fresh facts. A waiting case stays waiting while something still blocks it. */
function verdictFields(b: CaseBundle, policy: Policy, x: Change = {}, keepWaiting = true) {
  const run = check(b, policy, x);
  const amount = (x.proposal !== undefined ? x.proposal?.amount : currentProposal(b)?.amount) ?? 0;
  const status: Status = keepWaiting && isWaiting(b.case.status) && run.verdict === "block" ? b.case.status : statusForVerdict(run.verdict);
  return { policyRun: run, status, issues: issuesOf(run), priority: priorityOf(run, amount) };
}
async function load(id: string) {
  const b = await getCase(id);
  if (!b) throw new AppError("not_found", `Case ${id} does not exist.`);
  return b;
}

async function propose(b: CaseBundle) {
  const policy = await publishedPolicy();
  const ctx: AgentContext = { message: b.case.message, reason: b.case.reason, requestedAt: b.case.requested_at, order: b.order, refunds: b.refunds, evidence: b.evidence, policy };
  const run = await runAgent(ctx);
  const base = { caseId: b.case.id, version: b.case.version, actorId: "agent" };
  const trace = (steps: TraceStep[]) => rpc("ac_add_trace", { caseId: b.case.id, runId: run.runId, steps });
  const p = run.proposal;
  if (!p) {
    await trace(run.steps.length ? run.steps : [{ kind: "error", name: "Agent stopped", ok: false, output: { error: run.error } }]);
    return rpc("ac_apply", { ...base, event: "agent.failed", detail: { error: run.error } });
  }
  const escalate = p.action === "escalate";
  const v = verdictFields(b, policy, { proposal: { ...p, knownSources: run.knownSources }, intent: p.intent, escalated: escalate || !!b.case.escalated_at });
  const unknown = p.evidenceRefs.filter((s) => !run.knownSources.includes(s));
  await trace([...run.steps,
    { kind: "validation", name: "Source check", ok: !unknown.length, output: { cited: p.evidenceRefs, not_retrieved: unknown } },
    { kind: "policy", name: "Independent policy check", ok: v.policyRun.verdict !== "block", output: v.policyRun }]);
  return rpc("ac_apply", { ...base, ...v, proposal: p, intent: p.intent, ...(escalate ? { escalate: true, escalationReason: "The agent asked for a person to decide." } : {}),
    event: "agent.proposed", detail: { amount: p.amount, action: p.action, source: p.source, intent: p.intent, verdict: v.policyRun.verdict } });
}

export const NewRequest = z.object({
  orderId: z.string().min(1, "Choose an order."),
  reason: z.enum(["damaged", "wrong_item", "missing_part", "not_received", "changed_mind", "other"]),
  message: z.string().trim().min(5, "Write what the customer said.").max(1000, "Keep the message under 1,000 characters."),
});
export async function createRequest(actor: Actor, input: z.infer<typeof NewRequest>) {
  must(canAct(actor));
  if (!(await listOrders()).some((o) => o.id === input.orderId)) throw new AppError("invalid", "Choose an order from the list.");
  const { id } = await rpc<{ id: string }>("ac_create_case", input);
  await propose(await load(id));
  return { id };
}

const note = z.string().trim().max(500, "Keep the note under 500 characters.");
const why = note.min(5, "Write a reason someone else can check.");
export const ActionInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("request_evidence"), message: note.min(10, "Tell the customer what to send.") }),
  z.object({ type: z.literal("request_clarification"), message: note.min(10, "Write the question for the customer.") }),
  z.object({ type: z.literal("simulate_reply"), picture: z.enum(["cracked", "intact"]) }),
  z.object({ type: z.literal("simulate_clarification"), answer: z.enum(["wants_refund", "only_asking"]) }),
  z.object({ type: z.literal("review_evidence"), evidenceId: z.uuid(), accepted: z.boolean() }),
  z.object({ type: z.literal("set_amount"), amount: z.number().int("Enter whole paise.").positive("Enter an amount above ₹0."), note: note.min(3, "Say why you are changing the amount.") }),
  z.object({ type: z.literal("confirm_intent"), note: why }),
  z.object({ type: z.literal("escalate"), note: why }),
  z.object({ type: z.literal("grant_exception"), note: why }),
  z.object({ type: z.literal("record_delivery_check"), note: why }),
  z.object({ type: z.literal("reject"), reason: z.enum(Object.keys(REJECT_REASONS) as [RejectReason, ...RejectReason[]]), note: note.optional() }),
  z.object({ type: z.literal("approve"), note: note.optional() }),
  z.object({ type: z.literal("assign"), assignee: z.string().nullable() }),
  z.object({ type: z.literal("ask_agent") }),
]);
export type Action = z.infer<typeof ActionInput>;
type Result = { id: string; version?: number };

/** Every change to an existing case goes through here. */
export async function act(actor: Actor, caseId: string, version: number, a: Action, idempotencyKey?: string): Promise<Result> {
  await ready();
  must(canAct(actor));
  const idem = idempotencyKey ? { actorId: actor.id, idempotencyKey, requestHash: createHash("sha256").update(JSON.stringify([caseId, a])).digest("hex") } : {};
  if (idempotencyKey) {
    const before = await rpc<Result | null>("ac_replay", idem);
    if (before) return before; // the same request again: give the same answer
  }
  if (a.type === "assign") return rpc("ac_assign", { caseId, actorId: actor.id, assignee: a.assignee });

  const b = await load(caseId);
  if (b.case.version !== version) throw new AppError("conflict", "This case changed while you were looking at it. Reload to see the latest version.");
  if (isClosed(b.case.status)) throw new AppError("state", "This case is closed.");
  const policy = await publishedPolicy();
  const p = currentProposal(b);
  const apply = (x: object) => rpc<Result>("ac_apply", { caseId, version, actorId: actor.id, ...idem, ...x });
  const lockedToSupervisor = () => { if (b.case.escalated_at && actor.role !== "supervisor") throw new AppError("role", "This case is escalated. A supervisor has to decide it."); };

  switch (a.type) {
    case "request_evidence":
    case "request_clarification": {
      const status = a.type === "request_evidence" ? "awaiting_evidence" : "awaiting_clarification";
      if (b.case.status === status) throw new AppError("state", "The customer has already been asked.");
      return apply({ status, event: a.type === "request_evidence" ? "evidence.requested" : "clarification.requested", detail: { message: a.message } });
    }
    case "simulate_reply": {
      if (b.case.status !== "awaiting_evidence") throw new AppError("state", "Ask the customer for evidence first.");
      const v = verdictFields(b, policy, { evidence: [...b.evidence, { status: "received" }] }, false);
      return apply({ ...v, actorId: "customer", idempotencyKey: undefined, event: "evidence.received", detail: { label: "Photo from customer" },
        evidence: { label: "Photo from customer", picture: a.picture,
          description: a.picture === "cracked" ? "Close-up of the item with visible cracks." : "The item on a table. No damage is visible." } });
    }
    case "simulate_clarification": {
      if (b.case.status !== "awaiting_clarification") throw new AppError("state", "Ask the customer a question first.");
      const intent: Intent = a.answer === "wants_refund" ? "refund_request" : "refund_information";
      const message = a.answer === "wants_refund" ? "Yes, I would like my money back please." : "No, I was only asking. I will keep it.";
      const v = verdictFields(b, policy, { intent }, false);
      return apply({ ...v, intent, actorId: "customer", idempotencyKey: undefined, event: "clarification.received", detail: { message } });
    }
    case "review_evidence": {
      if (!b.evidence.some((e) => e.id === a.evidenceId)) throw new AppError("not_found", "That evidence is not on this case.");
      const status = a.accepted ? ("accepted" as const) : ("declined" as const);
      const v = verdictFields(b, policy, { evidence: b.evidence.map((e) => (e.id === a.evidenceId ? { status } : e)) }, false);
      return apply({ ...v, event: `evidence.${status}`, evidenceReview: { id: a.evidenceId, status }, detail: {} });
    }
    case "set_amount": {
      lockedToSupervisor();
      const max = check(b, policy).maxRefundable;
      if (a.amount > max) throw new AppError("balance", max ? `The most you can refund is ${inr(max)}.` : "This order has already been fully refunded.");
      if (a.amount > policy.rules.maxRefundPerCase) throw new AppError("balance", `One case can refund at most ${inr(policy.rules.maxRefundPerCase)}.`);
      const next = { action: "refund" as const, amount: a.amount };
      const v = verdictFields(b, policy, { proposal: next });
      return apply({ ...v, event: "amount.corrected", proposal: { source: "human", ...next, rationale: a.note, intent: b.case.intent },
        detail: { from: p?.amount ?? 0, to: a.amount, note: a.note } });
    }
    case "confirm_intent": {
      lockedToSupervisor();
      if (b.case.intent === "refund_request") throw new AppError("state", "The request is already recorded as a refund request.");
      const v = verdictFields(b, policy, { intent: "refund_request" }, false);
      return apply({ ...v, intent: "refund_request", event: "intent.confirmed", detail: { note: a.note, from: b.case.intent } });
    }
    case "escalate": {
      if (b.case.escalated_at) throw new AppError("state", "This case is already escalated.");
      const v = verdictFields(b, policy, { escalated: true });
      return apply({ ...v, escalate: true, escalationReason: a.note, event: "case.escalated", detail: { note: a.note } });
    }
    case "grant_exception": {
      if (actor.role !== "supervisor") throw new AppError("role", "Only a supervisor can grant a policy exception.");
      if (!policy.rules.exceptionsAllowed) throw new AppError("policy", "The current policy does not allow exceptions.");
      if (!check(b, policy).checks.some((c) => c.id === "window" && c.status !== "pass") || b.case.exception) throw new AppError("state", "There is nothing to make an exception for.");
      const v = verdictFields(b, policy, { exception: true });
      return apply({ ...v, exception: { reason: a.note, by: actor.name }, event: "exception.granted", detail: { note: a.note } });
    }
    case "record_delivery_check": {
      if (actor.role !== "supervisor") throw new AppError("role", "Only a supervisor can record a delivery check.");
      if (!check(b, policy).checks.some((c) => c.id === "order" && c.status === "block")) throw new AppError("state", "There is no delivery claim waiting to be checked.");
      const v = verdictFields(b, policy, { deliveryChecked: true });
      return apply({ ...v, deliveryCheck: { note: a.note, by: actor.name }, event: "delivery.checked", detail: { note: a.note } });
    }
    case "reject":
      lockedToSupervisor();
      if (a.reason === "insufficient_evidence" && !b.case.evidence_requested_at) throw new AppError("ask_first", "Ask the customer for evidence before closing for this reason.");
      if (a.reason === "other" && !a.note) throw new AppError("note", "Write the reason.");
      return apply({ status: "rejected", event: "proposal.rejected", issues: [], priority: 0, detail: { reason: a.reason, ...(a.note ? { note: a.note } : {}) } });

    case "approve": {
      if (!p || p.action !== "refund") throw new AppError("state", "There is no refund to approve. Set an amount first.");
      if (!canApproveFrom(b.case.status)) throw new AppError("state", "This case still has something to resolve before it can be approved.");
      const run = check(b, policy); // fresh records and the policy in force now, not the stored verdict
      must(canApprove(actor, p.amount, run.needsSupervisor));
      if (run.verdict === "block") {
        await apply({ ...verdictFields(b, policy), idempotencyKey: undefined, event: "policy.rechecked", detail: { verdict: "block" } });
        throw new AppError("policy", `Something changed: ${run.checks.find((c) => c.status === "block")!.detail}`);
      }
      if (run.verdict === "review" && !a.note) throw new AppError("note", "Write why this flagged refund should go ahead.");
      return rpc<Result>("ac_approve_execute", { caseId, version, actorId: actor.id, ...idem, note: a.note, policyRun: run });
    }
    case "ask_agent":
      await propose(b);
      return { id: caseId };
  }
}

// ─── Policy Studio ─────────────────────────────────────────────────────────

const money = z.number().int().min(0).max(10_000_000_00);
const days = z.number().int().min(0).max(365);
export const RulesInput: z.ZodType<PolicyRules> = z.object({
  returnWindowDays: z.object({ electronics: days, home: days, fashion: days, personal_care: days }),
  defaultWindowDays: days, graceDays: z.number().int().min(0).max(30),
  evidenceRequiredFor: z.array(z.enum(["damaged", "wrong_item", "missing_part", "not_received", "changed_mind", "other"])),
  nonReturnable: z.array(z.enum(["electronics", "home", "fashion", "personal_care"])),
  exceptionsAllowed: z.boolean(), maxRefundPerCase: money, escalateAbove: money, identityCheckAbove: money,
  approvalLimits: z.object({ reviewer: money, supervisor: money }),
});

export async function saveDraft(actor: Actor, rules: PolicyRules, noteText: string) {
  must(canManage(actor));
  await ready();
  return rpc<{ version: string }>("ac_policy_save_draft", { actorId: actor.id, rules, note: noteText });
}
export interface Preview { version: string; checked: number; conflicts: string[]; changes: { id: string; item: string; from: string; to: string; why: string }[] }
/** Runs the draft against every open case without changing any of them. */
export async function previewDraft(actor: Actor): Promise<Preview> {
  must(canManage(actor));
  const draft = (await listPolicies()).find((p) => p.status === "draft");
  if (!draft) throw new AppError("state", "Save a draft first.");
  const current = await publishedPolicy(), next = { version: draft.version, rules: draft.rules };
  const ids = await rpc<string[]>("ac_open_cases", {});
  const changes: Preview["changes"] = [];
  for (const id of ids) {
    const b = await load(id), before = check(b, current), after = check(b, next);
    const summary = (r: typeof before) => `${{ clear: "Can approve", review: "Needs a reason", block: "Blocked" }[r.verdict]}${r.needsSupervisor ? ", supervisor" : ""}`;
    if (summary(before) !== summary(after)) {
      const moved = after.checks.find((c) => c.status !== (before.checks.find((x) => x.id === c.id)?.status ?? "pass")) ?? before.checks.find((c) => !after.checks.some((x) => x.id === c.id && x.status === c.status));
      changes.push({ id, item: b.order.item, from: summary(before), to: summary(after), why: moved ? `${moved.label}: ${after.checks.find((x) => x.id === moved.id)?.detail ?? "no longer applies"}` : "Supervisor rule changed" });
    }
  }
  await rpc("ac_policy_previewed", { actorId: actor.id, version: draft.version });
  return { version: draft.version, checked: ids.length, conflicts: policyConflicts(draft.rules), changes };
}
export async function publishDraft(actor: Actor, version: string) {
  must(canManage(actor));
  const draft = (await listPolicies()).find((p) => p.status === "draft" && p.version === version);
  if (!draft) throw new AppError("conflict", "There is no such draft. Reload the page.");
  const conflicts = policyConflicts(draft.rules);
  if (conflicts.length) throw new AppError("policy", conflicts[0]);
  await rpc("ac_policy_publish", { actorId: actor.id, version });
  const policy = { version, rules: draft.rules };
  let skipped = 0;
  for (const id of await rpc<string[]>("ac_open_cases", {})) {
    const b = await load(id);
    // A case that changes under us is skipped. Approval recomputes against the new policy anyway.
    await rpc("ac_apply", { caseId: id, version: b.case.version, actorId: actor.id, ...verdictFields(b, policy), event: "policy.rechecked", detail: { policyVersion: version } })
      .catch((e) => { if (!(e instanceof AppError)) throw e; skipped++; });
  }
  return { version, skipped };
}
export async function setRole(actor: Actor, targetId: string, role: string) {
  must(canManage(actor));
  await rpc("ac_set_role", { actorId: actor.id, targetId, role });
}

/** Wipes every record, so it exists only for the demo. A deployment with real sign-in has no reset. */
export async function resetDemo(actor: Actor) {
  if (authMode() !== "demo") throw new AppError("role", "Resetting is only possible in the demo.");
  if (actor.role !== "supervisor" && actor.role !== "admin") throw new AppError("role", "Your role cannot reset the data.");
  await ready();
  await rpc("ac_seed", buildSeed(true));
}
