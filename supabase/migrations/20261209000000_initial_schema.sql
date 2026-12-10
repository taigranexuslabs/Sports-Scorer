create extension if not exists pgcrypto;

create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null default 'free'
);

create table if not exists members (
  org_id uuid not null references organizations on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner','admin','scorer','viewer')),
  primary key (org_id, user_id)
);

create table if not exists tournaments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  name text not null,
  overs_per_innings int not null check (overs_per_innings between 1 and 50),
  logo_url text,
  sponsors jsonb not null default '[]'::jsonb
);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments on delete cascade,
  name text not null,
  logo_url text
);

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams on delete cascade,
  name text not null,
  is_captain boolean not null default false
);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments,
  team_a uuid references teams,
  team_b uuid references teams,
  slug text unique,
  status text not null default 'scheduled'
    check (status in ('scheduled','live','break','completed')),
  state jsonb not null default '{}'::jsonb,
  state_version bigint not null default 0,
  scorer_id uuid references auth.users,
  scorer_heartbeat timestamptz
);

create table if not exists ball_events (
  id uuid primary key,
  match_id uuid not null references matches on delete cascade,
  seq bigint not null,
  type text not null check (type in (
    'run','wide','noball','bye','legbye','wicket','penalty','overthrow','undo','retire'
  )),
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  unique (match_id, seq)
);

create table if not exists overlay_tokens (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches on delete cascade,
  token_hash text not null unique,
  scope text not null default 'overlay:read',
  expires_at timestamptz,
  revoked_at timestamptz
);

create table if not exists audit_logs (
  id bigserial primary key,
  org_id uuid,
  actor uuid,
  action text not null,
  target text,
  ip inet,
  at timestamptz not null default now()
);

alter table organizations enable row level security;
alter table members enable row level security;
alter table tournaments enable row level security;
alter table teams enable row level security;
alter table players enable row level security;
alter table matches enable row level security;
alter table ball_events enable row level security;
alter table overlay_tokens enable row level security;
alter table audit_logs enable row level security;

create policy "members read own organizations"
on organizations for select using (
  exists (
    select 1 from members
    where members.org_id = organizations.id
      and members.user_id = auth.uid()
  )
);

create policy "members read tournaments"
on tournaments for select using (
  exists (
    select 1 from members
    where members.org_id = tournaments.org_id
      and members.user_id = auth.uid()
  )
);

create policy "admins manage tournaments"
on tournaments for all using (
  exists (
    select 1 from members
    where members.org_id = tournaments.org_id
      and members.user_id = auth.uid()
      and members.role in ('owner','admin')
  )
);

create policy "members read matches"
on matches for select using (
  exists (
    select 1 from members m
    join tournaments t on t.org_id = m.org_id
    where t.id = matches.tournament_id
      and m.user_id = auth.uid()
  )
);

create policy "scorers and admins update matches"
on matches for update using (
  exists (
    select 1 from members m
    join tournaments t on t.org_id = m.org_id
    where t.id = matches.tournament_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin','scorer')
  )
);

create policy "event readers"
on ball_events for select using (
  exists (
    select 1 from matches mt
    join tournaments t on t.id = mt.tournament_id
    join members m on m.org_id = t.org_id
    where mt.id = ball_events.match_id
      and m.user_id = auth.uid()
  )
);

create policy "public read live matches"
on matches for select using (
  status in ('live', 'break', 'completed')
);

create policy "public read public tournaments"
on tournaments for select using (true);

create policy "public read teams"
on teams for select using (true);

create policy "public read players"
on players for select using (true);
