/* =========================================================
   자치회 안건 제출 · 클라우드 연결 설정
   ---------------------------------------------------------
   Supabase 프로젝트 doc-manager-cloud (서울 리전)
   - 이 앱 전용 표: agenda_submissions / agenda_settings
     (anon 은 표에 직접 접근하지 못하고 RPC 로만 동작합니다)
   - 관리자 기능은 별도 사이트(/agenda-admin/)에서 같은 DB 로 동작합니다.
   기존 hub_* · dm_* · council_documents · vote_* · sc_* 표는 사용하지 않습니다.
   이 키는 공개되어도 되는 publishable 키입니다.
   ========================================================= */
window.AGENDA_CONFIG = {
  SUPABASE_URL: "https://cscpxqyvtdypttyrlfrz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_u7v0ZJnps83muvhT73sfew_En8o6PDY",

  DEFAULT_APP_TITLE: "성애원 아동 자치회 안건 제출",
  DEFAULT_SUBMIT_LABEL: "제출하기"
};
