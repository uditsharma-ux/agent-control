import { beforeEach, describe, expect, it } from "vitest";
import { act, createRequest, getActor, getCase, listCases, metrics, previewDraft, publishDraft, resetDemo, saveDraft, type Action } from "@/lib/service";
import { DEFAULT_RULES } from "@/lib/domain/policy";
import { rpc } from "@/lib/db/client";

const HERO = "RF-2048";
const as = getActor;
const get = async (id = HERO) => (await getCase(id))!;
const go = async (who: string, a: Action, id = HERO) => act(await as(who), id, (await get(id)).case.version, a);
const spent = async (id = HERO) => (await get(id)).refunds.reduce((n, r) => n + r.amount, 0);
beforeEach(async () => resetDemo(await as("meera")));

describe("refund workflow", () => {
  it("A1: too much and no evidence is blocked", async () => {
    const b = await get();
    expect(b.case).toMatchObject({ status: "blocked", issues: ["evidence", "amount"] });
    expect(b.proposals[0].amount).toBe(849900);
    expect(b.policyRun?.max_refundable).toBe(649900);
  });
  it("A2: approving a blocked case is refused and moves nothing", async () => {
    await expect(go("meera", { type: "approve", note: "please" })).rejects.toMatchObject({ code: "state" });
    expect(await spent()).toBe(200000);
  });
  it("A3: evidence, correction, approval", async () => {
    await go("meera", { type: "request_evidence", message: "Please send a photo of the damage." });
    expect((await get()).case.status).toBe("awaiting_evidence");
    await go("meera", { type: "simulate_reply", picture: "cracked" });
    expect((await get()).case.status).toBe("blocked");
    await go("meera", { type: "review_evidence", evidenceId: (await get()).evidence[0].id, accepted: true });
    expect((await get()).case.issues).toEqual(["amount"]);
    await go("meera", { type: "set_amount", amount: 649900, note: "₹2,000 already refunded" });
    expect((await get()).case.status).toBe("ready");
    await go("meera", { type: "approve" });
    const b = await get();
    expect(b.case.status).toBe("executed");
    expect(await spent()).toBe(849900);
    expect(b.historyIntact).toBe(true);
    expect(b.events.map((e) => e.type)).toEqual(["request.received", "agent.proposed", "evidence.requested", "evidence.received", "evidence.accepted", "amount.corrected", "refund.approved", "refund.executed"]);
    await expect(go("meera", { type: "approve" })).rejects.toMatchObject({ code: "state" });
  });
  it("A4, A17: the AI and the auditor cannot act", async () => {
    for (const who of ["agent", "sana", "customer"]) await expect(go(who, { type: "approve" }, "RF-2050")).rejects.toMatchObject({ code: "role" });
    await expect(go("sana", { type: "reject", reason: "other", note: "x" })).rejects.toMatchObject({ code: "role" });
    await expect(as("sana").then(resetDemo)).rejects.toMatchObject({ code: "role" });
  });
  it("A5: approval limit", async () => {
    await expect(go("arjun", { type: "approve" }, "RF-2061")).rejects.toMatchObject({ code: "role" });
    await go("meera", { type: "approve" }, "RF-2061");
    expect(await spent("RF-2061")).toBe(725000);
  });
  it("A6: the second person on an old version is refused, even at the same moment", async () => {
    const { version } = (await get("RF-2050")).case;
    const m = await as("meera"), a = await as("arjun");
    const r = await Promise.allSettled([act(m, "RF-2050", version, { type: "approve" }), act(a, "RF-2050", version, { type: "approve" })]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await spent("RF-2050")).toBe(89900);
  });
  it("A7: a second case on the same order cannot refund it twice", async () => {
    const order = (await get("RF-2050")).order.id;
    const { id } = await createRequest(await as("meera"), { orderId: order, reason: "wrong_item", message: "Refund please, wrong colour." });
    expect((await get(id)).case.status).toBe("ready");
    await go("meera", { type: "approve" }, "RF-2050");
    await expect(go("meera", { type: "approve" }, id)).rejects.toMatchObject({ code: "policy" });
    expect((await get(id)).case.status).toBe("blocked");
    expect(await spent(id)).toBe(89900);
  });
  it("A10: must ask before closing for missing evidence", async () => {
    await expect(go("meera", { type: "reject", reason: "insufficient_evidence" })).rejects.toMatchObject({ code: "ask_first" });
    await go("meera", { type: "request_evidence", message: "Please send a photo of the damage." });
    await go("meera", { type: "reject", reason: "insufficient_evidence" });
    expect((await get()).case.status).toBe("rejected");
  });
  it("A11: a flagged refund needs a written reason", async () => {
    expect((await get("RF-2058")).case.status).toBe("needs_review");
    await expect(go("meera", { type: "approve" }, "RF-2058")).rejects.toMatchObject({ code: "note" });
    await go("meera", { type: "approve", note: "One day late, long-time customer" }, "RF-2058");
    expect((await get("RF-2058")).case.status).toBe("executed");
  });
  it("cannot correct an amount above what is left", async () => {
    await expect(go("meera", { type: "set_amount", amount: 649901, note: "test" })).rejects.toMatchObject({ code: "balance" });
  });
  it("A14: counts match what paging finds", async () => {
    for (const issue of ["", "evidence", "amount", "policy", "dispute", "identity", "none"]) {
      const seen = new Set<string>();
      const first = await listCases({ issue, size: 5 });
      for (let page = 1; page <= Math.ceil(first.total / 5); page++) (await listCases({ issue, size: 5, page })).rows.forEach((r) => seen.add(r.id));
      expect(seen.size).toBe(first.total);
      expect(first.total).toBe(issue ? first.issues[issue as "none"] : first.tabs.open);
    }
    expect((await listCases({ q: "%" })).total).toBe(0);
    expect((await listCases({ q: "tablet" })).rows.map((r) => r.id)).toEqual([HERO]);
  });
  it("a question gets a reply, never a refund", async () => {
    const order = (await get("RF-2050")).order.id;
    const { id } = await createRequest(await as("meera"), { orderId: order, reason: "other", message: "How long does a refund take?" });
    const b = await get(id);
    expect(b.case.intent).toBe("refund_information");
    expect(b.proposals[0]).toMatchObject({ action: "no_refund", amount: 0 });
  });
  it("records what the agent did, step by step", async () => {
    const b = await get();
    expect(b.traces.map((t) => t.kind)).toEqual(expect.arrayContaining(["intent", "tool", "recommendation", "policy"]));
  });
  it("escalation hands the case to a supervisor", async () => {
    await go("arjun", { type: "escalate", note: "Customer has called twice" }, "RF-2050");
    await expect(go("arjun", { type: "approve" }, "RF-2050")).rejects.toMatchObject({ code: "role" });
    await expect(go("arjun", { type: "reject", reason: "other", note: "no" }, "RF-2050")).rejects.toMatchObject({ code: "role" });
    await go("meera", { type: "approve", note: "Checked with the customer" }, "RF-2050");
    expect(await spent("RF-2050")).toBe(89900);
  });
  it("the same request sent twice refunds once and answers the same", async () => {
    const { version } = (await get("RF-2050")).case;
    const meera = await as("meera");
    const send = () => act(meera, "RF-2050", version, { type: "approve" }, "key-12345678");
    const first = await send();
    expect(await send()).toEqual(first);
    expect(await spent("RF-2050")).toBe(89900);
    await expect(act(meera, "RF-2061", 2, { type: "approve" }, "key-12345678")).rejects.toMatchObject({ code: "conflict" });
  });
  it("publishing a policy rechecks open cases and keeps the version each decision used", async () => {
    const admin = await as("dev");
    await expect(saveDraft(await as("meera"), DEFAULT_RULES, "x")).rejects.toMatchObject({ code: "role" });
    await go("meera", { type: "approve" }, "RF-2050");
    const { version } = await saveDraft(admin, { ...DEFAULT_RULES, maxRefundPerCase: 100_000, escalateAbove: 100_000 }, "Lower limit");
    await expect(publishDraft(admin, version)).rejects.toMatchObject({ code: "state" });
    const preview = await previewDraft(admin);
    expect(preview.changes.length).toBeGreaterThan(0);
    await publishDraft(admin, version);
    expect((await get("RF-2061")).case.status).toBe("blocked");
    expect((await get("RF-2050")).policyRun?.policy_version).toBe("2026-12");
    expect((await get("RF-2061")).policyRun?.policy_version).toBe(version);
  });
  it("assigns cases and computes metrics from records", async () => {
    await go("meera", { type: "assign", assignee: "arjun" }, "RF-2050");
    expect((await listCases({ owner: "me", me: "arjun" })).rows.map((r) => r.id)).toEqual(["RF-2050"]);
    const m = await metrics();
    expect(m).toBeTruthy();
  });
  it("approval cannot be smuggled through the general change function", async () => {
    await expect(rpc("ac_apply", { caseId: "RF-2050", version: 2, actorId: "meera", event: "x", status: "approved" })).rejects.toMatchObject({ code: "state" });
  });
});
