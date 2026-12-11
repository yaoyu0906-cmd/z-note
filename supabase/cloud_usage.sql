-- Z-Note v0.14.2 add-on. Run AFTER schema.sql, collaboration.sql and
-- share_links.sql. Adds only; changes nothing that already exists, and is
-- safe to run more than once.
--
-- cloud_usage_bytes(): how much cloud storage the signed-in person uses,
-- added up in the database. The app used to download the full content of
-- every synced file just to add up their sizes (after every autosave of a
-- synced file). Counts exactly what the quota check in sync_upsert_file
-- counts: octet_length(content) of the caller's own files.

create or replace function cloud_usage_bytes() returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(octet_length(content)), 0)::bigint
  from synced_files
  where user_id = auth.uid() and is_folder = false;
$$;

revoke all on function cloud_usage_bytes() from public, anon;
grant execute on function cloud_usage_bytes() to authenticated;
