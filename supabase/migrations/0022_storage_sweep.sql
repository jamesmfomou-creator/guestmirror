-- Rollback: drop function if exists public.storage_unreferenced_objects(integer, integer);
--
-- Storage sweep (audit 2026-12-08): lists the files of the private bucket
-- "listing-screenshots" that nothing references any more -- no row of
-- analysis_images, no photo of a Pro property -- and that were last written
-- more than p_min_age_hours ago. Typical cases: photos of an analysis that
-- failed after its photos were stored, reports deleted, photos removed from a
-- property. Read-only: the files themselves are deleted by the application
-- through the Storage API (lib/storageSweep.ts), never by SQL.
-- The age guard (24 h by default, 1 h minimum) protects analyses in progress:
-- their photos are stored a minute before their report row exists.
--
-- Only files that NO future analysis can ever point to again are listed:
-- random per-attempt paths (<uuid>/<n>-<uuid>.<ext>, the format used until
-- 2026-12-08), photos of Pro properties (properties/..., one new path per
-- upload) and undecodable uploads (u/undecodable/...). Shared photos stored by
-- content (u/<owner key>/<sha256>.jpg) are excluded: a new analysis of the
-- same owner may reuse one at any moment, and "check, then delete" cannot be
-- made atomic with that reuse through the Storage API. No race is therefore
-- possible: nothing listed here can be re-referenced.

create or replace function public.storage_unreferenced_objects(p_min_age_hours integer default 24, p_limit integer default 200)
returns table (name text, size bigint, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.updated_at
  from storage.objects o
  where o.bucket_id = 'listing-screenshots'
    and o.updated_at < now() - make_interval(hours => greatest(p_min_age_hours, 1))
    and (o.name not like 'u/%' or o.name like 'u/undecodable/%')
    and not exists (select 1 from public.analysis_images i where i.storage_path = o.name)
    and not exists (select 1 from public.properties p where o.name = any (p.image_paths))
  order by o.updated_at
  limit least(greatest(p_limit, 1), 1000);
$$;

revoke all on function public.storage_unreferenced_objects(integer, integer) from public, anon, authenticated;
grant execute on function public.storage_unreferenced_objects(integer, integer) to service_role;

-- Lookups by path for the reference checks above (analysis_images had only an analysis_id index).
create index if not exists analysis_images_storage_path_idx on public.analysis_images (storage_path);
