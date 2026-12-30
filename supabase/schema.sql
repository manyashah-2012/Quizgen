-- QuizGen PostgreSQL / Supabase Reference Schema & RLS Policies
-- Use this schema if you connect QuizGen to an external Supabase project.

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  bio text default '',
  avatar_color text default '#14B8A6',
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  topic text not null,
  description text default '',
  source_type text not null check (source_type in ('topic', 'material', 'manual')),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard', 'Mixed')),
  question_type text not null check (question_type in ('mcq', 'true_false', 'fill_blank', 'mixed')),
  timer_seconds integer not null default 0,
  show_explanations boolean not null default true,
  randomize_order boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  order_index integer not null default 0,
  type text not null check (type in ('mcq', 'true_false', 'fill_blank')),
  prompt text not null,
  options jsonb not null default '[]'::jsonb,
  correct_answer text not null,
  explanation text default '',
  topic_tag text default '',
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard'))
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  quiz_id uuid references public.quizzes(id) on delete set null,
  quiz_title text not null,
  topic text not null,
  mode text not null,
  score integer not null default 0,
  max_score integer not null default 0,
  correct_count integer not null default 0,
  incorrect_count integer not null default 0,
  unanswered_count integer not null default 0,
  accuracy numeric(5,2) not null default 0,
  time_taken_seconds integer not null default 0,
  completed_at timestamptz not null default now()
);

create table if not exists public.multiplayer_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  host_user_id uuid not null references public.profiles(id) on delete cascade,
  quiz_id uuid references public.quizzes(id) on delete set null,
  quiz_snapshot jsonb not null,
  status text not null check (status in ('waiting', 'active', 'paused', 'revealing', 'finished', 'expired')),
  config jsonb not null,
  current_question_index integer not null default -1,
  question_started_at timestamptz,
  question_ends_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.multiplayer_rooms(id) on delete cascade,
  name text not null,
  color text not null default '#14B8A6'
);

create table if not exists public.room_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.multiplayer_rooms(id) on delete cascade,
  display_name text not null,
  user_id uuid references public.profiles(id) on delete set null,
  team_id uuid references public.teams(id) on delete set null,
  is_host boolean not null default false,
  is_ready boolean not null default false,
  status text not null default 'waiting',
  token_hash text,
  score integer not null default 0,
  correct_count integer not null default 0,
  total_time_ms integer not null default 0,
  unique (room_id, display_name)
);

create table if not exists public.room_answers (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.multiplayer_rooms(id) on delete cascade,
  participant_id uuid not null references public.room_participants(id) on delete cascade,
  question_id text not null,
  selected_answer text not null,
  is_correct boolean not null,
  points_earned integer not null,
  elapsed_ms integer not null,
  submitted_at timestamptz not null default now(),
  unique (room_id, participant_id, question_id)
);

-- Strict Privacy: Row Level Security Policies
alter table public.profiles enable row level security;
alter table public.quizzes enable row level security;
alter table public.questions enable row level security;
alter table public.quiz_attempts enable row level security;

create policy "Users manage own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "Quizzes strictly private to owner" on public.quizzes
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Questions strictly private to quiz owner" on public.questions
  for all using (
    exists (
      select 1 from public.quizzes q
      where q.id = questions.quiz_id and q.owner_id = auth.uid()
    )
  ) with check (
    exists (
      select 1 from public.quizzes q
      where q.id = questions.quiz_id and q.owner_id = auth.uid()
    )
  );

create policy "Attempts strictly private to owner" on public.quiz_attempts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
