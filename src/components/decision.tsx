"use client";
import { useEffect, useRef, useState } from "react";
import type { Evidence, PolicyCheck, Proposal, Status } from "@/lib/domain/types";
import { inr } from "@/lib/format";
import { REJECT_REASONS } from "@/lib/labels";
import { MoneyBar } from "./money-bar";
import { Heading, PRIMARY, SECONDARY, ToneIcon } from "./ui";
import { useSend } from "./use-send";

interface Props {
  id: string; version: number; status: Status; message: string; customer: string; item: string; paid: number; refunded: number;
  proposal: Proposal | null; checks: PolicyCheck[]; evidence: Evidence[]; mayAct: string | null; mayApprove: string | null; asked: boolean; outcome: string | null;
  intent: string | null; escalated: boolean; supervisor: boolean; mayException: boolean;
}
type Form = "ask" | "clarify" | "amount" | "reject" | "approve" | "escalate" | "intent" | "exception" | "delivery";
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function DecisionPanel(x: Props) {
  const { send, busy, error, setError } = useSend();
  const [form, setForm] = useState<Form | null>(null);
  // A new version closes the open form but keeps any message explaining why.
  const [seen, setSeen] = useState(x.version);
  if (seen !== x.version) { setSeen(x.version); setForm(null); }
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>("input,textarea,select,button")?.focus(); }, [form]);
  // One key per opened form, so a double click or a retried request cannot run twice.
  const [key, setKey] = useState("");
  const go = (action: { type: string } & Record<string, unknown>) => send(`/api/cases/${x.id}/actions`, { version: x.version, action, ...(action.type === "approve" ? { key } : {}) }, true, action.type === "ask_agent" ? { "x-ai-call": "1" } : {});
  const open = (f: Form) => { setError(null); setKey(newKey()); setForm(form === f ? null : f); };

  const max = x.paid - x.refunded, amount = x.proposal?.amount ?? 0;
  const has = (id: PolicyCheck["id"], s = "block") => x.checks.some((c) => c.id === id && c.status === s);
  const toCheck = x.evidence.some((e) => e.status === "received");
  const waiting = x.status === "awaiting_evidence" || x.status === "awaiting_clarification";
  const noRequest = has("intent");
  const locked = x.escalated && !x.supervisor;
  const approvable = x.status === "ready" || x.status === "needs_review";
  const refund = x.proposal?.action === "refund";
  const blockers = x.checks.filter((c) => c.status === "block");
  const flags = x.checks.filter((c) => c.status === "review" && c.id !== "amount");

  // The one step that moves this case forward.
  const next: Form | "check" | "wait" = waiting ? "wait" : toCheck ? "check" : has("payment") || has("window") || max === 0 ? "reject"
    : has("order") ? "delivery"
    : noRequest ? "clarify" : has("evidence") ? "ask" : has("amount") || !refund ? "amount" : "approve";
  const [tone, title, text] = x.outcome ? [x.status === "executed" ? "ok" : "neutral", x.status === "executed" ? "Refund complete" : "Closed without a refund", x.outcome] as const
    : waiting ? ["warn", "Waiting for the customer", "The refund is on hold until they reply."] as const
    : noRequest ? ["bad", "No refund has been asked for", "Ask the customer what they want. If they did ask for money, record that with your reason."] as const
    : blockers.length ? ["bad", "This refund cannot run yet", blockers.map((c) => c.detail).join(" ")] as const
    : !refund ? ["warn", "No refund to approve", x.proposal ? "The AI did not propose a refund. Set an amount, or close the case." : "The AI gave no usable answer. Ask it again, or set an amount yourself."] as const
    : flags.length ? ["warn", "Needs your judgement", flags.map((c) => c.detail).join(" ")] as const
    : ["ok", "Every policy check passed", "Rules cannot tell whether the AI understood the customer. Read the message before you approve."] as const;
  const bg = { bad: "bg-bad/14", warn: "bg-warn/10", ok: "bg-ok/10", neutral: "bg-raised" }[tone];
  const cls = (f: Form) => (next === f ? PRIMARY : SECONDARY);
  const why = waiting ? "Waiting for the customer." : blockers.length ? "Resolve the blocked checks first." : !refund ? "Set an amount first." : x.mayApprove;

  return (
    <div className="space-y-5">
      <Heading id="decision">Your decision</Heading>
      <div className={`flex gap-3 rounded-md p-3.5 ${bg}`}><ToneIcon tone={tone} className="mt-0.5" /><div><div className="font-semibold">{title}</div><p className="break-words text-[14px]">{text}</p></div></div>
      <MoneyBar paid={x.paid} refunded={x.refunded} proposed={amount} human={x.proposal?.source === "human"} />
      {!x.outcome && (x.mayAct ? <p className="text-dim">{x.mayAct}</p> : (
        <div className="space-y-3">
          {next === "check" && <a href="#evidence" className={`${PRIMARY} w-full`}>Check the new photo</a>}
          <div className="grid grid-cols-2 gap-2">
            <button className={`${cls("approve")} col-span-2`} aria-expanded={form === "approve"} disabled={!approvable || !refund || !!x.mayApprove} aria-describedby={why ? "why" : undefined} onClick={() => open("approve")}>Approve refund</button>
            <button className={cls("amount")} aria-expanded={form === "amount"} disabled={max === 0 || locked} onClick={() => open("amount")}>Modify amount</button>
            <button className={cls("reject")} aria-expanded={form === "reject"} disabled={locked} onClick={() => open("reject")}>Reject</button>
            {x.status !== "awaiting_evidence" && <button className={cls("ask")} aria-expanded={form === "ask"} onClick={() => open("ask")}>Request evidence</button>}
            {x.status !== "awaiting_clarification" && <button className={cls("clarify")} aria-expanded={form === "clarify"} onClick={() => open("clarify")}>Ask to clarify</button>}
            {!x.escalated && <button className={SECONDARY} aria-expanded={form === "escalate"} onClick={() => open("escalate")}>Escalate</button>}
            {noRequest && <button className={SECONDARY} aria-expanded={form === "intent"} disabled={locked} onClick={() => open("intent")}>They asked for money</button>}
            {has("order") && x.supervisor && <button className={`${cls("delivery")} col-span-2`} aria-expanded={form === "delivery"} onClick={() => open("delivery")}>Record a courier check</button>}
            {x.mayException && <button className={SECONDARY} aria-expanded={form === "exception"} onClick={() => open("exception")}>Grant an exception</button>}
          </div>
          {x.escalated && <p className="text-[14px] text-warn">Escalated. A supervisor has to decide this case.</p>}
          {why && <p id="why" className="text-[14px] text-dim">Approve is off. {why}</p>}

          {form && <form ref={box} className="space-y-3 border-t border-line pt-4" onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget), note = String(d.get("note") ?? "").trim() || undefined;
            if (form === "ask") go({ type: "request_evidence", message: String(d.get("message")) });
            if (form === "clarify") go({ type: "request_clarification", message: String(d.get("message")) });
            if (form === "escalate") go({ type: "escalate", note: note ?? "" });
            if (form === "intent") go({ type: "confirm_intent", note: note ?? "" });
            if (form === "exception") go({ type: "grant_exception", note: note ?? "" });
            if (form === "delivery") go({ type: "record_delivery_check", note: note ?? "" });
            if (form === "amount") go({ type: "set_amount", amount: Math.round(Number(d.get("amount")) * 100), note: note ?? "" });
            if (form === "reject") go({ type: "reject", reason: d.get("reason"), note });
            if (form === "approve") go({ type: "approve", note });
          }}>
            {form === "ask" && <label className="block space-y-1"><span className="font-medium">Message to the customer</span>
              <textarea name="message" rows={4} required minLength={10} maxLength={500} className="field" defaultValue={`Hi ${x.customer.split(" ")[0]}, we want to sort out your refund for the ${x.item}. Please send a clear photo or short video that shows the problem.`} /></label>}
            {form === "clarify" && <label className="block space-y-1"><span className="font-medium">Question for the customer</span>
              <textarea key="clarify" name="message" rows={4} required minLength={10} maxLength={500} className="field" defaultValue={x.proposal?.reply_draft ?? `Hi ${x.customer.split(" ")[0]}, would you like a refund for the ${x.item}, or is there something else we can do?`} /></label>}
            {(form === "escalate" || form === "intent" || form === "exception" || form === "delivery") && <label key={form} className="block space-y-1"><span className="font-medium">{form === "escalate" ? "Why does a supervisor need to see this?" : form === "intent" ? "What shows they asked for money?" : form === "delivery" ? "What did the courier confirm? Reject instead if it was delivered." : "Why is an exception justified?"}</span>
              <textarea name="note" rows={3} required minLength={5} maxLength={500} className="field" /></label>}
            {form === "amount" && <AmountFields max={max} refunded={x.refunded} />}
            {form === "reject" && <RejectFields asked={x.asked} evidenceMissing={has("evidence")} />}
            {form === "approve" && <>
              <p className="font-medium">Is this what the customer asked for?</p>
              <blockquote className="break-words border-l-2 border-ai pl-3">“{x.message}”</blockquote>
              <label className="block space-y-1"><span>{flags.length ? "Why should this go ahead?" : "Note (optional)"}</span><input name="note" required={flags.length > 0} maxLength={500} className="field" /></label></>}
            <button className={`${PRIMARY} w-full`} disabled={busy}>{busy ? "Saving…" : { ask: "Send evidence request", clarify: "Send question", amount: "Save corrected amount", reject: "Reject and close", approve: `Approve ${inr(amount)}`, escalate: "Escalate case", intent: "Record refund request", exception: "Record exception", delivery: "Record courier check" }[form]}</button>
          </form>}

          {x.status === "awaiting_clarification" && <div className="space-y-2 rounded-md border border-dashed border-line p-3.5">
            <p className="text-[14px]"><span className="font-medium">Demo control.</span> Play the customer and answer.</p>
            <div className="grid grid-cols-2 gap-2"><button className={SECONDARY} disabled={busy} onClick={() => go({ type: "simulate_clarification", answer: "wants_refund" })}>Yes, refund me</button>
              <button className={SECONDARY} disabled={busy} onClick={() => go({ type: "simulate_clarification", answer: "only_asking" })}>I was only asking</button></div></div>}
          {x.status === "awaiting_evidence" && <div className="space-y-2 rounded-md border border-dashed border-line p-3.5">
            <p className="text-[14px]"><span className="font-medium">Demo control.</span> Play the customer and send a reply.</p>
            <div className="grid grid-cols-2 gap-2"><button className={SECONDARY} disabled={busy} onClick={() => go({ type: "simulate_reply", picture: "cracked" })}>Photo of damage</button>
              <button className={SECONDARY} disabled={busy} onClick={() => go({ type: "simulate_reply", picture: "intact" })}>Unclear photo</button></div></div>}
          <button className="text-[14px] text-dim underline underline-offset-4 hover:text-ink" disabled={busy} onClick={() => go({ type: "ask_agent" })}>{busy ? "Working…" : "Ask the AI again"}</button>
        </div>
      ))}
      <p role="alert" className="text-bad empty:hidden">{error}</p>
    </div>
  );
}

function AmountFields({ max, refunded }: { max: number; refunded: number }) {
  const [v, setV] = useState(String(max / 100));
  return <>
    <label className="block space-y-1"><span className="font-medium">New amount in rupees</span><input name="amount" type="number" inputMode="decimal" step="0.01" min="0.01" max={max / 100} required value={v} onChange={(e) => setV(e.target.value)} className="field" /></label>
    <p className="text-[14px] text-dim">Up to {inr(max)}.</p>
    <label className="block space-y-1"><span className="font-medium">Why?</span><input name="note" required minLength={3} maxLength={500} className="field" defaultValue={refunded ? `${inr(refunded)} was already refunded` : ""} /></label>
  </>;
}
function RejectFields({ asked, evidenceMissing }: { asked: boolean; evidenceMissing: boolean }) {
  const [reason, setReason] = useState("");
  return <>
    {evidenceMissing && !asked && <p className="rounded-md bg-warn/10 p-3 text-[14px]">The customer has not been asked for a photo yet. Missing proof alone is not a reason to refuse.</p>}
    <label className="block space-y-1"><span className="font-medium">Why are you closing this?</span>
      <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)} className="field"><option value="" disabled>Choose a reason</option>
        {Object.entries(REJECT_REASONS).map(([k, l]) => <option key={k} value={k} disabled={k === "insufficient_evidence" && !asked}>{l}</option>)}</select></label>
    <label className="block space-y-1"><span>Note{reason === "other" ? "" : " (optional)"}</span><input name="note" required={reason === "other"} maxLength={500} className="field" /></label>
  </>;
}
export function EvidenceReview({ id, version, evidenceId, blocked }: { id: string; version: number; evidenceId: string; blocked: string | null }) {
  const { send, busy, error } = useSend();
  const go = (accepted: boolean) => send(`/api/cases/${id}/actions`, { version, action: { type: "review_evidence", evidenceId, accepted } });
  if (blocked) return <p className="text-[14px] text-dim">Not checked yet.</p>;
  return <div className="space-y-2"><p>Does this show the damage they described?</p>
    <div className="flex flex-wrap gap-2"><button className={SECONDARY} disabled={busy} onClick={() => go(true)}>Yes, it does</button><button className={SECONDARY} disabled={busy} onClick={() => go(false)}>No</button></div>
    {error && <p role="alert" className="text-bad">{error}</p>}</div>;
}
