import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { authMode } from "@/lib/env";
export const metadata: Metadata = { title: "Sign in" };
export default function Login() {
  if (authMode() !== "supabase") redirect("/");
  return <div className="mx-auto max-w-sm space-y-5 py-16"><h1 className="text-2xl font-semibold">Sign in to Agent Control</h1><p className="text-dim">Accounts are created by an administrator.</p><LoginForm /></div>;
}
