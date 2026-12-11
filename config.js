/* =========================================================
   2027년 자치회 임원 선거 투표 · 클라우드 연결 설정
   ---------------------------------------------------------
   Supabase 프로젝트 doc-manager-cloud (서울 리전)
   - 이 앱 전용 표: vote_settings / vote_candidates
                   vote_participants / vote_ballots
   기존 dm_* · council_documents 표는 사용하지 않습니다.
   이 키는 공개되어도 되는 publishable 키입니다.
   ========================================================= */
window.VOTE_CONFIG = {
  SUPABASE_URL: "https://cscpxqyvtdypttyrlfrz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_u7v0ZJnps83muvhT73sfew_En8o6PDY",
  DEFAULT_POSITIONS: ["회장", "부회장", "서기", "회계"],

  /* 포스터 이미지 저장소 (Supabase Storage, 공개 읽기 버킷) */
  POSTER_BUCKET: "vote-posters",

  /* 개표 결과 구글 시트 (관리자 → 개표 결과 · 데이터 탭의 ‘구글 시트 열기’) */
  RESULT_SHEET_ID: "1JovFr7Vh-Ys2Q_-OPfZ-JisIPnv4EBa1kdjUrJDwpSI",
  RESULT_SHEET_URL: "https://docs.google.com/spreadsheets/d/1JovFr7Vh-Ys2Q_-OPfZ-JisIPnv4EBa1kdjUrJDwpSI/edit"
};
