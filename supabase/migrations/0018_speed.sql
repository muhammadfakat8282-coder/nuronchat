-- Speed for many users (database advisor): auth.uid() in policies is read once per query, not per row,
-- and foreign keys used in joins and cascades get indexes. Same rules as before.

alter policy "block someone" on public.blocks with check (blocker = (select auth.uid()));
alter policy "unblock" on public.blocks using (blocker = (select auth.uid()));
alter policy "see my blocks" on public.blocks using (blocker = (select auth.uid()));

alter policy "call a chat partner" on public.calls with check (
  caller = (select auth.uid()) and state = 'ringing'
  and exists (select 1 from public.chats ch where ch.id = calls.chat_id and not ch.is_group)
  and public.is_member(chat_id)
  and exists (select 1 from public.chat_members m where m.chat_id = calls.chat_id and m.user_id = calls.callee)
  and not public.blocked_in(chat_id));
alter policy "see my calls" on public.calls using ((select auth.uid()) in (caller, callee));
alter policy "update my calls" on public.calls using ((select auth.uid()) in (caller, callee)) with check ((select auth.uid()) in (caller, callee));

alter policy "leave or remove" on public.chat_members using (user_id = (select auth.uid()) or public.is_admin(chat_id));
alter policy "update own membership" on public.chat_members using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter policy "members start group calls" on public.gcalls with check (
  started_by = (select auth.uid()) and ended_at is null and public.is_member(chat_id)
  and exists (select 1 from public.chats ch where ch.id = gcalls.chat_id and ch.is_group));

alter policy "edit own messages" on public.messages using (sender_id = (select auth.uid())) with check (sender_id = (select auth.uid()));
alter policy "members send messages" on public.messages with check (
  sender_id = (select auth.uid()) and kind <> 'system' and public.is_member(chat_id) and not public.blocked_in(chat_id));

alter policy "see self and chat partners" on public.profiles using (id = (select auth.uid()) or public.shares_chat(id));
alter policy "edit own profile" on public.profiles using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter policy "change own reaction" on public.reactions using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "react in my chats" on public.reactions with check (
  user_id = (select auth.uid()) and public.is_member(chat_id)
  and exists (select 1 from public.messages m where m.id = reactions.message_id and m.chat_id = reactions.chat_id and m.kind <> 'system'));

alter policy "call peers receive" on realtime.messages using (
  extension = 'broadcast' and exists (select 1 from public.calls c
    where 'call:' || c.id::text = (select realtime.topic()) and (select auth.uid()) in (c.caller, c.callee)));
alter policy "call peers send" on realtime.messages with check (
  extension = 'broadcast' and exists (select 1 from public.calls c
    where 'call:' || c.id::text = (select realtime.topic()) and (select auth.uid()) in (c.caller, c.callee)));

create index if not exists blocks_blocked_idx on public.blocks (blocked);
create index if not exists calls_chat_idx on public.calls (chat_id);
create index if not exists chats_created_by_idx on public.chats (created_by);
create index if not exists chats_pinned_idx on public.chats (pinned);
create index if not exists gcalls_started_by_idx on public.gcalls (started_by);
create index if not exists messages_reply_to_idx on public.messages (reply_to);
create index if not exists messages_sender_idx on public.messages (sender_id);
create index if not exists reactions_user_idx on public.reactions (user_id);
