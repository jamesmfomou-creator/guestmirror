-- GuestMirror Pro private beta: access requests from the public pages
-- (/pricing, landing, result-page paywall). Additive only: one new table, no
-- existing table, row or right is touched. Numbered 0021 so it never collides
-- with the B2B branch's 0016-0020.
--
-- Security: RLS on with no policy -- only the service role (server routes)
-- reads or writes. The browser never reads this table. The client IP is
-- stored as a keyed hash only (lib/serverSecret.ts hashIdentifier), for the
-- per-address rate limit of /api/pro-access.
--
-- Until this migration runs, /api/pro-access answers 503 ("indisponible pour
-- le moment") and stores nothing: apply it before deploying the code.

create table if not exists public.pro_access_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  email text not null,
  company text not null check (char_length(company) between 2 and 120),
  property_count text not null check (property_count in ('1-5', '6-20', '21-50', '51+')),
  -- Where the request was made: pricing_page | landing | paywall | espace.
  source text not null default 'unknown' check (char_length(source) <= 40),
  analysis_id uuid null,
  ip_hash text null,
  -- Owner's follow-up, set by hand: new -> contacted -> invited | declined.
  status text not null default 'new' check (status in ('new', 'contacted', 'invited', 'declined')),
  request_count integer not null default 1
);

-- One row per email: a second request updates it (request_count + 1).
create unique index if not exists pro_access_requests_email_key on public.pro_access_requests (lower(email));
create index if not exists pro_access_requests_ip_recent on public.pro_access_requests (ip_hash, updated_at);

alter table public.pro_access_requests enable row level security;
-- No policy on purpose: anon and authenticated roles have no access.
