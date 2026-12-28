# 자치회 안건 관리 (/agenda-admin/) — 관리자 전용

- 라이브: https://sungae-vote.github.io/agenda-admin/
- 배포 저장소: `sungae-vote/sungae-vote.github.io` 의 `agenda-admin/` 폴더
- 원본 소스: `documents/sungae-agenda-admin/`
- **제출 사이트: https://sungae-vote.github.io/agenda/ — 소스 `documents/sungae-agenda-app/`**
- 2026-12-28 제출 사이트와 관리 사이트를 2개로 분리. 이 앱은 **관리자 전용 PWA**로, 접속 즉시 관리자 PIN(또는 기기별 얼굴 인식/생체인증) 로그인 화면이 뜬다. DB 는 제출 사이트와 같은 Supabase `doc-manager-cloud` 의 `agenda_*` 표·RPC 를 그대로 공유한다(스키마 원본은 `../sungae-agenda-app/supabase/schema.sql` · 2026-12-28 Web Push 구독 표 `agenda_push_subscriptions` 와 PIN RPC 3개 추가, 기존 `agenda_*` 표·데이터 무변경).

## 화면

- **로그인(PIN 게이트)**: 앱 아이콘 · `관리자` · `성애원 아동 자치회 안건 관리` · PIN 입력(숫자 4~8자) · `들어가기` · `제출 화면 열기 ↗`(새 탭, https://sungae-vote.github.io/agenda/).
  - **얼굴 인식(Face ID / 생체인증) 잠금 해제** — 기기별, DB 변경 없음(WebAuthn 플랫폼 인증기). 설정에서 `얼굴 인식(Face ID) 등록` → `localStorage`(`agenda_bio_v1`)에 credentialId + 그 기기 인증용 PIN 저장. 게이트에 `얼굴 인식(Face ID)으로 열기` 버튼 → `navigator.credentials.get` 통과 후 저장 PIN으로 `agenda_admin_verify`. PIN이 바뀌어 확인에 실패하면 자동 해제 + 재등록 안내. 이 기기에서만 사용 · PIN 변경 시 다시 등록.
  - 로그인 상태는 탭의 `sessionStorage`(`agenda_admin_pin`)에 유지 — 새로고침해도 PIN 을 다시 묻지 않고, 탭을 닫으면 사라진다. `잠금` 버튼으로 즉시 잠글 수 있다.
- **안건 관리 대시보드** (로그인 후, 15초 자동 새로고침)
  - 상단: `제출 화면 ↗`(새 탭, https://sungae-vote.github.io/agenda/) · `회원 관리` · `설정` · `전체 월별 인쇄` · `이 달 문서 인쇄` · `CSV 내보내기` · `시트 열기`(sheets_sheet_url 이 있을 때) · `잠금`
  - 상태 필터(전체·접수·검토중·반영·보류), 월별 보기 칩(`전체` + 월 칩, `전체`에선 월별 섹션), 검색, 새로고침
  - 상태 변경·관리자 메모 저장, 개별 삭제, 전체 삭제
  - **CSV**: `전체`면 `자치회_안건_YYYYMMDD.csv`, 특정 월이면 `자치회_안건_YYYY-MM.csv` (UTF-8 BOM, 현재 상태·검색 조건 적용)
  - **A4 인쇄**: `전체 월별 인쇄` · `이 달 문서 인쇄` · 월 섹션의 `이 달 인쇄` → 인쇄 미리보기 모달(A4 210×297mm, `월마다 새 페이지에서 시작` 옵션) → `인쇄 / PDF 저장`(`window.print()`). 현재 상태 필터·검색어 적용.
- **회원 관리 모달**: `등록된 회원 N명` · 이름 한 명 추가 · 여러 명 일괄 추가(줄바꿈/쉼표) · 이름 칩 개별 삭제 · `전체 삭제`. 명단은 공개되지 않고 관리자 PIN RPC 로만 조회·수정.
- **설정 모달**: 앱 제목 · 제출 버튼 문구 · 안내 문구 · **제출 기한**(날짜 · `기한 없음` · 미리보기 · `기한이 지나면 자동으로 제출 마감` · 저장) · **구글 시트 연동**(연동 배지 · 시트 열기 · 웹 앱 URL 입력/저장/해제 · `Apps Script 코드 복사` · `테스트 행 보내기`) · **푸시 알림** · **관리자 PIN 변경** · **얼굴 인식/생체인증 등록·해제**. 모두 DB `agenda_settings` 에 저장되고 제출 사이트(`/agenda/`)에 바로 반영된다.
- **푸시 알림(Web Push, 설정 모달)**: 새 안건 등록을 이 기기로 즉시 받는다(표준 Web Push, VAPID). 상태 배지 `켜짐`/`꺼짐`/`홈 화면 추가 필요` · 아이폰 Safari 탭이면 안내 문구 `아이폰에서는 공유 → 홈 화면에 추가 후 연 앱에서 알림을 켤 수 있어요.` · `등록된 기기 N대` · `알림 켜기` · `테스트 알림 보내기` · `알림 끄기`. 대시보드 상단에도 이 기기 알림이 꺼져 있으면 작은 `알림 켜기` 칩이 뜬다(설정 모달의 푸시 알림 섹션으로 이동).
  - 켜기: `Notification.requestPermission()` → `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY })` → RPC `agenda_admin_save_push_sub` 로 endpoint·p256dh·auth 저장.
  - 끄기: RPC `agenda_admin_delete_push_sub` + `subscription.unsubscribe()`.
  - 테스트: `POST <PUSH_URL> { action: "test", pin }` → Edge Function 이 PIN 확인 후 등록 기기 전체로 `테스트 알림입니다` 발송.
  - `config.js`에는 공개 VAPID 공개키(`VAPID_PUBLIC_KEY`)와 `PUSH_URL`만 있다(개인키는 Edge Function 시크릿).
  - 서비스워커 `sw.js`: `push` 이벤트 → `showNotification(title, { body, icon, badge, data:{url} })`, `notificationclick` → 기존 `/agenda-admin/` 탭 포커스 또는 새 창으로 `https://sungae-vote.github.io/agenda-admin/` 열기.
- **PWA**: `manifest.webmanifest`(`name` 성애원 아동 자치회 안건 관리 · `short_name` 안건 관리 · `display` standalone · `theme_color`/`background_color` `#fafbff`), `sw.js`(`agenda-admin-20261228b`), `icons/*`(파란/네이비 관리 아이콘), `apple-mobile-web-app-capable`, `viewport-fit=cover`

## DB

제출 사이트와 동일한 `agenda_*` 표·RPC·관리자 PIN 을 공유한다. 이 앱은 anon 키로 아래 RPC 만 호출한다: 공개 `agenda_public_settings`, 관리자(PIN 확인) `agenda_admin_verify` · `agenda_admin_list` · `agenda_admin_update` · `agenda_admin_delete` · `agenda_admin_clear` · `agenda_admin_save_settings` · `agenda_admin_save_deadline` · `agenda_admin_save_sheets_url` · `agenda_admin_sheets_info` · `agenda_admin_change_pin` · `agenda_admin_list_members` · `agenda_admin_add_member` · `agenda_admin_bulk_add_members` · `agenda_admin_delete_member` · `agenda_admin_clear_members` · `agenda_admin_save_push_sub` · `agenda_admin_delete_push_sub` · `agenda_admin_push_count`.
