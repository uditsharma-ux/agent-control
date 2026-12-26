# Database

Migrations: `supabase/migrations/`, applied in order. Money is integer paise.

| Table | Holds |
|---|---|
| actors | People and the AI identity, role, approval limit, sign-in id |
| orders | Invented order and payment records |
| cases | One request: status, version, intent, assignee, escalation, exception |
| proposals | AI and human proposals (append-only) |
| evidence | Customer photos and whether a person accepted them |
| policy_versions | Draft, published and retired rules |
| policy_runs | Safeguard results, with the policy version used (append-only) |
| refund_ledger | Simulated refunds (append-only, `simulated` can only be true) |
| audit_events | Hash-chained history (append-only) |
| agent_traces, agent_runs | Replay steps and run log |
| evaluation_results | Lab results with model, policy and scenario versions |
| idempotency_keys, rate_limits | Duplicate and abuse protection |
| state_transitions | Allowed status moves |

`simulation_runs` is left from version 1 and is no longer written.

`app_settings` holds one switch, `allow_reset`. `cases.delivery_check` records who asked the courier and what was found.

## Rules the database enforces
- The service role cannot write to tables directly or call internal functions (migration `0003`).
- Refunds and audit entries cannot be truncated, and reload is refused unless an owner allows it.
- A "not received" claim against a delivery record needs a recorded courier check.
- A case moves only along allowed states, and only if the caller has the latest `version`.
- Refunds on an order cannot exceed the amount paid. One case can be refunded once.
- Only a reviewer or supervisor can execute, within their limit, under the published policy, with accepted evidence where required.
- The server calls `ac_*` functions with the service role. Public and browser roles cannot execute them.
- Signed-in staff may read tables under row level security. There is no write policy.

The return window, balance, limits and evidence rules are written twice: in TypeScript for the explanation and in SQL for the final refusal. Change both together.
