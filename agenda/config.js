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
  DEFAULT_SUBMIT_LABEL: "제출하기",

  // 안건 제출 즉시 푸시 알림(ntfy.sh) — 추측 어려운 비공개 랜덤 토픽.
  // 알림 본문에는 작성자·제목·내용을 넣지 않고 접수번호만 보냅니다.
  NTFY_TOPIC: "sungae-ag-a03c31aed2ba44aa"
};
