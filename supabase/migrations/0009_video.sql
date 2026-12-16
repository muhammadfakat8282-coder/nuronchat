-- Video messages: a new kind, a preview picture (thumb, a path in the media bucket) and the length (duration).
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text', 'image', 'file', 'voice', 'video', 'system'));
alter table public.messages add column thumb text;
-- Videos are bigger than photos: 50 MB (the free plan's largest upload).
update storage.buckets set file_size_limit = 52428800 where id = 'media';

create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id or new.sender_id is distinct from old.sender_id
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration
     or (new.thumb is distinct from old.thumb and not new.deleted) then
    raise exception 'not allowed';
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
