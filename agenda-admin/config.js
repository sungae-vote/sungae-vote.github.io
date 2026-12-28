/* =========================================================
   자치회 안건 관리 · 클라우드 연결 설정  (/agenda-admin/)
   ---------------------------------------------------------
   Supabase 프로젝트 doc-manager-cloud (서울 리전)
   - 제출 사이트(/agenda/)와 같은 표(agenda_submissions / agenda_settings /
     agenda_members)를 공유합니다. anon 은 표에 직접 접근하지 못하고 RPC 로만 동작합니다.
   기존 hub_* · dm_* · council_documents · vote_* · sc_* 표는 사용하지 않습니다.
   이 키는 공개되어도 되는 publishable 키입니다.
   ========================================================= */
window.AGENDA_CONFIG = {
  SUPABASE_URL: "https://cscpxqyvtdypttyrlfrz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_u7v0ZJnps83muvhT73sfew_En8o6PDY",

  DEFAULT_APP_TITLE: "성애원 아동 자치회 안건 제출",
  DEFAULT_SUBMIT_LABEL: "제출하기",

  STATUSES: ["접수", "검토중", "반영", "보류"],

  /* 대시보드 자동 새로고침 주기(ms) — 다른 기기에서 올라온 안건 반영 */
  REFRESH_MS: 15000,

  /* 새 안건 즉시 푸시(Web Push) — VAPID 공개키만. 개인키는 Edge Function 시크릿에만 있음 */
  VAPID_PUBLIC_KEY: "BGeJl5z4-dePL_0XOBUMoItUQvYJs-wRSbgJnJEV4zu-HpNpJp7vsBnEZTUwoutviCtdkESJQByMBImf7qkpr70",
  PUSH_URL: "https://cscpxqyvtdypttyrlfrz.supabase.co/functions/v1/agenda-push"
};
