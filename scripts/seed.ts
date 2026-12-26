// Loads the invented demonstration cases into an EMPTY Supabase project.
// SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run seed
import { createClient } from "@supabase/supabase-js";
import { buildSeed } from "../src/lib/seed";

async function main() {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  const db = createClient(url, key, { auth: { persistSession: false } });
  const status = await db.rpc("ac_status", { p: {} });
  if (status.error) throw new Error(`${status.error.message}. Apply the migrations first.`);
  if (status.data.cases > 0) throw new Error("This database already has cases. Nothing was changed.");
  const { error } = await db.rpc("ac_seed", { p: buildSeed(false) });
  if (error) throw new Error(error.message);
  console.log("Loaded the demonstration cases. Now create sign-in users and link them (see docs/deployment.md).");
}
main().catch((e) => { console.error(e.message); process.exit(1); });
