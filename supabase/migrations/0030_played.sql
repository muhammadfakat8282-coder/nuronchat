-- Voice notes and round videos: played_at is set when someone other than the sender plays it (WhatsApp's blue mic).
alter table public.messages add column if not exists played_at timestamptz;

create or replace function public.guard_message_update()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  -- mark_played() changes played_at only; nobody may change it directly.
  if new.played_at is distinct from old.played_at then
    if current_setting('nuronchat.played', true) is distinct from '1' then
      raise exception 'not allowed';
    end if;
    return new;
  end if;
  if new.chat_id <> old.chat_id
     or (new.sender_id is distinct from old.sender_id
         and not (new.sender_id is null and not exists (select 1 from profiles where id = old.sender_id)))
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration
     or new.view_once <> old.view_once or new.round <> old.round
     or (new.poll is distinct from old.poll and not new.deleted)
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
end $function$;

-- The listener (a member who is not the sender) marks a voice note / round video as played, once.
create or replace function public.mark_played(m uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform set_config('nuronchat.played', '1', true);
  update messages x set played_at = now()
   where x.id = m and x.played_at is null and not x.deleted
     and (x.kind = 'voice' or (x.kind = 'video' and x.round))
     and x.sender_id is distinct from (select auth.uid())
     and exists (select 1 from chat_members cm where cm.chat_id = x.chat_id and cm.user_id = (select auth.uid()))
     -- Read receipts off (privacy) hides 'played' too in one-to-one chats, like WhatsApp.
     and (exists (select 1 from chats c where c.id = x.chat_id and c.is_group)
          or coalesce((select p.read_receipts from profiles p where p.id = (select auth.uid())), true));
  perform set_config('nuronchat.played', '', true);
end $function$;
revoke all on function public.mark_played(uuid) from public, anon;
grant execute on function public.mark_played(uuid) to authenticated;
