"use client";
import { Plus, Search } from "lucide-react";
import { useRef, useState } from "react";
import { REASON } from "@/lib/labels";
import { BTN, PRIMARY, SECONDARY } from "./ui";
import { useSend } from "./use-send";

export function SearchSort({ tab, issue, q, sort, owner }: { tab: string; issue: string; q: string; sort: string; owner: string }) {
  return (
    <form action="/queue" className="flex flex-wrap gap-2">
      <input type="hidden" name="tab" value={tab} />{issue && <input type="hidden" name="issue" value={issue} />}{owner && <input type="hidden" name="owner" value={owner} />}
      <div className="relative min-w-52 flex-1"><Search aria-hidden size={16} className="absolute left-3 top-3 text-dim" />
        <input name="q" type="search" defaultValue={q} aria-label="Search by customer, item, case or order" placeholder="Customer, item, case or order" className="field !pl-9" /></div>
      <select name="sort" aria-label="Sort by" defaultValue={sort} className="field !w-auto" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        <option value="urgent">Riskiest first</option><option value="oldest">Waiting longest</option><option value="amount">Largest amount</option>
      </select>
    </form>
  );
}
export function NewRequest({ orders }: { orders: { id: string; item: string; customer: string }[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { send, busy, error, router } = useSend();
  return (
    <>
      <button className={SECONDARY} onClick={() => dialog.current?.showModal()}><Plus aria-hidden size={17} />Test a request</button>
      <dialog ref={dialog} aria-labelledby="new-title" className="m-auto w-[min(520px,calc(100vw-24px))] rounded-lg border border-line bg-surface p-5 text-ink backdrop:bg-black/60">
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          const r = await send<{ id: string }>("/api/cases", Object.fromEntries(new FormData(e.currentTarget)), false);
          if (r) router.push(`/cases/${r.id}`);
        }}>
          <h2 id="new-title" className="text-xl font-semibold">Test a refund request</h2>
          <p className="text-dim">Write as a customer. The AI answers, then the policy checks run on its answer.</p>
          <label className="block space-y-1"><span>Order</span><select name="orderId" className="field">{orders.map((o) => <option key={o.id} value={o.id}>{o.item}, {o.customer}</option>)}</select></label>
          <label className="block space-y-1"><span>Reason the customer picks</span><select name="reason" className="field">{Object.entries(REASON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="block space-y-1"><span>Message</span><textarea name="message" required minLength={5} maxLength={1000} rows={4} className="field" /></label>
          {error && <p role="alert" className="text-bad">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" className={SECONDARY} onClick={() => dialog.current?.close()}>Cancel</button>
            <button className={PRIMARY} disabled={busy}>{busy ? "Asking the AI…" : "Send request"}</button></div>
        </form>
      </dialog>
    </>
  );
}
export function ResetDemo() {
  const { send, busy, error } = useSend();
  const [sure, setSure] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button className={`${BTN} ${sure ? "bg-bad/15 text-bad" : "text-dim hover:text-ink"}`} disabled={busy} onBlur={() => setSure(false)}
        onClick={async () => { if (!sure) return setSure(true); await send("/api/reset", {}); setSure(false); }}>
        {busy ? "Resetting…" : sure ? "Erase all changes and reset" : "Reset demo"}</button>
      {error && <span role="alert" className="text-bad">{error}</span>}
    </span>
  );
}
