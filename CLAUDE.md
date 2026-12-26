# Agent Control

AI oversight for refund decisions. **Evidence before execution.** All data is synthetic and every refund is simulated.

## Objective
A person can investigate, verify, correct and govern an AI refund proposal before anything runs. This is a portfolio project: reliability of the human-in-the-loop path comes before new features.

## Architecture
`src/lib/domain` pure rules (no I/O) → `src/lib/agent` intent stage + tool-using Claude or scripted agent → `src/lib/service.ts` the only code that changes a case → `ac_*` Postgres functions that re-check money rules.
Database: Supabase, or PGlite locally, from the same `supabase/migrations`.

## Engineering rules
- The AI never gets write tools, credentials or approval rights.
- Never trust a stored or client-sent verdict at execution time. Recompute, then let the database check again.
- Any new rule that protects money goes in both the policy engine and `ac_approve_execute`, with a test for each.
- Money is integer paise.
- Schema changes are new migration files. Do not edit an applied one.
- Simulated results are never presented as Claude's performance.
- Never claim deployed, tested against a real service, or production ready unless it was.
- Run `npm run check` before calling work done.

## Design system
Tokens live in `src/app/globals.css`. Canvas #101218, surface #181c25, raised #212735. Indigo = AI-generated. Emerald = verified. Amber = uncertain or missing. Coral = blocked. Geist. Sentence case. No gradients or glass. A card only when it groups something a person acts on. Colour is never the only signal.
