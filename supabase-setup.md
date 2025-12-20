# Supabase Setup (Global Todo List)

## 1) Create table and policies (SQL)

```sql
create table public.todos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.todos enable row level security;

create policy "todos read all"
on public.todos
for select
to anon
using (true);

create policy "todos insert all"
on public.todos
for insert
to anon
with check (true);

create policy "todos update all"
on public.todos
for update
to anon
using (true)
with check (true);
```

## 2) Environment variables

```
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_ANON_KEY
```

## 3) Notes on keys

- `anon` key is safe to use in a browser only if RLS is enabled and policies are set.
- `service_role` key bypasses RLS and must never be exposed to browsers.

