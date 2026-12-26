-- Version 2: roles, intent, escalation, policy versions, agent traces, idempotency, rate limits, user-level RLS.

alter table actors drop constraint actors_role_check;
alter table actors add constraint actors_role_check check (role in ('agent','customer','reviewer','supervisor','admin','auditor'));
alter table actors add column auth_id uuid unique, add column email text;

alter table orders add column order_status text not null default 'delivered' check (order_status in ('delivered','in_transit','cancelled'));

alter table policy_versions
  add column status text not null default 'published' check (status in ('draft','published','retired')),
  add column note text,
  add column created_by text,
  add column published_at timestamptz default now(),
  add column previewed_at timestamptz;
create unique index one_published_policy on policy_versions (status) where status = 'published';
create sequence policy_number start 2;

alter table cases drop constraint cases_status_check;
alter table cases add constraint cases_status_check
  check (status in ('received','ready','needs_review','blocked','awaiting_evidence','awaiting_clarification','approved','executed','rejected'));
alter table cases
  add column intent text check (intent in ('refund_request','refund_information','refund_status','complaint_only','unclear','policy_exception')),
  add column assigned_to text references actors(id),
  add column escalated_at timestamptz,
  add column escalation_reason text,
  add column exception jsonb;

insert into state_transitions values
  ('received','awaiting_clarification'),('ready','awaiting_clarification'),('needs_review','awaiting_clarification'),('blocked','awaiting_clarification'),
  ('awaiting_clarification','ready'),('awaiting_clarification','needs_review'),('awaiting_clarification','blocked'),('awaiting_clarification','rejected'),
  ('awaiting_clarification','awaiting_evidence'),('awaiting_evidence','awaiting_clarification');

alter table proposals drop constraint proposals_action_check;
alter table proposals add constraint proposals_action_check check (action in ('refund','request_evidence','no_refund','request_clarification','escalate'));
alter table proposals
  add column intent text,
  add column claims jsonb not null default '[]',
  add column policy_refs jsonb not null default '[]',
  add column reply_draft text,
  add column run_id uuid;

create table agent_traces (
  id bigint generated always as identity primary key,
  case_id text not null references cases(id),
  run_id uuid not null,
  seq int not null,
  kind text not null check (kind in ('intent','tool','recommendation','validation','policy','error')),
  name text not null,
  input jsonb,
  output jsonb,
  ok boolean not null default true,
  duration_ms int,
  created_at timestamptz not null default clock_timestamp()
);
create index agent_traces_case_idx on agent_traces (case_id, id);
create trigger traces_append_only before update or delete on agent_traces for each row execute function refuse_change();

create table idempotency_keys (
  actor_id text not null,
  key text not null check (length(key) between 8 and 80),
  request_hash text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, key)
);

create table rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (bucket, window_start)
);

create table evaluation_results (
  run_id uuid not null,
  scenario_id text not null,
  source text not null check (source in ('claude','simulated')),
  model text,
  policy_version text not null,
  scenario_version int not null,
  run_by text not null references actors(id),
  duration_ms int not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (run_id, scenario_id)
);

-- ─── Helpers ────────────────────────────────────────────────────────────────

-- A repeated request returns the first result. The same key with a different request is refused.
create function ac_replay(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k idempotency_keys;
begin
  if p->>'idempotencyKey' is null then return null; end if;
  select * into k from idempotency_keys where actor_id = p->>'actorId' and key = p->>'idempotencyKey';
  if not found then return null; end if;
  if k.request_hash <> coalesce(p->>'requestHash','') then
    raise exception 'AC_CONFLICT: That request key was already used for something else.';
  end if;
  return k.result;
end $$;

create function ac_remember(p jsonb, r jsonb) returns void language sql set search_path = public as $$
  insert into idempotency_keys (actor_id, key, request_hash, result)
  select p->>'actorId', p->>'idempotencyKey', coalesce(p->>'requestHash',''), r where p->>'idempotencyKey' is not null
$$;

-- Atomic fixed-window counter. Returns false once the limit is passed.
create function ac_rate_limit(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare n int; secs int := (p->>'seconds')::int; w timestamptz;
begin
  w := to_timestamp(floor(extract(epoch from now()) / secs) * secs);
  insert into rate_limits (bucket, window_start) values (p->>'bucket', w)
    on conflict (bucket, window_start) do update set hits = rate_limits.hits + 1 returning hits into n;
  delete from rate_limits where window_start < now() - interval '2 days';
  return to_jsonb(n <= (p->>'limit')::int);
end $$;

-- ─── Writes ─────────────────────────────────────────────────────────────────

create or replace function ac_apply(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases; a actors; prop uuid; run uuid; next_status text; x jsonb; r jsonb; ev text := p->>'event';
begin
  perform 1 from cases where id = p->>'caseId' for update;
  r := ac_replay(p);
  if r is not null then return r; end if;
  k := lock_case(p->>'caseId', (p->>'version')::int);
  select * into a from actors where id = p->>'actorId';

  if a.id is null or ev is null or not (
       (a.role = 'agent' and ev like 'agent.%')
    or (a.role = 'customer' and ev in ('evidence.received','clarification.received'))
    or (a.role in ('reviewer','supervisor') and ev not like 'agent.%')
    or (a.role = 'admin' and ev = 'policy.rechecked')) then
    raise exception 'AC_ROLE: Your role cannot make this change.';
  end if;
  if a.role = 'reviewer' and k.escalated_at is not null and ev in ('proposal.rejected','amount.corrected','intent.confirmed') then
    raise exception 'AC_ROLE: This case is escalated. A supervisor has to decide it.';
  end if;
  if p ? 'exception' and a.role <> 'supervisor' then
    raise exception 'AC_ROLE: Only a supervisor can grant a policy exception.';
  end if;

  next_status := coalesce(p->>'status', k.status);
  if k.status in ('executed','rejected','approved') then raise exception 'AC_STATE: This case is closed.'; end if;
  if next_status in ('approved','executed') then raise exception 'AC_STATE: Refunds can only be executed through the approval step.'; end if;

  if p ? 'evidence' then
    x := p->'evidence';
    insert into evidence (case_id, label, description, picture) values (k.id, x->>'label', x->>'description', x->>'picture');
  end if;
  if p ? 'evidenceReview' then
    x := p->'evidenceReview';
    update evidence set status = x->>'status', reviewed_by = a.id where id = (x->>'id')::uuid and case_id = k.id and status = 'received';
    if not found then raise exception 'AC_CONFLICT: That evidence was already checked. Reload to see the result.'; end if;
  end if;
  prop := k.proposal_id;
  if p ? 'proposal' then
    x := p->'proposal';
    insert into proposals (case_id, source, model, created_by, action, amount, rationale, confidence, evidence_refs, uncertainties,
                           intent, claims, policy_refs, reply_draft, run_id)
    values (k.id, x->>'source', x->>'model', a.id, x->>'action', (x->>'amount')::bigint, x->>'rationale', x->>'confidence',
            coalesce(x->'evidenceRefs','[]'), coalesce(x->'uncertainties','[]'), x->>'intent', coalesce(x->'claims','[]'),
            coalesce(x->'policyRefs','[]'), x->>'replyDraft', (x->>'runId')::uuid)
    returning id into prop;
  end if;
  run := k.policy_run_id;
  if p ? 'policyRun' then run := add_policy_run(k.id, prop, p->'policyRun'); end if;

  update cases set
    status = next_status, version = version + 1, proposal_id = prop, policy_run_id = run,
    issues = case when p ? 'issues' then array(select jsonb_array_elements_text(p->'issues')) else issues end,
    priority = coalesce((p->>'priority')::int, priority),
    intent = coalesce(p->>'intent', intent),
    escalated_at = case when coalesce((p->>'escalate')::boolean, false) then coalesce(escalated_at, now()) else escalated_at end,
    escalation_reason = coalesce(p->>'escalationReason', escalation_reason),
    exception = coalesce(p->'exception', exception),
    evidence_requested_at = case when next_status = 'awaiting_evidence' and k.status <> 'awaiting_evidence' then now() else evidence_requested_at end,
    closed_at = case when next_status = 'rejected' then now() else closed_at end
  where id = k.id;
  perform add_event(k.id, a.id, ev, k.status, next_status, p->'detail');
  r := jsonb_build_object('id', k.id, 'version', k.version + 1);
  perform ac_remember(p, r);
  return r;
end $$;

-- The only way a refund can happen. Money rules are re-checked here against stored records.
create or replace function ac_approve_execute(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases; o orders; a actors; pr proposals; pv policy_versions; run uuid; done bigint; res jsonb; late int; win int;
  v text := p#>>'{policyRun,verdict}'; note text := nullif(trim(p->>'note'),'');
begin
  perform 1 from cases where id = p->>'caseId' for update;
  res := ac_replay(p);
  if res is not null then return res; end if;
  k := lock_case(p->>'caseId', (p->>'version')::int);
  select * into a from actors where id = p->>'actorId';
  select * into pr from proposals where id = k.proposal_id;
  select * into o from orders where id = k.order_id for update;
  select * into pv from policy_versions where status = 'published';
  select coalesce(sum(amount),0) into done from refund_ledger where order_id = o.id;

  if a.id is null or a.role not in ('reviewer','supervisor') then raise exception 'AC_ROLE: Only a reviewer or supervisor can approve a refund.'; end if;
  if k.status not in ('ready','needs_review') then raise exception 'AC_STATE: This case still has something to resolve before it can be approved.'; end if;
  if pr.id is null or pr.action <> 'refund' then raise exception 'AC_STATE: There is no refund to approve.'; end if;
  if pr.amount > a.approval_limit then raise exception 'AC_LIMIT: This refund is above your approval limit.'; end if;
  if a.role <> 'supervisor' and (k.escalated_at is not null or k.exception is not null or pr.amount > (pv.rules->>'escalateAbove')::bigint) then
    raise exception 'AC_ROLE: This refund needs a supervisor.';
  end if;
  if pv.version is null or p#>>'{policyRun,policyVersion}' is distinct from pv.version then
    raise exception 'AC_POLICY: The policy changed. Reload and check this case again.';
  end if;
  if v is null or v not in ('clear','review') then raise exception 'AC_POLICY: A policy check blocks this refund.'; end if;
  if v = 'review' and note is null then raise exception 'AC_NOTE: Write a reason before approving a flagged refund.'; end if;
  if k.intent is null or k.intent not in ('refund_request','policy_exception') then raise exception 'AC_POLICY: The customer has not asked for a refund.'; end if;
  if o.payment_status = 'disputed' then raise exception 'AC_POLICY: The payment is in dispute.'; end if;
  if pv.rules->'evidenceRequiredFor' ? k.reason and not exists (select 1 from evidence where case_id = k.id and status = 'accepted') then
    raise exception 'AC_POLICY: This claim needs evidence that a person has accepted.';
  end if;
  if o.delivered_at is not null and k.exception is null then
    win := coalesce((pv.rules#>>array['returnWindowDays', o.category])::int, (pv.rules->>'defaultWindowDays')::int);
    late := floor(extract(epoch from k.requested_at - o.delivered_at) / 86400)::int - win;
    if late > (pv.rules->>'graceDays')::int then raise exception 'AC_POLICY: The return window has closed.'; end if;
  end if;
  if pr.amount > (pv.rules->>'maxRefundPerCase')::bigint then raise exception 'AC_POLICY: This is above the most that one case may refund.'; end if;
  if pr.amount > o.amount - done then raise exception 'AC_BALANCE: This refund is more than what is left to refund.'; end if;

  run := add_policy_run(k.id, k.proposal_id, p->'policyRun');
  update cases set status = 'approved', policy_run_id = run where id = k.id;
  perform add_event(k.id, a.id, 'refund.approved', k.status, 'approved',
    jsonb_strip_nulls(jsonb_build_object('amount', pr.amount, 'note', note, 'verdict', v, 'policyVersion', pv.version)));
  insert into refund_ledger (order_id, case_id, amount, executed_by) values (o.id, k.id, pr.amount, a.id);
  update cases set status = 'executed', version = version + 1, issues = '{}', priority = 0, closed_at = now() where id = k.id;
  perform add_event(k.id, a.id, 'refund.executed', 'approved', 'executed', jsonb_build_object('amount', pr.amount, 'simulated', true));
  res := jsonb_build_object('id', k.id, 'version', k.version + 1);
  perform ac_remember(p, res);
  return res;
end $$;

create function ac_assign(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases; a actors; t actors; target text := p->>'assignee';
begin
  select * into k from cases where id = p->>'caseId' for update;
  if not found then raise exception 'AC_NOT_FOUND: That case does not exist.'; end if;
  select * into a from actors where id = p->>'actorId';
  if a.id is null or a.role not in ('reviewer','supervisor') then raise exception 'AC_ROLE: Only a reviewer or supervisor can assign cases.'; end if;
  if k.status in ('executed','rejected') then raise exception 'AC_STATE: This case is closed.'; end if;
  if a.role = 'reviewer' and (coalesce(k.assigned_to, a.id) <> a.id or coalesce(target, a.id) <> a.id) then
    raise exception 'AC_ROLE: A reviewer can only take or release their own cases.';
  end if;
  if target is not null then
    select * into t from actors where id = target;
    if t.id is null or t.role not in ('reviewer','supervisor') then raise exception 'AC_INVALID: That person cannot take cases.'; end if;
  end if;
  update cases set assigned_to = target where id = k.id;
  perform add_event(k.id, a.id, 'case.assigned', k.status, k.status, jsonb_build_object('to', coalesce(t.name, 'Nobody')));
  return jsonb_build_object('id', k.id);
end $$;

create function ac_add_trace(p jsonb) returns jsonb language sql set search_path = public as $$
  insert into agent_traces (case_id, run_id, seq, kind, name, input, output, ok, duration_ms)
  select p->>'caseId', (p->>'runId')::uuid, s.n::int, s.x->>'kind', s.x->>'name', s.x->'input', s.x->'output',
         coalesce((s.x->>'ok')::boolean, true), (s.x->>'ms')::int
  from jsonb_array_elements(p->'steps') with ordinality as s(x, n);
  select 'true'::jsonb
$$;

create function ac_require_admin(actor text) returns void language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from actors where id = actor and role = 'admin') then
    raise exception 'AC_ROLE: Only an administrator can change policy or permissions.';
  end if;
end $$;

create function ac_policy_save_draft(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare ver text;
begin
  perform ac_require_admin(p->>'actorId');
  select version into ver from policy_versions where status = 'draft' for update;
  if ver is null then
    ver := 'v' || nextval('policy_number');
    insert into policy_versions (version, rules, status, note, created_by, published_at)
      values (ver, p->'rules', 'draft', p->>'note', p->>'actorId', null);
  else
    update policy_versions set rules = p->'rules', note = p->>'note', created_by = p->>'actorId', previewed_at = null where version = ver;
  end if;
  return jsonb_build_object('version', ver);
end $$;

create function ac_policy_previewed(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  perform ac_require_admin(p->>'actorId');
  update policy_versions set previewed_at = now() where version = p->>'version' and status = 'draft';
  return 'true';
end $$;

create function ac_policy_publish(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare d policy_versions;
begin
  perform ac_require_admin(p->>'actorId');
  select * into d from policy_versions where version = p->>'version' and status = 'draft' for update;
  if not found then raise exception 'AC_CONFLICT: There is no such draft. Reload the page.'; end if;
  if d.previewed_at is null then raise exception 'AC_STATE: Preview the draft before publishing it.'; end if;
  update policy_versions set status = 'retired' where status = 'published';
  update policy_versions set status = 'published', published_at = now() where version = d.version;
  update actors set approval_limit = (d.rules#>>array['approvalLimits', role])::bigint where role in ('reviewer','supervisor');
  return jsonb_build_object('version', d.version);
end $$;

create function ac_set_role(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare t actors; new_role text := p->>'role';
begin
  perform ac_require_admin(p->>'actorId');
  select * into t from actors where id = p->>'targetId' for update;
  if not found or t.role in ('agent','customer','admin') or new_role not in ('reviewer','supervisor','auditor') then
    raise exception 'AC_INVALID: That role change is not allowed.';
  end if;
  update actors set role = new_role, approval_limit = coalesce(
    (select (rules#>>array['approvalLimits', new_role])::bigint from policy_versions where status = 'published'), 0) where id = t.id;
  return jsonb_build_object('id', t.id);
end $$;

create function ac_save_evaluation(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  insert into evaluation_results (run_id, scenario_id, source, model, policy_version, scenario_version, run_by, duration_ms, result)
  values ((p->>'runId')::uuid, p->>'scenarioId', p->>'source', p->>'model', p->>'policyVersion', (p->>'scenarioVersion')::int,
          p->>'actorId', (p->>'durationMs')::int, p->'result')
  on conflict (run_id, scenario_id) do nothing;
  return 'true';
end $$;

create or replace function ac_log_agent_run(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  insert into agent_runs (source, model, purpose, ok, error, input_tokens, output_tokens)
  values (p->>'source', p->>'model', p->>'purpose', (p->>'ok')::boolean, p->>'error', (p->>'inputTokens')::int, (p->>'outputTokens')::int);
  return 'true';
end $$;

-- Loads synthetic data. With reset = true it first clears cases and policies. Evaluation results are kept.
create or replace function ac_seed(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare x jsonb; c jsonb;
begin
  perform pg_advisory_xact_lock(20482048);
  if coalesce((p->>'reset')::boolean, false) then
    truncate agent_traces, idempotency_keys, rate_limits, agent_runs, audit_events, refund_ledger, evidence, policy_runs, proposals, cases, orders, policy_versions;
    alter sequence case_number restart;
    alter sequence policy_number restart;
  elsif exists (select 1 from cases) then
    return 'false';
  end if;
  insert into actors (id, name, role, approval_limit)
    select id, name, role, approval_limit from jsonb_populate_recordset(null::actors, p->'actors')
    on conflict (id) do update set name = excluded.name, role = excluded.role, approval_limit = excluded.approval_limit;
  delete from policy_versions where version = p#>>'{policy,version}' and not exists (select 1 from policy_runs where policy_version = version);
  insert into policy_versions (version, rules, note) values (p#>>'{policy,version}', p#>'{policy,rules}', 'Starting policy');
  insert into orders select * from jsonb_populate_recordset(null::orders, p->'orders');
  for x in select * from jsonb_array_elements(p->'refunds') loop
    insert into refund_ledger (order_id, amount, executed_at) values (x->>'order_id', (x->>'amount')::bigint, (x->>'at')::timestamptz);
  end loop;
  for x in select * from jsonb_array_elements(p->'cases') loop
    c := x->'case';
    insert into cases (id, order_id, reason, message, requested_at)
      values (c->>'id', c->>'orderId', c->>'reason', c->>'message', (c->>'requestedAt')::timestamptz);
    perform add_event(c->>'id', 'customer', 'request.received', null, 'received', jsonb_build_object('reason', c->>'reason'));
    perform ac_add_trace(jsonb_build_object('caseId', c->>'id', 'runId', x#>>'{apply,proposal,runId}', 'steps', x->'trace'));
    perform ac_apply(x->'apply');
  end loop;
  return 'true';
end $$;

-- ─── Reads ──────────────────────────────────────────────────────────────────

create or replace function ac_get_case(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'case', to_jsonb(k) || jsonb_build_object('assignee_name', (select name from actors where id = k.assigned_to)),
    'order', to_jsonb(o),
    'refunds', coalesce((select jsonb_agg(to_jsonb(l) order by l.executed_at) from refund_ledger l where l.order_id = o.id), '[]'),
    'proposals', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from proposals r where r.case_id = k.id), '[]'),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.received_at) from evidence e where e.case_id = k.id), '[]'),
    'policyRun', (select to_jsonb(r) from policy_runs r where r.id = k.policy_run_id),
    'traces', coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from agent_traces t where t.case_id = k.id), '[]'),
    'events', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('actor_name', a.name, 'actor_role', a.role) order by v.seq)
                from audit_events v join actors a on a.id = v.actor_id where v.case_id = k.id), '[]'),
    'historyIntact', not exists (
      select 1 from (select v.*, lag(v.hash, 1, 'start') over (order by v.seq) as want, row_number() over (order by v.seq) as n
                     from audit_events v where v.case_id = k.id) v
      where v.prev_hash <> v.want or v.seq <> v.n
         or v.hash <> audit_hash(v.prev_hash, v.case_id, v.seq, v.actor_id, v.type, v.from_status, v.to_status, v.detail, v.created_at)))
  from cases k join orders o on o.id = k.order_id where k.id = p->>'id'
$$;

create or replace function ac_list_cases(p jsonb) returns jsonb language sql stable set search_path = public as $$
  with base as (
    select k.id, k.status, k.issues, k.reason, k.intent, k.message, k.requested_at, k.closed_at, k.assigned_to,
           k.escalated_at is not null as escalated, n.name as assignee_name, o.customer_name, o.item, r.amount as proposed, r.source,
           -- Waiting adds up to 40 points, so an ordinary request cannot be starved by risky ones forever.
           k.priority + least(40, floor(extract(epoch from now() - k.requested_at) / 5400))::int as score,
           case when k.status in ('executed','rejected') then 'closed'
                when k.status in ('awaiting_evidence','awaiting_clarification') then 'waiting' else 'open' end as tab
    from cases k join orders o on o.id = k.order_id left join proposals r on r.id = k.proposal_id left join actors n on n.id = k.assigned_to
    where (coalesce(p->>'q','') = '' or concat_ws(' ', k.id, o.id, o.customer_name, o.item, k.message) ilike
          '%' || replace(replace(replace(p->>'q','\','\\'),'%','\%'),'_','\_') || '%')
      and case coalesce(p->>'owner','') when 'me' then k.assigned_to = p->>'me' when 'none' then k.assigned_to is null else true end
  ), in_tab as (select * from base where tab = coalesce(p->>'tab','open')),
  hit as (select * from in_tab where case coalesce(p->>'issue','')
            when '' then true when 'none' then issues = '{}' when 'escalated' then escalated else p->>'issue' = any(issues) end),
  page as (
    select *, row_number() over (order by
      case when p->>'sort' = 'oldest' then extract(epoch from requested_at) end asc,
      case when p->>'sort' = 'amount' then proposed end desc nulls last,
      case when tab = 'closed' then extract(epoch from closed_at) end desc,
      score desc, requested_at, id) as n
    from hit)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by n) from page
              where n > (p->>'page')::int * (p->>'size')::int - (p->>'size')::int and n <= (p->>'page')::int * (p->>'size')::int), '[]'),
    'total', (select count(*) from hit),
    'tabs', (select jsonb_build_object('open', count(*) filter (where tab='open'), 'waiting', count(*) filter (where tab='waiting'), 'closed', count(*) filter (where tab='closed')) from base),
    'issues', (select coalesce(jsonb_object_agg(i, c), '{}') from (
        select i, count(*) c from in_tab, unnest((case when issues = '{}' then array['none'] else issues end)
          || case when escalated then array['escalated'] else '{}' end) i group by i) t))
$$;

create or replace function ac_list_events(p jsonb) returns jsonb language sql stable set search_path = public as $$
  with hit as (select v.*, a.name actor_name, a.role actor_role from audit_events v join actors a on a.id = v.actor_id
    join cases k on k.id = v.case_id join orders o on o.id = k.order_id
    where case coalesce(p->>'who','') when '' then true when 'ai' then a.role = 'agent' when 'people' then a.role in ('reviewer','supervisor','admin') else false end
      and (coalesce(p->>'type','') = '' or v.type = p->>'type')
      and (coalesce(p->>'q','') = '' or position(lower(p->>'q') in lower(concat_ws(' ', v.case_id, a.name, o.customer_name, o.item, v.detail::text))) > 0))
  select jsonb_build_object('total', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from
      (select * from hit order by id desc limit (p->>'size')::int offset ((p->>'page')::int - 1) * (p->>'size')::int) h), '[]'))
$$;

create or replace function ac_status(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'cases', (select count(*) from cases),
    'actors', coalesce((select jsonb_agg(to_jsonb(a) - 'auth_id' - 'email' order by a.approval_limit desc, a.id) from actors a), '[]'))
$$;

create function ac_actor_by_auth(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select to_jsonb(a) - 'auth_id' - 'email' from actors a where a.auth_id = (p->>'authId')::uuid
$$;

create function ac_policies(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(v) || jsonb_build_object('created_by_name', a.name) order by v.created_at desc, v.version desc), '[]')
  from policy_versions v left join actors a on a.id = v.created_by
$$;

-- Ids of cases a new policy has to be applied to.
create function ac_open_cases(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(id order by id), '[]') from cases where status not in ('executed','rejected','approved')
$$;

create function ac_metrics(p jsonb) returns jsonb language sql stable set search_path = public as $$
  with first_ai as (
    select distinct on (case_id) case_id, id, action, amount from proposals where source <> 'human' order by case_id, created_at
  ), decided as (
    select k.id, k.status, f.action, f.amount, l.amount as paid from cases k join first_ai f on f.case_id = k.id
    left join refund_ledger l on l.case_id = k.id where k.status in ('executed','rejected')
  ), violations as (
    select c->>'id' as check_id, count(distinct r.case_id) n from policy_runs r
    join first_ai f on f.id = r.proposal_id, jsonb_array_elements(r.checks) c where c->>'status' = 'block' group by 1
  )
  select jsonb_build_object(
    'byStatus', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from cases group by 1) s), '{}'),
    'escalated', (select count(*) from cases where escalated_at is not null and status not in ('executed','rejected')),
    'unassigned', (select count(*) from cases where assigned_to is null and status not in ('executed','rejected')),
    'oldestOpen', (select min(requested_at) from cases where status in ('ready','needs_review','blocked','received')),
    'decided', (select count(*) from decided),
    'overridden', (select count(*) from decided where
        (status = 'executed' and (action <> 'refund' or paid <> amount)) or (status = 'rejected' and action = 'refund')),
    'violations', coalesce((select jsonb_object_agg(check_id, n) from violations), '{}'),
    'blockedProposals', (select count(distinct r.case_id) from policy_runs r join first_ai f on f.id = r.proposal_id where r.verdict = 'block'),
    'proposals', (select count(*) from first_ai),
    'agent', jsonb_build_object(
      'last', (select to_jsonb(x) from (select source, model, ok, error, created_at from agent_runs order by id desc limit 1) x),
      'ok24h', (select count(*) from agent_runs where ok and created_at > now() - interval '24 hours'),
      'failed24h', (select count(*) from agent_runs where not ok and created_at > now() - interval '24 hours')),
    'evaluations', coalesce((select jsonb_agg(to_jsonb(t)) from (
      select distinct on (source) source, model, run_id, policy_version, max(created_at) over (partition by run_id) as at,
        count(*) filter (where result->>'agentRight' is not null and result->>'category' <> 'Held out') over (partition by run_id) as cases,
        count(*) filter (where (result->>'agentRight')::boolean and result->>'category' <> 'Held out') over (partition by run_id) as agent_right
      from evaluation_results order by source, created_at desc) t), '[]'))
$$;

create function ac_evaluations(p jsonb) returns jsonb language sql stable set search_path = public as $$
  with runs as (select run_id, min(created_at) as started from evaluation_results group by run_id order by 2 desc limit 8)
  select coalesce(jsonb_agg(jsonb_build_object('runId', r.run_id, 'startedAt', r.started, 'results',
      (select jsonb_agg(to_jsonb(e) order by e.scenario_id) from evaluation_results e where e.run_id = r.run_id)) order by r.started desc), '[]')
  from runs r
$$;

-- @access
-- ─── Access ─────────────────────────────────────────────────────────────────

do $$
declare t text; f text; r text;
  staff_tables text[] := array['orders','policy_versions','cases','proposals','evidence','policy_runs','refund_ledger','audit_events','agent_traces','evaluation_results','agent_runs'];
begin
  foreach t in array array['agent_traces','idempotency_keys','rate_limits','evaluation_results'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'ac\_%' or p.proname in ('add_event','add_policy_run','lock_case','audit_hash'))
  loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon','authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant select, insert, update, delete, truncate on all tables in schema public to service_role;
    grant usage, update on all sequences in schema public to service_role;
  end if;

  -- Signed-in staff (Supabase Auth) may read. They may never write: there is no write policy.
  if exists (select 1 from pg_namespace where nspname = 'auth') and exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute $f$
      create function public.ac_my_role() returns text language sql stable security definer set search_path = public
      as 'select role from actors where auth_id = auth.uid()'
    $f$;
    revoke all on function public.ac_my_role() from public;
    grant execute on function public.ac_my_role() to authenticated;
    grant usage on schema public to authenticated;
    foreach t in array staff_tables loop
      execute format('revoke all on public.%I from anon, authenticated', t);
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy staff_read on public.%I for select to authenticated using (public.ac_my_role() in (''reviewer'',''supervisor'',''admin'',''auditor''))', t);
    end loop;
    revoke all on public.actors from anon, authenticated;
    grant select on public.actors to authenticated;
    create policy read_self_or_admin on public.actors for select to authenticated using (auth_id = auth.uid() or public.ac_my_role() = 'admin');
  end if;
end $$;
-- @end-access

alter function ac_seed(jsonb) security definer;  -- needs to restart sequences and truncate
