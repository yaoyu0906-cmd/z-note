-- Z-Note v0.14.2 add-on. Run AFTER schema.sql, collaboration.sql and
-- share_links.sql (cloud_usage.sql isn't needed for this one). Adds only;
-- changes nothing that already exists, and is safe to run more than once.
--
-- cloud_search(q): searches the TEXT of the signed-in person's own cloud
-- files in the database, so the app's search box can find words inside
-- cloud files without downloading them. Only the caller's own files
-- (user_id = auth.uid()); files shared with them by other people aren't
-- included.
--
-- It matches the readable text of each file, not its raw content: tags
-- are taken out of rich notes (.note, HTML) and only the words on a
-- canvas (.canvas, JSON) are used. Otherwise searching "strong" or
-- "fillColor" would find every rich note or canvas, and previews would
-- show markup. Case-insensitive plain substring (no wildcards, so "%" and
-- "_" in the query are just characters).

-- Readable text of one file. Internal helper: only cloud_search uses it.
create or replace function cloud_search_text(p_content text, p_kind text) returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  doc jsonb;
  t text;
begin
  if p_content is null then
    return '';
  end if;
  if p_kind = 'note' then
    t := regexp_replace(p_content, '<style[^>]*>.*?</style>', ' ', 'gi');
    t := regexp_replace(t, '<[^>]*>', ' ', 'g');
    t := replace(replace(replace(replace(replace(replace(t,
           '&nbsp;', ' '), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&amp;', '&');
    return btrim(regexp_replace(t, '\s+', ' ', 'g'));
  end if;
  if p_kind = 'canvas' then
    begin
      doc := p_content::jsonb;
    exception when others then
      return '';
    end;
    select coalesce(string_agg(v, ' '), '') into t
    from (
      select e ->> 'text' as v from jsonb_array_elements(case when jsonb_typeof(doc -> 'elements') = 'array' then doc -> 'elements' else '[]'::jsonb end) e
      where jsonb_typeof(e -> 'text') = 'string' and e ->> 'text' <> ''
      union all
      select e ->> 'fileName' from jsonb_array_elements(case when jsonb_typeof(doc -> 'elements') = 'array' then doc -> 'elements' else '[]'::jsonb end) e
      where e ->> 'type' = 'file-link' and jsonb_typeof(e -> 'fileName') = 'string'
      union all
      select c #>> '{}' from jsonb_array_elements(case when jsonb_typeof(doc -> 'elements') = 'array' then doc -> 'elements' else '[]'::jsonb end) e,
        jsonb_array_elements(case when jsonb_typeof(e -> 'cells') = 'array' then e -> 'cells' else '[]'::jsonb end) r,
        jsonb_array_elements(case when jsonb_typeof(r) = 'array' then r else '[]'::jsonb end) c
      where e ->> 'type' = 'table' and jsonb_typeof(c) in ('string', 'number')
    ) parts;
    return btrim(regexp_replace(t, '\s+', ' ', 'g'));
  end if;
  return p_content; -- .md / .txt
end;
$$;

revoke all on function cloud_search_text(text, text) from public, anon, authenticated;

create or replace function cloud_search(q text)
returns table (workspace_name text, path text, file_type text, excerpt text)
language sql
stable
security definer
set search_path = public
as $$
  with needle as (
    select lower(btrim(q)) as n
    where q is not null and char_length(btrim(q)) between 2 and 200
  ),
  files as (
    select f.workspace_name, f.path, f.updated_at,
      coalesce(f.file_type, case
        when lower(f.path) like '%.note' then 'note'
        when lower(f.path) like '%.canvas' then 'canvas'
        when lower(f.path) like '%.txt' then 'txt'
        else 'md' end) as kind,
      f.content
    from synced_files f
    where f.user_id = auth.uid() and f.is_folder = false and f.content is not null
  ),
  texts as (
    select files.*, cloud_search_text(files.content, files.kind) as body from files
  ),
  hits as (
    select t.workspace_name, t.path, t.kind, t.body, t.updated_at,
      strpos(lower(t.body), needle.n) as at, char_length(needle.n) as len
    from texts t, needle
    where strpos(lower(t.body), needle.n) > 0
  )
  select h.workspace_name, h.path, h.kind,
    (case when h.at > 61 then '…' else '' end)
      || substr(h.body, greatest(1, h.at - 60), 200)
      || (case when greatest(1, h.at - 60) + 200 <= char_length(h.body) then '…' else '' end)
  from hits h
  order by h.updated_at desc
  limit 8;
$$;

revoke all on function cloud_search(text) from public, anon;
grant execute on function cloud_search(text) to authenticated;
