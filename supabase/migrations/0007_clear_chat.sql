-- Deleting a chat hides it for me: messages up to cleared_at are no longer shown, and the chat leaves my list
-- until a new message arrives. Members may move their own cleared_at (guard_member_update allows it).
alter table public.chat_members add column cleared_at timestamptz;

create or replace function public.my_chats() returns table (
  id uuid, is_group boolean, title text, avatar_url text, last_message_at timestamptz,
  peer_id uuid, peer_name text, peer_avatar text, peer_phone text, peer_seen timestamptz, peer_read_at timestamptz,
  last_body text, last_kind text, last_sender uuid, last_deleted boolean, unread bigint, muted boolean
)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.is_group, ch.title, ch.avatar_url, ch.last_message_at,
    peer.id, peer.name, peer.avatar_url, peer.phone, peer.last_seen, pm.last_read_at,
    lm.body, lm.kind, lm.sender_id, lm.deleted,
    (select count(*) from messages x where x.chat_id = ch.id and x.created_at > greatest(me.last_read_at, me.cleared_at)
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
    select body, kind, sender_id, deleted from messages m
    where m.chat_id = ch.id and (me.cleared_at is null or m.created_at > me.cleared_at)
    order by created_at desc limit 1
  ) lm on true
  where me.user_id = auth.uid() and (me.cleared_at is null or ch.last_message_at > me.cleared_at)
  order by ch.last_message_at desc
$$;

-- Group admins may delete anyone's message in their group (only delete: the guard below refuses other changes).
create policy "admins delete in groups" on public.messages for update to authenticated
  using (public.is_admin(chat_id) and exists (select 1 from public.chats c where c.id = chat_id and c.is_group))
  with check (public.is_admin(chat_id));

create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id or new.sender_id is distinct from old.sender_id
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration then
    raise exception 'not allowed';
  end if;
  -- Someone else's message (a group admin): it can only be deleted.
  if old.sender_id is distinct from auth.uid() and auth.uid() is not null and not new.deleted then
    raise exception 'not allowed';
  end if;
  if new.deleted then
    new.body := ''; new.media_path := null; new.media_name := null;
  elsif new.body <> old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;
