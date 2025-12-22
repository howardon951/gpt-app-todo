# Supabase SQL 指令（可直接執行）

以下為建立表格、索引與 RLS 的完整 SQL，可直接在 Supabase SQL Editor 執行。

## 1) Extensions
```sql
create extension if not exists "pgcrypto";
```

## 2) Tables
```sql
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  title text,
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists pages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  source_url text not null,
  html text not null,
  summary text,
  created_at timestamptz not null default now()
);
```

## 3) Indexes
```sql
create index if not exists idx_conversations_user_id on conversations(user_id);
create index if not exists idx_messages_conversation_id on messages(conversation_id);
create index if not exists idx_pages_conversation_id on pages(conversation_id);
create index if not exists idx_pages_user_id on pages(user_id);
```

## 4) RLS Policies

### conversations
```sql
alter table conversations enable row level security;

create policy "conversations_owner_read"
  on conversations for select
  using (auth.uid() = user_id);

create policy "conversations_owner_write"
  on conversations for insert
  with check (auth.uid() = user_id);

create policy "conversations_owner_update"
  on conversations for update
  using (auth.uid() = user_id);

create policy "conversations_owner_delete"
  on conversations for delete
  using (auth.uid() = user_id);
```

### messages
```sql
alter table messages enable row level security;

create policy "messages_owner_read"
  on messages for select
  using (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and c.user_id = auth.uid()
  ));

create policy "messages_owner_write"
  on messages for insert
  with check (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and c.user_id = auth.uid()
  ));

create policy "messages_owner_update"
  on messages for update
  using (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and c.user_id = auth.uid()
  ));

create policy "messages_owner_delete"
  on messages for delete
  using (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and c.user_id = auth.uid()
  ));
```

### pages
```sql
alter table pages enable row level security;

create policy "pages_owner_read"
  on pages for select
  using (auth.uid() = user_id);

create policy "pages_owner_write"
  on pages for insert
  with check (auth.uid() = user_id);

create policy "pages_owner_update"
  on pages for update
  using (auth.uid() = user_id);

create policy "pages_owner_delete"
  on pages for delete
  using (auth.uid() = user_id);
```

## 5) 公開閱讀策略（擇一）

### 方案 A：不開放 pages 表，改用 API / Edge Function 讀取
- 不新增公開政策

### 方案 B：公開 view（需自行加流量控制）
```sql
create view public_pages as
select id, html, created_at
from pages;
```

### 方案 B：匿名讀取權限（必要）
```sql
grant select on public_pages to anon;
```
