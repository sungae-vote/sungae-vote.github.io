/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · core.js
   공통 상태/유틸/로그인(RBAC 세션 토큰)/모달/토스트/라우팅
   ========================================================= */
(function () {
  "use strict";

  var CP = (window.CP = window.CP || {});
  var CFG = window.COMPASSION_CONFIG || {};
  CP.CFG = CFG;

  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  CP.sb = sb;

  var TOKEN_KEY = "compassion_token_v2";
  var BIO_KEY = "compassion_bio_v2";
  var VIEW_KEY = "compassion_sheet_view_v2";
  var REF_KEY = "compassion_sheet_payref_v2";

  var GRADES = ["미취학", "초1", "초2", "초3", "초4", "초5", "초6", "중1", "중2", "중3", "고1", "고2", "고3", "기타"];
  var STATUSES = ["참여중", "중단", "졸업"];
  var ROLE_LABEL = { president: "회장", treasurer: "회계", staff: "담당 관리자" };
  var ROLE_DESC = {
    president: "전체 메뉴 조회·추가·수정·삭제·백업/복원·계정 관리",
    treasurer: "후원금 입력·수정·수납 관리 (아동 정보 편집·설정 변경 불가)",
    staff: "조회 전용 (승인된 정보만)"
  };
  var ST_LABEL = { paid: "납부 완료", unpaid: "미납", unknown: "미확인" };
  var ST_SHORT = { paid: "완료", unpaid: "미납", unknown: "미확인" };
  var ST_ICON = { paid: "●", unpaid: "▲", unknown: "○" };
  CP.GRADES = GRADES;
  CP.STATUSES = STATUSES;
  CP.ROLE_LABEL = ROLE_LABEL;
  CP.ROLE_DESC = ROLE_DESC;
  CP.ST_LABEL = ST_LABEL;
  CP.ST_SHORT = ST_SHORT;

  var S = {
    token: "",
    user: null,
    perms: {},
    settings: null,
    childrenBasic: [],
    childrenFull: null,
    records: [],
    months: [],
    payments: [],
    snapshots: [],
    users: [],
    page: "dashboard",
    dashYear: null,
    dashMonth: null,
    sheetYear: null,
    statsYear: null,
    archYear: null,
    pay: { year: null, month: null, building: "전체", status: "전체", q: "", onlyOpen: false },
    sheetView: "table",
    showPayRef: false,
    paySel: {},
    childFilter: { q: "", building: "전체", status: "전체" },
    archiveSearch: null,
    photos: {},
    modalOpen: false,
    lastSync: 0
  };
  CP.S = S;

  /* ---------- 기본 유틸 ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function won(n) { return Number(n || 0).toLocaleString("ko-KR") + "원"; }
  function num(n) { var v = Number(n); return isFinite(v) ? v : 0; }
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function uid() { return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function fmtDateTime(ts) {
    if (!ts) return "—";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    return d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  function timeNow() { var d = new Date(); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  function sortNums(a) { return a.slice().sort(function (x, y) { return x - y; }); }
  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var steps = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * p >= v) return steps[i] * p;
    return 10 * p;
  }
  function wonShort(v) {
    v = Number(v || 0);
    if (v === 0) return "0";
    if (v >= 10000) {
      var m = v / 10000;
      return (Math.round(m * 10) / 10) + "만";
    }
    return v.toLocaleString("ko-KR");
  }
  CP.$ = $; CP.esc = esc; CP.won = won; CP.num = num; CP.uid = uid; CP.fmtDateTime = fmtDateTime;
  CP.todayStr = todayStr; CP.wonShort = wonShort; CP.niceMax = niceMax; CP.pad2 = pad2;

  /* ---------- 데이터 계산 도우미 ---------- */
  function roleOf() { return S.user ? S.user.role : ""; }
  function canEditFunds() { return !!S.perms.edit_funds; }
  function buildingOrder(b) {
    var arr = (S.settings && S.settings.buildings) || [];
    var i = arr.indexOf(b);
    return i === -1 ? 99 : i;
  }
  function gradeKey(g) {
    var s = String(g == null ? "" : g).replace(/\s+/g, "");
    var map = { "1학년": "초1", "2학년": "초2", "3학년": "초3", "4학년": "초4", "5학년": "초5", "6학년": "초6" };
    if (map[s]) return map[s];
    if (/^[1-6]$/.test(s)) return "초" + s;
    if (/^[1-3]$/.test(s)) return "중" + s;
    return s;
  }
  function expectedFor(child, month) {
    var mv = child.monthly_amount;
    if (mv !== null && mv !== undefined && mv !== "" && isFinite(Number(mv))) return Number(mv);
    var rules = (S.settings && S.settings.grade_rules) || [];
    var gk = gradeKey(child.grade);
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (gradeKey(r.grade) === gk) {
        var fm = Number(r.from_month) || 10;
        return month >= fm ? num(r.amount) : num(r.before_amount);
      }
    }
    var goals = (S.settings && S.settings.monthly_goals) || [];
    return num(goals[month - 1]);
  }
  function recOf(y, m, b) {
    for (var i = 0; i < S.records.length; i++) {
      var r = S.records[i];
      if (r.year === y && r.month === m && r.building === b) return r;
    }
    return null;
  }
  function getRec(y, m, b) {
    return recOf(y, m, b) || { year: y, month: m, building: b, checked: false, amount: 0, paid_date: "", status: "unknown", memo: "" };
  }
  function monOf(y, m) {
    for (var i = 0; i < S.months.length; i++) if (S.months[i].year === y && S.months[i].month === m) return S.months[i];
    return { year: y, month: m, submitted_date: "", memo: "" };
  }
  function childBasic(id) {
    for (var i = 0; i < S.childrenBasic.length; i++) if (S.childrenBasic[i].id === id) return S.childrenBasic[i];
    return null;
  }
  function activeChildren() {
    return S.childrenBasic.filter(function (c) { return c.status === "참여중"; });
  }
  function mkPayItem(c, rec, month) {
    return {
      child: c, rec: rec || null,
      expected: rec ? num(rec.expected_amount) : expectedFor(c, month),
      paid: rec ? num(rec.paid_amount) : 0,
      status: rec ? rec.status : "unknown",
      paid_date: rec ? rec.paid_date : "",
      memo: rec ? rec.memo : ""
    };
  }
  function paymentListFor(y, m) {
    var map = {};
    S.payments.forEach(function (p) { if (p.year === y && p.month === m) map[p.child_id] = p; });
    var list = [];
    S.childrenBasic.forEach(function (c) {
      if (c.status === "참여중" || map[c.id]) list.push(mkPayItem(c, map[c.id], m));
    });
    list.sort(function (a, b) {
      var d = buildingOrder(a.child.building) - buildingOrder(b.child.building);
      if (d !== 0) return d;
      return String(a.child.name).localeCompare(String(b.child.name), "ko");
    });
    return list;
  }
  function monthStats(y, m) {
    var list = paymentListFor(y, m);
    var st = { goal: 0, actual: 0, paid: 0, unpaid: 0, unknown: 0, total: list.length, list: list };
    list.forEach(function (it) {
      st.goal += it.expected;
      if (it.status === "paid") { st.paid++; st.actual += it.paid; }
      else if (it.status === "unpaid") st.unpaid++;
      else st.unknown++;
    });
    st.rate = st.goal > 0 ? Math.round((st.actual / st.goal) * 100) : 0;
    return st;
  }
  function yearStats(y) {
    var months = [];
    var tot = { goal: 0, actual: 0, paid: 0, unpaid: 0, unknown: 0 };
    for (var m = 1; m <= 12; m++) {
      var ms = monthStats(y, m);
      months.push({ month: m, goal: ms.goal, actual: ms.actual, paid: ms.paid, unpaid: ms.unpaid, unknown: ms.unknown, rate: ms.rate });
      tot.goal += ms.goal; tot.actual += ms.actual; tot.paid += ms.paid; tot.unpaid += ms.unpaid; tot.unknown += ms.unknown;
    }
    tot.rate = tot.goal > 0 ? Math.round((tot.actual / tot.goal) * 100) : 0;
    return { months: months, total: tot };
  }
  function childYearStats(y) {
    // 아동별 연간 목표/납부 합계 (참여중 아동 + 해당 연도 납부 기록이 있는 아동)
    var byId = {};
    S.childrenBasic.forEach(function (c) { byId[c.id] = { child: c, goal: 0, paid: 0, paidMonths: 0, recordMonths: 0 }; });
    for (var m = 1; m <= 12; m++) {
      var list = paymentListFor(y, m);
      list.forEach(function (it) {
        var o = byId[it.child.id];
        if (!o) return;
        o.goal += it.expected;
        if (it.rec) o.recordMonths++;
        if (it.status === "paid") { o.paid += it.paid; o.paidMonths++; }
      });
    }
    var rows = Object.keys(byId).map(function (k) { return byId[k]; }).filter(function (o) {
      return o.child.status === "참여중" || o.recordMonths > 0;
    });
    rows.sort(function (a, b) {
      var d = buildingOrder(a.child.building) - buildingOrder(b.child.building);
      if (d !== 0) return d;
      return String(a.child.name).localeCompare(String(b.child.name), "ko");
    });
    return rows;
  }
  function buildingBreakdown(year) {
    var blds = ((S.settings && S.settings.buildings) || []).slice();
    var cs = childYearStats(year);
    var groups = {};
    blds.forEach(function (b) { groups[b] = { building: b, n: 0, goal: 0, paid: 0 }; });
    cs.forEach(function (o) {
      var key = blds.indexOf(o.child.building) !== -1 ? o.child.building : (o.child.building || "미지정");
      if (!groups[key]) groups[key] = { building: key, n: 0, goal: 0, paid: 0 };
      groups[key].n++; groups[key].goal += o.goal; groups[key].paid += o.paid;
    });
    return Object.keys(groups).map(function (k) {
      var g = groups[k];
      g.rate = g.goal > 0 ? Math.round(g.paid / g.goal * 100) : 0;
      return g;
    });
  }
  function paySumForBuilding(y, m, b) {
    var sum = 0, cnt = 0;
    paymentListFor(y, m).forEach(function (it) {
      if (it.child.building === b && it.status === "paid") { sum += it.paid; cnt++; }
    });
    return { sum: sum, cnt: cnt };
  }
  function goalSummaryText(goals) {
    goals = goals || [];
    // 같은 금액이 이어지는 구간을 묶어 표시: "1~8월 45,000원 · 9~12월 50,000원"
    var parts = [], start = 1;
    for (var m = 2; m <= 13; m++) {
      if (m === 13 || num(goals[m - 1]) !== num(goals[start - 1])) {
        var end = m - 1;
        parts.push((start === end ? start + "월" : start + "~" + end + "월") + " " + won(goals[start - 1]));
        start = m;
      }
    }
    return parts.join(" · ") || "—";
  }
  function statusBadge(status, small) {
    return '<span class="badge st-' + status + (small ? " sm" : "") + '">' + (small ? ST_SHORT[status] : ST_LABEL[status]) + "</span>";
  }
  CP.buildingOrder = buildingOrder;
  CP.gradeKey = gradeKey;
  CP.expectedFor = expectedFor;
  CP.recOf = recOf; CP.getRec = getRec; CP.monOf = monOf;
  CP.childBasic = childBasic; CP.activeChildren = activeChildren;
  CP.paymentListFor = paymentListFor; CP.monthStats = monthStats; CP.yearStats = yearStats;
  CP.childYearStats = childYearStats; CP.paySumForBuilding = paySumForBuilding; CP.buildingBreakdown = buildingBreakdown;
  CP.goalSummaryText = goalSummaryText; CP.statusBadge = statusBadge;
  CP.canEditFunds = canEditFunds; CP.roleOf = roleOf;

  /* ---------- 토스트·모달 ---------- */
  var toastTimer = null;
  function toast(msg, type) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = "toast" + (type ? " " + type : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, type === "err" ? 4200 : 2600);
  }
  function openModal(html, opts) {
    var root = $("modalRoot");
    root.innerHTML = '<div class="modal-backdrop" data-modal-close></div><div class="modal" role="dialog" aria-modal="true">' + html + "</div>";
    root.hidden = false;
    document.body.classList.add("modal-open");
    S.modalOpen = true;
    root.querySelectorAll("[data-modal-close]").forEach(function (el) {
      el.addEventListener("click", function (e) { e.preventDefault(); closeModal(); });
    });
    var m = root.querySelector(".modal");
    if (opts && opts.onMount) opts.onMount(m);
    return m;
  }
  function closeModal() {
    var root = $("modalRoot");
    root.hidden = true;
    root.innerHTML = "";
    document.body.classList.remove("modal-open");
    S.modalOpen = false;
  }
  function confirmModal(opts) {
    return new Promise(function (resolve) {
      var m = openModal(
        '<div class="modal-head"><h3>' + esc(opts.title || "확인") + '</h3><button type="button" class="modal-x" data-modal-close aria-label="닫기">✕</button></div>' +
        '<div class="modal-body"><div class="confirm-msg">' + opts.message + "</div></div>" +
        '<div class="modal-foot"><button type="button" class="btn ghost" data-x="cancel">취소</button>' +
        '<button type="button" class="btn ' + (opts.danger ? "danger" : "navy") + '" data-x="ok">' + esc(opts.okLabel || "확인") + "</button></div>"
      );
      m.querySelector('[data-x="cancel"]').addEventListener("click", function () { closeModal(); resolve(false); });
      m.querySelector('[data-x="ok"]').addEventListener("click", function () { closeModal(); resolve(true); });
    });
  }
  CP.toast = toast; CP.openModal = openModal; CP.closeModal = closeModal; CP.confirmModal = confirmModal;

  /* ---------- RPC 오류 처리 ---------- */
  function rawMsg(e) { return (e && (e.message || e.error_description)) || String(e || ""); }
  function errText(e) {
    var msg = rawMsg(e);
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "네트워크 연결을 확인해 주세요.";
    if (/FORBIDDEN/.test(msg)) return "권한이 없습니다. (서버에서 거부됨)";
    if (/UNAUTHENTICATED/.test(msg)) return "로그인이 만료되었습니다. 다시 로그인해 주세요.";
    if (/WRONG_PASSWORD/.test(msg)) return "현재 비밀번호가 맞지 않습니다.";
    if (/WEAK_PASSWORD/.test(msg)) return "비밀번호는 4자 이상 64자 이하로 입력해 주세요.";
    if (/DUPLICATE_USERNAME/.test(msg)) return "이미 사용 중인 아이디입니다.";
    if (/INVALID_USERNAME/.test(msg)) return "아이디는 영문 소문자·숫자·_ . - 로 3~30자여야 합니다.";
    if (/INVALID_ROLE/.test(msg)) return "역할 값이 올바르지 않습니다.";
    if (/DUPLICATE_BUILDING/.test(msg)) return "이미 있는 동 이름입니다.";
    if (/CONFLICT/.test(msg)) return "두 동 모두에 같은 달 기록이 있어 이름을 바꿀 수 없습니다.";
    if (/LAST_PRESIDENT/.test(msg)) return "회장 계정은 최소 1개가 활성 상태여야 합니다.";
    if (/CANNOT_DELETE_SELF/.test(msg)) return "본인 계정은 삭제할 수 없습니다.";
    if (/PHOTO_TOO_LARGE/.test(msg)) return "사진 용량이 너무 큽니다.";
    if (/INVALID_NAME/.test(msg)) return "아동 이름을 1~80자로 입력해 주세요.";
    if (/INVALID_AMOUNT/.test(msg)) return "금액이 올바르지 않습니다.";
    if (/INVALID_STATUS/.test(msg)) return "상태 값이 올바르지 않습니다.";
    if (/INVALID_FORMAT/.test(msg)) return "지원하지 않는 백업 파일 형식입니다.";
    if (/INVALID_VALUE/.test(msg)) return "입력값이 올바르지 않습니다.";
    if (/INVALID_KEY/.test(msg)) return "허용되지 않는 설정 항목입니다.";
    if (/DUPLICATE_YEAR/.test(msg)) return "이미 있는 연도입니다.";
    if (/NOT_FOUND/.test(msg)) return "대상을 찾을 수 없습니다. 새로고침 후 다시 시도해 주세요.";
    return msg || "오류가 발생했습니다.";
  }
  function rpc(fn, args) {
    return sb.rpc(fn, args).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }
  function handleRpcError(e, fallback) {
    var raw = rawMsg(e);
    if (/UNAUTHENTICATED/.test(raw)) { doLogout(true); return; }
    toast(errText(e) || fallback || "오류가 발생했습니다.", "err");
  }
  CP.rpc = rpc; CP.errText = errText; CP.handleRpcError = handleRpcError; CP.rawMsg = rawMsg;

  /* ---------- 로그인 / 로그아웃 / 세션 ---------- */
  function setLoginError(msg) {
    var el = $("loginErr");
    if (!el) return;
    if (msg) { el.textContent = msg; el.hidden = false; } else el.hidden = true;
  }
  function showLogin() {
    $("app").hidden = true;
    $("loginScreen").hidden = false;
    refreshBioLoginWrap();
    var u = $("loginUser");
    if (u && !u.value) u.value = "";
    var pass = $("loginPass");
    if (pass) pass.value = "";
  }
  function showApp() {
    $("loginScreen").hidden = true;
    $("app").hidden = false;
    updateSideUser();
    setPage(S.page || "dashboard");
  }
  function doLogout(silent) {
    var tok = S.token;
    S.token = "";
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
    S.user = null; S.perms = {}; S.settings = null;
    S.childrenBasic = []; S.childrenFull = null; S.records = []; S.months = []; S.payments = []; S.snapshots = []; S.users = [];
    S.photos = {}; S.paySel = {}; S.modalOpen = false; S.page = "dashboard";
    closeModal();
    if (tok) { try { sb.rpc("compassion_logout", { p_token: tok }); } catch (e) {} }
    showLogin();
    if (!silent) setLoginError("");
  }
  CP.doLogout = doLogout; CP.showLogin = showLogin; CP.showApp = showApp;

  function applyBootstrap(d) {
    S.user = d.user;
    S.perms = d.permissions || {};
    S.settings = d.settings || {};
    S.childrenBasic = d.children_basic || [];
    S.childrenFull = d.children_full || null;
    S.records = d.records || [];
    S.months = d.months || [];
    S.payments = d.payments || [];
    S.snapshots = d.snapshots || [];
    S.users = d.users || [];
    ensureSelections();
    S.lastSync = Date.now();
    var chip = $("syncChip");
    if (chip) chip.textContent = "동기화됨 · " + timeNow();
    updateSideUser();
  }
  function loadBootstrap() {
    return rpc("compassion_bootstrap", { p_token: S.token }).then(function (d) { applyBootstrap(d); return d; });
  }
  function ensureSelections() {
    var ys = sortNums((S.settings && S.settings.years) || []);
    if (!ys.length) ys = [2027];
    var defY = ys[ys.length - 1];
    var curM = (new Date()).getMonth() + 1;
    if (ys.indexOf(S.dashYear) === -1) S.dashYear = defY;
    if (!S.dashMonth) S.dashMonth = curM;
    if (ys.indexOf(S.sheetYear) === -1) S.sheetYear = defY;
    if (ys.indexOf(S.statsYear) === -1) S.statsYear = defY;
    if (ys.indexOf(S.archYear) === -1) S.archYear = defY;
    if (ys.indexOf(S.pay.year) === -1) S.pay.year = defY;
    if (!S.pay.month) S.pay.month = curM;
    if (S.pay.building !== "전체" && (S.settings.buildings || []).indexOf(S.pay.building) === -1) S.pay.building = "전체";
    if (S.childFilter.building !== "전체" && (S.settings.buildings || []).indexOf(S.childFilter.building) === -1) S.childFilter.building = "전체";
  }
  CP.applyBootstrap = applyBootstrap; CP.loadBootstrap = loadBootstrap; CP.ensureSelections = ensureSelections;

  function updateSideUser() {
    if (!S.user) return;
    var nm = S.user.display_name || S.user.username;
    $("sideAvatar").textContent = nm.slice(0, 1);
    $("sideUserName").textContent = nm;
    $("sideUserRole").textContent = ROLE_LABEL[S.user.role] + " · " + S.user.username;
  }

  function refreshData(silent) {
    if (!S.token) return Promise.resolve();
    var chip = $("syncChip");
    if (chip && !silent) chip.textContent = "새로고침 중…";
    return loadBootstrap().then(function () {
      renderPage();
      if (!silent) toast("최신 데이터로 새로고침했습니다.");
    }).catch(function (e) {
      var raw = rawMsg(e);
      if (/UNAUTHENTICATED/.test(raw)) { doLogout(true); return; }
      if (chip) chip.textContent = "동기화 실패";
      if (!silent) toast(errText(e), "err");
    });
  }
  CP.refreshData = refreshData;

  /* 저장 후 로컬 상태 갱신 + 화면 다시 그리기 (bootstrap 왕복 1회) */
  function reloadData() {
    return loadBootstrap();
  }
  CP.reloadData = reloadData;

  /* ---------- 로그인 화면 이벤트 ---------- */
  function setupLogin() {
    var form = $("loginForm");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var u = ($("loginUser").value || "").trim().toLowerCase();
      var p = $("loginPass").value || "";
      if (!u) { setLoginError("아이디를 입력해 주세요."); $("loginUser").focus(); return; }
      if (!p) { setLoginError("비밀번호 또는 PIN을 입력해 주세요."); $("loginPass").focus(); return; }
      var btn = $("btnLogin");
      btn.disabled = true; btn.textContent = "로그인 중…";
      setLoginError("");
      rpc("compassion_login", { p_username: u, p_password: p }).then(function (d) {
        if (!d || !d.ok) { setLoginError((d && d.error) || "아이디 또는 비밀번호가 맞지 않습니다."); return; }
        S.token = d.token;
        try { sessionStorage.setItem(TOKEN_KEY, S.token); } catch (err) {}
        return loadBootstrap().then(function () { showApp(); });
      }).catch(function (err) {
        setLoginError(errText(err));
      }).then(function () {
        btn.disabled = false; btn.textContent = "로그인";
      });
    });

    document.querySelectorAll(".quick-accounts button").forEach(function (b) {
      b.addEventListener("click", function () {
        $("loginUser").value = b.getAttribute("data-user");
        $("loginPass").focus();
        setLoginError("");
      });
    });

    $("btnBioLogin").addEventListener("click", bioLogin);
  }

  /* ---------- WebAuthn (이 기기 얼굴 인식) ---------- */
  function b64urlEncode(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(str) {
    str = String(str).replace(/-/g, "+").replace(/_/g, "/");
    while (str.length % 4) str += "=";
    var bin = atob(str), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function randBytes(n) { var a = new Uint8Array(n); (window.crypto || window.msCrypto).getRandomValues(a); return a; }
  function bioSupported() { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext); }
  function bioStored() {
    try { var raw = localStorage.getItem(BIO_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function refreshBioLoginWrap() {
    var wrap = $("bioLoginWrap");
    if (!wrap) return;
    var d = bioStored();
    wrap.hidden = !(d && d.id && d.token && bioSupported());
    var msg = $("bioLoginMsg");
    if (msg) msg.hidden = true;
  }
  function bioLogin() {
    var d = bioStored();
    var msgEl = $("bioLoginMsg");
    if (!d) return;
    if (!bioSupported()) { msgEl.textContent = "이 환경에서는 얼굴 인식을 쓸 수 없습니다."; msgEl.hidden = false; return; }
    navigator.credentials.get({
      publicKey: {
        challenge: randBytes(32),
        rpId: /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) ? undefined : location.hostname,
        allowCredentials: [{ type: "public-key", id: b64urlDecode(d.id) }],
        userVerification: "required",
        timeout: 60000
      }
    }).then(function (assertion) {
      if (!assertion) throw new Error("인증이 취소되었습니다.");
      S.token = d.token;
      return loadBootstrap().then(function () {
        try { sessionStorage.setItem(TOKEN_KEY, S.token); } catch (e) {}
        showApp();
      });
    }).catch(function (e) {
      var m = rawMsg(e);
      if (/UNAUTHENTICATED/.test(m)) {
        try { localStorage.removeItem(BIO_KEY); } catch (err) {}
        S.token = "";
        refreshBioLoginWrap();
        msgEl.textContent = "얼굴 인식 정보가 만료되었습니다. 아이디와 비밀번호로 다시 로그인해 주세요.";
      } else if (/NotAllowed|AbortError|인증이 취소/.test(m)) {
        msgEl.textContent = "얼굴 인증이 취소되었거나 이 기기에서 사용할 수 없습니다.";
      } else {
        msgEl.textContent = errText(e);
      }
      msgEl.hidden = false;
    });
  }
  function bioRegister() {
    if (!S.user) return Promise.resolve();
    if (!bioSupported()) {
      toast("이 환경에서는 얼굴 인식 등록을 쓸 수 없습니다. HTTPS 또는 localhost에서 열어 주세요.", "err");
      return Promise.resolve();
    }
    return navigator.credentials.create({
      publicKey: {
        challenge: randBytes(32),
        rp: { name: "성애원 컴패션 후원금 관리", id: /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) ? undefined : location.hostname },
        user: { id: randBytes(16), name: S.user.username, displayName: S.user.display_name || S.user.username },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
        timeout: 60000
      }
    }).then(function (cred) {
      if (!cred) throw new Error("등록이 취소되었습니다.");
      localStorage.setItem(BIO_KEY, JSON.stringify({
        id: b64urlEncode(cred.rawId), token: S.token,
        username: S.user.username, name: S.user.display_name || S.user.username, role: S.user.role
      }));
      toast("이 기기 얼굴 인식 등록을 마쳤습니다. 다음 로그인부터 사용할 수 있습니다.");
      if (CP.renderBioArea) CP.renderBioArea();
    }).catch(function (e) {
      var m = rawMsg(e);
      if (/NotAllowed|AbortError|등록이 취소/.test(m)) toast("얼굴 인식 등록이 취소되었거나 이 기기에서 지원되지 않습니다.", "err");
      else toast("얼굴 인식 등록 실패: " + errText(e), "err");
    });
  }
  function bioUnregister() {
    try { localStorage.removeItem(BIO_KEY); } catch (e) {}
    toast("이 기기의 얼굴 인식 등록을 해제했습니다.");
    if (CP.renderBioArea) CP.renderBioArea();
  }
  CP.bioRegister = bioRegister; CP.bioUnregister = bioUnregister; CP.bioStored = bioStored; CP.bioSupported = bioSupported;
  CP.refreshBioLoginWrap = refreshBioLoginWrap;

  /* ---------- 라우팅·사이드바 ---------- */
  var PAGE_TITLES = {
    dashboard: "대시보드", children: "아동 개인 정보 관리", sheet: "컴패션 후원금 확인표",
    payments: "후원금 수납 내역", stats: "월별 통계", archive: "연도별 자료 관리", settings: "관리자 설정"
  };
  function closeSidebar() {
    var sb2 = $("sidebar");
    if (sb2) sb2.classList.remove("open");
    var bd = $("sidebarBackdrop");
    if (bd) bd.hidden = true;
  }
  function openSidebar() {
    $("sidebar").classList.add("open");
    $("sidebarBackdrop").hidden = false;
  }
  function setPage(name) {
    if (!PAGE_TITLES[name]) name = "dashboard";
    S.page = name;
    document.querySelectorAll(".page").forEach(function (p) { p.hidden = p.id !== "page-" + name; });
    document.querySelectorAll(".side-nav [data-page], .qtabs [data-page]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-page") === name);
    });
    $("pageTitle").textContent = PAGE_TITLES[name];
    closeSidebar();
    renderPage();
    window.scrollTo(0, 0);
  }
  function renderPage() {
    if (!S.user) return;
    var map = {
      dashboard: CP.renderDashboard, children: CP.renderChildren, sheet: CP.renderSheet,
      payments: CP.renderPayments, stats: CP.renderStats, archive: CP.renderArchive, settings: CP.renderSettings
    };
    var fn = map[S.page];
    if (fn) {
      try { fn(); } catch (e) { console.error(e); toast("화면을 표시하는 중 오류: " + errText(e), "err"); }
    }
    if (CP.updatePrintArea) { try { CP.updatePrintArea(); } catch (e2) { console.error(e2); } }
  }
  CP.setPage = setPage; CP.renderPage = renderPage; CP.closeSidebar = closeSidebar; CP.openSidebar = openSidebar;

  function setupShell() {
    document.querySelectorAll(".side-nav [data-page]").forEach(function (b) {
      b.addEventListener("click", function () { setPage(b.getAttribute("data-page")); });
    });
    document.querySelectorAll(".qtabs [data-page]").forEach(function (b) {
      b.addEventListener("click", function () { setPage(b.getAttribute("data-page")); });
    });
    $("btnMore").addEventListener("click", openSidebar);
    $("btnMenu").addEventListener("click", openSidebar);
    $("sidebarBackdrop").addEventListener("click", closeSidebar);
    $("btnLogout").addEventListener("click", function () { doLogout(false); });
    $("btnLogoutTop").addEventListener("click", function () { doLogout(false); });
    $("btnRefresh").addEventListener("click", function () { refreshData(false); });
    // 로그인 화면 빠른 계정 Enter 처리
    $("loginUser").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("loginPass").focus(); } });
  }
  CP.setupLogin = setupLogin; CP.setupShell = setupShell;

  /* ---------- 공용 UI 조각 ---------- */
  function yearOptionsHtml(selected) {
    var ys = sortNums((S.settings && S.settings.years) || []);
    return ys.map(function (y) { return '<option value="' + y + '"' + (y === selected ? " selected" : "") + ">" + y + "년</option>"; }).join("");
  }
  function monthOptionsHtml(selected) {
    var h = "";
    for (var m = 1; m <= 12; m++) h += '<option value="' + m + '"' + (m === selected ? " selected" : "") + ">" + m + "월</option>";
    return h;
  }
  function buildingOptionsHtml(selected, withAll) {
    var arr = (S.settings && S.settings.buildings) || [];
    var h = withAll ? '<option value="전체"' + (selected === "전체" ? " selected" : "") + ">전체 동</option>" : "";
    arr.forEach(function (b) { h += '<option value="' + esc(b) + '"' + (selected === b ? " selected" : "") + ">" + esc(b) + "</option>"; });
    return h;
  }
  CP.yearOptionsHtml = yearOptionsHtml; CP.monthOptionsHtml = monthOptionsHtml; CP.buildingOptionsHtml = buildingOptionsHtml;

  /* 사진 불러오기 (권한 있는 역할만 서버가 허용) */
  function loadPhotoInto(el, childId, ver) {
    var key = childId;
    var cached = S.photos[key];
    if (cached && cached.ver === ver) { el.innerHTML = '<img src="' + cached.data + '" alt="아동 사진">'; return; }
    rpc("compassion_get_photo", { p_token: S.token, p_child_id: childId }).then(function (data) {
      if (!data) return;
      S.photos[key] = { ver: ver, data: data };
      el.innerHTML = '<img src="' + data + '" alt="아동 사진">';
    }).catch(function (e) {
      var raw = rawMsg(e);
      if (/UNAUTHENTICATED/.test(raw)) doLogout(true);
    });
  }
  CP.loadPhotoInto = loadPhotoInto;

  /* 사진 리사이즈 (600px 이하 JPEG data URL) */
  function resizeImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error("파일이 없습니다."));
      if (!/^image\//.test(file.type)) return reject(new Error("이미지 파일만 올릴 수 있습니다."));
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("파일을 읽지 못했습니다.")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("이미지를 열지 못했습니다.")); };
        img.onload = function () {
          var MAX = CFG.PHOTO_MAX || 600;
          var w = img.naturalWidth, h = img.naturalHeight;
          var scale = Math.min(1, MAX / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement("canvas");
          canvas.width = cw; canvas.height = ch;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          var data = canvas.toDataURL("image/jpeg", CFG.PHOTO_QUALITY || 0.78);
          resolve(data);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  CP.resizeImageFile = resizeImageFile;

  CP.renderBioArea = function () {
    var el = $("bioArea");
    if (!el) return;
    var d = bioStored();
    var on = !!(d && S.user && d.username === S.user.username);
    if (!bioSupported()) {
      el.innerHTML = '<p class="hint">이 기기(또는 현재 주소)에서는 얼굴 인식(WebAuthn)을 지원하지 않습니다. HTTPS 주소에서 사용할 수 있습니다.</p>';
      return;
    }
    el.innerHTML = '<div class="bio-row"><div><b>이 기기 얼굴 인식(WebAuthn)</b><p class="hint">' +
      (on ? "이 기기에서 얼굴 인식으로 빠르게 로그인할 수 있도록 등록되어 있습니다." : "이 기기를 등록하면 로그인 화면에서 비밀번호 대신 얼굴 인식으로 열 수 있습니다.") +
      '</p></div><button type="button" class="btn ' + (on ? "ghost" : "navy") + '" id="btnBioToggle">' + (on ? "등록 해제" : "이 기기 등록") + "</button></div>";
    $("btnBioToggle").addEventListener("click", function () {
      if (on) bioUnregister(); else bioRegister();
    });
  };

  /* ---------- 세션 복원 ---------- */
  function restoreSession() {
    var tok = "";
    try { tok = sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) {}
    if (!tok) { showLogin(); return; }
    S.token = tok;
    loadBootstrap().then(function () { showApp(); }).catch(function (e) {
      if (/UNAUTHENTICATED/.test(rawMsg(e))) {
        S.token = "";
        try { sessionStorage.removeItem(TOKEN_KEY); } catch (err) {}
        showLogin();
        setLoginError("로그인이 만료되었습니다. 다시 로그인해 주세요.");
      } else {
        showLogin();
        setLoginError(errText(e));
      }
    });
  }
  CP.restoreSession = restoreSession;
})();
