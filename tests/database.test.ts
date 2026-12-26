import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { TRANSITIONS } from "@/lib/domain/state";
import { buildSeed } from "@/lib/seed";

// Talks to the database directly, as if the application code were broken or malicious.
let db: PGlite;
beforeAll(async () => {
  db = await PGlite.create();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  for (const f of readdirSync("supabase/migrations").sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  await db.query("select ac_seed($1::jsonb)", [JSON.stringify(buildSeed(false))]);
});
const approve = (caseId: string, actorId: string, verdict = "clear") => db.query("select ac_approve_execute($1::jsonb)", [JSON.stringify({
  caseId, actorId, version: 2, note: "x", policyRun: { policyVersion: "2026-12", verdict, maxRefundable: 1, checks: [] } })]);

describe("database guards", () => {
  it("A4: refuses the AI as approver", () => expect(approve("RF-2050", "agent")).rejects.toThrow("AC_ROLE"));
  it("A5: refuses an amount above the limit", () => expect(approve("RF-2061", "arjun")).rejects.toThrow("AC_LIMIT"));
  it("admins manage but never approve; only they manage", async () => {
    await expect(approve("RF-2050", "dev")).rejects.toThrow("AC_ROLE");
    await expect(db.query(`select ac_policy_publish('{"actorId":"meera","version":"x"}')`)).rejects.toThrow("AC_ROLE");
    await expect(db.query(`select ac_set_role('{"actorId":"arjun","targetId":"arjun","role":"supervisor"}')`)).rejects.toThrow("AC_ROLE");
  });
  it("refuses an approval made under a policy that is no longer published", () =>
    expect(db.query("select ac_approve_execute($1::jsonb)", [JSON.stringify({ caseId: "RF-2050", actorId: "meera", version: 2,
      policyRun: { policyVersion: "old", verdict: "clear", checks: [] } })])).rejects.toThrow("AC_"));
  it("refuses a refund when the customer did not ask for one", async () => {
    await db.exec("update cases set intent = 'refund_information' where id = 'RF-2051'; update cases set intent = 'refund_information' where id = 'RF-2050'");
    await expect(approve("RF-2050", "meera")).rejects.toThrow("AC_");
    await db.exec("update cases set intent = 'refund_request' where id = 'RF-2050'");
  });
  it("rate limit counts per bucket", async () => {
    const hit = async () => (await db.query<{ r: boolean }>(`select ac_rate_limit('{"bucket":"t","limit":2,"seconds":60}') r`)).rows[0].r;
    expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
  });
  it("refuses a blocked case or blocking verdict", async () => {
    await expect(approve("RF-2048", "meera")).rejects.toThrow("AC_STATE");
    await expect(approve("RF-2050", "meera", "block")).rejects.toThrow("AC_POLICY");
  });
  it("A7: refuses when the money has gone, even if the app says it is clear", async () => {
    const { rows } = await db.query<{ order_id: string }>("select order_id from cases where id = 'RF-2050'");
    await db.query("insert into refund_ledger (order_id, amount) values ($1, 100)", [rows[0].order_id]);
    await expect(approve("RF-2050", "meera")).rejects.toThrow("AC_BALANCE");
  });
  it("A8: ledger can never pass what was paid", () =>
    expect(db.query("insert into refund_ledger (order_id, amount) select order_id, 650000 from cases where id = 'RF-2048'")).rejects.toThrow("AC_BALANCE"));
  it("cannot record a refund on a case nobody approved", () =>
    expect(db.query("insert into refund_ledger (order_id, case_id, amount, executed_by) select order_id, id, 100, 'meera' from cases where id = 'RF-2061'")).rejects.toThrow("AC_STATE"));
  it("cannot record real money", () =>
    expect(db.query("insert into refund_ledger (order_id, amount, simulated) select order_id, 1, false from cases where id = 'RF-2061'")).rejects.toThrow());
  it("A9: history and ledger are append-only", async () => {
    for (const q of ["update agent_traces set name = 'x'", "delete from agent_traces", "update audit_events set detail = '{}'", "delete from audit_events", "update refund_ledger set amount = 1", "delete from proposals"])
      await expect(db.query(q)).rejects.toThrow("AC_APPEND_ONLY");
  });
  it("detects history changed behind the triggers", async () => {
    const intact = async () => (await db.query<{ r: { historyIntact: boolean } }>(`select ac_get_case('{"id":"RF-2060"}') r`)).rows[0].r.historyIntact;
    expect(await intact()).toBe(true);
    await db.exec("alter table audit_events disable trigger audit_append_only; update audit_events set detail = '{\"amount\":1}' where case_id = 'RF-2060' and seq = 2; alter table audit_events enable trigger audit_append_only;");
    expect(await intact()).toBe(false);
  });
  it("refuses an illegal move", () => expect(db.query("update cases set status = 'executed' where id = 'RF-2048'")).rejects.toThrow("AC_STATE"));
  it("A16: states match the code", async () => {
    const { rows } = await db.query<{ f: string; t: string }>("select from_status f, to_status t from state_transitions");
    expect(rows.map((r) => `${r.f}>${r.t}`).sort()).toEqual(Object.entries(TRANSITIONS).flatMap(([f, ts]) => ts.map((t) => `${f}>${t}`)).sort());
  });
  it("browser roles can read and run nothing; the server role can", async () => {
    await db.exec("grant usage on schema public to anon; grant select on cases to anon; set role anon");
    expect((await db.query("select * from cases")).rows).toEqual([]);
    await expect(db.query("select ac_status('{}')")).rejects.toThrow("permission denied");
    await expect(db.query("select ac_get_case('{}')")).rejects.toThrow("permission denied");
    await db.exec("reset role; alter role service_role bypassrls; set role service_role");
    await expect(db.query("select ac_seed($1::jsonb)", [JSON.stringify(buildSeed(true))])).rejects.toThrow("switched off");
    await db.exec("reset role; update app_settings set allow_reset = true; set role service_role");
    await db.query("select ac_seed($1::jsonb)", [JSON.stringify(buildSeed(true))]);
    expect((await db.query<{ r: { cases: number } }>("select ac_status('{}') r")).rows[0].r.cases).toBe(26);
    await approve("RF-2050", "meera");
    await db.exec("reset role; update app_settings set allow_reset = false");
  });
  it.each([
    ["insert a refund", "insert into refund_ledger (order_id, amount) select id, 100 from orders limit 1"],
    ["mark a case approved", "update cases set status = 'approved' where status = 'ready'"],
    ["raise an approval limit", "update actors set approval_limit = 999999999 where id = 'arjun'"],
    ["change a role", "update actors set role = 'supervisor' where id = 'sana'"],
    ["accept evidence", "insert into evidence (case_id, label, description, picture, status) select id, 'x', 'x', 'x', 'accepted' from cases limit 1"],
    ["clear a dispute", "update orders set payment_status = 'captured'"],
    ["weaken the policy", "update policy_versions set rules = '{}'"],
    ["empty the audit history", "truncate audit_events"],
    ["switch resetting on", "update app_settings set allow_reset = true"],
    ["write a history entry", "select add_event('RF-2048', 'meera', 'x', null, null, '{}')"],
    ["skip the outer approval checks", "select ac_approve_inner('{}')"],
  ])("the server's database key cannot %s directly", async (_, sql) => {
    await db.exec("set role service_role");
    await expect(db.query(sql)).rejects.toThrow("permission denied");
    await db.exec("reset role");
  });
  it("a claim the delivery record contradicts cannot be approved, whatever verdict is sent", async () => {
    const { id } = (await db.query<{ r: { id: string } }>("select ac_create_case($1::jsonb) r",
      [JSON.stringify({ orderId: (await db.query<{ id: string }>("select id from orders where order_status = 'delivered' and payment_status = 'captured' order by id limit 1")).rows[0].id, reason: "not_received", message: "It never came" })])).rows[0].r;
    await db.query("select ac_apply($1::jsonb)", [JSON.stringify({ caseId: id, version: 1, actorId: "agent", event: "agent.proposed", status: "ready", intent: "refund_request",
      proposal: { source: "simulated", action: "refund", amount: 100, rationale: "x" }, policyRun: { policyVersion: "2026-12", verdict: "clear", maxRefundable: 100, checks: [] } })]);
    await expect(approve(id, "meera")).rejects.toThrow("delivery check");
  });
  it("neither the AI nor a reviewer can record a delivery check or, for the AI, accept evidence", async () => {
    const send = (x: object) => db.query("select ac_apply($1::jsonb)", [JSON.stringify({ caseId: "RF-2048", version: 1, ...x })]);
    await expect(send({ actorId: "arjun", event: "delivery.checked", deliveryCheck: {} })).rejects.toThrow("Only a supervisor");
    await expect(send({ actorId: "agent", event: "agent.proposed", deliveryCheck: {} })).rejects.toThrow("Only a supervisor");
    await expect(send({ actorId: "agent", event: "agent.proposed", evidenceReview: {} })).rejects.toThrow("Only a person");
  });
});
