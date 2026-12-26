import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { AgentContext, AgentRun } from "../agent/schema";

export type Rpc = (fn: string, p: unknown) => Promise<unknown>;
export class AppError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

const url = () => process.env.SUPABASE_URL;
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY;
export type DbMode = "visitor" | "supabase" | "local" | "temporary";
const visitorDemo = () => !!process.env.SANDBOX_DATABASE_URL && process.env.AUTH_MODE !== "supabase";
export const dbMode = (): DbMode => (visitorDemo() ? "visitor" : url() && key() ? "supabase" : process.env.VERCEL || process.env.AC_DB === "memory" ? "temporary" : "local");

/** Turns "AC_CODE: message" raised in SQL into an error the screen can show. */
export function translate(message: string): Error {
  const m = message.match(/AC_([A-Z_]+): (.+)/);
  return m ? new AppError(m[1].toLowerCase(), m[2]) : new Error(message);
}

const MIGRATIONS = path.join(process.cwd(), "supabase/migrations");

export async function createLocalDb(dir?: string) {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = dir ? await PGlite.create(dir) : await PGlite.create();
  await db.exec("create table if not exists ac_migrations (name text primary key)");
  // A database made by version 1 has the tables but no record of it.
  await db.exec("insert into ac_migrations select '0001_agent_control.sql' where to_regclass('public.cases') is not null on conflict do nothing");
  const done = new Set((await db.query<{ name: string }>("select name from ac_migrations")).rows.map((r) => r.name));
  for (const name of (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(await readFile(path.join(MIGRATIONS, name), "utf8"));
      await tx.query("insert into ac_migrations values ($1)", [name]);
    });
  }
  await db.exec("update app_settings set allow_reset = true"); // this database only ever holds invented data
  const rpc: Rpc = async (fn, p) => {
    if (!/^ac_[a-z_]+$/.test(fn)) throw new Error("Unknown database function");
    try {
      return (await db.query<{ r: unknown }>(`select ${fn}($1::jsonb) r`, [JSON.stringify(p)])).rows[0].r;
    } catch (e) { throw translate((e as Error).message); }
  };
  return { db, rpc };
}

async function connect(): Promise<Rpc> {
  if (dbMode() === "visitor") {
    const { visitorCall, VisitorLimit } = await import("./visitor");
    const { cookies, headers } = await import("next/headers");
    return async (fn, p) => {
      const id = (await cookies()).get("ac_visitor")?.value ?? "";
      const h = await headers();
      const caller = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
      try { return await visitorCall(id, caller, fn, p); }
      catch (e) {
        if (e instanceof VisitorLimit) throw new AppError("rate", "Too many new demo copies from this address. Wait ten minutes and reload.");
        throw translate((e as Error).message);
      }
    };
  }
  if (dbMode() === "supabase") {
    const sb = createClient(url()!, key()!, { auth: { persistSession: false, autoRefreshToken: false } });
    return async (fn, p) => {
      const { data, error } = await sb.rpc(fn, { p });
      if (error) throw translate(error.message);
      return data;
    };
  }
  const dir = path.join(process.cwd(), ".data", "db");
  if (dbMode() === "local") mkdirSync(path.dirname(dir), { recursive: true });
  return (await createLocalDb(dbMode() === "local" ? dir : undefined)).rpc;
}

/** The Simulation Lab points the real workflow at a throwaway database so it cannot touch real cases. */
export interface Sandbox { rpc: Rpc; agent?: (c: AgentContext) => AgentRun | Promise<AgentRun> }
const g = globalThis as unknown as { acDb?: Promise<Rpc>; acSandbox?: AsyncLocalStorage<Sandbox> };
const store = (g.acSandbox ??= new AsyncLocalStorage<Sandbox>());
export const sandbox = () => store.getStore();
export const inSandbox = <T>(s: Sandbox, fn: () => Promise<T>) => store.run(s, fn);
/** For cost limits and results, which must reach the real database even while a sandbox is active. */
export const outsideSandbox = <T>(fn: () => Promise<T>) => store.exit(fn);

export async function rpc<T>(fn: string, p: unknown): Promise<T> {
  const s = sandbox();
  if (s) return (await s.rpc(fn, p)) as T;
  g.acDb ??= connect().catch((e) => { g.acDb = undefined; throw e; });
  return (await (await g.acDb)(fn, p)) as T;
}
