-- Push notifications: a new message calls the `push` Edge Function, which sends Web Push to the other members.
create extension if not exists pg_net;

-- Server-only keys: the VAPID pair (made by the function on first use) and the secret the trigger sends.
-- No grants: only the service role (the Edge Function) and security-definer functions can read it.
create table public.app_keys (
  id int primary key check (id = 1),
  pub text,
  priv jsonb,
  hook text not null default encode(extensions.gen_random_bytes(24), 'hex')
);
alter table public.app_keys enable row level security;
insert into public.app_keys (id) values (1);

-- One row per device (browser) that turned notifications on.
create table public.push_subs (
  endpoint text primary key,
  user_id uuid not null references public.profiles on delete cascade,
  sub jsonb not null,
  lang text,
  created_at timestamptz not null default now()
);
create index push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security;

-- Save this device for the signed-in user (a device moves to whoever signed in on it last).
create function public.save_push(s jsonb, l text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or left(s->>'endpoint', 8) <> 'https://' or s->'keys'->>'p256dh' is null or s->'keys'->>'auth' is null then
    raise exception 'bad request';
  end if;
  insert into push_subs (endpoint, user_id, sub, lang)
  values (s->>'endpoint', auth.uid(),
    jsonb_build_object('endpoint', s->>'endpoint', 'keys', jsonb_build_object('p256dh', s->'keys'->>'p256dh', 'auth', s->'keys'->>'auth')),
    left(l, 8))
  on conflict (endpoint) do update set user_id = excluded.user_id, sub = excluded.sub, lang = excluded.lang;
end $$;

create function public.drop_push(e text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = e and user_id = auth.uid()
$$;

revoke execute on function public.save_push, public.drop_push from public, anon;
grant execute on function public.save_push, public.drop_push to authenticated;

-- A new message (not a system line) asks the function to notify.
create function public.notify_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'system' then
    perform net.http_post(
      url := 'https://yjfopmkoohlrkcendihz.supabase.co/functions/v1/push',
      body := jsonb_build_object('action', 'send', 'id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', (select hook from app_keys where id = 1))
    );
  end if;
  return new;
end $$;
revoke execute on function public.notify_push from public, anon, authenticated;

create trigger messages_push after insert on public.messages
  for each row execute function public.notify_push();

-- The Edge Function uses the service role, which new projects also grant nothing to.
grant usage on schema public to service_role;
grant select, update on public.app_keys to service_role;
grant select, delete on public.push_subs to service_role;
grant select on public.messages, public.chats, public.profiles, public.chat_members to service_role;
