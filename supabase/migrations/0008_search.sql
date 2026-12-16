-- Search inside messages: my chats only, newest first, ignoring deleted and cleared messages.
create extension if not exists pg_trgm with schema extensions;
create index messages_body_trgm on public.messages using gin (body extensions.gin_trgm_ops);

create function public.search_messages(q text, c uuid default null)
returns table (id uuid, chat_id uuid, sender_id uuid, kind text, body text, media_name text, created_at timestamptz)
language sql stable security definer set search_path = public, extensions as $$
  with p as (select '%' || replace(replace(replace(trim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat)
  select m.id, m.chat_id, m.sender_id, m.kind, m.body, m.media_name, m.created_at
  from p, messages m
  join chat_members me on me.chat_id = m.chat_id and me.user_id = auth.uid()
  where char_length(trim(q)) >= 2 and (c is null or m.chat_id = c)
    and not m.deleted and m.kind <> 'system'
    and (me.cleared_at is null or m.created_at > me.cleared_at)
    and (m.body ilike p.pat or (m.kind = 'file' and m.media_name ilike p.pat))
  order by m.created_at desc
  limit 60
$$;
revoke execute on function public.search_messages from public, anon;
grant execute on function public.search_messages to authenticated;
