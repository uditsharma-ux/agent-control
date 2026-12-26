import Link from "next/link";
import { getCase } from "@/lib/service";
import { GuideExit } from "./guide-exit";

export const GUIDE_CASE = "RF-2048";
/** The guided demonstration. Its position is read from the case itself, so it cannot claim a step that did not happen. */
export async function Guide() {
  const b = await getCase(GUIDE_CASE);
  if (!b) return null;
  const did = (t: string) => b.events.some((e) => e.type === t);
  const open = !b.case.closed_at, c = `/cases/${GUIDE_CASE}`;
  const accepted = b.evidence.some((e) => e.status === "accepted");
  const steps = [
    { title: "The customer asks for a refund", done: true, hint: "", href: c },
    { title: "The agent gathers the records", done: true, hint: "", href: `${c}/replay` },
    { title: "The agent proposes the wrong amount", done: true, hint: "", href: c },
    { title: "The safeguards block it", done: true, hint: "", href: `${c}#checks` },
    { title: "You investigate and correct it", done: b.case.status === "ready" || did("refund.approved"), href: c,
      hint: !did("evidence.requested") ? "Open the case. Choose Request evidence and send the message."
        : !did("evidence.received") ? "Use the demo control to reply as the customer with a photo of damage."
        : !accepted ? "Look at the photo and confirm that it shows the damage."
        : "Choose Modify and set the amount to what is left: ₹6,499." },
    { title: "Every condition is checked again", done: b.case.status === "ready" || did("refund.approved"), hint: "Watch the policy checks turn green.", href: `${c}#checks` },
    { title: "You approve a simulated refund", done: did("refund.executed"), hint: "Choose Approve and confirm. No real money moves.", href: c },
    { title: "The decision is on record", done: false, hint: "Open the audit history for this case.", href: `/audit?q=${GUIDE_CASE}` },
  ];
  let current = steps.findIndex((s) => !s.done);
  if (current < 0 || (!open && b.case.status === "rejected")) current = 7;
  const s = steps[current];
  return (
    <section aria-label="Guided demonstration" className="border-b border-ai/35 bg-ai/8 px-4 py-2.5 lg:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="font-medium">Step {current + 1} of 8: {s.title}</p>
        <p className="text-[14px] text-dim">{b.case.status === "rejected" ? "You closed the case without a refund. That is a valid decision. Restart to try the other path." : s.hint}</p>
        <div className="ml-auto flex items-center gap-4"><Link href={s.href} className="text-[14px] font-medium text-ai underline underline-offset-4">Go to this step</Link><GuideExit /></div>
      </div>
      <ol aria-hidden className="mt-2 grid grid-cols-8 gap-1">{steps.map((x, i) => <li key={x.title} title={x.title} className={`h-1 rounded-full ${i < current ? "bg-ai" : i === current ? "bg-ink" : "bg-line"}`} />)}</ol>
    </section>
  );
}
