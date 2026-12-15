-- Z-Note v0.14.3 add-on. Run AFTER schema.sql, collaboration.sql,
-- share_links.sql, cloud_usage.sql and cloud_search.sql. Adds only;
-- changes nothing that already exists, and is safe to run more than once.
--
-- Cloud trash: "Delete from cloud" moves the file (or a folder and
-- everything in it) out of synced_files into cloud_trash, where it can be
-- restored for 30 days. Moving it out of synced_files (instead of marking
-- it) means everything that reads synced_files — sync, search, usage,
-- sharing — simply stops seeing it, and any shares or view-only links on
-- it end at once, exactly as a delete did before. Restoring brings the
-- files back; sharing has to be set up again.
--
-- Trash doesn't count toward the 2 MB storage limit, but it is capped at
-- the same size: past it, the oldest deletes are removed for good.
-- Clients can only read their own trash; every change goes through the
-- functions below.

create table if not exists cloud_trash (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null, -- one delete: a file, or a folder and everything in it
  workspace_name text not null,
  path text not null,
  is_folder boolean not null default false,
  file_type text,
  content text,
  deleted_at timestamptz not null default now()
);

create index if not exists cloud_trash_user_idx on cloud_trash (user_id, deleted_at);
create index if not exists cloud_trash_batch_idx on cloud_trash (batch_id);

alter table cloud_trash enable row level security;

drop policy if exists "cloud_trash_owner_read" on cloud_trash;
create policy "cloud_trash_owner_read" on cloud_trash
  for select using (auth.uid() = user_id);

-- Removes the caller's deletes older than 30 days, then the oldest ones
-- while the trash is over its size cap.
create or replace function cloud_trash_tidy(p_user uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cap bigint := 2 * 1024 * 1024;
  v_size bigint;
  v_oldest uuid;
begin
  delete from cloud_trash where user_id = p_user and deleted_at < now() - interval '30 days';
  loop
    select coalesce(sum(octet_length(content)), 0) into v_size from cloud_trash where user_id = p_user;
    exit when v_size <= v_cap;
    select batch_id into v_oldest from cloud_trash where user_id = p_user order by deleted_at asc limit 1;
    exit when v_oldest is null;
    delete from cloud_trash where user_id = p_user and batch_id = v_oldest;
  end loop;
end;
$$;

revoke all on function cloud_trash_tidy(uuid) from public, anon, authenticated;

-- Moves a cloud file (or a folder and everything under it) to the trash.
-- Returns the number of rows moved (0: nothing was there).
create or replace function cloud_trash_move(p_workspace_name text, p_path text, p_is_folder boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_batch uuid := gen_random_uuid();
  v_count integer;
begin
  if v_user is null then raise exception 'not authorized'; end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  with gone as (
    delete from synced_files
    where user_id = v_user
      and workspace_name = p_workspace_name
      and (
        path = p_path
        or (p_is_folder and p_path = '') -- a whole cloud group
        or (p_is_folder and left(path, length(p_path) + 1) = p_path || '/')
      )
    returning workspace_name, path, is_folder, file_type, content
  )
  insert into cloud_trash (user_id, batch_id, workspace_name, path, is_folder, file_type, content)
  select v_user, v_batch, workspace_name, path, is_folder, file_type, content from gone;
  get diagnostics v_count = row_count;

  perform cloud_trash_tidy(v_user);
  return v_count;
end;
$$;

revoke all on function cloud_trash_move(text, text, boolean) from public, anon;
grant execute on function cloud_trash_move(text, text, boolean) to authenticated;

-- What's in the trash: one row per delete (a file, or a folder with what
-- was inside it), newest first.
create or replace function cloud_trash_list()
returns table (batch_id uuid, workspace_name text, path text, is_folder boolean, file_type text, item_count integer, deleted_at timestamptz)
language sql
security definer
set search_path = public
as $$
  select cloud_trash_tidy(auth.uid());
  with top as (
    -- The top item of each delete: its shortest path.
    select distinct on (t.batch_id) t.batch_id, t.workspace_name, t.path, t.is_folder, t.file_type
    from cloud_trash t
    where t.user_id = auth.uid()
    order by t.batch_id, length(t.path), t.path
  ), agg as (
    select t.batch_id, (count(*) filter (where not t.is_folder))::integer as n, max(t.deleted_at) as at
    from cloud_trash t
    where t.user_id = auth.uid()
    group by t.batch_id
  )
  select top.batch_id, top.workspace_name, top.path, top.is_folder, top.file_type, agg.n, agg.at
  from top join agg on agg.batch_id = top.batch_id
  order by agg.at desc;
$$;

revoke all on function cloud_trash_list() from public, anon;
grant execute on function cloud_trash_list() to authenticated;

-- Puts one delete back where it was. Refuses (changing nothing) when
-- something already sits at one of those paths ('name_taken'), or when
-- it wouldn't fit in the storage limit ('quota_exceeded:<needed>:<limit>').
create or replace function cloud_trash_restore(p_batch_id uuid) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_quota bigint := 2 * 1024 * 1024;
  v_usage bigint;
  v_adding bigint;
  v_count integer;
begin
  if v_user is null then raise exception 'not authorized'; end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  if not exists (select 1 from cloud_trash where batch_id = p_batch_id and user_id = v_user) then
    raise exception 'not_found';
  end if;

  if exists (
    select 1 from cloud_trash t
    join synced_files f
      on f.user_id = v_user and f.workspace_name = t.workspace_name and lower(f.path) = lower(t.path)
    where t.batch_id = p_batch_id and t.user_id = v_user and not (t.is_folder and f.is_folder)
  ) then
    raise exception 'name_taken';
  end if;

  select coalesce(sum(octet_length(content)), 0) into v_usage
  from synced_files where user_id = v_user and is_folder = false;
  select coalesce(sum(octet_length(content)), 0) into v_adding
  from cloud_trash where batch_id = p_batch_id and user_id = v_user and not is_folder;
  if v_usage + v_adding > v_quota then
    raise exception 'quota_exceeded:%:%', v_usage + v_adding, v_quota;
  end if;

  insert into synced_files (user_id, workspace_name, path, is_folder, file_type, content, updated_at, updated_by)
  select v_user, t.workspace_name, t.path, t.is_folder, t.file_type, t.content, now(), v_user
  from cloud_trash t
  where t.batch_id = p_batch_id and t.user_id = v_user
  on conflict (user_id, workspace_name, path) do nothing; -- only folder rows can meet here
  get diagnostics v_count = row_count;

  delete from cloud_trash where batch_id = p_batch_id and user_id = v_user;
  return v_count;
end;
$$;

revoke all on function cloud_trash_restore(uuid) from public, anon;
grant execute on function cloud_trash_restore(uuid) to authenticated;

-- Deletes one item from the trash for good, or (p_batch_id null) empties it.
create or replace function cloud_trash_delete(p_batch_id uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not authorized'; end if;
  delete from cloud_trash where user_id = v_user and (p_batch_id is null or batch_id = p_batch_id);
end;
$$;

revoke all on function cloud_trash_delete(uuid) from public, anon;
grant execute on function cloud_trash_delete(uuid) to authenticated;
