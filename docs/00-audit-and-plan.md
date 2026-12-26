# Audit of version 1 and plan for version 2

## What works and stays
Deterministic policy engine, database approval function, append-only history with hashes, optimistic versioning, the decision workspace, 36 logic tests and 5 browser tests.

## Gaps found
| # | Weakness | Risk | Fix |
|---|---|---|---|
| G1 | "Concurrent approval" was tested on PGlite, which has one connection | Real races were never tested | Test on a real PostgreSQL server with many connections |
| G2 | `ac_apply` did not check the actor's role in the database | An app bug could let an auditor change a case | Role rules inside the function |
| G3 | The database trusted the app's verdict for window, evidence and policy version | A stale or buggy verdict could pass | Re-check them in `ac_approve_execute` |
| G4 | No idempotency keys | A retried request looks like a conflict | Stored keys per actor |
| G5 | No rate limits. AI daily limit was check-then-act | Cost and abuse | Atomic counters in the database |
| G6 | Anyone could trigger Claude calls on a public demo | Surprise bill | Live AI is off in demo mode unless switched on |
| G7 | No sign-in, no user-level row security | Not usable with real staff | Supabase Auth mode and RLS policies |
| G8 | Agent had no intent stage, tools, sources or trace | Refunds proposed to people who never asked | Staged agent with read-only tools |
| G9 | Policy was code | No versioning or preview | Policy Studio with versions |
| G10 | Lab scored functions in memory, 10 cases | Not end to end | Run real workflow in a sandbox database, 28 cases |
| G11 | A serverless demo without Supabase has one database per instance | Changes seem to vanish | Documented. Public demo should use Supabase |
| G12 | Supabase path never run | Unknown bugs | Run against real PostgreSQL + PostgREST |
| G13 | No lint or accessibility checks | Quality drift | ESLint and axe in the test run |

## Phases and acceptance criteria
| Phase | Done when |
|---|---|
| 1 Audit | This file and `CLAUDE.md` exist. Version 1 tests pass on a saved baseline |
| 2 Backend and AI | An information question never produces a refund proposal. Claude reads records only through 4 read-only tools scoped to one case. Every source it cites is checked to exist |
| 3 Guardrails and evaluation | 25+ scenarios run through the real workflow with three separate scores. On real PostgreSQL, 20 simultaneous approvals produce exactly one refund |
| 4 Interface | Every screen in the brief works, at 1440, 834 and 390 px, with no serious axe violations |
| 5 Testing | Unit, database, browser, lint, types and build all pass |
| 6 Documentation | A clean install from the package passes tests. Unverified things are listed |
