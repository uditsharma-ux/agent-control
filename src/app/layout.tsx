import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Guide } from "@/components/guide";
import { Nav, RolePicker, SignedIn } from "@/components/shell";
import { Chip } from "@/components/ui";
import { systemInfo } from "@/lib/service";
import { maybeActor } from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Agent Control", template: "%s | Agent Control" }, description: "Evidence before execution. Check AI refund decisions before any money moves." };
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const actor = await maybeActor();
  if (!actor) return <html lang="en" className={GeistSans.variable}><body className="min-h-dvh px-4 font-sans"><main>{children}</main></body></html>;
  const [info, jar] = await Promise.all([systemInfo(), cookies()]);
  const demo = info.auth === "demo";
  return (
    <html lang="en" className={GeistSans.variable}>
      <body className="min-h-dvh font-sans lg:grid lg:grid-cols-[208px_minmax(0,1fr)]">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-canvas focus:p-3">Skip to content</a>
        <aside className="border-line lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r">
          <Link href="/" className="flex items-center gap-2.5 px-5 py-3 text-[17px] font-semibold lg:h-15">
            <svg aria-hidden width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#5a5fe6" /><path d="M5 8h14M5 12h8M5 16h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" /><path d="m15 14 2 2 3-4" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Agent Control
          </Link>
          <Nav />
          {demo && <Link href="/demo" className="mx-3 mb-4 mt-auto hidden rounded-md border border-line px-3 py-2.5 text-[14px] hover:bg-surface lg:block">Guided demonstration<span className="block text-dim">Three minutes</span></Link>}
        </aside>
        <div className="min-w-0">
          <header className="flex min-h-15 flex-wrap items-center gap-x-3 gap-y-2 border-y border-line px-4 py-2 lg:border-t-0 lg:px-6">
            <Chip tone={info.agent === "claude" ? "ai" : "warn"}>{info.agent === "claude" ? `Claude is on: ${info.model}` : info.keyButOff ? "Simulated agent: live AI is off here" : "Simulated agent: no Claude key"}</Chip>
            <p className="text-[13px] text-dim">{demo ? "Demo with invented data. No real money moves." : "Refunds are simulated. No real money moves."}{info.db === "temporary" && " Changes may be lost."}{info.db === "visitor" && " This copy is yours and expires after a day without use."}</p>
            {demo && <Link href="/demo" className="text-[14px] text-ai underline underline-offset-4 lg:hidden">Guided demo</Link>}
            <div className="ml-auto">{demo ? <RolePicker actors={info.actors} current={actor.id} /> : <SignedIn actor={actor} />}</div>
          </header>
          {jar.get("ac_guide") && <Guide />}
          <main id="main" className="px-4 py-5 lg:px-6">{children}</main>
        </div>
      </body>
    </html>
  );
}
