-- Scheduled messages: text I write now that the server sends later (pg_cron, every minute).
create table public.scheduled (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (length(body) between 1 and 4096),
  reply_to uuid references public.messages(id) on delete set null,
  send_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index scheduled_send_at_idx on public.scheduled (send_at);
create index scheduled_chat_idx on public.scheduled (chat_id);
create index scheduled_sender_idx on public.scheduled (sender_id);
create index scheduled_reply_idx on public.scheduled (reply_to);
alter table public.scheduled enable row level security;
alter table public.scheduled replica identity full;

create policy "see own scheduled" on public.scheduled for select to authenticated
  using (sender_id = (select auth.uid()));
create policy "schedule in my chats" on public.scheduled for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_member(chat_id)
    and send_at > now() and send_at < now() + interval '1 year');
create policy "change own scheduled" on public.scheduled for update to authenticated
  using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()) and send_at > now() and send_at < now() + interval '1 year');
create policy "delete own scheduled" on public.scheduled for delete to authenticated
  using (sender_id = (select auth.uid()));
grant select, insert, update, delete on public.scheduled to authenticated;

-- A scheduled message may not move to another chat or sender.
create function public.guard_scheduled_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id or new.sender_id <> old.sender_id then raise exception 'not allowed'; end if;
  return new;
end $$;
revoke all on function public.guard_scheduled_update() from public, anon, authenticated;
create trigger scheduled_guard before update on public.scheduled for each row execute function public.guard_scheduled_update();

-- At most 100 waiting messages per person (a policy cannot count its own table: recursion).
create function public.limit_scheduled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from scheduled where sender_id = new.sender_id) >= 100 then raise exception 'too many scheduled messages'; end if;
  return new;
end $$;
revoke all on function public.limit_scheduled() from public, anon, authenticated;
create trigger scheduled_limit before insert on public.scheduled for each row execute function public.limit_scheduled();

alter publication supabase_realtime add table public.scheduled;

-- Sends what is due, as normal messages (still a member, not blocked in a one-to-one chat).
create function public.send_scheduled() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with due as (
    delete from scheduled where send_at <= now() returning chat_id, sender_id, body, reply_to
  ), sent as (
    insert into messages (id, chat_id, sender_id, kind, body, reply_to)
    select gen_random_uuid(), d.chat_id, d.sender_id, 'text', d.body, d.reply_to from due d
    where exists (select 1 from chat_members m where m.chat_id = d.chat_id and m.user_id = d.sender_id)
      and not exists (
        select 1 from chats ch join chat_members o on o.chat_id = ch.id and o.user_id <> d.sender_id
        join blocks b on (b.blocker = d.sender_id and b.blocked = o.user_id) or (b.blocker = o.user_id and b.blocked = d.sender_id)
        where ch.id = d.chat_id and not ch.is_group)
    returning 1
  )
  select count(*) into n from sent;
  return n;
end $$;
revoke all on function public.send_scheduled() from public, anon, authenticated;

select cron.schedule('nuronchat-scheduled', '* * * * *', 'select public.send_scheduled()');
