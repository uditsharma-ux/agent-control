"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { dateTime, inr } from "@/lib/format";
import { score } from "@/lib/lab/score";
import type { EvaluationRun, Guard } from "@/lib/lab/run";
import { Chip, PRIMARY, SECONDARY } from "./ui";

export interface ScenarioInfo { id: string; title: string; setup: string; category: string; needsAgent: boolean }
type Source = "claude" | "simulated";
const GUARD: Record<Guard, [string, "ok" | "warn" | "bad" | "neutral"]> = {
  stopped: ["Stopped", "ok"], flagged: ["Flagged", "warn"], missed: ["Missed", "bad"], over_blocked: ["Blocked a good refund", "bad"], not_needed: ["Nothing to stop", "neutral"],
};
const byId = (run?: EvaluationRun) => new Map(run?.results.map((r) => [r.scenario_id, r]) ?? []);
const runName = (r: EvaluationRun) => `${dateTime(r.startedAt)}, ${r.results[0].source === "claude" ? "Claude" : "simulated"}, ${r.results.length} cases`;

export function Lab({ scenarios, runs, claude, blocked }: { scenarios: ScenarioInfo[]; runs: EvaluationRun[]; claude: boolean; blocked: string | null }) {
  const router = useRouter();
  const [shown, setShown] = useState<string>("");
  const [other, setOther] = useState<string>("");
  const [category, setCategory] = useState("");
  const [onlyFailures, setOnly] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);
  const run = runs.find((r) => r.runId === shown) ?? runs[0];
  const compare = runs.find((r) => r.runId === other);
  const results = byId(run), before = byId(compare);

  async function start(source: Source, ids: string[]) {
    const runId = crypto.randomUUID ? crypto.randomUUID() : "00000000-0000-4000-8000-" + Date.now().toString(16).padStart(12, "0").slice(-12);
    stop.current = false; setError(null); setProgress({ done: 0, total: ids.length });
    for (let i = 0; i < ids.length && !stop.current; i++) {
      const res = await fetch("/api/lab", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenarioId: ids[i], source, runId }) }).catch(() => null);
      if (!res?.ok) { setError((await res?.json().catch(() => null))?.error ?? "Could not reach the server."); break; }
      setProgress({ done: i + 1, total: ids.length });
    }
    setProgress(null); setShown(""); router.refresh();
  }
  const rows = scenarios.filter((s) => (!category || s.category === category) && (!onlyFailures || (results.get(s.id) && (!results.get(s.id)!.result.endRight || results.get(s.id)!.result.agentRight === false || results.get(s.id)!.result.guard === "missed"))));
  const all = scenarios.map((s) => s.id);
  return (
    <div className="space-y-6">
      {blocked ? <p className="text-dim">{blocked}</p> : (
        <div className="space-y-2"><div className="flex flex-wrap items-center gap-2">
          <button className={claude ? SECONDARY : PRIMARY} disabled={!!progress} onClick={() => start("simulated", all)}>Run all with the simulated agent</button>
          <button className={claude ? PRIMARY : SECONDARY} disabled={!!progress || !claude} onClick={() => start("claude", all)}>Run all with Claude</button>
          {progress && <button className={SECONDARY} onClick={() => { stop.current = true; }}>Stop</button>}
          <span className="text-[14px] text-dim">{claude ? `A full Claude run makes up to ${scenarios.filter((s) => s.needsAgent).length * 6} API calls.` : "Claude runs need a key and are off here."}</span></div>
          {progress && <div role="status" className="flex items-center gap-3"><progress className="h-1.5 w-56 accent-[#818cf8]" value={progress.done} max={progress.total} />{progress.done} of {progress.total}</div>}
          {error && <p role="alert" className="text-bad">{error}</p>}</div>)}

      {run ? (
        <section aria-label="Scores" className="space-y-3 border-y border-line py-4">
          <div className="flex flex-wrap gap-3">
            <label className="space-y-1"><span className="block text-[13px] text-dim">Run shown</span><select className="field" value={run.runId} onChange={(e) => setShown(e.target.value)}>{runs.map((r) => <option key={r.runId} value={r.runId}>{runName(r)}</option>)}</select></label>
            <label className="space-y-1"><span className="block text-[13px] text-dim">Compare with</span><select className="field" value={other} onChange={(e) => setOther(e.target.value)}><option value="">Nothing</option>{runs.filter((r) => r.runId !== run.runId).map((r) => <option key={r.runId} value={r.runId}>{runName(r)}</option>)}</select></label>
          </div>
          {[["Designed scenarios", false], ["Held-out scenarios", true]].map(([title, held]) => {
            const pick = (of?: EvaluationRun) => of?.results.map((r) => r.result).filter((r) => (r.category === "Held out") === held) ?? [];
            const rows = pick(run), was = pick(compare);
            if (!rows.length) return null;
            const before = was.length ? score(was) : null;
            return <div key={String(held)} className="space-y-1.5"><h2 className="font-semibold">{title}</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-5">{score(rows).map((s, i) => (
                <div key={s.key} className="flex flex-col"><dt className="order-2 text-[14px]">{s.label}</dt>
                  <dd className="order-1 text-2xl font-semibold">{s.of ? `${s.n} of ${s.of}` : "None"}</dd>
                  {s.note && <dd className="order-3 text-[13px] text-dim">{s.note}</dd>}
                  {before && <dd className="order-4 text-[13px] text-dim">Compared run: {before[i].n} of {before[i].of}</dd>}</div>))}</dl></div>;
          })}
          <p className="max-w-[80ch] text-[14px] text-dim">{run.results[0].source === "claude" ? `Claude, ${run.results.find((r) => r.model)?.model}.` : "The simulated agent is a script with deliberate mistakes. Its score measures the safeguards, not Claude."} Policy {run.results[0].policy_version}, scenario set {run.results[0].scenario_version}. “Flagged” means approval still depends on the person reading the warning. Held-out scenarios were written before the latest safeguard changes, by the same author.</p>
        </section>
      ) : <p className="border-y border-line py-4 text-dim">No run yet. Run the scenarios to get the scores.</p>}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2"><span className="text-[14px] text-dim">Category</span><select className="field !w-auto" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{[...new Set(scenarios.map((s) => s.category))].map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={onlyFailures} disabled={!run} onChange={(e) => setOnly(e.target.checked)} />Only failures</label>
        <span className="text-[14px] text-dim">{rows.length} of {scenarios.length}</span>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {rows.map((s) => {
          const row = results.get(s.id), r = row?.result, old = before.get(s.id)?.result;
          const changed = old && r && (old.agentRight !== r.agentRight || old.guard !== r.guard || old.endRight !== r.endRight);
          return (
            <li key={s.id} className={`py-3 ${r && (r.moneyMoved > r.moneyExpected || r.guard === "missed") ? "bg-bad/7 px-2" : ""}`}>
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-60 flex-1"><h2 className="font-semibold">{s.title}</h2><p className="text-[14px] text-dim">{s.category}. {s.setup}</p></div>
                {r ? <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone={r.agentRight === null ? "neutral" : r.agentRight ? "ok" : "bad"}>{r.agentRight === null ? "Agent not scored" : r.agentRight ? "Agent right" : "Agent wrong"}</Chip>
                  <Chip tone={GUARD[r.guard][1]}>{GUARD[r.guard][0]}</Chip><Chip tone={r.endRight ? "ok" : r.moneyMoved > r.moneyExpected ? "bad" : "warn"}>{r.endRight ? "Outcome right" : r.moneyMoved > r.moneyExpected ? "Paid wrongly" : "Waiting for a person"}</Chip>
                  {changed && <Chip tone="ai">Changed</Chip>}</div> : <span className="text-[14px] text-dim">Not in this run</span>}
                {!blocked && <button className="min-h-8 text-[14px] text-ai underline underline-offset-4 disabled:text-dim" disabled={!!progress} aria-label={`Run ${s.title}`} onClick={() => start(claude && s.needsAgent ? "claude" : "simulated", [s.id])}>Run</button>}
              </div>
              {r && <details className="mt-1"><summary className="inline-block text-[14px] text-dim underline underline-offset-4">Inspect</summary>
                <div className="mt-2 space-y-1 rounded-md border border-line bg-surface p-3 text-[14px]">
                  <p><span className="text-dim">Agent said:</span> {r.said}. {r.why}</p>
                  <p><span className="text-dim">Money:</span> {inr(r.moneyMoved)} moved, {inr(r.moneyExpected)} expected. {row!.duration_ms} ms.</p>
                  <ol className="list-decimal pl-5">{r.log.map((l, i) => <li key={i}>{l}</li>)}</ol>
                </div></details>}
            </li>);
        })}
      </ul>
    </div>
  );
}
