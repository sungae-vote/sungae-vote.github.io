-- ============================================================
-- 성애원 컴패션 관리 앱 · compassion_* (doc-manager-cloud, cscpxqyvtdypttyrlfrz)
-- ------------------------------------------------------------
-- 기존 dm_* / council_documents / vote_* / hub_* / agenda_* / sc_* 표·버킷·PIN 은
-- 절대 건드리지 않습니다. 이 파일은 compassion_* 객체만 만듭니다.
-- 재실행 안전 (if not exists / create or replace).
--
-- 보안 원칙
--   * 네 표 모두 RLS ON, anon/authenticated/public 직접 권한 전면 회수
--   * 모든 읽기/쓰기는 PIN(sha256 해시)을 검증하는 SECURITY DEFINER RPC 로만
--   * 아동 사진은 비공개 핀 뒤의 compassion_children.photo_data(리사이즈 JPEG data URL)
--     에만 보관 (공개 버킷/공개 URL 없음)
-- ============================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- 1) 설정 (key / jsonb value) -----------------------------------
create table if not exists public.compassion_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2) 월별·동별 확인 기록 ---------------------------------------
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

-- 3) 월별 제출일자·메모 -----------------------------------------
create table if not exists public.compassion_months (
  year           int  not null check (year between 2000 and 2100),
  month          int  not null check (month between 1 and 12),
  submitted_date text not null default '',
  memo           text not null default '',
  updated_at     timestamptz not null default now(),
  primary key (year, month)
);

-- 4) 후원 아동 개인 정보 -----------------------------------------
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
  status     text not null default '후원중' check (status in ('후원중', '종료')),
  photo_data text not null default '',
  memo       text not null default '',
  letters    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 초기 설정값 (이미 있으면 그대로 둠) ----------------------------
insert into public.compassion_settings (key, value) values
  ('admin_pin_hash', to_jsonb(encode(digest('2027', 'sha256'), 'hex'))),
  ('org_name', to_jsonb('한국컴패션'::text)),
  ('donor_name', to_jsonb('사회복지 법인 성애원 (아동자치회)'::text)),
  ('monthly_goal', to_jsonb(50000)),
  ('buildings', '["A동","B동","C동","D동","E동","F동"]'::jsonb),
  ('amount_options', '[0,5000,10000,15000,20000,25000,30000,50000]'::jsonb),
  ('years', '[2026,2027]'::jsonb)
on conflict (key) do nothing;

-- 권한 회수 · RLS ------------------------------------------------
revoke all on public.compassion_settings from anon, authenticated, public;
revoke all on public.compassion_records  from anon, authenticated, public;
revoke all on public.compassion_months   from anon, authenticated, public;
revoke all on public.compassion_children from anon, authenticated, public;

alter table public.compassion_settings enable row level security;
alter table public.compassion_records  enable row level security;
alter table public.compassion_months   enable row level security;
alter table public.compassion_children enable row level security;
-- anon 용 RLS 정책 없음 → 표 직접 접근 불가. 아래 SECURITY DEFINER RPC 로만 동작.

-- 내부 도우미 (anon 에게 실행 권한 없음) -------------------------
create or replace function public.compassion_pin_ok(p_pin text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(
    (select (value #>> '{}') = encode(digest(coalesce(p_pin, ''), 'sha256'), 'hex')
       from public.compassion_settings
      where key = 'admin_pin_hash'),
    false
  );
$$;

create or replace function public.compassion_settings_json()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'org_name',       coalesce((select value #>> '{}' from public.compassion_settings where key = 'org_name'), '한국컴패션'),
    'donor_name',     coalesce((select value #>> '{}' from public.compassion_settings where key = 'donor_name'), '사회복지 법인 성애원 (아동자치회)'),
    'monthly_goal',   coalesce((select (value #>> '{}')::int from public.compassion_settings where key = 'monthly_goal'), 50000),
    'buildings',      coalesce((select value from public.compassion_settings where key = 'buildings'), '["A동","B동","C동","D동","E동","F동"]'::jsonb),
    'amount_options', coalesce((select value from public.compassion_settings where key = 'amount_options'), '[0,5000,10000,15000,20000,25000,30000,50000]'::jsonb),
    'years',          coalesce((select value from public.compassion_settings where key = 'years'), '[2026,2027]'::jsonb)
  );
$$;

revoke all on function public.compassion_pin_ok(text) from public, anon, authenticated;
revoke all on function public.compassion_settings_json() from public, anon, authenticated;

-- 공개 RPC: PIN 확인 ----------------------------------------------
create or replace function public.compassion_verify_pin(p_pin text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select public.compassion_pin_ok(p_pin);
$$;

-- 공개 RPC: 전체 읽기 (설정·확인표·월·아동 요약; 사진 본문 제외) ----
create or replace function public.compassion_get_all(p_pin text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'settings', public.compassion_settings_json(),
    'records', coalesce((
      select jsonb_agg(jsonb_build_object(
        'year', year, 'month', month, 'building', building,
        'checked', checked, 'amount', amount, 'updated_at', updated_at
      ) order by year, month, building)
      from public.compassion_records
    ), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
        'year', year, 'month', month, 'submitted_date', submitted_date,
        'memo', memo, 'updated_at', updated_at
      ) order by year, month)
      from public.compassion_months
    ), '[]'::jsonb),
    'children', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'child_code', child_code, 'name', name, 'country', country,
        'birth_date', birth_date, 'gender', gender, 'school', school, 'hobby', hobby,
        'start_date', start_date, 'status', status, 'memo', memo, 'letters', letters,
        'has_photo', (photo_data <> ''),
        'photo_ver', case when photo_data <> '' then md5(photo_data) else '' end,
        'created_at', created_at, 'updated_at', updated_at
      ) order by created_at, name)
      from public.compassion_children
    ), '[]'::jsonb),
    'server_time', now()
  );
end;
$$;

-- 공개 RPC: 아동 사진 1장 (리사이즈 JPEG data URL) ------------------
create or replace function public.compassion_get_photo(p_pin text, p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v text;
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  select photo_data into v from public.compassion_children where id = p_id;
  return coalesce(v, '');
end;
$$;

-- 공개 RPC: 확인표 칸 저장 (체크 + 금액) ----------------------------
create or replace function public.compassion_save_record(
  p_pin text, p_year int, p_month int, p_building text, p_checked boolean, p_amount int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_building text := btrim(coalesce(p_building, ''));
  v_checked  boolean := coalesce(p_checked, false);
  v_amount   int := coalesce(p_amount, 0);
  v_row public.compassion_records;
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception '연도 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if p_month is null or p_month < 1 or p_month > 12 then
    raise exception '월 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if char_length(v_building) < 1 or char_length(v_building) > 30 then
    raise exception '동 이름이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if v_amount < 0 or v_amount > 10000000 then
    raise exception '금액이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  insert into public.compassion_records (year, month, building, checked, amount, updated_at)
  values (p_year, p_month, v_building, v_checked, v_amount, now())
  on conflict (year, month, building) do update
    set checked = excluded.checked, amount = excluded.amount, updated_at = now()
  returning * into v_row;
  return jsonb_build_object(
    'year', v_row.year, 'month', v_row.month, 'building', v_row.building,
    'checked', v_row.checked, 'amount', v_row.amount, 'updated_at', v_row.updated_at
  );
end;
$$;

-- 공개 RPC: 월 제출일자·메모 저장 ------------------------------------
create or replace function public.compassion_save_month(
  p_pin text, p_year int, p_month int, p_submitted_date text, p_memo text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date text := btrim(coalesce(p_submitted_date, ''));
  v_memo text := coalesce(p_memo, '');
  v_row  public.compassion_months;
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception '연도 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if p_month is null or p_month < 1 or p_month > 12 then
    raise exception '월 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if char_length(v_memo) > 1000 then
    raise exception '메모는 1000자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;
  if v_date <> '' then
    if v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception '날짜는 YYYY-MM-DD 형식으로 입력해 주세요.' using errcode = 'P0001';
    end if;
    begin
      perform v_date::date;
    exception when others then
      raise exception '날짜가 올바르지 않습니다.' using errcode = 'P0001';
    end;
  end if;
  if v_date = '' and v_memo = '' then
    delete from public.compassion_months where year = p_year and month = p_month;
    return null;
  end if;
  insert into public.compassion_months (year, month, submitted_date, memo, updated_at)
  values (p_year, p_month, v_date, v_memo, now())
  on conflict (year, month) do update
    set submitted_date = excluded.submitted_date, memo = excluded.memo, updated_at = now()
  returning * into v_row;
  return jsonb_build_object(
    'year', v_row.year, 'month', v_row.month,
    'submitted_date', v_row.submitted_date, 'memo', v_row.memo, 'updated_at', v_row.updated_at
  );
end;
$$;

-- 공개 RPC: 아동 등록/수정 ------------------------------------------
create or replace function public.compassion_save_child(p_pin text, p_child jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id_text text := btrim(coalesce(p_child->>'id', ''));
  v_id      uuid;
  v_name    text := btrim(coalesce(p_child->>'name', ''));
  v_status  text := coalesce(nullif(btrim(coalesce(p_child->>'status', '')), ''), '후원중');
  v_photo   text := coalesce(p_child->>'photo_data', '');
  v_letters jsonb := case when jsonb_typeof(p_child->'letters') = 'array' then p_child->'letters' else '[]'::jsonb end;
  v_row public.compassion_children;
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if char_length(v_name) < 1 then
    raise exception '아동 이름을 입력해 주세요.' using errcode = 'P0001';
  end if;
  if char_length(v_name) > 80 then
    raise exception '아동 이름은 80자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;
  if v_status not in ('후원중', '종료') then
    raise exception '상태 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if char_length(v_photo) > 1500000 then
    raise exception '사진 용량이 너무 큽니다. 더 작은 사진을 선택해 주세요.' using errcode = 'P0001';
  end if;
  if v_photo <> '' and v_photo not like 'data:image/%' then
    raise exception '사진 형식이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_letters) > 300 then
    raise exception '편지 기록은 300개까지 저장할 수 있습니다.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_child->>'child_code', '')) > 40
     or char_length(coalesce(p_child->>'country', '')) > 60
     or char_length(coalesce(p_child->>'gender', '')) > 20
     or char_length(coalesce(p_child->>'school', '')) > 100
     or char_length(coalesce(p_child->>'hobby', '')) > 300
     or char_length(coalesce(p_child->>'memo', '')) > 5000
     or char_length(coalesce(p_child->>'birth_date', '')) > 10
     or char_length(coalesce(p_child->>'start_date', '')) > 10 then
    raise exception '입력값이 너무 깁니다.' using errcode = 'P0001';
  end if;

  if v_id_text <> '' then
    if v_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception '아동 ID가 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    v_id := v_id_text::uuid;
  else
    v_id := gen_random_uuid();
  end if;

  insert into public.compassion_children
    (id, child_code, name, country, birth_date, gender, school, hobby, start_date, status, photo_data, memo, letters, created_at, updated_at)
  values
    (v_id, btrim(coalesce(p_child->>'child_code', '')), v_name,
     btrim(coalesce(p_child->>'country', '')), btrim(coalesce(p_child->>'birth_date', '')),
     btrim(coalesce(p_child->>'gender', '')), btrim(coalesce(p_child->>'school', '')),
     btrim(coalesce(p_child->>'hobby', '')), btrim(coalesce(p_child->>'start_date', '')),
     v_status, v_photo, coalesce(p_child->>'memo', ''), v_letters, now(), now())
  on conflict (id) do update set
    child_code = excluded.child_code, name = excluded.name, country = excluded.country,
    birth_date = excluded.birth_date, gender = excluded.gender, school = excluded.school,
    hobby = excluded.hobby, start_date = excluded.start_date, status = excluded.status,
    photo_data = excluded.photo_data, memo = excluded.memo, letters = excluded.letters,
    updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id, 'child_code', v_row.child_code, 'name', v_row.name, 'country', v_row.country,
    'birth_date', v_row.birth_date, 'gender', v_row.gender, 'school', v_row.school, 'hobby', v_row.hobby,
    'start_date', v_row.start_date, 'status', v_row.status, 'memo', v_row.memo, 'letters', v_row.letters,
    'has_photo', (v_row.photo_data <> ''),
    'photo_ver', case when v_row.photo_data <> '' then md5(v_row.photo_data) else '' end,
    'created_at', v_row.created_at, 'updated_at', v_row.updated_at
  );
end;
$$;

-- 공개 RPC: 아동 삭제 ------------------------------------------------
create or replace function public.compassion_delete_child(p_pin text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  delete from public.compassion_children where id = p_id;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- 공개 RPC: 설정 저장 (보낸 키만 갱신, PIN 해시는 건드리지 않음) -------
create or replace function public.compassion_save_settings(p_pin text, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_txt   text;
  v_int   int;
  v_arr   jsonb;
  v_texts text[];
  v_nums  int[];
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception '설정 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;

  if p_settings ? 'org_name' then
    v_txt := btrim(coalesce(p_settings->>'org_name', ''));
    if char_length(v_txt) < 1 or char_length(v_txt) > 80 then
      raise exception '기관명은 1~80자로 입력해 주세요.' using errcode = 'P0001';
    end if;
    insert into public.compassion_settings (key, value, updated_at) values ('org_name', to_jsonb(v_txt), now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  if p_settings ? 'donor_name' then
    v_txt := btrim(coalesce(p_settings->>'donor_name', ''));
    if char_length(v_txt) < 1 or char_length(v_txt) > 120 then
      raise exception '기부자명은 1~120자로 입력해 주세요.' using errcode = 'P0001';
    end if;
    insert into public.compassion_settings (key, value, updated_at) values ('donor_name', to_jsonb(v_txt), now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  if p_settings ? 'monthly_goal' then
    if jsonb_typeof(p_settings->'monthly_goal') <> 'number' then
      raise exception '매월 기부금은 숫자로 입력해 주세요.' using errcode = 'P0001';
    end if;
    v_int := round((p_settings->>'monthly_goal')::numeric)::int;
    if v_int < 0 or v_int > 100000000 then
      raise exception '매월 기부금이 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    insert into public.compassion_settings (key, value, updated_at) values ('monthly_goal', to_jsonb(v_int), now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  if p_settings ? 'buildings' then
    v_arr := p_settings->'buildings';
    if jsonb_typeof(v_arr) <> 'array' then
      raise exception '동 목록 형식이 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    if jsonb_array_length(v_arr) < 1 or jsonb_array_length(v_arr) > 20 then
      raise exception '동은 1~20개까지 둘 수 있습니다.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(btrim(e)), '{}') into v_texts
      from jsonb_array_elements_text(v_arr) as e;
    if exists (select 1 from unnest(v_texts) as x where char_length(x) < 1 or char_length(x) > 20) then
      raise exception '동 이름은 1~20자로 입력해 주세요.' using errcode = 'P0001';
    end if;
    if (select count(distinct x) from unnest(v_texts) as x) <> array_length(v_texts, 1) then
      raise exception '동 이름이 겹칩니다.' using errcode = 'P0001';
    end if;
    v_arr := (select jsonb_agg(x order by ord) from unnest(v_texts) with ordinality as t(x, ord));
    insert into public.compassion_settings (key, value, updated_at) values ('buildings', v_arr, now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  if p_settings ? 'amount_options' then
    v_arr := p_settings->'amount_options';
    if jsonb_typeof(v_arr) <> 'array' then
      raise exception '금액 선택지 형식이 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    if jsonb_array_length(v_arr) < 1 or jsonb_array_length(v_arr) > 40 then
      raise exception '금액 선택지는 1~40개까지 둘 수 있습니다.' using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v_arr) as e where jsonb_typeof(e) <> 'number') then
      raise exception '금액은 숫자로 입력해 주세요.' using errcode = 'P0001';
    end if;
    v_nums := array(
      select distinct round((e #>> '{}')::numeric)::int
        from jsonb_array_elements(v_arr) as e
       where round((e #>> '{}')::numeric) between 0 and 100000000
       order by 1
    );
    if coalesce(array_length(v_nums, 1), 0) < 1 then
      raise exception '금액 선택지가 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    v_arr := to_jsonb(v_nums);
    insert into public.compassion_settings (key, value, updated_at) values ('amount_options', v_arr, now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  if p_settings ? 'years' then
    v_arr := p_settings->'years';
    if jsonb_typeof(v_arr) <> 'array' then
      raise exception '연도 목록 형식이 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    if jsonb_array_length(v_arr) < 1 or jsonb_array_length(v_arr) > 20 then
      raise exception '연도는 1~20개까지 둘 수 있습니다.' using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v_arr) as e where jsonb_typeof(e) <> 'number') then
      raise exception '연도는 숫자로 입력해 주세요.' using errcode = 'P0001';
    end if;
    v_nums := array(
      select distinct round((e #>> '{}')::numeric)::int
        from jsonb_array_elements(v_arr) as e
       where round((e #>> '{}')::numeric) between 2000 and 2100
       order by 1
    );
    if coalesce(array_length(v_nums, 1), 0) < 1 then
      raise exception '연도가 올바르지 않습니다.' using errcode = 'P0001';
    end if;
    v_arr := to_jsonb(v_nums);
    insert into public.compassion_settings (key, value, updated_at) values ('years', v_arr, now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  return public.compassion_settings_json();
end;
$$;

-- 공개 RPC: 관리자 PIN 변경 ------------------------------------------
create or replace function public.compassion_change_pin(p_pin text, p_new_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_new text := btrim(coalesce(p_new_pin, ''));
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if v_new !~ '^[0-9]{4,8}$' then
    raise exception '새 PIN은 숫자 4~8자리로 입력해 주세요.' using errcode = 'P0001';
  end if;
  insert into public.compassion_settings (key, value, updated_at)
  values ('admin_pin_hash', to_jsonb(encode(digest(v_new, 'sha256'), 'hex')), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return true;
end;
$$;

-- 공개 RPC: 동 이름 변경 (기존 기록의 동 이름도 함께 옮김) -----------------
create or replace function public.compassion_rename_building(p_pin text, p_old text, p_new text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old text := btrim(coalesce(p_old, ''));
  v_new text := btrim(coalesce(p_new, ''));
  v_arr jsonb;
begin
  if not public.compassion_pin_ok(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if char_length(v_new) < 1 or char_length(v_new) > 20 then
    raise exception '동 이름은 1~20자로 입력해 주세요.' using errcode = 'P0001';
  end if;
  v_arr := coalesce(
    (select value from public.compassion_settings where key = 'buildings'),
    '["A동","B동","C동","D동","E동","F동"]'::jsonb
  );
  if v_old = v_new then
    return public.compassion_settings_json();
  end if;
  if not exists (select 1 from jsonb_array_elements_text(v_arr) as x where x = v_old) then
    raise exception '바꾸려는 동이 목록에 없습니다.' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements_text(v_arr) as x where x = v_new) then
    raise exception '같은 이름의 동이 이미 있습니다.' using errcode = 'P0001';
  end if;

  delete from public.compassion_records r
   where r.building = v_old
     and exists (select 1 from public.compassion_records r2
                  where r2.building = v_new and r2.year = r.year and r2.month = r.month);
  update public.compassion_records set building = v_new, updated_at = now() where building = v_old;

  v_arr := (
    select jsonb_agg(case when x = v_old then v_new else x end order by ord)
      from jsonb_array_elements_text(v_arr) with ordinality as t(x, ord)
  );
  insert into public.compassion_settings (key, value, updated_at) values ('buildings', v_arr, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();

  return public.compassion_settings_json();
end;
$$;

-- RPC 실행 권한: 공개 함수만 anon/authenticated 에게 ------------------
revoke all on function public.compassion_verify_pin(text) from public;
revoke all on function public.compassion_get_all(text) from public;
revoke all on function public.compassion_get_photo(text, uuid) from public;
revoke all on function public.compassion_save_record(text, int, int, text, boolean, int) from public;
revoke all on function public.compassion_save_month(text, int, int, text, text) from public;
revoke all on function public.compassion_save_child(text, jsonb) from public;
revoke all on function public.compassion_delete_child(text, uuid) from public;
revoke all on function public.compassion_save_settings(text, jsonb) from public;
revoke all on function public.compassion_change_pin(text, text) from public;
revoke all on function public.compassion_rename_building(text, text, text) from public;

grant execute on function public.compassion_verify_pin(text) to anon, authenticated;
grant execute on function public.compassion_get_all(text) to anon, authenticated;
grant execute on function public.compassion_get_photo(text, uuid) to anon, authenticated;
grant execute on function public.compassion_save_record(text, int, int, text, boolean, int) to anon, authenticated;
grant execute on function public.compassion_save_month(text, int, int, text, text) to anon, authenticated;
grant execute on function public.compassion_save_child(text, jsonb) to anon, authenticated;
grant execute on function public.compassion_delete_child(text, uuid) to anon, authenticated;
grant execute on function public.compassion_save_settings(text, jsonb) to anon, authenticated;
grant execute on function public.compassion_change_pin(text, text) to anon, authenticated;
grant execute on function public.compassion_rename_building(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
