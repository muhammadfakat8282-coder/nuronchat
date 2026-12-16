-- Reactions: one emoji per person per message. Taking it back sets emoji to null (an UPDATE, which
-- realtime delivers with the chat filter; filtered DELETEs are not delivered).
create table public.reactions (
  message_id uuid references public.messages on delete cascade,
  user_id uuid references public.profiles on delete cascade,
  chat_id uuid not null references public.chats on delete cascade,
  emoji text check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👎')),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index reactions_chat on public.reactions (chat_id);
alter table public.reactions enable row level security;

create policy "members see reactions" on public.reactions for select to authenticated
  using (public.is_member(chat_id));
create policy "react in my chats" on public.reactions for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(chat_id)
    and exists (select 1 from public.messages m where m.id = message_id and m.chat_id = reactions.chat_id and m.kind <> 'system'));
create policy "change own reaction" on public.reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Only the emoji may change.
create function public.guard_reaction_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.message_id <> old.message_id or new.user_id <> old.user_id or new.chat_id <> old.chat_id then
    raise exception 'not allowed';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger reactions_guard before update on public.reactions
  for each row execute function public.guard_reaction_update();
revoke execute on function public.guard_reaction_update from public, anon, authenticated;

grant select, insert, update on public.reactions to authenticated;
alter publication supabase_realtime add table public.reactions;

-- Forwarding: the name of the original sender, shown above the copy.
alter table public.messages add column fwd text check (char_length(fwd) <= 64);

-- The forwarded label cannot be changed afterwards (same rules as before, plus fwd and duration).
create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id <> old.chat_id or new.sender_id is distinct from old.sender_id
     or new.created_at <> old.created_at or new.kind <> old.kind
     or new.fwd is distinct from old.fwd or new.duration is distinct from old.duration then
    raise exception 'not allowed';
  end if;
  if new.deleted then
    new.body := ''; new.media_path := null; new.media_name := null;
  elsif new.body <> old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;
