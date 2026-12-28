# 자치회 안건 제출 (/agenda/)

- 라이브: https://sungae-vote.github.io/agenda/
- 배포 저장소: `sungae-vote/sungae-vote.github.io` 의 `agenda/` 폴더 (루트 투표 앱 · `/doc-hub/` 와 별개)
- 원본 소스: `documents/sungae-agenda-app/`
- **안건 관리(관리자) 사이트: https://sungae-vote.github.io/agenda-admin/ — 소스 `documents/sungae-agenda-admin/`** (같은 DB `doc-manager-cloud` 의 `agenda_*` 표·RPC 를 공유). 2026-12-28 에 제출 전용과 관리 전용 2개 사이트로 분리했다. 이 앱에는 관리자 버튼·관리자 화면·PIN UI 가 없다.

## 화면 (제출 전용)

- **제출 화면** (2026-12-28 디자인 개편): 연한 파랑 페이지 배경 위 · 연파랑 둥근 배너(파란 확성기 아이콘 + 제목 + 안내 문구) · 흰 둥근 폼 카드(`제출 기간` 달력 아이콘 + `12월 31일 (목) 까지` / `상시 접수` · 구분선 · `작성자` / `안건 제목` / `안건 내용`(우하단 실시간 `0 / 1000`) / `건의사항 (선택사항)`) · 전체 너비 파란 `제출하기` 버튼(종이비행기 아이콘) · 하단 `ⓘ 반드시 본인 이름으로 작성해야 제출이 완료됩니다.`. 로그인 없이 제출.
  - 필수: 작성자·안건 제목·안건 내용 / 건의사항은 선택(비워도 됨). 안건 내용은 1000자까지.
  - `작성자` 칸 아래 안내: `등록된 자치회 회원 이름만 제출할 수 있어요.` — 관리자 사이트의 `회원 관리`에서 등록한 **회원 명단(`agenda_members`)에 있는 이름만** 서버(`agenda_submit`)에서 허용. 미등록 이름·등록 회원 0명이면 입력값을 그대로 두고 빨간 안내(작성자 칸 아래 + 토스트)를 보여 준다.
  - **제출 기한**: `deadline_date`(YYYY-MM-DD, 빈 값이면 `상시 접수`) · `deadline_enforce`가 `true`이고 Asia/Seoul 오늘 날짜가 기한을 지나면 `마감됨` 배지 + 제출 버튼 비활성 + 서버(`agenda_submit`)에서도 `제출 기한이 마감되었습니다.` 오류로 차단.
  - **구글 시트 연동**: 제출 성공 직후 `agenda_submit`이 돌려준 `sheets_webhook_url`(Apps Script 웹 앱)로 `fetch(mode:'no-cors', Content-Type:text/plain)` POST → 시트 `안건제출` 탭에 새 행 추가(접수번호 중복은 스크립트가 무시). 연동 실패·미연동이어도 앱 제출은 정상 완료.
  - **제출 즉시 푸시 알림(ntfy · Edge Function 경유)**: 제출 성공 직후 브라우저에서 Supabase Edge Function `agenda-push`(`config.js`의 `AGENDA_PUSH_URL`, `https://cscpxqyvtdypttyrlfrz.supabase.co/functions/v1/agenda-push`)로 `{no}`만 논블로킹(`try/catch`+`.catch`) POST 1건을 보낸다. ntfy.sh가 2026-12-16부터 다른 웹사이트 페이지의 직접 발행을 차단(403/CORS 오류)해서, Edge Function이 대신 `https://ntfy.sh/`로 발행한다. 함수 안에 비공개 랜덤 토픽(`sungae-ag-` + 16hex, 공개 앱 파일에는 없음)이 고정돼 있고, 브라우저 Origin은 `https://sungae-vote.github.io`만 허용, `no`는 양의 정수만 검증한다. 알림에는 접수번호만 들어간다(`새 안건이 등록되었습니다! (No. 00XX)` / `안건 관리 사이트에서 확인해 주세요.` / 클릭 `https://sungae-vote.github.io/agenda-admin/` / `priority: 4`). 작성자 이름·안건 제목·내용·건의사항은 보내지 않는다. 알림이 실패해도 앱 제출은 정상 완료. 함수 소스: `supabase/functions/agenda-push/index.ts`(배포는 Supabase 대시보드에서, JWT 검증 끔). 사용자는 아이폰 ntfy 앱(기본 서버 ntfy.sh)에서 이 토픽을 구독해 알림을 받는다.
  - 제출 후 접수 번호·접수 시각 + `다른 안건 제출하기`.
- **PWA**: `manifest.webmanifest`, `sw.js`(`agenda-20261228d`), `icons/*`, `apple-mobile-web-app-capable`, `viewport-fit=cover`
- **구글 시트 연동 (Apps Script)**: 시트 `성애원 아동 자치회 안건 제출 내역`(ID `1Nd53B1Jl4JVZYWZY1Q0Hyh2G_iiXF_rNxk8obxyCGYc`, 탭 `안건제출`, 헤더 `접수번호 | 제출일시 | 작성자 | 안건 제목 | 안건 내용 | 건의사항 | 상태 | 관리자 메모`). 스크립트 원본 `google-apps-script/Code.gs` — `doPost`만 받아 새 행 추가, `doGet`은 아무 내용도 노출하지 않음. 시트 → 확장 프로그램 → Apps Script에서 웹 앱(실행: 나 · 액세스: 모든 사용자)으로 배포한 URL을 관리자 사이트(`/agenda-admin/`)의 설정 → 구글 시트 연동에 붙여 넣어 연동.

## DB (Supabase `doc-manager-cloud`, ref `cscpxqyvtdypttyrlfrz`)

- `agenda_submissions` — id, no(접수 번호 identity), author, title, content, suggestion, status, admin_note, created_at, updated_at
- `agenda_settings` — key, value, updated_at (`app_title`, `submit_label`, `notice`, `deadline_date`, `deadline_enforce`, `sheets_webhook_url`, `sheets_sheet_url`, `admin_pin_hash`)
- `agenda_members` — id, name(공백 제거 후 1~40자, `btrim(name)` 유니크), created_at. **등록된 이름만 `agenda_submit` 이 허용**. anon 직접 접근 불가(권한 회수 + RLS, 정책 없음). 명단 전체를 공개하는 RPC 는 없음.
- anon 은 세 표에 직접 접근 불가(권한 회수 + RLS 정책 없음). 아래 RPC(security definer)로만 동작:
  - 공개(이 사이트가 씀): `agenda_public_settings()` → `{app_title, submit_label, notice, deadline_date, deadline_enforce(bool), sheets_connected(bool), sheets_sheet_url}` · `agenda_submit(p_author,p_title,p_content,p_suggestion)` → `{no, created_at, sheets_webhook_url}`. 작성자가 `agenda_members` 에 없으면 `P0001`, 제출 기한이 지났으면 `제출 기한이 마감되었습니다.` 오류.
  - 관리자(PIN 확인, `/agenda-admin/` 이 씀): `agenda_admin_verify`, `agenda_admin_list`, `agenda_admin_update`, `agenda_admin_delete`, `agenda_admin_clear`, `agenda_admin_save_settings`, `agenda_admin_save_deadline(p_pin,p_deadline_date,p_deadline_enforce)`, `agenda_admin_save_sheets_url(p_pin,p_webhook_url)`, `agenda_admin_sheets_info(p_pin)`, `agenda_admin_change_pin`
  - 관리자(PIN 확인) 회원 명단: `agenda_admin_list_members(p_pin)` → `[{id,name,created_at}]`(이름순) · `agenda_admin_add_member(p_pin,p_name)` → 생성 행 · `agenda_admin_bulk_add_members(p_pin,p_names text[])` → `{added, skipped, members}` · `agenda_admin_delete_member(p_pin,p_id)` → boolean · `agenda_admin_clear_members(p_pin)` → integer
  - 내부: `agenda_check_pin` (sha256 hex 비교)
- 스키마 파일: `supabase/schema.sql` (재실행 안전)

## 관리자 PIN

- 초기 `2027`, 관리자 사이트(`/agenda-admin/`)의 설정 → 관리자 PIN 변경에서 바꾼다 (sha256 해시로 `agenda_settings.admin_pin_hash` 에 저장).
