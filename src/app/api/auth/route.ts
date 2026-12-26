import { z } from "zod";
import { AppError } from "@/lib/db/client";
import { authMode } from "@/lib/env";
import { handle } from "@/lib/http";
import { authClient } from "@/lib/supabase-server";
const Body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("login"), email: z.email("Enter your email address."), password: z.string().min(1, "Enter your password.").max(200) }),
  z.object({ op: z.literal("logout") }),
]);
export const POST = (req: Request) => handle(req, Body, async (b) => {
  if (authMode() !== "supabase") throw new AppError("state", "This copy runs as a demo and has no sign-in.");
  const auth = (await authClient()).auth;
  if (b.op === "logout") { await auth.signOut(); return; }
  const { error } = await auth.signInWithPassword({ email: b.email, password: b.password });
  // The same message for an unknown address and a wrong password.
  if (error) throw new AppError("auth", "That email and password do not match.");
}, "login");
