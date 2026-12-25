-- ============================================================
-- 자치회 안건 제출 · agenda_* 표 (doc-manager-cloud)
-- 프로젝트: cscpxqyvtdypttyrlfrz (서울 리전)
-- 기존 hub_* / dm_* / council_documents / vote_* / sc_* 표는 건드리지 않습니다.
-- 재실행 안전(if not exists / create or replace).
--
-- 구조
--   * agenda_submissions : 제출된 안건 (공개 INSERT 는 agenda_submit() RPC 로만)
--   * agenda_settings    : 앱 제목 · 제출 버튼 문구 · 안내 문구 · 관리자 PIN 해시
--   * anon 은 표에 직접 접근할 수 없고(권한 회수 + RLS 정책 없음),
--     공개 RPC(제출·설정 읽기)와 관리자 PIN 을 확인하는 RPC 로만 동작합니다.
-- ============================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- 1) 제출된 안건 ------------------------------------------------
create table if not exists public.agenda_submissions (
  id          uuid primary key default gen_random_uuid(),
  no          bigint generated always as identity unique,      -- 접수 번호
  author      text not null check (char_length(btrim(author)) between 1 and 40),
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  content     text not null check (char_length(btrim(content)) between 1 and 5000),
  suggestion  text not null default '' check (char_length(suggestion) <= 2000),
  status      text not null default '접수'
              check (status in ('접수', '검토중', '반영', '보류')),
  admin_note  text not null default '' check (char_length(admin_note) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists agenda_submissions_created_idx
  on public.agenda_submissions (created_at desc);
create index if not exists agenda_submissions_status_idx
  on public.agenda_submissions (status);

-- 2) 설정 (key/value) -------------------------------------------
create table if not exists public.agenda_settings (
  key        text primary key,
  value      text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.agenda_settings (key, value) values
  ('app_title',      '자치회 안건 제출'),
  ('submit_label',   '제출'),
  ('notice',         ''),
  -- 초기 관리자 PIN: 2027  (sha256 hex, 투표 앱과 같은 방식)
  ('admin_pin_hash', '5313e5bf17148de844ff74be3663d47c6e361ca469b30a36337701233c89a15e')
on conflict (key) do nothing;

-- 3) 권한 · RLS -------------------------------------------------
revoke all on public.agenda_submissions from anon, authenticated;
revoke all on public.agenda_settings    from anon, authenticated;
revoke all on sequence public.agenda_submissions_no_seq from anon, authenticated;

alter table public.agenda_submissions enable row level security;
alter table public.agenda_settings    enable row level security;
-- anon 용 정책은 두지 않음 → 표 직접 읽기·쓰기 차단. 아래 RPC(security definer)로만 접근.

-- 4) PIN 확인 ---------------------------------------------------
create or replace function public.agenda_check_pin(p_pin text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(
    (select encode(digest(coalesce(p_pin, ''), 'sha256'), 'hex') = value
       from public.agenda_settings
      where key = 'admin_pin_hash'),
    false
  );
$$;

-- 5) 공개: 화면 설정 읽기 ----------------------------------------
create or replace function public.agenda_public_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'app_title',    coalesce((select value from public.agenda_settings where key = 'app_title'), '자치회 안건 제출'),
    'submit_label', coalesce((select value from public.agenda_settings where key = 'submit_label'), '제출'),
    'notice',       coalesce((select value from public.agenda_settings where key = 'notice'), '')
  );
$$;

-- 6) 공개: 안건 제출 --------------------------------------------
create or replace function public.agenda_submit(
  p_author     text,
  p_title      text,
  p_content    text,
  p_suggestion text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author     text := btrim(coalesce(p_author, ''));
  v_title      text := btrim(coalesce(p_title, ''));
  v_content    text := btrim(coalesce(p_content, ''));
  v_suggestion text := btrim(coalesce(p_suggestion, ''));
  v_row        public.agenda_submissions;
begin
  if char_length(v_author) < 1 then
    raise exception '작성자를 입력해 주세요.' using errcode = 'P0001';
  end if;
  if char_length(v_author) > 40 then
    raise exception '작성자는 40자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;
  if char_length(v_title) < 1 then
    raise exception '안건 제목을 입력해 주세요.' using errcode = 'P0001';
  end if;
  if char_length(v_title) > 120 then
    raise exception '안건 제목은 120자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;
  if char_length(v_content) < 1 then
    raise exception '안건 내용을 입력해 주세요.' using errcode = 'P0001';
  end if;
  if char_length(v_content) > 5000 then
    raise exception '안건 내용은 5000자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;
  if char_length(v_suggestion) > 2000 then
    raise exception '건의사항은 2000자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;

  insert into public.agenda_submissions (author, title, content, suggestion)
  values (v_author, v_title, v_content, v_suggestion)
  returning * into v_row;

  return jsonb_build_object('no', v_row.no, 'created_at', v_row.created_at);
end;
$$;

-- 7) 관리자: PIN 확인 -------------------------------------------
create or replace function public.agenda_admin_verify(p_pin text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select public.agenda_check_pin(p_pin);
$$;

-- 8) 관리자: 안건 목록 (최신 접수 번호 순) ----------------------
create or replace function public.agenda_admin_list(p_pin text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if not public.agenda_check_pin(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'no', s.no, 'author', s.author, 'title', s.title,
           'content', s.content, 'suggestion', s.suggestion,
           'status', s.status, 'admin_note', s.admin_note,
           'created_at', s.created_at, 'updated_at', s.updated_at
         ) order by s.no desc), '[]'::jsonb)
    into v_items
    from public.agenda_submissions s;

  return v_items;
end;
$$;

-- 9) 관리자: 상태 · 메모 저장 -----------------------------------
create or replace function public.agenda_admin_update(
  p_pin        text,
  p_id         uuid,
  p_status     text,
  p_admin_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.agenda_submissions;
begin
  if not public.agenda_check_pin(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if p_status not in ('접수', '검토중', '반영', '보류') then
    raise exception '상태 값이 올바르지 않습니다.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_admin_note, '')) > 2000 then
    raise exception '관리자 메모는 2000자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;

  update public.agenda_submissions
     set status = p_status,
         admin_note = coalesce(p_admin_note, ''),
         updated_at = now()
   where id = p_id
  returning * into v_row;

  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  return jsonb_build_object('id', v_row.id, 'status', v_row.status,
                            'admin_note', v_row.admin_note, 'updated_at', v_row.updated_at);
end;
$$;

-- 10) 관리자: 개별 삭제 -----------------------------------------
create or replace function public.agenda_admin_delete(p_pin text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.agenda_check_pin(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  delete from public.agenda_submissions where id = p_id;
  return found;
end;
$$;

-- 11) 관리자: 전체 삭제 -----------------------------------------
create or replace function public.agenda_admin_clear(p_pin text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.agenda_check_pin(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  -- Supabase 의 safeupdate 보호 때문에 WHERE 절이 꼭 필요합니다.
  delete from public.agenda_submissions where id is not null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 12) 관리자: 화면 설정 저장 (앱 제목 · 제출 버튼 문구 · 안내 문구) --
create or replace function public.agenda_admin_save_settings(
  p_pin          text,
  p_app_title    text,
  p_submit_label text,
  p_notice       text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title  text := btrim(coalesce(p_app_title, ''));
  v_label  text := btrim(coalesce(p_submit_label, ''));
  v_notice text := btrim(coalesce(p_notice, ''));
begin
  if not public.agenda_check_pin(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 40 then
    raise exception '앱 제목은 1~40자로 입력해 주세요.' using errcode = 'P0001';
  end if;
  if char_length(v_label) < 1 or char_length(v_label) > 12 then
    raise exception '제출 버튼 문구는 1~12자로 입력해 주세요.' using errcode = 'P0001';
  end if;
  if char_length(v_notice) > 200 then
    raise exception '안내 문구는 200자까지 쓸 수 있습니다.' using errcode = 'P0001';
  end if;

  insert into public.agenda_settings (key, value, updated_at) values
    ('app_title', v_title, now()),
    ('submit_label', v_label, now()),
    ('notice', v_notice, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return jsonb_build_object('app_title', v_title, 'submit_label', v_label, 'notice', v_notice);
end;
$$;

-- 13) 관리자: PIN 변경 ------------------------------------------
create or replace function public.agenda_admin_change_pin(p_pin text, p_new_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.agenda_check_pin(p_pin) then
    raise exception 'PIN_MISMATCH' using errcode = 'P0001';
  end if;
  if coalesce(p_new_pin, '') !~ '^[0-9]{4,8}$' then
    raise exception '새 PIN은 숫자 4~8자로 입력해 주세요.' using errcode = 'P0001';
  end if;

  insert into public.agenda_settings (key, value, updated_at)
  values ('admin_pin_hash', encode(digest(p_new_pin, 'sha256'), 'hex'), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$$;

-- 14) 함수 실행 권한 --------------------------------------------
revoke all on function public.agenda_check_pin(text)                    from public;
revoke all on function public.agenda_public_settings()                  from public;
revoke all on function public.agenda_submit(text, text, text, text)     from public;
revoke all on function public.agenda_admin_verify(text)                 from public;
revoke all on function public.agenda_admin_list(text)                   from public;
revoke all on function public.agenda_admin_update(text, uuid, text, text) from public;
revoke all on function public.agenda_admin_delete(text, uuid)           from public;
revoke all on function public.agenda_admin_clear(text)                  from public;
revoke all on function public.agenda_admin_save_settings(text, text, text, text) from public;
revoke all on function public.agenda_admin_change_pin(text, text)       from public;

grant execute on function public.agenda_public_settings()                  to anon, authenticated;
grant execute on function public.agenda_submit(text, text, text, text)     to anon, authenticated;
grant execute on function public.agenda_admin_verify(text)                 to anon, authenticated;
grant execute on function public.agenda_admin_list(text)                   to anon, authenticated;
grant execute on function public.agenda_admin_update(text, uuid, text, text) to anon, authenticated;
grant execute on function public.agenda_admin_delete(text, uuid)           to anon, authenticated;
grant execute on function public.agenda_admin_clear(text)                  to anon, authenticated;
grant execute on function public.agenda_admin_save_settings(text, text, text, text) to anon, authenticated;
grant execute on function public.agenda_admin_change_pin(text, text)       to anon, authenticated;
-- agenda_check_pin 은 내부용: anon 에게 직접 실행 권한을 주지 않음(agenda_admin_verify 로만 확인)

notify pgrst, 'reload schema';
