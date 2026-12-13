/* =============================================================
   성애원 아동자치회 통합 문서관리 시스템 · 설정
   Supabase 프로젝트: doc-manager-cloud (서울 리전)
   - 이 앱 전용 표: hub_* / 버킷: hub-files
   - 아래 publishable 키는 공개되어도 되는 키입니다.
   ============================================================= */
window.HUB_CONFIG = {
  SUPABASE_URL: "https://cscpxqyvtdypttyrlfrz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_u7v0ZJnps83muvhT73sfew_En8o6PDY",
  BUCKET: "hub-files",
  APP_NAME: "성애원 아동자치회 통합 문서관리 시스템",
  ORG_NAME: "성애원 아동자치회",
  SHEET_DOC_PREFIX: "sungae-hub"
};

/* 문서 분류 9개 (고정) */
window.HUB_CATEGORIES = [
  {
    id: 1, name: "성애원 아동 자치회의록", short: "자치회의록", sub: "2022년~현재", icon: "i-hall",
    desc: "월별·분기별 자치회의 회의록 원본",
    defaultFolders: ["2022년", "2023년", "2024년", "2025년", "2026년", "2027년 1분기", "2027년 2분기", "2027년 3분기", "2027년 4분기"],
    docTypes: ["정기회의", "임시회의", "분과회의", "간담회"]
  },
  {
    id: 2, name: "성애원 아동 자치회의록 (게시용)", short: "게시용 회의록", sub: "원본과 분리", icon: "i-megaphone",
    desc: "개인정보·내부 내용을 제외한 게시용 회의록",
    defaultFolders: ["2025년", "2026년", "2027년"],
    docTypes: ["게시용", "가정통신", "공지"]
  },
  {
    id: 3, name: "성애원 아동생활 규칙", short: "아동생활 규칙", sub: "개정안·시행", icon: "i-rules",
    desc: "개정안과 최종 시행본, 개정일·시행일·변경 이력",
    defaultFolders: ["개정안", "최종 시행본", "변경 이력"],
    docTypes: ["개정안", "최종 시행본", "개정 사유서"]
  },
  {
    id: 4, name: "아동 자치회칙", short: "자치회칙", sub: "개정안·시행", icon: "i-charter",
    desc: "자치회칙 개정안과 시행본",
    defaultFolders: ["개정안", "최종 시행본", "변경 이력"],
    docTypes: ["개정안", "최종 시행본", "제·개정 공고"]
  },
  {
    id: 5, name: "임원서류 및 후보", short: "임원서류", sub: "직책별", icon: "i-badge",
    desc: "회장·부회장·서기·회계 후보 서류와 임명장",
    defaultFolders: ["회장", "부회장", "서기", "회계", "공통"],
    docTypes: ["후보자 등록 서류", "임명장", "선거 결과", "임원 명단"]
  },
  {
    id: 6, name: "자치회 통장정리 사용 내역", short: "통장정리", sub: "수입·지출 원장", icon: "i-wallet",
    desc: "수입·지출·잔액 자동 계산 원장, 증빙 첨부",
    defaultFolders: ["2026년", "2027년 1분기", "2027년 2분기", "2027년 3분기", "2027년 4분기"],
    docTypes: ["월별 장부", "분기 결산", "연간 결산"]
  },
  {
    id: 7, name: "자치회의 결과", short: "회의 결과", sub: "안건별 처리", icon: "i-check",
    desc: "안건별 처리 결과·담당자·결정사항·진행 상태",
    defaultFolders: ["2026년", "2027년"],
    docTypes: ["안건 처리 결과", "이행 점검"]
  },
  {
    id: 8, name: "컴패션 해외 후원 사업 - 에토", short: "컴패션 후원", sub: "에토", icon: "i-globe",
    desc: "에토 후원 자료·참여 현황·납부 내역",
    defaultFolders: ["후원 자료", "참여 현황", "납부 내역"],
    docTypes: ["후원 안내", "참여 현황", "납부 내역", "감사 편지"]
  },
  {
    id: 9, name: "프로그램 계획서 및 보고서", short: "프로그램", sub: "계획·결과", icon: "i-plan",
    desc: "프로그램 계획서와 결과 보고서",
    defaultFolders: ["2026년", "2027년 1분기", "2027년 2분기", "2027년 3분기", "2027년 4분기"],
    docTypes: ["프로그램 계획서", "결과 보고서", "참여 신청서", "평가서"]
  }
];

/* 역할 */
window.HUB_ROLES = {
  superadmin: { label: "최고 관리자", order: 0 },
  chair: { label: "회장", order: 1 },
  vice_chair: { label: "부회장", order: 2 },
  secretary: { label: "서기", order: 3 },
  treasurer: { label: "회계", order: 4 },
  member: { label: "일반 회원", order: 5 },
  guest: { label: "게스트", order: 6 }
};

/* 결재선 */
window.HUB_APPROVAL_STEPS = [
  { step: 1, name: "담당" },
  { step: 2, name: "자치회장" },
  { step: 3, name: "과장" },
  { step: 4, name: "국장" },
  { step: 5, name: "원장" }
];

window.HUB_STATUS = {
  draft: { label: "작성 중", cls: "st-draft" },
  requested: { label: "결재 요청", cls: "st-requested" },
  reviewing: { label: "검토 중", cls: "st-reviewing" },
  approved: { label: "승인 완료", cls: "st-approved" },
  rejected: { label: "반려", cls: "st-rejected" }
};
