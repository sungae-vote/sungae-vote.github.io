# 자치회 안건 제출 (/agenda/)

- 라이브: https://sungae-vote.github.io/agenda/
- 배포 저장소: `sungae-vote/sungae-vote.github.io` 의 `agenda/` 폴더 (루트 투표 앱 · `/doc-hub/` 와 별개)
- 원본 소스: `documents/sungae-agenda-app/`

## 화면

- **제출 화면** (2026-12-28 디자인 개편): 연한 파랑 페이지 배경 위 · 상단 `관리자` · 연파랑 둥근 배너(파란 확성기 아이콘 + 제목 + 안내 문구) · 흰 둥근 폼 카드(`제출 기간` 달력 아이콘 + `12월 31일 (목) 까지` / `상시 접수` · 구분선 · `작성자` / `안건 제목` / `안건 내용`(우하단 실시간 `0 / 1000`) / `건의사항 (선택사항)`) · 전체 너비 파란 `제출하기` 버튼(종이비행기 아이콘) · 하단 `ⓘ 반드시 본인 이름으로 작성해야 제출이 완료됩니다.`. 로그인 없이 제출.
  - 필수: 작성자·안건 제목·안건 내용 / 건의사항은 선택(비워도 됨). 안건 내용은 1000자까지.
  - `작성자` 칸 아래 안내: `등록된 자치회 회원 이름만 제출할 수 있어요.` — 관리자 `회원 관리`에서 등록한 **회원 명단(`agenda_members`)에 있는 이름만** 서버(`agenda_submit`)에서 허용. 미등록 이름·등록 회원 0명이면 입력값을 그대로 두고 빨간 안내(작성자 칸 아래 + 토스트)를 보여 준다.
  - **제출 기한**: `deadline_date`(YYYY-MM-DD, 빈 값이면 `상시 접수`) · `deadline_enforce`가 `true`이고 Asia/Seoul 오늘 날짜가 기한을 지나면 `마감됨` 배지 + 제출 버튼 비활성 + 서버(`agenda_submit`)에서도 `제출 기한이 마감되었습니다.` 오류로 차단.
  - **구글 시트 연동**: 제출 성공 직후 `agenda_submit`이 돌려준 `sheets_webhook_url`(Apps Script 웹 앱)로 `fetch(mode:'no-cors', Content-Type:text/plain)` POST → 시트 `안건제출` 탭에 새 행 추가(접수번호 중복은 스크립트가 무시). 연동 실패·미연동이어도 앱 제출은 정상 완료.
  - 제출 후 접수 번호·접수 시각 + `다른 안건 제출하기`.
- **관리자 화면**: `관리자` → PIN → 안건 목록(최신순, 15초 자동 새로고침)
  - 상단 도구줄에 `시트 열기`(sheets_sheet_url이 있을 때) · `CSV 내보내기`
  - 상태(접수·검토중·반영·보류) + 관리자 메모 저장, 검색, 상태 필터, 개별/전체 삭제, CSV(UTF-8 BOM)
  - **월별 보기**: `전체` + 실제 안건이 있는 월 칩(`2026년 12월 2` 등, 최신순). `전체`에서도 월별 섹션(`2026년 12월 · 2건`)으로 묶어 표시. 상태 필터·검색어와 함께 조합.
  - **A4 인쇄**: `전체 월별 인쇄`(모든 월을 월별 섹션으로) · `이 달 문서 인쇄`(선택한 월, 월 섹션의 작은 `이 달 인쇄` 버튼도 동일). 인쇄 미리보기 모달에서 A4 종이 모양 확인 후 `인쇄 / PDF 저장` → `window.print()`. `월마다 새 페이지에서 시작` 옵션. 현재 상태 필터·검색어가 적용되며 문서 헤더에 적용 조건 표시.
  - CSV: `전체`면 `자치회_안건_YYYYMMDD.csv`, 특정 월이면 `자치회_안건_YYYY-MM.csv` (현재 상태·검색 조건 적용)
  - **얼굴 인식(Face ID / 생체인증) 잠금 해제** — 기기별, DB 변경 없음(WebAuthn 플랫폼 인증기): 설정에서 `얼굴 인식(Face ID) 등록` → `localStorage`(`agenda_bio_v1`)에 credentialId + 그 기기 인증용 PIN 저장. PIN 게이트에 `얼굴 인식(Face ID)으로 열기` 버튼 → `navigator.credentials.get` 통과 후 저장 PIN으로 `agenda_admin_verify`. PIN이 바뀌어 확인에 실패하면 자동 해제 + 재등록 안내. 이 기기에서만 사용 · PIN 변경 시 다시 등록.
  - 설정: 앱 제목 · 제출 버튼 문구 · 안내 문구 · **제출 기한**(날짜 · `기한 없음` · 미리보기 · `기한이 지나면 자동으로 제출 마감` 체크 · 저장) · **구글 시트 연동**(연동 배지 · 시트 열기 · 웹 앱 URL 입력/저장/해제 · `Apps Script 코드 복사` · `테스트 행 보내기`) · 관리자 PIN 변경 (모두 DB `agenda_settings`에 저장)
  - **회원 관리** 모달: `등록된 회원 N명` · 이름 한 명 추가 + `추가` · 여러 명 한꺼번에 추가(줄바꿈 또는 쉼표 구분) + `일괄 추가` · 등록된 이름 칩(개별 `×` 삭제) · `전체 삭제`(확인 창). 중복 이름은 안내 후 건너뜀. 회원 명단은 공개되지 않고 관리자 PIN RPC 로만 조회·수정.
- **PWA**: `manifest.webmanifest`, `sw.js`, `icons/*`, `apple-mobile-web-app-capable`, `viewport-fit=cover`
- **구글 시트 연동 (Apps Script)**: 시트 `성애원 아동 자치회 안건 제출 내역`(ID `1Nd53B1Jl4JVZYWZY1Q0Hyh2G_iiXF_rNxk8obxyCGYc`, 탭 `안건제출`, 헤더 `접수번호 | 제출일시 | 작성자 | 안건 제목 | 안건 내용 | 건의사항 | 상태 | 관리자 메모`). 스크립트 원본 `google-apps-script/Code.gs` — `doPost`만 받아 새 행 추가, `doGet`은 아무 내용도 노출하지 않음. 시트 → 확장 프로그램 → Apps Script에서 웹 앱(실행: 나 · 액세스: 모든 사용자)으로 배포한 URL을 관리자 설정에 붙여 넣어 연동.

## DB (Supabase `doc-manager-cloud`, ref `cscpxqyvtdypttyrlfrz`)

- `agenda_submissions` — id, no(접수 번호 identity), author, title, content, suggestion, status, admin_note, created_at, updated_at
- `agenda_settings` — key, value, updated_at (`app_title`, `submit_label`, `notice`, `deadline_date`, `deadline_enforce`, `sheets_webhook_url`, `sheets_sheet_url`, `admin_pin_hash`)
- `agenda_members` — id, name(공백 제거 후 1~40자, `btrim(name)` 유니크), created_at. **등록된 이름만 `agenda_submit` 이 허용**. anon 직접 접근 불가(권한 회수 + RLS, 정책 없음). 명단 전체를 공개하는 RPC 는 없음.
- anon 은 세 표에 직접 접근 불가(권한 회수 + RLS 정책 없음). 아래 RPC(security definer)로만 동작:
  - 공개: `agenda_public_settings()` → `{app_title, submit_label, notice, deadline_date, deadline_enforce(bool), sheets_connected(bool), sheets_sheet_url}` · `agenda_submit(p_author,p_title,p_content,p_suggestion)` → `{no, created_at, sheets_webhook_url}`. 작성자가 `agenda_members` 에 없으면 `P0001`, 제출 기한이 지났으면 `제출 기한이 마감되었습니다.` 오류.
  - 관리자(PIN 확인): `agenda_admin_verify`, `agenda_admin_list`, `agenda_admin_update`, `agenda_admin_delete`, `agenda_admin_clear`, `agenda_admin_save_settings`, `agenda_admin_save_deadline(p_pin,p_deadline_date,p_deadline_enforce)`, `agenda_admin_save_sheets_url(p_pin,p_webhook_url)`, `agenda_admin_sheets_info(p_pin)`, `agenda_admin_change_pin`
  - 관리자(PIN 확인) 회원 명단: `agenda_admin_list_members(p_pin)` → `[{id,name,created_at}]`(이름순) · `agenda_admin_add_member(p_pin,p_name)` → 생성 행 · `agenda_admin_bulk_add_members(p_pin,p_names text[])` → `{added, skipped, members}` · `agenda_admin_delete_member(p_pin,p_id)` → boolean · `agenda_admin_clear_members(p_pin)` → integer
  - 내부: `agenda_check_pin` (sha256 hex 비교)
- 스키마 파일: `supabase/schema.sql` (재실행 안전)

## 초기 관리자 PIN

- `2027` (투표 앱과 같은 방식, sha256 해시로 저장). 관리자 화면 `설정`에서 바꿀 수 있음.
