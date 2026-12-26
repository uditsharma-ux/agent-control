import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SECONDARY } from "@/components/ui";
import { dateTime, inr } from "@/lib/format";
import { EVENT, ROLE, STATUS } from "@/lib/labels";
import { listEvents } from "@/lib/service";
import { currentActor } from "@/lib/session";

export const metadata: Metadata = { title: "Audit history" };
const WHO = { "": "Everything", people: "People", ai: "AI agent" } as const;
const SIZE = 25;
type Q = { who?: string; page?: string; q?: string; type?: string };

export default async function Audit({ searchParams }: { searchParams: Promise<Q> }) {
  await currentActor();
  const sp = await searchParams;
  const who = sp.who && sp.who in WHO ? sp.who : "", q = (typeof sp.q === "string" ? sp.q : "").slice(0, 80);
  const type = sp.type && sp.type in EVENT ? sp.type : "", page = Math.min(10_000, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const { rows, total } = await listEvents({ who, q, type, page, size: SIZE });
  const link = (x: Q) => {
    const p = new URLSearchParams(Object.entries({ who, q, type, ...x }).filter((e): e is [string, string] => !!e[1] && e.join("=") !== "page=1"));
    return p.size ? `/audit?${p}` : "/audit";
  };
  const single = /^RF-\d+$/i.test(q.trim()) ? q.trim().toUpperCase() : null;
  return (
    <div className="space-y-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold">Audit history</h1><p className="text-dim">Every change to every case, newest first. Entries cannot be edited or deleted.</p></div>
      <form action="/audit" className="flex flex-wrap gap-2">
        {who && <input type="hidden" name="who" value={who} />}
        <div className="relative min-w-52 flex-1"><Search aria-hidden size={16} className="absolute left-3 top-3 text-dim" /><input name="q" type="search" defaultValue={q} key={q} aria-label="Search by case, person, customer, item or note" placeholder="Case, person, customer, item or note" className="field !pl-9" /></div>
        <select name="type" aria-label="Kind of event" defaultValue={type} key={type} className="field !w-auto"><option value="">Any event</option>{Object.entries(EVENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className={SECONDARY}>Search</button>
      </form>
      <nav aria-label="Filter by who acted" className="flex gap-5 border-b border-line">{Object.entries(WHO).map(([k, label]) => <Link key={k} href={link({ who: k, page: "1" })} aria-current={k === who ? "page" : undefined} className={`-mb-px border-b-2 py-2 ${k === who ? "border-ai font-medium" : "border-transparent text-dim hover:text-ink"}`}>{label}</Link>)}</nav>
      {single && total > 0 && <p><Link href={`/cases/${single}/replay`} className="text-ai underline underline-offset-4">Reconstruct {single} step by step</Link></p>}
      {rows.length === 0 ? <p className="py-10 text-dim">No entry matches. <Link className="text-ai underline" href="/audit">Show everything</Link></p> : (
        <div className="overflow-x-auto" tabIndex={0}><table className="w-full text-left max-md:block md:min-w-[720px]">
          <thead className="text-[14px] text-dim max-md:sr-only"><tr>{["When", "Who", "What", "Case", "Status after"].map((h) => <th key={h} scope="col" className="border-b border-line py-2 pr-4 font-normal">{h}</th>)}</tr></thead>
          <tbody className="max-md:block">{rows.map((e) => { const amt = Number(e.detail.to ?? e.detail.amount); const note = String(e.detail.note ?? e.detail.message ?? e.detail.error ?? ""); return (
            <tr key={e.id} className="border-b border-line align-top max-md:flex max-md:flex-wrap max-md:gap-x-3 max-md:py-2"><td className="whitespace-nowrap text-dim max-md:order-2 max-md:text-[14px] md:py-2 md:pr-4">{dateTime(e.created_at)}</td>
              <td className="whitespace-nowrap max-md:order-3 max-md:text-[14px] md:py-2 md:pr-4">{e.actor_name}{["reviewer", "supervisor", "admin"].includes(e.actor_role) && <span className="text-dim">, {ROLE[e.actor_role].toLowerCase()}</span>}</td>
              <td className="max-md:order-1 max-md:w-full md:py-2 md:pr-4">{EVENT[e.type] ?? e.type}{amt > 0 && <span className="text-dim"> {inr(amt)}</span>}{note && <span className="block max-w-[50ch] break-words text-[14px] text-dim">{note}</span>}</td>
              <td className="whitespace-nowrap max-md:order-4 max-md:text-[14px] md:py-2 md:pr-4"><Link href={`/cases/${e.case_id}`} className="underline decoration-line underline-offset-4 hover:decoration-ai">{e.case_id}</Link></td>
              <td className="text-dim max-md:order-5 max-md:text-[14px] md:py-2">{e.to_status && STATUS[e.to_status].label}</td></tr>); })}</tbody></table></div>)}
      {total > SIZE && <div className="flex gap-4 text-dim"><span>Page {page} of {Math.ceil(total / SIZE)}, {total} entries</span>{page > 1 && <Link className="underline" href={link({ page: String(page - 1) })}>Newer</Link>}{page * SIZE < total && <Link className="underline" href={link({ page: String(page + 1) })}>Older</Link>}</div>}
    </div>
  );
}
