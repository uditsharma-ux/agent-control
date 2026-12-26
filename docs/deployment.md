# Going live

**Nothing is deployed, and the application has not run on Vercel, Neon or hosted Supabase.** The Supabase migrations have been applied and probed on a real project (see the [release report](completion.md)). The other steps are what the code expects.

## A. Public recruiter demo (recommended, no paid API)
1. Create an empty repository on GitHub, then in the project folder:
   ```bash
   git remote add origin https://github.com/<you>/agent-control.git
   git push -u origin HEAD
   ```
2. Check that the `check` workflow passes under the Actions tab. It has never run on GitHub.
3. Create a free PostgreSQL database that is used for nothing else (for example Neon). Copy its connection string.
4. In Vercel, import the repository. Add one environment variable, `SANDBOX_DATABASE_URL`, marked secret. Leave every other variable empty.
5. Deploy, then check:
   - The top bar says "This copy is yours".
   - Open the site in two private windows. Approve a refund in one; the other must not change.
   - Run the guided demonstration and **Run all** in the lab.
   - Wait ten minutes, reload, and confirm your changes are still there.

If the first page fails with a certificate error, the database's certificate is not publicly trusted. Use a provider that issues a trusted one (keep verification on).

Without `SANDBOX_DATABASE_URL` the app still runs, but each server instance has its own temporary database, so changes can vanish between requests.

The database account needs permission to create and drop schemas. At most 200 copies are kept, idle ones expire after 24 hours, and one address can create 10 in ten minutes.

## B. Supabase with real sign-in (a separate deployment, not the public demo)
1. Create a new, empty project.
2. In the SQL editor run `0001_agent_control.sql`, `0002_v2.sql`, `0003_hardening.sql` and `0004_search_path.sql`, in that order. Skip this if the project already has them.
3. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `AUTH_MODE=supabase`.
4. Under Authentication, create users and turn off public sign-up. Link each one:
   ```sql
   update actors set auth_id = (select id from auth.users where email = 'you@example.com') where id = 'meera';
   -- meera supervisor, arjun reviewer, dev administrator, sana auditor
   ```
5. Load the invented cases: `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run seed` (or they load on first visit).
6. Check that a signed-out visitor is sent to `/login`, an unlinked user can do nothing, and an auditor cannot approve.

If any of the three Supabase values is missing, the app falls back to demo mode with no sign-in. Confirm the sign-in page appears before sharing the address.

**Reset is off by default on Supabase.** The database refuses to wipe the records. In a throwaway project only, an owner can run `update app_settings set allow_reset = true;`.

## C. Claude
Set `ANTHROPIC_API_KEY` as a server variable and set a spend limit in the Anthropic console first. With real sign-in Claude is then used automatically. A demo without sign-in stays simulated; `CLAUDE_IN_DEMO=true` is for your own machine only. Run one case, check the label says Claude, then **Run all with Claude** in the lab.

Put keys in `.env.local` or the host's settings, never in chat or in the repository. Never set `RATE_LIMIT_SCALE` or `AC_DB` on a deployment.
