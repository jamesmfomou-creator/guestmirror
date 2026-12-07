-- B2B v1: grouped analyses run on the server (Vercel Cron + after()), not in
-- the browser. The queue is the existing batch_items table.
--
-- NON-DESTRUCTIVE: one nullable column, one index, one new function, and
-- claim_b2b_item (0017) redefined with the same signature + one parameter.
-- No B2C table or function is touched.
--
--  - next_attempt_at: a failed attempt that may succeed later (AI timeout,
--    overload...) goes back to "queued" with a delay; claims skip it until then.
--  - claim_any_b2b_item: what a server worker calls. One claim at a time for
--    the whole platform (advisory lock), so the limits below hold whatever the
--    number of overlapping cron runs:
--      * at most p_max_per_account items running per account;
--      * at most p_max_global items running in total (shared AI budget);
--      * at most p_daily_cap items started per day in total (cost ceiling);
--      * items stuck in "running" (worker killed) are reclaimed until
--        p_max_attempts, then failed ("interrupted"), freeing their credit;
--      * oldest batch first: a 20-property batch cannot starve a smaller one
--        beyond its own per-account slots.
--
-- Rollback:
--   drop function if exists public.claim_any_b2b_item(integer, integer, integer, integer, interval);
--   drop index if exists public.batch_items_claimable_idx;
--   alter table public.batch_items drop column if exists next_attempt_at;
--   (and re-run the claim_b2b_item definition of 0017)

alter table public.batch_items add column if not exists next_attempt_at timestamptz;

create index if not exists batch_items_claimable_idx
  on public.batch_items (status, next_attempt_at)
  where status in ('queued', 'running');

create or replace function public.claim_any_b2b_item(
  p_max_per_account integer default 2,
  p_max_global integer default 6,
  p_daily_cap integer default 200,
  p_max_attempts integer default 3,
  p_stale_after interval default interval '6 minutes'
)
returns table (outcome text, item jsonb, owner_email text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.batch_items;
  v_id uuid;
  v_owner text;
  v_running integer;
  v_today integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('b2b_claim_global', 0));

  -- Abandoned after the last allowed attempt: failed, reservation freed.
  update public.batch_items
     set status = 'failed', error_code = 'interrupted', finished_at = now()
   where status = 'running' and started_at < now() - p_stale_after and attempts >= p_max_attempts;

  select count(*) into v_running
    from public.batch_items where status = 'running' and started_at >= now() - p_stale_after;
  if v_running >= p_max_global then
    return query select 'busy'::text, null::jsonb, null::text;
    return;
  end if;

  select count(*) into v_today
    from public.batch_items where started_at >= date_trunc('day', now());
  if v_today >= p_daily_cap then
    return query select 'capped'::text, null::jsonb, null::text;
    return;
  end if;

  select bi.id, br.owner_email into v_id, v_owner
    from public.batch_items bi
    join public.batch_runs br on br.id = bi.batch_id
   where br.status not in ('canceled')
     and (
       (bi.status = 'queued' and (bi.next_attempt_at is null or bi.next_attempt_at <= now()))
       or (bi.status = 'running' and bi.started_at < now() - p_stale_after and bi.attempts < p_max_attempts)
     )
     and (
       select count(*) from public.batch_items r join public.batch_runs rr on rr.id = r.batch_id
        where rr.owner_email = br.owner_email and r.status = 'running' and r.started_at >= now() - p_stale_after
     ) < p_max_per_account
   order by br.created_at, bi.position
   limit 1
   for update of bi skip locked;
  if not found then
    return query select 'empty'::text, null::jsonb, null::text;
    return;
  end if;

  update public.batch_items
     set status = 'running', started_at = now(), attempts = attempts + 1, credit_reserved_at = null, next_attempt_at = null
   where id = v_id
  returning * into v_item;

  update public.batch_runs set status = 'running' where id = v_item.batch_id and status = 'queued';
  return query select 'claimed'::text, to_jsonb(v_item), v_owner;
end;
$$;
revoke all on function public.claim_any_b2b_item(integer, integer, integer, integer, interval) from public, anon, authenticated;

-- Per-batch claim (0017), now under the same global lock and honouring
-- delayed retries, so both entry points enforce the same limits.
drop function if exists public.claim_b2b_item(uuid, integer, interval);
create or replace function public.claim_b2b_item(
  p_batch_id uuid,
  p_max_running integer default 2,
  p_stale_after interval default interval '6 minutes',
  p_max_attempts integer default 3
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

  perform pg_advisory_xact_lock(hashtextextended('b2b_claim_global', 0));

  update public.batch_items bi
     set status = 'failed', error_code = 'interrupted', finished_at = now()
    from public.batch_runs br
   where br.id = bi.batch_id and br.owner_email = v_owner
     and bi.status = 'running' and bi.started_at < now() - p_stale_after and bi.attempts >= p_max_attempts;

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
     and (
       (status = 'queued' and (next_attempt_at is null or next_attempt_at <= now()))
       or (status = 'running' and started_at < now() - p_stale_after and attempts < p_max_attempts)
     )
   order by position
   limit 1
   for update skip locked;
  if not found then
    return query select 'empty'::text, null::jsonb;
    return;
  end if;

  update public.batch_items
     set status = 'running', started_at = now(), attempts = attempts + 1, credit_reserved_at = null, next_attempt_at = null
   where id = v_item.id
  returning * into v_item;

  update public.batch_runs set status = 'running' where id = p_batch_id and status = 'queued';
  return query select 'claimed'::text, to_jsonb(v_item);
end;
$$;
revoke all on function public.claim_b2b_item(uuid, integer, interval, integer) from public, anon, authenticated;
