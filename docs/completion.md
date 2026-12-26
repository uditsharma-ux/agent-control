# Release report, 26 December 2026

**Not deployed. The application has never run against the real Claude API, hosted Supabase, Neon or Vercel. Not production-ready.** The database itself was set up and probed on hosted Supabase (below).

## Checks run, on Linux with Chrome
| Check | Result |
|---|---|
| Lint, type check, production build | pass |
| Unit, workflow and database tests | 77 passed (9 need PostgreSQL, run below) |
| PostgreSQL 16: concurrency, limits, hash chain, row level security, visitor copies | 9 passed |
| Sign-in mode: PostgreSQL + PostgREST + a stand-in sign-in service | 4 passed |
| Browser tests, including 1440, 834 and 390 px | 10 passed |
| Visitor copies in the built app: two browsers isolated, state kept after a server restart | checked by script |

## Checked on the hosted services
Done through each provider's own tools, because this build machine cannot connect to either database.

| Service | Checked | Not checked |
|---|---|---|
| Supabase (PostgreSQL) | All four migrations applied. Functions, tables, constraints, triggers, policies and permissions matched the local test database (compared after migrations 1 to 3). 22 attempts as the server key, the public key, a signed-in stranger and the owner behaved as expected, inside a transaction that was rolled back. Security advisor: no errors. | The application connected to it, real sign-in, the API with real keys |
| Neon (PostgreSQL 18) | As a non-superuser: create a schema, triggers, a `security definer` function, row level security and an advisory lock, all rolled back | The migrations and the visitor copies on Neon itself. They pass locally on PostgreSQL 16 with a non-superuser owner |

The advisor still lists two intended items: five tables have row level security with no policy (nobody may read them with a browser key), and signed-in users can call `ac_my_role()`, which the read policies need. It also flagged one function without a fixed search path, fixed by migration `0004`.

Evaluation figures: [evaluation](evaluation.md). Security: [security](security.md). Going live: [deployment](deployment.md).

## New in this round
Database write paths closed, courier check before a "not received" refund, supervisor routing for exceptions, five-part scoring, held-out scenarios, a saved private demo copy per visitor, a CI workflow, and fixes to phone navigation, the phone audit view, table alignment and result wording.

## Partly done
- **Claude:** tested against a fake API server only.
- **Supabase:** the database is set up and probed on the real service; sign-in is tested against local stand-ins only.
- **Accessibility:** automated serious and critical checks on eight pages, plus keyboard use of the queue. No screen reader.
- **Visual audit:** screenshots reviewed, not every state of every form or dialog.

## Not done
- No deployment or GitHub push. The CI workflow has never run.
- No Claude evaluation results.
- Evidence photos are drawings; no file upload. Customer replies are drafts.
- No sign-up, password reset or invitations.
- Firefox, Safari, real phones, load testing and outside security review.
