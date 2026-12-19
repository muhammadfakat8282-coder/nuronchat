-- Privacy: hide last seen / online, read receipts off, who may add me to groups.
-- Chat list: pin, archive, mark as unread (per person). Link previews on messages (messages.link).

alter table public.profiles
  add column show_seen boolean not null default true,
  add column read_receipts boolean not null default true,
  add column group_add text not null default 'all' check (group_add in ('all', 'contacts', 'nobody'));

alter table public.chat_members
  add column pinned_at timestamptz,
  add column archived boolean not null default false,
  add column marked_unread boolean not null default false;

alter table public.messages add column link jsonb check (link is null or pg_column_size(link) < 4000);

-- My own read marker, seen by nobody else. chat_members.last_read_at is the one others see (blue ticks);
-- with read receipts off it is not moved in one-to-one chats, and unread counts use this one.
create table public.read_marks (
  chat_id uuid not null references public.chats on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
alter table public.read_marks enable row level security;
create policy "own read marks" on public.read_marks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_member(chat_id));
grant select, insert, update, delete on public.read_marks to authenticated;

-- May I put this person in a group? 'contacts' = we already have a one-to-one chat.
create function public.can_add(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case (select group_add from profiles where id = u)
    when 'nobody' then false
    when 'contacts' then exists (
      select 1 from chat_members a join chat_members b on a.chat_id = b.chat_id join chats ch on ch.id = a.chat_id and not ch.is_group
      where a.user_id = auth.uid() and b.user_id = u)
    else true end
$$;
revoke execute on function public.can_add from public, anon;

create or replace function public.create_group(t text, members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid; me uuid := auth.uid();
begin
  if me is null or coalesce(trim(t), '') = '' then raise exception 'bad request'; end if;
  insert into chats (is_group, title, created_by) values (true, trim(t), me) returning id into c;
  insert into chat_members (chat_id, user_id, role) values (c, me, 'owner');
  insert into chat_members (chat_id, user_id)
    select c, p.id from profiles p where p.id = any(members) and p.id <> me and public.can_add(p.id)
    on conflict do nothing;
  insert into messages (chat_id, sender_id, kind, body) values (c, me, 'system', 'created');
  return c;
end $$;

-- Returns how many of them could not be added (their privacy setting).
drop function public.add_members(uuid, uuid[]);
create function public.add_members(c uuid, members uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin(c) or not exists (select 1 from chats where id = c and is_group) then
    raise exception 'not allowed';
  end if;
  insert into chat_members (chat_id, user_id)
    select c, p.id from profiles p where p.id = any(members) and public.can_add(p.id)
    on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then insert into messages (chat_id, sender_id, kind, body) values (c, auth.uid(), 'system', 'added'); end if;
  return (select count(*) from profiles p where p.id = any(members) and not public.can_add(p.id)
    and not exists (select 1 from chat_members m where m.chat_id = c and m.user_id = p.id))::int;
end $$;
revoke execute on function public.add_members from public, anon;
grant execute on function public.add_members to authenticated;

drop function public.my_chats();
create function public.my_chats() returns table (
  id uuid, is_group boolean, title text, avatar_url text, last_message_at timestamptz,
  peer_id uuid, peer_name text, peer_avatar text, peer_phone text, peer_seen timestamptz, peer_read_at timestamptz,
  last_body text, last_kind text, last_sender uuid, last_deleted boolean, unread bigint, muted boolean,
  pinned_at timestamptz, archived boolean, marked_unread boolean
)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.is_group, ch.title, ch.avatar_url, ch.last_message_at,
    peer.id, peer.name, peer.avatar_url, peer.phone, case when peer.show_seen then peer.last_seen end, pm.last_read_at,
    lm.body, lm.kind, lm.sender_id, lm.deleted,
    (select count(*) from messages x where x.chat_id = ch.id
       and x.created_at > greatest(me.last_read_at, rm.at, me.cleared_at)
       and x.sender_id is distinct from auth.uid() and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())),
    me.muted and (me.muted_until is null or me.muted_until > now()),
    me.pinned_at, me.archived, me.marked_unread
  from chat_members me
  join chats ch on ch.id = me.chat_id
  left join read_marks rm on rm.chat_id = me.chat_id and rm.user_id = me.user_id
  left join lateral (
    select m.user_id, m.last_read_at from chat_members m
    where m.chat_id = ch.id and m.user_id <> auth.uid() and not ch.is_group limit 1
  ) pm on true
  left join profiles peer on peer.id = pm.user_id
  left join lateral (
    select body, kind, sender_id, deleted from messages m
    where m.chat_id = ch.id and (me.cleared_at is null or m.created_at > me.cleared_at)
      and (m.expires_at is null or m.expires_at > now())
    order by created_at desc limit 1
  ) lm on true
  where me.user_id = auth.uid() and (me.cleared_at is null or ch.last_message_at > me.cleared_at)
  order by ch.last_message_at desc
$$;
revoke execute on function public.my_chats from public, anon;
grant execute on function public.my_chats to authenticated;

-- The push function reads usernames to let @mentions through a mute.
grant select on public.profiles to service_role;
