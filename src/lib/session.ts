import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppError, rpc } from "./db/client";
import type { Actor } from "./domain/types";
import { authMode } from "./env";
import { systemInfo } from "./service";
import { authClient } from "./supabase-server";

/** Who is acting, or null when nobody is signed in. */
export async function maybeActor(): Promise<Actor | null> {
  if (authMode() === "supabase") {
    const { data } = await (await authClient()).auth.getUser();
    return data.user ? rpc<Actor | null>("ac_actor_by_auth", { authId: data.user.id }) : null;
  }
  // Demo identity: a role picker, not a login.
  const id = (await cookies()).get("ac_actor")?.value;
  const { actors } = await systemInfo();
  return actors.find((a) => a.id === id) ?? actors.find((a) => a.id === "meera") ?? actors[0];
}
export async function currentActor(): Promise<Actor> {
  return (await maybeActor()) ?? redirect("/login");
}
/** For API routes: an error instead of a redirect. */
export async function apiActor(): Promise<Actor> {
  const a = await maybeActor();
  if (!a) throw new AppError("auth", "Sign in first.");
  return a;
}
export const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: !!process.env.VERCEL, path: "/" };
