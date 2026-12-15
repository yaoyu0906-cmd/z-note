-- Z-Note v0.14.3 add-on. Run AFTER cloud_search.sql (it reuses that
-- file's text extraction). Adds only; changes nothing that already
-- exists, and is safe to run more than once.
--
-- cloud_search_shared(q): Ctrl+P "In note text" search over the notes
-- other people shared with you, either directly or inside a folder they
-- shared with you, the same access rule as collab_permission(). Viewer
-- access is enough (searching is only reading). Your own files are left
-- to cloud_search(). Same matching as cloud_search: case-insensitive,
-- "%" and "_" are literal, 2-200 characters, at most 8 results, newest
-- first, an excerpt of about 200 characters around the first match.

create or replace function cloud_search_shared(q text)
returns table (file_id uuid, path text, file_type text, excerpt text)
language sql
stable
security definer
set search_path = public
as $$
  with needle as (
    select lower(btrim(q)) as n
    where q is not null and char_length(btrim(q)) between 2 and 200
  ),
  granted as (
    -- What has been shared with me (files and folders).
    select sf.user_id, sf.workspace_name, sf.path, sf.is_folder, sf.id
    from shares s
    join synced_files sf on sf.id = s.resource_id
    where s.recipient_id = auth.uid()
  ),
  files as (
    select distinct on (f.id) f.id, f.path, f.updated_at,
      coalesce(f.file_type, case
        when lower(f.path) like '%.note' then 'note'
        when lower(f.path) like '%.canvas' then 'canvas'
        when lower(f.path) like '%.txt' then 'txt'
        else 'md' end) as kind,
      f.content
    from granted g
    join synced_files f
      on f.user_id = g.user_id
     and (
       f.id = g.id
       or (g.is_folder and f.workspace_name = g.workspace_name and left(f.path, length(g.path) + 1) = g.path || '/')
     )
    where f.is_folder = false and f.content is not null and f.user_id <> auth.uid()
  ),
  texts as (
    select files.*, cloud_search_text(files.content, files.kind) as body from files
  ),
  hits as (
    select t.id, t.path, t.kind, t.body, t.updated_at,
      strpos(lower(t.body), needle.n) as at
    from texts t, needle
    where strpos(lower(t.body), needle.n) > 0
  )
  select h.id, h.path, h.kind,
    (case when h.at > 61 then '…' else '' end)
      || substr(h.body, greatest(1, h.at - 60), 200)
      || (case when greatest(1, h.at - 60) + 200 <= char_length(h.body) then '…' else '' end)
  from hits h
  order by h.updated_at desc
  limit 8;
$$;

revoke all on function cloud_search_shared(text) from public, anon;
grant execute on function cloud_search_shared(text) to authenticated;
