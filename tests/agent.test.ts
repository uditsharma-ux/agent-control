import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { claudeAgent } from "@/lib/agent/claude";
import { toProposal, type AgentContext } from "@/lib/agent/schema";
import { DEFAULT_POLICY } from "@/lib/domain/policy";
import { buildOrder } from "@/lib/seed";

// A stand-in for the Claude API. It checks our requests, tool loop and error handling, not Claude's judgement.
interface Reply { status?: number; stop?: string; text?: string; tools?: string[] }
let server: Server, client: Anthropic, queue: Reply[] = [], sent: any[] = [];
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c;
    sent.push(JSON.parse(b));
    const r = queue.length > 1 ? queue.shift()! : queue[0];
    res.writeHead(r.status ?? 200, { "content-type": "application/json" });
    res.end(JSON.stringify(r.status ? { type: "error", error: { type: "x", message: "x" } } : {
      id: "m", type: "message", role: "assistant", model: "test-model", stop_reason: r.stop ?? (r.tools ? "tool_use" : "end_turn"), stop_sequence: null,
      content: r.tools ? r.tools.map((name, i) => ({ type: "tool_use", id: `t${i}`, name, input: {} })) : [{ type: "text", text: r.text ?? "" }],
      usage: { input_tokens: 10, output_tokens: 5 } }));
  }).listen(0);
  await new Promise((r) => server.once("listening", r));
  client = new Anthropic({ apiKey: "test", baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, maxRetries: 0 });
});
afterAll(() => { server.close(); });
beforeEach(() => { sent = []; });

const { order } = buildOrder({ who: "Rohan Iyer", item: "Tablet", cat: "electronics", paid: 8499, after: 3 }, "ORD-1", Date.parse("2026-12-20T00:00:00Z"));
const ctx: AgentContext = { message: "Wrong model. Please refund.", reason: "wrong_item", requestedAt: "2026-12-20T00:00:00Z", order, refunds: [], evidence: [], policy: DEFAULT_POLICY };
const intent = (i: string) => ({ text: JSON.stringify({ intent: i, because: "b", reply_draft: "hello" }) });
const good = { action: "refund", amount_inr: 8499, explanation: "e", confidence: "high", policy_clause_ids: ["AMT-1"], missing: [], reply_draft: "r",
  claims: [{ statement: "s", kind: "record", source_ids: ["order"] }] };

describe("Claude agent", () => {
  it("checks intent, reads records through tools, then recommends", async () => {
    queue = [intent("refund_request"), { tools: ["get_order", "get_payment_history", "get_policy"] }, { text: JSON.stringify(good) }];
    const run = await claudeAgent(ctx, client);
    expect(run).toMatchObject({ error: null, intent: "refund_request", proposal: { source: "claude", amount: 849900, action: "refund" }, usage: { input: 30, output: 15 } });
    expect(run.knownSources).toEqual(expect.arrayContaining(["order", "payment", "policy:AMT-1"]));
    expect(run.steps.map((s) => s.kind)).toEqual(["intent", "tool", "tool", "tool", "recommendation"]);
    expect(sent[1].tools.map((t: any) => [t.name, t.strict])).toContainEqual(["get_order", true]);
    expect(sent[1].output_config.format.type).toBe("json_schema");
    expect(sent[2].messages.at(-1).content).toHaveLength(3);
    expect(JSON.stringify(sent)).not.toContain("Rohan");
  });
  it("never reaches the refund stage for a question", async () => {
    queue = [intent("refund_information")];
    const run = await claudeAgent({ ...ctx, reason: "other", message: "How long does a refund take?" }, client);
    expect(run.proposal).toMatchObject({ action: "no_refund", amount: 0 });
    expect(sent).toHaveLength(1);
  });
  it("the rules override the model when the customer is only asking", async () => {
    queue = [intent("refund_request")];
    const run = await claudeAgent({ ...ctx, reason: "other", message: "How long does a refund take?" }, client);
    expect(run.intent).toBe("refund_information");
    expect(run.proposal?.amount).toBe(0);
  });
  it("refusals, cut-offs, bad data, errors and endless tool calls give no proposal", async () => {
    for (const r of [{ stop: "refusal" }, { stop: "max_tokens", text: "{" }, { text: "hello" }, { text: "{}" }, { status: 500 }, { status: 401 }]) {
      queue = [r];
      expect(await claudeAgent(ctx, client)).toMatchObject({ proposal: null, error: expect.any(String) });
    }
    queue = [intent("refund_request"), { tools: ["get_order"] }];
    expect(await claudeAgent(ctx, client)).toMatchObject({ proposal: null, error: "The agent used too many steps without answering." });
  });
  it("refuses contradictory output", () => {
    const base = { source: "claude" as const, model: null, runId: "x", intent: "refund_request" as const };
    for (const x of [{ amount_inr: 0 }, { amount_inr: -5 }, { action: "no_refund" }, { amount_inr: 1e300 }]) expect(toProposal({ ...good, ...x }, base).ok).toBe(false);
  });
});
