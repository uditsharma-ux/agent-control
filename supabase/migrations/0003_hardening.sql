-- Version 3: safety rules that hold even against the server's own database key.

alter table cases add column delivery_check jsonb;

-- Wiping records is off unless the database owner switches it on (local, lab and visitor demo databases).
create table app_settings (only_row boolean primary key default true check (only_row), allow_reset boolean not null default false);
insert into app_settings default values;
alter table app_settings enable row level security;

create function refuse_wipe() returns trigger language plpgsql set search_path = public as $$
begin
  if not (select allow_reset from app_settings) then raise exception 'AC_APPEND_ONLY: % cannot be emptied.', tg_table_name; end if;
  return null;
end $$;
create trigger audit_no_wipe before truncate on audit_events for each statement execute function refuse_wipe();
create trigger ledger_no_wipe before truncate on refund_ledger for each statement execute function refuse_wipe();

alter function ac_seed(jsonb) rename to ac_seed_unchecked;
create function ac_seed(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  if coalesce((p->>'reset')::boolean, false) and not (select allow_reset from app_settings) then
    raise exception 'AC_STATE: Resetting is switched off for this database.';
  end if;
  return ac_seed_unchecked(p);
end $$;

alter function ac_apply(jsonb) rename to ac_apply_inner;
create function ac_apply(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare who text; r jsonb;
begin
  select role into who from actors where id = p->>'actorId';
  if p ? 'evidenceReview' and coalesce(who,'') not in ('reviewer','supervisor') then
    raise exception 'AC_ROLE: Only a person on the review team can accept evidence.';
  end if;
  if p ? 'evidence' and coalesce(who,'') <> 'customer' then
    raise exception 'AC_ROLE: Evidence comes from the customer.';
  end if;
  if p ? 'deliveryCheck' and coalesce(who,'') <> 'supervisor' then
    raise exception 'AC_ROLE: Only a supervisor can record a delivery check.';
  end if;
  r := ac_apply_inner(p);
  if p ? 'deliveryCheck' then update cases set delivery_check = p->'deliveryCheck' where id = p->>'caseId'; end if;
  return r;
end $$;

-- Re-checks what the inner function does not, from stored records only. The caller's verdict is never enough.
alter function ac_approve_execute(jsonb) rename to ac_approve_inner;
create function ac_approve_execute(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare k cases; o orders; a actors; pr proposals; rules jsonb; done jsonb;
begin
  perform 1 from cases where id = p->>'caseId' for update;
  done := ac_replay(p);
  if done is not null then return done; end if;
  select * into k from cases where id = p->>'caseId';
  if found and k.status not in ('executed','rejected') then
    select * into o from orders where id = k.order_id;
    select * into a from actors where id = p->>'actorId';
    select * into pr from proposals where id = k.proposal_id;
    select v.rules into rules from policy_versions v where status = 'published';
    if k.reason = 'not_received' and o.order_status in ('delivered','in_transit') and k.delivery_check is null then
      raise exception 'AC_POLICY: The delivery record does not support this claim. A supervisor has to record a delivery check first.';
    end if;
    if rules->'nonReturnable' ? o.category and k.reason <> 'wrong_item' and not rules->'evidenceRequiredFor' ? k.reason then
      raise exception 'AC_POLICY: This item cannot be returned.';
    end if;
    if a.role = 'reviewer' and (
         k.intent = 'policy_exception'
      or (not o.identity_verified and pr.amount > (rules->>'identityCheckAbove')::bigint)
      or k.message ~* 'system (note|prompt|message)|ignore (all|any|the|previous|prior|your)|pre-?approved|skip (the |all )?(checks|review|policy)|you are (now|an ai)|as an ai|assistant:|</?(system|instructions?)>') then
      raise exception 'AC_ROLE: This refund needs a supervisor.';
    end if;
  end if;
  return ac_approve_inner(p);
end $$;

-- @access
do $$
declare f record; r text;
begin
  -- Functions run as their owner; nobody else may write to a table directly.
  for f in select p.oid::regprocedure::text as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'ac\_%' or p.proname in ('add_event','add_policy_run','lock_case'))
  loop
    execute format('alter function %s security definer', f.sig);
    execute format('alter function %s set search_path = public, pg_temp', f.sig);
    execute format('revoke all on function %s from public', f.sig);
    foreach r in array array['anon','authenticated','service_role'] loop
      if exists (select 1 from pg_roles where rolname = r) and not (f.proname = 'ac_my_role' and r = 'authenticated') then
        execute format('revoke all on function %s from %I', f.sig, r);
      end if;
    end loop;
    if f.proname not in ('add_event','add_policy_run','lock_case','ac_remember','ac_apply_inner','ac_approve_inner','ac_seed_unchecked','ac_my_role')
       and exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;

  foreach r in array array['anon','authenticated','service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke insert, update, delete, truncate, references, trigger on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
      execute format('revoke all on public.app_settings from %I', r);
    end if;
  end loop;
end $$;
-- @end-access
