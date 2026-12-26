# Architecture

```mermaid
flowchart LR
  B[Browser] --> P[Next.js pages and API routes]
  P --> S[service.ts: every change]
  S --> G[domain: intent, policy, permissions, states]
  S --> A[agent: Claude or labelled script]
  A --> T[four read-only tools]
  S --> DB[(Postgres: ac_* functions, constraints, triggers)]
```

Without Supabase, the database is PGlite (Postgres inside the Node process), running the same migration files. With `SANDBOX_DATABASE_URL`, each demo visitor instead gets a private PostgreSQL schema built from those files (`src/lib/db/visitor.ts`).

## AI workflow
```mermaid
flowchart TD
  M[Customer message] --> I[1. Read intent]
  I -->|question, status, complaint, unclear| R[Draft a reply or ask. No refund]
  I -->|refund request or exception| L[2. Tool loop: order, payments, policy, evidence]
  L --> O[Structured recommendation, validated]
  O -->|invalid, refused, timed out| F[Failure recorded. No proposal, no fallback]
  O --> C[Deterministic safeguards]
  C -->|block| X[Person fixes, asks, rejects or escalates]
  C -->|clear or review| H[Person approves]
  H --> V[Database checks the money rules again]
  V --> E[Simulated refund and audit entry]
```

- Tools take no arguments and are bound to one case, so a message cannot ask for another customer's order.
- The model cannot approve or execute. Its identity has no permission to, in code and in the database.
- Claude runs have a 50 s deadline, at most 6 tool turns and a daily cap.
- Replay stores actions and results, not the model's private reasoning.

## Case states
```mermaid
stateDiagram-v2
  [*] --> received
  received --> ready
  received --> needs_review
  received --> blocked
  ready --> awaiting_evidence
  blocked --> awaiting_evidence
  blocked --> awaiting_clarification
  awaiting_evidence --> ready
  awaiting_clarification --> ready
  blocked --> ready: problem fixed
  ready --> approved
  needs_review --> approved
  approved --> executed
  blocked --> rejected
  ready --> rejected
  executed --> [*]
  rejected --> [*]
```
This shows the main paths. The full list of allowed moves is the `state_transitions` table. A trigger refuses any other.
