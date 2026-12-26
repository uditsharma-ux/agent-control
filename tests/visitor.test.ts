import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { buildSeed } from "@/lib/seed";
import { forgetCopies, LIMITS, visitorCall } from "@/lib/db/visitor";

// The public demo's per-visitor copies. Needs a real server: npm run test:postgres
const url = process.env.PG_URL;
describe.skipIf(!url)("visitor demo copies", () => {
  process.env.SANDBOX_DATABASE_URL = url;
  const a = "a".repeat(24), b = "b".repeat(24);
  const get = (id: string) => visitorCall(id, "1.1.1.1", "ac_get_case", { id: "RF-2050" }) as Promise<{ case: { status: string }; historyIntact: boolean }>;
  const approve = (id: string) => visitorCall(id, "1.1.1.1", "ac_approve_execute", { caseId: "RF-2050", actorId: "meera", version: 2, note: "x", policyRun: { policyVersion: "2026-12", verdict: "clear", maxRefundable: 1, checks: [] } });
  afterAll(forgetCopies);

  it("one visitor's decision is invisible to another and survives a new server instance", async () => {
    await approve(a);
    expect((await get(b)).case.status).toBe("ready");
    await forgetCopies();
    const again = await get(a);
    expect(again.case.status).toBe("executed");
    expect(again.historyIntact).toBe(true);
  });
  it("reset affects only the visitor who asked", async () => {
    await approve(b);
    await visitorCall(a, "1.1.1.1", "ac_seed", buildSeed(true));
    expect((await get(a)).case.status).toBe("ready");
    expect((await get(b)).case.status).toBe("executed");
  });
  it("idle copies are removed and one caller cannot create them without limit", async () => {
    const pool = new Pool({ connectionString: url });
    await pool.query("update public.ac_visitors set used_at = now() - interval '2 days' where schema_name = $1", [`demo_${b}`]);
    await visitorCall("c".repeat(24), "2.2.2.2", "ac_status", {});
    expect((await pool.query("select to_regnamespace($1) n", [`demo_${b}`])).rows[0].n).toBeNull();
    const tries = await Promise.allSettled(Array.from({ length: LIMITS.newPerCaller + 2 }, (_, i) => visitorCall(i.toString(16).padStart(24, "d"), "3.3.3.3", "ac_status", {})));
    expect(tries.filter((t) => t.status === "rejected")).toHaveLength(2);
    await pool.end();
  }, 60_000);
  it("refuses anything that is not a visitor id", async () => {
    await expect(visitorCall("x; drop schema public", "1.1.1.1", "ac_status", {})).rejects.toThrow("Unknown");
  });
});
