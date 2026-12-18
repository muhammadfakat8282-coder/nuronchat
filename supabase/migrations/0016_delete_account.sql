-- Delete my account: removes the login, profile, memberships, reactions, calls and push subscriptions.
-- Messages already sent stay in the chats with no sender (shown as "Deleted account"), like other messengers.
-- A group the person owned passes to its longest-standing admin, else its longest-standing member.

-- The message guard refused any change of sender_id, which also blocked ON DELETE SET NULL.
-- Allow exactly that case: sender becomes null because the profile is gone.
create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id
     or (new.sender_id is distinct from old.sender_id
         and not (new.sender_id is null and not exists (select 1 from profiles where id = old.sender_id)))
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration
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
    new.body := ''; new.media_path := null; new.media_name := null; new.thumb := null;
  elsif new.body <> old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  g record;
begin
  if me is null then raise exception 'not signed in'; end if;
  for g in select chat_id from chat_members where user_id = me and role = 'owner' loop
    update chat_members set role = 'owner'
    where chat_id = g.chat_id and user_id = (
      select user_id from chat_members
      where chat_id = g.chat_id and user_id <> me
      order by (role = 'admin') desc, joined_at
      limit 1);
  end loop;
  delete from auth.users where id = me;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
