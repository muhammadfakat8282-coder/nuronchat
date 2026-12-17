-- Voice and video calls (one-to-one, WebRTC). A row per call rings the other person (realtime + push);
-- the two phones then exchange connection details on a private broadcast channel "call:<id>".
create table public.calls (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats on delete cascade,
  caller uuid not null default auth.uid() references public.profiles on delete cascade,
  callee uuid not null references public.profiles on delete cascade,
  video boolean not null default false,
  state text not null default 'ringing' check (state in ('ringing', 'accepted', 'declined', 'busy', 'missed', 'ended', 'failed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  check (caller <> callee)
);
create index calls_callee on public.calls (callee, created_at desc);
create index calls_caller on public.calls (caller, created_at desc);
alter table public.calls enable row level security;

create policy "see my calls" on public.calls for select to authenticated using (auth.uid() in (caller, callee));
-- Only in a one-to-one chat with that person, and not while either has blocked the other.
create policy "call a chat partner" on public.calls for insert to authenticated with check (
  caller = auth.uid() and state = 'ringing'
  and exists (select 1 from public.chats ch where ch.id = chat_id and not ch.is_group)
  and public.is_member(chat_id)
  and exists (select 1 from public.chat_members m where m.chat_id = calls.chat_id and m.user_id = callee)
  and not public.blocked_in(chat_id)
);
create policy "update my calls" on public.calls for update to authenticated
  using (auth.uid() in (caller, callee)) with check (auth.uid() in (caller, callee));

-- Only the state and its times may change.
create function public.guard_call_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id or new.caller <> old.caller or new.callee <> old.callee
     or new.video <> old.video or new.created_at <> old.created_at then
    raise exception 'not allowed';
  end if;
  if new.state = 'accepted' and old.state = 'ringing' then new.answered_at := now(); end if;
  if new.state in ('declined', 'busy', 'missed', 'ended', 'failed') and old.ended_at is null then new.ended_at := now(); end if;
  return new;
end $$;
create trigger calls_guard before update on public.calls for each row execute function public.guard_call_update();
revoke execute on function public.guard_call_update from public, anon, authenticated;

grant select, insert, update on public.calls to authenticated;
grant select on public.calls to service_role;
alter publication supabase_realtime add table public.calls;

-- The private signalling channel "call:<id>" is open to the call's two people only.
create policy "call peers receive" on realtime.messages for select to authenticated using (
  realtime.messages.extension = 'broadcast'
  and exists (select 1 from public.calls c where 'call:' || c.id::text = (select realtime.topic()) and auth.uid() in (c.caller, c.callee))
);
create policy "call peers send" on realtime.messages for insert to authenticated with check (
  realtime.messages.extension = 'broadcast'
  and exists (select 1 from public.calls c where 'call:' || c.id::text = (select realtime.topic()) and auth.uid() in (c.caller, c.callee))
);

-- A finished call leaves a line in the chat: kind 'call', body = outcome ('ended', 'missed', 'declined', ...),
-- duration = seconds talked, thumb unused. 'video' calls say so in media_name.
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text', 'image', 'file', 'voice', 'video', 'call', 'system'));
alter table public.messages drop constraint messages_duration_check;
alter table public.messages add constraint messages_duration_check check (duration is null or (duration >= 0 and duration <= 86400));

-- Ring the other phone with a push notification as well (the app may be closed).
create function public.notify_call() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://yjfopmkoohlrkcendihz.supabase.co/functions/v1/push',
    body := jsonb_build_object('action', 'call', 'id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select hook from app_keys where id = 1))
  );
  return new;
end $$;
revoke execute on function public.notify_call from public, anon, authenticated;
create trigger calls_push after insert on public.calls for each row execute function public.notify_call();
