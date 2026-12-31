-- Campaign period settings, administrators, participant activity list and admin RPCs.

alter table public.campaign_settings
  add column if not exists name text not null default 'Aktivitetsaksjonen',
  add column if not exists contact_email text,
  add column if not exists team_capacity integer not null default 6,
  add column if not exists late_registration_days integer not null default 3,
  add column if not exists weekly_points_cap integer not null default 300,
  add column if not exists updated_at timestamptz not null default now();

update public.campaign_settings
set end_date = start_date + 27
where end_date is null;

alter table public.campaign_settings
  alter column end_date set not null,
  add constraint campaign_settings_name_check check (length(btrim(name)) between 2 and 80),
  add constraint campaign_settings_length_check check (end_date - start_date between 0 and 90),
  add constraint campaign_settings_team_capacity_check check (team_capacity between 1 and 50),
  add constraint campaign_settings_late_days_check check (late_registration_days between 0 and 14),
  add constraint campaign_settings_weekly_points_cap_check check (weekly_points_cap between 1 and 10080),
  add constraint campaign_settings_contact_email_check
    check (contact_email is null or contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

-- The campaign follows Norwegian calendar days.
create or replace function public.campaign_today()
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (now() at time zone 'Europe/Oslo')::date;
$$;

create table public.campaign_admins (
  email text primary key check (email = lower(btrim(email)) and position('@' in email) > 1),
  created_at timestamptz not null default now()
);

create table public.participant_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('openathlete', 'manual')),
  external_id text not null,
  activity_date date not null,
  started_at timestamptz,
  name text,
  sport text,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  distance_meters numeric(12, 2) check (distance_meters is null or distance_meters >= 0),
  elevation_meters numeric(10, 2) check (elevation_meters is null or elevation_meters >= 0),
  synced_at timestamptz not null default now(),
  unique (user_id, external_id)
);

create index participant_activities_user_date_idx on public.participant_activities (user_id, activity_date);

insert into public.participant_activities (user_id, source, external_id, activity_date, name, elevation_meters)
select m.user_id, 'manual', 'manual:' || m.idempotency_key, m.activity_date, 'Manuell økt', m.elevation_meters
from public.manual_activity_metrics m
on conflict (user_id, external_id) do nothing;

create or replace function public.is_campaign_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.campaign_admins a
       where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
     );
$$;

create or replace function public.get_campaign_status()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'name', c.name,
    'start_date', c.start_date,
    'end_date', c.end_date,
    'contact_email', c.contact_email,
    'team_capacity', c.team_capacity,
    'late_registration_days', c.late_registration_days,
    'weekly_points_cap', c.weekly_points_cap,
    'manual_registration_until', c.end_date + c.late_registration_days,
    'today', public.campaign_today(),
    'phase', case
      when public.campaign_today() < c.start_date then 'registration'
      when public.campaign_today() <= c.end_date then 'active'
      else 'ended'
    end
  )
  from public.campaign_settings c
  where c.id = true;
$$;

create or replace function public.admin_update_campaign(
  p_name text,
  p_start_date date,
  p_end_date date,
  p_contact_email text,
  p_team_capacity integer,
  p_late_registration_days integer,
  p_weekly_points_cap integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_campaign_admin() then
    raise exception 'Bare administratorer kan endre aksjonen.' using errcode = '42501';
  end if;
  if p_start_date is null or p_end_date is null then
    raise exception 'Start- og sluttdato må fylles ut.';
  end if;
  if p_end_date < p_start_date then
    raise exception 'Sluttdatoen kan ikke være før startdatoen.';
  end if;
  if p_end_date - p_start_date > 90 then
    raise exception 'Aksjonen kan vare i maksimalt 91 dager.';
  end if;
  if p_team_capacity is null or p_team_capacity not between 1 and 50 then
    raise exception 'Maks antall per lag må være mellom 1 og 50.';
  end if;
  if p_late_registration_days is null or p_late_registration_days not between 0 and 14 then
    raise exception 'Etterregistrering må være mellom 0 og 14 dager.';
  end if;
  if p_weekly_points_cap is null or p_weekly_points_cap not between 1 and 10080 then
    raise exception 'Maks poeng per uke må være mellom 1 og 10080.';
  end if;

  update public.campaign_settings
  set name = btrim(coalesce(p_name, '')),
      start_date = p_start_date,
      end_date = p_end_date,
      contact_email = nullif(lower(btrim(coalesce(p_contact_email, ''))), ''),
      team_capacity = p_team_capacity,
      late_registration_days = p_late_registration_days,
      weekly_points_cap = p_weekly_points_cap,
      updated_at = now()
  where id = true;

  return public.get_campaign_status();
end;
$$;

create or replace function public.admin_list_participants()
returns table (
  email text,
  full_name text,
  team_name text,
  activity_method text,
  openathlete_connected boolean,
  registered_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_campaign_admin() then
    raise exception 'Bare administratorer kan se deltakerlisten.' using errcode = '42501';
  end if;

  return query
  select p.email,
         p.full_name,
         t.name,
         p.activity_method,
         exists (select 1 from public.openathlete_tokens o where o.user_id = p.id),
         p.consent_at
  from public.profiles p
  left join public.teams t on t.id = p.team_id
  where p.consent_at is not null
  order by lower(p.full_name);
end;
$$;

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
         c.team_capacity as capacity,
         greatest(0, c.team_capacity - count(p.id)) as available_spots
  from public.teams t
  cross join public.campaign_settings c
  left join public.profiles p on p.team_id = t.id and p.consent_at is not null
  where auth.uid() is not null and c.id = true
  group by t.id, t.name, c.team_capacity
  order by lower(t.name);
$$;

-- Sign-up and team changes are open before and during the campaign, and close when it ends.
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
  v_campaign public.campaign_settings%rowtype;
begin
  if v_user_id is null then
    raise exception 'Du må være logget inn for å melde deg på.';
  end if;
  select * into v_campaign from public.campaign_settings where id = true;
  if public.campaign_today() > v_campaign.end_date then
    raise exception 'Aksjonen er avsluttet. Påmelding og lagbytte er stengt.';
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
    if v_current_team_id is distinct from p_team_id and v_member_count >= v_campaign.team_capacity then
      raise exception 'Laget er fullt. Velg et annet lag.';
    end if;
    v_team_id := p_team_id;
  elsif p_team_mode = 'new' then
    if length(btrim(coalesce(p_new_team_name, ''))) not between 2 and 60 then
      raise exception 'Lagnavnet må være mellom 2 og 60 tegn.';
    end if;
    if exists (select 1 from public.teams where lower(name) = lower(btrim(p_new_team_name))) then
      raise exception 'Det finnes allerede et lag med dette navnet. Velg laget i listen eller bruk et annet navn.';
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

create or replace function public.get_my_activities()
returns table (
  activity_date date,
  started_at timestamptz,
  name text,
  sport text,
  duration_seconds integer,
  distance_meters numeric,
  elevation_meters numeric,
  source text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_campaign public.campaign_settings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Du må være logget inn for å se aktivitetene dine.';
  end if;
  select * into v_campaign from public.campaign_settings where id = true;

  return query
  select a.activity_date, a.started_at, a.name, a.sport, a.duration_seconds,
         a.distance_meters, a.elevation_meters, a.source
  from public.participant_activities a
  where a.user_id = auth.uid()
    and a.activity_date between v_campaign.start_date and v_campaign.end_date
  order by a.activity_date desc, a.started_at desc nulls last;
end;
$$;

-- Points: one point per active minute, capped at weekly_points_cap per campaign week
-- (seven-day blocks counted from start_date). Total duration is counted separately and breaks ties.
-- All figures come from the per-activity list, which covers both synced and manual sessions.
create or replace function public.campaign_participant_totals()
returns table (
  user_id uuid,
  full_name text,
  team_id uuid,
  points integer,
  duration_seconds bigint,
  distance_meters numeric,
  elevation_meters numeric,
  sessions bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with campaign as (
    select start_date, end_date, weekly_points_cap from public.campaign_settings where id = true
  ),
  counted as (
    select pa.user_id,
           (pa.activity_date - c.start_date) / 7 as week_index,
           coalesce(pa.duration_seconds, 0) as duration_seconds,
           coalesce(pa.distance_meters, 0) as distance_meters,
           coalesce(pa.elevation_meters, 0) as elevation_meters
    from public.participant_activities pa
    cross join campaign c
    where pa.activity_date between c.start_date and c.end_date
  ),
  weekly_points as (
    select w.user_id, sum(w.week_points)::integer as points
    from (
      select ct.user_id, least(c.weekly_points_cap, floor(sum(ct.duration_seconds) / 60.0))::integer as week_points
      from counted ct
      cross join campaign c
      group by ct.user_id, ct.week_index, c.weekly_points_cap
    ) w
    group by w.user_id
  ),
  totals as (
    select ct.user_id,
           sum(ct.duration_seconds)::bigint as duration_seconds,
           sum(ct.distance_meters)::numeric as distance_meters,
           sum(ct.elevation_meters)::numeric as elevation_meters,
           count(*)::bigint as sessions
    from counted ct
    group by ct.user_id
  )
  select p.id,
         p.full_name,
         p.team_id,
         coalesce(wp.points, 0),
         coalesce(t.duration_seconds, 0)::bigint,
         coalesce(t.distance_meters, 0)::numeric,
         coalesce(t.elevation_meters, 0)::numeric,
         coalesce(t.sessions, 0)::bigint
  from public.profiles p
  left join weekly_points wp on wp.user_id = p.id
  left join totals t on t.user_id = p.id
  where p.consent_at is not null;
$$;

-- Team competition: average points per member decide, total duration breaks ties.
-- Participants without a team compete only in get_individual_leaderboard.
drop function if exists public.get_leaderboard();
create function public.get_leaderboard()
returns table (
  team_id uuid,
  team_name text,
  member_count bigint,
  average_points numeric,
  total_points bigint,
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
begin
  if auth.uid() is null then
    raise exception 'Du må være logget inn for å se resultatlisten.';
  end if;

  return query
  select t.id,
         t.name,
         count(pt.user_id)::bigint,
         round(avg(pt.points), 1)::numeric,
         sum(pt.points)::bigint,
         sum(pt.duration_seconds)::bigint,
         sum(pt.distance_meters)::numeric,
         sum(pt.elevation_meters)::numeric,
         sum(pt.sessions)::bigint
  from public.teams t
  join public.campaign_participant_totals() pt on pt.team_id = t.id
  group by t.id, t.name;
end;
$$;

-- Individual competition: every registered participant, whether on a team or not.
create or replace function public.get_individual_leaderboard()
returns table (
  participant_name text,
  team_name text,
  is_me boolean,
  points integer,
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
begin
  if auth.uid() is null then
    raise exception 'Du må være logget inn for å se resultatlisten.';
  end if;

  return query
  select pt.full_name,
         t.name,
         pt.user_id = auth.uid(),
         pt.points,
         pt.duration_seconds,
         pt.distance_meters,
         pt.elevation_meters,
         pt.sessions
  from public.campaign_participant_totals() pt
  left join public.teams t on t.id = pt.team_id;
end;
$$;

-- Members of one team with their activity count, points and total duration (shown when a team is selected).
create or replace function public.get_team_members(p_team_id uuid)
returns table (
  participant_name text,
  is_me boolean,
  points integer,
  total_duration_seconds bigint,
  activity_count bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Du må være logget inn for å se lagets deltakere.';
  end if;

  return query
  select pt.full_name,
         pt.user_id = auth.uid(),
         pt.points,
         pt.duration_seconds,
         pt.sessions
  from public.campaign_participant_totals() pt
  where pt.team_id = p_team_id
  order by pt.points desc, pt.duration_seconds desc, lower(pt.full_name);
end;
$$;

alter table public.campaign_admins enable row level security;
alter table public.participant_activities enable row level security;

revoke all on public.campaign_admins from anon, authenticated;
revoke all on public.participant_activities from anon, authenticated;
grant all on public.campaign_admins to service_role;
grant all on public.participant_activities to service_role;

revoke all on function public.campaign_today() from public;
revoke all on function public.is_campaign_admin() from public, anon;
revoke all on function public.get_campaign_status() from public;
revoke all on function public.admin_update_campaign(text, date, date, text, integer, integer, integer) from public, anon;
revoke all on function public.admin_list_participants() from public, anon;
revoke all on function public.get_my_activities() from public, anon;
revoke all on function public.campaign_participant_totals() from public, anon, authenticated;
revoke all on function public.get_individual_leaderboard() from public, anon;
revoke all on function public.get_leaderboard() from public, anon;
revoke all on function public.get_team_members(uuid) from public, anon;

grant execute on function public.campaign_today() to anon, authenticated, service_role;
grant execute on function public.is_campaign_admin() to authenticated;
grant execute on function public.get_campaign_status() to anon, authenticated, service_role;
grant execute on function public.admin_update_campaign(text, date, date, text, integer, integer, integer) to authenticated;
grant execute on function public.admin_list_participants() to authenticated;
grant execute on function public.get_my_activities() to authenticated;
grant execute on function public.get_individual_leaderboard() to authenticated;
grant execute on function public.get_leaderboard() to authenticated;
grant execute on function public.get_team_members(uuid) to authenticated;
grant execute on function public.campaign_participant_totals() to service_role;
