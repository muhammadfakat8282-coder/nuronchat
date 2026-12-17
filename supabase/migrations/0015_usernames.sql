-- Usernames: people who sign in with email have no phone, so they are found by @username (or a link ?u=name).
alter table public.profiles add column username text unique
  check (username ~ '^[a-z][a-z0-9_]{3,31}$');

-- Find someone by phone digits or by @username (exact match only, never a list).
drop function public.find_user(text);
create function public.find_user(p text) returns table (id uuid, name text, avatar_url text, phone text, username text)
language sql stable security definer set search_path = public as $$
  select id, name, avatar_url, phone, username from profiles
  where auth.uid() is not null and id <> auth.uid()
    and case when p ~ '[A-Za-z_@]'
      then username = lower(ltrim(trim(p), '@'))
      else phone = regexp_replace(p, '[^0-9]', '', 'g') and phone <> '' end
$$;
revoke execute on function public.find_user from public, anon;
grant execute on function public.find_user to authenticated;
