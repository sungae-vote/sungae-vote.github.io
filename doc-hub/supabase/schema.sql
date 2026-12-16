-- ============================================================================
--  성애원 아동자치회 문서 보관함  ·  hub_* 스키마 v1
--  Supabase 프로젝트: doc-manager-cloud (cscpxqyvtdypttyrlfrz, 서울)
--  · 이 앱 전용 접두사 hub_ 만 사용합니다.
--  · dm_* / council_documents / vote_* 표와 dm-files / vote-posters 버킷은
--    이 스크립트가 만들지도, 바꾸지도 않습니다.
--  · 여러 번 실행해도 안전하도록 작성했습니다(idempotent).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. 구성원 프로필 · 역할
--    역할: superadmin(최고 관리자) chair(회장) vice_chair(부회장)
--          secretary(서기) treasurer(회계) member(일반 회원)
-- ----------------------------------------------------------------------------
create table if not exists public.hub_profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text not null default '',
  display_name text not null default '',
  role         text not null default 'member'
               check (role in ('superadmin','chair','vice_chair','secretary','treasurer','member')),
  status       text not null default 'pending'
               check (status in ('pending','active','disabled')),
  note         text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. 하위 폴더 · 문서 · 결재 · 이력 · 첨부 · 초대
-- ----------------------------------------------------------------------------
create table if not exists public.hub_folders (
  id          uuid primary key default gen_random_uuid(),
  category    int  not null check (category between 1 and 9),
  name        text not null,
  parent_id   uuid references public.hub_folders(id) on delete cascade,
  sort_order  int  not null default 0,
  created_by  uuid,
  created_at  timestamptz not null default now()
);

create table if not exists public.hub_documents (
  id             uuid primary key default gen_random_uuid(),
  category       int  not null check (category between 1 and 9),
  folder_id      uuid references public.hub_folders(id) on delete set null,
  title          text not null default '제목 없는 문서',
  doc_type       text not null default '',
  body_html      text not null default '',
  body_text      text not null default '',
  meta           jsonb not null default '{}'::jsonb,
  is_public      boolean not null default false,
  status         text not null default 'draft'
                 check (status in ('draft','requested','reviewing','approved','rejected')),
  approval_step  int  not null default 0 check (approval_step between 0 and 5),
  author_id      uuid,
  author_name    text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index if not exists hub_documents_category_idx on public.hub_documents(category, updated_at desc);
create index if not exists hub_documents_folder_idx   on public.hub_documents(folder_id);
create index if not exists hub_documents_updated_idx  on public.hub_documents(updated_at desc);

create table if not exists public.hub_doc_versions (
  id          uuid primary key default gen_random_uuid(),
  doc_id      uuid not null references public.hub_documents(id) on delete cascade,
  title       text not null default '',
  body_html   text not null default '',
  meta        jsonb not null default '{}'::jsonb,
  note        text not null default '자동 저장',
  saved_by    uuid,
  saved_by_name text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists hub_doc_versions_doc_idx on public.hub_doc_versions(doc_id, created_at desc);

create table if not exists public.hub_approvals (
  id         uuid primary key default gen_random_uuid(),
  doc_id     uuid not null references public.hub_documents(id) on delete cascade,
  step       int  not null,
  step_name  text not null default '',
  action     text not null check (action in ('request','approve','reject','reset')),
  actor_id   uuid,
  actor_name text not null default '',
  actor_role text not null default '',
  opinion    text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists hub_approvals_doc_idx on public.hub_approvals(doc_id, created_at);

create table if not exists public.hub_attachments (
  id          uuid primary key default gen_random_uuid(),
  doc_id      uuid not null references public.hub_documents(id) on delete cascade,
  name        text not null,
  storage_path text not null,
  mime        text not null default '',
  size_bytes  bigint not null default 0,
  uploaded_by uuid,
  uploader_name text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists hub_attachments_doc_idx on public.hub_attachments(doc_id, created_at);

create table if not exists public.hub_invites (
  code       text primary key,
  email      text not null default '',
  role       text not null default 'member'
             check (role in ('superadmin','chair','vice_chair','secretary','treasurer','member')),
  note       text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  used_by    uuid,
  used_at    timestamptz
);

create table if not exists public.hub_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. 역할 조회 도우미 (RLS 재귀 방지를 위해 security definer)
-- ----------------------------------------------------------------------------
create or replace function public.hub_role()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.role from public.hub_profiles p
      where p.id = auth.uid() and p.status = 'active'),
    'guest');
$$;

create or replace function public.hub_is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.hub_role() in ('superadmin','chair','vice_chair','secretary','treasurer');
$$;

create or replace function public.hub_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.hub_role() in ('superadmin','chair');
$$;

grant execute on function public.hub_role()      to anon, authenticated;
grant execute on function public.hub_is_staff()  to anon, authenticated;
grant execute on function public.hub_is_admin()  to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. 가입 시 프로필 자동 생성 (승인 대기 상태)
-- ----------------------------------------------------------------------------
create or replace function public.hub_on_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.hub_profiles (id, email, display_name, role, status)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''),
             split_part(coalesce(new.email,''), '@', 1)),
    'member', 'pending')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists hub_auth_user_created on auth.users;
create trigger hub_auth_user_created
  after insert on auth.users
  for each row execute function public.hub_on_auth_user();

-- ----------------------------------------------------------------------------
-- 5. 서버 측 권한 강제 (문서 쓰기 · 결재 상태 보호)
-- ----------------------------------------------------------------------------
create or replace function public.hub_docs_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r text := public.hub_role();
  via_rpc text := nullif(current_setting('hub.rpc', true), '');
  direct boolean := (auth.uid() is null);   -- SQL 편집기·서비스 롤
begin
  if tg_op = 'INSERT' then
    if not direct and r not in ('superadmin','chair','vice_chair','secretary','treasurer') then
      raise exception '문서를 작성할 권한이 없습니다 (역할: %)', r using errcode = '42501';
    end if;
    if not direct and r = 'treasurer' and new.category <> 6 then
      raise exception '회계 역할은 통장정리(6번) 분류만 작성할 수 있습니다' using errcode = '42501';
    end if;
    if not direct then
      new.author_id := auth.uid();
      new.author_name := coalesce((select p.display_name from public.hub_profiles p where p.id = auth.uid()), new.author_name, '');
    end if;
    new.status := coalesce(new.status, 'draft');
    new.approval_step := coalesce(new.approval_step, 0);
    new.deleted_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if not direct then
    if r not in ('superadmin','chair','vice_chair','secretary','treasurer') then
      raise exception '문서를 수정할 권한이 없습니다 (역할: %)', r using errcode = '42501';
    end if;
    if r = 'treasurer' and new.category <> 6 then
      raise exception '회계 역할은 통장정리(6번) 분류만 수정할 수 있습니다' using errcode = '42501';
    end if;
    if via_rpc is null and (new.status is distinct from old.status or new.approval_step is distinct from old.approval_step) then
      raise exception '결재 상태는 결재 기능을 통해서만 바꿀 수 있습니다' using errcode = '42501';
    end if;
    new.author_id   := old.author_id;
    new.author_name := old.author_name;
    new.created_at  := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists hub_documents_guard on public.hub_documents;
create trigger hub_documents_guard
  before insert or update on public.hub_documents
  for each row execute function public.hub_docs_guard();

-- 프로필 보호: 최고 관리자가 아니면 이름만 바꿀 수 있다
create or replace function public.hub_profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- 직접 DB(서비스 롤·SQL 편집기)에서 온 변경은 그대로 허용하고,
  -- 로그인 사용자의 API 변경만 이름으로 제한한다.
  if auth.uid() is not null and public.hub_role() <> 'superadmin' then
    new.role       := old.role;
    new.status     := old.status;
    new.email      := old.email;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists hub_profiles_guard_trg on public.hub_profiles;
create trigger hub_profiles_guard_trg
  before update on public.hub_profiles
  for each row execute function public.hub_profiles_guard();

-- ----------------------------------------------------------------------------
-- 6. 결재 워크플로우 RPC
--    결재선: 1 담당 → 2 자치회장 → 3 과장 → 4 국장 → 5 원장
-- ----------------------------------------------------------------------------
create or replace function public.hub_step_name(p_step int)
returns text language sql immutable as $$
  select case p_step when 1 then '담당' when 2 then '자치회장' when 3 then '과장'
                    when 4 then '국장' when 5 then '원장' else '' end;
$$;

create or replace function public.hub_can_decide(p_role text, p_step int, p_is_author boolean)
returns boolean language sql immutable as $$
  select case
    when p_role = 'superadmin' then true                                  -- 시스템 관리자: 전 단계 대행
    when p_step = 1 and p_role in ('chair','vice_chair','secretary','treasurer') then true
    when p_step = 1 and p_is_author then true
    when p_step = 2 and p_role = 'chair' then true
    else false
  end;
$$;

create or replace function public.hub_submit_approval(p_doc_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.hub_documents;
  me public.hub_profiles;
begin
  select * into d from public.hub_documents where id = p_doc_id and deleted_at is null;
  if d.id is null then raise exception '문서를 찾을 수 없습니다'; end if;
  select * into me from public.hub_profiles where id = auth.uid() and status = 'active';
  if me.id is null then raise exception '승인된 구성원만 결재를 요청할 수 있습니다' using errcode='42501'; end if;
  if not (public.hub_is_staff() or d.author_id = auth.uid()) then
    raise exception '결재를 요청할 권한이 없습니다' using errcode='42501';
  end if;
  if d.status not in ('draft','rejected') then
    raise exception '작성 중이거나 반려된 문서만 결재를 요청할 수 있습니다';
  end if;

  perform set_config('hub.rpc','submit', true);
  update public.hub_documents set status = 'requested', approval_step = 0 where id = p_doc_id;
  insert into public.hub_approvals (doc_id, step, step_name, action, actor_id, actor_name, actor_role, opinion)
  values (p_doc_id, 1, public.hub_step_name(1), 'request', me.id, me.display_name, me.role, '결재 요청');
  return jsonb_build_object('ok', true, 'status', 'requested');
end $$;

create or replace function public.hub_decide(p_doc_id uuid, p_approve boolean, p_opinion text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.hub_documents;
  me public.hub_profiles;
  step int;
  new_step int;
  new_status text;
begin
  select * into d from public.hub_documents where id = p_doc_id and deleted_at is null for update;
  if d.id is null then raise exception '문서를 찾을 수 없습니다'; end if;
  select * into me from public.hub_profiles where id = auth.uid() and status = 'active';
  if me.id is null then raise exception '승인된 구성원만 결재할 수 있습니다' using errcode='42501'; end if;
  if d.status not in ('requested','reviewing') then
    raise exception '결재 요청된 문서가 아닙니다 (현재 상태: %)', d.status;
  end if;

  step := d.approval_step + 1;
  if step > 5 then raise exception '이미 결재가 끝난 문서입니다'; end if;
  if not public.hub_can_decide(me.role, step, d.author_id = me.id) then
    raise exception '% 단계(%s)를 처리할 권한이 없습니다 (역할: %)', step, public.hub_step_name(step), me.role
      using errcode='42501';
  end if;

  if p_approve then
    new_step := step;
    new_status := case when step >= 5 then 'approved' else 'reviewing' end;
  else
    new_step := step - 1;
    new_status := 'rejected';
  end if;

  perform set_config('hub.rpc','decide', true);
  update public.hub_documents
     set status = new_status, approval_step = new_step
   where id = p_doc_id;

  insert into public.hub_approvals (doc_id, step, step_name, action, actor_id, actor_name, actor_role, opinion)
  values (p_doc_id, step, public.hub_step_name(step),
          case when p_approve then 'approve' else 'reject' end,
          me.id, me.display_name, me.role, coalesce(p_opinion,''));
  return jsonb_build_object('ok', true, 'status', new_status, 'step', new_step);
end $$;

create or replace function public.hub_reset_approval(p_doc_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.hub_profiles; r text := public.hub_role();
begin
  if r not in ('superadmin','chair') then
    raise exception '결재 초기화는 최고 관리자·회장만 할 수 있습니다' using errcode='42501';
  end if;
  select * into me from public.hub_profiles where id = auth.uid();
  perform set_config('hub.rpc','reset', true);
  update public.hub_documents set status = 'draft', approval_step = 0 where id = p_doc_id;
  insert into public.hub_approvals (doc_id, step, step_name, action, actor_id, actor_name, actor_role, opinion)
  values (p_doc_id, 0, '전체', 'reset', me.id, me.display_name, me.role, '결재선 초기화');
  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- 7. 구성원 관리 RPC
-- ----------------------------------------------------------------------------
create or replace function public.hub_admin_set_role(p_user uuid, p_role text, p_status text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r text := public.hub_role();
begin
  if r <> 'superadmin' then
    raise exception '역할 변경은 최고 관리자만 할 수 있습니다' using errcode='42501';
  end if;
  if p_role not in ('superadmin','chair','vice_chair','secretary','treasurer','member') then
    raise exception '알 수 없는 역할입니다';
  end if;
  update public.hub_profiles
     set role = p_role,
         status = coalesce(p_status, status)
   where id = p_user;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hub_redeem_invite(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare inv public.hub_invites; me_email text;
begin
  select * into inv from public.hub_invites where upper(code) = upper(trim(p_code)) for update;
  if inv.code is null then raise exception '사용할 수 없는 초대 코드입니다'; end if;
  if inv.used_at is not null then raise exception '이미 사용된 초대 코드입니다'; end if;
  select email into me_email from auth.users where id = auth.uid();
  if inv.email <> '' and lower(inv.email) <> lower(coalesce(me_email,'')) then
    raise exception '이 초대 코드는 다른 이메일 주소용입니다';
  end if;
  insert into public.hub_profiles (id, email, display_name, role, status)
  values (auth.uid(), coalesce(me_email,''), split_part(coalesce(me_email,''),'@',1), inv.role, 'active')
  on conflict (id) do update set role = inv.role, status = 'active';
  update public.hub_invites set used_by = auth.uid(), used_at = now() where code = inv.code;
  return jsonb_build_object('ok', true, 'role', inv.role);
end $$;

create or replace function public.hub_claim_admin(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare expected text;
begin
  select value->>'token' into expected from public.hub_settings where key = 'bootstrap';
  if expected is null or p_token is null or p_token <> expected then
    raise exception '부트스트랩 토큰이 올바르지 않습니다' using errcode='42501';
  end if;
  if exists (select 1 from public.hub_profiles where role = 'superadmin' and status = 'active') then
    raise exception '이미 최고 관리자가 있습니다' using errcode='42501';
  end if;
  update public.hub_profiles set role = 'superadmin', status = 'active' where id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.hub_submit_approval(uuid)            to authenticated;
grant execute on function public.hub_decide(uuid, boolean, text)      to authenticated;
grant execute on function public.hub_reset_approval(uuid)             to authenticated;
grant execute on function public.hub_admin_set_role(uuid, text, text) to authenticated;
grant execute on function public.hub_redeem_invite(text)              to authenticated;
grant execute on function public.hub_claim_admin(text)                to authenticated;

-- ----------------------------------------------------------------------------
-- 8. RLS
-- ----------------------------------------------------------------------------
alter table public.hub_profiles     enable row level security;
alter table public.hub_folders      enable row level security;
alter table public.hub_documents    enable row level security;
alter table public.hub_doc_versions enable row level security;
alter table public.hub_approvals    enable row level security;
alter table public.hub_attachments  enable row level security;
alter table public.hub_invites      enable row level security;
alter table public.hub_settings     enable row level security;

-- profiles
drop policy if exists hub_profiles_select on public.hub_profiles;
create policy hub_profiles_select on public.hub_profiles for select to authenticated
  using (id = auth.uid() or public.hub_is_admin());
drop policy if exists hub_profiles_update on public.hub_profiles;
create policy hub_profiles_update on public.hub_profiles for update to authenticated
  using (id = auth.uid() or public.hub_role() = 'superadmin')
  with check (id = auth.uid() or public.hub_role() = 'superadmin');

-- folders (폴더는 분류 구조라 게스트도 읽을 수 있게)
drop policy if exists hub_folders_select on public.hub_folders;
create policy hub_folders_select on public.hub_folders for select to anon, authenticated using (true);
drop policy if exists hub_folders_write on public.hub_folders;
create policy hub_folders_write on public.hub_folders for all to authenticated
  using (public.hub_is_staff()) with check (public.hub_is_staff());

-- documents
drop policy if exists hub_docs_select_public on public.hub_documents;
create policy hub_docs_select_public on public.hub_documents for select to anon
  using (is_public and deleted_at is null);
drop policy if exists hub_docs_select_auth on public.hub_documents;
create policy hub_docs_select_auth on public.hub_documents for select to authenticated
  using (public.hub_is_staff() or (deleted_at is null and (is_public or author_id = auth.uid())));
drop policy if exists hub_docs_insert on public.hub_documents;
create policy hub_docs_insert on public.hub_documents for insert to authenticated
  with check (public.hub_is_staff());
drop policy if exists hub_docs_update on public.hub_documents;
create policy hub_docs_update on public.hub_documents for update to authenticated
  using (public.hub_is_staff()) with check (public.hub_is_staff());
drop policy if exists hub_docs_delete on public.hub_documents;
create policy hub_docs_delete on public.hub_documents for delete to authenticated
  using (public.hub_role() = 'superadmin');

-- versions
drop policy if exists hub_versions_select on public.hub_doc_versions;
create policy hub_versions_select on public.hub_doc_versions for select to authenticated
  using (exists (select 1 from public.hub_documents d
                  where d.id = doc_id and (d.is_public or public.hub_is_staff() or d.author_id = auth.uid())));
drop policy if exists hub_versions_insert on public.hub_doc_versions;
create policy hub_versions_insert on public.hub_doc_versions for insert to authenticated
  with check (public.hub_is_staff());

-- approvals
drop policy if exists hub_approvals_select on public.hub_approvals;
create policy hub_approvals_select on public.hub_approvals for select to authenticated
  using (exists (select 1 from public.hub_documents d
                  where d.id = doc_id and (d.is_public or public.hub_is_staff() or d.author_id = auth.uid())));

-- attachments
drop policy if exists hub_attach_select on public.hub_attachments;
create policy hub_attach_select on public.hub_attachments for select to authenticated
  using (exists (select 1 from public.hub_documents d
                  where d.id = doc_id and (d.is_public or public.hub_is_staff() or d.author_id = auth.uid())));
drop policy if exists hub_attach_write on public.hub_attachments;
create policy hub_attach_write on public.hub_attachments for all to authenticated
  using (public.hub_is_staff()) with check (public.hub_is_staff());

-- invites
drop policy if exists hub_invites_admin on public.hub_invites;
create policy hub_invites_admin on public.hub_invites for all to authenticated
  using (public.hub_role() = 'superadmin') with check (public.hub_role() = 'superadmin');

-- settings
drop policy if exists hub_settings_select on public.hub_settings;
create policy hub_settings_select on public.hub_settings for select to authenticated using (true);
drop policy if exists hub_settings_write on public.hub_settings;
create policy hub_settings_write on public.hub_settings for all to authenticated
  using (public.hub_role() = 'superadmin') with check (public.hub_role() = 'superadmin');

-- 로그인 없이 누구나 사용 (2026-12-16 · open-access.sql 과 동일)
-- hub_* 표 8개에 anon · authenticated 모두 SELECT/INSERT/UPDATE/DELETE 를 연다.
do $$
declare
  t text;
begin
  foreach t in array array[
    'hub_profiles', 'hub_folders', 'hub_documents', 'hub_doc_versions',
    'hub_approvals', 'hub_attachments', 'hub_invites', 'hub_settings'
  ] loop
    execute format('drop policy if exists hub_open_all on public.%I', t);
    execute format(
      'create policy hub_open_all on public.%I for all to anon, authenticated using (true) with check (true)',
      t);
  end loop;
end $$;

grant select on public.hub_documents, public.hub_folders to anon;
grant select, insert, update, delete on
  public.hub_profiles, public.hub_folders, public.hub_documents, public.hub_doc_versions,
  public.hub_approvals, public.hub_attachments, public.hub_invites, public.hub_settings
  to anon;
grant select, insert, update, delete on public.hub_profiles, public.hub_folders, public.hub_documents,
      public.hub_doc_versions, public.hub_approvals, public.hub_attachments, public.hub_invites,
      public.hub_settings to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Storage 버킷 (hub-files) — 기존 버킷은 손대지 않음
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('hub-files', 'hub-files', true, 26214400)
on conflict (id) do update set public = true, file_size_limit = 26214400;

drop policy if exists hub_files_read on storage.objects;
create policy hub_files_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'hub-files');
drop policy if exists hub_files_insert on storage.objects;
create policy hub_files_insert on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'hub-files');
drop policy if exists hub_files_update on storage.objects;
create policy hub_files_update on storage.objects for update to anon, authenticated
  using (bucket_id = 'hub-files') with check (bucket_id = 'hub-files');
drop policy if exists hub_files_delete on storage.objects;
create policy hub_files_delete on storage.objects for delete to anon, authenticated
  using (bucket_id = 'hub-files');

-- PostgREST 스키마 캐시 갱신
notify pgrst, 'reload schema';
