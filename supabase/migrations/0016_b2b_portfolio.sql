-- B2B v1 (conciergeries): a portfolio of properties and grouped analyses.
--
-- Everything here is additive: no existing column, constraint or function
-- changes, so the B2C journey (api/analyze, result page, paywall, credits)
-- keeps working exactly as before, with or without this migration.
--
--   properties     one row per property ("logement") of a professional
--                  account, identified like every right in GuestMirror by
--                  the verified email (lib/access). Source of its content:
--                  a listing link, a manual import, or later a PMS.
--   batch_runs     one grouped analysis ("analyse groupée") request.
--   batch_items    one property inside a batch: its own status, the
--                  analysis it produced and the credit it used.
--   analyses       + platform / source / property_id / batch_item_id, set
--                  only for analyses produced by the B2B engine.
--
-- Access: service role only (RLS on, no policy), like the other tables.

create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null,
  name text not null check (char_length(name) between 1 and 120),
  platform text not null default 'unknown'
    check (platform in ('airbnb', 'booking', 'abritel', 'vrbo', 'other', 'unknown')),
  source text not null default 'manual'
    check (source in ('link', 'manual', 'pms')),
  listing_url text check (listing_url is null or char_length(listing_url) <= 500),
  -- PMS connector (lib/pms): provider id + the provider's own listing id.
  pms_provider text,
  external_ref text,
  -- Manual import: the listing's own wording and photos (storage paths in
  -- the listing-screenshots bucket, under properties/<id>/).
  manual_title text check (manual_title is null or char_length(manual_title) <= 300),
  manual_description text check (manual_description is null or char_length(manual_description) <= 8000),
  image_paths text[] not null default '{}',
  city text,
  property_type text,
  guest_capacity text,
  nightly_price text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists properties_owner_idx on public.properties (owner_email, created_at desc) where archived_at is null;
-- The same listing link once per account (archived rows excepted).
create unique index if not exists properties_owner_url_unique_idx
  on public.properties (owner_email, listing_url)
  where listing_url is not null and archived_at is null;

create table if not exists public.batch_runs (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'partial', 'failed', 'canceled')),
  total int not null check (total between 1 and 50),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists batch_runs_owner_idx on public.batch_runs (owner_email, created_at desc);

create table if not exists public.batch_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batch_runs (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  position int not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'locked', 'failed', 'skipped', 'canceled')),
  analysis_id uuid references public.analyses (id) on delete set null,
  -- Why it did not complete (manual_import_required, platform_not_ready,
  -- no_credit, extraction_failed, ai_*...). Never user content.
  error_code text,
  credit_source text check (credit_source is null or credit_source in ('monthly', 'pack', 'unlimited')),
  attempts int not null default 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (batch_id, property_id)
);
create index if not exists batch_items_batch_idx on public.batch_items (batch_id, position);
create index if not exists batch_items_property_idx on public.batch_items (property_id, created_at desc);

alter table public.analyses add column if not exists platform text;
alter table public.analyses add column if not exists source text;
alter table public.analyses add column if not exists property_id uuid references public.properties (id) on delete set null;
alter table public.analyses add column if not exists batch_item_id uuid references public.batch_items (id) on delete set null;
create index if not exists analyses_property_idx on public.analyses (property_id, created_at desc) where property_id is not null;

alter table public.properties enable row level security;
alter table public.batch_runs enable row level security;
alter table public.batch_items enable row level security;

-- Claims the next queued item of a batch for one worker, atomically: two
-- workers (two browser loops, a retry) never get the same item. A "running"
-- item older than p_stale_after is considered abandoned (closed tab,
-- function timeout) and may be claimed again, at most 2 attempts in all.
create or replace function public.claim_next_batch_item(p_batch_id uuid, p_stale_after interval default interval '6 minutes')
returns setof public.batch_items
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.batch_items;
begin
  select * into v_item
  from public.batch_items
  where batch_id = p_batch_id
    and (
      status = 'queued'
      or (status = 'running' and started_at < now() - p_stale_after and attempts < 2)
    )
  order by position
  limit 1
  for update skip locked;

  if not found then
    return;
  end if;

  update public.batch_items
  set status = 'running', started_at = now(), attempts = attempts + 1
  where id = v_item.id
  returning * into v_item;

  update public.batch_runs set status = 'running' where id = p_batch_id and status = 'queued';
  return next v_item;
end;
$$;

revoke all on function public.claim_next_batch_item(uuid, interval) from public, anon, authenticated;
