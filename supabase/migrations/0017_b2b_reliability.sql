-- B2B v1 reliability: atomic credit reservation, per-account concurrency,
-- one active analysis per property, cleanup of abandoned items.
--
-- NON-DESTRUCTIVE: one nullable column, one partial unique index, three new
-- functions. consume_analysis_credit (0011) and every B2C path are left
-- exactly as they are.
--
-- Money rules enforced here (and no longer by application-side counting):
--  - claim_b2b_item: at most p_max_running items of one account run at the
--    same time, whatever the number of tabs/workers (advisory lock per
--    account). Items stuck in "running" are reclaimed once; after the last
--    attempt they are failed ("interrupted"), which frees their reservation.
--  - reserve_b2b_credit: an item may start its AI call only after reserving
--    one credit. It locks the grant row, the same lock consume_analysis_credit
--    takes, so reservations and consumptions are serialised: available =
--    monthly left + pack credits left - credits reserved by other running
--    items. A reservation ends when the item leaves "running" (completed,
--    failed, skipped...), so a failed AI call never holds a credit.
--  - create_b2b_batch: a property can be queued/running in one batch only
--    (partial unique index), so two tabs cannot analyse it twice.
--
-- Rollback:
--   drop function if exists public.create_b2b_batch(text, uuid[]);
--   drop function if exists public.reserve_b2b_credit(uuid, uuid, interval);
--   drop function if exists public.claim_b2b_item(uuid, integer, interval);
--   drop index if exists public.batch_items_active_property_uidx;
--   alter table public.batch_items drop column if exists credit_reserved_at;

alter table public.batch_items add column if not exists credit_reserved_at timestamptz;

create unique index if not exists batch_items_active_property_uidx
  on public.batch_items (property_id)
  where status in ('queued', 'running');

-- ------------------------------------------------------------------ claim
create or replace function public.claim_b2b_item(
  p_batch_id uuid,
  p_max_running integer default 2,
  p_stale_after interval default interval '6 minutes'
)
returns table (outcome text, item jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner text;
  v_item public.batch_items;
  v_running integer;
begin
  select owner_email into v_owner from public.batch_runs where id = p_batch_id;
  if not found then
    return query select 'empty'::text, null::jsonb;
    return;
  end if;

  -- One claim at a time per account: the running count below cannot be
  -- read by two workers before either of them claims.
  perform pg_advisory_xact_lock(hashtextextended('b2b_claim:' || v_owner, 0));

  -- Abandoned after the last allowed attempt: failed, reservation freed.
  update public.batch_items bi
     set status = 'failed', error_code = 'interrupted', finished_at = now()
    from public.batch_runs br
   where br.id = bi.batch_id and br.owner_email = v_owner
     and bi.status = 'running' and bi.started_at < now() - p_stale_after and bi.attempts >= 2;

  select count(*) into v_running
    from public.batch_items bi join public.batch_runs br on br.id = bi.batch_id
   where br.owner_email = v_owner and bi.status = 'running' and bi.started_at >= now() - p_stale_after;
  if v_running >= p_max_running then
    return query select 'busy'::text, null::jsonb;
    return;
  end if;

  select * into v_item
    from public.batch_items
   where batch_id = p_batch_id
     and (status = 'queued' or (status = 'running' and started_at < now() - p_stale_after and attempts < 2))
   order by position
   limit 1
   for update skip locked;
  if not found then
    return query select 'empty'::text, null::jsonb;
    return;
  end if;

  -- A reclaimed item must reserve again: its old reservation expired.
  update public.batch_items
     set status = 'running', started_at = now(), attempts = attempts + 1, credit_reserved_at = null
   where id = v_item.id
  returning * into v_item;

  update public.batch_runs set status = 'running' where id = p_batch_id and status = 'queued';
  return query select 'claimed'::text, to_jsonb(v_item);
end;
$$;
revoke all on function public.claim_b2b_item(uuid, integer, interval) from public, anon, authenticated;

-- ---------------------------------------------------------------- reserve
create or replace function public.reserve_b2b_credit(
  p_item_id uuid,
  p_grant_id uuid,
  p_stale_after interval default interval '6 minutes'
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.access_grants%rowtype;
  v_item public.batch_items;
  in_period boolean;
  n integer := 0;
  monthly_left integer := 0;
  extra integer := 0;
  reserved integer := 0;
begin
  -- Same row lock as consume_analysis_credit (B2C unlocks included).
  select * into g from public.access_grants where id = p_grant_id for update;
  if not found then
    return 'no_grant';
  end if;

  select bi.* into v_item
    from public.batch_items bi join public.batch_runs br on br.id = bi.batch_id
   where bi.id = p_item_id and br.owner_email = g.email;
  if not found then
    return 'not_found';
  end if;
  if v_item.status <> 'running' then
    return 'not_running';
  end if;
  if v_item.credit_reserved_at is not null then
    return 'already';
  end if;
  -- Resumed after a crash that happened after the credit was used.
  if exists (
    select 1 from public.analyses a join public.credit_usages cu on cu.analysis_id = a.id
     where a.attempt_id = 'b2b:' || p_item_id::text
  ) then
    update public.batch_items set credit_reserved_at = now() where id = p_item_id;
    return 'already';
  end if;

  in_period := g.kind = 'conciergerie'
    and g.status in ('active', 'trialing')
    and g.paid_period_start is not null
    and g.paid_period_end is not null
    and g.paid_period_end > now();
  if in_period then
    select count(*) into n from public.credit_usages
     where grant_id = g.id and period_start = g.paid_period_start and pack_id is null;
    monthly_left := greatest(0, coalesce(g.quota_per_period, 0) - n);
  end if;

  select coalesce(sum(greatest(0, cp.credits - (select count(*) from public.credit_usages cu where cu.pack_id = cp.id))), 0)::integer
    into extra
    from public.credit_packs cp
   where cp.email = g.email and cp.status = 'active';

  -- Credits held by the other running items of this account whose credit
  -- is not consumed yet.
  select count(*) into reserved
    from public.batch_items bi join public.batch_runs br on br.id = bi.batch_id
   where br.owner_email = g.email
     and bi.id <> p_item_id
     and bi.status = 'running'
     and bi.credit_reserved_at is not null
     and bi.started_at >= now() - p_stale_after
     and not exists (
       select 1 from public.analyses a join public.credit_usages cu on cu.analysis_id = a.id
        where a.attempt_id = 'b2b:' || bi.id::text
     );

  if monthly_left + extra - reserved <= 0 then
    return 'no_credit';
  end if;
  update public.batch_items set credit_reserved_at = now() where id = p_item_id;
  return 'reserved';
end;
$$;
revoke all on function public.reserve_b2b_credit(uuid, uuid, interval) from public, anon, authenticated;

-- ----------------------------------------------------------------- create
-- Queues the owner's (non-archived) properties; a property already queued or
-- running in another batch is left out. Returns null when nothing was queued.
create or replace function public.create_b2b_batch(p_owner text, p_property_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  n integer;
begin
  insert into public.batch_runs (owner_email, total)
    values (p_owner, greatest(1, least(50, coalesce(cardinality(p_property_ids), 1))))
    returning id into v_id;

  insert into public.batch_items (batch_id, property_id, position)
  select v_id, x.pid, (row_number() over (order by x.ord)) - 1
    from (
      select distinct on (u.pid) u.pid, u.ord
        from unnest(p_property_ids) with ordinality as u(pid, ord)
       order by u.pid, u.ord
    ) x
    join public.properties p on p.id = x.pid and p.owner_email = p_owner and p.archived_at is null
  on conflict (property_id) where status in ('queued', 'running') do nothing;
  get diagnostics n = row_count;

  if n = 0 then
    delete from public.batch_runs where id = v_id;
    return null;
  end if;
  update public.batch_runs set total = n where id = v_id;
  return v_id;
end;
$$;
revoke all on function public.create_b2b_batch(text, uuid[]) from public, anon, authenticated;
