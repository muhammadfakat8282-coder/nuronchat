-- Group invite links: a random token on the group. Admins make, replace or turn it off; anyone signed in can join with it.
alter table public.chats add column invite text unique;

-- Admins: make (or with reset, replace) the link, or turn it off with off = true. Returns the token or null.
create function public.group_invite(c uuid, reset boolean default false, off boolean default false) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare tok text;
begin
  if not public.is_admin(c) or not exists (select 1 from chats where id = c and is_group) then raise exception 'not allowed'; end if;
  if off then update chats set invite = null where id = c; return null; end if;
  select invite into tok from chats where id = c;
  if tok is null or reset then
    tok := translate(encode(gen_random_bytes(12), 'base64'), '+/', '-_');
    update chats set invite = tok where id = c;
  end if;
  return tok;
end $$;

-- What a link leads to, shown before joining.
create function public.invite_info(tok text) returns table (id uuid, title text, avatar_url text, members bigint, joined boolean)
language sql stable security definer set search_path = public as $$
  select ch.id, ch.title, ch.avatar_url, (select count(*) from chat_members m where m.chat_id = ch.id),
    exists (select 1 from chat_members m where m.chat_id = ch.id and m.user_id = auth.uid())
  from chats ch where auth.uid() is not null and ch.is_group and ch.invite = tok
$$;

-- Join with a link. Returns the group's id (also when already a member).
create function public.join_invite(tok text) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid; me uuid := auth.uid();
begin
  if me is null then raise exception 'not allowed'; end if;
  select id into c from chats where is_group and invite = tok;
  if c is null then raise exception 'no such link'; end if;
  if not exists (select 1 from chat_members where chat_id = c and user_id = me) then
    insert into chat_members (chat_id, user_id) values (c, me);
    insert into messages (chat_id, sender_id, kind, body) values (c, me, 'system', 'joined');
  end if;
  return c;
end $$;

revoke execute on function public.group_invite, public.invite_info, public.join_invite from public, anon;
grant execute on function public.group_invite, public.invite_info, public.join_invite to authenticated;
