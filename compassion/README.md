# 성애원 컴패션 관리 (/compassion/)

- **라이브**: https://sungae-vote.github.io/compassion/
- **배포 저장소**: `sungae-vote/sungae-vote.github.io` 의 **`compassion/` 폴더만** (루트 투표 앱 `/` · `/doc-hub/` · `/agenda/` · `/agenda-admin/` 과 완전히 별개)
- **원본 소스**: `documents/sungae-compassion-app/`
- **참고 양식**: 사용자가 보낸 스프레드시트 사진 `2027년 성애원 컴패션 비 확인표` (기관 한국컴패션 / 기부자명 사회복지 법인 성애원 (아동자치회) / 매월_50,000원 / 월 × A~F동 체크·금액 / 합계 / 제출일자)

## 화면

1. **PIN 잠금 화면** (접속 즉시)
   - 관리자 PIN 입력(숫자 패드 + PC 키보드 숫자·Backspace·Enter). 초기 PIN **`2027`**.
   - PIN 은 DB 에 sha256 해시로만 저장되고, `compassion_verify_pin` RPC 로 검증한다. 틀리면 “PIN이 맞지 않습니다.” 안내.
   - 기기별 얼굴 인식(WebAuthn · Face ID / Touch ID / Windows Hello)을 설정에서 등록하면 잠금 화면에서 PIN 대신 쓸 수 있다(등록한 기기 localStorage 에만 저장, PIN 바꾸면 재등록 필요).
   - 세션(sessionStorage)에 PIN 을 임시 보관하므로 새로고침에는 유지되고, 탭/앱을 닫으면 다시 PIN 을 묻는다. 상단 `잠금` 버튼으로 즉시 잠금.
2. **탭 1 · 확인표** (기본)
   - 연도 탭 (`2026년` / `2027년` / `+ 연도 추가`) — 기본은 가장 최근 연도.
   - 상단 정보 표(기관 · 기부자명 · 매월 기부금)와 사진과 같은 양식의 12개월 표: 월 / A~F동(연파랑 체크박스 행) / 금액 행(드롭다운: 선택 안 함 = 0원, 5,000원 … 50,000원 — 설정에서 편집) / 합계(파란 글씨 자동 합산) / 제출일자.
   - 바꾸면 자동 저장(300ms 디바운스). 우상단 `동기화됨 · 방금` 표시, 다른 기기 변경은 15초마다 자동 반영.
   - 모바일: 월별 카드 보기(기본) ↔ 표 보기 전환. 카드에는 동별 체크·금액, 제출일자, 메모.
   - 하단 **연간 합계**(총액 · 연간 목표 = 매월 기부금 × 12 · 달성률 진행바 · 확인 건수 · 제출 완료 월 수).
   - **A4 인쇄 / PDF**: `@media print` A4 세로 1페이지 — 사진과 같은 표 양식(체크 표시, 선택한 금액, 제출일자 `YYYY-MM-DD`, 연간 합계)으로 인쇄. 카드 보기 상태여도 인쇄는 항상 표 양식.
   - **CSV 내보내기**: 선택 연도 전체, UTF-8 BOM.
3. **탭 2 · 아동 개인 정보**
   - 검색(이름·아동번호·국가·학교·취미) + 상태 필터(전체/후원중/종료), 카드 그리드, `아동 등록` 모달.
   - 필드: 사진(600px 이하 JPEG 리사이즈 → `photo_data` 에만 보관), 이름, 컴패션 아동번호, 국가/지역, 생년월일(만 나이 자동), 성별, 학교/학년, 좋아하는 것/취미, 후원 시작일, 상태, 메모, 편지 기록(날짜·내용 추가/삭제).
   - 상세 모달: 정보·메모·편지 타임라인 + 수정 / 프로필 인쇄(A4 1페이지) / 삭제(확인 모달).
4. **탭 3 · 설정**
   - 기본 정보(기관명 · 기부자명 · 매월 기부금) — 바꾸면 자동 저장.
   - 동 목록 추가/이름 변경(기존 기록도 함께 옮김)/삭제, 금액 선택지 추가/삭제, 연도 추가/삭제.
   - 관리자 PIN 변경(숫자 4~8자리), 이 기기 얼굴 인식 등록/해제, 동기화 상태(마지막 동기화 · 저장 대기 · 지금 새로고침 · 잠금).

## DB (Supabase `doc-manager-cloud`, ref `cscpxqyvtdypttyrlfrz`)

기존 `dm_*` · `council_documents` · `vote_*` · `hub_*` · `agenda_*` · `sc_*` 표·버킷·PIN 은 건드리지 않고 **`compassion_*` 만** 추가한다. 스키마: `supabase/schema.sql` (재실행 안전).

| 표 | 내용 |
|---|---|
| `compassion_settings` | `key` / `value jsonb` / `updated_at` — `admin_pin_hash`(sha256 hex) · `org_name` · `donor_name` · `monthly_goal` · `buildings` · `amount_options` · `years` |
| `compassion_records` | `year` · `month` · `building` · `checked` · `amount` · `updated_at`, `unique(year, month, building)` |
| `compassion_months` | `year` · `month` · `submitted_date` · `memo` · `updated_at`, PK`(year, month)` |
| `compassion_children` | `id` · `child_code` · `name` · `country` · `birth_date` · `gender` · `school` · `hobby` · `start_date` · `status`(후원중/종료) · `photo_data` · `memo` · `letters jsonb` · `created_at` · `updated_at` |

### 보안

- 네 표 모두 **RLS ON** + `anon`/`authenticated`/`public` 직접 권한 전면 회수 → REST 직접 SELECT/INSERT/UPDATE/DELETE **401**.
- 모든 읽기·쓰기는 **PIN 검증 SECURITY DEFINER RPC** 로만:
  - `compassion_verify_pin(p_pin)` → boolean
  - `compassion_get_all(p_pin)` → `{settings, records, months, children}` (아동 사진 본문 `photo_data` 는 제외, `has_photo`·`photo_ver` 만)
  - `compassion_get_photo(p_pin, p_id)` → 해당 아동 사진 data URL 한 장
  - `compassion_save_record(p_pin, p_year, p_month, p_building, p_checked, p_amount)`
  - `compassion_save_month(p_pin, p_year, p_month, p_submitted_date, p_memo)` (둘 다 비면 행 삭제)
  - `compassion_save_child(p_pin, p_child)` → 신규/수정(upsert)
  - `compassion_delete_child(p_pin, p_id)` → boolean
  - `compassion_save_settings(p_pin, p_settings)` → 부분 갱신(PIN 해시는 못 건드림)
  - `compassion_change_pin(p_pin, p_new_pin)` → 숫자 4~8자리
  - `compassion_rename_building(p_pin, p_old, p_new)` → 동 이름 변경 + 기존 기록의 동 이름 이전
  - 내부 도우미 `compassion_pin_ok(text)` · `compassion_settings_json()` 은 anon 실행 권한 없음(401).
- **아동 사진 보호**: 공개 버킷/공개 URL 없이 `compassion_children.photo_data` 에만(600px 이하 JPEG data URL, 1.4MB 문자 상한) 저장. PIN 검증 RPC 없이는 표·사진 모두 조회 불가.
- PIN 이 바뀌면 다른 기기의 저장된 PIN 요청은 `PIN_MISMATCH` 로 거절되어 앱이 자동으로 잠금 화면으로 돌아간다.

## 파일

- `index.html` · `styles.css` · `app.js` · `config.js` · `manifest.webmanifest` · `sw.js`
- `vendor/supabase-js.min.js`
- `icons/` — `icon-192.png` · `icon-512.png` · `icon-maskable-512.png` · `apple-touch-icon.png` · `favicon-32.png` (연파랑 파랑 하트 + 체크, 불투명 RGB)
- `supabase/schema.sql` — DDL 전체

## 초기 상태

- 관리자 PIN **`2027`**, 기관 `한국컴패션`, 기부자명 `사회복지 법인 성애원 (아동자치회)`, 매월 기부금 `50,000원`
- 동 `A동`~`F동`, 금액 선택지 `0 / 5,000 / 10,000 / 15,000 / 20,000 / 25,000 / 30,000 / 50,000원`, 연도 `2026 · 2027`
- 기록·아동 0건 (검증용 테스트 데이터는 모두 삭제)
