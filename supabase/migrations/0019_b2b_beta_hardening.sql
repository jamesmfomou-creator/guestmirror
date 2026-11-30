-- B2B v1 hardening before the private beta.
--
-- 1. consume_analysis_credit (0011) now respects B2B reservations: a credit
--    reserved for a running grouped analysis cannot be used by another
--    operation (a B2C report unlock of the same account, or another
--    analysis). For an account with no running grouped analysis the result
--    is IDENTICAL to 0011 (reserved = 0): same checks, same order (monthly
--    quota, then oldest pack), same outcomes, same idempotency.
-- 2. batch_items.ai_result: the AI answer is kept as soon as it arrives, so
--    a crash before the report is stored does not pay for a second AI call.
-- 3. batch_runs.notify_*: the "analyses terminées" email is sent once.
-- 4. b2b_beta_access: accounts allowed to use the dashboard while
--    B2B_MODE=beta (lib/b2b/access.ts).
--
-- NON-DESTRUCTIVE: new nullable columns, one new table, one function
-- redefined with the same signature and outcomes.
--
-- Rollback (see docs/b2b-migration-plan.md):
--   re-run the consume_analysis_credit definition of 0011;
--   drop table if exists public.b2b_beta_access;
--   alter table public.batch_runs drop column if exists notify_claimed_at, drop column if exists notified_at;
--   alter table public.batch_items drop column if exists ai_result, drop column if exists ai_result_at;

alter table public.batch_items add column if not exists ai_result jsonb;
alter table public.batch_items add column if not exists ai_result_at timestamptz;

alter table public.batch_runs add column if not exists notify_claimed_at timestamptz;
alter table public.batch_runs add column if not exists notified_at timestamptz;
create index if not exists batch_runs_unnotified_idx
  on public.batch_runs (finished_at)
  where notified_at is null and finished_at is not null;

create table if not exists public.b2b_beta_access (
  email text primary key,
  note text,
  created_at timestamptz not null default now()
);
alter table public.b2b_beta_access enable row level security;

-- Credits held by running grouped analyses of an email whose credit is not
-- consumed yet, except the item that produced p_analysis_id (it is the
-- holder of its own reservation). Same rule as reserve_b2b_credit (0017).
create or replace function public.b2b_reserved_credits(p_email text, p_analysis_id uuid, p_stale_after interval default interval '6 minutes')
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from public.batch_items bi join public.batch_runs br on br.id = bi.batch_id
   where br.owner_email = p_email
     and bi.status = 'running'
     and bi.credit_reserved_at is not null
     and bi.started_at >= now() - p_stale_after
     and not exists (select 1 from public.analyses a where a.id = p_analysis_id and a.attempt_id = 'b2b:' || bi.id::text)
     and not exists (
       select 1 from public.analyses a join public.credit_usages cu on cu.analysis_id = a.id
        where a.attempt_id = 'b2b:' || bi.id::text
     );
$$;
revoke all on function public.b2b_reserved_credits(text, uuid, interval) from public, anon, authenticated;

create or replace function public.consume_analysis_credit(p_grant_id uuid, p_analysis_id uuid)
returns table (outcome text, source text, used integer, quota integer, extra_remaining integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.access_grants%rowtype;
  n integer;
  in_period boolean;
  p_id uuid;
  extra integer;
  reserved integer;
  monthly_left integer;
begin
  select * into g from public.access_grants where id = p_grant_id for update;
  if not found then
    return query select 'no_grant'::text, null::text, 0, 0, 0;
    return;
  end if;

  in_period := g.kind = 'conciergerie'
    and g.status in ('active', 'trialing')
    and g.paid_period_start is not null
    and g.paid_period_end is not null
    and g.paid_period_end > now();

  n := 0;
  if g.paid_period_start is not null then
    select count(*) into n from public.credit_usages
      where grant_id = g.id and period_start = g.paid_period_start and pack_id is null;
  end if;

  if exists (select 1 from public.credit_usages where analysis_id = p_analysis_id) then
    select coalesce(sum(cp.credits - (select count(*) from public.credit_usages cu where cu.pack_id = cp.id)), 0)::integer
      into extra from public.credit_packs cp where cp.email = g.email and cp.status = 'active';
    return query select 'already'::text, null::text, case when in_period then n else 0 end,
      case when in_period then coalesce(g.quota_per_period, 0) else 0 end, extra;
    return;
  end if;

  -- 0019: credits reserved by OTHER running grouped analyses are not free.
  reserved := public.b2b_reserved_credits(g.email, p_analysis_id);
  if reserved > 0 then
    monthly_left := case when in_period then greatest(0, coalesce(g.quota_per_period, 0) - n) else 0 end;
    select coalesce(sum(greatest(0, cp.credits - (select count(*) from public.credit_usages cu where cu.pack_id = cp.id))), 0)::integer
      into extra from public.credit_packs cp where cp.email = g.email and cp.status = 'active';
    if monthly_left + extra - reserved <= 0 then
      if in_period then
        return query select 'quota_exhausted'::text, null::text, n, g.quota_per_period, greatest(0, extra - greatest(0, reserved - monthly_left));
      else
        return query select 'inactive'::text, null::text, 0, coalesce(g.quota_per_period, 0), greatest(0, extra - reserved);
      end if;
      return;
    end if;
  end if;

  if in_period and n < g.quota_per_period then
    insert into public.credit_usages (grant_id, analysis_id, period_start)
      values (g.id, p_analysis_id, g.paid_period_start);
    update public.analyses set is_unlocked = true, payment_status = 'paid' where id = p_analysis_id;
    select coalesce(sum(cp.credits - (select count(*) from public.credit_usages cu where cu.pack_id = cp.id)), 0)::integer
      into extra from public.credit_packs cp where cp.email = g.email and cp.status = 'active';
    return query select 'consumed'::text, 'monthly'::text, n + 1, g.quota_per_period, extra;
    return;
  end if;

  -- Oldest active pack with credits left.
  select cp.id into p_id from public.credit_packs cp
    where cp.email = g.email and cp.status = 'active'
      and cp.credits > (select count(*) from public.credit_usages cu where cu.pack_id = cp.id)
    order by cp.created_at
    limit 1
    for update;
  if p_id is not null then
    insert into public.credit_usages (grant_id, analysis_id, period_start, pack_id)
      values (g.id, p_analysis_id, coalesce(g.paid_period_start, now()), p_id);
    update public.analyses set is_unlocked = true, payment_status = 'paid' where id = p_analysis_id;
    select coalesce(sum(cp.credits - (select count(*) from public.credit_usages cu where cu.pack_id = cp.id)), 0)::integer
      into extra from public.credit_packs cp where cp.email = g.email and cp.status = 'active';
    -- Outside a paid period there is no monthly quota to report.
    return query select 'consumed'::text, 'pack'::text, case when in_period then n else 0 end,
      case when in_period then coalesce(g.quota_per_period, 0) else 0 end, extra;
    return;
  end if;

  if in_period then
    return query select 'quota_exhausted'::text, null::text, n, g.quota_per_period, 0;
  else
    return query select 'inactive'::text, null::text, 0, coalesce(g.quota_per_period, 0), 0;
  end if;
end;
$$;
revoke all on function public.consume_analysis_credit(uuid, uuid) from public, anon, authenticated;
