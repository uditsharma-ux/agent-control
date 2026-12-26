import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/** A Supabase client that carries the signed-in person's session. Used for identity only. */
export async function authClient() {
  const jar = await cookies();
  return createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      // Pages cannot set cookies; proxy.ts refreshes the session before they render.
      setAll: (all) => { try { for (const c of all) jar.set(c.name, c.value, c.options); } catch {} },
    },
  });
}
