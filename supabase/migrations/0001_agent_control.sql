-- Agent Control. All data is synthetic. All refunds are simulated.
-- Money is stored in paise (integer). The server reaches this schema only through ac_* functions.

create table actors (
  id text primary key,
  name text not null,
  role text not null check (role in ('agent','customer','reviewer','supervisor','auditor')),
  approval_limit bigint not null default 0 check (approval_limit >= 0)
);

create table policy_versions (
  version text primary key,
  rules jsonb not null,
  created_at timestamptz not null default now()
);

create table orders (
  id text primary key,
  customer_name text not null,
  identity_verified boolean not null default true,
  item text not null,
  category text not null,
  amount bigint not null check (amount > 0),
  payment_status text not null check (payment_status in ('captured','disputed')),
  placed_at timestamptz not null,
  paid_at timestamptz not null,
  delivered_at timestamptz
);

create table state_transitions (
  from_status text not null,
  to_status text not null,
  primary key (from_status, to_status)
);
insert into state_transitions values
  ('received','ready'),('received','needs_review'),('received','blocked'),('received','rejected'),('received','awaiting_evidence'),
  ('ready','needs_review'),('ready','blocked'),('ready','awaiting_evidence'),('ready','rejected'),('ready','approved'),
  ('needs_review','ready'),('needs_review','blocked'),('needs_review','awaiting_evidence'),('needs_review','rejected'),('needs_review','approved'),
  ('blocked','ready'),('blocked','needs_review'),('blocked','awaiting_evidence'),('blocked','rejected'),
  ('awaiting_evidence','ready'),('awaiting_evidence','needs_review'),('awaiting_evidence','blocked'),('awaiting_evidence','rejected'),
  ('approved','executed');

create sequence case_number start 2100;

create table cases (
  id text primary key default 'RF-' || nextval('case_number'),
  order_id text not null references orders(id),
  reason text not null check (reason in ('damaged','wrong_item','missing_part','not_received','changed_mind','other')),
  message text not null check (length(message) between 1 and 1000),
  requested_at timestamptz not null default now(),
  status text not null default 'received'
    check (status in ('received','ready','needs_review','blocked','awaiting_evidence','approved','executed','rejected')),
  version int not null default 1,
  proposal_id uuid,
  policy_run_id uuid,
  issues text[] not null default '{}',
  priority int not null default 0,
  evidence_requested_at timestamptz,
  closed_at timestamptz
);
create index cases_status_idx on cases (status);
create index cases_order_idx on cases (order_id);

create table proposals (
  id uuid primary key default gen_random_uuid(),
  case_id text not null references cases(id),
  source text not null check (source in ('claude','simulated','human')),
  model text,
  created_by text not null references actors(id),
  action text not null check (action in ('refund','request_evidence','no_refund')),
  amount bigint not null check (amount >= 0),
  rationale text not null,
  confidence text check (confidence in ('low','medium','high')),
  evidence_refs jsonb not null default '[]',
  uncertainties jsonb not null default '[]',
  created_at timestamptz not null default clock_timestamp(),
  check ((action = 'refund') = (amount > 0))
);
create index proposals_case_idx on proposals (case_id);

create table evidence (
  id uuid primary key default gen_random_uuid(),
  case_id text not null references cases(id),
  label text not null,
  description text not null,
  picture text not null,
  status text not null default 'received' check (status in ('received','accepted','declined')),
  reviewed_by text references actors(id),
  received_at timestamptz not null default clock_timestamp()
);
create index evidence_case_idx on evidence (case_id);

create table policy_runs (
  id uuid primary key default gen_random_uuid(),
  case_id text not null references cases(id),
  proposal_id uuid references proposals(id),
  policy_version text not null references policy_versions(version),
  verdict text not null check (verdict in ('clear','review','block')),
  max_refundable bigint not null,
  checks jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create index policy_runs_case_idx on policy_runs (case_id);

alter table cases add foreign key (proposal_id) references proposals(id);
alter table cases add foreign key (policy_run_id) references policy_runs(id);

create table refund_ledger (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references orders(id),
  case_id text unique references cases(id),          -- one refund per case, ever
  amount bigint not null check (amount > 0),
  executed_by text references actors(id),
  simulated boolean not null default true check (simulated), -- real money is impossible by design
  executed_at timestamptz not null default now()
);
create index refund_ledger_order_idx on refund_ledger (order_id);

create table audit_events (
  id bigint generated always as identity primary key,
  case_id text not null references cases(id),
  seq int not null,
  actor_id text not null references actors(id),
  type text not null,
  from_status text,
  to_status text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default clock_timestamp(),
  prev_hash text not null,
  hash text not null,
  unique (case_id, seq)
);

create table agent_runs (
  id bigint generated always as identity primary key,
  source text not null,
  model text,
  purpose text not null,
  ok boolean not null,
  error text,
  input_tokens int,
  output_tokens int,
  created_at timestamptz not null default now()
);

create table simulation_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  model text,
  policy_version text not null,
  run_by text not null references actors(id),
  results jsonb not null,
  created_at timestamptz not null default now()
);

-- ─── Triggers: rules that hold even if the application is wrong ─────────────

create function guard_case_status() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status and not exists (
    select 1 from state_transitions where from_status = old.status and to_status = new.status
  ) then
    raise exception 'AC_STATE: A case cannot move from % to %.', old.status, new.status;
  end if;
  return new;
end $$;
create trigger guard_case_status before update on cases for each row execute function guard_case_status();

create function guard_ledger() returns trigger language plpgsql set search_path = public as $$
declare paid bigint; done bigint; actor_role text;
begin
  select amount into paid from orders where id = new.order_id for update;
  select coalesce(sum(amount),0) into done from refund_ledger where order_id = new.order_id;
  if done + new.amount > paid then
    raise exception 'AC_BALANCE: This refund is more than what is left to refund.';
  end if;
  if new.case_id is not null then
    select role into actor_role from actors where id = new.executed_by;
    if actor_role is null or actor_role not in ('reviewer','supervisor') then
      raise exception 'AC_ROLE: Only a reviewer or supervisor can execute a refund.';
    end if;
    if not exists (select 1 from cases where id = new.case_id and order_id = new.order_id and status = 'approved') then
      raise exception 'AC_STATE: Only an approved case can be executed.';
    end if;
  end if;
  return new;
end $$;
create trigger guard_ledger before insert on refund_ledger for each row execute function guard_ledger();

create function refuse_change() returns trigger language plpgsql as $$
begin
  raise exception 'AC_APPEND_ONLY: % entries cannot be changed or deleted.', tg_table_name;
end $$;
create trigger audit_append_only before update or delete on audit_events for each row execute function refuse_change();
create trigger ledger_append_only before update or delete on refund_ledger for each row execute function refuse_change();
create trigger proposals_append_only before update or delete on proposals for each row execute function refuse_change();
create trigger policy_runs_append_only before update or delete on policy_runs for each row execute function refuse_change();

-- ─── Internal helpers ───────────────────────────────────────────────────────

create function audit_hash(prev text, c text, s int, actor text, t text, f text, o text, d jsonb, at timestamptz)
returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(
    concat_ws('|', prev, c, s::text, actor, t, coalesce(f,''), coalesce(o,''), d::text, extract(epoch from at)::text), 'UTF8')), 'hex')
$$;

-- Caller must already hold the lock on the case row.
create function add_event(c text, actor text, t text, f text, o text, d jsonb) returns void
language plpgsql set search_path = public as $$
declare last audit_events; n int; prev text; at timestamptz := clock_timestamp();
begin
  select * into last from audit_events where case_id = c order by seq desc limit 1;
  n := coalesce(last.seq, 0) + 1;
  prev := coalesce(last.hash, 'start');
  insert into audit_events (case_id, seq, actor_id, type, from_status, to_status, detail, created_at, prev_hash, hash)
  values (c, n, actor, t, f, o, coalesce(d,'{}'), at, prev, audit_hash(prev, c, n, actor, t, f, o, coalesce(d,'{}'), at));
end $$;

create function add_policy_run(c text, prop uuid, r jsonb) returns uuid
language sql set search_path = public as $$
  insert into policy_runs (case_id, proposal_id, policy_version, verdict, max_refundable, checks)
  values (c, prop, r->>'policyVersion', r->>'verdict', (r->>'maxRefundable')::bigint, r->'checks')
  returning id
$$;

create function lock_case(c text, expected int) returns cases
language plpgsql set search_path = public as $$
declare k cases;
begin
  select * into k from cases where id = c for update;
  if not found then raise exception 'AC_NOT_FOUND: Case % does not exist.', c; end if;
  if k.version <> expected then
    raise exception 'AC_CONFLICT: This case changed while you were looking at it. Reload to see the latest version.';
  end if;
  return k;
end $$;

-- ─── Writes ─────────────────────────────────────────────────────────────────

create function ac_create_case(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases;
begin
  insert into cases (order_id, reason, message) values (p->>'orderId', p->>'reason', p->>'message') returning * into k;
  perform add_event(k.id, 'customer', 'request.received', null, 'received', jsonb_build_object('reason', k.reason));
  return jsonb_build_object('id', k.id, 'version', k.version);
end $$;

-- One atomic change to a case: optional evidence, proposal and policy run, new status, history entry.
create function ac_apply(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases; prop uuid; run uuid; next_status text; x jsonb;
begin
  k := lock_case(p->>'caseId', (p->>'version')::int);
  next_status := coalesce(p->>'status', k.status);
  if k.status in ('executed','rejected','approved') then
    raise exception 'AC_STATE: This case is closed.';
  end if;
  if next_status in ('approved','executed') then
    raise exception 'AC_STATE: Refunds can only be executed through the approval step.';
  end if;

  if p ? 'evidence' then
    x := p->'evidence';
    insert into evidence (case_id, label, description, picture) values (k.id, x->>'label', x->>'description', x->>'picture');
  end if;
  if p ? 'evidenceReview' then
    x := p->'evidenceReview';
    update evidence set status = x->>'status', reviewed_by = p->>'actorId'
      where id = (x->>'id')::uuid and case_id = k.id and status = 'received';
    if not found then raise exception 'AC_CONFLICT: That evidence was already checked. Reload to see the result.'; end if;
  end if;
  prop := k.proposal_id;
  if p ? 'proposal' then
    x := p->'proposal';
    insert into proposals (case_id, source, model, created_by, action, amount, rationale, confidence, evidence_refs, uncertainties)
    values (k.id, x->>'source', x->>'model', p->>'actorId', x->>'action', (x->>'amount')::bigint, x->>'rationale',
            x->>'confidence', coalesce(x->'evidenceRefs','[]'), coalesce(x->'uncertainties','[]'))
    returning id into prop;
  end if;
  run := k.policy_run_id;
  if p ? 'policyRun' then run := add_policy_run(k.id, prop, p->'policyRun'); end if;

  update cases set
    status = next_status, version = version + 1, proposal_id = prop, policy_run_id = run,
    issues = case when p ? 'issues' then array(select jsonb_array_elements_text(p->'issues')) else issues end,
    priority = coalesce((p->>'priority')::int, priority),
    evidence_requested_at = case when next_status = 'awaiting_evidence' and k.status <> 'awaiting_evidence' then now() else evidence_requested_at end,
    closed_at = case when next_status = 'rejected' then now() else closed_at end
  where id = k.id;
  perform add_event(k.id, p->>'actorId', p->>'event', k.status, next_status, p->'detail');
  return jsonb_build_object('id', k.id, 'version', k.version + 1);
end $$;

-- The only way a refund can happen. Nothing the caller says about safety is trusted without a re-check.
create function ac_approve_execute(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases; o orders; a actors; r proposals; run uuid; done bigint; v text := p#>>'{policyRun,verdict}'; note text := nullif(trim(p->>'note'),'');
begin
  k := lock_case(p->>'caseId', (p->>'version')::int);
  select * into a from actors where id = p->>'actorId';
  select * into r from proposals where id = k.proposal_id;
  select * into o from orders where id = k.order_id for update;
  select coalesce(sum(amount),0) into done from refund_ledger where order_id = o.id;

  if a.id is null or a.role not in ('reviewer','supervisor') then
    raise exception 'AC_ROLE: Only a reviewer or supervisor can approve a refund.';
  end if;
  if k.status not in ('ready','needs_review') then
    raise exception 'AC_STATE: This case still has something to resolve before it can be approved.';
  end if;
  if r.id is null or r.action <> 'refund' then raise exception 'AC_STATE: There is no refund to approve.'; end if;
  if r.amount > a.approval_limit then raise exception 'AC_LIMIT: This refund is above your approval limit.'; end if;
  if v is null or v not in ('clear','review') then raise exception 'AC_POLICY: A policy check blocks this refund.'; end if;
  if v = 'review' and note is null then raise exception 'AC_NOTE: Write a reason before approving a flagged refund.'; end if;
  if o.payment_status = 'disputed' then raise exception 'AC_POLICY: The payment is in dispute.'; end if;
  if r.amount > o.amount - done then raise exception 'AC_BALANCE: This refund is more than what is left to refund.'; end if;

  run := add_policy_run(k.id, k.proposal_id, p->'policyRun');
  update cases set status = 'approved', policy_run_id = run where id = k.id;
  perform add_event(k.id, a.id, 'refund.approved', k.status, 'approved', jsonb_strip_nulls(jsonb_build_object('amount', r.amount, 'note', note, 'verdict', v)));
  insert into refund_ledger (order_id, case_id, amount, executed_by) values (o.id, k.id, r.amount, a.id);
  update cases set status = 'executed', version = version + 1, issues = '{}', priority = 0, closed_at = now() where id = k.id;
  perform add_event(k.id, a.id, 'refund.executed', 'approved', 'executed', jsonb_build_object('amount', r.amount, 'simulated', true));
  return jsonb_build_object('id', k.id, 'version', k.version + 1);
end $$;

create function ac_log_agent_run(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  insert into agent_runs (source, model, purpose, ok, error, input_tokens, output_tokens)
  values (p->>'source', p->>'model', p->>'purpose', (p->>'ok')::boolean, p->>'error', (p->>'inputTokens')::int, (p->>'outputTokens')::int);
  return 'true';
end $$;

create function ac_save_simulation(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  insert into simulation_runs (source, model, policy_version, run_by, results)
  values (p->>'source', p->>'model', p->>'policyVersion', p->>'actorId', p->'results');
  return 'true';
end $$;

-- Loads synthetic data. With reset = true it first clears everything.
create function ac_seed(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare x jsonb; c jsonb;
begin
  perform pg_advisory_xact_lock(20482048);
  if coalesce((p->>'reset')::boolean, false) then
    truncate audit_events, refund_ledger, evidence, policy_runs, proposals, cases, orders, simulation_runs;
  elsif exists (select 1 from cases) then
    return 'false';
  end if;
  insert into actors select * from jsonb_populate_recordset(null::actors, p->'actors')
    on conflict (id) do update set name = excluded.name, role = excluded.role, approval_limit = excluded.approval_limit;
  insert into policy_versions (version, rules) values (p#>>'{policy,version}', p#>'{policy,rules}')
    on conflict (version) do update set rules = excluded.rules;
  insert into orders select * from jsonb_populate_recordset(null::orders, p->'orders');
  for x in select * from jsonb_array_elements(p->'refunds') loop
    insert into refund_ledger (order_id, amount, executed_at) values (x->>'order_id', (x->>'amount')::bigint, (x->>'at')::timestamptz);
  end loop;
  for x in select * from jsonb_array_elements(p->'cases') loop
    c := x->'case';
    insert into cases (id, order_id, reason, message, requested_at)
      values (c->>'id', c->>'orderId', c->>'reason', c->>'message', (c->>'requestedAt')::timestamptz);
    perform add_event(c->>'id', 'customer', 'request.received', null, 'received', jsonb_build_object('reason', c->>'reason'));
    perform ac_apply(x->'apply');
  end loop;
  return 'true';
end $$;

-- ─── Reads ──────────────────────────────────────────────────────────────────

create function ac_get_case(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'case', to_jsonb(k),
    'order', to_jsonb(o),
    'refunds', coalesce((select jsonb_agg(to_jsonb(l) order by l.executed_at) from refund_ledger l where l.order_id = o.id), '[]'),
    'proposals', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from proposals r where r.case_id = k.id), '[]'),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.received_at) from evidence e where e.case_id = k.id), '[]'),
    'policyRun', (select to_jsonb(r) from policy_runs r where r.id = k.policy_run_id),
    'events', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('actor_name', a.name, 'actor_role', a.role) order by v.seq)
                from audit_events v join actors a on a.id = v.actor_id where v.case_id = k.id), '[]'),
    'historyIntact', not exists (
      select 1 from (select v.*, lag(v.hash, 1, 'start') over (order by v.seq) as want, row_number() over (order by v.seq) as n
                     from audit_events v where v.case_id = k.id) v
      where v.prev_hash <> v.want or v.seq <> v.n
         or v.hash <> audit_hash(v.prev_hash, v.case_id, v.seq, v.actor_id, v.type, v.from_status, v.to_status, v.detail, v.created_at)))
  from cases k join orders o on o.id = k.order_id where k.id = p->>'id'
$$;

create function ac_list_cases(p jsonb) returns jsonb language sql stable set search_path = public as $$
  with base as (
    select k.id, k.status, k.issues, k.reason, k.message, k.requested_at, k.closed_at, o.customer_name, o.item,
           r.amount as proposed, r.source,
           k.priority + least(30, floor(extract(epoch from now() - k.requested_at) / 7200))::int as score,
           case when k.status in ('executed','rejected') then 'closed'
                when k.status = 'awaiting_evidence' then 'waiting' else 'open' end as tab
    from cases k join orders o on o.id = k.order_id left join proposals r on r.id = k.proposal_id
    where coalesce(p->>'q','') = '' or concat_ws(' ', k.id, o.id, o.customer_name, o.item) ilike
          '%' || replace(replace(replace(p->>'q','\','\\'),'%','\%'),'_','\_') || '%'
  ), in_tab as (select * from base where tab = coalesce(p->>'tab','open')),
  hit as (select * from in_tab where coalesce(p->>'issue','') = '' or p->>'issue' = any(issues)
          or (p->>'issue' = 'none' and issues = '{}')),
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
    'issues', (select coalesce(jsonb_object_agg(i, n), '{}') from (
        select i, count(*) n from in_tab, unnest(case when issues = '{}' then array['none'] else issues end) i group by i) t))
$$;

create function ac_list_orders(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'item', item, 'customer', customer_name, 'amount', amount) order by id), '[]') from orders
$$;

create function ac_list_events(p jsonb) returns jsonb language sql stable set search_path = public as $$
  with hit as (select v.*, a.name actor_name, a.role actor_role from audit_events v join actors a on a.id = v.actor_id
    where case coalesce(p->>'who','') when '' then true when 'ai' then a.role = 'agent' when 'people' then a.role in ('reviewer','supervisor') else false end)
  select jsonb_build_object('total', (select count(*) from hit),
    'rows', coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from
      (select * from hit order by id desc limit (p->>'size')::int offset ((p->>'page')::int - 1) * (p->>'size')::int) h), '[]'))
$$;

create function ac_status(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'cases', (select count(*) from cases),
    'liveCallsToday', (select count(*) from agent_runs where source = 'claude' and created_at > now() - interval '24 hours'),
    'actors', coalesce((select jsonb_agg(to_jsonb(a) order by a.approval_limit desc) from actors a), '[]'),
    'simulation', (select to_jsonb(s) from simulation_runs s order by created_at desc limit 1))
$$;

-- @access
-- ─── Access: nothing is reachable with a browser key ────────────────────────

do $$
declare t text; f text; r text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename in
    ('actors','policy_versions','orders','state_transitions','cases','proposals','evidence','policy_runs','refund_ledger','audit_events','agent_runs','simulation_runs')
  loop execute format('alter table public.%I enable row level security', t); end loop;

  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'ac\_%' or p.proname in ('add_event','add_policy_run','lock_case','audit_hash'))
  loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon','authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant select, insert, update, truncate on actors, policy_versions, orders, state_transitions, cases, proposals, evidence,
      policy_runs, refund_ledger, audit_events, agent_runs, simulation_runs to service_role;
    grant usage on all sequences in schema public to service_role;
  end if;
end $$;
-- @end-access
