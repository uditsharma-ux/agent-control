import { outsideSandbox, rpc, sandbox } from "../db/client";
import { agentMode, type AgentMode } from "../env";
export type { AgentMode };
import { claudeAgent, MODEL } from "./claude";
import { simulatedAgent } from "./simulated";
import type { AgentContext, AgentRun } from "./schema";

const DAILY_LIMIT = Number(process.env.CLAUDE_DAILY_LIMIT || 100);

/** Runs one agent. A failed Claude run is reported as a failure and never replaced by a simulated answer. */
export async function runAgent(c: AgentContext, mode: AgentMode = agentMode()): Promise<AgentRun> {
  const override = sandbox()?.agent;
  if (override) return override(c);
  let run: AgentRun;
  if (mode === "simulated") run = simulatedAgent(c);
  else if (await outsideSandbox(() => rpc<boolean>("ac_rate_limit", { bucket: "claude:day", limit: DAILY_LIMIT, seconds: 86_400 }))) run = await claudeAgent(c);
  else run = { runId: crypto.randomUUID(), steps: [], intent: null, knownSources: [], proposal: null, usage: { input: 0, output: 0 },
    error: `The daily limit of ${DAILY_LIMIT} Claude runs is used up.` };
  const entry = { source: mode, model: mode === "claude" ? MODEL : null, purpose: sandbox() ? "lab" : "case",
    ok: !run.error, error: run.error, inputTokens: run.usage.input || null, outputTokens: run.usage.output || null };
  await outsideSandbox(() => rpc("ac_log_agent_run", entry));
  return run;
}
