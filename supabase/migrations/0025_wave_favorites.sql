-- Voice waveform and favorite chats.

-- messages.wave: the loudness of a voice note in up to 64 steps, one letter each (a = quiet .. z = loud).
alter table public.messages add column if not exists wave text
  check (wave is null or wave ~ '^[a-z]{1,64}$');

-- chat_members.favorite: my own flag, like pinned_at / archived.
alter table public.chat_members add column if not exists favorite boolean not null default false;

-- The waveform is fixed once sent (gone when the message is deleted).
create or replace function public.guard_message_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id
     or (new.sender_id is distinct from old.sender_id
         and not (new.sender_id is null and not exists (select 1 from profiles where id = old.sender_id)))
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration
     or new.view_once <> old.view_once or (new.poll is distinct from old.poll and not new.deleted)
     or (new.wave is distinct from old.wave and not new.deleted)
     or (new.thumb is distinct from old.thumb and not new.deleted) then
    raise exception 'not allowed';
  end if;
  if new.sender_id is null and old.sender_id is not null then
    return new;
  end if;
  if old.sender_id is distinct from auth.uid() and auth.uid() is not null and not new.deleted then
    raise exception 'not allowed';
  end if;
  if new.deleted then
    new.body := ''; new.media_path := null; new.media_name := null; new.thumb := null; new.poll := null; new.wave := null;
  elsif new.body <> old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;
revoke all on function public.guard_message_update() from public, anon, authenticated;

drop function public.my_chats();
create function public.my_chats() returns table (
  id uuid, is_group boolean, title text, avatar_url text, last_message_at timestamptz,
  peer_id uuid, peer_name text, peer_avatar text, peer_phone text, peer_seen timestamptz, peer_read_at timestamptz,
  last_body text, last_kind text, last_sender uuid, last_deleted boolean, unread bigint, muted boolean,
  pinned_at timestamptz, archived boolean, marked_unread boolean, favorite boolean
)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.is_group, ch.title, ch.avatar_url, ch.last_message_at,
    peer.id, peer.name, peer.avatar_url, peer.phone, case when peer.show_seen then peer.last_seen end, pm.last_read_at,
    lm.body, lm.kind, lm.sender_id, lm.deleted,
    (select count(*) from messages x where x.chat_id = ch.id
       and x.created_at > greatest(me.last_read_at, rm.at, me.cleared_at)
       and x.sender_id is distinct from auth.uid() and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())),
    me.muted and (me.muted_until is null or me.muted_until > now()),
    me.pinned_at, me.archived, me.marked_unread, me.favorite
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
