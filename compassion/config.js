/* =========================================================
   성애원 컴패션 관리 앱 · 클라우드 연결 설정  (/compassion/)
   ---------------------------------------------------------
   Supabase 프로젝트 doc-manager-cloud (서울 리전)
   - 이 앱 전용 표: compassion_settings / compassion_records /
     compassion_months / compassion_children
   - anon 은 표에 직접 접근하지 못하고 PIN 검증 RPC 로만 동작합니다.
   기존 dm_* · council_documents · vote_* · hub_* · agenda_* · sc_* 는 사용하지 않습니다.
   이 키는 공개되어도 되는 publishable 키입니다.
   ========================================================= */
window.COMPASSION_CONFIG = {
  SUPABASE_URL: "https://cscpxqyvtdypttyrlfrz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_u7v0ZJnps83muvhT73sfew_En8o6PDY",

  /* 다른 기기 변경 자동 반영 주기(ms) */
  REFRESH_MS: 15000,

  /* 아동 사진 리사이즈 기준 (DB 에는 리사이즈 JPEG data URL 만 보관) */
  PHOTO_MAX: 600,
  PHOTO_QUALITY: 0.78,
  PHOTO_MAX_CHARS: 1400000,

  APP_VERSION: "20261229b"
};
