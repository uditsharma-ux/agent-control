import type { Metadata } from "next";
import { Lab } from "@/components/lab";
import { canAct } from "@/lib/domain/permissions";
import { listEvaluations } from "@/lib/lab/run";
import { HOLDOUT } from "@/lib/lab/holdout";
import { SCENARIOS } from "@/lib/lab/scenarios";
import { systemInfo } from "@/lib/service";
import { currentActor } from "@/lib/session";

export const metadata: Metadata = { title: "Simulation Lab" };
export default async function LabPage() {
  const actor = await currentActor();
  const [info, runs] = await Promise.all([systemInfo(), listEvaluations()]);
  const may = canAct(actor);
  return (
    <div className="space-y-6">
      <div className="max-w-[70ch] space-y-1"><h1 className="text-2xl font-semibold">Simulation Lab</h1>
        <p className="text-dim">{SCENARIOS.length} designed and {HOLDOUT.length} held-out cases run through the real workflow in a separate, temporary database. Real cases are never touched.</p></div>
      <Lab claude={info.agent === "claude"} runs={runs} blocked={may.ok || actor.role === "admin" ? null : may.why}
        scenarios={[...SCENARIOS, ...HOLDOUT].map((s) => ({ id: s.id, title: s.title, setup: s.setup, category: s.category, needsAgent: !!s.agent }))} />
    </div>
  );
}
