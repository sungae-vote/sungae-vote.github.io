-- ============================================================
-- 성애원 컴패션 후원금 관리 시스템 (v2 · 7메뉴 / 역할별 RBAC)
-- doc-manager-cloud (cscpxqyvtdypttyrlfrz) · compassion_* 만 사용
-- ------------------------------------------------------------
-- 기존 dm_* / council_documents / vote_* / hub_* / agenda_* / sc_* 표·버킷·PIN 무변경
-- 재실행 안전 (if not exists / create or replace / drop function if exists)
--
-- 보안 원칙
--   * compassion_* 표 7개 모두 RLS ON + anon/authenticated/public 직접 권한 회수 → REST 직접 접근 401
--   * 모든 조회·쓰기는 SECURITY DEFINER RPC 로만. RPC 는 서버 세션 토큰(p_token)을
--     compassion_sessions → compassion_users 로 검증하고 역할(president/treasurer/staff)을 확인한다.
--   * 비밀번호/PIN 은 pgcrypto bcrypt(crypt + gen_salt('bf',10)) 해시로만 저장. 평문 저장 없음.
--   * 아동 사진은 비공개 photo_data(600px 이하 JPEG data URL)에만. 권한 없는 역할은 RPC 가 FORBIDDEN/PII 차단.
-- ============================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- 0) v1 PIN 기반 RPC 제거 -------------------------------------
drop function if exists public.compassion_change_pin(text, text);
drop function if exists public.compassion_delete_child(text, uuid);
drop function if exists public.compassion_get_all(text);
drop function if exists public.compassion_get_photo(text, uuid);
drop function if exists public.compassion_pin_ok(text);
drop function if exists public.compassion_rename_building(text, text, text);
drop function if exists public.compassion_save_child(text, jsonb);
drop function if exists public.compassion_save_month(text, integer, integer, text, text);
drop function if exists public.compassion_save_record(text, integer, integer, text, boolean, integer);
drop function if exists public.compassion_save_settings(text, jsonb);
drop function if exists public.compassion_settings_json();
drop function if exists public.compassion_verify_pin(text);

-- 1) 관리자 계정 / 세션 ---------------------------------------
create table if not exists public.compassion_users (
  id           uuid primary key default gen_random_uuid(),
  username     text not null unique check (username = lower(username) and char_length(username) between 3 and 30),
  display_name text not null default '',
  role         text not null check (role in ('president', 'treasurer', 'staff')),
  pass_hash    text not null,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.compassion_sessions (
  token      text primary key,
  user_id    uuid not null references public.compassion_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '12 hours')
);
create index if not exists compassion_sessions_user_idx on public.compassion_sessions(user_id);
create index if not exists compassion_sessions_exp_idx on public.compassion_sessions(expires_at);

-- 2) 설정 (key / jsonb value) ---------------------------------
create table if not exists public.compassion_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

delete from public.compassion_settings where key in ('admin_pin_hash', 'monthly_goal');

insert into public.compassion_settings (key, value) values
  ('org_name', to_jsonb('한국컴패션'::text)),
  ('donor_name', to_jsonb('사회복지법인 성애원(아동자치회)'::text)),
  ('manager_org', to_jsonb('사회복지법인 성애원(아동자치회)'::text)),
  ('monthly_goals', '[45000,45000,45000,45000,45000,45000,45000,45000,50000,50000,50000,50000]'::jsonb),
  ('grade_rules', '[{"id":"g1","grade":"초4","from_month":10,"before_amount":1000,"amount":2000}]'::jsonb),
  ('buildings', '["A동","B동","C동","D동","E동","F동"]'::jsonb),
  ('amount_options', '[0,1000,2000,5000,10000,15000,20000,25000,30000,45000,50000]'::jsonb),
  ('years', '[2026,2027]'::jsonb),
  ('staff_can_view_children', 'false'::jsonb)
on conflict (key) do nothing;

-- v1 기본 기부자명 표기 → v2 표기로 1회 정리
update public.compassion_settings
   set value = to_jsonb('사회복지법인 성애원(아동자치회)'::text), updated_at = now()
 where key = 'donor_name' and value #>> '{}' = '사회복지 법인 성애원 (아동자치회)';

-- 3) 월별·동별 확인표 기록 -----------------------------------
create table if not exists public.compassion_records (
  id         uuid primary key default gen_random_uuid(),
  year       int  not null check (year between 2000 and 2100),
  month      int  not null check (month between 1 and 12),
  building   text not null check (char_length(btrim(building)) between 1 and 30),
  checked    boolean not null default false,
  amount     int  not null default 0 check (amount >= 0 and amount <= 10000000),
  updated_at timestamptz not null default now(),
  unique (year, month, building)
);
alter table public.compassion_records add column if not exists paid_date text not null default '';
alter table public.compassion_records add column if not exists status    text not null default 'unknown';
alter table public.compassion_records add column if not exists memo      text not null default '';
alter table public.compassion_records drop constraint if exists compassion_records_status_check;
alter table public.compassion_records add constraint compassion_records_status_check check (status in ('paid', 'unpaid', 'unknown'));

-- 4) 월별 제출일자·메모 ---------------------------------------
create table if not exists public.compassion_months (
  year           int  not null check (year between 2000 and 2100),
  month          int  not null check (month between 1 and 12),
  submitted_date text not null default '',
  memo           text not null default '',
  updated_at     timestamptz not null default now(),
  primary key (year, month)
);

-- 5) 후원 아동 개인 정보 --------------------------------------
create table if not exists public.compassion_children (
  id         uuid primary key default gen_random_uuid(),
  child_code text not null default '',
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  country    text not null default '',
  birth_date text not null default '',
  gender     text not null default '',
  school     text not null default '',
  hobby      text not null default '',
  start_date text not null default '',
  status     text not null default '참여중',
  photo_data text not null default '',
  memo       text not null default '',
  letters    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.compassion_children add column if not exists building           text not null default '';
alter table public.compassion_children add column if not exists grade              text not null default '';
alter table public.compassion_children add column if not exists sponsor_child_name text not null default '';
alter table public.compassion_children add column if not exists monthly_amount     int;
alter table public.compassion_children add column if not exists notes              text not null default '';

do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
     where conrelid = 'public.compassion_children'::regclass and contype = 'c'
       and conname in ('compassion_children_status_check', 'compassion_children_monthly_amount_check')
  loop
    execute format('alter table public.compassion_children drop constraint %I', r.conname);
  end loop;
end $$;

update public.compassion_children
   set status = case status when '후원중' then '참여중' when '종료' then '중단' else '참여중' end
 where status not in ('참여중', '중단', '졸업');
alter table public.compassion_children alter column status set default '참여중';
alter table public.compassion_children add constraint compassion_children_status_check check (status in ('참여중', '중단', '졸업'));
alter table public.compassion_children add constraint compassion_children_monthly_amount_check check (monthly_amount is null or monthly_amount between 0 and 10000000);
create index if not exists compassion_children_building_idx on public.compassion_children(building);

-- 6) 아동별 수납 내역 -----------------------------------------
create table if not exists public.compassion_payments (
  id              uuid primary key default gen_random_uuid(),
  year            int  not null check (year between 2000 and 2100),
  month           int  not null check (month between 1 and 12),
  child_id        uuid not null references public.compassion_children(id) on delete cascade,
  expected_amount int  not null default 0 check (expected_amount >= 0 and expected_amount <= 10000000),
  paid_amount     int  not null default 0 check (paid_amount >= 0 and paid_amount <= 10000000),
  status          text not null default 'unknown' check (status in ('paid', 'unpaid', 'unknown')),
  paid_date       text not null default '',
  memo            text not null default '',
  updated_at      timestamptz not null default now(),
  unique (year, month, child_id)
);
create index if not exists compassion_payments_ym_idx on public.compassion_payments(year, month);
create index if not exists compassion_payments_child_idx on public.compassion_payments(child_id);

-- 7) 월별 자료 스냅샷 ----------------------------------------
create table if not exists public.compassion_snapshots (
  id         uuid primary key default gen_random_uuid(),
  year       int  not null check (year between 2000 and 2100),
  month      int  not null check (month between 1 and 12),
  label      text not null default '',
  summary    jsonb not null default '{}'::jsonb,
  payload    jsonb not null default '{}'::jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists compassion_snapshots_ym_idx on public.compassion_snapshots(year, month);

-- 8) RLS · 권한 회수 -------------------------------------------
revoke all on public.compassion_users     from anon, authenticated, public;
revoke all on public.compassion_sessions  from anon, authenticated, public;
revoke all on public.compassion_settings  from anon, authenticated, public;
revoke all on public.compassion_records   from anon, authenticated, public;
revoke all on public.compassion_months    from anon, authenticated, public;
revoke all on public.compassion_children  from anon, authenticated, public;
revoke all on public.compassion_payments  from anon, authenticated, public;
revoke all on public.compassion_snapshots from anon, authenticated, public;

alter table public.compassion_users     enable row level security;
alter table public.compassion_sessions  enable row level security;
alter table public.compassion_settings  enable row level security;
alter table public.compassion_records   enable row level security;
alter table public.compassion_months    enable row level security;
alter table public.compassion_children  enable row level security;
alter table public.compassion_payments  enable row level security;
alter table public.compassion_snapshots enable row level security;

-- 9) 내부 도우미 (anon 실행 권한 없음) ------------------------
create or replace function public.compassion_settings_json()
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'org_name',       coalesce((select value #>> '{}' from public.compassion_settings where key = 'org_name'), '한국컴패션'),
    'donor_name',     coalesce((select value #>> '{}' from public.compassion_settings where key = 'donor_name'), ''),
    'manager_org',    coalesce((select value #>> '{}' from public.compassion_settings where key = 'manager_org'), '사회복지법인 성애원(아동자치회)'),
    'monthly_goals',  coalesce((select value from public.compassion_settings where key = 'monthly_goals'), '[45000,45000,45000,45000,45000,45000,45000,45000,50000,50000,50000,50000]'::jsonb),
    'grade_rules',    coalesce((select value from public.compassion_settings where key = 'grade_rules'), '[]'::jsonb),
    'buildings',      coalesce((select value from public.compassion_settings where key = 'buildings'), '["A동","B동","C동","D동","E동","F동"]'::jsonb),
    'amount_options', coalesce((select value from public.compassion_settings where key = 'amount_options'), '[0,1000,2000,5000,10000,15000,20000,25000,30000,45000,50000]'::jsonb),
    'years',          coalesce((select value from public.compassion_settings where key = 'years'), '[2026,2027]'::jsonb),
    'staff_can_view_children', coalesce((select (value #>> '{}')::boolean from public.compassion_settings where key = 'staff_can_view_children'), false)
  );
$$;

create or replace function public.compassion_auth(p_token text)
returns public.compassion_users
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare u public.compassion_users;
begin
  if p_token is null or char_length(p_token) < 32 then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select us.* into u
    from public.compassion_sessions s
    join public.compassion_users us on us.id = s.user_id
   where s.token = p_token and s.expires_at > now() and us.active;
  if u.id is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return u;
end $$;

create or replace function public.compassion_can_view_children(u public.compassion_users)
returns boolean
language sql stable security definer
set search_path = public, extensions
as $$
  select u.role in ('president', 'treasurer')
      or (u.role = 'staff' and coalesce((public.compassion_settings_json() ->> 'staff_can_view_children')::boolean, false));
$$;

create or replace function public.compassion_children_basic()
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'building', c.building, 'grade', c.grade, 'status', c.status,
    'monthly_amount', c.monthly_amount,
    'has_photo', (c.photo_data <> ''), 'photo_ver', md5(c.photo_data)
  ) order by c.building, c.name, c.created_at), '[]'::jsonb)
  from public.compassion_children c;
$$;

create or replace function public.compassion_children_full()
returns jsonb
language sql stable security definer
set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'building', c.building, 'grade', c.grade,
    'sponsor_child_name', c.sponsor_child_name, 'start_date', c.start_date,
    'monthly_amount', c.monthly_amount, 'status', c.status, 'notes', c.notes,
    'has_photo', (c.photo_data <> ''), 'photo_ver', md5(c.photo_data),
    'letters', c.letters, 'created_at', c.created_at, 'updated_at', c.updated_at
  ) order by c.building, c.name, c.created_at), '[]'::jsonb)
  from public.compassion_children c;
$$;

-- 10) 공개 RPC: 인증 -------------------------------------------
create or replace function public.compassion_login(p_username text, p_password text)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  tok text;
  un text;
begin
  un := lower(btrim(coalesce(p_username, '')));
  select * into u from public.compassion_users where username = un;
  if u.id is null then
    return jsonb_build_object('ok', false, 'error', '아이디 또는 비밀번호가 맞지 않습니다.');
  end if;
  if not u.active or u.pass_hash <> extensions.crypt(coalesce(p_password, ''), u.pass_hash) then
    return jsonb_build_object('ok', false, 'error', '아이디 또는 비밀번호가 맞지 않습니다.');
  end if;
  delete from public.compassion_sessions where expires_at < now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.compassion_sessions(token, user_id, expires_at)
  values (tok, u.id, now() + interval '12 hours');
  return jsonb_build_object('ok', true, 'token', tok,
    'user', jsonb_build_object('id', u.id, 'username', u.username, 'display_name', u.display_name, 'role', u.role));
end $$;

create or replace function public.compassion_logout(p_token text)
returns boolean
language plpgsql volatile security definer
set search_path = public, extensions
as $$
begin
  delete from public.compassion_sessions where token = coalesce(p_token, '');
  return true;
end $$;

create or replace function public.compassion_me(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  can_view boolean;
begin
  u := public.compassion_auth(p_token);
  can_view := public.compassion_can_view_children(u);
  return jsonb_build_object(
    'user', jsonb_build_object('id', u.id, 'username', u.username, 'display_name', u.display_name, 'role', u.role),
    'permissions', jsonb_build_object(
      'view_children', can_view,
      'edit_children', u.role = 'president',
      'edit_funds', u.role in ('president', 'treasurer'),
      'edit_settings', u.role = 'president',
      'manage_users', u.role = 'president',
      'save_snapshots', u.role in ('president', 'treasurer'),
      'delete_snapshots', u.role = 'president',
      'backup', u.role = 'president',
      'restore', u.role = 'president'
    )
  );
end $$;

create or replace function public.compassion_bootstrap(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  can_view boolean;
begin
  u := public.compassion_auth(p_token);
  can_view := public.compassion_can_view_children(u);
  return jsonb_build_object(
    'user', jsonb_build_object('id', u.id, 'username', u.username, 'display_name', u.display_name, 'role', u.role),
    'permissions', jsonb_build_object(
      'view_children', can_view,
      'edit_children', u.role = 'president',
      'edit_funds', u.role in ('president', 'treasurer'),
      'edit_settings', u.role = 'president',
      'manage_users', u.role = 'president',
      'save_snapshots', u.role in ('president', 'treasurer'),
      'delete_snapshots', u.role = 'president',
      'backup', u.role = 'president',
      'restore', u.role = 'president'
    ),
    'settings', public.compassion_settings_json(),
    'children_basic', public.compassion_children_basic(),
    'children_full', case when can_view then public.compassion_children_full() else null end,
    'records', coalesce((
      select jsonb_agg(jsonb_build_object('year', year, 'month', month, 'building', building, 'checked', checked,
               'amount', amount, 'paid_date', paid_date, 'status', status, 'memo', memo) order by year, month, building)
      from public.compassion_records), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('year', year, 'month', month, 'submitted_date', submitted_date, 'memo', memo) order by year, month)
      from public.compassion_months), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('year', year, 'month', month, 'child_id', child_id, 'expected_amount', expected_amount,
               'paid_amount', paid_amount, 'status', status, 'paid_date', paid_date, 'memo', memo) order by year, month, child_id)
      from public.compassion_payments), '[]'::jsonb),
    'snapshots', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'year', year, 'month', month, 'label', label, 'summary', summary,
               'created_by', created_by, 'created_at', created_at) order by created_at desc)
      from public.compassion_snapshots), '[]'::jsonb),
    'users', case when u.role = 'president' then coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'username', username, 'display_name', display_name, 'role', role,
               'active', active, 'created_at', created_at, 'updated_at', updated_at) order by created_at)
      from public.compassion_users), '[]'::jsonb) else null end
  );
end $$;

-- 11) 공개 RPC: 아동 개인 정보 --------------------------------
create or replace function public.compassion_get_photo(p_token text, p_child_id uuid)
returns text
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  d text;
begin
  u := public.compassion_auth(p_token);
  if not public.compassion_can_view_children(u) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select photo_data into d from public.compassion_children where id = p_child_id;
  return coalesce(d, '');
end $$;

create or replace function public.compassion_save_child(p_token text, p_child jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  v_id uuid;
  v_row public.compassion_children;
  v_name text; v_building text; v_grade text; v_sponsor text; v_start text; v_status text; v_notes text; v_photo text;
  v_ma int; v_letters jsonb;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_child is null or jsonb_typeof(p_child) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_name := btrim(coalesce(p_child ->> 'name', ''));
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'INVALID_NAME' using errcode = 'P0001';
  end if;
  v_building := btrim(coalesce(p_child ->> 'building', ''));
  if char_length(v_building) > 30 then raise exception 'INVALID_BUILDING' using errcode = 'P0001'; end if;
  v_grade := btrim(coalesce(p_child ->> 'grade', ''));
  if char_length(v_grade) > 30 then raise exception 'INVALID_GRADE' using errcode = 'P0001'; end if;
  v_sponsor := btrim(coalesce(p_child ->> 'sponsor_child_name', ''));
  if char_length(v_sponsor) > 80 then raise exception 'INVALID_SPONSOR' using errcode = 'P0001'; end if;
  v_start := btrim(coalesce(p_child ->> 'start_date', ''));
  if char_length(v_start) > 20 then raise exception 'INVALID_DATE' using errcode = 'P0001'; end if;
  v_status := coalesce(nullif(btrim(coalesce(p_child ->> 'status', '')), ''), '참여중');
  if v_status not in ('참여중', '중단', '졸업') then
    raise exception 'INVALID_STATUS' using errcode = 'P0001';
  end if;
  v_notes := coalesce(p_child ->> 'notes', '');
  if char_length(v_notes) > 2000 then raise exception 'INVALID_NOTES' using errcode = 'P0001'; end if;

  if p_child ? 'monthly_amount' and nullif(p_child ->> 'monthly_amount', '') is not null and p_child ->> 'monthly_amount' <> 'null' then
    begin
      v_ma := (p_child ->> 'monthly_amount')::int;
    exception when others then
      raise exception 'INVALID_AMOUNT' using errcode = 'P0001';
    end;
    if v_ma < 0 or v_ma > 10000000 then raise exception 'INVALID_AMOUNT' using errcode = 'P0001'; end if;
  else
    v_ma := null;
  end if;

  if nullif(p_child ->> 'id', '') is not null then
    begin
      v_id := (p_child ->> 'id')::uuid;
    exception when others then
      raise exception 'BAD_ID' using errcode = 'P0001';
    end;
    select * into v_row from public.compassion_children where id = v_id for update;
    if v_row.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
    v_photo := v_row.photo_data;
    if p_child ? 'photo_data' then
      v_photo := coalesce(p_child ->> 'photo_data', '');
      if char_length(v_photo) > 1400000 then raise exception 'PHOTO_TOO_LARGE' using errcode = 'P0001'; end if;
    end if;
    v_letters := case when p_child ? 'letters' then coalesce(p_child -> 'letters', '[]'::jsonb) else v_row.letters end;
    update public.compassion_children
       set name = v_name, building = v_building, grade = v_grade, sponsor_child_name = v_sponsor,
           start_date = v_start, monthly_amount = v_ma, status = v_status, notes = v_notes,
           photo_data = v_photo, letters = v_letters, updated_at = now()
     where id = v_id
     returning * into v_row;
  else
    v_photo := coalesce(p_child ->> 'photo_data', '');
    if char_length(v_photo) > 1400000 then raise exception 'PHOTO_TOO_LARGE' using errcode = 'P0001'; end if;
    v_letters := coalesce(p_child -> 'letters', '[]'::jsonb);
    insert into public.compassion_children
      (name, building, grade, sponsor_child_name, start_date, monthly_amount, status, notes, photo_data, letters)
    values
      (v_name, v_building, v_grade, v_sponsor, v_start, v_ma, v_status, v_notes, v_photo, v_letters)
    returning * into v_row;
  end if;

  return jsonb_build_object(
    'id', v_row.id, 'name', v_row.name, 'building', v_row.building, 'grade', v_row.grade,
    'sponsor_child_name', v_row.sponsor_child_name, 'start_date', v_row.start_date,
    'monthly_amount', v_row.monthly_amount, 'status', v_row.status, 'notes', v_row.notes,
    'has_photo', (v_row.photo_data <> ''), 'photo_ver', md5(v_row.photo_data),
    'created_at', v_row.created_at, 'updated_at', v_row.updated_at
  );
end $$;

create or replace function public.compassion_delete_child(p_token text, p_id uuid)
returns boolean
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.compassion_children where id = p_id;
  return found;
end $$;

-- 12) 공개 RPC: 확인표(동×월) / 제출일자 / 수납 내역 -------------
create or replace function public.compassion_save_record(
  p_token text, p_year int, p_month int, p_building text,
  p_checked boolean, p_amount int, p_paid_date text default '', p_status text default 'unknown', p_memo text default '')
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  v_status text;
  v_building text;
  v_row public.compassion_records;
begin
  u := public.compassion_auth(p_token);
  if u.role not in ('president', 'treasurer') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_year is null or p_year not between 2000 and 2100 or p_month is null or p_month not between 1 and 12 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_building := btrim(coalesce(p_building, ''));
  if char_length(v_building) < 1 or char_length(v_building) > 30 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount < 0 or p_amount > 10000000 then
    raise exception 'INVALID_AMOUNT' using errcode = 'P0001';
  end if;
  v_status := coalesce(nullif(p_status, ''), 'unknown');
  if v_status not in ('paid', 'unpaid', 'unknown') then
    raise exception 'INVALID_STATUS' using errcode = 'P0001';
  end if;
  insert into public.compassion_records (year, month, building, checked, amount, paid_date, status, memo, updated_at)
  values (p_year, p_month, v_building, coalesce(p_checked, false), p_amount, coalesce(p_paid_date, ''), v_status, left(coalesce(p_memo, ''), 1000), now())
  on conflict (year, month, building) do update
    set checked = excluded.checked, amount = excluded.amount, paid_date = excluded.paid_date,
        status = excluded.status, memo = excluded.memo, updated_at = now()
  returning * into v_row;
  return jsonb_build_object('year', v_row.year, 'month', v_row.month, 'building', v_row.building, 'checked', v_row.checked,
    'amount', v_row.amount, 'paid_date', v_row.paid_date, 'status', v_row.status, 'memo', v_row.memo);
end $$;

create or replace function public.compassion_save_month(
  p_token text, p_year int, p_month int, p_submitted_date text default '', p_memo text default '')
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  v_row public.compassion_months;
begin
  u := public.compassion_auth(p_token);
  if u.role not in ('president', 'treasurer') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_year is null or p_year not between 2000 and 2100 or p_month is null or p_month not between 1 and 12 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_submitted_date), '') = '' and coalesce(btrim(p_memo), '') = '' then
    delete from public.compassion_months where year = p_year and month = p_month;
    return null;
  end if;
  insert into public.compassion_months (year, month, submitted_date, memo, updated_at)
  values (p_year, p_month, left(coalesce(btrim(p_submitted_date), ''), 20), left(coalesce(p_memo, ''), 1000), now())
  on conflict (year, month) do update
    set submitted_date = excluded.submitted_date, memo = excluded.memo, updated_at = now()
  returning * into v_row;
  return jsonb_build_object('year', v_row.year, 'month', v_row.month, 'submitted_date', v_row.submitted_date, 'memo', v_row.memo);
end $$;

create or replace function public.compassion_save_payment(
  p_token text, p_year int, p_month int, p_child_id uuid,
  p_expected_amount int, p_paid_amount int, p_status text, p_paid_date text default '', p_memo text default '')
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  v_status text;
  v_row public.compassion_payments;
begin
  u := public.compassion_auth(p_token);
  if u.role not in ('president', 'treasurer') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_year is null or p_year not between 2000 and 2100 or p_month is null or p_month not between 1 and 12 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.compassion_children where id = p_child_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if coalesce(p_expected_amount, 0) < 0 or coalesce(p_expected_amount, 0) > 10000000
     or coalesce(p_paid_amount, 0) < 0 or coalesce(p_paid_amount, 0) > 10000000 then
    raise exception 'INVALID_AMOUNT' using errcode = 'P0001';
  end if;
  v_status := coalesce(nullif(p_status, ''), 'unknown');
  if v_status not in ('paid', 'unpaid', 'unknown') then
    raise exception 'INVALID_STATUS' using errcode = 'P0001';
  end if;
  insert into public.compassion_payments (year, month, child_id, expected_amount, paid_amount, status, paid_date, memo, updated_at)
  values (p_year, p_month, p_child_id, coalesce(p_expected_amount, 0), coalesce(p_paid_amount, 0), v_status,
          left(coalesce(p_paid_date, ''), 20), left(coalesce(p_memo, ''), 1000), now())
  on conflict (year, month, child_id) do update
    set expected_amount = excluded.expected_amount, paid_amount = excluded.paid_amount, status = excluded.status,
        paid_date = excluded.paid_date, memo = excluded.memo, updated_at = now()
  returning * into v_row;
  return jsonb_build_object('year', v_row.year, 'month', v_row.month, 'child_id', v_row.child_id,
    'expected_amount', v_row.expected_amount, 'paid_amount', v_row.paid_amount, 'status', v_row.status,
    'paid_date', v_row.paid_date, 'memo', v_row.memo);
end $$;

create or replace function public.compassion_delete_payment(p_token text, p_year int, p_month int, p_child_id uuid)
returns boolean
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
begin
  u := public.compassion_auth(p_token);
  if u.role not in ('president', 'treasurer') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.compassion_payments where year = p_year and month = p_month and child_id = p_child_id;
  return found;
end $$;

-- 13) 공개 RPC: 설정 -------------------------------------------
create or replace function public.compassion_save_settings(p_token text, p_settings jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  k text;
  v jsonb;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  for k in select jsonb_object_keys(p_settings) loop
    v := p_settings -> k;
    if k not in ('org_name', 'donor_name', 'manager_org', 'monthly_goals', 'grade_rules',
                 'buildings', 'amount_options', 'years', 'staff_can_view_children') then
      raise exception 'INVALID_KEY: %', k using errcode = 'P0001';
    end if;

    if k in ('org_name', 'donor_name', 'manager_org') then
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 120 then
        raise exception 'INVALID_VALUE: %', k using errcode = 'P0001';
      end if;

    elsif k = 'monthly_goals' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) <> 12 then
        raise exception 'INVALID_VALUE: monthly_goals' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements(v) x
                  where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric < 0 or (x #>> '{}')::numeric > 10000000) then
        raise exception 'INVALID_VALUE: monthly_goals' using errcode = 'P0001';
      end if;

    elsif k = 'grade_rules' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 100 then
        raise exception 'INVALID_VALUE: grade_rules' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements(v) x
                  where jsonb_typeof(x) <> 'object'
                     or coalesce(btrim(x ->> 'grade'), '') = ''
                     or char_length(x ->> 'grade') > 30
                     or coalesce(x ->> 'from_month', '') !~ '^([1-9]|1[0-2])$'
                     or coalesce(x ->> 'before_amount', '') !~ '^[0-9]{1,8}$'
                     or coalesce(x ->> 'amount', '') !~ '^[0-9]{1,8}$'
                     or (x ->> 'before_amount')::int > 10000000
                     or (x ->> 'amount')::int > 10000000) then
        raise exception 'INVALID_VALUE: grade_rules' using errcode = 'P0001';
      end if;

    elsif k = 'buildings' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) < 1 or jsonb_array_length(v) > 20 then
        raise exception 'INVALID_VALUE: buildings' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements(v) x
                  where jsonb_typeof(x) <> 'string' or char_length(btrim(x #>> '{}')) < 1 or char_length(x #>> '{}') > 30) then
        raise exception 'INVALID_VALUE: buildings' using errcode = 'P0001';
      end if;
      if (select count(distinct btrim(x #>> '{}')) from jsonb_array_elements(v) x) <> jsonb_array_length(v) then
        raise exception 'DUPLICATE_BUILDING' using errcode = 'P0001';
      end if;

    elsif k = 'amount_options' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 50 then
        raise exception 'INVALID_VALUE: amount_options' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements(v) x
                  where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric < 0 or (x #>> '{}')::numeric > 10000000) then
        raise exception 'INVALID_VALUE: amount_options' using errcode = 'P0001';
      end if;

    elsif k = 'years' then
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) < 1 or jsonb_array_length(v) > 30 then
        raise exception 'INVALID_VALUE: years' using errcode = 'P0001';
      end if;
      if exists (select 1 from jsonb_array_elements_text(v) x
                  where x !~ '^[0-9]{4}$' or x::int < 2000 or x::int > 2100) then
        raise exception 'INVALID_VALUE: years' using errcode = 'P0001';
      end if;
      if (select count(distinct x) from jsonb_array_elements_text(v) x) <> jsonb_array_length(v) then
        raise exception 'DUPLICATE_YEAR' using errcode = 'P0001';
      end if;

    elsif k = 'staff_can_view_children' then
      if jsonb_typeof(v) <> 'boolean' then
        raise exception 'INVALID_VALUE: staff_can_view_children' using errcode = 'P0001';
      end if;
    end if;

    insert into public.compassion_settings (key, value, updated_at) values (k, v, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end loop;

  return public.compassion_settings_json();
end $$;

create or replace function public.compassion_rename_building(p_token text, p_old text, p_new text)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  v_old text;
  v_new text;
  blds jsonb;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_old := btrim(coalesce(p_old, ''));
  v_new := btrim(coalesce(p_new, ''));
  if v_old = v_new then return public.compassion_settings_json(); end if;
  if char_length(v_new) < 1 or char_length(v_new) > 30 then
    raise exception 'INVALID_BUILDING' using errcode = 'P0001';
  end if;
  select value into blds from public.compassion_settings where key = 'buildings';
  if not exists (select 1 from jsonb_array_elements_text(blds) e where e = v_old) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements_text(blds) e where e = v_new) then
    raise exception 'DUPLICATE_BUILDING' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.compassion_records a
              join public.compassion_records b on a.year = b.year and a.month = b.month
             where a.building = v_old and b.building = v_new) then
    raise exception 'CONFLICT' using errcode = 'P0001';
  end if;
  update public.compassion_settings
     set value = (select jsonb_agg(case when e = v_old then v_new else e end) from jsonb_array_elements_text(blds) e),
         updated_at = now()
   where key = 'buildings';
  update public.compassion_records set building = v_new, updated_at = now() where building = v_old;
  update public.compassion_children set building = v_new, updated_at = now() where building = v_old;
  return public.compassion_settings_json();
end $$;

-- 14) 공개 RPC: 스냅샷 -----------------------------------------
create or replace function public.compassion_save_snapshot(
  p_token text, p_year int, p_month int, p_label text, p_summary jsonb, p_payload jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  r public.compassion_snapshots;
begin
  u := public.compassion_auth(p_token);
  if u.role not in ('president', 'treasurer') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_year is null or p_year not between 2000 and 2100 or p_month is null or p_month not between 1 and 12 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.compassion_snapshots (year, month, label, summary, payload, created_by)
  values (p_year, p_month, left(coalesce(p_label, ''), 200),
          coalesce(p_summary, '{}'::jsonb), coalesce(p_payload, '{}'::jsonb),
          coalesce(nullif(u.display_name, ''), u.username))
  returning * into r;
  return jsonb_build_object('id', r.id, 'year', r.year, 'month', r.month, 'label', r.label,
    'summary', r.summary, 'created_by', r.created_by, 'created_at', r.created_at);
end $$;

create or replace function public.compassion_get_snapshot(p_token text, p_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  r public.compassion_snapshots;
begin
  u := public.compassion_auth(p_token);
  select * into r from public.compassion_snapshots where id = p_id;
  if r.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', r.id, 'year', r.year, 'month', r.month, 'label', r.label,
    'summary', r.summary, 'payload', r.payload, 'created_by', r.created_by, 'created_at', r.created_at);
end $$;

create or replace function public.compassion_delete_snapshot(p_token text, p_id uuid)
returns boolean
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.compassion_snapshots where id = p_id;
  return found;
end $$;

-- 15) 공개 RPC: 계정 / 권한 ------------------------------------
create or replace function public.compassion_user_save(p_token text, p_user jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  r public.compassion_users;
  v_id uuid;
  v_username text;
  v_dname text;
  v_role text;
  v_active boolean;
  v_pw text;
  n_pres int;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_user is null or jsonb_typeof(p_user) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_role := coalesce(p_user ->> 'role', '');
  if v_role not in ('president', 'treasurer', 'staff') then
    raise exception 'INVALID_ROLE' using errcode = 'P0001';
  end if;
  v_dname := btrim(coalesce(p_user ->> 'display_name', ''));
  if char_length(v_dname) > 60 then raise exception 'INVALID_NAME' using errcode = 'P0001'; end if;
  v_active := case when p_user ? 'active' then (p_user ->> 'active')::boolean else true end;
  v_pw := nullif(coalesce(p_user ->> 'password', ''), '');

  if nullif(p_user ->> 'id', '') is not null then
    begin v_id := (p_user ->> 'id')::uuid; exception when others then raise exception 'BAD_ID' using errcode = 'P0001'; end;
    select * into r from public.compassion_users where id = v_id for update;
    if r.id is null then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
    if v_pw is not null and (char_length(v_pw) < 4 or char_length(v_pw) > 64) then
      raise exception 'WEAK_PASSWORD' using errcode = 'P0001';
    end if;
    if r.role = 'president' and r.active and (v_role <> 'president' or not v_active) then
      select count(*) into n_pres from public.compassion_users
       where role = 'president' and active and id <> r.id;
      if n_pres = 0 then raise exception 'LAST_PRESIDENT' using errcode = 'P0001'; end if;
    end if;
    update public.compassion_users
       set display_name = coalesce(nullif(v_dname, ''), display_name),
           role = v_role,
           active = v_active,
           pass_hash = case when v_pw is not null then extensions.crypt(v_pw, extensions.gen_salt('bf', 10)) else pass_hash end,
           updated_at = now()
     where id = v_id
     returning * into r;
    if v_pw is not null then
      delete from public.compassion_sessions where user_id = v_id and token <> coalesce(p_token, '');
    end if;
    if not v_active then
      delete from public.compassion_sessions where user_id = v_id;
    end if;
  else
    v_username := lower(btrim(coalesce(p_user ->> 'username', '')));
    if v_username !~ '^[a-z0-9_.-]{3,30}$' then
      raise exception 'INVALID_USERNAME' using errcode = 'P0001';
    end if;
    if v_pw is null or char_length(v_pw) < 4 or char_length(v_pw) > 64 then
      raise exception 'WEAK_PASSWORD' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.compassion_users where username = v_username) then
      raise exception 'DUPLICATE_USERNAME' using errcode = 'P0001';
    end if;
    insert into public.compassion_users (username, display_name, role, pass_hash, active)
    values (v_username, coalesce(nullif(v_dname, ''), v_username), v_role,
            extensions.crypt(v_pw, extensions.gen_salt('bf', 10)), v_active)
    returning * into r;
  end if;

  return jsonb_build_object('id', r.id, 'username', r.username, 'display_name', r.display_name, 'role', r.role,
    'active', r.active, 'created_at', r.created_at, 'updated_at', r.updated_at);
end $$;

create or replace function public.compassion_user_delete(p_token text, p_id uuid)
returns boolean
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  r public.compassion_users;
  n_pres int;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_id = u.id then
    raise exception 'CANNOT_DELETE_SELF' using errcode = 'P0001';
  end if;
  select * into r from public.compassion_users where id = p_id;
  if r.id is null then return false; end if;
  if r.role = 'president' and r.active then
    select count(*) into n_pres from public.compassion_users
     where role = 'president' and active and id <> p_id;
    if n_pres = 0 then raise exception 'LAST_PRESIDENT' using errcode = 'P0001'; end if;
  end if;
  delete from public.compassion_users where id = p_id;
  return found;
end $$;

create or replace function public.compassion_change_password(p_token text, p_old text, p_new text)
returns boolean
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  r public.compassion_users;
begin
  u := public.compassion_auth(p_token);
  if char_length(coalesce(p_new, '')) < 4 or char_length(p_new) > 64 then
    raise exception 'WEAK_PASSWORD' using errcode = 'P0001';
  end if;
  select * into r from public.compassion_users where id = u.id;
  if r.pass_hash <> extensions.crypt(coalesce(p_old, ''), r.pass_hash) then
    raise exception 'WRONG_PASSWORD' using errcode = 'P0001';
  end if;
  update public.compassion_users
     set pass_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now()
   where id = u.id;
  delete from public.compassion_sessions where user_id = u.id and token <> p_token;
  return true;
end $$;

-- 16) 공개 RPC: 백업 / 복원 ------------------------------------
create or replace function public.compassion_backup(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'format', 'compassion-backup-v2',
    'exported_at', now(),
    'settings', public.compassion_settings_json(),
    'children', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at) from public.compassion_children c), '[]'::jsonb),
    'records', coalesce((select jsonb_agg(to_jsonb(r) order by r.year, r.month, r.building) from public.compassion_records r), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.year, m.month) from public.compassion_months m), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.year, p.month, p.child_id) from public.compassion_payments p), '[]'::jsonb),
    'snapshots', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at) from public.compassion_snapshots s), '[]'::jsonb),
    'users', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'username', username, 'display_name', display_name, 'role', role, 'active', active)) from public.compassion_users), '[]'::jsonb)
  );
end $$;

create or replace function public.compassion_restore(p_token text, p_data jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare
  u public.compassion_users;
  k text;
  x jsonb;
  n_c int := 0; n_r int := 0; n_m int := 0; n_p int := 0; n_s int := 0;
begin
  u := public.compassion_auth(p_token);
  if u.role <> 'president' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_data ? 'format' and coalesce(p_data ->> 'format', '') not in ('compassion-backup-v2') then
    raise exception 'INVALID_FORMAT' using errcode = 'P0001';
  end if;

  if p_data ? 'settings' and jsonb_typeof(p_data -> 'settings') = 'object' then
    for k in select jsonb_object_keys(p_data -> 'settings') loop
      if k in ('org_name', 'donor_name', 'manager_org', 'monthly_goals', 'grade_rules',
               'buildings', 'amount_options', 'years', 'staff_can_view_children') then
        insert into public.compassion_settings (key, value, updated_at)
        values (k, p_data -> 'settings' -> k, now())
        on conflict (key) do update set value = excluded.value, updated_at = now();
      end if;
    end loop;
  end if;

  -- (Supabase pg_safeupdate: WHERE 없는 DELETE 금지 → where 절 필수)
  delete from public.compassion_payments where id is not null;
  delete from public.compassion_records where id is not null;
  delete from public.compassion_months where year is not null;
  delete from public.compassion_snapshots where id is not null;
  delete from public.compassion_children where id is not null;

  for x in select value from jsonb_array_elements(coalesce(p_data -> 'children', '[]'::jsonb)) loop
    insert into public.compassion_children
      (id, name, building, grade, sponsor_child_name, start_date, monthly_amount, status, notes, photo_data, letters, created_at, updated_at)
    values (
      coalesce(nullif(x ->> 'id', '')::uuid, gen_random_uuid()),
      left(coalesce(nullif(btrim(x ->> 'name'), ''), '이름 없음'), 80),
      coalesce(x ->> 'building', ''),
      coalesce(x ->> 'grade', ''),
      coalesce(x ->> 'sponsor_child_name', ''),
      coalesce(x ->> 'start_date', ''),
      case when nullif(x ->> 'monthly_amount', '') is not null and x ->> 'monthly_amount' <> 'null'
           then (x ->> 'monthly_amount')::int else null end,
      case when coalesce(x ->> 'status', '') in ('참여중', '중단', '졸업') then x ->> 'status'
           when x ->> 'status' = '후원중' then '참여중'
           when x ->> 'status' = '종료' then '중단'
           else '참여중' end,
      coalesce(x ->> 'notes', x ->> 'memo', ''),
      coalesce(x ->> 'photo_data', ''),
      coalesce(x -> 'letters', '[]'::jsonb),
      coalesce((x ->> 'created_at')::timestamptz, now()),
      coalesce((x ->> 'updated_at')::timestamptz, now())
    );
    n_c := n_c + 1;
  end loop;

  for x in select value from jsonb_array_elements(coalesce(p_data -> 'records', '[]'::jsonb)) loop
    insert into public.compassion_records (year, month, building, checked, amount, paid_date, status, memo, updated_at)
    values (
      (x ->> 'year')::int, (x ->> 'month')::int, btrim(x ->> 'building'),
      coalesce((x ->> 'checked')::boolean, false), coalesce((x ->> 'amount')::int, 0),
      coalesce(x ->> 'paid_date', ''),
      case when coalesce(x ->> 'status', '') in ('paid', 'unpaid', 'unknown') then x ->> 'status' else 'unknown' end,
      coalesce(x ->> 'memo', ''),
      coalesce((x ->> 'updated_at')::timestamptz, now())
    )
    on conflict (year, month, building) do update
      set checked = excluded.checked, amount = excluded.amount, paid_date = excluded.paid_date,
          status = excluded.status, memo = excluded.memo, updated_at = excluded.updated_at;
    n_r := n_r + 1;
  end loop;

  for x in select value from jsonb_array_elements(coalesce(p_data -> 'months', '[]'::jsonb)) loop
    insert into public.compassion_months (year, month, submitted_date, memo, updated_at)
    values ((x ->> 'year')::int, (x ->> 'month')::int, coalesce(x ->> 'submitted_date', ''), coalesce(x ->> 'memo', ''),
            coalesce((x ->> 'updated_at')::timestamptz, now()))
    on conflict (year, month) do update
      set submitted_date = excluded.submitted_date, memo = excluded.memo, updated_at = excluded.updated_at;
    n_m := n_m + 1;
  end loop;

  for x in select value from jsonb_array_elements(coalesce(p_data -> 'payments', '[]'::jsonb)) loop
    if x ? 'child_id' and exists (select 1 from public.compassion_children where id = (x ->> 'child_id')::uuid) then
      insert into public.compassion_payments (year, month, child_id, expected_amount, paid_amount, status, paid_date, memo, updated_at)
      values (
        (x ->> 'year')::int, (x ->> 'month')::int, (x ->> 'child_id')::uuid,
        coalesce((x ->> 'expected_amount')::int, 0), coalesce((x ->> 'paid_amount')::int, 0),
        case when coalesce(x ->> 'status', '') in ('paid', 'unpaid', 'unknown') then x ->> 'status' else 'unknown' end,
        coalesce(x ->> 'paid_date', ''), coalesce(x ->> 'memo', ''),
        coalesce((x ->> 'updated_at')::timestamptz, now())
      )
      on conflict (year, month, child_id) do update
        set expected_amount = excluded.expected_amount, paid_amount = excluded.paid_amount, status = excluded.status,
            paid_date = excluded.paid_date, memo = excluded.memo, updated_at = excluded.updated_at;
      n_p := n_p + 1;
    end if;
  end loop;

  for x in select value from jsonb_array_elements(coalesce(p_data -> 'snapshots', '[]'::jsonb)) loop
    insert into public.compassion_snapshots (id, year, month, label, summary, payload, created_by, created_at)
    values (
      coalesce(nullif(x ->> 'id', '')::uuid, gen_random_uuid()),
      (x ->> 'year')::int, (x ->> 'month')::int, coalesce(x ->> 'label', ''),
      coalesce(x -> 'summary', '{}'::jsonb), coalesce(x -> 'payload', '{}'::jsonb),
      coalesce(x ->> 'created_by', ''), coalesce((x ->> 'created_at')::timestamptz, now())
    );
    n_s := n_s + 1;
  end loop;

  return jsonb_build_object('ok', true, 'children', n_c, 'records', n_r, 'months', n_m, 'payments', n_p, 'snapshots', n_s);
end $$;

-- 17) 함수 실행 권한 -------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'compassion_%'
  loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
  end loop;
end $$;

grant execute on function public.compassion_login(text, text)            to anon, authenticated;
grant execute on function public.compassion_logout(text)                 to anon, authenticated;
grant execute on function public.compassion_me(text)                     to anon, authenticated;
grant execute on function public.compassion_bootstrap(text)              to anon, authenticated;
grant execute on function public.compassion_get_photo(text, uuid)        to anon, authenticated;
grant execute on function public.compassion_save_child(text, jsonb)      to anon, authenticated;
grant execute on function public.compassion_delete_child(text, uuid)     to anon, authenticated;
grant execute on function public.compassion_save_record(text, integer, integer, text, boolean, integer, text, text, text) to anon, authenticated;
grant execute on function public.compassion_save_month(text, integer, integer, text, text) to anon, authenticated;
grant execute on function public.compassion_save_payment(text, integer, integer, uuid, integer, integer, text, text, text) to anon, authenticated;
grant execute on function public.compassion_delete_payment(text, integer, integer, uuid) to anon, authenticated;
grant execute on function public.compassion_save_settings(text, jsonb)   to anon, authenticated;
grant execute on function public.compassion_rename_building(text, text, text) to anon, authenticated;
grant execute on function public.compassion_save_snapshot(text, integer, integer, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.compassion_get_snapshot(text, uuid)     to anon, authenticated;
grant execute on function public.compassion_delete_snapshot(text, uuid)  to anon, authenticated;
grant execute on function public.compassion_user_save(text, jsonb)       to anon, authenticated;
grant execute on function public.compassion_user_delete(text, uuid)      to anon, authenticated;
grant execute on function public.compassion_change_password(text, text, text) to anon, authenticated;
grant execute on function public.compassion_backup(text)                 to anon, authenticated;
grant execute on function public.compassion_restore(text, jsonb)         to anon, authenticated;

-- 18) 초기 계정 3개 (없을 때만) --------------------------------
insert into public.compassion_users (username, display_name, role, pass_hash, active) values
  ('president', '회장', 'president', extensions.crypt('2027', extensions.gen_salt('bf', 10)), true),
  ('treasurer', '회계', 'treasurer', extensions.crypt('2028', extensions.gen_salt('bf', 10)), true),
  ('staff', '담당 관리자', 'staff', extensions.crypt('2029', extensions.gen_salt('bf', 10)), true)
on conflict (username) do nothing;
