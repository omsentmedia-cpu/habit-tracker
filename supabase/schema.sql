-- Run once in the Supabase SQL editor. Safe to run again.
create table if not exists public.items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 200000),
  primary key (user_id, id)
);

-- Each person can only see and change their own rows.
alter table public.items enable row level security;
revoke all on public.items from anon, authenticated;
grant select, insert, update, delete on public.items to authenticated;

drop policy if exists "own items" on public.items;
create policy "own items" on public.items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Changes only the given fields, so two devices ticking different days don't overwrite each other.
create or replace function public.merge_item(item_id text, patch jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.items set data = data || patch
   where user_id = (select auth.uid()) and id = item_id;
  if not found then raise exception 'item not found'; end if;
end $$;
revoke all on function public.merge_item(text, jsonb) from public, anon;
grant execute on function public.merge_item(text, jsonb) to authenticated;
