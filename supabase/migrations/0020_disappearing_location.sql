-- Disappearing messages: a chat's ttl (1 day, 7 days or 90 days) gives each new message an expires_at.
-- Expired messages are hidden at once and removed (with their files) every 5 minutes by the push
-- function's 'sweep' action, started by pg_cron. Also: location messages (kind 'location', body "lat,lng").

alter table public.chats add column ttl int check (ttl in (86400, 604800, 7776000));
alter table public.messages add column expires_at timestamptz;
create index messages_expires_idx on public.messages (expires_at) where expires_at is not null;
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check
  check (kind in ('text', 'image', 'file', 'voice', 'video', 'call', 'system', 'location'));

create function public.set_expiry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.expires_at := null;
  if new.kind <> 'system' then
    select now() + make_interval(secs => ttl) into new.expires_at from chats where id = new.chat_id and ttl is not null;
  end if;
  return new;
end $$;
create trigger messages_expiry before insert on public.messages for each row execute function public.set_expiry();

-- Nobody moves an expiry afterwards.
create function public.keep_expiry() returns trigger
language plpgsql set search_path = public as $$
begin new.expires_at := old.expires_at; return new; end $$;
create trigger messages_keep_expiry before update on public.messages for each row execute function public.keep_expiry();

alter policy "members read messages" on public.messages
  using (public.is_member(chat_id) and (expires_at is null or expires_at > now()));

-- Turn disappearing messages on or off: both people in a direct chat, admins in a group. Leaves a line in the chat.
create function public.set_ttl(c uuid, s int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(c) or ((select is_group from chats where id = c) and not public.is_admin(c)) then
    raise exception 'not allowed';
  end if;
  if s is not null and s not in (86400, 604800, 7776000) then raise exception 'bad request'; end if;
  update chats set ttl = s where id = c;
  insert into messages (chat_id, sender_id, kind, body) values (c, auth.uid(), 'system', 'ttl:' || coalesce(s, 0));
end $$;
revoke execute on function public.set_ttl from public, anon;
grant execute on function public.set_ttl to authenticated;

-- The chat list and search skip expired messages too.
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
       and x.sender_id is distinct from auth.uid() and x.kind <> 'system' and (x.expires_at is null or x.expires_at > now())),
    me.muted and (me.muted_until is null or me.muted_until > now())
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
      and (m.expires_at is null or m.expires_at > now())
    order by created_at desc limit 1
  ) lm on true
  where me.user_id = auth.uid() and (me.cleared_at is null or ch.last_message_at > me.cleared_at)
  order by ch.last_message_at desc
$$;

create or replace function public.search_messages(q text, c uuid default null)
returns table (id uuid, chat_id uuid, sender_id uuid, kind text, body text, media_name text, created_at timestamptz)
language sql stable security definer set search_path = public, extensions as $$
  with p as (select '%' || replace(replace(replace(trim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat)
  select m.id, m.chat_id, m.sender_id, m.kind, m.body, m.media_name, m.created_at
  from p, messages m
  join chat_members me on me.chat_id = m.chat_id and me.user_id = auth.uid()
  where char_length(trim(q)) >= 2 and (c is null or m.chat_id = c)
    and not m.deleted and m.kind not in ('system', 'location')
    and (m.expires_at is null or m.expires_at > now())
    and (me.cleared_at is null or m.created_at > me.cleared_at)
    and (m.body ilike p.pat or (m.kind = 'file' and m.media_name ilike p.pat))
  order by m.created_at desc
  limit 60
$$;

-- The sweep: the function deletes expired rows and their files.
grant delete on public.messages to service_role;
create extension if not exists pg_cron;
select cron.schedule('nuronchat-sweep', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://yjfopmkoohlrkcendihz.supabase.co/functions/v1/push',
    body := '{"action":"sweep"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select hook from public.app_keys where id = 1)))
  where exists (select 1 from public.messages where expires_at < now())
$cron$);
