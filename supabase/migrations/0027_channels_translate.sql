-- Channels (a group where only the owner and admins post; everyone else reads) and a shared translation cache.

alter table public.chats add column if not exists channel boolean not null default false;
alter table public.chats add column if not exists about text check (char_length(about) <= 300);

-- Fields only the server changes (pins, timer, invite and kind go through their RPCs).
create or replace function public.guard_chat_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and (new.is_group <> old.is_group or new.channel <> old.channel
     or new.created_by is distinct from old.created_by or new.created_at <> old.created_at) then
    raise exception 'not allowed';
  end if;
  return new;
end $$;
revoke all on function public.guard_chat_update() from public, anon, authenticated;
drop trigger if exists chats_guard on public.chats;
create trigger chats_guard before update on public.chats for each row execute function public.guard_chat_update();

-- In a channel only the owner and admins may post.
drop policy "members send messages" on public.messages;
create policy "members send messages" on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and kind <> 'system' and public.is_member(chat_id) and not public.blocked_in(chat_id)
    and (public.is_admin(chat_id) or not exists (select 1 from public.chats c where c.id = chat_id and c.channel)));

-- New channel: I am the owner; people join through its link (or are added by admins).
create function public.create_channel(t text, d text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid; me uuid := auth.uid();
begin
  if me is null or coalesce(trim(t), '') = '' then raise exception 'bad request'; end if;
  insert into chats (is_group, channel, title, about, created_by, invite)
    values (true, true, left(trim(t), 64), nullif(left(trim(coalesce(d, '')), 300), ''), me, translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/', '-_'))
    returning id into c;
  insert into chat_members (chat_id, user_id, role) values (c, me, 'owner');
  insert into messages (chat_id, sender_id, kind, body) values (c, me, 'system', 'created');
  return c;
end $$;
revoke execute on function public.create_channel from public, anon;
grant execute on function public.create_channel to authenticated;

-- Joining a channel does not write a 'joined' line (it would flood the channel).
create or replace function public.join_invite(tok text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid; ch boolean; me uuid := auth.uid();
begin
  if me is null then raise exception 'not allowed'; end if;
  select id, channel into c, ch from chats where is_group and invite = tok;
  if c is null then raise exception 'no such link'; end if;
  if not exists (select 1 from chat_members where chat_id = c and user_id = me) then
    insert into chat_members (chat_id, user_id) values (c, me);
    if not ch then insert into messages (chat_id, sender_id, kind, body) values (c, me, 'system', 'joined'); end if;
  end if;
  return c;
end $$;

drop function public.my_chats();
create function public.my_chats() returns table (
  id uuid, is_group boolean, title text, avatar_url text, last_message_at timestamptz,
  peer_id uuid, peer_name text, peer_avatar text, peer_phone text, peer_seen timestamptz, peer_read_at timestamptz,
  last_body text, last_kind text, last_sender uuid, last_deleted boolean, unread bigint, muted boolean,
  pinned_at timestamptz, archived boolean, marked_unread boolean, favorite boolean, channel boolean, my_role text
)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.is_group, ch.title, ch.avatar_url, ch.last_message_at,
    peer.id, peer.name, peer.avatar_url, peer.phone, case when peer.show_seen then peer.last_seen end, pm.last_read_at,
    lm.body, lm.kind, lm.sender_id, lm.deleted,
    (select count(*) from messages x where x.chat_id = ch.id
       and x.created_at > greatest(me.last_read_at, rm.at, me.cleared_at)
       and x.sender_id is distinct from auth.uid() and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())),
    me.muted and (me.muted_until is null or me.muted_until > now()),
    me.pinned_at, me.archived, me.marked_unread, me.favorite, ch.channel, me.role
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

-- Translations, one per message and language, filled by the Edge Function `translate` (service role only).
create table public.translations (
  message_id uuid not null references public.messages(id) on delete cascade,
  lang text not null check (lang ~ '^[a-z]{2,3}$'),
  body text not null,
  src text,
  created_at timestamptz not null default now(),
  primary key (message_id, lang)
);
alter table public.translations enable row level security;
grant select, insert, update on public.translations to service_role;
grant select on public.messages, public.chat_members to service_role;
