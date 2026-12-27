# 자치회 안건 제출 (/agenda/)

- 라이브: https://sungae-vote.github.io/agenda/
- 배포 저장소: `sungae-vote/sungae-vote.github.io` 의 `agenda/` 폴더 (루트 투표 앱 · `/doc-hub/` 와 별개)
- 원본 소스: `documents/sungae-agenda-app/`

## 화면

- **제출 화면**: 연회색 배경 + 흰 둥근 카드 · 제목 · 우상단 `관리자` · 입력 칸 `작성자` / `안건 제목` / `안건 내용` / `건의사항` · 파란 `제출` 버튼. 로그인 없이 제출.
  - 필수: 작성자·안건 제목·안건 내용 / 건의사항은 선택(비워도 됨).
  - `작성자` 칸 아래 안내: `등록된 자치회 회원 이름만 제출할 수 있어요.` — 관리자 `회원 관리`에서 등록한 **회원 명단(`agenda_members`)에 있는 이름만** 서버(`agenda_submit`)에서 허용. 미등록 이름·등록 회원 0명이면 입력값을 그대로 두고 빨간 안내(작성자 칸 아래 + 토스트)를 보여 준다.
  - 제출 후 접수 번호·접수 시각 + `다른 안건 제출하기`.
- **관리자 화면**: `관리자` → PIN → 안건 목록(최신순, 15초 자동 새로고침)
  - 상태(접수·검토중·반영·보류) + 관리자 메모 저장, 검색, 상태 필터, 개별/전체 삭제, CSV(UTF-8 BOM)
  - **월별 보기**: `전체` + 실제 안건이 있는 월 칩(`2026년 12월 2` 등, 최신순). `전체`에서도 월별 섹션(`2026년 12월 · 2건`)으로 묶어 표시. 상태 필터·검색어와 함께 조합.
  - **A4 인쇄**: `전체 월별 인쇄`(모든 월을 월별 섹션으로) · `이 달 문서 인쇄`(선택한 월, 월 섹션의 작은 `이 달 인쇄` 버튼도 동일). 인쇄 미리보기 모달에서 A4 종이 모양 확인 후 `인쇄 / PDF 저장` → `window.print()`. `월마다 새 페이지에서 시작` 옵션. 현재 상태 필터·검색어가 적용되며 문서 헤더에 적용 조건 표시.
  - CSV: `전체`면 `자치회_안건_YYYYMMDD.csv`, 특정 월이면 `자치회_안건_YYYY-MM.csv` (현재 상태·검색 조건 적용)
  - **얼굴 인식(Face ID / 생체인증) 잠금 해제** — 기기별, DB 변경 없음(WebAuthn 플랫폼 인증기): 설정에서 `얼굴 인식(Face ID) 등록` → `localStorage`(`agenda_bio_v1`)에 credentialId + 그 기기 인증용 PIN 저장. PIN 게이트에 `얼굴 인식(Face ID)으로 열기` 버튼 → `navigator.credentials.get` 통과 후 저장 PIN으로 `agenda_admin_verify`. PIN이 바뀌어 확인에 실패하면 자동 해제 + 재등록 안내. 이 기기에서만 사용 · PIN 변경 시 다시 등록.
  - 설정: 앱 제목 · 제출 버튼 문구 · 안내 문구 · 관리자 PIN 변경 (모두 DB `agenda_settings`에 저장)
  - **회원 관리** 모달: `등록된 회원 N명` · 이름 한 명 추가 + `추가` · 여러 명 한꺼번에 추가(줄바꿈 또는 쉼표 구분) + `일괄 추가` · 등록된 이름 칩(개별 `×` 삭제) · `전체 삭제`(확인 창). 중복 이름은 안내 후 건너뜀. 회원 명단은 공개되지 않고 관리자 PIN RPC 로만 조회·수정.
- **PWA**: `manifest.webmanifest`, `sw.js`, `icons/*`, `apple-mobile-web-app-capable`, `viewport-fit=cover`

## DB (Supabase `doc-manager-cloud`, ref `cscpxqyvtdypttyrlfrz`)

- `agenda_submissions` — id, no(접수 번호 identity), author, title, content, suggestion, status, admin_note, created_at, updated_at
- `agenda_settings` — key, value, updated_at (`app_title`, `submit_label`, `notice`, `admin_pin_hash`)
- `agenda_members` — id, name(공백 제거 후 1~40자, `btrim(name)` 유니크), created_at. **등록된 이름만 `agenda_submit` 이 허용**. anon 직접 접근 불가(권한 회수 + RLS, 정책 없음). 명단 전체를 공개하는 RPC 는 없음.
- anon 은 세 표에 직접 접근 불가(권한 회수 + RLS 정책 없음). 아래 RPC(security definer)로만 동작:
  - 공개: `agenda_public_settings()`, `agenda_submit(p_author,p_title,p_content,p_suggestion)` — 작성자가 `agenda_members` 에 없으면 `P0001` 오류, 명단이 비어 있으면 "등록된 자치회 회원이 없습니다…" 오류
  - 관리자(PIN 확인): `agenda_admin_verify`, `agenda_admin_list`, `agenda_admin_update`, `agenda_admin_delete`, `agenda_admin_clear`, `agenda_admin_save_settings`, `agenda_admin_change_pin`
  - 관리자(PIN 확인) 회원 명단: `agenda_admin_list_members(p_pin)` → `[{id,name,created_at}]`(이름순) · `agenda_admin_add_member(p_pin,p_name)` → 생성 행 · `agenda_admin_bulk_add_members(p_pin,p_names text[])` → `{added, skipped, members}` · `agenda_admin_delete_member(p_pin,p_id)` → boolean · `agenda_admin_clear_members(p_pin)` → integer
  - 내부: `agenda_check_pin` (sha256 hex 비교)
- 스키마 파일: `supabase/schema.sql` (재실행 안전)

## 초기 관리자 PIN

- `2027` (투표 앱과 같은 방식, sha256 해시로 저장). 관리자 화면 `설정`에서 바꿀 수 있음.
