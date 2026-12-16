-- Functions are executable by PUBLIC by default; only signed-in users should call them.
revoke execute on function public.find_user, public.open_direct, public.create_group,
  public.add_members, public.my_chats, public.is_member, public.is_admin, public.shares_chat
  from public, anon;
grant execute on function public.is_member, public.is_admin, public.shares_chat to authenticated;

-- Avatar upload uses upsert, which needs to see the existing object (own folder only).
create policy "read own avatar" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Trigger functions are not meant to be called through the API (triggers still run).
revoke execute on function public.bump_chat, public.handle_new_user, public.guard_message_update,
  public.guard_member_update, public.guard_profile_update from public, anon, authenticated;
alter function public.guard_message_update() set search_path = public;
alter function public.guard_member_update() set search_path = public;
alter function public.guard_profile_update() set search_path = public;
