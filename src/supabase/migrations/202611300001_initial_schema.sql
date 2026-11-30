-- Initial schema for Aktivitetsaksjonen Supabase project.
create extension if not exists pgcrypto;

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 60),
  created_at timestamptz not null default now()
);

create unique index teams_name_case_insensitive on public.teams (lower(name));

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  team_id uuid references public.teams (id) on delete set null,
  activity_method text check (activity_method in ('watch', 'strava', 'manual')),
  consent_at timestamptz,
  created_at timestamptz not null default now()
);

create index profiles_team_id_idx on public.profiles (team_id);
create index profiles_email_lower_idx on public.profiles (lower(email));

create table public.openathlete_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.openathlete_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);

create table public.openathlete_coach_tokens (
  id boolean primary key default true check (id),
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.manual_activity_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key uuid not null,
  activity_date date not null,
  elevation_meters numeric(10, 2) not null default 0 check (elevation_meters >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create table public.team_activity_snapshots (
  openathlete_athlete_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  period_start date not null,
  period_end timestamptz not null,
  completed_time_seconds bigint not null default 0 check (completed_time_seconds >= 0),
  completed_distance_meters numeric(14, 2) not null default 0 check (completed_distance_meters >= 0),
  completed_sessions integer not null default 0 check (completed_sessions >= 0),
  synced_at timestamptz not null default now(),
  primary key (openathlete_athlete_id, period_start),
  unique (user_id, period_start)
);

create table public.campaign_settings (
  id boolean primary key default true check (id),
  start_date date not null default current_date,
  end_date date,
  check (end_date is null or end_date >= start_date)
);

insert into public.campaign_settings (id, start_date)
values (true, current_date)
on conflict (id) do nothing;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update
  set email = excluded.email;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.list_teams()
returns table (
  id uuid,
  name text,
  member_count bigint,
  capacity integer,
  available_spots bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.id,
         t.name,
         count(p.id) as member_count,
         6 as capacity,
         greatest(0, 6 - count(p.id)) as available_spots
  from public.teams t
  left join public.profiles p on p.team_id = t.id and p.consent_at is not null
  where auth.uid() is not null
  group by t.id, t.name
  order by lower(t.name);
$$;

create or replace function public.register_participant(
  p_full_name text,
  p_team_mode text,
  p_team_id uuid,
  p_new_team_name text,
  p_activity_method text,
  p_consent boolean
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_team_id uuid;
  v_current_team_id uuid;
  v_member_count integer;
begin
  if v_user_id is null then
    raise exception 'Du må være logget inn for å melde deg på.';
  end if;
  if p_consent is distinct from true then
    raise exception 'Samtykke må godtas for å melde seg på.';
  end if;
  if length(btrim(coalesce(p_full_name, ''))) not between 2 and 100 then
    raise exception 'Navnet må være mellom 2 og 100 tegn.';
  end if;
  if p_activity_method is null or p_activity_method not in ('watch', 'strava', 'manual') then
    raise exception 'Ugyldig aktivitetsmetode.';
  end if;

  select p.team_id into v_current_team_id
  from public.profiles p where p.id = v_user_id for update;

  if p_team_mode = 'existing' then
    if p_team_id is null then
      raise exception 'Velg et lag.';
    end if;
    perform 1 from public.teams where id = p_team_id for update;
    if not found then
      raise exception 'Laget finnes ikke lenger.';
    end if;
    select count(*) into v_member_count
    from public.profiles
    where team_id = p_team_id and consent_at is not null;
    if v_current_team_id is distinct from p_team_id and v_member_count >= 6 then
      raise exception 'Laget er fullt. Velg et annet lag.';
    end if;
    v_team_id := p_team_id;
  elsif p_team_mode = 'new' then
    if length(btrim(coalesce(p_new_team_name, ''))) not between 2 and 60 then
      raise exception 'Lagnavnet må være mellom 2 og 60 tegn.';
    end if;
    insert into public.teams (name) values (btrim(p_new_team_name))
    returning id into v_team_id;
  elsif p_team_mode = 'individual' then
    v_team_id := null;
  else
    raise exception 'Ugyldig lagvalg.';
  end if;

  update public.profiles
  set full_name = btrim(p_full_name),
      team_id = v_team_id,
      activity_method = p_activity_method,
      consent_at = coalesce(consent_at, now())
  where id = v_user_id;

  if not found then
    raise exception 'Deltakerprofilen ble ikke funnet. Logg ut og prøv igjen.';
  end if;
end;
$$;

create or replace function public.openathlete_is_connected()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.openathlete_tokens t
       where t.user_id = auth.uid()
     );
$$;

create or replace function public.consume_openathlete_oauth_state(p_state_hash text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
begin
  delete from public.openathlete_oauth_states
  where state_hash = p_state_hash and expires_at > now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.get_leaderboard()
returns table (
  team_id uuid,
  team_name text,
  member_count bigint,
  total_duration_seconds bigint,
  total_distance_meters numeric,
  total_elevation_meters numeric,
  activity_count bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_start_date date;
begin
  if auth.uid() is null then
    raise exception 'Du må være logget inn for å se resultatlisten.';
  end if;
  select start_date into v_start_date from public.campaign_settings where id = true;

  return query
  with participant_totals as (
    select p.id as user_id,
           p.team_id,
           coalesce(s.duration_seconds, 0)::bigint as duration_seconds,
           coalesce(s.distance_meters, 0)::numeric as distance_meters,
           coalesce(s.sessions, 0)::bigint as sessions,
           coalesce(m.elevation_meters, 0)::numeric as elevation_meters
    from public.profiles p
    left join (
      select user_id,
             sum(completed_time_seconds)::bigint as duration_seconds,
             sum(completed_distance_meters)::numeric as distance_meters,
             sum(completed_sessions)::bigint as sessions
      from public.team_activity_snapshots
      where period_start = v_start_date
      group by user_id
    ) s on s.user_id = p.id
    left join (
      select user_id, sum(elevation_meters)::numeric as elevation_meters
      from public.manual_activity_metrics
      where activity_date >= v_start_date
        and activity_date <= coalesce((select end_date from public.campaign_settings where id = true), current_date)
      group by user_id
    ) m on m.user_id = p.id
    where p.consent_at is not null
    group by p.id, p.team_id
  ),
  team_totals as (
    select t.id as team_id,
           t.name as team_name,
           count(pt.user_id)::bigint as member_count,
           coalesce(sum(pt.duration_seconds), 0)::bigint as total_duration_seconds,
           coalesce(sum(pt.distance_meters), 0)::numeric as total_distance_meters,
           coalesce(sum(pt.elevation_meters), 0)::numeric as total_elevation_meters,
           coalesce(sum(pt.sessions), 0)::bigint as activity_count
    from public.teams t
    left join participant_totals pt on pt.team_id = t.id
    group by t.id, t.name
  ),
  individual_totals as (
    select null::uuid as team_id,
           'Individuelle deltakere'::text as team_name,
           count(*)::bigint as member_count,
           coalesce(sum(pt.duration_seconds), 0)::bigint as total_duration_seconds,
           coalesce(sum(pt.distance_meters), 0)::numeric as total_distance_meters,
           coalesce(sum(pt.elevation_meters), 0)::numeric as total_elevation_meters,
           coalesce(sum(pt.sessions), 0)::bigint as activity_count
    from participant_totals pt
    where pt.team_id is null
    having count(*) > 0
  )
  select * from team_totals
  union all
  select * from individual_totals;
end;
$$;

alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.openathlete_tokens enable row level security;
alter table public.openathlete_oauth_states enable row level security;
alter table public.openathlete_coach_tokens enable row level security;
alter table public.manual_activity_metrics enable row level security;
alter table public.team_activity_snapshots enable row level security;
alter table public.campaign_settings enable row level security;

create policy "Authenticated users can view teams"
on public.teams for select to authenticated
using (auth.uid() is not null);

create policy "Participants can view their own profile"
on public.profiles for select to authenticated
using (id = auth.uid());

revoke all on public.openathlete_tokens from anon, authenticated;
revoke all on public.openathlete_oauth_states from anon, authenticated;
revoke all on public.openathlete_coach_tokens from anon, authenticated;
revoke all on public.manual_activity_metrics from anon, authenticated;
revoke all on public.team_activity_snapshots from anon, authenticated;
revoke all on public.campaign_settings from anon, authenticated;
revoke insert, update, delete on public.teams from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;

grant select on public.teams to authenticated;
grant select on public.profiles to authenticated;
grant execute on function public.list_teams() to authenticated;
grant execute on function public.register_participant(text, text, uuid, text, text, boolean) to authenticated;
grant execute on function public.openathlete_is_connected() to authenticated;
grant execute on function public.get_leaderboard() to authenticated;
grant execute on function public.consume_openathlete_oauth_state(text) to service_role;

revoke all on function public.list_teams() from public, anon;
revoke all on function public.register_participant(text, text, uuid, text, text, boolean) from public, anon;
revoke all on function public.openathlete_is_connected() from public, anon;
revoke all on function public.get_leaderboard() from public, anon;
revoke all on function public.consume_openathlete_oauth_state(text) from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

grant all on public.openathlete_tokens to service_role;
grant all on public.openathlete_oauth_states to service_role;
grant all on public.openathlete_coach_tokens to service_role;
grant all on public.manual_activity_metrics to service_role;
grant all on public.team_activity_snapshots to service_role;
grant all on public.campaign_settings to service_role;
