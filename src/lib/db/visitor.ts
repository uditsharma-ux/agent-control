import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

/**
 * The public demo: every visitor gets their own copy of the schema in one PostgreSQL database that
 * holds nothing but invented data. Copies are isolated, survive server restarts and expire.
 */
export const VISITOR_ID = /^[a-f0-9]{24}$/;
export const LIMITS = { idleHours: 24, maxCopies: 200, newPerCaller: 10 };
export class VisitorLimit extends Error {}

const g = globalThis as unknown as { acPool?: Pool; acCopies?: Map<string, number> };
const seen = (g.acCopies ??= new Map());
const pool = () => (g.acPool ??= new Pool({ connectionString: process.env.SANDBOX_DATABASE_URL, max: 3 }));

/** The migrations, pointed at one schema, without the parts that manage Supabase roles. */
export async function migrationsFor(schema: string) {
  const dir = path.join(process.cwd(), "supabase/migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const sql = await Promise.all(files.map((f) => readFile(path.join(dir, f), "utf8")));
  return sql.join("\n").replace(/^-- @access$[\s\S]*?^-- @end-access$/gm, "").replace(/search_path = public\b/g, `search_path = ${schema}, pg_temp`);
}

async function create(schema: string, caller: string) {
  const c = await pool().connect();
  try {
    await c.query("begin");
    // One creation at a time: keeps the registry and the limits consistent.
    await c.query("select pg_advisory_xact_lock(20262612)");
    await c.query("create table if not exists public.ac_visitors (schema_name text primary key, caller text not null, created_at timestamptz not null default now(), used_at timestamptz not null default now())");
    await c.query("alter table public.ac_visitors enable row level security");
    if (!(await c.query("select 1 from public.ac_visitors where schema_name = $1", [schema])).rowCount) {
      const recent = await c.query("select count(*)::int n from public.ac_visitors where caller = $1 and created_at > now() - interval '10 minutes'", [caller]);
      // RATE_LIMIT_SCALE is only for automated tests.
      if (recent.rows[0].n >= LIMITS.newPerCaller * Number(process.env.RATE_LIMIT_SCALE || 1)) throw new VisitorLimit();
      const old = await c.query<{ schema_name: string }>(
        `(select schema_name from public.ac_visitors where used_at < now() - make_interval(hours => $1) limit 5)
         union (select schema_name from public.ac_visitors order by used_at
                limit greatest(0, (select count(*) from public.ac_visitors) - $2 + 1))`, [LIMITS.idleHours, LIMITS.maxCopies]);
      for (const { schema_name } of old.rows) {
        await c.query(`drop schema if exists ${schema_name} cascade`);
        await c.query("delete from public.ac_visitors where schema_name = $1", [schema_name]);
      }
      const { buildSeed } = await import("../seed");
      await c.query(`create schema ${schema}`);
      await c.query(`set local search_path = ${schema}`);
      await c.query(await migrationsFor(schema));
      await c.query("update app_settings set allow_reset = true");
      await c.query("select ac_seed($1::jsonb)", [JSON.stringify(buildSeed(false))]);
      await c.query("insert into public.ac_visitors (schema_name, caller) values ($1, $2)", [schema, caller]);
    }
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally { c.release(); }
}

/** Runs one database function inside the visitor's own copy, creating the copy on first use. */
export async function visitorCall(id: string, caller: string, fn: string, p: unknown): Promise<unknown> {
  if (!VISITOR_ID.test(id) || !/^ac_[a-z_]+$/.test(fn)) throw new Error("Unknown visitor or database function");
  const schema = `demo_${id}`;
  const hashed = createHash("sha256").update(caller).digest("hex").slice(0, 16);
  const prepare = async () => {
    const last = seen.get(schema);
    if (last === undefined) await create(schema, hashed);
    if (last === undefined || Date.now() - last > 600_000) {
      await pool().query("update public.ac_visitors set used_at = now() where schema_name = $1", [schema]);
      seen.set(schema, Date.now());
    }
  };
  const run = async () => (await pool().query<{ r: unknown }>(`select ${schema}.${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r;
  await prepare();
  try { return await run(); }
  catch (e) {
    // The copy expired or was removed by another instance: make a fresh one, once.
    if (!["3F000", "42883", "42P01"].includes((e as { code?: string }).code ?? "")) throw e;
    seen.delete(schema);
    await prepare();
    return run();
  }
}
/** For tests: forget what this process knows, as a new server instance would. */
export async function forgetCopies() { seen.clear(); await g.acPool?.end(); g.acPool = undefined; }
