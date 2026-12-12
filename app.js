/* =========================================================
   2027년 자치회 임원 선거 투표
   - 로그인 없이 링크로 참여
   - 1인 1표: vote_participants(해시) / 무기명: vote_ballots(후보만)
   ========================================================= */
(function () {
  "use strict";

  const CFG = window.VOTE_CONFIG || {};
  const POS_DEFAULT = CFG.DEFAULT_POSITIONS || ["회장", "부회장", "서기", "회계"];
  const STATUS = {
    upcoming: { label: "투표 예정", cls: "upcoming" },
    open: { label: "투표 진행중", cls: "open" },
    closed: { label: "투표 종료", cls: "closed" }
  };
  const SALT = "vote2027";
  const MODE_LABEL = { yesno: "찬성 · 반대 · 기권", choice: "후보 중 1명" };
  const YESNO_LABEL = { approve: "찬성", reject: "반대", abstain: "기권" };

  /* ---------------------------------------------------------
     화면 문구 (관리자 → 화면 편집) — 비우면 기본값
     --------------------------------------------------------- */
  const TEXT_DEFS = [
    { k: "bar_title", g: "공통", label: "상단 바 제목 (비우면 선거 제목 사용)", def: "" },
    { k: "check_btn", g: "공통", label: "‘투표 완료 확인’ 버튼", def: "투표 완료 확인" },
    { k: "admin_link", g: "공통", label: "관리자 링크 이름", def: "선거관리위원회 관리" },
    { k: "footer_org", g: "공통", label: "하단 위원회 문구", def: "2027년 자치회 선거관리위원회" },

    { k: "intro_on", g: "첫 접속 안내 창", label: "첫 접속 때 선출 안내 창 띄우기", toggle: true, def: "1",
      hint: "켜면 첫 화면에 선출 안내 창이 한 번 뜹니다. 확인을 누르면 그 탭에서는 다시 뜨지 않고, 새 탭·새 접속에서는 다시 뜹니다." },
    { k: "intro_title", g: "첫 접속 안내 창", label: "안내 창 제목", def: "선출 안내" },
    { k: "intro_body", g: "첫 접속 안내 창", label: "안내 본문 (줄바꿈 가능)", multi: true,
      def: "선거관리위원회에 사전 등록된 선거인만 투표할 수 있습니다.\n한 사람이 한 번만, 1인 1표로 참여합니다.\n선택한 내용은 무기명으로 따로 저장되어 누구도 확인할 수 없습니다." },
    { k: "intro_btn", g: "첫 접속 안내 창", label: "확인 버튼 문구", def: "확인" },

    { k: "vote_btn", g: "첫 화면", label: "투표하기 버튼", def: "투표하기" },
    { k: "home_note", g: "첫 화면", label: "투표 안내 문구 (줄바꿈 가능)", multi: true,
      def: "선거관리위원회에 등록된 선거인이 이름으로 본인 확인 후 투표합니다.\n선택한 내용은 참여 기록과 분리해 저장됩니다." },
    { k: "mode_label", g: "첫 화면", label: "‘투표 방식’ 라벨", def: "투표 방식" },
    { k: "qual_label", g: "첫 화면", label: "‘투표 자격’ 라벨", def: "투표 자격" },
    { k: "qual_value", g: "첫 화면", label: "‘투표 자격’ 값", def: "사전 등록된 선거인만 투표" },
    { k: "sec_label", g: "첫 화면", label: "‘투표 보안 원칙’ 라벨", def: "투표 보안 원칙" },
    { k: "sec_value", g: "첫 화면", label: "‘투표 보안 원칙’ 값", def: "1인 1표 · 무기명 분리 저장" },
    { k: "home_foot1", g: "첫 화면", label: "하단 안내 1줄", def: "선거관리위원회에 등록된 선거인만 투표할 수 있습니다." },
    { k: "home_foot2", g: "첫 화면", label: "하단 안내 2줄", def: "선출 결과는 개표 후 공고지로 안내됩니다." },

    { k: "verify_title", g: "본인 확인", label: "화면 제목", def: "본인 확인" },
    { k: "verify_desc", g: "본인 확인", label: "안내 문구 (줄바꿈 가능)", multi: true,
      def: "선거관리위원회에 등록된 선거인만 투표할 수 있습니다. 한 사람이 한 번만 투표할 수 있도록 명단에 등록된 이름을 입력해 주세요." },
    { k: "name_label", g: "본인 확인", label: "이름 입력 라벨", def: "이름" },
    { k: "name_ph", g: "본인 확인", label: "이름 입력 예시", def: "예: 김민수" },
    { k: "verify_btn", g: "본인 확인", label: "확인 버튼", def: "다음" },

    { k: "vote_desc", g: "투표 · 확인 · 완료", label: "투표 화면 안내", def: "직책마다 찬성 · 반대 · 기권을 고르거나 후보 1명을 선택합니다. 제출 전에 다시 확인할 수 있습니다." },
    { k: "review_lead", g: "투표 · 확인 · 완료", label: "최종 확인 제목", def: "이대로 제출할까요?" },
    { k: "review_desc", g: "투표 · 확인 · 완료", label: "최종 확인 안내", def: "제출하면 되돌릴 수 없고, 한 사람은 한 번만 투표할 수 있습니다." },
    { k: "submit_btn", g: "투표 · 확인 · 완료", label: "제출 버튼", def: "제출하기" },
    { k: "done_title", g: "투표 · 확인 · 완료", label: "완료 화면 제목", def: "투표를 마쳤습니다" },
    { k: "done_msg", g: "투표 · 확인 · 완료", label: "완료 화면 메시지", multi: true,
      def: "소중한 한 표가 기록되었습니다. 선택한 내용은 무기명으로 따로 저장되어 누구도 확인할 수 없습니다." },

    { k: "notice_doc", g: "결과 공고지", label: "문서번호 (비우면 ‘제 2027-01호’) ", def: "" },
    { k: "notice_lead", g: "결과 공고지", label: "공고 서두 문구", def: "위 선거의 투표와 개표를 마치고, 아래와 같이 선출 결과를 공고합니다." },
    { k: "notice_note1", g: "결과 공고지", label: "하단 각주 1줄", def: "※ 득표율은 해당 직책의 투표 수(찬성 · 반대 · 기권 포함) 대비 비율입니다. 찬성 · 반대 투표는 유효투표(찬성 + 반대)의 과반 찬성으로 가결됩니다." },
    { k: "notice_note2", g: "결과 공고지", label: "하단 각주 2줄", def: "※ 무기명 분리 저장 원칙에 따라 개별 선거인이 누구를 선택했는지는 이 공고에 포함하지 않습니다." },
    { k: "chair_label", g: "결과 공고지", label: "서명 라벨", def: "위원장" }
  ];
  const TEXT_DEF = TEXT_DEFS.reduce((a, d) => { a[d.k] = d.def; return a; }, {});

  /** 저장된 문구(없으면 "") */
  function T0(k) {
    const u = (state.settings && state.settings.ui_texts) || {};
    const v = u[k];
    return typeof v === "string" ? v.trim() : "";
  }
  /** 저장된 문구, 없으면 기본값 */
  function T(k) { return T0(k) || TEXT_DEF[k] || ""; }
  /** HTML에 넣을 때: 이스케이프 + 줄바꿈 */
  function TH(k) { return esc(T(k)).replace(/\n/g, "<br>"); }

  const sb = window.supabase && CFG.SUPABASE_URL
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY)
    : null;

  const app = document.getElementById("app");
  const toastEl = document.getElementById("toast");

  const state = {
    view: "home",
    loading: true,
    dbError: null,
    settings: null,
    candidates: [],
    posters: [],
    postersReady: false,
    ballot: { step: 1, name: "", voter_hash: "", picks: {} },
    check: { done: false, found: false, registered: true, ambiguous: false, at: null, name: "" },
    lastVote: { at: null },
    already: { at: null },
    roster: [],
    rosterLoaded: false,
    admin: { authed: false, tab: "settings", results: null, busy: false, posterBusy: false, editVoter: null },
    busy: false,
    channel: null,
    publicChannel: null
  };

  /* ---------------------------------------------------------
     유틸
     --------------------------------------------------------- */
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.prototype.slice.call(document.querySelectorAll(sel));

  let toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  async function sha256Hex(text) {
    if (window.crypto && window.crypto.subtle) {
      const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.prototype.map.call(new Uint8Array(buf), (b) =>
        b.toString(16).padStart(2, "0")).join("");
    }
    // 아주 오래된 브라우저용(비보안 컨텍스트) 대체 해시
    let h1 = 0x811c9dc5, h2 = 0x1000193;
    for (let i = 0; i < text.length; i++) {
      h1 = (h1 ^ text.charCodeAt(i)) * 16777619 >>> 0;
      h2 = (h2 + text.charCodeAt(i) * (i + 7)) >>> 0;
    }
    return ("fb" + h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).repeat(2);
  }

  function voterHash(name, code) {
    const n = String(name || "").replace(/\s+/g, "").trim();
    const c = String(code || "").replace(/\s+/g, "").trim();
    return sha256Hex(SALT + "|" + n + "|" + c);
  }

  /** KST 기준 표시: 2027년 3월 10일 09:00 */
  function fmtKST(iso, withTime) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
    const base = `${p.year}년 ${Number(p.month)}월 ${Number(p.day)}일`;
    if (withTime === false) return base;
    return `${base} ${String(p.hour === "24" ? "00" : p.hour).padStart(2, "0")}:${p.minute}`;
  }

  /** datetime-local 값(한국 시간 기준) → ISO */
  function localToISO(v) {
    if (!v) return null;
    return new Date(v + ":00+09:00").toISOString();
  }
  /** ISO → datetime-local 값(한국 시간 기준) */
  function isoToLocal(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
    const hh = p.hour === "24" ? "00" : p.hour;
    return `${p.year}-${p.month}-${p.day}T${hh}:${p.minute}`;
  }
  function nowStamp() { return fmtKST(new Date().toISOString()); }

  /* ---------------------------------------------------------
     아이콘
     --------------------------------------------------------- */
  const ICON = {
    seal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9.4" stroke-width="1.5" stroke-dasharray="2.4 2.1"/>
      <rect x="7.6" y="7.6" width="8.8" height="8.8" rx="2.4" stroke-width="1.5"/>
      <path d="M10.1 12.1l1.4 1.4 2.5-2.7" stroke-width="1.8"/></svg>`,
    lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.6"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>`,
    unlock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.6"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/></svg>`,
    clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="8.4"/><path d="M12 7.6V12l3 1.8"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4.5 12.6l4.6 4.6L19.5 6.8"/></svg>`,
    back: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14.5 5.5L8 12l6.5 6.5"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 7h14M9.5 7V5.2h5V7M7.5 7l.8 12.2h7.4L16.5 7"/></svg>`,
    edit: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4.5 19.5h4l10-10a2.1 2.1 0 0 0-3-3l-10 10z"/><path d="M14.5 6.5l3 3"/></svg>`,
    user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="8.4" r="3.6"/><path d="M4.8 19.4c1.3-3.4 4-5 7.2-5s5.9 1.6 7.2 5"/></svg>`,
    shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3.4l7 2.6v5.6c0 4.4-2.9 7.6-7 9-4.1-1.4-7-4.6-7-9V6z"/><path d="M9.2 12.1l2 2 3.6-4"/></svg>`,
    link: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13.5 5.5H18v4.5M18 5.5l-7 7"/><path d="M10 6H6.5a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V14"/></svg>`,
    print: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7 9V4.5h10V9"/><rect x="4" y="9" width="16" height="7" rx="1.8"/><path d="M7 16h10v4H7z"/></svg>`,
    zoom: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="11" r="6.4"/><path d="M15.6 15.6L21 21"/><path d="M8.2 11h5.6M11 8.2v5.6"/></svg>`,
    image: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.4"/><circle cx="8.6" cy="9.4" r="1.5"/><path d="M4 16.4l4.6-4.2 3.4 3.1 3-2.6 4.5 3.9"/></svg>`
  };

  function statusIcon(key) {
    if (key === "open") return ICON.unlock;
    if (key === "upcoming") return ICON.clock;
    return ICON.lock;
  }

  /* ---------------------------------------------------------
     데이터
     --------------------------------------------------------- */
  function isMissingTable(err) {
    if (!err) return false;
    const code = err.code || "";
    const msg = (err.message || "") + " " + (err.details || "");
    return code === "42P01" || code === "PGRST205" || code === "42883" ||
      /does not exist|schema cache|Could not find the table|Could not find the function/i.test(msg);
  }

  async function loadSettings() {
    const { data, error } = await sb.from("vote_settings").select("*").eq("id", "current").maybeSingle();
    if (error) throw error;
    if (!data) {
      const ins = await sb.from("vote_settings").insert({ id: "current" }).select("*").maybeSingle();
      if (ins.error) throw ins.error;
      state.settings = normalizeSettings(ins.data);
      return;
    }
    state.settings = normalizeSettings(data);
  }

  function normalizeSettings(s) {
    const o = Object.assign({}, s || {});
    o.status = STATUS[o.status] ? o.status : "open";
    o.positions = Array.isArray(o.positions) && o.positions.length ? o.positions : POS_DEFAULT.slice();
    o.election_title = o.election_title || "2027년 자치회\n임원 선거 안내";
    o.committee_label = o.committee_label || "2027년 자치회 선거관리위원회";
    o.position_modes = normalizeModes(o.position_modes, o.positions);
    o.position_active = normalizeActive(o.position_active, o.positions);
    o.ui_texts = (o.ui_texts && typeof o.ui_texts === "object" && !Array.isArray(o.ui_texts)) ? o.ui_texts : {};
    return o;
  }

  function normalizeActive(map, positions) {
    const src = (map && typeof map === "object") ? map : {};
    const out = {};
    positions.forEach((p) => { out[p] = src[p] === false ? false : true; });
    if (!positions.some((p) => out[p])) positions.forEach((p) => { out[p] = true; });
    return out;
  }

  /** 이번 선거에 포함된 직책 (제외한 직책은 투표·개표·CSV에서 뺍다) */
  function activePositions() {
    const s = state.settings;
    if (!s) return POS_DEFAULT.slice();
    return s.positions.filter((p) => s.position_active[p] !== false);
  }

  function normalizeModes(modes, positions) {
    const src = (modes && typeof modes === "object") ? modes : {};
    const out = {};
    positions.forEach((p) => { out[p] = src[p] === "choice" ? "choice" : "yesno"; });
    return out;
  }

  /** 직책의 투표 방식: yesno(찬성·반대·기권) | choice(후보 중 1명) */
  function modeOf(pos) {
    const m = state.settings && state.settings.position_modes;
    return m && m[pos] === "choice" ? "choice" : "yesno";
  }

  /** 찬반 투표의 대상 후보 (직책의 첫 번째 후보) */
  function yesnoSubject(pos) {
    return state.candidates.filter((c) => c.position === pos)[0] || null;
  }

  async function loadCandidates() {
    const { data, error } = await sb.from("vote_candidates").select("*")
      .order("position").order("sort_order").order("created_at");
    if (error) throw error;
    const posIdx = (p) => {
      const i = state.settings.positions.indexOf(p);
      return i < 0 ? 99 : i;
    };
    state.candidates = (data || []).slice().sort((a, b) => {
      const d = posIdx(a.position) - posIdx(b.position);
      if (d) return d;
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return String(a.created_at).localeCompare(String(b.created_at));
    });
  }

  /* ---------------------------------------------------------
     포스터 (선거 포스터 · 후보 공약 포스터)
     이미지는 Supabase Storage 버킷(vote-posters, 공개 읽기)에 둔다.
     --------------------------------------------------------- */
  const POSTER_BUCKET = CFG.POSTER_BUCKET || "vote-posters";
  const POSTER_MAX = { election: 1600, candidate: 1200 };
  const POSTER_QUALITY = 0.82;

  function posterUrl(path) {
    const p = String(path || "").trim();
    if (!p) return "";
    if (/^https?:\/\//i.test(p)) return p;
    return `${CFG.SUPABASE_URL}/storage/v1/object/public/${POSTER_BUCKET}/` +
      p.split("/").map(encodeURIComponent).join("/");
  }

  async function loadPosters() {
    try {
      const { data, error } = await sb.from("vote_posters").select("*")
        .order("sort_order").order("created_at");
      if (error) throw error;
      state.posters = (data || []).slice().sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return String(a.created_at).localeCompare(String(b.created_at));
      });
      state.postersReady = true;
    } catch (e) {
      state.posters = [];
      state.postersReady = false;   /* 표가 아직 없으면 포스터 없이 그대로 동작 */
    }
  }

  /** 파일을 화면에 올릴 수 있는 형태로 읽기 (EXIF 방향 자동) */
  async function decodeImage(file) {
    if (window.createImageBitmap) {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
        return { w: bmp.width, h: bmp.height, src: bmp, close: () => { if (bmp.close) bmp.close(); } };
      } catch (e) { /* 아래 <img> 방식으로 */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error("이미지를 읽지 못했습니다."));
        i.src = url;
      });
      return {
        w: img.naturalWidth || img.width,
        h: img.naturalHeight || img.height,
        src: img,
        close: () => URL.revokeObjectURL(url)
      };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  }

  /** 긴 변을 maxDim까지 줄이고 WebP(불가하면 JPEG)로 다시 저장 */
  async function encodeImage(file, maxDim) {
    const img = await decodeImage(file);
    const sw = img.w || 1, sh = img.h || 1;
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    if (ctx.imageSmoothingEnabled !== undefined) ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img.src, 0, 0, w, h);
    img.close();
    const toBlob = (type) => new Promise((res) => canvas.toBlob(res, type, POSTER_QUALITY));
    const webp = await toBlob("image/webp");
    if (webp && webp.size && webp.type === "image/webp") {
      return { blob: webp, ext: "webp", type: "image/webp", w: w, h: h };
    }
    const jpg = await toBlob("image/jpeg");
    return { blob: jpg, ext: "jpg", type: "image/jpeg", w: w, h: h };
  }

  async function uploadPosterFile(file, kind) {
    const out = await encodeImage(file, kind === "candidate" ? POSTER_MAX.candidate : POSTER_MAX.election);
    if (!out.blob || !out.blob.size) throw new Error("이미지를 변환하지 못했습니다.");
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const rand = Math.random().toString(36).slice(2, 8);
    const path = `${kind}/${stamp}-${d.getTime().toString(36)}-${rand}.${out.ext}`;
    const { error } = await sb.storage.from(POSTER_BUCKET).upload(path, out.blob, {
      contentType: out.type, cacheControl: "31536000", upsert: false
    });
    if (error) throw error;
    return { path: path, size: out.blob.size, w: out.w, h: out.h };
  }

  async function removePosterFile(path) {
    const p = String(path || "").trim();
    if (!p) return;
    try { await sb.storage.from(POSTER_BUCKET).remove([p]); } catch (e) { /* 무시 */ }
  }

  /** 사진 고르기 (취소하면 빈 배열) */
  function chooseFiles(multiple) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      if (multiple) input.multiple = true;
      input.style.position = "fixed";
      input.style.left = "-9999px";
      document.body.appendChild(input);
      let done = false;
      const finish = (files) => {
        if (done) return;
        done = true;
        input.remove();
        resolve(files);
      };
      input.addEventListener("change", () => {
        finish(Array.prototype.slice.call(input.files || []));
      });
      /* 고르지 않고 닫으면 change 가 오지 않는다 → 창이 돌아온 뒤 비어 있으면 취소로 본다
         (사진을 고른 경우에는 파일이 이미 들어 있으므로 change 를 기다린다) */
      window.addEventListener("focus", () => {
        setTimeout(() => {
          if (done) return;
          if (!(input.files || []).length) finish([]);
        }, 2500);
      }, { once: true });
      input.click();
    });
  }

  /* ---------- 포스터 크게 보기 (라이트박스) ---------- */
  let lbEl = null, lbItems = [], lbIndex = 0;

  function electionPosterItems() {
    return (state.posters || []).map((p) => ({
      src: posterUrl(p.storage_path),
      title: p.title || ""
    }));
  }

  function candidatePosterItems(cand) {
    if (!cand) return [];
    return (state.candidates || [])
      .filter((x) => x.position === cand.position && x.poster_path)
      .map((x) => ({ src: posterUrl(x.poster_path), title: `${x.position} · ${x.name} 공약 포스터` }));
  }

  function openPoster(kind, id) {
    if (kind === "election") {
      const items = electionPosterItems();
      const idx = Math.max(0, (state.posters || []).findIndex((p) => p.id === id));
      if (items.length) openLightbox(items, idx);
      return;
    }
    const cand = (state.candidates || []).find((c) => c.id === id);
    if (!cand || !cand.poster_path) return;
    const items = candidatePosterItems(cand);
    const list = (state.candidates || []).filter((x) => x.position === cand.position && x.poster_path);
    const idx = Math.max(0, list.findIndex((x) => x.id === id));
    openLightbox(items, idx);
  }

  function closeLightbox() {
    if (lbEl) { lbEl.remove(); lbEl = null; }
    document.body.classList.remove("lb-open");
  }

  function paintLightbox() {
    if (!lbEl) return;
    const it = lbItems[lbIndex] || {};
    const img = lbEl.querySelector(".lb-img");
    if (img) { img.src = it.src || ""; img.alt = it.title || "포스터"; }
    const cap = lbEl.querySelector(".lb-cap");
    if (cap) {
      cap.textContent = it.title || "";
      cap.style.display = it.title ? "" : "none";
    }
    const cnt = lbEl.querySelector(".lb-count");
    if (cnt) cnt.textContent = `${lbIndex + 1} / ${lbItems.length}`;
  }

  function openLightbox(items, index) {
    if (!items || !items.length) return;
    closeLightbox();
    lbItems = items;
    lbIndex = Math.max(0, Math.min(index || 0, items.length - 1));
    const el = document.createElement("div");
    el.className = "lb";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.innerHTML = `
      <button class="lb-btn lb-close" data-lb="close" aria-label="닫기">✕</button>
      ${items.length > 1 ? `<button class="lb-btn lb-prev" data-lb="prev" aria-label="이전 포스터">‹</button>` : ""}
      <figure class="lb-figure">
        <img class="lb-img" alt="">
        <figcaption class="lb-cap"></figcaption>
      </figure>
      ${items.length > 1 ? `<button class="lb-btn lb-next" data-lb="next" aria-label="다음 포스터">›</button>` : ""}
      ${items.length > 1 ? `<div class="lb-count"></div>` : ""}
      <p class="lb-hint">바깥을 누르거나 ESC 로 닫습니다.</p>`;
    document.body.appendChild(el);
    document.body.classList.add("lb-open");
    lbEl = el;
    paintLightbox();
    el.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-lb]");
      if (btn) {
        const a = btn.getAttribute("data-lb");
        if (a === "close") closeLightbox();
        else if (a === "prev") { lbIndex = (lbIndex - 1 + lbItems.length) % lbItems.length; paintLightbox(); }
        else if (a === "next") { lbIndex = (lbIndex + 1) % lbItems.length; paintLightbox(); }
        return;
      }
      if (ev.target === el || ev.target.classList.contains("lb-figure")) closeLightbox();
    });
  }

  /* ---------- 첫 접속 선출 안내 창 ---------- */
  const INTRO_KEY = "vote2027_intro_seen";
  let introEl = null;

  function introSeen() {
    try { return window.sessionStorage.getItem(INTRO_KEY) === "1"; } catch (e) { return false; }
  }
  function markIntroSeen() {
    try { window.sessionStorage.setItem(INTRO_KEY, "1"); } catch (e) { /* 저장 못 해도 이번 화면은 닫힘 */ }
  }
  /** 관리자 화면 편집의 ‘띄우기’ 스위치 (기본 켜짐) */
  function introEnabled() { return T0("intro_on") !== "0"; }

  /** ‘2026년 12월 12일 10:00 ~ 10:20’ 처럼 표시 */
  function introPeriod() {
    const s = state.settings || {};
    if (!s.start_at && !s.end_at) return "미정";
    if (!s.end_at) return fmtKST(s.start_at);
    if (!s.start_at) return fmtKST(s.end_at) + "까지";
    const dayOf = (iso) => fmtKST(iso, false);
    const timeOf = (iso) => {
      const t = fmtKST(iso);
      return t.slice(t.lastIndexOf(" ") + 1);
    };
    return dayOf(s.start_at) === dayOf(s.end_at)
      ? `${dayOf(s.start_at)} ${timeOf(s.start_at)} ~ ${timeOf(s.end_at)}`
      : `${fmtKST(s.start_at)} ~ ${fmtKST(s.end_at)}`;
  }

  function showIntro() {
    if (introEl || !state.settings) return;
    const s = state.settings;
    const st = STATUS[s.status] || STATUS.upcoming;
    const active = activePositions();
    const el = document.createElement("div");
    el.className = "intro";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "intro-title");
    el.innerHTML = `
      <div class="intro-card">
        <div class="intro-head">
          <div class="intro-badge">${ICON.seal}</div>
          <p class="intro-org">${esc(s.committee_label)}</p>
          <h2 class="intro-title" id="intro-title">${esc(T("intro_title"))}</h2>
          <span class="status-pill is-${st.cls}">${statusIcon(s.status)}${st.label}</span>
        </div>
        <div class="intro-scroll">
          <div class="intro-info">
            <div class="info-row"><div class="k">선거명</div><div class="v">${esc(s.election_title).replace(/\n/g, "<br>")}</div></div>
            <div class="info-row"><div class="k">투표 일시</div><div class="v">${esc(introPeriod())}</div></div>
            <div class="info-row"><div class="k">선출 직책</div><div class="v">${esc(active.length ? active.join(" · ") : "선출 직책 없음")}</div></div>
          </div>
          <div class="intro-body">${TH("intro_body")}</div>
        </div>
        <div class="intro-foot">
          <button class="btn btn-primary" data-intro="ok">${esc(T("intro_btn"))}</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    document.body.classList.add("intro-open");
    introEl = el;
    const ok = el.querySelector('[data-intro="ok"]');
    if (ok) setTimeout(() => { try { ok.focus({ preventScroll: true }); } catch (e) { ok.focus(); } }, 80);
    el.addEventListener("click", (ev) => {
      if (ev.target.closest('[data-intro="ok"]')) closeIntro();
    });
  }

  function closeIntro() {
    if (introEl) { introEl.remove(); introEl = null; }
    document.body.classList.remove("intro-open");
    markIntroSeen();
  }

  /** 첫 화면이 준비되면 한 번만 띄움 (탭 세션 동안은 다시 띄우지 않음) */
  function maybeShowIntro() {
    if (introEl || state.loading || state.dbError) return;
    if (!state.settings || state.view !== "home") return;
    if (introSeen() || !introEnabled()) return;
    showIntro();
  }

  async function loadRoster() {
    const { data, error } = await sb.from("vote_allowed_voters")
      .select("id,name,voter_hash,voter_number,created_at").order("created_at");
    if (error) throw error;
    state.roster = data || [];
    state.rosterLoaded = true;
  }

  async function loadResults() {
    const [b, p] = await Promise.all([
      sb.from("vote_ballots").select("position,candidate_id,choice"),
      sb.from("vote_participants").select("voter_hash", { count: "exact", head: true })
    ]);
    if (b.error) throw b.error;
    const counts = {};
    (b.data || []).forEach((row) => {
      const c = counts[row.position] ||
        (counts[row.position] = { approve: 0, reject: 0, abstain: 0, cand: {}, candTotal: 0 });
      if (row.choice === "approve") c.approve++;
      else if (row.choice === "reject") c.reject++;
      else if (row.choice === "candidate") {
        const key = row.candidate_id || "__none";
        c.cand[key] = (c.cand[key] || 0) + 1;
        c.candTotal++;
      } else c.abstain++;
    });
    return { ballotCount: (b.data || []).length, voters: p.count || 0, counts };
  }

  async function bootstrap() {
    if (!sb) {
      state.loading = false;
      state.dbError = { message: "Supabase 라이브러리를 불러오지 못했습니다." };
      render();
      return;
    }
    try {
      await loadSettings();
      await loadCandidates();
      state.dbError = null;
    } catch (err) {
      state.dbError = isMissingTable(err)
        ? { missing: true, message: "선거 데이터베이스가 아직 준비되지 않았습니다." }
        : { message: (err && err.message) || "데이터를 불러오지 못했습니다." };
    }
    if (!state.dbError) {
      await loadPosters();
      subscribePublic();
    }
    state.loading = false;
    if (state.settings && state.settings.results_public) {
      await refreshResults();
    }
    render();
    maybeShowIntro();
  }

  /* ---------------------------------------------------------
     라우팅
     --------------------------------------------------------- */
  function go(view) {
    if (view === "vote" && !["vote", "review", "done"].includes(state.view)) {
      state.ballot = { step: 1, name: state.ballot.name, voter_hash: "", picks: {} };
    }
    state.view = view;
    render();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  /* ---------------------------------------------------------
     렌더
     --------------------------------------------------------- */
  function render() {
    if (state.loading) {
      app.innerHTML = `<div class="boot"><span class="spinner"></span></div>`;
      return;
    }
    if (state.dbError) { app.innerHTML = renderDbError(); return; }
    switch (state.view) {
      case "check": app.innerHTML = renderCheck(); break;
      case "vote": app.innerHTML = renderVote(); break;
      case "review": app.innerHTML = renderReview(); break;
      case "done": app.innerHTML = renderDone(); break;
      case "already": app.innerHTML = renderAlready(); break;
      case "admin": app.innerHTML = renderAdmin(); break;
      case "adminPin": app.innerHTML = renderAdminPin(); break;
      case "notice": app.innerHTML = renderNotice(); fitNotice(); break;
      default: app.innerHTML = renderHome();
    }
    if (state.view === "notice") requestAnimationFrame(fitNotice);
  }

  function topbarHome() {
    const s = state.settings;
    const short = T0("bar_title")
      || String(s.election_title || "").replace(/\n+/g, " ").replace(/\s*안내\s*$/, "").trim()
      || "2027년 자치회 임원 선거";
    return `<header class="topbar">
      <h1>${esc(short)}</h1>
      <button class="btn-top" data-a="go" data-view="check">${esc(T("check_btn"))}</button>
    </header>`;
  }

  function topbarBack(title) {
    return `<header class="topbar with-back">
      <button class="icon-btn" data-a="back" aria-label="뒤로">${ICON.back}</button>
      <div class="bar-title">${esc(title)}</div>
    </header>`;
  }

  function renderDbError() {
    const missing = state.dbError.missing;
    return `${topbarHome()}
    <main class="main">
      <section class="card" style="margin-top:0">
        <h2 class="card-title">${missing ? "선거 데이터베이스 준비 중" : "연결에 문제가 있습니다"}</h2>
        <p class="card-sub">${missing
          ? "투표 표(vote_settings·vote_candidates·vote_allowed_voters·vote_participants·vote_ballots)가 아직 만들어지지 않았습니다. 선거관리위원회에서 표를 만든 뒤 다시 열어 주세요."
          : esc(state.dbError.message)}</p>
        <div style="margin-top:16px">
          <button class="btn btn-ghost" data-a="reload">다시 시도</button>
        </div>
      </section>
    </main>`;
  }

  function renderHome() {
    const s = state.settings;
    const st = STATUS[s.status];
    const titleHtml = esc(s.election_title).replace(/\n/g, "<br>");
    const active = activePositions();
    const groups = { yesno: [], choice: [] };
    active.forEach((p) => groups[modeOf(p)].push(p));
    const modeText = groups.yesno.length && groups.choice.length
      ? `${groups.yesno.join("·")} 찬성·반대·기권 / ${groups.choice.join("·")} 후보 선택`
      : (groups.choice.length ? "후보 중 1명 선택 · 기권" : "찬성 · 반대 · 기권");
    const rows = [
      ["투표 시작 일시", fmtKST(s.start_at)],
      ["투표 종료 일시", fmtKST(s.end_at)],
      ["선출 직책", active.length ? active.join(" · ") : "선출 직책 없음"],
      [T("mode_label"), modeText],
      [T("qual_label"), T("qual_value")],
      [T("sec_label"), T("sec_value")]
    ];
    const canVote = s.status === "open";
    const posters = state.posters || [];

    return `${topbarHome()}
    <main class="main">
      <div class="home-top${posters.length ? " has-posters" : ""}">
      <section class="hero">
        <div class="hero-head">
          <div class="hero-badge">${ICON.seal}</div>
          <p class="hero-org">${esc(s.committee_label)}</p>
          <h2 class="hero-title">${titleHtml}</h2>
          <span class="status-pill is-${st.cls}">${statusIcon(s.status)}${st.label}</span>
        </div>
        <div class="hero-info">
          ${rows.map((r) => `<div class="info-row"><div class="k">${r[0]}</div><div class="v">${esc(r[1])}</div></div>`).join("")}
        </div>
        <div class="hero-actions">
          <button class="btn btn-primary" data-a="vote-start" ${canVote ? "" : "disabled"}>
            ${canVote ? esc(T("vote_btn")) : st.label}
          </button>
          <p class="hero-note">${canVote
            ? TH("home_note")
            : s.status === "upcoming"
              ? `${esc(fmtKST(s.start_at))}부터 투표할 수 있습니다.`
              : "투표가 마감되었습니다. 참여 여부는 ‘투표 완료 확인’에서 볼 수 있습니다."}</p>
        </div>
      </section>
      ${renderPosterPanel()}
      </div>
      ${renderPublicResults()}
      <div class="home-notes">
        <p>${TH("home_foot1")}</p>
        <p>${TH("home_foot2")}</p>
      </div>
      <div class="foot">
        <button data-a="go" data-view="admin">${esc(T("admin_link"))}</button>
        <div class="copy">${esc(T("footer_org"))}</div>
      </div>
    </main>`;
  }

  function renderPosterPanel() {
    const list = state.posters || [];
    if (!list.length) return "";
    return `<section class="card poster-panel">
      <div class="admin-head">
        <div>
          <h3 class="card-title">선거 포스터</h3>
          <p class="card-sub">누르면 크게 볼 수 있습니다.</p>
        </div>
        <span class="chip">${list.length}장</span>
      </div>
      <div class="poster-grid">
        ${list.map((p) => `<button class="poster-item" data-a="poster-open" data-kind="election" data-id="${esc(p.id)}">
          <span class="poster-frame"><img src="${esc(posterUrl(p.storage_path))}" alt="${esc(p.title || "선거 포스터")}" loading="lazy" decoding="async"></span>
          ${p.title ? `<span class="poster-title">${esc(p.title)}</span>` : ""}
        </button>`).join("")}
      </div>
    </section>`;
  }

  function renderPublicResults() {
    const s = state.settings;
    if (!s.results_public) return "";
    const r = state.admin.results;
    if (!r) return `<section class="card"><h2 class="card-title">개표 결과</h2>
      <p class="card-sub">결과를 불러오는 중입니다.</p></section>`;
    return `<section class="card">
      <div class="admin-head">
        <div>
          <h2 class="card-title">개표 결과</h2>
          <p class="card-sub">총 투표자 <b>${r.voters}</b>명</p>
        </div>
        <span class="chip">공개 중</span>
      </div>
      <div class="result-grid">
      ${activePositions().map((pos) => renderResultSet(pos, r.counts[pos] || {})).join("")}
      </div>
    </section>`;
  }

  function resultLinesFor(pos, counts) {
    const c = counts || {};
    if (modeOf(pos) === "yesno") {
      const lines = [
        { name: "찬성", count: c.approve || 0, tone: "approve" },
        { name: "반대", count: c.reject || 0, tone: "reject" },
        { name: "기권", count: c.abstain || 0, tone: "abstain" }
      ];
      // 방식이 바뀌기 전에 들어온 후보 선택 표(있을 때만) — 합계가 맞도록 따로 표시
      if (c.candTotal) lines.push({ name: "후보 선택(이전 방식)", count: c.candTotal, tone: "cand" });
      return {
        lines,
        total: lines.reduce((a, x) => a + x.count, 0),
        subject: yesnoSubject(pos)
      };
    }
    const lines = state.candidates.filter((x) => x.position === pos)
      .map((x, i) => ({
        name: x.name,
        count: (c.cand && c.cand[x.id]) || 0,
        tone: i % 2 ? "candidate alt" : "candidate"
      }));
    lines.sort((a, b) => b.count - a.count);
    lines.push({ name: "기권", count: c.abstain || 0, tone: "abstain" });
    const legacy = (c.approve || 0) + (c.reject || 0);
    if (legacy) lines.push({ name: "찬성·반대(이전 방식)", count: legacy, tone: "cand" });
    return { lines, total: lines.reduce((a, x) => a + x.count, 0), subject: null };
  }

  /* ---------- 구글 시트로 내보내기 ---------- */
  function fmtPct(x) {
    const v = Math.round((Number(x) || 0) * 10) / 10;
    return (Number.isInteger(v) ? v : v.toFixed(1)) + "%";
  }

  function buildResultTable() {
    const s = state.settings;
    const r = state.admin.results;
    const roster = state.roster || [];
    const voters = r ? r.voters : 0;
    const rate = roster.length ? (voters / roster.length) * 100 : 0;
    const title = String(s.election_title || "자치회 임원 선거")
      .replace(/\n+/g, " ").replace(/\s*안내\s*$/, "").trim() || "자치회 임원 선거";
    const rows = [];
    rows.push([title + " 개표 결과"]);
    rows.push(["집계 시각", nowStamp() + " (한국 시간)"]);
    rows.push(["선거 상태", STATUS[s.status].label]);
    rows.push(["등록 유권자", `${roster.length}명`]);
    rows.push(["투표 참여", `${voters}명`]);
    rows.push(["투표율", fmtPct(rate)]);
    rows.push([]);
    rows.push(["직책", "투표 방식", "구분", "득표수", "득표율"]);
    activePositions().forEach((pos) => {
      const rr = resultLinesFor(pos, (r && r.counts[pos]) || {});
      const modeLabel = modeOf(pos) === "yesno" ? "찬성·반대·기권" : "후보 중 1명";
      const head = rr.subject ? `${pos} (${rr.subject.name})` : pos;
      rr.lines.forEach((l) => {
        rows.push([head, modeLabel, l.name, String(l.count),
          fmtPct(rr.total ? (l.count / rr.total) * 100 : 0)]);
      });
      rows.push([head, modeLabel, "합계", String(rr.total), rr.total ? "100%" : "0%"]);
    });
    rows.push([]);
    rows.push(["※ 무기명 분리 저장 원칙에 따라 개별 투표자가 무엇을 선택했는지는 포함하지 않습니다."]);
    return rows;
  }

  function toCSV(rows) {
    return rows.map((row) => row.map((cell) => {
      const v = String(cell == null ? "" : cell);
      const needQuote = v.indexOf(",") >= 0 || v.indexOf('"') >= 0 ||
        v.indexOf("\n") >= 0 || v.indexOf("\r") >= 0;
      return needQuote ? '"' + v.split('"').join('""') + '"' : v;
    }).join(",")).join("\r\n");
  }

  function toTSV(rows) {
    return rows.map((row) => row.map((cell) =>
      String(cell == null ? "" : cell).replace(/[\t\r\n]+/g, " ")
    ).join("\t")).join("\n");
  }

  function exportCSV() {
    const csv = "\uFEFF" + toCSV(buildResultTable());
    const stamp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date()).replace(/-/g, "");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `자치회_선거_개표결과_${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast("CSV 파일을 내려받았습니다.");
  }

  async function copyPlain(text, okMsg, failMsg) {
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(text);
      toast(okMsg);
      return;
    } catch (e) {
      /* 클립보드 권한이 없으면 예전 방식으로 복사 */
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "readonly");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    toast(ok ? okMsg : failMsg);
  }

  async function copyTSV() {
    await copyPlain(
      toTSV(buildResultTable()),
      "표를 복사했습니다. 구글 시트에서 붙여넣기 하세요.",
      "복사하지 못했습니다. CSV로 내려받아 주세요."
    );
  }

  async function copyRoster() {
    const roster = state.roster || [];
    if (!roster.length) { toast("명단이 비어 있습니다."); return; }
    const rows = [["번호", "이름"]].concat(roster.map((v) => [v.voter_number || "", v.name]));
    await copyPlain(
      toTSV(rows),
      "명단(번호·이름)을 복사했습니다. 시트나 한글에 붙여넣기 하세요.",
      "복사하지 못했습니다. 화면의 번호를 직접 확인해 주세요."
    );
  }

  function sheetUrl() {
    return String(CFG.RESULT_SHEET_URL || "").trim();
  }

  function exportButtons() {
    const url = sheetUrl();
    return `<div class="export-row">
      <button class="btn btn-ghost" data-a="export-csv">구글 시트용 CSV 내려받기 (.csv)</button>
      <button class="btn btn-ghost" data-a="export-copy">표 복사 (구글 시트 붙여넣기)</button>
      ${url ? `<a class="btn btn-ghost btn-sheet" href="${esc(url)}" target="_blank" rel="noopener">구글 시트 열기 ${ICON.link}</a>` : ""}
    </div>`;
  }

  function sheetNote() {
    if (!sheetUrl()) return "";
    return `<div class="sheet-note">
      <div class="sheet-note-head">${ICON.link}<b>구글 시트에 자동 저장</b></div>
      <p>투표 종료 후 피클에게 <b>“개표 결과 구글 시트에 저장해줘”</b>라고 말씀하시면 실시간 개표 결과를 이 시트에 자동으로 채워 드립니다.</p>
      <p class="sheet-note-sub">시트: 2027년 성애원 아동 자치회 임원 선거 개표결과 (<b>요약</b> · <b>개표결과</b> 탭)</p>
    </div>`;
  }

  function renderResultSet(pos, counts) {
    const r = resultLinesFor(pos, counts);
    const pct = (n) => (r.total ? Math.round((n / r.total) * 100) : 0);
    const title = esc(pos) + (r.subject ? ` · ${esc(r.subject.name)}` : "");
    return `<div class="result-set">
      <div class="result-name">${title} <span>${r.total}표</span></div>
      ${r.lines.map((l) => `<div class="bar-row">
        <span class="nm ${l.tone}">${esc(l.name)}</span>
        <span class="ct">${l.count}표 · ${pct(l.count)}%</span>
        <div class="bar"><i class="${l.tone}" style="width:${pct(l.count)}%"></i></div>
      </div>`).join("")}
    </div>`;
  }

  /* ---------- 선출 결과 공고지 (A4) ---------- */
  function noticeTitle() {
    const s = state.settings;
    let t = String(s.election_title || "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
    t = t.replace(/\s*안내\s*$/, "").replace(/\s*개표\s*(결과)?\s*$/, "").replace(/\s*선거\s*$/, "");
    if (!t) t = "자치회 임원";
    return t + " 선출 결과 공고";
  }

  function noticeDocNo() {
    const custom = T0("notice_doc");
    if (custom) return custom;
    const m = String((state.settings && state.settings.election_title) || "").match(/(20\d{2})/);
    const year = m ? m[1] : String(new Date().getFullYear());
    return `문서번호 제 ${year}-01호`;
  }

  /** 직책별 표의 판정 문구 */
  function noticeVerdict(pos, rr) {
    const of = (tone) => {
      const l = rr.lines.filter((x) => x.tone === tone)[0];
      return l ? l.count : 0;
    };
    if (modeOf(pos) === "yesno") {
      const approve = of("approve");
      const reject = of("reject");
      const valid = approve + reject;
      if (!valid) return "투표 없음";
      return approve > valid / 2 ? "찬성 과반<br><b>가결 · 선출</b>" : "과반 미달<br><b>부결</b>";
    }
    const cands = rr.lines.filter((l) => l.tone.indexOf("candidate") === 0);
    if (!cands.length || !cands[0].count) return "득표 없음";
    if (cands.length > 1 && cands[0].count === cands[1].count) return "최다득표 동률<br><b>재투표</b>";
    return `최다득표<br><b>당선</b>`;
  }

  function noticeTableBody() {
    const r = state.admin.results || { counts: {}, voters: 0 };
    const positions = activePositions();
    if (!positions.length) return `<tr><td class="nt-empty" colspan="5">이번 선거에 포함된 직책이 없습니다.</td></tr>`;
    return positions.map((pos) => {
      const rr = resultLinesFor(pos, (r.counts || {})[pos] || {});
      const pct = (n) => (rr.total ? fmtPct((n / rr.total) * 100) : "-");
      const span = rr.lines.length;
      return rr.lines.map((l, i) => `<tr${i === 0 ? " class=\"nt-first\"" : ""}>
        ${i === 0 ? `<td class="nt-pos" rowspan="${span}">${esc(pos)}${rr.subject ? `<span class="nt-sub">${esc(rr.subject.name)}</span>` : ""}</td>` : ""}
        <td class="nt-kind">${esc(l.name)}</td>
        <td class="nt-num">${l.count}</td>
        <td class="nt-num">${pct(l.count)}</td>
        ${i === 0 ? `<td class="nt-judge" rowspan="${span}">${noticeVerdict(pos, rr)}</td>` : ""}
      </tr>`).join("");
    }).join("");
  }

  function renderNotice() {
    const s = state.settings;
    const r = state.admin.results;
    const roster = state.roster || [];
    const voters = r ? r.voters : 0;
    const rate = roster.length ? (voters / roster.length) * 100 : 0;
    const today = fmtKST(new Date().toISOString(), false);
    const title = noticeTitle();
    return `<header class="topbar with-back nt-topbar">
      <button class="icon-btn" data-a="notice-close" aria-label="뒤로">${ICON.back}</button>
      <div class="bar-title">선출 결과 공고지</div>
    </header>
    <main class="main notice-wrap">
      <div class="notice-toolbar">
        <button class="btn btn-primary" data-a="notice-print">${ICON.print}인쇄 · PDF로 저장 (A4 1장)</button>
        <button class="btn btn-ghost" data-a="notice-close">개표 결과로 돌아가기</button>
        <p>아래 공고지 본문만 A4 한 장으로 인쇄됩니다. 인쇄 창에서 대상을 ‘PDF로 저장’으로 고르면 파일로도 받을 수 있습니다.</p>
      </div>
      <div class="notice-frame">
        <article class="notice" id="vote-notice">
          <div class="nt-head">
            <p class="nt-org">${esc(s.committee_label)}</p>
            <p class="nt-doc">${esc(noticeDocNo())}</p>
          </div>
          <h1 class="nt-title">${esc(title)}</h1>
          <div class="nt-rule"></div>
          <p class="nt-lead">${esc(T("notice_lead"))}</p>
          <table class="nt-summary">
            <colgroup><col style="width:24mm"><col><col style="width:24mm"><col></colgroup>
            <tbody>
              <tr>
                <th>위 원 회</th><td colspan="3">${esc(s.committee_label)}</td>
              </tr>
              <tr>
                <th>투표 기간</th><td colspan="3">${esc(fmtKST(s.start_at))} ~ ${esc(fmtKST(s.end_at))}</td>
              </tr>
              <tr>
                <th>총 선거인</th><td>${roster.length}명</td>
                <th>총 투표자</th><td>${voters}명</td>
              </tr>
              <tr>
                <th>투 표 율</th><td colspan="3"><b>${fmtPct(rate)}</b> <span class="nt-small">(총 선거인 ${roster.length}명 중 ${voters}명 참여)</span></td>
              </tr>
            </tbody>
          </table>
          <h2 class="nt-sec">직책별 선출 결과</h2>
          <table class="nt-result">
            <thead><tr><th>직책</th><th>구분</th><th>득표수</th><th>득표율</th><th>선출 여부</th></tr></thead>
            <tbody>${noticeTableBody()}</tbody>
          </table>
          <p class="nt-note">${esc(T("notice_note1"))}<br>
          ${esc(T("notice_note2"))}</p>
          <div class="nt-foot">
            <p class="nt-date">${today}</p>
            <div class="nt-sign">
              <p class="nt-sign-org">${esc(s.committee_label)}</p>
              <p class="nt-sign-line">${esc(T("chair_label"))} <span class="nt-blank"></span> <span class="nt-in">(인)</span></p>
              <div class="nt-seal">직인</div>
            </div>
          </div>
        </article>
      </div>
    </main>`;
  }

  /** 화면 폭에 맞춰 A4 공고지를 축소해 보여 준다 (인쇄에는 영향 없음) */
  function fitNotice() {
    const frame = document.querySelector(".notice-frame");
    if (!frame) return;
    const paper = frame.querySelector(".notice");
    if (!paper) return;
    paper.style.transform = "";
    frame.style.height = "";
    // 결과가 많아 A4 한 장(297mm = 1122.5px)을 넘기면 글자를 한 단계 줄여 한 장에 맞춘다
    paper.classList.remove("notice-tight");
    const A4_H = (297 / 25.4) * 96;
    if (paper.scrollHeight > A4_H + 1) paper.classList.add("notice-tight");
    const avail = frame.clientWidth;
    const width = paper.offsetWidth || 794;
    if (avail && width > avail + 1) {
      const scale = avail / width;
      paper.style.transform = `scale(${scale})`;
      frame.style.height = `${Math.ceil(paper.offsetHeight * scale)}px`;
    }
  }

  /* ---------- 투표 ---------- */
  function candidatePosterStrip(c) {
    if (!c || !c.poster_path) return "";
    return `<button class="poster-strip" data-a="poster-open" data-kind="cand" data-id="${esc(c.id)}"
      aria-label="${esc(c.name)} 공약 포스터 크게 보기">
      <img src="${esc(posterUrl(c.poster_path))}" alt="" loading="lazy" decoding="async">
      <span class="strip-txt"><b>공약 포스터</b><span>${esc(c.name)} · 눌러서 크게 보기</span></span>
      <span class="strip-zoom">${ICON.zoom}</span>
    </button>`;
  }

  function renderVote() {
    const step = state.ballot.step;
    const steps = `<div class="steps">
      <i class="${step >= 1 ? "on" : ""}"></i><i class="${step >= 2 ? "on" : ""}"></i><i></i>
    </div>`;
    if (step === 1) {
      const b = state.ballot;
      return `${topbarBack(T("vote_btn"))}
      <main class="main tight">
        ${steps}
        <h2 class="step-lead">${esc(T("verify_title"))}</h2>
        <p class="step-desc">${TH("verify_desc")}</p>
        <div class="card" style="margin-top:0">
          <div class="field">
            <label for="v-name">${esc(T("name_label"))}</label>
            <input class="input" id="v-name" name="name" autocomplete="off" autocapitalize="off"
              placeholder="${esc(T("name_ph"))}" value="${esc(b.name)}">
            <span class="hint">선거관리위원회에 등록한 이름을 그대로 입력해 주세요.</span>
          </div>
          ${b.error ? `<div class="err-box"><b>투표할 수 없습니다</b>${esc(b.error)}</div>` : ""}
        </div>
      </main>
      <div class="bottom-bar">
        <button class="btn btn-primary" data-a="step-next">${esc(T("verify_btn"))}</button>
      </div>`;
    }

    // step 2: 직책별 선택
    const picks = state.ballot.picks;
    const blocks = activePositions().map((pos, i) => {
      const mode = modeOf(pos);
      const cands = state.candidates.filter((c) => c.position === pos);
      const picked = picks[pos];
      const cnt = picked
        ? (picked.choice === "abstain" ? "기권" : "선택 완료")
        : (mode === "yesno" ? "찬성 · 반대 · 기권" : "1명 선택");
      const head = `<div class="pos-head"><span class="idx">${i + 1}</span><h3>${esc(pos)}</h3><span class="cnt">${cnt}</span></div>`;

      if (mode === "yesno") {
        const subject = cands[0] || null;
        const seg = [["approve", "찬성"], ["reject", "반대"], ["abstain", "기권"]]
          .map(([k, label]) => `<button class="seg-btn ${k} ${picked && picked.choice === k ? "chosen" : ""}"
            data-a="pick" data-pos="${esc(pos)}" data-cid="${subject ? esc(subject.id) : ""}" data-choice="${k}"
            aria-pressed="${picked && picked.choice === k ? "true" : "false"}">${label}</button>`).join("");
        return `<div class="pos-block">${head}
          <div class="yn-card">
            <div class="yn-subject">
              <span class="yn-tag">${subject ? "단독 후보" : "안건"}</span>
              <span class="yn-name">${esc(subject ? subject.name : pos + " 선출")}</span>
              ${subject && subject.bio ? `<span class="yn-bio">${esc(subject.bio)}</span>` : ""}
            </div>
            ${candidatePosterStrip(subject)}
            <div class="seg" role="group" aria-label="${esc(pos)} 찬성·반대·기권">${seg}</div>
          </div>
        </div>`;
      }

      const opts = cands.map((c) => `<div class="opt-wrap">
          ${candidatePosterStrip(c)}
          <button class="opt ${picked && picked.candidate_id === c.id ? "chosen" : ""}"
            data-a="pick" data-pos="${esc(pos)}" data-cid="${esc(c.id)}" data-choice="candidate">
            <span class="dot">${ICON.check}</span>
            <span class="txt"><span class="nm">${esc(c.name)}</span>
            ${c.bio ? `<span class="bio">${esc(c.bio)}</span>` : ""}</span>
          </button>
        </div>`).join("");
      const abstain = `<button class="opt abstain ${picked && picked.choice === "abstain" ? "chosen" : ""}"
          data-a="pick" data-pos="${esc(pos)}" data-cid="" data-choice="abstain">
          <span class="dot">${ICON.check}</span>
          <span class="txt"><span class="nm">기권</span><span class="bio">이 직책은 선택하지 않습니다</span></span>
        </button>`;
      return `<div class="pos-block">${head}${cands.length ? opts : ""}${abstain}</div>`;
    }).join("");

    return `${topbarBack(T("vote_btn"))}
    <main class="main tight">
      ${steps}
      <h2 class="step-lead">직책별 투표</h2>
      <p class="step-desc">${TH("vote_desc")}</p>
      <div class="pos-grid">${blocks}</div>
    </main>
    <div class="bottom-bar">
      <button class="btn btn-ghost" style="flex:0 0 96px" data-a="step-prev">이전</button>
      <button class="btn btn-primary" data-a="to-review">최종 확인</button>
    </div>`;
  }

  function renderReview() {
    const b = state.ballot;
    const s = state.settings;
    const rows = activePositions().map((pos) => {
      const p = b.picks[pos] || {};
      let label = "선택 없음";
      if (modeOf(pos) === "yesno") {
        const subject = yesnoSubject(pos);
        label = (subject ? subject.name + " · " : "") + (YESNO_LABEL[p.choice] || "선택 없음");
      } else if (p.choice === "candidate") {
        const c = state.candidates.find((x) => x.id === p.candidate_id);
        label = c ? c.name : "선택 없음";
      } else {
        label = p.choice === "abstain" ? "기권" : "선택 없음";
      }
      const muted = p.choice === "abstain";
      return `<div class="s-row"><span class="s-k">${esc(pos)}</span>
        <span class="s-v ${muted ? "muted" : ""}">${esc(label)}</span></div>`;
    }).join("");

    return `${topbarBack("투표 확인")}
    <main class="main tight">
      <div class="steps"><i class="on"></i><i class="on"></i><i></i></div>
      <h2 class="step-lead">${esc(T("review_lead"))}</h2>
      <p class="step-desc">${TH("review_desc")}</p>
      <div class="summary">${rows}</div>
      <div class="card" style="margin-top:14px">
        <h3 class="card-title" style="display:flex;align-items:center;gap:7px">
          <span style="width:18px;height:18px;display:inline-flex;color:#0F2747">${ICON.shield}</span>
          무기명 분리 저장</h3>
        <p class="card-sub">‘누가 투표했는지’와 ‘무엇을 선택했는지’를 서로 다른 표에 따로 저장합니다. 그래서 선거관리위원회도 누가 누구를 뽑았는지 알 수 없습니다.</p>
      </div>
    </main>
    <div class="bottom-bar">
      <button class="btn btn-ghost" style="flex:0 0 96px" data-a="step-prev">다시 선택</button>
      <button class="btn btn-primary" data-a="submit" ${state.busy ? "disabled" : ""}>${state.busy ? "제출 중…" : esc(T("submit_btn"))}</button>
    </div>`;
  }

  function renderDone() {
    return `${topbarBack("투표 완료")}
    <main class="main">
      <div class="center-wrap">
        <div class="done-badge">${ICON.check}</div>
        <h2 class="done-title">${esc(T("done_title"))}</h2>
        <p class="done-desc">${TH("done_msg")}</p>
        <div class="stamp">${ICON.clock}${esc(state.lastVote.at || nowStamp())}</div>
      </div>
      <div class="card" style="margin-top:26px">
        <p class="card-sub">참여 여부는 첫 화면 오른쪽 위 <b>투표 완료 확인</b>에서 이름으로 다시 볼 수 있습니다. 선택한 후보는 표시되지 않습니다.</p>
      </div>
      <div style="margin-top:16px">
        <button class="btn btn-primary" data-a="go" data-view="home">첫 화면으로</button>
      </div>
    </main>`;
  }

  function renderAlready() {
    return `${topbarBack("투표 완료 확인")}
    <main class="main">
      <div class="center-wrap">
        <div class="done-badge warn">${ICON.lock}</div>
        <h2 class="done-title">이미 투표하셨습니다</h2>
        <p class="done-desc">한 사람은 한 번만 투표할 수 있습니다. 참여 기록은 아래와 같습니다.</p>
        ${state.already.at ? `<div class="stamp">${ICON.clock}${esc(state.already.at)}</div>` : ""}
      </div>
      <div style="margin-top:26px">
        <button class="btn btn-primary" data-a="go" data-view="home">첫 화면으로</button>
      </div>
    </main>`;
  }

  /* ---------- 투표 완료 확인 ---------- */
  function renderCheck() {
    const c = state.check;
    let result = "";
    if (c.done && c.ambiguous) {
      result = `<div class="card" style="margin-top:16px;text-align:center">
          <div class="done-badge warn" style="width:56px;height:56px;margin:2px auto 12px">${ICON.lock}</div>
          <h3 class="card-title">같은 이름이 여러 번 등록되어 있습니다</h3>
          <p class="card-sub" style="margin-top:6px">선거관리위원회에 문의해 주세요.</p>
        </div>`;
    } else if (c.done && !c.registered) {
      result = `<div class="card" style="margin-top:16px;text-align:center">
          <div class="done-badge warn" style="width:56px;height:56px;margin:2px auto 12px">${ICON.lock}</div>
          <h3 class="card-title">등록된 선거인 명단에 없습니다</h3>
          <p class="card-sub" style="margin-top:6px">이름을 다시 확인해 주세요. 선거관리위원회에 등록된 사람만 투표할 수 있습니다.</p>
        </div>`;
    } else if (c.done && c.found) {
      result = `<div class="card" style="margin-top:16px;text-align:center">
          <div class="done-badge" style="width:56px;height:56px;margin:2px auto 12px">${ICON.check}</div>
          <h3 class="card-title">투표를 마친 기록이 있습니다</h3>
          <p class="card-sub" style="margin-top:6px"><b>${esc(c.name)}</b> 님은 아래 시각에 투표했습니다.</p>
          <div class="stamp" style="margin-top:14px">${ICON.clock}${esc(c.at || "-")}</div>
        </div>`;
    } else if (c.done) {
      result = `<div class="card" style="margin-top:16px;text-align:center">
          <div class="done-badge info" style="width:56px;height:56px;margin:2px auto 12px">${ICON.user}</div>
          <h3 class="card-title">아직 투표하지 않았습니다</h3>
          <p class="card-sub" style="margin-top:6px"><b>${esc(c.name)}</b> 님은 선거인 명단에 등록되어 있고, 투표 기록은 아직 없습니다.</p>
        </div>`;
    }

    return `${topbarBack("투표 완료 확인")}
    <main class="main tight">
      <h2 class="step-lead">내 참여 기록 확인</h2>
      <p class="step-desc">이름으로 <b>명단 등록 여부와 투표 완료 시각</b>만 확인합니다. 어느 후보를 선택했는지는 저장 위치가 달라 이 화면에서도, 관리자 화면에서도 볼 수 없습니다.</p>
      <div class="card" style="margin-top:0">
        <div class="field">
          <label for="c-name">이름</label>
          <input class="input" id="c-name" autocomplete="off" placeholder="예: 김민수" value="${esc(c.done ? c.name : "")}">
          <span class="hint">선거관리위원회에 등록한 이름을 그대로 입력해 주세요.</span>
        </div>
        <div style="margin-top:18px">
          <button class="btn btn-primary" data-a="check-lookup">${state.busy ? "확인 중…" : "확인하기"}</button>
        </div>
      </div>
      ${result}
    </main>`;
  }

  /* ---------- 관리자 ---------- */
  function renderAdminPin() {
    return `${topbarBack("선거관리위원회")}
    <main class="main">
      <div class="center-wrap" style="padding-top:22px">
        <div class="done-badge info">${ICON.shield}</div>
        <h2 class="done-title" style="font-size:20px">관리자 PIN</h2>
        <p class="done-desc">선거관리위원회만 들어갈 수 있습니다.<br>기본 PIN은 <b>2027</b>이며 관리 화면에서 바꿀 수 있습니다.</p>
      </div>
      <div class="card" style="margin-top:22px">
        <input class="input code" id="pin" type="password" inputmode="numeric" maxlength="8"
          autocomplete="off" placeholder="PIN" style="text-align:center;font-size:22px;height:58px">
        <div style="margin-top:14px">
          <button class="btn btn-primary" data-a="admin-login">들어가기</button>
        </div>
      </div>
    </main>`;
  }

  function renderAdmin() {
    if (!state.admin.authed) return renderAdminPin();
    const s = state.settings;
    const st = STATUS[s.status];
    const tabs = [
      ["settings", "선거 설정"],
      ["posters", "포스터"],
      ["voters", "유권자 명단"],
      ["candidates", "후보·방식"],
      ["texts", "화면 편집"],
      ["results", "개표 결과"],
      ["data", "데이터"]
    ];
    let body = "";
    if (state.admin.tab === "settings") body = adminSettings();
    else if (state.admin.tab === "posters") body = adminPosters();
    else if (state.admin.tab === "voters") body = adminVoters();
    else if (state.admin.tab === "candidates") body = adminCandidates();
    else if (state.admin.tab === "texts") body = adminTexts();
    else if (state.admin.tab === "results") body = adminResults();
    else body = adminData();

    return `<header class="topbar with-back">
      <button class="icon-btn" data-a="go" data-view="home" aria-label="첫 화면">${ICON.back}</button>
      <div class="bar-title">선거관리위원회</div>
      <div style="margin-left:auto;display:flex;align-items:center;gap:8px">
        <span class="chip ${st.cls}">${st.label}</span>
        <button class="btn btn-sm" style="background:#F1F4F9;color:#46536A" data-a="admin-logout">나가기</button>
      </div>
    </header>
    <main class="main tight">
      <div class="tabs">
        ${tabs.map(([k, label]) => `<button class="${state.admin.tab === k ? "on" : ""}" data-a="admin-tab" data-tab="${k}">${label}</button>`).join("")}
      </div>
      ${body}
    </main>`;
  }

  function adminSettings() {
    const s = state.settings;
    return `<section class="card" style="margin-top:0">
      <div class="field">
        <label for="s-title">선거 제목</label>
        <textarea class="input textarea" id="s-title" rows="2">${esc(s.election_title)}</textarea>
        <span class="hint">줄을 바꾸면 첫 화면 제목도 그대로 두 줄로 표시됩니다.</span>
      </div>
      <div class="field">
        <label for="s-org">선거관리위원회 표기</label>
        <input class="input" id="s-org" value="${esc(s.committee_label)}">
      </div>
      <div class="field">
        <label for="s-status">선거 상태</label>
        <select class="select" id="s-status">
          <option value="upcoming" ${s.status === "upcoming" ? "selected" : ""}>투표 예정</option>
          <option value="open" ${s.status === "open" ? "selected" : ""}>투표 진행중</option>
          <option value="closed" ${s.status === "closed" ? "selected" : ""}>투표 종료</option>
        </select>
        <span class="hint">상태만 바꾸면 바로 반영됩니다. 일시와 관계없이 ‘투표 진행중’일 때 투표할 수 있습니다.</span>
      </div>
      <div class="field">
        <label for="s-start">투표 시작 일시 (한국 시간)</label>
        <input class="input" type="datetime-local" id="s-start" value="${isoToLocal(s.start_at)}">
      </div>
      <div class="field">
        <label for="s-end">투표 종료 일시 (한국 시간)</label>
        <input class="input" type="datetime-local" id="s-end" value="${isoToLocal(s.end_at)}">
      </div>
      <div class="switch-row">
        <div><div class="t">결과 공개</div><div class="d">켜면 첫 화면에 개표 결과가 표시됩니다.</div></div>
        <button class="switch ${s.results_public ? "on" : ""}" data-a="toggle-results" aria-label="결과 공개"></button>
      </div>
      <div style="margin-top:16px">
        <button class="btn btn-primary" data-a="admin-save" ${state.admin.busy ? "disabled" : ""}>${state.admin.busy ? "저장 중…" : "설정 저장"}</button>
      </div>
    </section>
    <section class="card">
      <h3 class="card-title">관리자 PIN 변경</h3>
      <p class="card-sub">지금 쓰는 PIN을 새 PIN으로 바꿉니다.</p>
      <div class="field">
        <label for="s-pin">새 PIN (숫자 4~8자리)</label>
        <input class="input code" id="s-pin" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="예: 2027">
      </div>
      <div style="margin-top:14px">
        <button class="btn btn-ghost" data-a="pin-save">PIN 바꾸기</button>
      </div>
      <p class="admin-tip">알아두실 점: 링크를 아는 사람은 관리자 화면의 PIN 입력까지 시도할 수 있습니다. PIN은 선거관리위원회끼리만 공유해 주세요.</p>
    </section>`;
  }

  function adminVoters() {
    const roster = state.roster || [];
    const r = state.admin.results;
    const voted = r ? r.voters : 0;
    const rate = roster.length ? Math.round((voted / roster.length) * 100) : 0;
    return `<section class="card" style="margin-top:0">
      <div class="voter-top">
        <div class="voter-summary">
          <div class="stat-grid">
            <div class="stat"><div class="num">${roster.length}</div><div class="lab">등록 유권자</div></div>
            <div class="stat"><div class="num">${voted}</div><div class="lab">투표 참여</div></div>
          </div>
          <div class="turnout">
            <div class="turnout-head"><span>투표율</span><b>${rate}%</b></div>
            <div class="bar"><i class="approve" style="width:${rate}%"></i></div>
            <p class="card-sub" style="margin-top:9px">등록된 유권자 ${roster.length}명 중 ${voted}명이 투표했습니다.</p>
          </div>
        </div>

        <div class="voter-forms">
          <h3 class="card-title">개별 등록</h3>
          <p class="card-sub">이름과 번호를 넣으면 그 사람만 투표할 수 있습니다.</p>
          <div class="voter-add">
            <input class="input" id="nv-name" autocomplete="off" placeholder="이름" aria-label="이름">
            <input class="input code" id="nv-code" inputmode="numeric" maxlength="12" autocomplete="off" placeholder="번호" aria-label="번호">
            <button class="btn btn-primary" data-a="voter-add">명단에 등록</button>
          </div>

          <h3 class="card-title" style="margin-top:22px">여러 명 한 번에 등록</h3>
          <p class="card-sub">한 줄에 한 명씩 <b>이름, 번호</b> 또는 <b>이름 번호</b>로 입력하세요.</p>
          <textarea class="input textarea" id="nv-bulk" rows="4" placeholder="김민수, 1001&#10;이서연, 1002"></textarea>
          <button class="btn btn-ghost" style="margin-top:10px" data-a="voter-bulk">일괄 등록</button>
        </div>
      </div>

      <div class="roster-head">
        <h3 class="card-title" style="margin:0">등록 명단 <span style="font-size:12.5px;color:var(--muted);font-weight:700">${roster.length}명</span></h3>
        ${roster.length ? `<button class="btn btn-sm btn-ghost" data-a="voter-copy">번호 · 이름 복사</button>` : ""}
      </div>
      <div class="voter-list">
      ${roster.length
        ? roster.map(voterRowHtml).join("")
        : `<p class="card-sub" style="margin-top:10px;color:var(--danger)">등록된 유권자가 없습니다. 명단을 등록해야 누구도 투표할 수 없습니다.</p>`}
      </div>
      <p class="admin-tip">투표할 때는 유권자가 <b>이름만</b> 입력합니다. 명단에 등록된 이름과 같은 이름이 정확히 하나일 때만 투표할 수 있으니, <b>같은 이름을 두 번 등록하면 그 이름으로는 투표할 수 없습니다.</b> 번호는 이 화면의 확인·관리용 값이고 투표에는 쓰지 않습니다.</p>
    </section>`;
  }

  function adminCandidates() {
    const s = state.settings;
    return `<section class="card" style="margin-top:0">
      <div class="admin-head">
        <div><h3 class="card-title">후보 · 투표 방식 관리</h3>
        <p class="card-sub">직책마다 투표 방식을 바꾸고 후보 이름·소개를 바로 수정합니다.</p></div>
      </div>
      <div class="pos-grid">
      ${s.positions.map((pos) => {
        const cands = state.candidates.filter((c) => c.position === pos);
        const mode = modeOf(pos);
        const subject = cands[0] || null;
        const included = state.settings.position_active[pos] !== false;
        return `<div class="pos-block" style="margin-top:22px">
          <div class="pos-head"><h3>${esc(pos)}</h3><span class="cnt">${cands.length}명</span>
            <button class="pos-switch ${included ? "on" : ""}" data-a="pos-toggle" data-pos="${esc(pos)}"
              aria-pressed="${included ? "true" : "false"}">${included ? "포함" : "제외"}</button></div>
          ${included ? "" : `<p class="mode-note" style="color:var(--danger);margin-top:2px">이번 선거에서 <b>제외</b>된 직책입니다. 첫 화면·투표·개표·CSV에서 빠집니다.</p>`}
          <div class="mode-row">
            <button class="mode-opt ${mode === "yesno" ? "on" : ""}" data-a="mode-set" data-pos="${esc(pos)}" data-mode="yesno">찬성 · 반대 · 기권</button>
            <button class="mode-opt ${mode === "choice" ? "on" : ""}" data-a="mode-set" data-pos="${esc(pos)}" data-mode="choice">후보 중 1명</button>
          </div>
          <p class="mode-note">${mode === "yesno"
            ? (subject
              ? `<b>${esc(subject.name)}</b> 후보에 대해 찬성·반대·기권을 받습니다.`
              : "후보를 추가하면 그 후보에 대해 찬성·반대·기권을 받습니다.")
            : "후보 중 1명을 고르거나 기권합니다."}</p>
          ${cands.map((c) => `<div class="cand-row">
            <div class="inputs">
              <input class="input" data-cand-name="${esc(c.id)}" value="${esc(c.name)}" aria-label="${esc(pos)} 후보 이름">
              <input class="input bio" data-cand-bio="${esc(c.id)}" value="${esc(c.bio)}" placeholder="소개 (선택)" aria-label="${esc(pos)} 후보 소개">
              <div class="cand-poster">
                ${c.poster_path
                  ? `<button class="cand-poster-thumb" data-a="poster-open" data-kind="cand" data-id="${esc(c.id)}" aria-label="${esc(c.name)} 포스터 크게 보기">
                       <img src="${esc(posterUrl(c.poster_path))}" alt="" loading="lazy" decoding="async">
                     </button>
                     <button class="mini-fill" data-a="cand-poster" data-id="${esc(c.id)}">포스터 바꾸기</button>
                     <button class="mini-del" data-a="cand-poster-del" data-id="${esc(c.id)}" aria-label="${esc(c.name)} 포스터 삭제">${ICON.trash}</button>`
                  : `<button class="mini-fill" data-a="cand-poster" data-id="${esc(c.id)}">${ICON.image} 공약 포스터 올리기</button>`}
              </div>
            </div>
            <button class="mini-del" data-a="cand-del" data-id="${esc(c.id)}" aria-label="삭제">${ICON.trash}</button>
          </div>`).join("")}
          <div class="add-row">
            <input class="input" data-add-name="${esc(pos)}" placeholder="새 후보 이름" aria-label="${esc(pos)} 새 후보 이름">
            <button class="btn btn-sm btn-primary" data-a="cand-add" data-pos="${esc(pos)}">추가</button>
          </div>
        </div>`;
      }).join("")}
      </div>
      <div style="margin-top:22px">
        <button class="btn btn-ghost" data-a="cand-save">이름·소개 저장</button>
      </div>
      <div style="margin-top:10px">
        <button class="btn btn-ghost" data-a="sample-reset">샘플 후보 1명씩으로 초기화</button>
      </div>
      <p class="admin-tip">직책 옆 <b>포함 / 제외</b>로 이번 선거에 뽑을 직책만 남길 수 있습니다(최소 1개). ‘찬성 · 반대 · 기권’ 방식에서는 그 직책의 첫 번째 후보가 찬반 대상이 됩니다. 샘플 초기화는 후보를 모두 지우고 직책별 예시 후보 1명으로 되돌립니다.</p>
    </section>`;
  }

  function adminPosters() {
    const list = state.posters || [];
    const busy = state.admin.busy;
    return `<section class="card" style="margin-top:0">
      <div class="admin-head">
        <div>
          <h3 class="card-title">선거 포스터</h3>
          <p class="card-sub">첫 화면에 이 순서대로 보입니다. 여러 장을 한 번에 올릴 수 있습니다.</p>
        </div>
        <span class="chip">${list.length}장</span>
      </div>
      <div class="export-row" style="margin-top:14px">
        <button class="btn btn-primary" data-a="poster-add" ${busy ? "disabled" : ""}>${busy ? "올리는 중…" : "포스터 올리기"}</button>
      </div>
      ${list.length
        ? `<div class="admin-poster-list">${list.map((p, i) => adminPosterRow(p, i, list.length)).join("")}</div>`
        : `<p class="admin-tip">아직 올린 포스터가 없습니다. 올리기 전에는 첫 화면에 포스터 칸이 나타나지 않습니다.</p>`}
      <p class="admin-tip">사진은 올릴 때 긴 변 ${POSTER_MAX.election}px로 줄여 WebP로 저장합니다. 세로·가로 사진 모두 그대로 보입니다. 제목을 고치면 입력칸 밖을 누를 때 저장됩니다.</p>
    </section>
    <section class="card">
      <h3 class="card-title">후보별 공약 포스터</h3>
      <p class="card-sub">‘후보·방식’ 탭에서 후보마다 포스터를 올리고 바꿀 수 있습니다. 투표 화면의 후보 카드에 ‘공약 포스터’ 단추가 붙습니다.</p>
      <div style="margin-top:14px">
        <button class="btn btn-ghost" data-a="admin-tab" data-tab="candidates">후보·방식으로 이동</button>
      </div>
    </section>`;
  }

  function adminPosterRow(p, i, total) {
    return `<div class="poster-row">
      <button class="poster-thumb" data-a="poster-open" data-kind="election" data-id="${esc(p.id)}" aria-label="포스터 크게 보기">
        <img src="${esc(posterUrl(p.storage_path))}" alt="" loading="lazy" decoding="async">
      </button>
      <div class="poster-meta">
        <input class="input" data-poster-title="${esc(p.id)}" value="${esc(p.title || "")}" placeholder="포스터 제목 (선택)" aria-label="포스터 제목">
        <div class="poster-sub">${i + 1} / ${total}번째</div>
      </div>
      <div class="poster-acts">
        <button class="mini-move" data-a="poster-up" data-id="${esc(p.id)}" ${i === 0 ? "disabled" : ""} aria-label="위로">↑</button>
        <button class="mini-move" data-a="poster-down" data-id="${esc(p.id)}" ${i === total - 1 ? "disabled" : ""} aria-label="아래로">↓</button>
        <button class="mini-del" data-a="poster-del" data-id="${esc(p.id)}" aria-label="포스터 삭제">${ICON.trash}</button>
      </div>
    </div>`;
  }

  async function addElectionPosters() {
    if (state.admin.busy) return;
    const files = await chooseFiles(true);
    if (!files.length) return;
    state.admin.busy = true;
    render();
    let added = 0, failed = 0;
    let order = (state.posters || []).reduce((m, p) => Math.max(m, Number(p.sort_order) || 0), 0);
    for (const f of files) {
      try {
        const up = await uploadPosterFile(f, "election");
        order += 1;
        const { error } = await sb.from("vote_posters").insert({
          title: "", storage_path: up.path, sort_order: order
        });
        if (error) { await removePosterFile(up.path); failed++; }
        else added++;
      } catch (e) {
        failed++;
      }
    }
    state.admin.busy = false;
    await loadPosters();
    render();
    if (!added && failed) toast("포스터를 올리지 못했습니다. 다른 사진으로 다시 해 보세요.");
    else if (failed) toast(`${added}장 올렸고 ${failed}장은 실패했습니다.`);
    else toast(`${added}장의 포스터를 올렸습니다.`);
  }

  async function deleteElectionPoster(id) {
    const p = (state.posters || []).find((x) => x.id === id);
    if (!p) return;
    if (!window.confirm("이 포스터를 지울까요? 첫 화면에서 바로 사라집니다.")) return;
    const { error } = await sb.from("vote_posters").delete().eq("id", id);
    if (error) { toast("포스터를 지우지 못했습니다."); return; }
    await removePosterFile(p.storage_path);
    await loadPosters();
    render();
    toast("포스터를 지웠습니다.");
  }

  async function movePoster(id, dir) {
    const list = (state.posters || []).slice();
    const i = list.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    state.posters = list.map((p, k) => Object.assign({}, p, { sort_order: k }));
    render();
    const res = await Promise.all(state.posters.map((p) =>
      sb.from("vote_posters").update({ sort_order: p.sort_order }).eq("id", p.id)));
    if (res.some((r) => r.error)) toast("순서를 저장하지 못했습니다.");
    await loadPosters();
    render();
  }

  async function savePosterTitle(id, value) {
    const title = String(value || "").trim();
    const cur = (state.posters || []).find((x) => x.id === id);
    if (cur && (cur.title || "") === title) return;
    const { error } = await sb.from("vote_posters").update({ title: title }).eq("id", id);
    if (error) { toast("제목을 저장하지 못했습니다."); return; }
    if (cur) cur.title = title;
    if (state.view === "home") render();
    toast("포스터 제목을 저장했습니다.");
  }

  async function setCandidatePoster(id) {
    if (state.admin.busy) return;
    const c = (state.candidates || []).find((x) => x.id === id);
    if (!c) return;
    const files = await chooseFiles(false);
    if (!files.length) return;
    state.admin.busy = true;
    render();
    try {
      const up = await uploadPosterFile(files[0], "candidate");
      const { error } = await sb.from("vote_candidates").update({ poster_path: up.path }).eq("id", id);
      if (error) { await removePosterFile(up.path); throw error; }
      if (c.poster_path) await removePosterFile(c.poster_path);
      await loadCandidates();
      toast(`${c.name} 후보 포스터를 올렸습니다.`);
    } catch (e) {
      toast("포스터를 올리지 못했습니다. 다른 사진으로 다시 해 보세요.");
    }
    state.admin.busy = false;
    render();
  }

  async function clearCandidatePoster(id) {
    const c = (state.candidates || []).find((x) => x.id === id);
    if (!c || !c.poster_path) return;
    if (!window.confirm(`${c.name} 후보의 포스터를 지울까요?`)) return;
    const { error } = await sb.from("vote_candidates").update({ poster_path: "" }).eq("id", id);
    if (error) { toast("지우지 못했습니다."); return; }
    await removePosterFile(c.poster_path);
    await loadCandidates();
    render();
    toast("포스터를 지웠습니다.");
  }

  function adminTexts() {
    const groups = [];
    TEXT_DEFS.forEach((d) => { if (groups.indexOf(d.g) < 0) groups.push(d.g); });
    return `<section class="card" style="margin-top:0">
      <h3 class="card-title">화면 문구 편집</h3>
      <p class="card-sub">투표자가 보는 화면의 문구를 직접 고칩니다. 비워 두면 기본 문구가 나옵니다. 줄바꿈은 그대로 반영됩니다.</p>
      ${groups.map((g) => `<div class="texts-group">
        <h4 class="texts-head">${esc(g)}</h4>
        ${TEXT_DEFS.filter((d) => d.g === g).map((d) => d.toggle ? `<div class="field">
          <div class="switch-row" style="border-top:0;padding:0">
            <div><div class="t">${esc(d.label)}</div>${d.hint ? `<div class="d">${esc(d.hint)}</div>` : ""}</div>
            <button class="switch ${T0(d.k) !== "0" ? "on" : ""}" id="t-${d.k}" role="switch"
              aria-checked="${T0(d.k) !== "0" ? "true" : "false"}" aria-label="${esc(d.label)}"
              data-a="texts-switch" data-key="${d.k}"></button>
          </div>
        </div>` : `<div class="field">
          <label for="t-${d.k}">${esc(d.label)}</label>
          ${d.multi
            ? `<textarea class="input textarea" id="t-${d.k}" rows="3" placeholder="${esc(d.def)}">${esc(T0(d.k))}</textarea>`
            : `<input class="input" id="t-${d.k}" autocomplete="off" value="${esc(T0(d.k))}" placeholder="${esc(d.def)}">`}
        </div>`).join("")}
      </div>`).join("")}
      <div class="export-row" style="margin-top:20px">
        <button class="btn btn-primary" data-a="texts-save">화면 문구 저장</button>
        <button class="btn btn-ghost" data-a="texts-reset">기본값으로 되돌리기</button>
      </div>
      <p class="admin-tip">저장하면 투표자 화면에 바로 반영됩니다. ‘기본값으로 되돌리기’는 이 화면의 모든 문구를 처음 값으로 되돌립니다.</p>
    </section>`;
  }

  async function saveTexts() {
    const next = {};
    TEXT_DEFS.forEach((d) => {
      const el = document.getElementById("t-" + d.k);
      if (!el) return;
      if (d.toggle) {                        /* 켜짐이 기본값 → 끌 때만 저장 */
        if (el.getAttribute("aria-checked") === "true") return;
        next[d.k] = "0";
        return;
      }
      let v = String(el.value == null ? "" : el.value).replace(/\r/g, "").trim();
      if (!v) return;                       /* 비우면 기본값 */
      if (v === String(d.def).trim()) return;/* 기본값과 같으면 저장 안 함 */
      next[d.k] = v;
    });
    const { data, error } = await sb.from("vote_settings")
      .update({ ui_texts: next, updated_at: new Date().toISOString() })
      .eq("id", "current").select("*").maybeSingle();
    if (error || !data) { toast("화면 문구를 저장하지 못했습니다."); return; }
    state.settings = normalizeSettings(data);
    render();
    toast("화면 문구를 저장했습니다. 투표자 화면에 바로 반영됩니다.");
  }

  async function resetTexts() {
    if (!window.confirm("화면 문구를 모두 기본값으로 되돌릴까요?")) return;
    const { data, error } = await sb.from("vote_settings")
      .update({ ui_texts: {}, updated_at: new Date().toISOString() })
      .eq("id", "current").select("*").maybeSingle();
    if (error || !data) { toast("기본값으로 되돌리지 못했습니다."); return; }
    state.settings = normalizeSettings(data);
    render();
    toast("화면 문구를 기본값으로 되돌렸습니다.");
  }

  function adminResults() {
    const r = state.admin.results;
    if (!r) return `<section class="card" style="margin-top:0"><p class="card-sub">결과를 불러오는 중입니다.</p></section>`;
    return `<section class="card" style="margin-top:0">
      <div class="stat-grid">
        <div class="stat"><div class="num">${r.voters}</div><div class="lab">총 투표자</div></div>
        <div class="stat"><div class="num">${r.ballotCount}</div><div class="lab">저장된 선택 수</div></div>
      </div>
      <div class="notice-cta">
        <button class="btn btn-primary" data-a="notice-open">${ICON.print}선출 결과 공고지 출력 (인쇄·PDF)</button>
        <p class="card-sub" style="margin-top:8px">공고 일자와 개표 결과가 들어간 A4 공고지가 열립니다. 인쇄 창에서 ‘PDF로 저장’을 고르면 파일로도 받을 수 있습니다.</p>
      </div>
      <div class="result-grid">
      ${activePositions().map((pos) => renderResultSet(pos, r.counts[pos] || {})).join("")}
      </div>
      ${exportButtons()}
      ${sheetNote()}
      <div style="margin-top:8px">
        <button class="btn btn-ghost" data-a="results-reload">새로고침</button>
      </div>
      <p class="admin-tip">투표가 들어오면 새로고침 없이 자동으로 갱신됩니다.</p>
    </section>`;
  }

  function adminData() {
    const s = state.settings;
    return `<section class="card" style="margin-top:0">
      <h3 class="card-title">구글 시트로 저장</h3>
      <p class="card-sub">개표 결과와 투표율을 표로 내보냅니다. 개별 투표자가 무엇을 선택했는지는 포함되지 않습니다.</p>
      ${exportButtons()}
      ${sheetNote()}
      <p class="admin-tip">· CSV는 UTF-8(BOM)이라 구글 시트·엑셀에서 바로 열립니다. 드라이브에 올린 뒤 ‘연결된 시트로 열기’하면 됩니다.<br>· 표 복사는 TSV로 클립보드에 담깁니다. 구글 시트에서 빈 셀을 고르고 Ctrl+V 하면 열이 나뉩니다.</p>
      <div class="notice-cta" style="margin-top:4px">
        <button class="btn btn-ghost" data-a="notice-open">${ICON.print}선출 결과 공고지 출력 (인쇄·PDF)</button>
      </div>
    </section>
    <section class="card">
      <h3 class="card-title">테스트 투표 데이터 초기화</h3>
      <p class="card-sub">연습용으로 넣은 참여 기록과 투표지를 모두 지우고 <b>0명</b>부터 다시 시작합니다. 후보자와 선거 설정은 그대로 남습니다.</p>
      <div style="margin-top:16px">
        <button class="btn btn-danger" data-a="votes-clear">테스트 투표 모두 지우기</button>
      </div>
      <p class="admin-tip">되돌릴 수 없습니다. 실제 투표가 시작된 뒤에는 누르지 마세요.</p>
    </section>
    <section class="card">
      <h3 class="card-title">저장 구조</h3>
      <p class="card-sub">· <b>vote_allowed_voters</b> — 관리자가 등록한 선거인 명단(이름 · 번호(voter_number) + 해시), 이 명단에 있어야 투표 가능<br>
        · <b>vote_settings.position_modes</b> — 직책별 투표 방식(yesno: 찬성·반대·기권 / choice: 후보 중 1명)<br>
        · <b>vote_participants</b> — 참여자 해시(명단에 등록된 유권자의 해시), 투표 시각만 저장<br>
        · <b>vote_ballots</b> — 직책·후보 ID·선택(approve / reject / abstain / candidate)만 저장, 투표자 정보·시각 없음<br>
        · 두 표를 잇는 값이 없어 ‘누가 무엇을 선택했는지’는 만들 수 없습니다.</p>
      <p class="admin-tip">현재 상태: ${STATUS[s.status].label} · 결과 ${s.results_public ? "공개" : "비공개"}</p>
    </section>`;
  }

  /* ---------------------------------------------------------
     동작
     --------------------------------------------------------- */
  /* 이름만으로 본인 확인 (2026-12-12) — 번호 입력 없이 명단의 이름과 대조합니다.
     입력에서 공백을 모두 빼고 비교하고, 명단에 같은 이름이 하나만 있을 때만 통과시킵니다. */
  function normalizeName(s) { return String(s || "").replace(/\s+/g, ""); }

  async function findVoterByName(rawName) {
    const n = normalizeName(rawName);
    if (!n) return { error: "empty" };
    const cols = "id,name,voter_hash";
    let r = await sb.from("vote_allowed_voters").select(cols).eq("name", n);
    if (r.error) return { error: "db" };
    let rows = r.data || [];
    if (!rows.length) {
      const raw = String(rawName || "").trim();
      if (raw && raw !== n) {
        r = await sb.from("vote_allowed_voters").select(cols).eq("name", raw);
        if (r.error) return { error: "db" };
        rows = r.data || [];
      }
    }
    if (!rows.length) return { error: "not_found" };
    if (rows.length > 1) return { error: "ambiguous" };
    return { voter: rows[0] };
  }

  async function stepNext() {
    const name = ($("#v-name") || {}).value || "";
    if (!String(name).trim()) { toast("이름을 입력해 주세요."); return; }
    state.ballot.error = "";
    state.busy = true;
    const found = await findVoterByName(name);
    if (found.error === "db") {
      state.busy = false;
      toast("확인 중 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.");
      return;
    }
    if (found.error === "not_found" || found.error === "ambiguous") {
      state.busy = false;
      state.ballot.error = found.error === "ambiguous"
        ? "같은 이름이 여러 번 등록되어 있습니다. 선거관리위원회에 문의해 주세요."
        : "등록된 선거인 명단에 없습니다. 이름을 다시 확인해 주세요.";
      state.ballot.name = String(name).trim();
      state.ballot.voter_hash = "";
      render();
      return;
    }
    const h = found.voter.voter_hash;
    const seen = await sb.from("vote_participants").select("voted_at").eq("voter_hash", h).maybeSingle();
    state.busy = false;
    if (seen.error) {
      toast("확인 중 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.");
      return;
    }
    if (seen.data) {
      state.already.at = fmtKST(seen.data.voted_at);
      state.view = "already";
      render();
      window.scrollTo(0, 0);
      return;
    }
    state.ballot.name = found.voter.name || String(name).trim();
    state.ballot.voter_hash = h;
    state.ballot.error = "";
    state.ballot.step = 2;
    render();
    window.scrollTo(0, 0);
  }

  function toReview() {
    const missing = activePositions().filter((p) => !state.ballot.picks[p]);
    if (missing.length) { toast("모든 직책을 선택하거나 기권해 주세요."); return; }
    state.ballot.step = 3;
    state.view = "review";
    render();
    window.scrollTo(0, 0);
  }

  async function submitVote() {
    if (state.busy) return;
    state.busy = true;
    render();
    const ballots = activePositions().map((pos) => {
      const p = state.ballot.picks[pos] || {};
      return p.choice === "abstain"
        ? { position: pos, candidate_id: null, choice: "abstain" }
        : { position: pos, candidate_id: p.candidate_id || null, choice: p.choice || "candidate" };
    });
    let hash;
    try {
      hash = state.ballot.voter_hash;
      if (!hash) {
        const found = await findVoterByName(state.ballot.name);
        if (!found.voter) {
          state.busy = false;
          state.ballot.step = 1;
          state.ballot.error = " 본인 확인을 다시 해 주세요.".trim();
          render();
          return;
        }
        hash = found.voter.voter_hash;
        state.ballot.voter_hash = hash;
      }
      let result = null;
      let err = null;

      const rpc = await sb.rpc("vote_submit", { p_voter_hash: hash, p_ballots: ballots });
      if (rpc.error && (rpc.error.code === "42883" || /function .*vote_submit/i.test(rpc.error.message || ""))) {
        // 함수가 아직 없을 때: 참여자 먼저 기록(중복 차단) 후 투표지 저장
        const ins = await sb.from("vote_participants").insert({ voter_hash: hash }).select("voted_at").maybeSingle();
        if (ins.error) {
          if (ins.error.code === "23505") { result = "already"; }
          else err = ins.error;
        } else {
          const b = await sb.from("vote_ballots").insert(ballots);
          if (b.error) {
            err = b.error;
            await sb.from("vote_participants").delete().eq("voter_hash", hash);
          } else {
            result = "ok";
          }
        }
      } else if (rpc.error) {
        err = rpc.error;
      } else {
        result = rpc.data;
      }

      if (err) {
        state.busy = false;
        render();
        toast("제출하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
        return;
      }

      if (result === "invalid") {
        state.busy = false;
        render();
        toast("제출 내용을 확인하지 못했습니다. 다시 시도해 주세요.");
        return;
      }

      if (result === "not_allowed") {
        state.busy = false;
        state.ballot = { step: 1, name: state.ballot.name, voter_hash: "", picks: {} };
        state.ballot.error = "등록된 선거인 명단에 없습니다. 이름을 다시 확인해 주세요.";
        state.view = "vote";
        render();
        window.scrollTo(0, 0);
        return;
      }

      if (result === "already") {
        const p = await sb.from("vote_participants").select("voted_at").eq("voter_hash", hash).maybeSingle();
        state.already.at = p.data ? fmtKST(p.data.voted_at) : null;
        state.busy = false;
        state.view = "already";
        render();
        window.scrollTo(0, 0);
        return;
      }

      const p = await sb.from("vote_participants").select("voted_at").eq("voter_hash", hash).maybeSingle();
      state.lastVote.at = p.data ? fmtKST(p.data.voted_at) : nowStamp();
      state.busy = false;
      state.view = "done";
      state.ballot.picks = {};
      render();
      window.scrollTo(0, 0);
    } catch (e) {
      state.busy = false;
      render();
      toast("제출하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    }
  }

  async function checkLookup() {
    const name = ($("#c-name") || {}).value || "";
    if (!String(name).trim()) { toast("이름을 입력해 주세요."); return; }
    state.busy = true;
    render();
    try {
      const found = await findVoterByName(name);
      if (found.error === "db") { state.busy = false; render(); toast("확인 중 문제가 생겼습니다."); return; }
      let seen = null;
      if (found.voter) {
        const p = await sb.from("vote_participants").select("voted_at").eq("voter_hash", found.voter.voter_hash).maybeSingle();
        if (p.error) { state.busy = false; render(); toast("확인 중 문제가 생겼습니다."); return; }
        seen = p.data;
      }
      state.busy = false;
      state.check = {
        done: true,
        registered: !!found.voter,
        ambiguous: found.error === "ambiguous",
        found: !!seen,
        at: seen ? fmtKST(seen.voted_at) : null,
        name: (found.voter && found.voter.name) || String(name).trim()
      };
      render();
    } catch (e) {
      state.busy = false;
      render();
      toast("확인 중 문제가 생겼습니다.");
    }
  }

  async function adminLogin() {
    const pin = ($("#pin") || {}).value || "";
    if (!pin) { toast("PIN을 입력해 주세요."); return; }
    const h = await sha256Hex(String(pin).trim());
    if (h !== state.settings.admin_pin_hash) { toast("PIN이 맞지 않습니다."); return; }
    state.admin.authed = true;
    state.admin.tab = "settings";
    state.view = "admin";
    await Promise.all([refreshResults(), loadRoster().catch(() => {})]);
    render();
    subscribeRealtime();
  }

  async function refreshResults() {
    try { state.admin.results = await loadResults(); } catch (e) { /* 무시 */ }
  }

  function subscribeRealtime() {
    if (state.channel) return;
    try {
      state.channel = sb.channel("vote-admin")
        .on("postgres_changes", { event: "*", schema: "public", table: "vote_ballots" }, onVoteChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "vote_participants" }, onVoteChange)
        .subscribe();
    } catch (e) { /* 실시간 미지원 시 새로고침 버튼으로 대체 */ }
  }

  let refreshTimer = null;
  async function onVoteChange() {
    if (!state.admin.authed) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      await refreshResults();
      if (state.admin.tab === "results") render();
      if (state.view === "home" && state.settings.results_public) render();
    }, 300);
  }

  async function adminSave() {
    if (state.admin.busy) return;
    const title = ($("#s-title") || {}).value || "";
    const org = ($("#s-org") || {}).value || "";
    const status = ($("#s-status") || {}).value || "open";
    const start = ($("#s-start") || {}).value || "";
    const end = ($("#s-end") || {}).value || "";
    if (!title.trim()) { toast("선거 제목을 입력해 주세요."); return; }
    if (start && end && new Date(localToISO(start)) >= new Date(localToISO(end))) {
      toast("종료 일시가 시작 일시보다 빠릅니다."); return;
    }
    state.admin.busy = true;
    render();
    const patch = {
      election_title: title.replace(/\r/g, "").trim(),
      committee_label: org.trim() || "2027년 자치회 선거관리위원회",
      status: status,
      start_at: start ? localToISO(start) : state.settings.start_at,
      end_at: end ? localToISO(end) : state.settings.end_at,
      updated_at: new Date().toISOString()
    };
    const { data, error } = await sb.from("vote_settings").update(patch).eq("id", "current").select("*").maybeSingle();
    state.admin.busy = false;
    if (error || !data) {
      render();
      toast("저장하지 못했습니다.");
      return;
    }
    state.settings = normalizeSettings(data);
    render();
    toast("저장했습니다.");
  }

  async function toggleResults() {
    const next = !state.settings.results_public;
    const { data, error } = await sb.from("vote_settings")
      .update({ results_public: next, updated_at: new Date().toISOString() })
      .eq("id", "current").select("*").maybeSingle();
    if (error || !data) { toast("바꾸지 못했습니다."); return; }
    state.settings = normalizeSettings(data);
    if (next) await refreshResults();
    render();
    toast(next ? "결과를 공개합니다." : "결과를 비공개로 바꿨습니다.");
  }

  async function savePin() {
    const pin = ($("#s-pin") || {}).value || "";
    const clean = String(pin).replace(/\D/g, "");
    if (clean.length < 4 || clean.length > 8) { toast("숫자 4~8자리로 정해 주세요."); return; }
    const hash = await sha256Hex(clean);
    const { error } = await sb.from("vote_settings").update({ admin_pin_hash: hash, updated_at: new Date().toISOString() }).eq("id", "current");
    if (error) { toast("PIN을 바꾸지 못했습니다."); return; }
    state.settings.admin_pin_hash = hash;
    const el = $("#s-pin"); if (el) el.value = "";
    toast("PIN을 바꿨습니다.");
  }

  /* ---------- 유권자 명단 ---------- */
  async function addVoterRow(name, code) {
    const n = String(name || "").trim();
    const c = String(code || "").replace(/\s+/g, "").trim();
    if (!n || !c) return "empty";
    const h = await voterHash(n, c);
    const { error } = await sb.from("vote_allowed_voters").insert({ name: n, voter_hash: h, voter_number: c });
    if (!error) return "ok";
    if (error.code === "23505") {
      /* 이미 등록된 같은 이름·번호면, 번호가 비어 있을 때만 채워 넣습니다. */
      await sb.from("vote_allowed_voters").update({ voter_number: c })
        .eq("voter_hash", h).is("voter_number", null);
      return "dup";
    }
    return "error";
  }

  function voterRowHtml(v) {
    if (state.admin.editVoter === v.id) {
      return `<div class="voter-row editing">
        <input class="input vnum-in" id="ev-num" inputmode="numeric" maxlength="12" autocomplete="off"
          value="${esc(v.voter_number || "")}" placeholder="번호" aria-label="번호">
        <input class="input name-in" id="ev-name" autocomplete="off"
          value="${esc(v.name)}" placeholder="이름" aria-label="이름">
        <button class="mini-save" data-a="voter-save" data-id="${esc(v.id)}">저장</button>
        <button class="mini-del" data-a="voter-cancel" aria-label="수정 취소">${ICON.back}</button>
      </div>`;
    }
    return `<div class="voter-row">
      <span class="vnum${v.voter_number ? "" : " none"}">${v.voter_number ? esc(v.voter_number) : "–"}</span>
      <span class="vn">${esc(v.name)}</span>
      <button class="mini-edit" data-a="voter-edit" data-id="${esc(v.id)}" aria-label="${esc(v.name)} 수정">${ICON.edit}</button>
      <button class="mini-del" data-a="voter-del" data-id="${esc(v.id)}" aria-label="${esc(v.name)} 삭제">${ICON.trash}</button>
    </div>`;
  }

  function editVoterRow(id) {
    state.admin.editVoter = id;
    render();
    const el = document.getElementById("ev-name");
    if (el) el.focus();
  }

  async function saveVoterEdit(id) {
    const v = (state.roster || []).find((x) => x.id === id);
    if (!v) return;
    const name = String((($("#ev-name") || {}).value) || "").trim();
    const num = String((($("#ev-num") || {}).value) || "").replace(/\s+/g, "").trim();
    if (!name) { toast("이름을 입력해 주세요."); return; }
    let hash = v.voter_hash;
    if (num) hash = await voterHash(name, num);
    else if (name !== v.name) { toast("이름을 바꾸려면 번호도 함께 입력해 주세요."); return; }
    if ((state.roster || []).some((x) => x.id !== id && x.voter_hash === hash)) {
      toast("같은 이름·번호로 등록된 유권자가 이미 있습니다.");
      return;
    }
    if (hash !== v.voter_hash) {
      const seen = await sb.from("vote_participants").select("voted_at").eq("voter_hash", v.voter_hash).maybeSingle();
      if (seen.data) { toast("이미 투표한 유권자라 이름·번호를 바꿀 수 없습니다."); return; }
    }
    if (!window.confirm(`${v.name} → ${name}${num ? " (번호 " + num + ")" : ""}\n이대로 고칠까요? 고친 뒤에는 새 이름·번호로만 투표할 수 있습니다.`)) return;
    const { error } = await sb.from("vote_allowed_voters")
      .update({ name: name, voter_number: num || v.voter_number || null, voter_hash: hash })
      .eq("id", id);
    if (error) { toast("수정하지 못했습니다."); return; }
    state.admin.editVoter = null;
    await loadRoster();
    render();
    toast("유권자 정보를 고쳤습니다.");
  }
  /* 번호가 비어 있는 기존 유권자에 번호 채우기: 입력한 번호로 만든 해시가 저장된 해시와 같을 때만 저장합니다. */
  async function fillVoterNumber(id, name) {
    const v = (state.roster || []).find((x) => x.id === id);
    const voterName = v ? v.name : (name || "");
    const input = window.prompt(`${voterName} 님의 번호를 입력하세요.\n등록할 때 쓴 번호와 같아야 저장됩니다.`, "");
    if (input === null) return;
    const c = String(input).replace(/\s+/g, "").trim();
    if (!c) { toast("번호를 입력해 주세요."); return; }
    const h = await voterHash(voterName, c);
    if (v && v.voter_hash !== h) { toast("저장된 해시와 번호가 맞지 않습니다. 번호를 다시 확인해 주세요."); return; }
    const { error } = await sb.from("vote_allowed_voters").update({ voter_number: c }).eq("id", id);
    if (error) { toast("번호를 저장하지 못했습니다."); return; }
    await loadRoster();
    render();
    toast(`${voterName} 님 번호를 채웠습니다.`);
  }

  async function voterAddOne() {
    const name = ($("#nv-name") || {}).value || "";
    const code = ($("#nv-code") || {}).value || "";
    if (!String(name).trim() || !String(code).trim()) { toast("이름과 번호를 모두 입력해 주세요."); return; }
    const res = await addVoterRow(name, code);
    if (res === "dup") { toast("이미 등록된 유권자입니다."); return; }
    if (res !== "ok") { toast("등록하지 못했습니다."); return; }
    await loadRoster();
    render();
    toast(`${String(name).trim()} 님을 명단에 등록했습니다.`);
  }

  function parseVoterLines(text) {
    return String(text || "").split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/[,\t]|\s+/).filter(Boolean);
        if (parts.length < 2) return null;
        const code = parts.pop();
        const name = parts.join(" ");
        if (!name || !code) return null;
        return { name: name, code: code };
      })
      .filter(Boolean);
  }

  async function voterBulkAdd() {
    const rows = parseVoterLines(($("#nv-bulk") || {}).value || "");
    if (!rows.length) { toast("‘이름, 번호’ 형태로 한 줄에 한 명씩 입력해 주세요."); return; }
    let ok = 0, dup = 0, failed = 0;
    for (const row of rows) {
      const res = await addVoterRow(row.name, row.code);
      if (res === "ok") ok++;
      else if (res === "dup") dup++;
      else failed++;
    }
    await loadRoster();
    render();
    const bits = [`${ok}명 등록`];
    if (dup) bits.push(`${dup}명 이미 등록됨`);
    if (failed) bits.push(`${failed}명 실패`);
    toast(bits.join(" · "));
  }

  async function deleteVoter(id) {
    const v = (state.roster || []).find((x) => x.id === id);
    if (!window.confirm(`${v ? v.name + " 님을" : "이 유권자를"} 명단에서 지울까요? 지우면 그 이름·번호로는 투표할 수 없습니다.`)) return;
    const { error } = await sb.from("vote_allowed_voters").delete().eq("id", id);
    if (error) { toast("삭제하지 못했습니다."); return; }
    await loadRoster();
    render();
    toast("명단에서 지웠습니다.");
  }

  async function addCandidate(pos) {
    const input = document.querySelector(`[data-add-name="${cssEsc(pos)}"]`);
    const name = input ? input.value.trim() : "";
    if (!name) { toast("후보 이름을 입력해 주세요."); return; }
    const maxOrder = state.candidates.filter((c) => c.position === pos)
      .reduce((a, c) => Math.max(a, c.sort_order || 0), 0);
    const { error } = await sb.from("vote_candidates").insert({
      position: pos, name: name, bio: "", sort_order: maxOrder + 1, is_sample: false
    });
    if (error) { toast("추가하지 못했습니다."); return; }
    await loadCandidates();
    render();
    toast(`${pos} 후보를 추가했습니다.`);
  }

  async function saveCandidates() {
    const rows = $$("[data-cand-name]");
    if (!rows.length) { toast("저장할 후보가 없습니다."); return; }
    let changed = 0, failed = 0;
    for (const el of rows) {
      const id = el.getAttribute("data-cand-name");
      const name = el.value.trim();
      const bioEl = document.querySelector(`[data-cand-bio="${cssEsc(id)}"]`);
      const bio = bioEl ? bioEl.value.trim() : "";
      const cur = state.candidates.find((c) => c.id === id);
      if (!name) continue;
      if (cur && cur.name === name && (cur.bio || "") === bio) continue;
      const { error } = await sb.from("vote_candidates").update({ name: name, bio: bio }).eq("id", id);
      if (error) failed++; else changed++;
    }
    await loadCandidates();
    render();
    if (failed) toast(`${changed}건 저장, ${failed}건 실패`);
    else toast(changed ? `${changed}건 저장했습니다.` : "바뀐 내용이 없습니다.");
  }

  async function deleteCandidate(id) {
    if (!window.confirm("이 후보를 삭제할까요? 이미 받은 표는 후보 ID가 지워져 집계에서 빠집니다.")) return;
    const { error } = await sb.from("vote_candidates").delete().eq("id", id);
    if (error) { toast("삭제하지 못했습니다."); return; }
    await loadCandidates();
    render();
    toast("삭제했습니다.");
  }

  async function togglePosition(pos) {
    const s = state.settings;
    if (!s || s.positions.indexOf(pos) < 0) return;
    const cur = s.position_active[pos] !== false;
    if (cur) {
      const remain = s.positions.filter((p) => p !== pos && s.position_active[p] !== false);
      if (!remain.length) { toast("최소 한 개 직책은 포함해 두어야 합니다."); return; }
    }
    const next = Object.assign({}, s.position_active);
    next[pos] = !cur;
    const { data, error } = await sb.from("vote_settings")
      .update({ position_active: next, updated_at: new Date().toISOString() })
      .eq("id", "current").select("*").maybeSingle();
    if (error || !data) { toast("바꾸지 못했습니다."); return; }
    state.settings = normalizeSettings(data);
    render();
    toast(next[pos] ? `‘${pos}’ 직책을 이번 선거에 포함했습니다.` : `‘${pos}’ 직책을 제외했습니다.`);
  }

  async function setPositionMode(pos, mode) {
    if (!pos || (mode !== "yesno" && mode !== "choice")) return;
    if (modeOf(pos) === mode) return;
    const next = Object.assign({}, state.settings.position_modes);
    next[pos] = mode;
    const { data, error } = await sb.from("vote_settings")
      .update({ position_modes: next, updated_at: new Date().toISOString() })
      .eq("id", "current").select("*").maybeSingle();
    if (error || !data) { toast("투표 방식을 바꾸지 못했습니다."); return; }
    state.settings = normalizeSettings(data);
    render();
    toast(`${pos}: ${MODE_LABEL[mode]} 방식으로 바꿨습니다.`);
  }

  const SAMPLES = [
    ["회장", "김하늘", "6학년 · 자치회 활동 2년", 1],
    ["부회장", "박지우", "5학년 · 봉사부 위원", 1],
    ["서기", "정예린", "5학년 · 편집부 위원", 1],
    ["회계", "오수아", "5학년 · 총무부 위원", 1]
  ];

  async function resetSamples() {
    if (!window.confirm("후보를 모두 지우고 직책별 샘플 후보 1명씩, 투표 방식은 ‘찬성 · 반대 · 기권’으로 되돌릴까요?")) return;
    const del = await sb.from("vote_candidates").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (del.error) { toast("초기화하지 못했습니다."); return; }
    const ins = await sb.from("vote_candidates").insert(
      SAMPLES.map((s) => ({ position: s[0], name: s[1], bio: s[2], sort_order: s[3], is_sample: true }))
    );
    if (ins.error) { toast("샘플을 넣지 못했습니다."); return; }
    const modes = {};
    state.settings.positions.forEach((p) => { modes[p] = "yesno"; });
    await sb.from("vote_settings")
      .update({ position_modes: modes, updated_at: new Date().toISOString() }).eq("id", "current");
    await loadSettings();
    await loadCandidates();
    render();
    toast("샘플 후보 1명씩으로 초기화했습니다.");
  }

  async function clearVotes() {
    if (!window.confirm("테스트 투표 기록(참여자·투표지)을 모두 지웁니다. 되돌릴 수 없습니다. 계속할까요?")) return;
    const b = await sb.from("vote_ballots").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (b.error) { toast("투표지를 지우지 못했습니다."); return; }
    const p = await sb.from("vote_participants").delete().neq("voter_hash", "");
    if (p.error) { toast("참여 기록을 지우지 못했습니다."); return; }
    await refreshResults();
    render();
    toast("테스트 투표를 모두 지웠습니다.");
  }

  function cssEsc(v) {
    return String(v).replace(/["\\]/g, "\\$&");
  }

  /* ---------- 공고지 미리보기 ---------- */
  async function openNotice() {
    state.view = "notice";
    render();
    window.scrollTo(0, 0);
    await Promise.all([
      refreshResults(),
      state.rosterLoaded ? Promise.resolve() : loadRoster().catch(() => {})
    ]);
    if (state.view === "notice") render();
  }

  /* ---------------------------------------------------------
     이벤트
     --------------------------------------------------------- */
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-a]");
    if (!el) return;
    const a = el.getAttribute("data-a");
    switch (a) {
      case "go": go(el.getAttribute("data-view")); break;
      case "back":
        if (["review", "vote"].includes(state.view)) {
          if (state.view === "review") { state.view = "vote"; state.ballot.step = 2; }
          else if (state.ballot.step === 2) state.ballot.step = 1;
          else { state.view = "home"; }
          render(); window.scrollTo(0, 0);
        } else go("home");
        break;
      case "vote-start":
        if (state.settings.status !== "open") { toast("지금은 투표 기간이 아닙니다."); return; }
        go("vote");
        break;
      case "step-next": stepNext(); break;
      case "step-prev":
        if (state.view === "review") { state.view = "vote"; state.ballot.step = 2; }
        else state.ballot.step = 1;
        render(); window.scrollTo(0, 0);
        break;
      case "pick": {
        const pos = el.getAttribute("data-pos");
        const cid = el.getAttribute("data-cid");
        const choice = el.getAttribute("data-choice");
        state.ballot.picks[pos] = { candidate_id: cid || null, choice: choice };
        render();
        break;
      }
      case "to-review": toReview(); break;
      case "submit": submitVote(); break;
      case "check-lookup": checkLookup(); break;
      case "admin-login": adminLogin(); break;
      case "admin-logout":
        state.admin.authed = false;
        state.view = "home";
        render();
        break;
      case "admin-tab":
        state.admin.tab = el.getAttribute("data-tab");
        render();
        if (state.admin.tab === "results") { refreshResults().then(render); }
        if (state.admin.tab === "voters") {
          Promise.all([refreshResults(), loadRoster().catch(() => {})]).then(render);
        }
        break;
      case "admin-save": adminSave(); break;
      case "toggle-results": toggleResults(); break;
      case "pin-save": savePin(); break;
      case "cand-add": addCandidate(el.getAttribute("data-pos")); break;
      case "cand-save": saveCandidates(); break;
      case "cand-del": deleteCandidate(el.getAttribute("data-id")); break;
      case "mode-set": setPositionMode(el.getAttribute("data-pos"), el.getAttribute("data-mode")); break;
      case "pos-toggle": togglePosition(el.getAttribute("data-pos")); break;
      case "voter-add": voterAddOne(); break;
      case "voter-bulk": voterBulkAdd(); break;
      case "voter-del": deleteVoter(el.getAttribute("data-id")); break;
      case "voter-num": fillVoterNumber(el.getAttribute("data-id"), el.getAttribute("data-name")); break;
      case "voter-edit": editVoterRow(el.getAttribute("data-id")); break;
      case "voter-save": saveVoterEdit(el.getAttribute("data-id")); break;
      case "voter-cancel": state.admin.editVoter = null; render(); break;
      case "texts-save": saveTexts(); break;
      case "texts-switch": {
        const on = el.getAttribute("aria-checked") === "true";
        el.setAttribute("aria-checked", on ? "false" : "true");
        el.classList.toggle("on", !on);
        break;
      }
      case "texts-reset": resetTexts(); break;
      case "poster-open": openPoster(el.getAttribute("data-kind"), el.getAttribute("data-id")); break;
      case "poster-add": addElectionPosters(); break;
      case "poster-del": deleteElectionPoster(el.getAttribute("data-id")); break;
      case "poster-up": movePoster(el.getAttribute("data-id"), -1); break;
      case "poster-down": movePoster(el.getAttribute("data-id"), 1); break;
      case "cand-poster": setCandidatePoster(el.getAttribute("data-id")); break;
      case "cand-poster-del": clearCandidatePoster(el.getAttribute("data-id")); break;
      case "voter-copy": copyRoster(); break;
      case "sample-reset": resetSamples(); break;
      case "votes-clear": clearVotes(); break;
      case "results-reload": el.textContent = "불러오는 중…"; refreshResults().then(render); break;
      case "export-csv": exportCSV(); break;
      case "export-copy": copyTSV(); break;
      case "notice-open": openNotice(); break;
      case "notice-close":
        state.view = "admin";
        state.admin.tab = "results";
        render();
        window.scrollTo(0, 0);
        break;
      case "notice-print": window.print(); break;
      case "reload": state.loading = true; render(); bootstrap(); break;
      default: break;
    }
  });

  /* 포스터 제목 입력칸: 입력을 마치면 저장 */
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!t || !t.getAttribute) return;
    const id = t.getAttribute("data-poster-title");
    if (id) savePosterTitle(id, t.value);
  });

  /* 다른 기기에서 바뀐 설정·후보·포스터를 보고 있는 화면에 반영 */
  function subscribePublic() {
    if (state.publicChannel) return;
    try {
      state.publicChannel = sb.channel("vote-public")
        .on("postgres_changes", { event: "*", schema: "public", table: "vote_settings" }, onDataChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "vote_candidates" }, onDataChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "vote_posters" }, onDataChange)
        .subscribe();
    } catch (e) { /* 실시간 미지원 시 화면을 다시 열면 반영됩니다 */ }
  }

  let dataTimer = null;
  function onDataChange() {
    clearTimeout(dataTimer);
    dataTimer = setTimeout(async () => {
      try {
        await loadSettings();
        await loadCandidates();
        await loadPosters();
      } catch (e) { return; }
      const ae = document.activeElement;
      const typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
      if (typing) return;
      if (state.view === "home") render();
      else if (state.view === "admin" && state.admin.tab === "posters") render();
    }, 400);
  }

  /* 화면으로 돌아오면 최신 포스터·설정을 다시 읽음 */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (state.view !== "home" || state.loading) return;
    Promise.all([
      loadSettings().catch(() => {}),
      loadCandidates().catch(() => {}),
      loadPosters()
    ]).then(() => { if (state.view === "home") render(); });
  });

  window.addEventListener("resize", () => {
    if (state.view === "notice") fitNotice();
  });

  document.addEventListener("keydown", (e) => {
    if (introEl) {
      if (e.key === "Escape") { e.preventDefault(); closeIntro(); return; }
      if (e.key === "Tab") {
        const ok = introEl.querySelector('[data-intro="ok"]');
        if (ok) { e.preventDefault(); ok.focus(); }
        return;
      }
    }
    if (lbEl) {
      if (e.key === "Escape") { e.preventDefault(); closeLightbox(); return; }
      if (lbItems.length > 1 && e.key === "ArrowLeft") {
        e.preventDefault(); lbIndex = (lbIndex - 1 + lbItems.length) % lbItems.length; paintLightbox(); return;
      }
      if (lbItems.length > 1 && e.key === "ArrowRight") {
        e.preventDefault(); lbIndex = (lbIndex + 1) % lbItems.length; paintLightbox(); return;
      }
    }
    if (e.key !== "Enter") return;
    if (e.target && e.target.id === "pin") { e.preventDefault(); adminLogin(); }
    else if (e.target && (e.target.id === "v-name" || e.target.id === "c-name")) {
      e.preventDefault();
      if (e.target.id === "v-name") stepNext(); else checkLookup();
    }
  });

  bootstrap();
})();
