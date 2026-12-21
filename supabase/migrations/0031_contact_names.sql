-- Contact names: the name I saved someone under (only I see it), like a phone's address book.
create table public.contact_names (
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  contact_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 64),
  updated_at timestamptz not null default now(),
  primary key (owner_id, contact_id)
);
create index contact_names_contact_idx on public.contact_names (contact_id);
alter table public.contact_names enable row level security;

create policy "see own contact names" on public.contact_names for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "add own contact names" on public.contact_names for insert to authenticated
  with check (owner_id = (select auth.uid()) and contact_id <> (select auth.uid()));
create policy "change own contact names" on public.contact_names for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()) and contact_id <> (select auth.uid()));
create policy "delete own contact names" on public.contact_names for delete to authenticated
  using (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.contact_names to authenticated;
