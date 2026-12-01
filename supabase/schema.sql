-- ============================================================================
-- 60TH MAHARASHTRA SANT SAMAGAM 2027 - SUPABASE DATABASE & RBAC SCHEMA
-- ============================================================================
-- Run this entire script in your Supabase Dashboard -> SQL Editor -> New Query

-- 1. Create Users & Roles Table (Controls RBAC)
create table if not exists public.samagam_users (
  email text primary key,
  full_name text not null,
  role text not null check (role in ('Grand Admin', 'Sector Admin', 'Branch Admin', 'Reviewer')),
  assigned_sector text default 'All',
  assigned_branch text default 'All',
  active boolean default true,
  created_at timestamptz default now()
);

-- 2. Create Proposals Table (300+ Rows, 3 Reviewers, 7-8 Day Event Schedule)
create table if not exists public.samagam_proposals (
  id uuid primary key default gen_random_uuid(),
  sr_no serial,
  event_day text not null default 'Day 1 - Inaugural Session',
  language text not null default 'Marathi',
  sector text not null,
  branch text not null,
  item_type text not null check (item_type in ('Speech', 'Group Song', 'Skit', 'Poem', 'Filler', 'Panel Discussion', 'Stage Secretary')),
  item_title text not null,
  description text,
  total_presenters integer default 1,
  duration_mm_ss text default '05:00',
  primary_presenter text not null,
  presenter_contact text,
  secondary_presenter text,
  proposed_by text,
  audio_v1_url text,
  audio_v1_date date,
  audio_v2_url text,
  audio_v2_date date,
  -- 3 Reviewers & Email RBAC Columns
  reviewer_1_name text,
  reviewer_1_email text,
  feedback_r1 text,
  score_r1 numeric(3,2),
  reviewer_2_name text,
  reviewer_2_email text,
  feedback_r2 text,
  score_r2 numeric(3,2),
  reviewer_3_name text,
  reviewer_3_email text,
  feedback_r3 text,
  score_r3 numeric(3,2),
  -- Rehearsal & 6-Criteria Scores
  rehearsal_feedback text,
  dry_run_feedback text,
  theme_relevance integer check (theme_relevance between 1 and 5),
  content_quality integer check (content_quality between 1 and 5),
  flow_score integer check (flow_score between 1 and 5),
  originality_score integer check (originality_score between 1 and 5),
  delivery_score integer check (delivery_score between 1 and 5),
  time_adherence integer check (time_adherence between 1 and 5),
  overall_rating numeric(3,2) generated always as (
    round((
      coalesce(theme_relevance,0)*0.25 +
      coalesce(content_quality,0)*0.25 +
      coalesce(flow_score,0)*0.15 +
      coalesce(originality_score,0)*0.15 +
      coalesce(delivery_score,0)*0.10 +
      coalesce(time_adherence,0)*0.10
    )::numeric, 2)
  ) stored,
  final_decision text default 'Pending' check (final_decision in ('Pending', 'Yes', 'Reserve', 'No')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 3. Create Milestones Table (Timeline Tracking)
create table if not exists public.samagam_milestones (
  id serial primary key,
  stage_name text not null,
  due_date date not null,
  owner_role text not null
);

-- Seed Default Milestones for 60th Maharashtra Sant Samagam 2027
insert into public.samagam_milestones (stage_name, due_date, owner_role) values
  ('Call for Proposals Open', '2027-01-10', 'Grand Admin'),
  ('Branch Proposals & Presenter Names Due', '2027-01-25', 'Branch Admin'),
  ('Assign Reviewers 1, 2 & 3', '2027-01-30', 'Grand Admin'),
  ('Audio Version 1 Submission Due', '2027-02-05', 'Branch Admin'),
  ('First Review by Reviewers 1-3 Complete', '2027-02-12', 'Reviewer'),
  ('Updated Audio Version 2 Submission Due', '2027-02-18', 'Branch Admin'),
  ('Zoom & Bhawan Dry Runs Complete', '2027-02-24', 'Reviewer'),
  ('Final 7-Day Speaker List Published', '2027-02-28', 'Grand Admin');

-- ============================================================================
-- ENABLE STRICT ROW-LEVEL SECURITY (RBAC ENFORCED AT DATABASE LEVEL)
-- ============================================================================
alter table public.samagam_users enable row level security;
alter table public.samagam_proposals enable row level security;
alter table public.samagam_milestones enable row level security;

-- Helper function to read current user's role safely
create or replace function public.current_user_role()
returns text language sql security definer stable as $$
  select role from public.samagam_users
  where lower(email) = lower(auth.jwt() ->> 'email') and active = true
  limit 1;
$$;

create or replace function public.current_user_sector()
returns text language sql security definer stable as $$
  select assigned_sector from public.samagam_users
  where lower(email) = lower(auth.jwt() ->> 'email') and active = true
  limit 1;
$$;

create or replace function public.current_user_branch()
returns text language sql security definer stable as $$
  select assigned_branch from public.samagam_users
  where lower(email) = lower(auth.jwt() ->> 'email') and active = true
  limit 1;
$$;

-- USERS TABLE POLICIES: Users can read their own profile; Grand Admin manages all users
create policy "Read own or Grand Admin reads all users"
  on public.samagam_users for select
  using (lower(email) = lower(auth.jwt() ->> 'email') or public.current_user_role() = 'Grand Admin');

create policy "Grand Admin inserts users"
  on public.samagam_users for insert
  with check (public.current_user_role() = 'Grand Admin');

create policy "Grand Admin updates users"
  on public.samagam_users for update
  using (public.current_user_role() = 'Grand Admin');

-- MILESTONES POLICIES: All active users can view; Grand Admin can edit
create policy "Active users view milestones"
  on public.samagam_milestones for select
  using (public.current_user_role() is not null);

create policy "Grand Admin manages milestones"
  on public.samagam_milestones for all
  using (public.current_user_role() = 'Grand Admin');

-- PROPOSALS ROW-LEVEL ACCESS POLICIES
-- 1. SELECT (View): Grand Admin sees all; Sector Admin sees their sector; Branch Admin sees their branch; Reviewers see ONLY assigned rows
create policy "RBAC Select Proposals"
  on public.samagam_proposals for select
  using (
    public.current_user_role() = 'Grand Admin'
    or (public.current_user_role() = 'Sector Admin' and sector = public.current_user_sector())
    or (public.current_user_role() = 'Branch Admin' and branch = public.current_user_branch())
    or (
      public.current_user_role() = 'Reviewer' and (
        lower(reviewer_1_email) = lower(auth.jwt() ->> 'email')
        or lower(reviewer_2_email) = lower(auth.jwt() ->> 'email')
        or lower(reviewer_3_email) = lower(auth.jwt() ->> 'email')
      )
    )
  );

-- 2. INSERT (Add Proposal): Grand Admin, Sector Admin (own sector), Branch Admin (own branch)
create policy "RBAC Insert Proposals"
  on public.samagam_proposals for insert
  with check (
    public.current_user_role() = 'Grand Admin'
    or (public.current_user_role() = 'Sector Admin' and sector = public.current_user_sector())
    or (public.current_user_role() = 'Branch Admin' and branch = public.current_user_branch())
  );

-- 3. UPDATE (Edit Proposal / Submit Review): Matching RBAC scope
create policy "RBAC Update Proposals"
  on public.samagam_proposals for update
  using (
    public.current_user_role() = 'Grand Admin'
    or (public.current_user_role() = 'Sector Admin' and sector = public.current_user_sector())
    or (public.current_user_role() = 'Branch Admin' and branch = public.current_user_branch())
    or (
      public.current_user_role() = 'Reviewer' and (
        lower(reviewer_1_email) = lower(auth.jwt() ->> 'email')
        or lower(reviewer_2_email) = lower(auth.jwt() ->> 'email')
        or lower(reviewer_3_email) = lower(auth.jwt() ->> 'email')
      )
    )
  );

-- 4. DELETE: Grand Admin only
create policy "Grand Admin deletes proposals"
  on public.samagam_proposals for delete
  using (public.current_user_role() = 'Grand Admin');
