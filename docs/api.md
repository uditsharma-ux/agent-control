# API

All routes are `POST`, take JSON, refuse other origins and bodies over 20 KB, and are rate limited. Errors are `{ "error": "..." }`.

| Route | Body | Who |
|---|---|---|
| /api/cases | new request for an existing order | reviewer, supervisor |
| /api/cases/:id/actions | `{ version, action, key? }` | reviewer, supervisor |
| /api/policy | `{ op: save, preview or publish }` | administrator |
| /api/roles | `{ targetId, role }` | administrator |
| /api/lab | `{ scenarioId, source, runId }` | reviewer, supervisor, administrator |
| /api/reset, /api/guide | demo only | supervisor, administrator |
| /api/session | `{ actorId }`, demo role picker | demo only |
| /api/auth | `{ op: login or logout }` | Supabase mode only |

`action.type`: request_evidence, request_clarification, simulate_reply, simulate_clarification, review_evidence, record_delivery_check, set_amount, confirm_intent, escalate, grant_exception, reject, approve, assign, ask_agent.

Send `key` (8 to 80 characters) to make a retry safe. Send the header `x-ai-call: 1` for actions that call the AI, so the stricter limit applies.

Limits: write 60 a minute, AI 15 a minute, sign-in 10 in 5 minutes, lab 200 in 10 minutes. Status codes: 400 invalid, 401 sign in, 403 not allowed, 404 missing, 409 conflict or blocked, 429 too many.
