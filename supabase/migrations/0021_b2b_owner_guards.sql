-- GuestMirror Pro (B2B v1): database-level guards between accounts, in
-- addition to the server checks (every /api/pro route filters by the proven
-- owner e-mail; all tables already have RLS on with no policy, so the anon and
-- authenticated keys read nothing -- only the server's service role does).
--
-- The service role bypasses RLS, so these guards are TRIGGERS, which apply to
-- every role: a server bug can never attach one account's data to another's.
--   1. a batch item's property belongs to the batch's owner;
--   2. a report made from a property (analyses.property_id) carries the
--      property owner's e-mail;
--   3. a report made by a batch item belongs to that item's property.
-- Additive only, no row changed. Requires 0016 (properties, batch_runs,
-- batch_items, analyses.property_id / batch_item_id).
--
-- Rollback:
--   drop trigger if exists batch_items_owner_guard on public.batch_items;
--   drop trigger if exists analyses_owner_guard on public.analyses;
--   drop function if exists public.b2b_batch_item_owner_guard();
--   drop function if exists public.b2b_analysis_owner_guard();

create or replace function public.b2b_batch_item_owner_guard() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from public.batch_runs r join public.properties p on p.id = new.property_id
    where r.id = new.batch_id and lower(r.owner_email) = lower(p.owner_email)
  ) then
    raise exception 'b2b_owner_mismatch: batch item property does not belong to the batch owner' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists batch_items_owner_guard on public.batch_items;
create trigger batch_items_owner_guard before insert or update of batch_id, property_id on public.batch_items
  for each row execute function public.b2b_batch_item_owner_guard();

create or replace function public.b2b_analysis_owner_guard() returns trigger
language plpgsql as $$
begin
  if new.property_id is not null and not exists (
    select 1 from public.properties p where p.id = new.property_id and lower(p.owner_email) = lower(coalesce(new.email, ''))
  ) then
    raise exception 'b2b_owner_mismatch: report e-mail is not the property owner' using errcode = '42501';
  end if;
  if new.batch_item_id is not null and not exists (
    select 1 from public.batch_items i where i.id = new.batch_item_id and (new.property_id is null or i.property_id = new.property_id)
  ) then
    raise exception 'b2b_owner_mismatch: report batch item belongs to another property' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists analyses_owner_guard on public.analyses;
create trigger analyses_owner_guard before insert or update of email, property_id, batch_item_id on public.analyses
  for each row execute function public.b2b_analysis_owner_guard();
