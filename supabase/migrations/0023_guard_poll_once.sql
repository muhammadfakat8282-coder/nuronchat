-- A sent poll's options and a photo's view-once flag cannot be changed afterwards;
-- the sender may delete the file of their own view-once photo (when they delete the message).
create or replace function public.guard_message_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id
     or (new.sender_id is distinct from old.sender_id
         and not (new.sender_id is null and not exists (select 1 from profiles where id = old.sender_id)))
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration
     or new.view_once <> old.view_once or (new.poll is distinct from old.poll and not new.deleted)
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
    new.body := ''; new.media_path := null; new.media_name := null; new.thumb := null; new.poll := null;
  elsif new.body <> old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;

create policy "delete own once file" on storage.objects for delete to authenticated
  using (bucket_id = 'once' and owner_id = (select auth.uid())::text);
