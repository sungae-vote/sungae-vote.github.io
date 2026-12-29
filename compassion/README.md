# 성애원 컴패션 후원금 관리 시스템 (/compassion/)

- **라이브**: https://sungae-vote.github.io/compassion/
- **배포 저장소**: `sungae-vote/sungae-vote.github.io` 의 **`compassion/` 폴더만** (루트 투표 앱 `/` · `/doc-hub/` · `/agenda/` · `/agenda-admin/` 과 완전히 별개)
- **원본 소스**: `documents/sungae-compassion-app/`
- **참고 양식**: 사용자가 보낸 스프레드시트 사진 「2027년 성애원 컴패션 비 확인표」 (기관 한국컴패션 / 기부자명 / 관리기관 사회복지법인 성애원(아동자치회) / 매월 기부금 / 월 × A~F동 체크·금액 / 합계 / 제출일자)

## 로그인 · 역할별 권한 (서버 측 RBAC)

- 접속 즉시 **아이디 + 비밀번호/PIN 로그인 화면**. 빠른 선택 버튼(회장/회계/담당 관리자)으로 아이디를 채울 수 있고 Enter 로 로그인한다.
- 로그인 성공 시 서버(`compassion_login`)가 **세션 토큰**(64자 난수)을 발급하고 `sessionStorage` 에만 보관한다(탭을 닫으면 다시 로그인). 상단 `로그아웃` 즉시 서버 세션도 삭제.
- 비밀번호/PIN 은 `pgcrypto` **bcrypt 해시**(`crypt` + `gen_salt('bf',10)`)로만 저장한다. 평문 저장 없음.
- **초기 계정 3개** (로그인 화면 아래 안내 · 설정 → 내 계정에서 변경 권장):

| 아이디 | 이름 | 역할 | 초기 비밀번호/PIN | 권한 |
|---|---|---|---|---|
| `president` | 회장 | 회장 (`president`) | `2027` | 7개 메뉴 전체 조회·추가·수정·삭제·백업/복원·계정/권한·금액 규칙 |
| `treasurer` | 회계 | 회계 (`treasurer`) | `2028` | 조회 + **후원금 입력·수정·수납 관리** + 자료 내보내기·스냅샷 저장. 아동 정보 편집/삭제·설정/권한 변경·백업/복원은 서버가 `FORBIDDEN` 거부 |
| `staff` | 담당 관리자 | 담당 관리자 (`staff`) | `2029` | **조회 전용** (대시보드·확인표·수납 내역·월별 통계·연도별 자료). 아동 개인정보는 설정의 ‘담당 관리자에게 아동 개인정보 열람 허용’이 켜져 있을 때만 조회 가능 |

- **이 기기 얼굴 인식(WebAuthn)** 선택 지원: 설정 → 내 계정 → `이 기기 등록` 후 로그인 화면의 `이 기기 얼굴 인식으로 열기`로 로그인(등록한 기기 localStorage 에만 저장, 해제 가능).
- **서버 측 검증**: 모든 RPC 는 `SECURITY DEFINER` + `p_token` 세션 검증(`compassion_auth`) 후 역할을 확인한다. `anon` 키로는 어떤 `compassion_*` 표도 직접 SELECT/INSERT/UPDATE/DELETE 불가(**401**).

## 7개 메뉴

1. **대시보드** — 기준 연도·월 선택. KPI 7개(전체 후원 참여 아동 수 / 이번 달 목표액 / 이번 달 실제 납부 금액 / 납부 완료 / 미납 / 미확인 / 연간 누적 후원금), **월별 후원 현황 그래프**(목표 vs 실제, SVG), 수납 상태 요약(스택바 + 12개월 표), 미납·미확인 아동 빠른 목록(회장·회계는 `완료 처리` 원클릭).
2. **아동 개인 정보 관리** — 아동 이름*, 소속 동(A~F동), 학년(미취학/초1~초6/중1~중3/고1~고3/기타), 후원 아동 이름, 후원 시작일, 월별 후원금(비우면 기본 규칙), 참여 상태(참여중/중단/졸업), 특이사항, 사진(600px 이하 JPEG 자동 축소 → `photo_data`). 추가/수정/삭제(확인 모달)/이름 검색/동별·상태 필터/참여 여부 원클릭 토글. 회장만 편집.
3. **컴패션 후원금 확인표** — `{연도}년 성애원 컴패션 비 확인표`. 상단 정보(기관·기부자명 편집·관리기관·매월 기부금 규칙 요약), 12개월 × A~F동 표: 연파랑 행 = 납부 체크박스 + 상태 배지(완료/미납/미확인), 금액 행 = 금액 선택 드롭다운 + 직접 금액 입력 + 동별 상세(상태·납부일·메모·아동별 수납 연결·`수납 합계 반영`), 합계(실제 입력 금액만 합산), 제출일자. 하단 연간 합계, `아동별 수납 합계 참고` 토글, **월별 자료 저장**(스냅샷), **A4 인쇄/PDF 1페이지**. 모바일 월별 카드 보기 ↔ 표 보기.
   - **체크박스만 체크하면 금액은 0원 그대로(배지 미확인)** — 실제 입력한 금액만 합계·통계에 반영. 체크 + 금액 입력 시 완료로 바뀐다.
4. **후원금 수납 내역** — 연도·월·동·상태·아동명 필터, `미납·미확인만` 토글. 참여 아동 × 월 자동 목록: 아동/동/학년/적용 목표액(규칙 자동: 초4 10월부터 1,000→2,000원)/실제 납부 금액/납부 상태(원클릭 셀렉트)/납부 날짜/메모. 행별 즉시 저장 + 체크 선택 → **선택 일괄 적용**(상태·금액·날짜). **동별 집계 비교**(확인표 ↔ 아동 수납 합계)와 `수납 합계 반영` 버튼. **과거 월 보존**: 이미 저장된 월의 목표액·납부 기록은 규칙을 바꿔도 덮어쓰지 않음.
5. **월별 통계** — 연도 선택. KPI(연간 총 후원금·목표·달성률·완료·미납/미확인), 월별 통계 표(목표/실제/완료/미납/미확인/달성률), 동별 후원금 합계 표 + 가로 막대 그래프, 월별 목표 vs 실제 막대 그래프, 아동별 후원금 합계 표.
6. **연도별 자료 관리** — 연도 선택. **엑셀(.xlsx) 다운로드**(SheetJS 로컬 번들, 시트 3개 `확인표`·`수납내역`·`통계`), 확인표/수납내역 CSV(UTF-8 BOM), **PDF 확인표 출력(A4)**, **아동 통계 인쇄(A4)**, 월별 자료 저장 + 저장 이력(조회/삭제), **납부 기록 검색**(아동명·동·금액 이상/이하·기간), **데이터 백업(JSON 다운로드)·복원(JSON 업로드, 회장 전용, 확인 모달)**.
7. **관리자 설정** — 기본 정보(기관명·기부자명·관리기관), **전체 월별 기본 목표**(기본 1~8월 45,000원 / 9~12월 50,000원), **학년별 금액 규칙**(기본 `초4` 10월부터 1,000원→2,000원, 추가/수정/삭제), 금액 선택지(기본 0·1,000·2,000·5,000·10,000·15,000·20,000·25,000·30,000·45,000·50,000원), 동 이름 관리(추가·이름 변경 시 기록 이전·삭제), 연도 관리, **관리자 계정 및 권한 관리**(계정 추가/수정/삭제·비밀번호 변경·담당 관리자 아동 개인정보 열람 허용 토글), 내 계정(본인 비밀번호 변경·얼굴 인식 등록).

## 금액 규칙 적용 순서 (아동 × 월 목표액)

1. 아동의 **개별 월별 후원금**(`monthly_amount`)이 입력돼 있으면 그 금액
2. **학년별 금액 규칙** — 해당 학년이면 `from_month` 전에는 `before_amount`, 시작 월부터 `amount` (기본: 초4 → 1~9월 1,000원, 10~12월 2,000원)
3. **전체 월별 기본 목표** — `monthly_goals[월-1]` (기본 1~8월 45,000원, 9~12월 50,000원)

납부 기록(`compassion_payments`)은 처음 저장할 때의 `expected_amount` 를 보존하므로 이후 규칙을 바꿔도 과거 월 기록은 그대로다.

## DB (Supabase `doc-manager-cloud`, ref `cscpxqyvtdypttyrlfrz`)

기존 `dm_*` · `council_documents` · `vote_*` · `hub_*` · `agenda_*` · `sc_*` 표·버킷·PIN 은 건드리지 않고 **`compassion_*` 만** 사용한다. 스키마: `supabase/schema.sql` (재실행 안전).

| 표 | 내용 |
|---|---|
| `compassion_users` | 관리자 계정 (`username` unique · `display_name` · `role` president/treasurer/staff · `pass_hash` bcrypt · `active`) |
| `compassion_sessions` | 서버 세션 토큰 (`token` · `user_id` · `expires_at` 12시간) |
| `compassion_settings` | `key`/`value jsonb` — org_name, donor_name, manager_org, monthly_goals(12), grade_rules, buildings, amount_options, years, staff_can_view_children |
| `compassion_children` | 이름·소속 동·학년·후원 아동 이름·후원 시작일·월별 후원금(null=규칙)·참여 상태(참여중/중단/졸업)·특이사항·photo_data·created_at… |
| `compassion_records` | 확인표 동×월 (`year`,`month`,`building`, `checked`, `amount`, `paid_date`, `status` paid/unpaid/unknown, `memo`), unique(year,month,building) |
| `compassion_months` | 월별 `submitted_date` · `memo` |
| `compassion_payments` | 아동×월 수납 (`expected_amount`, `paid_amount`, `status`, `paid_date`, `memo`), unique(year,month,child_id), 아동 삭제 시 cascade |
| `compassion_snapshots` | 월별 자료 스냅샷 (`year`,`month`,`label`,`summary jsonb`,`payload jsonb`,`created_by`,`created_at`) |

### 보안

- 8개 표 모두 **RLS ON** + `anon`/`authenticated`/`public` 직접 권한 회수 → REST 직접 접근 **401**.
- 공개 RPC(모두 SECURITY DEFINER, `p_token` 검증): `compassion_login` · `compassion_logout` · `compassion_me` · `compassion_bootstrap` · `compassion_get_photo` · `compassion_save_child` · `compassion_delete_child` · `compassion_save_record` · `compassion_save_month` · `compassion_save_payment` · `compassion_delete_payment` · `compassion_save_settings` · `compassion_rename_building` · `compassion_save_snapshot` · `compassion_get_snapshot` · `compassion_delete_snapshot` · `compassion_user_save` · `compassion_user_delete` · `compassion_change_password` · `compassion_backup` · `compassion_restore`.
- 내부 도우미 `compassion_auth` · `compassion_can_view_children` · `compassion_settings_json` · `compassion_children_basic` · `compassion_children_full` 은 anon 실행 불가.
- 아동 사진은 공개 버킷/URL 없이 `photo_data` 에만 보관. `compassion_bootstrap` 은 권한 없는 역할(담당 관리자 기본값)에 `children_full = null` 을 반환하고 `compassion_get_photo` 도 `FORBIDDEN` 으로 거부한다.
- 마지막 활성 회장 강등·삭제, 본인 계정 삭제 불가. 비밀번호 변경 시 다른 세션은 해제된다.

## 파일

- `index.html` · `styles.css` · `config.js` · `manifest.webmanifest` · `sw.js`
- `js/core.js` (상태·유틸·로그인·세션·모달·라우팅) · `js/print.js` (A4 인쇄) · `js/dashboard.js` · `js/children.js` · `js/sheet.js` · `js/payments.js` · `js/stats.js` · `js/archive.js` · `js/settings.js` · `js/main.js`
- `vendor/supabase-js.min.js` · `vendor/xlsx.full.min.js` (SheetJS 0.20.3, 로컬 번들)
- `icons/` — icon-192 · icon-512 · icon-maskable-512 · apple-touch-icon · favicon-32
- `supabase/schema.sql` — DDL · RPC 전체

## 초기 상태 (배포 시)

- 계정 3개: `president / 2027`, `treasurer / 2028`, `staff / 2029`
- 기관 `한국컴패션` · 기부자명 `사회복지법인 성애원(아동자치회)` · 관리기관 `사회복지법인 성애원(아동자치회)`
- 월별 목표 `1~8월 45,000원 · 9~12월 50,000원`, 학년별 규칙 `초4 10월부터 1,000원 → 2,000원`
- 동 `A동`~`F동`, 금액 선택지 `0 / 1,000 / 2,000 / 5,000 / 10,000 / 15,000 / 20,000 / 25,000 / 30,000 / 45,000 / 50,000원`, 연도 `2026 · 2027`
- 담당 관리자 아동 개인정보 열람: 꺼짐 · 아동 0명 · 확인표/수납/스냅샷 0건
