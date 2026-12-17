-- Pinned message: one per chat. In one-to-one chats both people may pin; in groups only admins.
alter table public.chats add column pinned uuid references public.messages on delete set null;

create function public.pin_message(c uuid, m uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(c) or ((select is_group from chats where id = c) and not public.is_admin(c)) then
    raise exception 'not allowed';
  end if;
  if m is not null and not exists (select 1 from messages where id = m and chat_id = c and not deleted and kind <> 'system') then
    raise exception 'bad request';
  end if;
  update chats set pinned = m where id = c;
  if m is not null then
    insert into messages (chat_id, sender_id, kind, body) values (c, auth.uid(), 'system', 'pinned');
  end if;
end $$;

-- Group roles: the owner makes members admins or takes it back. The owner's own role cannot change here.
create function public.set_role(c uuid, u uuid, r text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if r not in ('admin', 'member')
     or not exists (select 1 from chat_members where chat_id = c and user_id = auth.uid() and role = 'owner')
     or not exists (select 1 from chat_members where chat_id = c and user_id = u and role <> 'owner') then
    raise exception 'not allowed';
  end if;
  update chat_members set role = r where chat_id = c and user_id = u;
end $$;

revoke execute on function public.pin_message, public.set_role from public, anon;
grant execute on function public.pin_message, public.set_role to authenticated;

-- Members still may only move their own read marker, mute and cleared_at; trusted functions (set_role) may change roles.
create or replace function public.guard_member_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and (new.chat_id <> old.chat_id or new.user_id <> old.user_id
     or new.role <> old.role or new.joined_at <> old.joined_at) then
    raise exception 'not allowed';
  end if;
  return new;
end $$;
