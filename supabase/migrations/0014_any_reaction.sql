-- Any emoji as a reaction (picked from the full emoji list), not only the eight quick ones.
alter table public.reactions drop constraint if exists reactions_emoji_check;
alter table public.reactions add constraint reactions_emoji_check check (emoji is null or (char_length(emoji) between 1 and 16 and emoji !~ '[[:alnum:][:space:]<>]'));
