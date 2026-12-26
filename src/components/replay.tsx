"use client";
import { useState } from "react";
import { SECONDARY } from "./ui";

export interface ReplayStep {
  key: string; who: "agent" | "safeguard" | "person" | "customer"; title: string; summary: string; when: string; ms: number | null; failed: boolean;
  input?: unknown; output?: unknown;
}
const WHO = { agent: ["Agent", "bg-ai", "text-ai"], safeguard: ["Safeguard", "bg-warn", "text-warn"], person: ["Person", "bg-ink", "text-ink"], customer: ["Customer", "bg-dim", "text-dim"] } as const;
const show = (v: unknown) => JSON.stringify(v, null, 2);

export function Replay({ steps }: { steps: ReplayStep[] }) {
  // null shows everything; a number plays the run one step at a time.
  const [at, setAt] = useState<number | null>(null);
  const shown = at === null ? steps : steps.slice(0, at + 1);
  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-canvas py-2">
        {at === null ? <button className={SECONDARY} onClick={() => setAt(0)}>Step through from the start</button> : <>
          <button className={SECONDARY} disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
          <button className={SECONDARY} disabled={at >= steps.length - 1} onClick={() => setAt(at + 1)}>Next step</button>
          <button className={SECONDARY} onClick={() => setAt(null)}>Show all</button></>}
        <p aria-live="polite" className="text-[14px] text-dim">{at === null ? `${steps.length} steps` : `Step ${at + 1} of ${steps.length}`}</p>
      </div>
      <ol className="space-y-0">
        {shown.map((s, i) => {
          const [name, dot, text] = WHO[s.who];
          return (
            <li key={s.key} className={`relative border-l border-line pb-5 pl-6 ${at === i ? "step-in" : ""}`}>
              <span aria-hidden className={`absolute -left-[6px] top-1.5 size-[11px] rounded-full ring-4 ring-canvas ${s.failed ? "bg-bad" : dot}`} />
              <div className="flex flex-wrap items-baseline gap-x-3"><h2 className="font-semibold">{s.title}</h2><span className={`text-[14px] ${text}`}>{name}</span>
                {s.failed && <span className="text-[14px] text-bad">Failed</span>}<span className="ml-auto text-[13px] text-dim">{s.when}{s.ms !== null && `, ${s.ms} ms`}</span></div>
              <p className="max-w-[75ch] break-words">{s.summary}</p>
              {(s.input !== undefined || s.output !== undefined) && <details className="mt-1"><summary className="inline-block text-[14px] text-dim underline underline-offset-4">Inputs and outputs</summary>
                <div className="mt-2 grid gap-2 lg:grid-cols-2">
                  {[["Input", s.input], ["Output", s.output]].map(([l, v]) => v !== undefined && v !== null ? <div key={l as string} className="min-w-0"><h3 className="text-[13px] text-dim">{l as string}</h3><pre tabIndex={0} className="max-h-72 overflow-auto rounded-md border border-line bg-surface p-3 text-[13px] leading-relaxed">{show(v)}</pre></div> : null)}
                </div></details>}
            </li>);
        })}
      </ol>
    </div>
  );
}
