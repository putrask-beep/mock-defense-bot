-- Skema Database Mock Defense Bot (AI Penguji Sidang & Wawancara)
-- Jalankan skrip ini di SQL Editor Supabase Anda.

-- 1. Tabel defense_sessions
create table if not exists public.defense_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null default auth.uid(),
  mode text not null check (mode in ('sidang', 'wawancara')),
  strictness text not null default 'kritis' check (strictness in ('kritis', 'killer')),
  topic text not null,
  document_name text,
  document_context text,
  status text not null default 'ongoing' check (status in ('ongoing', 'completed')),
  final_score integer,
  created_at timestamptz not null default now()
);

-- Pastikan kolom dokumen tersedia bila tabel sudah dibuat sebelumnya
alter table public.defense_sessions
  add column if not exists document_name text,
  add column if not exists document_context text;

-- 2. Tabel defense_messages
create table if not exists public.defense_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.defense_sessions(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null default auth.uid(),
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  latency_ms integer,
  created_at timestamptz not null default now()
);

-- Index untuk mempercepat query berdasarkan user dan sesi
create index if not exists idx_defense_sessions_user_id
  on public.defense_sessions (user_id, created_at desc);

create index if not exists idx_defense_messages_session_id
  on public.defense_messages (session_id, created_at asc);

-- 3. Aktifkan Row Level Security (RLS)
alter table public.defense_sessions enable row level security;
alter table public.defense_messages enable row level security;

-- 4. RLS Policies untuk defense_sessions
drop policy if exists "Users can select own defense sessions" on public.defense_sessions;
create policy "Users can select own defense sessions"
  on public.defense_sessions
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can insert own defense sessions" on public.defense_sessions;
create policy "Users can insert own defense sessions"
  on public.defense_sessions
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update own defense sessions" on public.defense_sessions;
create policy "Users can update own defense sessions"
  on public.defense_sessions
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete own defense sessions" on public.defense_sessions;
create policy "Users can delete own defense sessions"
  on public.defense_sessions
  for delete
  to authenticated
  using (user_id = auth.uid());

-- 5. RLS Policies untuk defense_messages
drop policy if exists "Users can select own defense messages" on public.defense_messages;
create policy "Users can select own defense messages"
  on public.defense_messages
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can insert own defense messages" on public.defense_messages;
create policy "Users can insert own defense messages"
  on public.defense_messages
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update own defense messages" on public.defense_messages;
create policy "Users can update own defense messages"
  on public.defense_messages
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete own defense messages" on public.defense_messages;
create policy "Users can delete own defense messages"
  on public.defense_messages
  for delete
  to authenticated
  using (user_id = auth.uid());
