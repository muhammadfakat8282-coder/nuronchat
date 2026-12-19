-- Statuses (stories for 24 hours), polls, view-once photos and videos, profile photo privacy.

-- ---------- Profile photo privacy ----------
-- 'contacts' = only people I share a chat with (strangers searching see no photo);
-- 'nobody' = the app keeps avatar_url empty and the photo address in my_avatar, which only I can read.
alter table public.profiles add column photo_vis text not null default 'all' check (photo_vis in ('all', 'contacts', 'nobody'));
create table public.my_avatar (
  user_id uuid primary key default auth.uid() references public.profiles on delete cascade,
  url text not null check (char_length(url) < 1000)
);
alter table public.my_avatar enable row level security;
create policy "own avatar" on public.my_avatar for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.my_avatar to authenticated;

create or replace function public.find_user(p text)
returns table (id uuid, name text, avatar_url text, phone text, username text)
language sql stable security definer set search_path = public as $$
  select id, name, case when photo_vis = 'all' or public.shares_chat(id) then avatar_url end, phone, username from profiles
  where auth.uid() is not null and id <> auth.uid()
    and case when p ~ '[A-Za-z_@]'
      then username = lower(ltrim(trim(p), '@'))
      else phone = regexp_replace(p, '[^0-9]', '', 'g') and phone <> '' end
$$;

create policy "delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------- Polls ----------
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check
  check (kind in ('text', 'image', 'file', 'voice', 'video', 'call', 'system', 'location', 'poll'));
-- { "options": ["...", ...], "multi": bool }
alter table public.messages add column poll jsonb check (poll is null or (jsonb_typeof(poll -> 'options') = 'array'
  and jsonb_array_length(poll -> 'options') between 2 and 12 and pg_column_size(poll) < 3000));

create table public.poll_votes (
  message_id uuid not null references public.messages on delete cascade,
  chat_id uuid not null references public.chats on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  option int not null check (option >= 0),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, option)
);
create index poll_votes_chat_idx on public.poll_votes (chat_id);
alter table public.poll_votes enable row level security;
alter table public.poll_votes replica identity full;
create policy "members see votes" on public.poll_votes for select to authenticated using (public.is_member(chat_id));
create policy "vote in my chats" on public.poll_votes for insert to authenticated with check (
  user_id = (select auth.uid()) and public.is_member(chat_id)
  and exists (select 1 from public.messages m where m.id = message_id and m.chat_id = poll_votes.chat_id and m.kind = 'poll'
    and not m.deleted and option < jsonb_array_length(m.poll -> 'options')));
create policy "take back my vote" on public.poll_votes for delete to authenticated using (user_id = (select auth.uid()));
grant select, insert, delete on public.poll_votes to authenticated;
alter publication supabase_realtime add table public.poll_votes;

-- ---------- View once ----------
-- The file lives in the private bucket 'once', which nobody can read directly: the `once` function checks
-- that the reader is a member who has not opened it yet, notes the view and hands out a one-minute link.
alter table public.messages add column view_once boolean not null default false;
create table public.once_views (
  message_id uuid not null references public.messages on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.once_views enable row level security;
create policy "see opened" on public.once_views for select to authenticated using (
  user_id = (select auth.uid()) or exists (select 1 from public.messages m where m.id = message_id and m.sender_id = (select auth.uid())));
grant select on public.once_views to authenticated;
grant select, insert on public.once_views to service_role;
alter table public.once_views replica identity full;
alter publication supabase_realtime add table public.once_views;

insert into storage.buckets (id, name, public, file_size_limit) values ('once', 'once', false, 52428800);
create policy "members upload once" on storage.objects for insert to authenticated
  with check (bucket_id = 'once' and public.is_member(((storage.foldername(name))[1])::uuid));

-- ---------- Statuses ----------
create table public.statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  kind text not null check (kind in ('text', 'image', 'video')),
  body text not null default '' check (char_length(body) <= 700),
  bg text check (bg ~ '^#[0-9a-fA-F]{6}$'),
  media_path text,
  duration real check (duration is null or duration between 0 and 60),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index statuses_user_idx on public.statuses (user_id, created_at);
create index statuses_expires_idx on public.statuses (expires_at);
alter table public.statuses enable row level security;
-- Seen by me and by people I share a chat with (who did not block me / whom I did not block).
create policy "see statuses" on public.statuses for select to authenticated using (
  user_id = (select auth.uid()) or (expires_at > now() and public.shares_chat(user_id)
    and not exists (select 1 from public.blocks b where (b.blocker = statuses.user_id and b.blocked = (select auth.uid()))
      or (b.blocker = (select auth.uid()) and b.blocked = statuses.user_id))));
create policy "post status" on public.statuses for insert to authenticated with check (
  user_id = (select auth.uid()) and (kind = 'text' or media_path like (select auth.uid())::text || '/%'));
create policy "delete status" on public.statuses for delete to authenticated using (user_id = (select auth.uid()));
grant select, insert, delete on public.statuses to authenticated;
grant select, delete on public.statuses to service_role;
alter publication supabase_realtime add table public.statuses;

create table public.status_views (
  status_id uuid not null references public.statuses on delete cascade,
  viewer_id uuid not null default auth.uid() references public.profiles on delete cascade,
  at timestamptz not null default now(),
  primary key (status_id, viewer_id)
);
alter table public.status_views enable row level security;
create policy "note my view" on public.status_views for insert to authenticated with check (
  viewer_id = (select auth.uid()) and exists (select 1 from public.statuses s where s.id = status_id and s.user_id <> (select auth.uid())));
create policy "see views" on public.status_views for select to authenticated using (
  viewer_id = (select auth.uid()) or exists (select 1 from public.statuses s where s.id = status_id and s.user_id = (select auth.uid())));
grant select, insert on public.status_views to authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('status', 'status', false, 52428800);
create policy "upload own status" on storage.objects for insert to authenticated
  with check (bucket_id = 'status' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "read statuses" on storage.objects for select to authenticated
  using (bucket_id = 'status' and ((storage.foldername(name))[1] = (select auth.uid())::text
    or public.shares_chat(((storage.foldername(name))[1])::uuid)));
create policy "delete own status file" on storage.objects for delete to authenticated
  using (bucket_id = 'status' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- The 5-minute sweep also removes expired statuses and view-once files older than 14 days.
select cron.unschedule('nuronchat-sweep');
select cron.schedule('nuronchat-sweep', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://yjfopmkoohlrkcendihz.supabase.co/functions/v1/push',
    body := '{"action":"sweep"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select hook from public.app_keys where id = 1)))
  where exists (select 1 from public.messages where expires_at < now())
     or exists (select 1 from public.statuses where expires_at < now())
     or exists (select 1 from public.messages where view_once and media_path is not null and created_at < now() - interval '14 days')
$cron$);
grant update on public.messages to service_role;
