-- Nuronchat: profiles, chats, members, messages, media. Row-level security on every table.

-- Profiles -----------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  phone text unique,
  name text not null default '' check (char_length(name) <= 64),
  bio text not null default '' check (char_length(bio) <= 140),
  avatar_url text,
  lang text,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Every new account gets a profile holding its phone number.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, phone) values (new.id, new.phone)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Chats --------------------------------------------------------------------
create table public.chats (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  title text check (char_length(title) <= 64),
  avatar_url text,
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table public.chat_members (
  chat_id uuid references public.chats on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create index chat_members_user on public.chat_members (user_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats on delete cascade,
  sender_id uuid references public.profiles on delete set null,
  kind text not null default 'text' check (kind in ('text', 'image', 'file', 'system')),
  body text not null default '' check (char_length(body) <= 4000),
  media_path text,
  media_name text,
  media_size bigint,
  reply_to uuid references public.messages on delete set null,
  edited_at timestamptz,
  deleted boolean not null default false,
  created_at timestamptz not null default now()
);
create index messages_chat_time on public.messages (chat_id, created_at desc);

-- Helpers (security definer, so policies do not recurse) ----------------------
create function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid())
$$;

create function public.is_admin(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid() and role in ('owner', 'admin'))
$$;

create function public.shares_chat(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_members a join chat_members b on a.chat_id = b.chat_id
    where a.user_id = auth.uid() and b.user_id = u
  )
$$;

-- Row-level security ---------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.chats enable row level security;
alter table public.chat_members enable row level security;
alter table public.messages enable row level security;

create policy "see self and chat partners" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_chat(id));
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "members see chat" on public.chats for select to authenticated
  using (public.is_member(id));
create policy "admins edit group" on public.chats for update to authenticated
  using (is_group and public.is_admin(id)) with check (is_group and public.is_admin(id));

create policy "members see members" on public.chat_members for select to authenticated
  using (public.is_member(chat_id));
create policy "update own membership" on public.chat_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "leave or remove" on public.chat_members for delete to authenticated
  using (user_id = auth.uid() or public.is_admin(chat_id));

create policy "members read messages" on public.messages for select to authenticated
  using (public.is_member(chat_id));
create policy "members send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and kind <> 'system' and public.is_member(chat_id));
create policy "edit own messages" on public.messages for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());

-- Users cannot change who sent a message, where, or when.
create function public.guard_message_update() returns trigger
language plpgsql as $$
begin
  if new.chat_id <> old.chat_id or new.sender_id is distinct from old.sender_id
     or new.created_at <> old.created_at or new.kind <> old.kind then
    raise exception 'not allowed';
  end if;
  if new.deleted then
    new.body := ''; new.media_path := null; new.media_name := null;
  elsif new.body <> old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;
create trigger messages_guard before update on public.messages
  for each row execute function public.guard_message_update();

-- Members may only move their own read marker and mute flag.
create function public.guard_member_update() returns trigger
language plpgsql as $$
begin
  if new.chat_id <> old.chat_id or new.user_id <> old.user_id or new.role <> old.role
     or new.joined_at <> old.joined_at then
    raise exception 'not allowed';
  end if;
  return new;
end $$;
create trigger members_guard before update on public.chat_members
  for each row execute function public.guard_member_update();

-- A chat moves to the top of the list when a message arrives.
create function public.bump_chat() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update chats set last_message_at = new.created_at where id = new.chat_id;
  return new;
end $$;
create trigger messages_bump after insert on public.messages
  for each row execute function public.bump_chat();

-- Profile edits cannot touch the phone number.
create function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if new.phone is distinct from old.phone or new.id <> old.id then raise exception 'not allowed'; end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Functions the app calls ----------------------------------------------------

-- Find a person by exact phone number (E.164, e.g. +992901234567). Returns nothing if not registered.
create function public.find_user(p text) returns table (id uuid, name text, avatar_url text, phone text)
language sql stable security definer set search_path = public as $$
  select id, name, avatar_url, phone from profiles
  where auth.uid() is not null and phone = regexp_replace(p, '[^0-9]', '', 'g') and id <> auth.uid()
$$;

-- Open the one-to-one chat with someone, creating it the first time.
create function public.open_direct(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid; me uuid := auth.uid();
begin
  if me is null or other is null or other = me then raise exception 'bad request'; end if;
  if not exists (select 1 from profiles where id = other) then raise exception 'no such user'; end if;
  select m1.chat_id into c from chat_members m1
    join chat_members m2 on m1.chat_id = m2.chat_id
    join chats ch on ch.id = m1.chat_id
    where m1.user_id = me and m2.user_id = other and not ch.is_group
    limit 1;
  if c is null then
    insert into chats (is_group, created_by) values (false, me) returning id into c;
    insert into chat_members (chat_id, user_id, role) values (c, me, 'owner'), (c, other, 'member');
  end if;
  return c;
end $$;

-- Make a group with the given people (the caller becomes its owner).
create function public.create_group(t text, members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid; me uuid := auth.uid();
begin
  if me is null or coalesce(trim(t), '') = '' then raise exception 'bad request'; end if;
  insert into chats (is_group, title, created_by) values (true, trim(t), me) returning id into c;
  insert into chat_members (chat_id, user_id, role) values (c, me, 'owner');
  insert into chat_members (chat_id, user_id)
    select c, p.id from profiles p where p.id = any(members) and p.id <> me
    on conflict do nothing;
  insert into messages (chat_id, sender_id, kind, body) values (c, me, 'system', 'created');
  return c;
end $$;

-- Add people to a group (admins only).
create function public.add_members(c uuid, members uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(c) or not exists (select 1 from chats where id = c and is_group) then
    raise exception 'not allowed';
  end if;
  insert into chat_members (chat_id, user_id)
    select c, p.id from profiles p where p.id = any(members)
    on conflict do nothing;
  insert into messages (chat_id, sender_id, kind, body) values (c, auth.uid(), 'system', 'added');
end $$;

-- The chat list: every chat with its last message and unread count, in one call.
create function public.my_chats() returns table (
  id uuid, is_group boolean, title text, avatar_url text, last_message_at timestamptz,
  peer_id uuid, peer_name text, peer_avatar text, peer_phone text, peer_seen timestamptz, peer_read_at timestamptz,
  last_body text, last_kind text, last_sender uuid, last_deleted boolean, unread bigint, muted boolean
)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.is_group, ch.title, ch.avatar_url, ch.last_message_at,
    peer.id, peer.name, peer.avatar_url, peer.phone, peer.last_seen, pm.last_read_at,
    lm.body, lm.kind, lm.sender_id, lm.deleted,
    (select count(*) from messages x where x.chat_id = ch.id and x.created_at > me.last_read_at
       and x.sender_id is distinct from auth.uid() and x.kind <> 'system'),
    me.muted
  from chat_members me
  join chats ch on ch.id = me.chat_id
  left join lateral (
    select m.user_id, m.last_read_at from chat_members m
    where m.chat_id = ch.id and m.user_id <> auth.uid() and not ch.is_group limit 1
  ) pm on true
  left join profiles peer on peer.id = pm.user_id
  left join lateral (
    select body, kind, sender_id, deleted from messages m where m.chat_id = ch.id
    order by created_at desc limit 1
  ) lm on true
  where me.user_id = auth.uid()
  order by ch.last_message_at desc
$$;

revoke execute on function public.find_user, public.open_direct, public.create_group,
  public.add_members, public.my_chats from anon;

-- The Data API only reaches what is granted (new projects grant nothing by default). RLS still applies.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.chats to authenticated;
grant select, update, delete on public.chat_members to authenticated;
grant select, insert, update on public.messages to authenticated;
grant execute on function public.find_user, public.open_direct, public.create_group,
  public.add_members, public.my_chats to authenticated;

-- Live updates ---------------------------------------------------------------
alter publication supabase_realtime add table public.messages, public.chat_members, public.chats;

-- Files ----------------------------------------------------------------------
-- media: photos and files sent in chats, stored as <chat id>/<file>; only that chat's members can read them.
-- avatars: profile and group pictures, public, stored as <user id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 26214400), ('avatars', 'avatars', true, 5242880)
on conflict (id) do nothing;

create policy "members read media" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "members upload media" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_member(((storage.foldername(name))[1])::uuid));

create policy "upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "replace own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
