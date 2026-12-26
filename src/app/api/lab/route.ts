import { z } from "zod";
import { handle } from "@/lib/http";
import { runScenario } from "@/lib/lab/run";
import { apiActor } from "@/lib/session";
export const maxDuration = 60;
const Body = z.object({ scenarioId: z.string().max(40), source: z.enum(["claude", "simulated"]), runId: z.uuid() });
export const POST = (req: Request) => handle(req, Body, async (b) => runScenario(await apiActor(), b.scenarioId, b.source, b.runId), "lab");
