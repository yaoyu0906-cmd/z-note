-- Z-Note: collaboration (sharing, realtime editing, notifications)
--
-- Run this in the Supabase SQL editor AFTER schema.sql. Safe to re-run.
--
-- Design
--  * A shared note/folder is NOT a separate document system: it is the
--    same synced_files row the owner's cloud sync already creates. Sharing
--    only adds `shares` rows granting other signed-in accounts access to
--    that row (and, for a folder, to everything under it).
--  * Account-based only: no public links, every function requires an
--    authenticated caller.
--  * synced_files.version is bumped on every write so writers can detect
--    "someone saved first" (compare-and-swap) and merge.
--  * Collaborators never write synced_files directly; they go through
--    collab_write(), which checks permission, the version, and the OWNER's
--    storage quota (shared files count against the owner).

-- ---------------------------------------------------------------------
-- Versioning on synced_files
-- ---------------------------------------------------------------------
alter table synced_files add column if not exists version bigint not null default 1;
alter table synced_files add column if not exists updated_by uuid references auth.users(id) on delete set null;

-- Same as schema.sql, plus the version bump (so an owner's plain sync is
-- visible to collaborators' compare-and-swap checks too).
create or replace function sync_upsert_file(
  p_user_id uuid,
  p_workspace_name text,
  p_path text,
  p_file_type text,
  p_content text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_size bigint;
  v_usage bigint;
  v_new_size bigint;
  v_quota bigint := 2 * 1024 * 1024;
begin
  if p_user_id is distinct from auth.uid() then
    raise exception 'not authorized';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

  select coalesce(octet_length(content), 0) into v_old_size
  from synced_files
  where user_id = p_user_id and workspace_name = p_workspace_name and path = p_path;

  select coalesce(sum(octet_length(content)), 0) into v_usage
  from synced_files
  where user_id = p_user_id and is_folder = false;

  v_new_size := octet_length(p_content);

  if (v_usage - coalesce(v_old_size, 0) + v_new_size) > v_quota then
    raise exception 'quota_exceeded:%:%', (v_usage - coalesce(v_old_size, 0) + v_new_size), v_quota;
  end if;

  insert into synced_files (user_id, workspace_name, path, is_folder, file_type, content, updated_at, updated_by)
  values (p_user_id, p_workspace_name, p_path, false, p_file_type, p_content, now(), p_user_id)
  on conflict (user_id, workspace_name, path)
  do update set file_type = excluded.file_type,
                content = excluded.content,
                updated_at = excluded.updated_at,
                updated_by = excluded.updated_by,
                version = synced_files.version + 1,
                is_folder = false;
end;
$$;

grant execute on function sync_upsert_file(uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Profiles: display name / avatar / chosen cursor colour per account,
-- kept in sync from auth.users by a trigger. Email is stored (lower-case)
-- only so a sender can look someone up by address; clients cannot read it
-- (column privileges below) — only collab_share() uses it.
-- ---------------------------------------------------------------------
create table if not exists profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default '',
  avatar_url text,
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_email_idx on profiles (email);

alter table profiles enable row level security;
revoke all on profiles from anon, authenticated;
grant select (user_id, display_name, avatar_url, color) on profiles to authenticated;

drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (true);

create or replace function sync_profile_from_auth() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into profiles (user_id, email, display_name, avatar_url)
  values (
    new.id,
    lower(new.email),
    coalesce(
      nullif(new.raw_user_meta_data->>'full_name', ''),
      nullif(new.raw_user_meta_data->>'name', ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture')
  )
  on conflict (user_id) do update
    set email = excluded.email,
        display_name = excluded.display_name,
        avatar_url = excluded.avatar_url,
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_profile on auth.users;
create trigger on_auth_user_profile
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function sync_profile_from_auth();

-- Backfill accounts that existed before this migration.
insert into profiles (user_id, email, display_name, avatar_url)
select
  u.id,
  lower(u.email),
  coalesce(
    nullif(u.raw_user_meta_data->>'full_name', ''),
    nullif(u.raw_user_meta_data->>'name', ''),
    split_part(coalesce(u.email, ''), '@', 1)
  ),
  coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
from auth.users u
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------
-- Shares. The OWNER of a resource is synced_files.user_id; a share row
-- only ever grants viewer or editor to someone else.
-- ---------------------------------------------------------------------
create table if not exists shares (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references synced_files(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in ('viewer', 'editor')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (resource_id, recipient_id)
);

create index if not exists shares_recipient_idx on shares (recipient_id);
create index if not exists shares_resource_idx on shares (resource_id);

alter table shares enable row level security;
alter table shares replica identity full;
revoke all on shares from anon, authenticated;
grant select on shares to authenticated;

-- Readable by the recipient and by the owner of the shared item; every
-- change goes through the collab_* functions below.
drop policy if exists shares_read on shares;
create policy shares_read on shares for select to authenticated
using (
  recipient_id = auth.uid()
  or exists (select 1 from synced_files f where f.id = shares.resource_id and f.user_id = auth.uid())
);

-- ---------------------------------------------------------------------
-- Notifications (the Inbox on the home page)
-- ---------------------------------------------------------------------
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references profiles(user_id) on delete set null,
  type text not null check (type in ('invite', 'removed', 'permission_changed', 'ownership_transferred')),
  resource_id uuid,
  resource_name text not null,
  resource_type text not null check (resource_type in ('file', 'folder')),
  file_type text,
  permission text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

alter table notifications enable row level security;
alter table notifications replica identity full;

revoke all on notifications from anon, authenticated;
grant select, delete on notifications to authenticated;
grant update (read) on notifications to authenticated;

drop policy if exists notifications_own_select on notifications;
create policy notifications_own_select on notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notifications_own_update on notifications;
create policy notifications_own_update on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notifications_own_delete on notifications;
create policy notifications_own_delete on notifications for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Permission helpers
-- ---------------------------------------------------------------------
create or replace function collab_rank(p text) returns int
language sql immutable
as $$ select case p when 'viewer' then 1 when 'editor' then 2 when 'owner' then 3 else 0 end $$;

-- The caller's effective permission on a file or folder row: 'owner',
-- 'editor', 'viewer' or null. A share on a folder covers everything under
-- it (same owner + workspace, path nested beneath the folder's path).
create or replace function collab_permission(p_file_id uuid, p_user uuid default auth.uid()) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  best int;
begin
  if p_user is null then return null; end if;
  select * into f from synced_files where id = p_file_id;
  if not found then return null; end if;
  if f.user_id = p_user then return 'owner'; end if;

  select max(collab_rank(s.permission)) into best
  from shares s
  join synced_files sf on sf.id = s.resource_id
  where s.recipient_id = p_user
    and sf.user_id = f.user_id
    and (
      sf.id = f.id
      or (
        sf.is_folder
        and sf.workspace_name = f.workspace_name
        and left(f.path, length(sf.path) + 1) = sf.path || '/'
      )
    );

  if best is null then return null; end if;
  return case best when 2 then 'editor' else 'viewer' end;
end;
$$;

-- Permission for a realtime topic of the form 'collab:<file id>'.
create or replace function collab_topic_permission(p_topic text) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_topic is null or p_topic not like 'collab:%' then return null; end if;
  return collab_permission(substr(p_topic, 8)::uuid);
exception when others then
  return null;
end;
$$;

create or replace function collab_basename(p_path text) returns text
language sql immutable
as $$ select regexp_replace(p_path, '^.*/', '') $$;

create or replace function collab_notify(
  p_user uuid, p_actor uuid, p_type text, f synced_files, p_permission text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null or p_user = p_actor then return; end if;
  insert into notifications (user_id, actor_id, type, resource_id, resource_name, resource_type, file_type, permission)
  values (
    p_user, p_actor, p_type,
    case when p_type = 'removed' then null else f.id end,
    collab_basename(f.path),
    case when f.is_folder then 'folder' else 'file' end,
    f.file_type,
    p_permission
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Reading and writing a shared file
-- ---------------------------------------------------------------------
create or replace function collab_get_file(p_file_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  perm text;
begin
  perm := collab_permission(p_file_id);
  if perm is null then raise exception 'not_found'; end if;
  select * into f from synced_files where id = p_file_id;
  if f.is_folder then raise exception 'is_folder'; end if;
  return jsonb_build_object(
    'id', f.id, 'owner_id', f.user_id, 'workspace_name', f.workspace_name, 'path', f.path,
    'file_type', f.file_type, 'content', coalesce(f.content, ''), 'version', f.version,
    'updated_at', f.updated_at, 'permission', perm
  );
end;
$$;

-- Lightweight check: current version + the caller's permission (null when
-- access was removed or the file is gone).
create or replace function collab_state(p_file_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  perm text;
begin
  perm := collab_permission(p_file_id);
  if perm is null then return jsonb_build_object('permission', null); end if;
  select * into f from synced_files where id = p_file_id;
  return jsonb_build_object('permission', perm, 'version', f.version, 'path', f.path);
end;
$$;

-- Compare-and-swap write. Succeeds only if p_base_version is still the
-- current version; otherwise returns the current content + version so the
-- caller can merge and retry without an extra round trip.
create or replace function collab_write(p_file_id uuid, p_base_version bigint, p_content text) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  perm text;
  v_owner uuid;
  v_usage bigint;
  v_old bigint;
  v_new bigint;
  v_quota bigint := 2 * 1024 * 1024;
begin
  perm := collab_permission(p_file_id);
  if perm is null then raise exception 'not_found'; end if;
  if collab_rank(perm) < 2 then raise exception 'forbidden'; end if;

  -- Same lock order as sync_upsert_file (owner's advisory lock, then the
  -- row) so the two can never deadlock each other.
  select user_id into v_owner from synced_files where id = p_file_id;
  perform pg_advisory_xact_lock(hashtext(v_owner::text));

  select * into f from synced_files where id = p_file_id for update;
  if not found then raise exception 'not_found'; end if;
  if f.is_folder then raise exception 'is_folder'; end if;

  if f.version <> p_base_version then
    return jsonb_build_object('ok', false, 'version', f.version, 'content', coalesce(f.content, ''));
  end if;

  select coalesce(sum(octet_length(content)), 0) into v_usage
  from synced_files where user_id = v_owner and is_folder = false;
  v_old := coalesce(octet_length(f.content), 0);
  v_new := octet_length(p_content);
  if (v_usage - v_old + v_new) > v_quota then
    raise exception 'quota_exceeded:%:%', (v_usage - v_old + v_new), v_quota;
  end if;

  update synced_files
  set content = p_content, version = f.version + 1, updated_at = now(), updated_by = auth.uid()
  where id = p_file_id;

  return jsonb_build_object('ok', true, 'version', f.version + 1);
end;
$$;

-- ---------------------------------------------------------------------
-- Sharing management (owner only, except a collaborator leaving)
-- ---------------------------------------------------------------------
create or replace function collab_transfer(p_resource_id uuid, p_new_owner uuid) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f synced_files%rowtype;
  v_moved bigint;
  v_new_usage bigint;
  v_quota bigint := 2 * 1024 * 1024;
  v_old_ws text;
  v_new_ws text;
  v_actor_name text;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id <> me then raise exception 'forbidden'; end if;
  if p_new_owner = me then raise exception 'cannot_share_with_self'; end if;
  if not exists (select 1 from profiles where user_id = p_new_owner) then raise exception 'user_not_found'; end if;

  -- Lock both accounts in a stable order.
  if me::text < p_new_owner::text then
    perform pg_advisory_xact_lock(hashtext(me::text));
    perform pg_advisory_xact_lock(hashtext(p_new_owner::text));
  else
    perform pg_advisory_xact_lock(hashtext(p_new_owner::text));
    perform pg_advisory_xact_lock(hashtext(me::text));
  end if;

  select coalesce(sum(octet_length(content)), 0) into v_moved
  from synced_files
  where user_id = me and workspace_name = f.workspace_name and is_folder = false
    and (id = f.id or (f.is_folder and left(path, length(f.path) + 1) = f.path || '/'));

  select coalesce(sum(octet_length(content)), 0) into v_new_usage
  from synced_files where user_id = p_new_owner and is_folder = false;

  if v_new_usage + v_moved > v_quota then raise exception 'recipient_quota_exceeded'; end if;

  select display_name into v_actor_name from profiles where user_id = me;
  v_old_ws := f.workspace_name;
  -- Rows keep their ids, content and shares; only the owner changes. The
  -- workspace label is made distinct so it can't collide with the new
  -- owner's own paths and shows where it came from.
  v_new_ws := v_old_ws || ' (from ' || coalesce(nullif(v_actor_name, ''), 'another account') || ')';

  update synced_files
  set user_id = p_new_owner, workspace_name = v_new_ws, updated_by = me
  where user_id = me and workspace_name = v_old_ws
    and (id = f.id or (f.is_folder and left(path, length(f.path) + 1) = f.path || '/'));

  -- The new owner no longer needs a share on anything they now own.
  delete from shares
  where recipient_id = p_new_owner
    and resource_id in (
      select id from synced_files
      where user_id = p_new_owner and workspace_name = v_new_ws
        and (id = f.id or (f.is_folder and left(path, length(f.path) + 1) = f.path || '/'))
    );

  -- Ownership moves rather than being shared: the previous owner keeps
  -- access as an editor (the new owner can change or remove that).
  insert into shares (resource_id, recipient_id, permission, created_by)
  values (f.id, me, 'editor', p_new_owner)
  on conflict (resource_id, recipient_id) do update set permission = 'editor', updated_at = now();

  select * into f from synced_files where id = p_resource_id;
  perform collab_notify(p_new_owner, me, 'ownership_transferred', f, 'owner');

  return jsonb_build_object('transferred', true, 'recipient_id', p_new_owner);
end;
$$;

create or replace function collab_share(p_resource_id uuid, p_email text, p_permission text) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f synced_files%rowtype;
  rid uuid;
  existing text;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id <> me then raise exception 'forbidden'; end if;

  select user_id into rid from profiles where email = lower(trim(p_email));
  if rid is null then raise exception 'user_not_found'; end if;
  if rid = me then raise exception 'cannot_share_with_self'; end if;

  if p_permission = 'owner' then
    return collab_transfer(p_resource_id, rid);
  end if;
  if p_permission not in ('viewer', 'editor') then raise exception 'invalid_permission'; end if;

  select permission into existing from shares where resource_id = p_resource_id and recipient_id = rid;

  insert into shares (resource_id, recipient_id, permission, created_by)
  values (p_resource_id, rid, p_permission, me)
  on conflict (resource_id, recipient_id) do update set permission = excluded.permission, updated_at = now();

  if existing is null then
    perform collab_notify(rid, me, 'invite', f, p_permission);
  elsif existing <> p_permission then
    perform collab_notify(rid, me, 'permission_changed', f, p_permission);
  end if;

  return jsonb_build_object('recipient_id', rid, 'permission', p_permission);
end;
$$;

create or replace function collab_set_permission(p_resource_id uuid, p_recipient uuid, p_permission text) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f synced_files%rowtype;
  existing text;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id <> me then raise exception 'forbidden'; end if;

  if p_permission = 'owner' then
    return collab_transfer(p_resource_id, p_recipient);
  end if;
  if p_permission not in ('viewer', 'editor') then raise exception 'invalid_permission'; end if;

  select permission into existing from shares where resource_id = p_resource_id and recipient_id = p_recipient;
  if existing is null then raise exception 'not_found'; end if;

  if existing <> p_permission then
    update shares set permission = p_permission, updated_at = now()
    where resource_id = p_resource_id and recipient_id = p_recipient;
    perform collab_notify(p_recipient, me, 'permission_changed', f, p_permission);
  end if;
  return jsonb_build_object('recipient_id', p_recipient, 'permission', p_permission);
end;
$$;

-- Owner removes a collaborator, or a collaborator removes themselves.
create or replace function collab_unshare(p_resource_id uuid, p_recipient uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f synced_files%rowtype;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found then raise exception 'not_found'; end if;
  if f.user_id <> me and p_recipient <> me then raise exception 'forbidden'; end if;

  delete from shares where resource_id = p_resource_id and recipient_id = p_recipient;
  if f.user_id = me then
    perform collab_notify(p_recipient, me, 'removed', f, null);
  end if;
end;
$$;

create or replace function collab_stop_sharing(p_resource_id uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f synced_files%rowtype;
  s record;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id <> me then raise exception 'forbidden'; end if;
  for s in select recipient_id from shares where resource_id = p_resource_id loop
    perform collab_notify(s.recipient_id, me, 'removed', f, null);
  end loop;
  delete from shares where resource_id = p_resource_id;
end;
$$;

-- When a shared file/folder is deleted outright (e.g. the owner removes
-- the cloud copy), its shares cascade away; tell the people who just lost
-- access.
create or replace function collab_notify_on_delete() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare s record;
begin
  for s in select recipient_id from shares where resource_id = old.id loop
    perform collab_notify(s.recipient_id, old.user_id, 'removed', old, null);
  end loop;
  return old;
end;
$$;

drop trigger if exists synced_files_notify_delete on synced_files;
create trigger synced_files_notify_delete before delete on synced_files
  for each row execute function collab_notify_on_delete();

-- ---------------------------------------------------------------------
-- Who has access / what is shared
-- ---------------------------------------------------------------------
create or replace function collab_list_collaborators(p_resource_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  result jsonb;
begin
  if collab_permission(p_resource_id) is null then raise exception 'not_found'; end if;
  select * into f from synced_files where id = p_resource_id;

  select coalesce(jsonb_agg(row order by sort_key, name), '[]'::jsonb) into result
  from (
    select 0 as sort_key, p.display_name as name,
      jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
        'color', p.color, 'permission', 'owner', 'inherited', false) as row
    from profiles p where p.user_id = f.user_id
    union all
    select 1, p.display_name,
      jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
        'color', p.color, 'permission', s.permission, 'inherited', false)
    from shares s join profiles p on p.user_id = s.recipient_id
    where s.resource_id = p_resource_id
    union all
    -- people with access through a shared folder above this item
    select 2, p.display_name,
      jsonb_build_object('user_id', p.user_id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
        'color', p.color, 'permission', s.permission, 'inherited', true, 'via', collab_basename(sf.path))
    from shares s
    join synced_files sf on sf.id = s.resource_id
    join profiles p on p.user_id = s.recipient_id
    where sf.user_id = f.user_id and sf.is_folder and sf.id <> f.id
      and sf.workspace_name = f.workspace_name
      and left(f.path, length(sf.path) + 1) = sf.path || '/'
      and not exists (select 1 from shares d where d.resource_id = p_resource_id and d.recipient_id = s.recipient_id)
  ) t;

  return result;
end;
$$;

create or replace function collab_list_shared() returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  with_me jsonb;
  by_me jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'resource_id', f.id, 'is_folder', f.is_folder, 'path', f.path, 'workspace_name', f.workspace_name,
    'file_type', f.file_type, 'updated_at', f.updated_at, 'permission', s.permission,
    'owner', jsonb_build_object('user_id', o.user_id, 'display_name', o.display_name,
                                'avatar_url', o.avatar_url, 'color', o.color)
  ) order by f.is_folder desc, f.path), '[]'::jsonb) into with_me
  from shares s
  join synced_files f on f.id = s.resource_id
  join profiles o on o.user_id = f.user_id
  where s.recipient_id = me;

  select coalesce(jsonb_agg(jsonb_build_object(
    'resource_id', x.id, 'is_folder', x.is_folder, 'path', x.path, 'workspace_name', x.workspace_name,
    'file_type', x.file_type, 'updated_at', x.updated_at, 'collaborator_count', x.cnt
  ) order by x.is_folder desc, x.path), '[]'::jsonb) into by_me
  from (
    select f.id, f.is_folder, f.path, f.workspace_name, f.file_type, f.updated_at, count(s.id) as cnt
    from synced_files f join shares s on s.resource_id = f.id
    where f.user_id = me
    group by f.id
  ) x;

  return jsonb_build_object('with_me', with_me, 'by_me', by_me);
end;
$$;

-- Everything under a shared folder, flat; the client builds the tree.
create or replace function collab_list_folder(p_folder_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
begin
  if collab_permission(p_folder_id) is null then raise exception 'not_found'; end if;
  select * into f from synced_files where id = p_folder_id;
  if not f.is_folder then raise exception 'not_a_folder'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'path', c.path, 'is_folder', c.is_folder, 'file_type', c.file_type, 'updated_at', c.updated_at
    ) order by c.is_folder desc, c.path)
    from synced_files c
    where c.user_id = f.user_id and c.workspace_name = f.workspace_name
      and left(c.path, length(f.path) + 1) = f.path || '/'
  ), '[]'::jsonb);
end;
$$;

-- Resolve one of the caller's OWN synced paths to its row id (used when
-- sharing, or live-editing, a note that lives in a local workspace).
create or replace function collab_lookup_file(p_workspace text, p_path text) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r synced_files%rowtype;
begin
  select * into r from synced_files
  where user_id = auth.uid() and workspace_name = p_workspace and path = p_path;
  if not found then return null; end if;
  return jsonb_build_object('id', r.id, 'is_folder', r.is_folder, 'version', r.version);
end;
$$;

create or replace function collab_set_color(p_color text) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_color is not null and p_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'invalid_color'; end if;
  update profiles set color = p_color, updated_at = now() where user_id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------
-- Function privileges: authenticated accounts only.
-- ---------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'collab_permission(uuid, uuid)', 'collab_topic_permission(text)',
    'collab_get_file(uuid)', 'collab_state(uuid)', 'collab_write(uuid, bigint, text)',
    'collab_transfer(uuid, uuid)', 'collab_share(uuid, text, text)',
    'collab_set_permission(uuid, uuid, text)', 'collab_unshare(uuid, uuid)',
    'collab_stop_sharing(uuid)', 'collab_list_collaborators(uuid)', 'collab_list_shared()',
    'collab_list_folder(uuid)', 'collab_lookup_file(text, text)', 'collab_set_color(text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
  -- internal helpers: not callable from clients at all
  execute 'revoke all on function collab_notify(uuid, uuid, text, synced_files, text) from public, anon, authenticated';
end $$;

-- ---------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------
-- Live edits, presence and cursors travel over PRIVATE broadcast channels
-- named 'collab:<file id>'. These policies keep them private: only someone
-- with access to that file can listen or send.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists collab_realtime_read on realtime.messages';
    execute $p$
      create policy collab_realtime_read on realtime.messages for select to authenticated
      using (
        extension in ('broadcast', 'presence')
        and public.collab_topic_permission((select realtime.topic())) is not null
      )
    $p$;
    -- Anyone with access can announce their presence; only editors and
    -- owners can SEND edits/cursors, so a viewer's client can never push
    -- changes into other people's editors.
    execute 'drop policy if exists collab_realtime_write on realtime.messages';
    execute $p$
      create policy collab_realtime_write on realtime.messages for insert to authenticated
      with check (
        (extension = 'presence' and public.collab_topic_permission((select realtime.topic())) is not null)
        or (
          extension = 'broadcast'
          and public.collab_rank(public.collab_topic_permission((select realtime.topic()))) >= 2
        )
      )
    $p$;
  end if;
end $$;

-- Live updates to the Shared list and the Inbox.
do $$
begin
  begin alter publication supabase_realtime add table shares; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table notifications; exception when duplicate_object then null; end;
exception when undefined_object then null;
end $$;
