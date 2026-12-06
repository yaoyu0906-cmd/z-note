-- Z-Note: view-only links, ownership transfer clean-up, live renames and
-- cloud workspace names
--
-- Run this in the Supabase SQL editor AFTER schema.sql and
-- collaboration.sql. Safe to re-run.
--
-- Add-on only: it creates new tables, triggers and functions. It
-- does not alter any existing table, policy or function — everything here
-- builds on top of synced_files / shares / profiles as they already are.

-- Clean-up from an earlier draft of this file (never part of
-- collaboration.sql): the "handed over" blocking was dropped.
drop function if exists collab_lookup_target(text, text);
drop table if exists handed_over;

-- ---------------------------------------------------------------------
-- View-only links. Anyone with the link (no account needed) can read the
-- linked note, or the notes inside a linked folder. One link per item;
-- only the owner can create or turn it off. The token is the only
-- secret. Readers only ever go through public_link_* below.
-- ---------------------------------------------------------------------
create table if not exists share_links (
  token text primary key,
  resource_id uuid not null unique references synced_files(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table share_links enable row level security;
revoke all on share_links from anon, authenticated;

-- ---------------------------------------------------------------------
-- Cloud workspace names. synced_files.workspace_name is the cloud KEY of
-- a workspace: either a folder name (cloud copies made before workspace
-- ids existed) or "ws:<id>" (the id stored in the folder's hidden
-- .z-note-meta.json), so two local folders with the same name never mix.
-- This table holds the name shown for each key; it can be renamed freely
-- without touching any synced_files row.
-- ---------------------------------------------------------------------
create table if not exists cloud_workspaces (
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_key text not null,
  display_name text not null check (length(display_name) between 1 and 200),
  updated_at timestamptz not null default now(),
  primary key (user_id, workspace_key)
);

alter table cloud_workspaces enable row level security;
revoke all on cloud_workspaces from anon, authenticated;
grant select, insert, update, delete on cloud_workspaces to authenticated;

drop policy if exists cloud_workspaces_owner_only on cloud_workspaces;
create policy cloud_workspaces_owner_only on cloud_workspaces
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- When a row changes owner (only collab_transfer does that):
--  * the previous owner loses all access — collab_transfer adds them back
--    as an editor, so this runs at COMMIT (a deferred constraint trigger),
--    after that share row exists, and removes it;
--  * its view-only link is dropped — the new owner can make their own;
--  * the new owner's cloud group (collab_transfer names its key
--    "<old key> (from <name>)") gets a readable name, e.g. "Notes (from A)".
-- The previous owner's local file, if any, stays on their computer as an
-- ordinary, independent note.
-- ---------------------------------------------------------------------
create or replace function share_links_on_owner_change() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_from text;
begin
  delete from shares where resource_id = new.id and recipient_id = old.user_id;
  delete from share_links where resource_id = new.id;

  select display_name into v_base from cloud_workspaces
  where user_id = old.user_id and workspace_key = old.workspace_name;
  if v_base is null then
    v_base := case when old.workspace_name like 'ws:%' then 'Workspace' else old.workspace_name end;
  end if;
  select display_name into v_from from profiles where user_id = old.user_id;
  insert into cloud_workspaces (user_id, workspace_key, display_name)
  values (new.user_id, new.workspace_name,
          left(v_base || ' (from ' || coalesce(nullif(v_from, ''), 'another account') || ')', 200))
  on conflict (user_id, workspace_key) do nothing;
  return null;
end;
$$;

drop trigger if exists synced_files_owner_change on synced_files;
create constraint trigger synced_files_owner_change after update of user_id on synced_files
  deferrable initially deferred
  for each row when (old.user_id is distinct from new.user_id)
  execute function share_links_on_owner_change();

-- ---------------------------------------------------------------------
-- Live renames for collaborators. Recipients already listen (realtime)
-- for changes to their own `shares` rows, but they can't see the owner's
-- synced_files rows. So when a shared item — or anything inside a shared
-- folder — is renamed or moved, touch the affected share rows; their
-- Shared list and open notes refresh by themselves.
-- ---------------------------------------------------------------------
create or replace function share_links_on_rename() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update shares set updated_at = now()
  where resource_id = new.id
     or resource_id in (
       select f.id from synced_files f
       where f.user_id = new.user_id and f.is_folder and f.id <> new.id
         and f.workspace_name in (old.workspace_name, new.workspace_name)
         and (left(old.path, length(f.path) + 1) = f.path || '/' or left(new.path, length(f.path) + 1) = f.path || '/')
     );
  return null;
end;
$$;

drop trigger if exists synced_files_renamed on synced_files;
create trigger synced_files_renamed after update of path, workspace_name on synced_files
  for each row when (old.path is distinct from new.path or old.workspace_name is distinct from new.workspace_name)
  execute function share_links_on_rename();

-- ---------------------------------------------------------------------
-- View-only links: owner side
-- ---------------------------------------------------------------------
create or replace function collab_get_link(p_resource_id uuid) returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare f synced_files%rowtype;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  return (select token from share_links where resource_id = p_resource_id);
end;
$$;

create or replace function collab_create_link(p_resource_id uuid) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  v_token text;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  select token into v_token from share_links where resource_id = p_resource_id;
  if v_token is not null then return v_token; end if;
  -- Two v4 UUIDs: 244 random bits, URL-safe, no extension needed.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into share_links (token, resource_id, created_by) values (v_token, p_resource_id, auth.uid())
  on conflict (resource_id) do nothing;
  return (select token from share_links where resource_id = p_resource_id);
end;
$$;

create or replace function collab_revoke_link(p_resource_id uuid) returns void
language plpgsql
security definer
set search_path = public
as $$
declare f synced_files%rowtype;
begin
  select * into f from synced_files where id = p_resource_id;
  if not found or f.user_id is distinct from auth.uid() then raise exception 'forbidden'; end if;
  delete from share_links where resource_id = p_resource_id;
end;
$$;

-- ---------------------------------------------------------------------
-- View-only links: reader side (callable without an account)
-- ---------------------------------------------------------------------
create or replace function public_link_open(p_token text) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  v_owner text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select sf.* into f from share_links l join synced_files sf on sf.id = l.resource_id where l.token = p_token;
  if not found then return null; end if;
  select display_name into v_owner from profiles where user_id = f.user_id;

  if not f.is_folder then
    return jsonb_build_object(
      'is_folder', false, 'name', collab_basename(f.path), 'owner_name', v_owner,
      'file_type', f.file_type, 'content', coalesce(f.content, ''), 'updated_at', f.updated_at);
  end if;

  return jsonb_build_object(
    'is_folder', true, 'name', collab_basename(f.path), 'owner_name', v_owner, 'updated_at', f.updated_at,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'path', substr(c.path, length(f.path) + 2), 'is_folder', c.is_folder,
        'file_type', c.file_type, 'updated_at', c.updated_at
      ) order by c.is_folder desc, c.path)
      from synced_files c
      where c.user_id = f.user_id and c.workspace_name = f.workspace_name
        and left(c.path, length(f.path) + 1) = f.path || '/'
    ), '[]'::jsonb));
end;
$$;

-- One file inside a linked folder.
create or replace function public_link_file(p_token text, p_file_id uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f synced_files%rowtype;
  c synced_files%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select sf.* into f from share_links l join synced_files sf on sf.id = l.resource_id where l.token = p_token;
  if not found or not f.is_folder then return null; end if;
  select * into c from synced_files
  where id = p_file_id and user_id = f.user_id and workspace_name = f.workspace_name and not is_folder
    and left(path, length(f.path) + 1) = f.path || '/';
  if not found then return null; end if;
  return jsonb_build_object(
    'is_folder', false, 'name', collab_basename(c.path), 'path', substr(c.path, length(f.path) + 2),
    'file_type', c.file_type, 'content', coalesce(c.content, ''), 'updated_at', c.updated_at);
end;
$$;

-- ---------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------
do $$
declare fn text;
begin
  foreach fn in array array[
    'collab_get_link(uuid)', 'collab_create_link(uuid)', 'collab_revoke_link(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
  -- View-only link readers may not have an account.
  foreach fn in array array['public_link_open(text)', 'public_link_file(text, uuid)'] loop
    execute format('revoke all on function %s from public', fn);
    execute format('grant execute on function %s to anon, authenticated', fn);
  end loop;
  -- Trigger function: never called directly.
  execute 'revoke all on function share_links_on_owner_change() from public, anon, authenticated';
  execute 'revoke all on function share_links_on_rename() from public, anon, authenticated';
end $$;
