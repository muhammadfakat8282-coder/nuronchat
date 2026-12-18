-- Group calls (voice or video, up to 6 people, every phone connected to every other: WebRTC mesh).
-- A row per call; members of the group see it (realtime) and get a push. Who is in the call is kept with
-- realtime presence on the private broadcast channel "gcall:<id>", which also carries the connection details.
create table public.gcalls (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats on delete cascade,
  started_by uuid default auth.uid() references public.profiles on delete set null,
  video boolean not null default false,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index gcalls_chat on public.gcalls (chat_id, created_at desc);
alter table public.gcalls enable row level security;

create policy "members see group calls" on public.gcalls for select to authenticated using (public.is_member(chat_id));
create policy "members start group calls" on public.gcalls for insert to authenticated with check (
  started_by = auth.uid() and ended_at is null and public.is_member(chat_id)
  and exists (select 1 from public.chats ch where ch.id = chat_id and ch.is_group)
);
create policy "members end group calls" on public.gcalls for update to authenticated
  using (public.is_member(chat_id)) with check (public.is_member(chat_id));

-- Only ended_at may change, and only from empty to now.
create function public.guard_gcall_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id or new.started_by is distinct from old.started_by
     or new.video <> old.video or new.created_at <> old.created_at then
    raise exception 'not allowed';
  end if;
  if old.ended_at is not null then new.ended_at := old.ended_at;
  elsif new.ended_at is not null then new.ended_at := now(); end if;
  return new;
end $$;
create trigger gcalls_guard before update on public.gcalls for each row execute function public.guard_gcall_update();
revoke execute on function public.guard_gcall_update from public, anon, authenticated;

grant select, insert, update on public.gcalls to authenticated;
grant select on public.gcalls to service_role;
alter publication supabase_realtime add table public.gcalls;

-- The channel "gcall:<id>" is open to members of that group.
create policy "group call members receive" on realtime.messages for select to authenticated using (
  realtime.messages.extension in ('broadcast', 'presence')
  and exists (select 1 from public.gcalls g where 'gcall:' || g.id::text = (select realtime.topic()) and public.is_member(g.chat_id))
);
create policy "group call members send" on realtime.messages for insert to authenticated with check (
  realtime.messages.extension in ('broadcast', 'presence')
  and exists (select 1 from public.gcalls g where 'gcall:' || g.id::text = (select realtime.topic()) and public.is_member(g.chat_id))
);

-- Ring the other members with a push as well.
create function public.notify_gcall() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://yjfopmkoohlrkcendihz.supabase.co/functions/v1/push',
    body := jsonb_build_object('action', 'gcall', 'id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select hook from app_keys where id = 1))
  );
  return new;
end $$;
revoke execute on function public.notify_gcall from public, anon, authenticated;
create trigger gcalls_push after insert on public.gcalls for each row execute function public.notify_gcall();
