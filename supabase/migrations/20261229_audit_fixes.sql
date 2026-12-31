-- 1. Colonnes & tables de base
alter table public.profiles
  add column if not exists email text,
  add column if not exists license_tier text not null default 'free',
  add column if not exists credits integer not null default 0,
  add column if not exists free_generations_used integer not null default 0,
  add column if not exists voice_samples text not null default '',
  add column if not exists calendar_items jsonb not null default '[]'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

alter table public.projects
  add column if not exists views integer,
  add column if not exists retention numeric(5,2);

create table if not exists public.pending_licenses (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  stripe_session_id text unique,
  license_tier text not null default 'lifetime',
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

-- 2. RLS strict
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.pending_licenses enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_update_own_safe" on public.profiles;
create policy "profiles_update_own_safe" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "projects_all_own" on public.projects;
create policy "projects_all_own" on public.projects
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Bloquer l'auto-élévation de license_tier / credits / free_generations_used côté client
create or replace function public.protect_profile_sensitive_columns()
returns trigger language plpgsql security definer as $$
begin
  if auth.role() <> 'service_role' then
    new.license_tier := old.license_tier;
    new.credits := old.credits;
    new.free_generations_used := old.free_generations_used;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_sensitive on public.profiles;
create trigger trg_protect_profile_sensitive
  before update on public.profiles
  for each row execute function public.protect_profile_sensitive_columns();

-- 3. Rattachement automatique d'une licence en attente à l'inscription/connexion
create or replace function public.claim_pending_license()
returns text language plpgsql security definer as $$
declare
  v_email text;
  v_claimed boolean := false;
begin
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then return 'free'; end if;

  update public.pending_licenses
     set claimed_at = now()
   where lower(email) = v_email and claimed_at is null;

  if found then
    update public.profiles
       set license_tier = 'lifetime', email = v_email
     where id = auth.uid();
    v_claimed := true;
  end if;

  return case when v_claimed then 'lifetime' else (
    select coalesce(license_tier, 'free') from public.profiles where id = auth.uid()
  ) end;
end;
$$;

-- 4. Consommation d'essais gratuits côté serveur (max 3)
create or replace function public.consume_free_generation()
returns integer language plpgsql security definer as $$
declare
  v_tier text;
  v_used integer;
begin
  select license_tier, free_generations_used
    into v_tier, v_used
    from public.profiles
   where id = auth.uid()
   for update;

  if v_tier = 'lifetime' then
    return coalesce(v_used, 0);
  end if;

  if coalesce(v_used, 0) >= 3 then
    raise exception 'FREE_QUOTA_REACHED';
  end if;

  update public.profiles
     set free_generations_used = coalesce(free_generations_used, 0) + 1
   where id = auth.uid()
  returning free_generations_used into v_used;

  return v_used;
end;
$$;

-- 5. RPC crédits sécurisée (refuse <= 0, débit atomique)
create or replace function public.consume_video_credits(p_minutes integer, p_languages integer)
returns integer language plpgsql security definer as $$
declare
  v_cost integer;
  v_balance integer;
begin
  if p_minutes is null or p_languages is null or p_minutes <= 0 or p_languages <= 0 then
    raise exception 'INVALID_PARAMS';
  end if;

  v_cost := p_minutes * 300 * p_languages;

  update public.profiles
     set credits = credits - v_cost
   where id = auth.uid() and credits >= v_cost
  returning credits into v_balance;

  if not found then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;

  return v_balance;
end;
$$;
