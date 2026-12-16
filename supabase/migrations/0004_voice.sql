-- Voice messages: a new kind and the recording's length in seconds.
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text', 'image', 'file', 'voice', 'system'));
alter table public.messages add column duration real check (duration is null or (duration > 0 and duration <= 600));
