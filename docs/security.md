# Security assumptions and limits

## Which rules can be overridden
| Kind | Cases | Who can get past it |
|---|---|---|
| Hard block | No refund asked, open bank dispute, more than is left, over the per-case limit, missing accepted evidence, AI approving, over the approver's own limit | Nobody, while the fact stands |
| Needs a recorded fact | Customer says not received but the record says delivered or on the way; return window closed | A supervisor, after recording a courier check or a policy exception |
| Supervisor judgement | Instruction-like message, unconfirmed identity on a large refund, exception request, large refund | A supervisor, with a written reason |
| Reviewer judgement | Within the grace period, AI cited a source it never read | A reviewer, with a written reason |
| Waiting | Evidence or an answer requested, a blocked amount not yet corrected | Not an override: a person has to act |

## Enforced in the database
Since migration `0003`, the service role can read tables and call the public `ac_*` functions, but cannot insert, update, delete or truncate any table, and cannot call the internal functions. The wipe-and-reload function is refused unless a database owner enables it. Tests in `tests/database.test.ts` try each of these.

**Correction:** earlier versions of this document claimed database enforcement that was incomplete. A probe on 26 December 2026 showed that the service key could insert refunds, force a case to approved, raise limits, change roles, accept evidence, clear disputes, weaken the policy and empty the audit log. Only editing audit rows was refused. Migration `0003` closes those paths.

## Still true
- **A database owner can do anything**, including rewriting the hash chain.
- **A holder of the service key can call the functions claiming any person's id.** The database checks that person's role, not who is really calling. Protect the key as you would an administrator password.
- **Demo mode has no authentication.** Anyone can choose any role in their own copy. Invented data only.
- **A supervisor can be wrong.** A false courier check, or approval despite an injection warning, still pays.
- **Intent and injection detection are keyword rules.** Held-out tests show they miss conditional, withdrawn and second-hand requests, block a valid Hinglish one, and can be worded around.
- The TypeScript and SQL rules are written separately and can drift.
- Rate limits and demo copy limits rely on address headers set by the host.
- No Content Security Policy, two-factor sign-in, password reset, monitoring, alerting or outside security review.
