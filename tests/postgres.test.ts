import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSeed } from "@/lib/seed";

// Needs a real server: concurrency and row level security cannot be shown with the embedded database.
// Run with: npm run test:postgres
const url = process.env.PG_URL;
describe.skipIf(!url)("real PostgreSQL", () => {
  let pool: Pool;
  const run = async <T>(fn: string, p: unknown, db: Pool | PoolClient = pool) => (await db.query(`select ${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r as T;
  const approval = (caseId: string, actorId: string, extra = {}) => ({ caseId, actorId, version: 2, note: "x", policyRun: { policyVersion: "2026-12", verdict: "clear", maxRefundable: 1, checks: [] }, ...extra });
  const uid = { arjun: "11111111-1111-1111-1111-111111111111", sana: "22222222-2222-2222-2222-222222222222", nobody: "33333333-3333-3333-3333-333333333333" };
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 25 });
    await pool.query("update app_settings set allow_reset = true");
    await run("ac_seed", buildSeed(true));
    await pool.query("update actors set auth_id = $1 where id = 'arjun'", [uid.arjun]);
    await pool.query("update actors set auth_id = $1 where id = 'sana'", [uid.sana]);
  });
  afterAll(() => pool?.end());

  it("20 simultaneous approvals on separate connections make exactly one refund", async () => {
    const clients = await Promise.all(Array.from({ length: 20 }, () => pool.connect()));
    const results = await Promise.allSettled(clients.map((c, i) => run("ac_approve_execute", approval("RF-2050", i % 2 ? "meera" : "arjun"), c)));
    clients.forEach((c) => c.release());
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { rows } = await pool.query("select count(*)::int n, sum(amount)::int total from refund_ledger where case_id = 'RF-2050'");
    expect(rows[0]).toEqual({ n: 1, total: 89900 });
  });
  it("two cases on one order approved together cannot exceed what was paid", async () => {
    const { rows } = await pool.query("select order_id from cases where id = 'RF-2061'");
    const { id } = await run<{ id: string }>("ac_create_case", { orderId: rows[0].order_id, reason: "changed_mind", message: "Refund me again please" });
    await run("ac_apply", { caseId: id, version: 1, actorId: "agent", event: "agent.proposed", status: "ready", intent: "refund_request",
      proposal: { source: "simulated", action: "refund", amount: 725000, rationale: "x", intent: "refund_request" },
      policyRun: { policyVersion: "2026-12", verdict: "clear", maxRefundable: 725000, checks: [] }, issues: [], priority: 0 });
    const a = await pool.connect(), b = await pool.connect();
    const results = await Promise.allSettled([run("ac_approve_execute", approval("RF-2061", "meera"), a), run("ac_approve_execute", approval(id, "meera"), b)]);
    a.release(); b.release();
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await pool.query("select sum(amount)::int total from refund_ledger where order_id = $1", [rows[0].order_id])).rows[0].total).toBe(725000);
  });
  it("concurrent history writes keep the hash chain intact", async () => {
    await Promise.allSettled(["meera", "arjun", "meera", "arjun"].map((who) => run("ac_assign", { caseId: "RF-2051", actorId: who, assignee: who })));
    expect((await run<{ historyIntact: boolean }>("ac_get_case", { id: "RF-2051" })).historyIntact).toBe(true);
  });

  async function asUser<T>(role: "anon" | "authenticated", sub: string, fn: (c: PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub, role })]);
      await c.query(`set local role ${role}`);
      return await fn(c);
    } finally { await c.query("rollback"); c.release(); }
  }
  const count = (c: PoolClient, t: string) => c.query(`select count(*)::int n from ${t}`).then((r) => r.rows[0].n as number);
  it("staff read through row level security; strangers and signed-out visitors see nothing", async () => {
    expect(await asUser("authenticated", uid.arjun, (c) => count(c, "cases"))).toBeGreaterThan(20);
    expect(await asUser("authenticated", uid.nobody, (c) => count(c, "cases"))).toBe(0);
    await expect(asUser("anon", "", (c) => count(c, "cases"))).rejects.toThrow("permission denied");
    expect(await asUser("authenticated", uid.arjun, (c) => count(c, "actors"))).toBe(1);
    for (const t of ["idempotency_keys", "rate_limits"]) expect(await asUser("authenticated", uid.arjun, (c) => count(c, t)), t).toBe(0);
  });
  it("a signed-in person cannot write tables or call the server's functions", async () => {
    for (const q of ["insert into refund_ledger (order_id, amount) select id, 1 from orders limit 1", "update cases set priority = 0",
      "delete from audit_events", "update actors set role = 'admin'", "update policy_versions set status = 'retired'"])
      await expect(asUser("authenticated", uid.arjun, (c) => c.query(q)), q).rejects.toThrow(/row-level security|permission denied/);
    for (const fn of ["ac_approve_execute", "ac_seed", "ac_set_role", "ac_apply", "ac_get_case", "ac_status"])
      await expect(asUser("authenticated", uid.arjun, (c) => run(fn, {}, c)), fn).rejects.toThrow("permission denied");
  });
});
