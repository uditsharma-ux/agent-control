import { inr } from "@/lib/format";

/** The order price as a length. A proposal that does not fit runs past the end, in red. */
export function MoneyBar({ paid, refunded, proposed, human }: { paid: number; refunded: number; proposed: number; human: boolean }) {
  const left = paid - refunded, over = Math.max(0, proposed - left), scale = Math.max(paid, refunded + proposed);
  const pct = (n: number) => `${(n / scale) * 100}%`;
  return (
    <figure className="space-y-2.5" aria-label={`${inr(paid)} paid, ${inr(refunded)} already refunded, ${inr(left)} left. Proposed ${inr(proposed)}${over ? `, ${inr(over)} too much` : ""}.`}>
      <div className="flex items-end justify-between gap-4">
        <div><div className="text-[13px] text-dim">{human ? "Corrected amount" : "AI proposes"}</div>
          <div className={`text-3xl font-semibold tracking-tight ${over ? "text-bad" : ""}`}>{proposed ? inr(proposed) : "No refund"}</div></div>
        <div className="text-right"><div className="text-[13px] text-dim">Most you can refund</div><div className="text-3xl font-semibold tracking-tight">{inr(left)}</div></div>
      </div>
      <div aria-hidden className="space-y-1">
        <div className="flex h-3" style={{ width: pct(paid) }}>
          {refunded > 0 && <div style={{ width: `${(refunded / paid) * 100}%`, background: "repeating-linear-gradient(135deg,#4a5368 0 3px,#2d3444 3px 6px)" }} />}
          <div className="flex-1 bg-[#4a5368]" />
        </div>
        <div className="flex h-3" style={{ paddingLeft: pct(refunded) }}>
          <div className="bg-ai" style={{ width: `${((proposed - over) / (scale - refunded || 1)) * 100}%` }} />
          {over > 0 && <div className="bg-bad" style={{ width: `${(over / (scale - refunded || 1)) * 100}%` }} />}
        </div>
      </div>
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-[13px] text-dim">
        <span>{inr(paid)} paid{refunded ? `, ${inr(refunded)} already refunded` : ", nothing refunded yet"}</span>
        {over > 0 && <span className="font-medium text-bad">{inr(over)} too much</span>}
      </figcaption>
    </figure>
  );
}
