-- Check-up: trigger functions are not for calling over the API; indexes for the new foreign keys.
revoke all on function public.set_expiry() from public, anon, authenticated;
revoke all on function public.keep_expiry() from public, anon, authenticated;
revoke all on function public.guard_message_update() from public, anon, authenticated;
create index once_views_user_idx on public.once_views (user_id);
create index poll_votes_user_idx on public.poll_votes (user_id);
create index read_marks_user_idx on public.read_marks (user_id);
create index status_views_viewer_idx on public.status_views (viewer_id);
