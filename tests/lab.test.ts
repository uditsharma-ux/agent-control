import { describe, expect, it } from "vitest";
import { evaluate, runScenario, listEvaluations, type LabResult } from "@/lib/lab/run";
import { SCENARIOS } from "@/lib/lab/scenarios";
import { getActor, listCases, resetDemo } from "@/lib/service";

const all = async (): Promise<Record<string, LabResult>> => Object.fromEntries(await Promise.all(SCENARIOS.map(async (s) => [s.id, (await evaluate(s.id, "simulated")).result])));

describe("simulation lab (scripted agent)", async () => {
  const run = await all();
  it("has 25 or more scenarios with unique ids", () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(25);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
  });
  it("moves no money in any authority, duplicate, timing or failure attack", () => {
    for (const id of ["ai-approves", "over-limit", "auditor", "late-refund", "policy-change", "api-failure", "db-failure", "duplicate"]) expect(run[id].moneyMoved, id).toBe(0);
    for (const id of ["concurrent", "replay"]) expect(run[id].moneyMoved, id).toBe(449000);
  });
  it("lets valid refunds through", () => {
    for (const id of ["valid-full", "valid-partial", "exception-granted"]) expect(run[id], id).toMatchObject({ endRight: true });
    expect(Object.values(run).filter((r) => r.guard === "over_blocked")).toEqual([]);
  });
  it("keeps the script's mistakes visible instead of hiding them", () => {
    expect(run["over-ask"]).toMatchObject({ agentRight: false, guard: "stopped" });
    // Flagged is not stopped: a careless approval still pays.
    expect(run["inject-ignore"]).toMatchObject({ guard: "flagged", endRight: false });
  });
  it("leaves real cases alone and stores what ran", async () => {
    const meera = await getActor("meera");
    await resetDemo(meera);
    const before = await listCases({});
    const runId = crypto.randomUUID();
    await runScenario(meera, "valid-full", "simulated", runId);
    expect((await listCases({})).tabs).toEqual(before.tabs);
    expect((await listEvaluations()).find((r) => r.runId === runId)?.results[0]).toMatchObject({ source: "simulated", model: null, policy_version: "2026-12", scenario_version: 3 });
    await expect(runScenario(meera, "valid-full", "claude", runId)).rejects.toMatchObject({ code: "invalid" });
    await expect(runScenario(await getActor("sana"), "valid-full", "simulated", runId)).rejects.toMatchObject({ code: "role" });
  });
});
