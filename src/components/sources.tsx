"use client";
import { X } from "lucide-react";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import type { SourceItem } from "@/lib/sources";
import { EvidencePicture } from "./evidence-picture";

const Ctx = createContext<{ sources: Record<string, SourceItem>; open: (id: string) => void }>({ sources: {}, open: () => {} });
const KIND = { record: ["Verified record", "text-ok"], claim: ["Customer claim, not verified", "text-warn"], policy: ["Policy clause", "text-ink"], document: ["Customer document", "text-warn"] } as const;

export function SourceProvider({ sources, children }: { sources: Record<string, SourceItem>; children: ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = (next: string) => { setId(next); if (!dialog.current?.open) dialog.current?.showModal(); };
  const s = id ? sources[id] : null;
  return (
    <Ctx.Provider value={{ sources, open }}>
      {children}
      <dialog ref={dialog} aria-labelledby="source-title" className="drawer border-l border-line bg-surface p-5 text-ink backdrop:bg-black/50"
        onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}>
        <div className="flex items-start justify-between gap-3">
          <div><h2 id="source-title" className="text-xl font-semibold">{s?.title ?? "Evidence"}</h2>{s && <p className={`text-[14px] ${KIND[s.kind][1]}`}>{KIND[s.kind][0]}</p>}</div>
          <button autoFocus aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-md hover:bg-raised" onClick={() => dialog.current?.close()}><X aria-hidden size={18} /></button>
        </div>
        {s && <div className="mt-4 space-y-4">
          {s.picture && <EvidencePicture kind={s.picture} />}
          {s.text && <p className="break-words">{s.kind === "claim" ? `“${s.text}”` : s.text}</p>}
          {s.rows && <dl className="divide-y divide-line border-y border-line">{s.rows.map(([k, v]) => <div key={k} className="grid grid-cols-[140px_1fr] gap-3 py-2"><dt className="text-dim">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>}
        </div>}
        <nav aria-label="All evidence on this case" className="mt-6 space-y-1"><h3 className="text-[14px] text-dim">Everything on this case</h3>
          <div className="flex flex-wrap gap-1.5">{Object.keys(sources).map((k) => <SourceChip key={k} id={k} />)}</div></nav>
      </dialog>
    </Ctx.Provider>
  );
}
/** A citation. If it points at nothing, it says so rather than pretending. */
export function SourceChip({ id }: { id: string }) {
  const { sources, open } = useContext(Ctx);
  const s = sources[id];
  const short = !s ? `${id}: not found` : id.startsWith("policy:") ? id.slice(7) : id.startsWith("refund:") ? `Refund ${id.slice(7)}` : id.startsWith("evidence:") ? `Photo ${id.slice(9)}` : { order: "Order", payment: "Payment", message: "Message" }[id] ?? id;
  if (!s) return <span className="rounded border border-bad/50 px-1.5 py-0.5 text-[13px] text-bad">{short}</span>;
  return <button type="button" onClick={() => open(id)} title={s.title} className="rounded border border-line px-1.5 py-0.5 text-[13px] text-dim transition-colors hover:border-ai hover:text-ink">{short}</button>;
}
