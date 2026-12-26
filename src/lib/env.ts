export type AuthMode = "demo" | "supabase";
/** Demo: pick a person from a list. Supabase: real sign-in. */
export const authMode = (): AuthMode =>
  process.env.AUTH_MODE === "supabase" && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "demo";

export type AgentMode = "claude" | "simulated";
/** A key alone is not enough on a public demo: live calls there cost money, so they are opt-in. */
export const liveAllowed = () => !!process.env.ANTHROPIC_API_KEY && (authMode() === "supabase" || (process.env.CLAUDE_IN_DEMO === "true" && !process.env.SANDBOX_DATABASE_URL));
export const agentMode = (): AgentMode => (liveAllowed() ? "claude" : "simulated");
