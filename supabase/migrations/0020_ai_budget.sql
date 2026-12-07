-- AI spending guard (B2B first): a persistent ledger of every model call.
--
-- Before each call the server reserves the call's MAXIMUM cost
-- (reserve_ai_budget, under an advisory lock, so concurrent workers and
-- retries can never overshoot the cap together). After the call the row is
-- settled with the real cost from the token usage (settle_ai_budget). A call
-- that failed, or whose settlement never arrived, keeps counting for its full
-- reserved amount: unknown spending is assumed spent.
--
-- Used amount in a window = settled actual + still-reserved maximum.
--
-- NON-DESTRUCTIVE: one new table, two new functions.
-- Rollback: drop function if exists public.settle_ai_budget(uuid, numeric, integer, integer, text);
--           drop function if exists public.reserve_ai_budget(text, text, numeric, numeric, timestamptz);
--           drop table if exists public.ai_budget_ledger;

create table if not exists public.ai_budget_ledger (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  attempt_id text,
  reserved_usd numeric(10, 5) not null check (reserved_usd > 0),
  actual_usd numeric(10, 5) check (actual_usd is null or actual_usd >= 0),
  status text not null default 'reserved' check (status in ('reserved', 'settled')),
  input_tokens integer,
  output_tokens integer,
  outcome text,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists ai_budget_ledger_scope_created_idx on public.ai_budget_ledger (scope, created_at);
alter table public.ai_budget_ledger enable row level security;

-- Reserves p_amount in p_scope if the window [p_since, now] still has room
-- under p_cap. Returns the reservation id, or null when the cap would be
-- exceeded (or the arguments are not usable: fail closed).
create or replace function public.reserve_ai_budget(p_scope text, p_attempt text, p_amount numeric, p_cap numeric, p_since timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  used numeric;
  rid uuid;
begin
  if p_scope is null or p_amount is null or p_amount <= 0 or p_cap is null or p_cap < 0 or p_since is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_budget:' || p_scope));
  select coalesce(sum(case when status = 'settled' then actual_usd else reserved_usd end), 0)
    into used
    from public.ai_budget_ledger
   where scope = p_scope and created_at >= p_since;
  if used + p_amount > p_cap then
    return null;
  end if;
  insert into public.ai_budget_ledger (scope, attempt_id, reserved_usd)
  values (p_scope, p_attempt, p_amount)
  returning id into rid;
  return rid;
end;
$$;

-- Records the real cost of a reserved call (once). Returns false when the
-- reservation is unknown or already settled.
create or replace function public.settle_ai_budget(p_id uuid, p_actual numeric, p_input integer, p_output integer, p_outcome text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_budget_ledger
     set actual_usd = greatest(coalesce(p_actual, reserved_usd), 0),
         input_tokens = p_input,
         output_tokens = p_output,
         outcome = left(p_outcome, 60),
         status = 'settled',
         settled_at = now()
   where id = p_id and status = 'reserved';
  return found;
end;
$$;

revoke all on function public.reserve_ai_budget(text, text, numeric, numeric, timestamptz) from public, anon, authenticated;
revoke all on function public.settle_ai_budget(uuid, numeric, integer, integer, text) from public, anon, authenticated;
