# Agent Control

Evidence before execution. An AI agent proposes refunds; plain code checks each proposal against stored records; a person decides.

All data is invented. All refunds are simulated. No real money can move.

![Decision Workspace with a blocked refund](docs/images/workspace.png)

## Run it
Needs Node.js 22 or newer. No keys needed.

```bash
npm install
npm run dev
```

Open http://localhost:3000 and choose **Guided demonstration**. Data is kept in `.data/`; delete it to start again.

## What is in it
| Screen | What it does |
|---|---|
| Command Center | Counts computed from stored records |
| Review queue | Risk order, filters, assignment, preview, keyboard (`j` `k` `Enter` `/`) |
| Decision Workspace | Request, records, AI recommendation, safeguards, human decision |
| Agent replay | Each tool call, check and human action, with inputs and outputs |
| Evidence Explorer | Opens the source behind any citation |
| Policy Studio | Draft, preview against open cases, publish, version history, roles |
| Simulation Lab | 34 designed and 14 held-out cases, five separate measures |
| Audit history | Append-only, hash-chained record |

## Modes
- **Demo (default):** role picker instead of sign-in; a labelled script stands in for the AI.
- **Claude:** server-side Claude API. See `.env.example`.
- **Public demo with saved state:** set `SANDBOX_DATABASE_URL`; each visitor gets a private copy.
- **Supabase:** real sign-in and a Postgres database. See [deployment](docs/deployment.md).

## Check it
```bash
npm run check          # lint, types, unit and workflow tests, production build
npm run test:e2e       # browser tests (run `npx playwright install chromium` once)
npm run test:postgres  # needs local PostgreSQL 16 and a Linux shell
```

## Status
Tested locally; the database setup was also applied and probed on hosted Supabase. **Not deployed. The application has never run against the real Claude API or a real hosted database.** Details in the [release report](docs/completion.md).

## Documents
[Architecture and AI workflow](docs/architecture.md), [database](docs/database.md), [API](docs/api.md), [security](docs/security.md), [evaluation](docs/evaluation.md), [release report](docs/completion.md), [recruiter walkthrough](docs/walkthrough.md), [deployment](docs/deployment.md), [original audit and plan](docs/00-audit-and-plan.md).
