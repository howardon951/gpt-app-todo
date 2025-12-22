# Supabase Schema + RLS 草案

## Tables

### conversations
```sql
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  title text,
  created_at timestamptz not null default now()
);
```

### messages
```sql
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
```

### pages
```sql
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

## Indexes
```sql
create index if not exists idx_conversations_user_id on conversations(user_id);
create index if not exists idx_messages_conversation_id on messages(conversation_id);
create index if not exists idx_pages_conversation_id on pages(conversation_id);
create index if not exists idx_pages_user_id on pages(user_id);
```

## RLS Policies（草案）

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

## 公開頁面讀取策略（二選一）

### 方案 A：使用 API 端點公開讀取
- 不開放 pages 表給匿名讀取
- 公開頁面由後端 API 讀取 pages 並回傳 HTML

### 方案 B：建立公開 view（需加額外安全控管）
```sql
create view public_pages as
select id, html, created_at
from pages;
```
- 需搭配 API Gateway 或 Edge Function 做流量控制
