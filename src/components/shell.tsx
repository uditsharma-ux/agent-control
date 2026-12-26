"use client";
import { FlaskConical, Gauge, Inbox, ScrollText, Shield } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Actor } from "@/lib/domain/types";
import { ROLE } from "@/lib/labels";
import { useSend } from "./use-send";

const NAV = [
  { href: "/", label: "Command Center", icon: Gauge, on: (p: string) => p === "/" },
  { href: "/queue", label: "Review queue", icon: Inbox, on: (p: string) => p === "/queue" || p.startsWith("/cases") },
  { href: "/lab", label: "Simulation Lab", icon: FlaskConical, on: (p: string) => p === "/lab" },
  { href: "/policy", label: "Policy Studio", icon: Shield, on: (p: string) => p === "/policy" },
  { href: "/audit", label: "Audit history", icon: ScrollText, on: (p: string) => p === "/audit" },
];
export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-1 px-3 pb-2 text-[14px] lg:flex-col lg:py-2 lg:text-[15px]">
      {NAV.map(({ href, label, icon: I, on }) => (
        <Link key={href} href={href} aria-current={on(path) ? "page" : undefined}
          className={`flex min-h-10 shrink-0 items-center gap-2 rounded-md px-2.5 transition-colors lg:gap-3 lg:px-3 ${on(path) ? "bg-ai/15 text-ink" : "text-dim hover:bg-surface hover:text-ink"}`}>
          <I aria-hidden size={18} className={on(path) ? "text-ai" : ""} />{label}
        </Link>
      ))}
    </nav>
  );
}
export function RolePicker({ actors, current }: { actors: Actor[]; current: string }) {
  const { send, busy, error } = useSend();
  return (
    <label className="flex items-center gap-2">
      <span className="hidden text-[13px] text-dim sm:inline">{error ?? "Acting as"}</span>
      <select aria-label="Acting as" className="field !w-auto" value={current} disabled={busy} onChange={(e) => send("/api/session", { actorId: e.target.value })}>
        {actors.map((a) => <option key={a.id} value={a.id}>{a.name}, {ROLE[a.role]}</option>)}
      </select>
    </label>
  );
}
export function SignedIn({ actor }: { actor: Actor }) {
  const { send, busy, router } = useSend();
  return (
    <div className="flex items-center gap-3"><span className="text-[14px]">{actor.name}, <span className="text-dim">{ROLE[actor.role]}</span></span>
      <button className="text-[14px] text-dim underline underline-offset-4 hover:text-ink" disabled={busy}
        onClick={async () => { await send("/api/auth", { op: "logout" }, false); router.push("/login"); router.refresh(); }}>Sign out</button></div>
  );
}
