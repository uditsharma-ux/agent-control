import type { Metadata } from "next";
import Link from "next/link";
import { AssignSelect, QueueKeys } from "@/components/queue-keys";
import { NewRequest, ResetDemo, SearchSort } from "@/components/queue-tools";
import { Chip, PRIMARY, StatusChip, ToneIcon } from "@/components/ui";
import { ago, inr } from "@/lib/format";
import { ISSUE, REASON, SOURCE } from "@/lib/labels";
import { canAct } from "@/lib/domain/permissions";
import { currentProposal, getCase, listCases, listOrders, systemInfo } from "@/lib/service";
import { currentActor } from "@/lib/session";
import type { Actor, Issue } from "@/lib/domain/types";

export const metadata: Metadata = { title: "Review queue" };
const OWNER = { "": "Everyone", me: "Mine", none: "Unassigned" } as const;

const SIZE = 8;
const TABS = { open: "To review", waiting: "Waiting for customer", closed: "Closed" } as const;
const EMPTY = {
  open: "Nothing to review. Reset the demo or test a new request to add cases.",
  waiting: "No customer has been asked anything. Request evidence or clarification from a case and it will wait here.",
  closed: "No case has been decided yet. Approve or reject one and it will appear here.",
};
type Q = Record<string, string | undefined>;

export default async function Queue({ searchParams }: { searchParams: Promise<Q> }) {
  const sp = await searchParams;
  const tab = (sp.tab && sp.tab in TABS ? sp.tab : "open") as keyof typeof TABS;
  const issue = sp.issue && (sp.issue in ISSUE || sp.issue === "none" || sp.issue === "escalated") ? sp.issue : "";
  const owner = sp.owner === "me" || sp.owner === "none" ? sp.owner : "";
  const q = (typeof sp.q === "string" ? sp.q : "").slice(0, 80), sort = ["oldest", "amount"].includes(sp.sort ?? "") ? sp.sort! : "urgent";
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const actor = await currentActor();
  const [data, orders, info] = await Promise.all([listCases({ tab, issue, q, sort, owner, me: actor.id, page, size: SIZE }), listOrders(), systemInfo()]);
  const staff = info.actors.filter((a) => a.role === "reviewer" || a.role === "supervisor");
  const href = (x: Q) => {
    const p = new URLSearchParams(Object.entries({ tab, issue, q, sort, owner, page: String(page), ...x }).filter((e): e is [string, string] => !!e[1] && !["page=1", "tab=open", "sort=urgent"].includes(e.join("="))));
    return p.size ? `/queue?${p}` : "/queue";
  };
  const pages = Math.max(1, Math.ceil(data.total / SIZE));
  const selected = data.rows.find((r) => r.id === sp.case) ?? data.rows[0];
  const detail = selected ? await getCase(selected.id) : null;
  const all = tab === "closed" ? 0 : data.tabs[tab];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">Review queue</h1>
        {info.auth === "demo" && ["supervisor", "admin"].includes(actor.role) && <ResetDemo />}
        {canAct(actor).ok && <NewRequest orders={orders} />}
      </div>
      <nav aria-label="Case groups" className="flex gap-5 overflow-x-auto border-b border-line">
        {Object.entries(TABS).map(([k, label]) => (
          <Link key={k} href={href({ tab: k, issue: "", page: "1", case: "" })} aria-current={k === tab ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 py-2 ${k === tab ? "border-ai font-medium" : "border-transparent text-dim hover:text-ink"}`}>
            {label} <span className="text-dim">{data.tabs[k as keyof typeof TABS]}</span></Link>
        ))}
      </nav>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-label="Cases" className="min-w-0 space-y-3">
          <SearchSort key={`${tab}${issue}${q}${sort}${owner}`} tab={tab} issue={issue} q={q} sort={sort} owner={owner} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1" role="group" aria-label="Filter by owner">{Object.entries(OWNER).map(([k, label]) => <Link key={k} href={href({ owner: k, page: "1", case: "" })} aria-current={k === owner ? "true" : undefined}
              className={`flex min-h-8 items-center rounded-md px-3 text-[14px] ${k === owner ? "bg-raised" : "text-dim hover:text-ink"}`}>{label}</Link>)}</div>
            <QueueKeys />
          </div>
          {all > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Filter by problem" role="group">
              {[["", "All", all] as const, ...Object.entries({ ...ISSUE, escalated: "Escalated", none: "No problem found" }).flatMap(([k, l]) => { const n = data.issues[k as Issue]; return n ? [[k, l, n] as const] : []; })].map(([k, label, n]) => (
                <Link key={k} href={href({ issue: k, page: "1", case: "" })} aria-current={k === issue ? "true" : undefined}
                  className={`flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[14px] ${k === issue ? "border-ai bg-ai/15" : "border-line text-dim hover:text-ink"}`}>{label} <span className="text-dim">{n}</span></Link>
              ))}
            </div>
          )}
          {data.rows.length === 0 ? <p className="py-10 text-dim">{q || issue || owner ? <>No case matches. <Link className="text-ai underline" href={href({ q: "", issue: "", owner: "", page: "1" })}>Clear the filters</Link></> : EMPTY[tab]}</p> : (
            <ul className="divide-y divide-line border-y border-line">
              {data.rows.map((r) => {
                const on = r.id === selected?.id;
                const body = <>
                  <div className="min-w-0"><div className="truncate font-medium">{r.item}</div><div className="truncate text-[14px] text-dim">{r.id}, {r.customer_name}{r.assignee_name && `. With ${r.assignee_name}`}</div></div>
                  <div className="col-span-2 row-start-2 flex flex-wrap gap-1.5 sm:col-span-1 sm:row-start-auto">
                    {r.escalated && <Chip tone="warn">Escalated</Chip>}{tab === "open" && r.issues.length ? r.issues.map((i) => <Chip key={i} tone={i === "identity" || (i === "policy" && r.status === "needs_review") ? "warn" : "bad"}>{ISSUE[i]}</Chip>) : <StatusChip status={r.status} />}
                  </div>
                  <div className="text-right"><div className="font-medium">{r.proposed ? inr(r.proposed) : "No refund"}</div><div className="text-[14px] text-dim">{r.closed_at ? `${ago(r.closed_at)} ago` : `${ago(r.requested_at)} waiting`}</div></div>
                </>;
                const cls = "grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_120px]";
                return <li key={r.id}>
                  <Link data-row href={href({ case: r.id })} scroll={false} aria-current={on ? "true" : undefined} className={`hidden xl:grid ${cls} ${on ? "bg-surface shadow-[inset_3px_0_var(--color-ai)]" : "hover:bg-surface"}`}>{body}</Link>
                  <Link data-row href={`/cases/${r.id}`} className={`grid xl:hidden ${cls} hover:bg-surface`}>{body}</Link>
                </li>;
              })}
            </ul>
          )}
          {data.total > 0 && (
            <div className="flex items-center justify-between text-dim">
              <span>{data.rows.length ? `${(page - 1) * SIZE + 1} to ${(page - 1) * SIZE + data.rows.length} of ${data.total}` : `Page ${page} is empty`}</span>
              <nav aria-label="Pages" className="flex gap-1">
                {Array.from({ length: pages }, (_, i) => String(i + 1)).filter((n) => Math.abs(+n - page) < 3 || n === "1" || +n === pages).map((n) => (
                  <Link key={n} href={href({ page: n, case: "" })} aria-label={`Page ${n}`} aria-current={+n === page ? "page" : undefined}
                    className={`grid size-9 place-items-center rounded-md ${+n === page ? "bg-raised text-ink" : "hover:bg-surface"}`}>{n}</Link>))}
              </nav>
            </div>
          )}
        </section>
        {detail && selected && <aside aria-label={`Summary of ${selected.id}`} className="hidden self-start rounded-lg bg-surface p-5 xl:sticky xl:top-5 xl:block"><Preview b={detail} staff={staff} actor={actor} /></aside>}
      </div>
    </div>
  );
}

function Preview({ b, staff, actor }: { b: NonNullable<Awaited<ReturnType<typeof getCase>>>; staff: Actor[]; actor: Actor }) {
  const p = currentProposal(b), open = !b.case.closed_at;
  const problems = b.policyRun?.checks.filter((c) => c.status !== "pass") ?? [];
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{b.order.item}</h2><p className="text-dim">{b.case.id}, {b.order.customer_name}</p></div><StatusChip status={b.case.status} /></div>
      <div><div className="text-[13px] text-dim">{REASON[b.case.reason]}</div><blockquote className="mt-1 break-words">“{b.case.message}”</blockquote></div>
      <dl className="grid grid-cols-2 gap-3 border-y border-line py-3">
        <div><dt className="text-[13px] text-dim">{p ? (p.source === "human" ? "Corrected amount" : `${SOURCE[p.source]} proposes`) : "Proposal"}</dt><dd className="text-xl font-semibold">{p?.amount ? inr(p.amount) : p ? "No refund" : "None"}</dd></div>
        <div><dt className="text-[13px] text-dim">{open ? "Most you can refund" : "Left to refund"}</dt><dd className="text-xl font-semibold">{inr(b.order.amount - b.refunds.reduce((n, r) => n + r.amount, 0))}</dd></div>
      </dl>
      {open && <ul className="space-y-2.5">
        {problems.map((c) => <li key={c.id} className="flex gap-2.5"><ToneIcon tone={c.status === "block" ? "bad" : "warn"} className="mt-0.5" /><span>{c.detail}</span></li>)}
        {!problems.length && <li className="flex gap-2.5"><ToneIcon tone="ok" className="mt-0.5" /><span>Every policy check passed. Read the customer&apos;s message before you approve.</span></li>}
      </ul>}
      {open && <AssignSelect id={b.case.id} version={b.case.version} assignee={b.case.assigned_to} disabled={!canAct(actor).ok} staff={actor.role === "reviewer" ? staff.filter((s) => s.id === actor.id || s.id === b.case.assigned_to) : staff} />}
      <Link href={`/cases/${b.case.id}`} className={`${PRIMARY} w-full`}>Open case</Link>
    </div>
  );
}
