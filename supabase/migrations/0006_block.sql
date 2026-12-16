-- Blocking: in a one-to-one chat, nobody can send while either person has blocked the other. Groups are not affected.
create table public.blocks (
  blocker uuid references public.profiles on delete cascade default auth.uid(),
  blocked uuid references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
alter table public.blocks enable row level security;
create policy "see my blocks" on public.blocks for select to authenticated using (blocker = auth.uid());
create policy "block someone" on public.blocks for insert to authenticated with check (blocker = auth.uid());
create policy "unblock" on public.blocks for delete to authenticated using (blocker = auth.uid());
grant select, insert, delete on public.blocks to authenticated;

-- True when the caller may not send in this chat because of a block (either direction, one-to-one chats only).
create function public.blocked_in(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chats ch join chat_members o on o.chat_id = ch.id and o.user_id <> auth.uid()
    join blocks b on (b.blocker = auth.uid() and b.blocked = o.user_id) or (b.blocker = o.user_id and b.blocked = auth.uid())
    where ch.id = c and not ch.is_group
  )
$$;
revoke execute on function public.blocked_in from public, anon;
grant execute on function public.blocked_in to authenticated;

drop policy "members send messages" on public.messages;
create policy "members send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and kind <> 'system' and public.is_member(chat_id) and not public.blocked_in(chat_id));
