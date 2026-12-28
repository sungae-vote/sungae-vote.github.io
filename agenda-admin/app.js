/* =========================================================
   자치회 안건 관리 · app.js  (/agenda-admin/)
   - 관리자 전용: 접속 즉시 PIN(또는 기기별 얼굴 인식) 확인(agenda_admin_verify)
     후 목록·상태·메모·삭제·설정·회원 관리
   - 제출 화면은 별도 사이트(/agenda/)에서 동작하며 같은 DB 를 공유합니다.
   ========================================================= */
(function () {
  "use strict";

  var CFG = window.AGENDA_CONFIG || {};
  var STATUSES = CFG.STATUSES || ["접수", "검토중", "반영", "보류"];
  var REFRESH_MS = CFG.REFRESH_MS || 15000;
  var PIN_KEY = "agenda_admin_pin";

  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  function $(id) { return document.getElementById(id); }

  var state = {
    settings: {
      app_title: CFG.DEFAULT_APP_TITLE || "자치회 안건 제출",
      submit_label: CFG.DEFAULT_SUBMIT_LABEL || "제출하기",
      notice: "",
      deadline_date: "",
      deadline_enforce: false,
      sheets_connected: false,
      sheets_sheet_url: "",
      sheets_webhook_url: ""
    },
    view: "admin",
    admin: {
      pin: "",
      authed: false,
      items: [],
      filter: "전체",
      month: "전체",
      search: "",
      loading: false,
      timer: null,
      dirty: {},
      members: [],
      membersBusy: false
    },
    print: {
      month: "전체",
      pagePerMonth: false
    }
  };

  /* ───────────── 공통 유틸 ───────────── */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function pad(n, len) {
    var s = String(n);
    while (s.length < len) s = "0" + s;
    return s;
  }
  function fmtNo(n) { return pad(n, 4); }
  function fmtDate(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return "";
    try {
      return new Intl.DateTimeFormat("ko-KR", {
        year: "numeric", month: "numeric", day: "numeric",
        hour: "numeric", minute: "2-digit"
      }).format(d);
    } catch (e) {
      return d.toLocaleString();
    }
  }
  function fmtDateShort(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) return "";
    return pad(d.getMonth() + 1, 2) + "." + pad(d.getDate(), 2) + " " +
           pad(d.getHours(), 2) + ":" + pad(d.getMinutes(), 2);
  }
  function monthKeyOf(iso) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + pad(d.getMonth() + 1, 2);
  }
  function monthLabel(key) {
    if (!key || key === "전체") return "전체";
    var p = String(key).split("-");
    var y = parseInt(p[0], 10), m = parseInt(p[1], 10);
    if (isNaN(y) || isNaN(m)) return String(key);
    return y + "년 " + m + "월";
  }
  function isPinMismatch(err) {
    return !!(err && String(err.message || "").indexOf("PIN_MISMATCH") !== -1);
  }

  /* ───────────── 제출 기한(deadline) ───────────── */
  function parseIsoDate(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var p = String(s).split("-");
    var y = parseInt(p[0], 10), m = parseInt(p[1], 10), d = parseInt(p[2], 10);
    var dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  }
  function fmtDeadlineText(s) {
    var d = parseIsoDate(s);
    if (!d) return "상시 접수";
    var wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
    return (d.getMonth() + 1) + "월 " + d.getDate() + "일 (" + wd + ") 까지";
  }
  function updateDeadlinePreview() {
    var el = $("setDeadlinePreview");
    var inp = $("setDeadlineDate");
    if (el && inp) el.textContent = fmtDeadlineText(inp.value.trim());
  }

  /* ───────────── 구글 시트 연동 (Apps Script 웹 앱) ───────────── */
  var APPS_SCRIPT_CODE = "/**\n * 성애원 아동 자치회 「안건 제출」 앱 → 구글 시트 자동 기록\n * ------------------------------------------------------------\n * · 안건 제출 앱이 보낸 POST 요청만 받아 '안건제출' 탭에 새 행을 추가합니다.\n * · GET 요청으로는 아무 내용도 돌려주지 않습니다 (시트 내용은 절대 노출하지 않음).\n *\n * 사용법\n *  1) 시트(성애원 아동 자치회 안건 제출 내역)에서 확장 프로그램 → Apps Script\n *  2) 이 코드를 Code.gs 에 붙여 넣고 저장(Ctrl+S)\n *  3) 배포 → 새 배포 → 유형 선택: 웹 앱\n *     · 설명: 안건 제출 시트 기록\n *     · 실행: 나\n *     · 액세스 권한: 모든 사용자\n *  4) 배포 후 나오는 웹 앱 URL(https://script.google.com/macros/s/.../exec)을\n *     안건 제출 앱 → 관리자 → 설정 → 구글 시트 연동 에 붙여 넣고 저장\n */\n\nvar SHEET_ID = '1Nd53B1Jl4JVZYWZY1Q0Hyh2G_iiXF_rNxk8obxyCGYc';\nvar SHEET_NAME = '안건제출';\nvar HEADER = ['접수번호', '제출일시', '작성자', '안건 제목', '안건 내용', '건의사항', '상태', '관리자 메모'];\nvar TIMEZONE = 'Asia/Seoul';\n\nfunction doGet() {\n  return json_({ ok: true, service: 'agenda-sheets', message: 'POST only' });\n}\n\nfunction doPost(e) {\n  try {\n    var data = readPayload_(e);\n    var no = text_(data.no);\n    var author = text_(data.author);\n    var title = text_(data.title);\n    if (!no || !author || !title) {\n      return json_({ ok: false, error: 'MISSING_FIELDS' });\n    }\n\n    var ss = SpreadsheetApp.openById(SHEET_ID);\n    var sh = ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];\n    ensureHeader_(sh);\n\n    // 같은 접수번호가 이미 있으면 두 번 쓰지 않습니다.\n    if (findRowByNo_(sh, no) > 0) {\n      return json_({ ok: true, duplicate: true, no: no });\n    }\n\n    var row = [\n      no,\n      formatWhen_(data.createdAt),\n      author,\n      title,\n      text_(data.content),\n      text_(data.suggestion),\n      text_(data.status) || '접수',\n      text_(data.adminNote)\n    ];\n    sh.appendRow(row);\n    var r = sh.getLastRow();\n    sh.getRange(r, 1, 1, HEADER.length).setVerticalAlignment('top').setWrap(true);\n    return json_({ ok: true, no: no, row: r });\n  } catch (err) {\n    return json_({ ok: false, error: String(err) });\n  }\n}\n\nfunction readPayload_(e) {\n  if (e && e.postData && e.postData.contents) {\n    try { return JSON.parse(e.postData.contents); } catch (err) {}\n  }\n  return (e && e.parameter) ? e.parameter : {};\n}\n\nfunction text_(v) {\n  return v === null || v === undefined ? '' : String(v).trim();\n}\n\nfunction formatWhen_(iso) {\n  var d = iso ? new Date(iso) : new Date();\n  if (isNaN(d.getTime())) d = new Date();\n  return Utilities.formatDate(d, TIMEZONE, 'yyyy-MM-dd HH:mm');\n}\n\nfunction ensureHeader_(sh) {\n  if (sh.getLastRow() === 0) {\n    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);\n    return;\n  }\n  var first = sh.getRange(1, 1, 1, HEADER.length).getValues()[0];\n  var empty = true;\n  for (var i = 0; i < first.length; i++) {\n    if (String(first[i]).trim() !== '') { empty = false; break; }\n  }\n  if (empty) sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);\n}\n\nfunction findRowByNo_(sh, no) {\n  var last = sh.getLastRow();\n  if (last < 2) return 0;\n  var col = sh.getRange(2, 1, last - 1, 1).getValues();\n  for (var i = 0; i < col.length; i++) {\n    if (String(col[i][0]).trim() === no) return i + 2;\n  }\n  return 0;\n}\n\nfunction json_(obj) {\n  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);\n}\n";

  function renderSheetsStatus() {
    var badge = $("sheetsBadge");
    if (badge) {
      badge.textContent = state.settings.sheets_connected ? "연동됨" : "미연동";
      badge.className = "sheets-badge " + (state.settings.sheets_connected ? "on" : "off");
    }
    var link = $("sheetsOpenLink");
    if (link) {
      if (state.settings.sheets_sheet_url) { link.href = state.settings.sheets_sheet_url; link.hidden = false; }
      else { link.hidden = true; }
    }
    var tl = $("btnOpenSheet");
    if (tl) {
      if (state.settings.sheets_sheet_url) { tl.href = state.settings.sheets_sheet_url; tl.hidden = false; }
      else { tl.hidden = true; }
    }
  }

  function sheetStatusMsg(text, ok) {
    var el = $("sheetsMsg");
    if (!el) return;
    el.textContent = text || "";
    el.hidden = !text;
    el.className = "sheets-msg" + (ok === false ? " err" : (ok ? " ok" : ""));
  }

  function sendToSheets(url, payload) {
    if (!url) return;
    try {
      fetch(url, {
        method: "POST",
        mode: "no-cors",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(function () {});
    } catch (e) {}
  }

  function loadSheetsInfo() {
    if (!state.admin.authed || !state.admin.pin) return;
    sb.rpc("agenda_admin_sheets_info", { p_pin: state.admin.pin }).then(function (res) {
      if (res.error || !res.data) return;
      var d = res.data;
      state.settings.sheets_connected = !!d.sheets_connected;
      state.settings.sheets_webhook_url = d.sheets_webhook_url || "";
      if (d.sheets_sheet_url) state.settings.sheets_sheet_url = d.sheets_sheet_url;
      if ($("setSheetsUrl") && !$("setSheetsUrl").value) $("setSheetsUrl").value = state.settings.sheets_webhook_url || "";
      renderSheetsStatus();
    }).catch(function () {});
  }

  function saveSheetsUrlValue(url, okMsg) {
    var btn = $("btnSaveSheetsUrl");
    btn.disabled = true;
    sb.rpc("agenda_admin_save_sheets_url", { p_pin: state.admin.pin, p_webhook_url: url }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        sheetStatusMsg(errText(res.error, "저장하지 못했습니다."), false);
        return;
      }
      var d = res.data || {};
      state.settings.sheets_connected = !!d.sheets_connected;
      state.settings.sheets_webhook_url = d.sheets_webhook_url || "";
      renderSheetsStatus();
      var msg = state.settings.sheets_connected ? "구글 시트 연동을 저장했습니다." : "구글 시트 연동을 해제했습니다.";
      sheetStatusMsg(msg, true);
      toast(msg);
    }).catch(function () {
      btn.disabled = false;
      sheetStatusMsg("저장하지 못했습니다. 인터넷 연결을 확인해 주세요.", false);
    });
  }

  function saveSheetsUrl() {
    var url = $("setSheetsUrl").value.trim();
    sheetStatusMsg("");
    if (url && url.indexOf("https://script.google.com/macros/s/") !== 0) {
      sheetStatusMsg("https://script.google.com/macros/s/.../exec 형식의 웹 앱 URL을 입력해 주세요.", false);
      $("setSheetsUrl").focus();
      return;
    }
    saveSheetsUrlValue(url);
  }

  function clearSheetsUrl() {
    $("setSheetsUrl").value = "";
    sheetStatusMsg("");
    saveSheetsUrlValue("");
  }

  function copyAppsScriptCode() {
    var done = function () {
      sheetStatusMsg("Apps Script 코드를 복사했습니다. 시트 → 확장 프로그램 → Apps Script에 붙여 넣고 웹 앱으로 배포하세요.", true);
      toast("Apps Script 코드를 복사했습니다.");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(APPS_SCRIPT_CODE).then(done).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    function fallbackCopy() {
      try {
        var ta = document.createElement("textarea");
        ta.value = APPS_SCRIPT_CODE;
        ta.setAttribute("readonly", "readonly");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) done();
        else sheetStatusMsg("복사하지 못했습니다. 코드 파일(google-apps-script/Code.gs)을 사용해 주세요.", false);
      } catch (e) {
        sheetStatusMsg("복사하지 못했습니다. 코드 파일(google-apps-script/Code.gs)을 사용해 주세요.", false);
      }
    }
  }

  function testSheetRow() {
    var url = $("setSheetsUrl").value.trim() || state.settings.sheets_webhook_url || "";
    sheetStatusMsg("");
    if (!url) {
      sheetStatusMsg("먼저 웹 앱 URL을 입력하고 「연동 저장」을 눌러 주세요.", false);
      return;
    }
    var d = new Date();
    var stamp = d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2) + "-" +
                pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + pad(d.getSeconds(), 2);
    var btn = $("btnTestSheet");
    btn.disabled = true;
    sendToSheets(url, {
      no: "TEST-" + stamp,
      createdAt: d.toISOString(),
      author: "테스트",
      title: "[테스트] 시트 연동 확인",
      content: "테스트 행입니다. 시트 연동이 되면 이 행을 지우면 됩니다.",
      suggestion: "",
      status: "테스트",
      adminNote: "테스트 행"
    });
    setTimeout(function () { btn.disabled = false; }, 800);
    sheetStatusMsg("테스트 행을 보냈습니다. 시트(안건제출 탭)에 새 행이 생겼는지 확인해 주세요.", true);
  }

  function errText(err, fallback) {
    var m = err && err.message ? String(err.message) : "";
    if (!m) return fallback || "문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.";
    if (isPinMismatch(err)) return "PIN이 맞지 않습니다.";
    if (m === "NOT_FOUND") return "이미 삭제된 안건입니다.";
    if (m === "Failed to fetch" || m.indexOf("fetch") !== -1) return "인터넷 연결을 확인해 주세요.";
    return m;
  }

  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $("toast");
    el.textContent = msg;
    el.className = "toast show" + (isErr ? " err" : "");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = "toast"; }, 2600);
  }

  /* ───────────── 화면 전환 (PIN 게이트 ↔ 대시보드) ───────────── */
  function showGate(msg) {
    state.admin.authed = false;
    stopAutoRefresh();
    $("adminDash").hidden = true;
    $("adminGate").hidden = false;
    $("pinErr").hidden = !msg;
    if (msg) $("pinErr").textContent = msg;
    $("pinInput").value = "";
    $("pinInput").classList.remove("invalid");
    refreshGateBio();
    window.scrollTo(0, 0);
    setTimeout(function () { try { $("pinInput").focus(); } catch (e) {} }, 60);
  }
  function showDash() {
    state.admin.authed = true;
    $("adminGate").hidden = true;
    $("adminDash").hidden = false;
    window.scrollTo(0, 0);
    startAutoRefresh();
    refreshPushState();
  }
  function adminLock(msg) {
    try { sessionStorage.removeItem(PIN_KEY); } catch (e) {}
    state.admin.pin = "";
    var pushChip = $("btnPushChip");
    if (pushChip) pushChip.hidden = true;
    state.admin.items = [];
    state.admin.dirty = {};
    state.admin.members = [];
    if (!$("membersModal").hidden) closeModal("membersModal");
    $("adminList").innerHTML = "";
    showGate(msg || "");
  }

  /* ───────────── 설정(앱 제목·버튼 문구·안내·제출 기한) ───────────── */
  function applySettings(s) {
    if (s && typeof s === "object") {
      if ("app_title" in s) state.settings.app_title = s.app_title || CFG.DEFAULT_APP_TITLE || "자치회 안건 제출";
      if ("submit_label" in s) state.settings.submit_label = s.submit_label || CFG.DEFAULT_SUBMIT_LABEL || "제출하기";
      if ("notice" in s) state.settings.notice = s.notice || "";
      if ("deadline_date" in s) state.settings.deadline_date = typeof s.deadline_date === "string" ? s.deadline_date : "";
      if ("deadline_enforce" in s) state.settings.deadline_enforce = !!s.deadline_enforce;
      if ("sheets_connected" in s) state.settings.sheets_connected = !!s.sheets_connected;
      if ("sheets_sheet_url" in s) state.settings.sheets_sheet_url = typeof s.sheets_sheet_url === "string" ? s.sheets_sheet_url : "";
    }
    renderSheetsStatus();
  }
  function loadSettings() {
    return sb.rpc("agenda_public_settings").then(function (res) {
      if (!res.error && res.data) applySettings(res.data);
      return res;
    }).catch(function () {});
  }

  /* ───────────── 관리자: PIN ───────────── */
  function tryEnterAdmin(pin, silent) {
    pin = String(pin || "").trim();
    if (!/^[0-9]{4,8}$/.test(pin)) {
      if (!silent) {
        $("pinErr").textContent = "숫자 4~8자 PIN을 입력해 주세요.";
        $("pinErr").hidden = false;
        $("pinInput").classList.add("invalid");
      } else {
        state.admin.pin = "";
        showGate();
      }
      return;
    }
    sb.rpc("agenda_admin_verify", { p_pin: pin }).then(function (res) {
      if (!res.error && res.data === true) {
        state.admin.pin = pin;
        try { sessionStorage.setItem(PIN_KEY, pin); } catch (e) {}
        showDash();
        loadList(true);
      } else if (!silent) {
        $("pinErr").textContent = "PIN이 맞지 않습니다.";
        $("pinErr").hidden = false;
        $("pinInput").classList.add("invalid");
        var card = $("adminGate");
        card.classList.remove("shake");
        void card.offsetWidth;
        card.classList.add("shake");
        $("pinInput").select();
      } else {
        state.admin.pin = "";
        showGate();
      }
    }).catch(function () {
      if (!silent) {
        $("pinErr").textContent = "확인하지 못했습니다. 인터넷 연결을 확인해 주세요.";
        $("pinErr").hidden = false;
      }
    });
  }

  /* ───────────── 관리자: 얼굴 인식(WebAuthn 생체인증) · 이 기기 전용 ───────────── */
  var BIO_KEY = "agenda_bio_v1";
  var BIO_ERR_DEFAULT = "얼굴 인식에 실패했습니다. PIN으로 입력해 주세요.";

  function bioSupported() {
    return !!(window.PublicKeyCredential && navigator.credentials &&
      typeof navigator.credentials.create === "function" &&
      typeof navigator.credentials.get === "function");
  }
  function bioPlatformCheck() {
    if (!bioSupported() || !window.isSecureContext) return Promise.resolve(false);
    try {
      if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") {
        return Promise.resolve(false);
      }
      return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then(function (v) { return !!v; })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  function b64urlEncode(buf) {
    var bytes = new Uint8Array(buf), s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(str) {
    var s = String(str).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function randomBytes(n) {
    var a = new Uint8Array(n);
    var c = window.crypto || window.msCrypto;
    if (c && c.getRandomValues) c.getRandomValues(a);
    else for (var i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
    return a;
  }
  function loadBio() {
    try {
      var raw = localStorage.getItem(BIO_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.id || !o.pin) return null;
      return o;
    } catch (e) { return null; }
  }
  function saveBio(o) {
    try { localStorage.setItem(BIO_KEY, JSON.stringify(o)); return true; } catch (e) { return false; }
  }
  function clearBio() { try { localStorage.removeItem(BIO_KEY); } catch (e) {} }

  function bioErrText(err) {
    var n = err && err.name ? String(err.name) : "";
    if (n === "NotAllowedError" || n === "AbortError") return "얼굴 인식이 취소되었거나 일치하지 않습니다. PIN으로 입력해 주세요.";
    if (n === "NotSupportedError") return "이 기기에서는 얼굴 인식을 사용할 수 없습니다. PIN으로 입력해 주세요.";
    if (n === "SecurityError") return "얼굴 인식은 보안 연결(HTTPS)에서만 사용할 수 있습니다.";
    if (n === "InvalidStateError") return "이 기기에 이미 등록된 인증 정보가 있습니다. 해제 후 다시 등록해 주세요.";
    if (n === "ConstraintError") return "이 기기에 화면 잠금(생체인증)이 설정되어 있어야 등록할 수 있습니다.";
    if (n === "StorageError") return "이 브라우저에 인증 정보를 저장하지 못했습니다.";
    return BIO_ERR_DEFAULT;
  }

  function setBioMsg(text, ok) {
    var m = $("bioMsg");
    if (!m) return;
    if (!text) { m.hidden = true; m.textContent = ""; m.className = "bio-msg"; return; }
    m.textContent = text;
    m.className = "bio-msg" + (ok ? " ok" : "");
    m.hidden = false;
  }

  function refreshBioSettings() {
    var desc = $("bioDesc"), reg = $("btnBioRegister"), rem = $("btnBioRemove");
    if (!desc) return;
    var bio = loadBio();
    if (bio) {
      desc.textContent = "이 기기에 얼굴 인식이 등록되어 있습니다. 관리자 화면에서 PIN 대신 얼굴 인식으로 열 수 있습니다.";
      reg.hidden = true;
      rem.hidden = false;
      return;
    }
    rem.hidden = true;
    bioPlatformCheck().then(function (ok) {
      if (loadBio()) return;
      if (ok) {
        desc.textContent = "이 기기에서 관리자 화면을 열 때 PIN 대신 얼굴 인식(Face ID / Touch ID / Windows Hello)으로 잠금을 풀 수 있습니다.";
        reg.hidden = false;
      } else {
        desc.textContent = "이 브라우저·기기에서는 얼굴 인식(생체인증)을 지원하지 않습니다. PIN으로 계속 사용해 주세요.";
        reg.hidden = true;
      }
    });
  }

  function registerBio() {
    var pin = state.admin.pin;
    if (!pin) { setBioMsg("먼저 PIN으로 관리자 화면에 들어와 주세요."); return; }
    if (!bioSupported() || !window.isSecureContext) {
      setBioMsg("이 브라우저·기기에서는 얼굴 인식을 지원하지 않습니다.");
      return;
    }
    var btn = $("btnBioRegister");
    var label = btn.textContent;
    setBioMsg("");
    btn.disabled = true;
    btn.textContent = "얼굴 인식 등록 중...";
    // iOS Safari 호환을 위해 credential 생성은 클릭(사용자 제스처) 안에서 즉시 호출
    navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: "자치회 안건 제출", id: location.hostname },
        user: { id: randomBytes(16), name: "agenda-admin", displayName: "자치회 관리자" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
        timeout: 60000,
        attestation: "none"
      }
    }).then(function (cred) {
      if (!cred || !cred.rawId) throw { name: "NotAllowedError" };
      var ok = saveBio({ id: b64urlEncode(cred.rawId), pin: pin, addedAt: new Date().toISOString() });
      if (!ok) throw { name: "StorageError" };
      refreshBioSettings();
      setBioMsg("이 기기에 얼굴 인식을 등록했습니다.", true);
      toast("얼굴 인식을 등록했습니다.");
    }).catch(function (err) {
      setBioMsg(bioErrText(err));
    }).then(function () {
      btn.disabled = false;
      btn.textContent = label;
      refreshGateBio();
    });
  }

  function removeBio() {
    clearBio();
    refreshBioSettings();
    setBioMsg("이 기기에서 얼굴 인식을 해제했습니다.", true);
    toast("이 기기에서 얼굴 인식을 해제했습니다.");
    refreshGateBio();
  }

  function refreshGateBio() {
    var bio = loadBio();
    var wrap = $("bioLoginWrap"), sub = $("gateSub"), msg = $("bioGateMsg");
    if (!wrap) return;
    if (msg) { msg.hidden = true; msg.textContent = ""; }
    if (bio && bioSupported()) {
      wrap.hidden = false;
      if (sub) sub.textContent = "얼굴 인식으로 열거나 관리자 PIN을 입력해 주세요.";
    } else {
      wrap.hidden = true;
      if (sub) sub.textContent = "관리자 PIN을 입력해 주세요.";
    }
    var btn = $("btnBioLogin");
    if (btn) { btn.disabled = false; $("btnBioLoginTxt").textContent = "얼굴 인식(Face ID)으로 열기"; }
  }

  function bioGateErr(text) {
    var m = $("bioGateMsg");
    if (!m) return;
    if (!text) { m.hidden = true; m.textContent = ""; return; }
    m.textContent = text;
    m.hidden = false;
  }

  function loginWithBio() {
    var bio = loadBio();
    if (!bio) { refreshGateBio(); return; }
    if (!bioSupported()) { bioGateErr("이 브라우저에서는 얼굴 인식을 사용할 수 없습니다. PIN으로 입력해 주세요."); return; }
    var btn = $("btnBioLogin"), txt = $("btnBioLoginTxt"), old = txt.textContent;
    bioGateErr("");
    btn.disabled = true;
    txt.textContent = "얼굴 확인 중...";
    function done() { btn.disabled = false; txt.textContent = old; }
    // 사용자 제스처 안에서 즉시 호출
    navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        rpId: location.hostname,
        allowCredentials: [{ type: "public-key", id: b64urlDecode(bio.id) }],
        userVerification: "required",
        timeout: 60000
      }
    }).then(function (cred) {
      if (!cred) throw { name: "NotAllowedError" };
      txt.textContent = "PIN 확인 중...";
      return sb.rpc("agenda_admin_verify", { p_pin: bio.pin }).then(
        function (res) { return { ok: !res.error && res.data === true }; },
        function () { return { net: true }; }
      );
    }).then(function (r) {
      if (r && r.net) { bioGateErr("확인하지 못했습니다. 인터넷 연결을 확인해 주세요."); return; }
      if (r && r.ok) {
        state.admin.pin = bio.pin;
        try { sessionStorage.setItem(PIN_KEY, bio.pin); } catch (e) {}
        showDash();
        loadList(true);
        return;
      }
      // 다른 기기에서 PIN이 바뀐 경우 → 저장된 얼굴 인식 정보 자동 해제
      clearBio();
      showGate("PIN이 변경되어 얼굴 인식을 다시 등록해 주세요.");
    }).catch(function (err) {
      bioGateErr(bioErrText(err));
    }).then(done);
  }

  /* ───────────── Web Push (새 안건 알림) ───────────── */
  var pushBusy = false;

  function pushSupported() {
    return ("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window);
  }
  function isIOSDevice() {
    var ua = navigator.userAgent || "";
    if (/iP(hone|ad|od)/.test(ua)) return true;
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }
  function isStandalonePWA() {
    try {
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    } catch (e) {}
    return navigator.standalone === true;
  }
  function pushNeedsHomeScreen() {
    // 아이폰 Safari 탭에서 연 경우 — 홈 화면에 추가한 앱(standalone)에서만 Web Push 가능
    return isIOSDevice() && !isStandalonePWA();
  }
  function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function pushMsg(text, kind) {
    var el = $("pushMsg");
    if (!el) return;
    el.textContent = text || "";
    el.className = "push-msg" + (kind ? " " + kind : "");
    el.hidden = !text;
  }
  function setPushBadge(stateKey) {
    var badge = $("pushStateBadge");
    if (!badge) return;
    if (stateKey === "on") { badge.textContent = "켜짐"; badge.className = "push-badge on"; }
    else if (stateKey === "need_home") { badge.textContent = "홈 화면 추가 필요"; badge.className = "push-badge need"; }
    else { badge.textContent = "꺼짐"; badge.className = "push-badge off"; }
  }
  function getPushSubscription() {
    if (!pushSupported()) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration().then(function (reg) {
      return reg ? reg.pushManager.getSubscription() : null;
    }).catch(function () { return null; });
  }
  function refreshPushUI(sub) {
    var supported = pushSupported();
    var needHome = pushNeedsHomeScreen();
    var on = !!sub;
    var iosNote = $("pushIosNote");
    if (iosNote) iosNote.hidden = !needHome;
    setPushBadge(needHome ? "need_home" : (on ? "on" : "off"));
    var btnOn = $("btnPushOn");
    if (btnOn) {
      btnOn.hidden = on || needHome;
      btnOn.disabled = !supported || pushBusy;
    }
    var btnOff = $("btnPushOff");
    if (btnOff) {
      btnOff.hidden = !on;
      btnOff.disabled = pushBusy;
    }
    var btnTest = $("btnPushTest");
    if (btnTest) btnTest.disabled = pushBusy || !state.admin.authed;
    // 대시보드 상단 안내 칩: 이 기기 알림이 꺼져 있을 때만
    var chip = $("btnPushChip");
    if (chip) chip.hidden = on || !state.admin.authed;
    refreshPushCount();
  }
  function refreshPushState() {
    getPushSubscription().then(function (sub) { refreshPushUI(sub); });
  }
  function refreshPushCount() {
    var el = $("pushCount");
    if (!el || !state.admin.authed || !state.admin.pin) return;
    sb.rpc("agenda_admin_push_count", { p_pin: state.admin.pin }).then(function (res) {
      if (res.error) {
        if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        return;
      }
      el.textContent = "등록된 기기 " + (res.data == null ? 0 : res.data) + "대";
    }).catch(function () {});
  }
  function enablePush() {
    if (pushBusy) return;
    if (pushNeedsHomeScreen()) {
      pushMsg("아이폰에서는 공유 → 홈 화면에 추가 후 연 앱에서 알림을 켤 수 있어요.", "err");
      return;
    }
    if (!pushSupported()) {
      pushMsg("이 브라우저에서는 알림을 켤 수 없습니다.", "err");
      return;
    }
    if (!CFG.VAPID_PUBLIC_KEY || !CFG.PUSH_URL) {
      pushMsg("알림 설정이 준비되지 않았습니다.", "err");
      return;
    }
    pushBusy = true;
    pushMsg("알림을 켜는 중...");
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") {
        pushMsg("알림 권한이 거부되었습니다. 아이폰 설정 → 알림에서 이 앱을 허용해 주세요.", "err");
        return;
      }
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.getSubscription().then(function (existing) {
          return existing || reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(CFG.VAPID_PUBLIC_KEY)
          });
        }).then(function (sub) {
          var json = sub.toJSON ? sub.toJSON() : {};
          var keys = (json && json.keys) || {};
          return sb.rpc("agenda_admin_save_push_sub", {
            p_pin: state.admin.pin,
            p_endpoint: sub.endpoint,
            p_p256dh: keys.p256dh || "",
            p_auth: keys.auth || "",
            p_user_agent: (navigator.userAgent || "").slice(0, 300)
          }).then(function (res) {
            if (res.error) {
              if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
              pushMsg(errText(res.error, "알림을 저장하지 못했습니다."), "err");
              return;
            }
            var count = (res.data && typeof res.data.count === "number") ? res.data.count : null;
            if (count !== null && $("pushCount")) $("pushCount").textContent = "등록된 기기 " + count + "대";
            pushMsg("이 기기의 알림을 켰습니다.", "ok");
            refreshPushUI(sub);
          });
        });
      });
    }).catch(function (err) {
      var n = err && err.name ? err.name : "";
      var msg = "알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
      if (n === "NotAllowedError") msg = "알림 권한이 거부되었습니다. 아이폰 설정 → 알림에서 이 앱을 허용해 주세요.";
      pushMsg(msg, "err");
    }).then(function () {
      pushBusy = false;
      refreshPushState();
    });
  }
  function disablePush() {
    if (pushBusy) return;
    pushBusy = true;
    pushMsg("알림을 끄는 중...");
    getPushSubscription().then(function (sub) {
      if (!sub) {
        pushMsg("이 기기는 알림이 꺼져 있습니다.");
        return;
      }
      return sb.rpc("agenda_admin_delete_push_sub", {
        p_pin: state.admin.pin, p_endpoint: sub.endpoint
      }).then(function (res) {
        if (res.error) {
          if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
          pushMsg(errText(res.error, "알림을 끄지 못했습니다."), "err");
          return;
        }
        return sub.unsubscribe().catch(function () {}).then(function () {
          if (res.data && typeof res.data.count === "number" && $("pushCount")) {
            $("pushCount").textContent = "등록된 기기 " + res.data.count + "대";
          }
          pushMsg("이 기기의 알림을 껐습니다.", "ok");
        });
      });
    }).catch(function () {
      pushMsg("알림을 끄지 못했습니다. 인터넷 연결을 확인해 주세요.", "err");
    }).then(function () {
      pushBusy = false;
      refreshPushState();
    });
  }
  function sendTestPush() {
    if (pushBusy || !state.admin.pin) return;
    if (!CFG.PUSH_URL) { pushMsg("알림 설정이 준비되지 않았습니다.", "err"); return; }
    pushBusy = true;
    pushMsg("테스트 알림을 보내는 중...");
    fetch(CFG.PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test", pin: state.admin.pin })
    }).then(function (resp) {
      return resp.json().catch(function () { return {}; }).then(function (data) {
        if (resp.status === 401) {
          closeModal("settingsModal");
          adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요.");
          return;
        }
        if (!resp.ok || !data.ok) {
          pushMsg("테스트 알림을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.", "err");
          return;
        }
        var total = typeof data.total === "number" ? data.total : 0;
        var sent = typeof data.sent === "number" ? data.sent : 0;
        if (total === 0) pushMsg("등록된 기기가 없습니다. 먼저 알림을 켜 주세요.", "err");
        else if (sent > 0) pushMsg("테스트 알림을 보냈습니다. (" + sent + "/" + total + "대)", "ok");
        else pushMsg("테스트 알림을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.", "err");
        if ($("pushCount")) $("pushCount").textContent = "등록된 기기 " + Math.max(total - (data.removed || 0), 0) + "대";
      });
    }).catch(function () {
      pushMsg("테스트 알림을 보내지 못했습니다. 인터넷 연결을 확인해 주세요.", "err");
    }).then(function () {
      pushBusy = false;
      refreshPushState();
    });
  }

  /* ───────────── 관리자: 목록 ───────────── */
  function loadList(silent) {
    var ad = state.admin;
    if (!ad.authed || ad.loading) return;
    ad.loading = true;
    sb.rpc("agenda_admin_list", { p_pin: ad.pin }).then(function (res) {
      ad.loading = false;
      if (res.error) {
        if (isPinMismatch(res.error)) { adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        if (!silent) toast(errText(res.error, "목록을 불러오지 못했습니다."), true);
        return;
      }
      ad.items = Array.isArray(res.data) ? res.data : [];
      // 삭제된 항목 dirty 정리
      var ids = {};
      ad.items.forEach(function (it) { ids[it.id] = true; });
      Object.keys(ad.dirty).forEach(function (id) { if (!ids[id]) delete ad.dirty[id]; });
      renderAdmin();
    }).catch(function () {
      ad.loading = false;
      if (!silent) toast("목록을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.", true);
    });
  }

  function counts() {
    var base = state.admin.items.filter(function (it) {
      return state.admin.month === "전체" || monthKeyOf(it.created_at) === state.admin.month;
    });
    var c = { "전체": base.length };
    STATUSES.forEach(function (s) { c[s] = 0; });
    base.forEach(function (it) { if (c[it.status] != null) c[it.status]++; });
    return c;
  }

  function monthCounts() {
    var map = {};
    state.admin.items.forEach(function (it) {
      var k = monthKeyOf(it.created_at);
      if (!k) return;
      map[k] = (map[k] || 0) + 1;
    });
    return Object.keys(map).sort().reverse().map(function (k) {
      return { key: k, count: map[k] };
    });
  }

  function renderMonthBar() {
    var mc = monthCounts();
    var cur = state.admin.month;
    if (cur !== "전체" && !mc.some(function (m) { return m.key === cur; })) {
      state.admin.month = cur = "전체";
    }
    var html = '<button type="button" class="month-chip' + (cur === "전체" ? " active" : "") +
      '" data-month="전체" role="tab" aria-selected="' + (cur === "전체") + '">전체' +
      ' <span class="mc-count">' + state.admin.items.length + '</span></button>';
    html += mc.map(function (m) {
      var on = cur === m.key;
      return '<button type="button" class="month-chip' + (on ? " active" : "") +
        '" data-month="' + esc(m.key) + '" role="tab" aria-selected="' + on + '">' +
        esc(monthLabel(m.key)) + ' <span class="mc-count">' + m.count + '</span></button>';
    }).join("");
    $("monthBar").innerHTML = html;
    var pm = $("btnPrintMonth");
    pm.disabled = cur === "전체";
    pm.title = cur === "전체" ? "월을 선택하면 그 달 안건만 인쇄합니다." : monthLabel(cur) + " 안건 인쇄";
  }

  function renderStats() {
    var c = counts();
    var cls = { "접수": "st-received", "검토중": "st-review", "반영": "st-done", "보류": "st-hold" };
    var html = ["전체"].concat(STATUSES).map(function (s) {
      return '<button type="button" class="stat ' + (cls[s] || "") + (state.admin.filter === s ? " active" : "") +
        '" data-filter="' + esc(s) + '" role="tab" aria-selected="' + (state.admin.filter === s) + '">' +
        '<span class="stat-n">' + (c[s] || 0) + '</span><span class="stat-l">' + esc(s) + "</span></button>";
    }).join("");
    $("stats").innerHTML = html;
  }

  function matchStatusSearch(it, q) {
    if (state.admin.filter !== "전체" && it.status !== state.admin.filter) return false;
    if (!q) return true;
    var hay = ((it.author || "") + " " + (it.title || "") + " " + (it.content || "") + " " +
               (it.suggestion || "")).toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  // month: "전체"(모든 월) 또는 "YYYY-MM" — 상태 필터·검색어와 함께 적용
  function itemsForMonth(month) {
    var q = state.admin.search.trim().toLowerCase();
    var key = month || "전체";
    return state.admin.items.filter(function (it) {
      if (key !== "전체" && monthKeyOf(it.created_at) !== key) return false;
      return matchStatusSearch(it, q);
    });
  }

  function filteredItems() {
    return itemsForMonth(state.admin.month);
  }

  function groupByMonth(list) {
    var groups = [], map = {};
    list.forEach(function (it) {
      var k = monthKeyOf(it.created_at) || "unknown";
      if (!map[k]) { map[k] = { key: k, items: [] }; groups.push(map[k]); }
      map[k].items.push(it);
    });
    groups.sort(function (a, b) { return a.key < b.key ? 1 : (a.key > b.key ? -1 : 0); });
    return groups;
  }

  function itemHtml(it) {
    var dirty = !!state.admin.dirty[it.id];
    var sug = it.suggestion
      ? '<p class="item-txt">' + esc(it.suggestion) + "</p>"
      : '<p class="item-txt none-txt">건의사항 없음</p>';
    var opts = STATUSES.map(function (s) {
      return '<option value="' + s + '"' + (s === it.status ? " selected" : "") + ">" + s + "</option>";
    }).join("");
    return (
      '<article class="item" data-id="' + esc(it.id) + '">' +
        '<div class="item-top">' +
          '<span class="no-badge">No. ' + fmtNo(it.no) + "</span>" +
          '<span class="author-chip">' + esc(it.author) + "</span>" +
          '<span class="item-time">' + esc(fmtDate(it.created_at)) + "</span>" +
          '<span class="spacer"></span>' +
          '<span class="status-badge st-badge-' + esc(it.status) + '" data-role="badge">' + esc(it.status) + "</span>" +
        "</div>" +
        '<h3 class="item-title">' + esc(it.title) + "</h3>" +
        '<div class="item-block"><span class="item-lbl">안건 내용</span><p class="item-txt">' + esc(it.content) + "</p></div>" +
        '<div class="item-block"><span class="item-lbl">건의사항</span>' + sug + "</div>" +
        '<div class="item-actions">' +
          '<select class="status-select" aria-label="상태 변경">' + opts + "</select>" +
          '<input class="memo-input' + (dirty ? " dirty" : "") + '" type="text" maxlength="2000" placeholder="관리자 메모" value="' +
            esc(it.admin_note || "") + '" aria-label="관리자 메모">' +
          '<button class="save-btn" type="button" data-act="save"' + (dirty ? "" : " disabled") + ">저장</button>" +
          '<button class="del-btn" type="button" data-act="del">삭제</button>' +
        "</div>" +
      "</article>"
    );
  }

  function monthSectionHtml(g) {
    var label = g.key === "unknown" ? "날짜 없음" : monthLabel(g.key);
    return (
      '<section class="month-group" data-month="' + esc(g.key) + '">' +
        '<div class="month-head">' +
          '<h2 class="month-title">' + esc(label) + ' <span class="month-count">· ' + g.items.length + '건</span></h2>' +
          (g.key !== "unknown"
            ? '<button type="button" class="month-print-btn" data-print-month="' + esc(g.key) +
              '" aria-label="' + esc(label) + ' 안건 인쇄">이 달 인쇄</button>'
            : "") +
        '</div>' +
        '<div class="month-items">' + g.items.map(itemHtml).join("") + '</div>' +
      '</section>'
    );
  }

  function renderList() {
    var ad = state.admin;
    var list = filteredItems();
    var box = $("adminList");
    var empty = $("adminEmpty");
    var groups = list.length ? groupByMonth(list) : [];
    box.innerHTML = groups.map(monthSectionHtml).join("");
    var total = ad.items.length;
    if (total === 0) {
      empty.hidden = false;
      $("adminEmptyText").textContent = "아직 접수된 안건이 없습니다.";
    } else if (list.length === 0) {
      empty.hidden = false;
      $("adminEmptyText").textContent = "조건에 맞는 안건이 없습니다.";
    } else {
      empty.hidden = true;
    }
    var meta = [];
    if (ad.month !== "전체") meta.push("월: " + monthLabel(ad.month));
    if (ad.filter !== "전체") meta.push("상태: " + ad.filter);
    if (ad.search.trim()) meta.push('검색어: "' + ad.search.trim() + '"');
    $("listMeta").textContent = meta.length
      ? meta.join(" · ") + " — " + list.length + "건 / 전체 " + total + "건"
      : "전체 " + total + "건 · " + monthCounts().length + "개월";
    $("btnClearAll").disabled = total === 0;
  }

  function renderAdmin() {
    renderStats();
    renderMonthBar();
    renderList();
  }

  function markDirty(id, article) {
    state.admin.dirty[id] = true;
    var memo = article.querySelector(".memo-input");
    var save = article.querySelector(".save-btn");
    if (memo) memo.classList.add("dirty");
    if (save) save.disabled = false;
  }

  function findItem(id) {
    for (var i = 0; i < state.admin.items.length; i++) {
      if (state.admin.items[i].id === id) return state.admin.items[i];
    }
    return null;
  }

  function saveItem(id, article) {
    var it = findItem(id);
    if (!it) return;
    var sel = article.querySelector(".status-select");
    var memo = article.querySelector(".memo-input");
    var save = article.querySelector(".save-btn");
    var status = sel ? sel.value : it.status;
    var note = memo ? memo.value.trim() : "";
    if (save) { save.disabled = true; save.textContent = "저장 중..."; }
    sb.rpc("agenda_admin_update", {
      p_pin: state.admin.pin, p_id: id, p_status: status, p_admin_note: note
    }).then(function (res) {
      if (res.error) {
        if (isPinMismatch(res.error)) { adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        if (save) { save.disabled = false; save.textContent = "저장"; }
        toast(errText(res.error, "저장하지 못했습니다."), true);
        return;
      }
      if (res.data && typeof res.data === "object") {
        it.status = res.data.status || status;
        it.admin_note = res.data.admin_note != null ? res.data.admin_note : note;
        it.updated_at = res.data.updated_at || it.updated_at;
      } else {
        it.status = status; it.admin_note = note;
      }
      delete state.admin.dirty[id];
      renderAdmin();
      toast("저장했습니다.");
    }).catch(function () {
      if (save) { save.disabled = false; save.textContent = "저장"; }
      toast("저장하지 못했습니다. 인터넷 연결을 확인해 주세요.", true);
    });
  }

  function deleteItem(id) {
    var it = findItem(id);
    if (!it) return;
    openConfirm({
      title: "안건을 삭제할까요?",
      text: "No. " + fmtNo(it.no) + " · " + it.author + " · " + it.title + "\n삭제한 안건은 되돌릴 수 없습니다.",
      okText: "삭제",
      onOk: function () {
        return sb.rpc("agenda_admin_delete", { p_pin: state.admin.pin, p_id: id }).then(function (res) {
          if (res.error) {
            if (isPinMismatch(res.error)) { adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
            toast(errText(res.error, "삭제하지 못했습니다."), true);
            return;
          }
          delete state.admin.dirty[id];
          state.admin.items = state.admin.items.filter(function (x) { return x.id !== id; });
          renderAdmin();
          toast("삭제했습니다.");
        });
      }
    });
  }

  function clearAll() {
    var total = state.admin.items.length;
    if (!total) { toast("삭제할 안건이 없습니다."); return; }
    openConfirm({
      title: "전체 안건을 삭제할까요?",
      text: "접수된 안건 " + total + "건을 모두 삭제합니다.\n되돌릴 수 없습니다.",
      okText: "모두 삭제",
      onOk: function () {
        return sb.rpc("agenda_admin_clear", { p_pin: state.admin.pin }).then(function (res) {
          if (res.error) {
            if (isPinMismatch(res.error)) { adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
            toast(errText(res.error, "삭제하지 못했습니다."), true);
            return;
          }
          state.admin.items = [];
          state.admin.dirty = {};
          renderAdmin();
          toast((res.data || total) + "건을 모두 삭제했습니다.");
        });
      }
    });
  }

  /* ───────────── CSV 내보내기 (UTF-8 BOM) ───────────── */
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function exportCsv() {
    var list = filteredItems();
    if (!list.length) { toast("내보낼 안건이 없습니다.", true); return; }
    var head = ["번호", "접수일시", "작성자", "안건 제목", "안건 내용", "건의사항", "상태", "관리자 메모"];
    var rows = list.map(function (it) {
      return [fmtNo(it.no), fmtDate(it.created_at), it.author, it.title, it.content,
              it.suggestion || "", it.status, it.admin_note || ""];
    });
    var csv = "\uFEFF" + [head].concat(rows).map(function (r) {
      return r.map(csvCell).join(",");
    }).join("\r\n") + "\r\n";
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var d = new Date();
    var name = state.admin.month === "전체"
      ? "자치회_안건_" + d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2) + ".csv"
      : "자치회_안건_" + state.admin.month + ".csv";
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast(list.length + "건을 CSV로 내보냈습니다.");
  }

  /* ───────────── A4 인쇄 (전체 월별 / 이 달) ───────────── */
  function printItemHtml(it) {
    var st = esc(it.status);
    return (
      '<article class="pd-item">' +
        '<div class="pd-item-head">' +
          '<span class="pd-no">No. ' + fmtNo(it.no) + '</span>' +
          '<span class="pd-author">작성자 ' + esc(it.author) + '</span>' +
          '<span class="pd-date">접수 ' + esc(fmtDate(it.created_at)) + '</span>' +
          '<span class="pd-status st-badge-' + st + '">' + st + '</span>' +
        '</div>' +
        '<h3 class="pd-item-title">' + esc(it.title) + '</h3>' +
        '<dl class="pd-field"><dt>안건 내용</dt><dd>' + esc(it.content) + '</dd></dl>' +
        '<dl class="pd-field"><dt>건의사항</dt><dd' + (it.suggestion ? '' : ' class="none"') + '>' + esc(it.suggestion || "없음") + '</dd></dl>' +
        '<dl class="pd-field"><dt>관리자 메모</dt><dd' + (it.admin_note ? '' : ' class="none"') + '>' + esc(it.admin_note || "없음") + '</dd></dl>' +
      '</article>'
    );
  }

  // month: "전체"(모든 월을 월별 섹션으로) 또는 "YYYY-MM"
  function buildPrintHtml(month, pagePerMonth) {
    var ad = state.admin;
    var list = itemsForMonth(month);
    var groups = groupByMonth(list);
    var c = {};
    STATUSES.forEach(function (s) { c[s] = 0; });
    list.forEach(function (it) { if (c[it.status] != null) c[it.status]++; });
    var isAll = month === "전체";
    var title = isAll
      ? '자치회 안건 제출 내역 <span class="pd-title-sub">(전체 월별)</span>'
      : esc(monthLabel(month)) + ' 자치회 안건 내역';
    var statusSummary = STATUSES.map(function (s) { return s + " " + (c[s] || 0); }).join(" · ");
    var notes = [];
    if (ad.filter !== "전체") notes.push("상태 " + ad.filter);
    if (ad.search.trim()) notes.push('검색어 "' + ad.search.trim() + '"');
    var html = '<header class="pd-head">' +
        '<h1 class="pd-title">' + title + '</h1>' +
        '<p class="pd-meta">출력일시 ' + esc(fmtDate(new Date().toISOString())) +
          ' · 총 <strong>' + list.length + '건</strong> (' + esc(statusSummary) + ')' +
          (isAll ? ' · ' + groups.length + '개월' : '') + '</p>' +
        (notes.length ? '<p class="pd-filter">적용 조건: ' + esc(notes.join(" · ")) + '</p>' : '') +
      '</header>';
    if (!list.length) {
      html += '<p class="pd-empty">인쇄할 안건이 없습니다.</p>';
    }
    html += groups.map(function (g, i) {
      var label = g.key === "unknown" ? "날짜 없음" : monthLabel(g.key);
      return '<section class="pd-month' + (pagePerMonth && i > 0 ? ' new-page' : '') + '">' +
          '<h2 class="pd-month-title">' + esc(label) + ' <span class="pd-month-count">(' + g.items.length + '건)</span></h2>' +
          g.items.map(printItemHtml).join("") +
        '</section>';
    }).join("");
    return html;
  }

  function fitPrintPreview() {
    if ($("printModal").hidden) return;
    var vp = $("printPreviewViewport"), page = $("printPreviewPage"), frame = $("printPreviewFrame");
    var avail = Math.max(120, vp.clientWidth - 28);
    var pw = page.offsetWidth || 794;
    var s = Math.min(1, avail / pw);
    if (s < 0.35) s = 0.35;
    page.style.transform = "scale(" + s + ")";
    var h = page.offsetHeight || 1123;
    frame.style.width = Math.ceil(pw * s) + "px";
    frame.style.height = Math.ceil(h * s) + "px";
  }

  function renderPrintPreview() {
    var isAll = state.print.month === "전체";
    var html = buildPrintHtml(state.print.month, state.print.pagePerMonth);
    $("printPreviewPage").innerHTML = html;
    $("printRoot").innerHTML = html;
    document.body.classList.add("print-ready");
    var count = itemsForMonth(state.print.month).length;
    $("printModalTitle").textContent = isAll ? "전체 월별 인쇄 미리보기" : monthLabel(state.print.month) + " 인쇄 미리보기";
    var scope = isAll
      ? "모든 월의 안건을 월별로 묶어 A4 문서로 인쇄합니다."
      : monthLabel(state.print.month) + " 안건만 A4 문서로 인쇄합니다.";
    scope += " 총 " + count + "건";
    if (state.admin.filter !== "전체") scope += " · 상태 필터 '" + state.admin.filter + "' 적용";
    if (state.admin.search.trim()) scope += " · 검색어 '" + state.admin.search.trim() + "' 적용";
    $("printScope").textContent = scope + ".";
    fitPrintPreview();
  }

  function openPrintPreview(month) {
    if (!state.admin.authed) return;
    state.print.month = month || "전체";
    state.print.pagePerMonth = false;
    $("optPagePerMonth").checked = false;
    if (!itemsForMonth(state.print.month).length) {
      toast("인쇄할 안건이 없습니다.", true);
      return;
    }
    renderPrintPreview();
    openModal("printModal");
    fitPrintPreview();
  }

  function closePrintModal() {
    closeModal("printModal");
    document.body.classList.remove("print-ready");
    state.print.month = "전체";
    state.print.pagePerMonth = false;
  }

  function doPrint() {
    renderPrintPreview();
    try { window.print(); } catch (e) { toast("인쇄 창을 열지 못했습니다.", true); }
  }

  /* ───────────── 모달 ───────────── */
  var confirmCb = null;

  function openModal(id) {
    $(id).hidden = false;
    document.body.style.overflow = "hidden";
  }
  function anyModalOpen() {
    return !$("settingsModal").hidden || !$("membersModal").hidden || !$("confirmModal").hidden || !$("printModal").hidden;
  }
  function closeModal(id) {
    $(id).hidden = true;
    if (!anyModalOpen()) document.body.style.overflow = "";
    if (id === "confirmModal") confirmCb = null;
    if (id === "printModal") {
      document.body.classList.remove("print-ready");
      state.print.month = "전체";
      state.print.pagePerMonth = false;
    }
  }
  function openConfirm(opts) {
    $("confirmTitle").textContent = opts.title || "확인";
    $("confirmText").textContent = opts.text || "";
    $("confirmOk").textContent = opts.okText || "삭제";
    $("confirmOk").disabled = false;
    confirmCb = opts.onOk || null;
    openModal("confirmModal");
    setTimeout(function () { try { $("confirmOk").focus(); } catch (e) {} }, 40);
  }

  function openSettings() {
    $("setTitle").value = state.settings.app_title;
    $("setLabel").value = state.settings.submit_label;
    $("setNotice").value = state.settings.notice || "";
    $("setDeadlineDate").value = state.settings.deadline_date || "";
    $("setDeadlineEnforce").checked = !!state.settings.deadline_enforce;
    $("setDeadlineErr").hidden = true;
    updateDeadlinePreview();
    $("setSheetsUrl").value = state.settings.sheets_webhook_url || "";
    sheetStatusMsg("");
    renderSheetsStatus();
    loadSheetsInfo();
    $("setNewPin").value = "";
    $("setNewPin2").value = "";
    $("setPinErr").hidden = true;
    setBioMsg("");
    refreshBioSettings();
    pushMsg("");
    refreshPushState();
    openModal("settingsModal");
  }

  function saveSettings() {
    var title = $("setTitle").value.trim();
    var label = $("setLabel").value.trim();
    var notice = $("setNotice").value.trim();
    if (!title) { toast("앱 제목을 입력해 주세요.", true); $("setTitle").focus(); return; }
    if (!label) { toast("제출 버튼 문구를 입력해 주세요.", true); $("setLabel").focus(); return; }
    var btn = $("btnSaveSettings");
    btn.disabled = true;
    sb.rpc("agenda_admin_save_settings", {
      p_pin: state.admin.pin, p_app_title: title, p_submit_label: label, p_notice: notice
    }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        toast(errText(res.error, "저장하지 못했습니다."), true);
        return;
      }
      applySettings(res.data || { app_title: title, submit_label: label, notice: notice });
      toast("화면 설정을 저장했습니다.");
      closeModal("settingsModal");
    }).catch(function () {
      btn.disabled = false;
      toast("저장하지 못했습니다. 인터넷 연결을 확인해 주세요.", true);
    });
  }

  function clearDeadlineInput() {
    $("setDeadlineDate").value = "";
    $("setDeadlineErr").hidden = true;
    updateDeadlinePreview();
  }

  function saveDeadline() {
    var date = $("setDeadlineDate").value.trim();
    var enforce = !!$("setDeadlineEnforce").checked;
    var errEl = $("setDeadlineErr");
    errEl.hidden = true;
    if (date && !parseIsoDate(date)) {
      errEl.textContent = "제출 기한 날짜를 다시 확인해 주세요.";
      errEl.hidden = false;
      return;
    }
    var btn = $("btnSaveDeadline");
    btn.disabled = true;
    sb.rpc("agenda_admin_save_deadline", {
      p_pin: state.admin.pin, p_deadline_date: date, p_deadline_enforce: enforce
    }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        errEl.textContent = errText(res.error, "제출 기한을 저장하지 못했습니다.");
        errEl.hidden = false;
        return;
      }
      var data = res.data || { deadline_date: date, deadline_enforce: enforce };
      state.settings.deadline_date = data.deadline_date || "";
      state.settings.deadline_enforce = !!data.deadline_enforce;
      updateDeadlinePreview();
      toast("제출 기한을 저장했습니다. (" + fmtDeadlineText(state.settings.deadline_date) + ")");
    }).catch(function () {
      btn.disabled = false;
      errEl.textContent = "저장하지 못했습니다. 인터넷 연결을 확인해 주세요.";
      errEl.hidden = false;
    });
  }

  function savePin() {
    var p1 = $("setNewPin").value.trim();
    var p2 = $("setNewPin2").value.trim();
    var err = $("setPinErr");
    function fail(msg) { err.textContent = msg; err.hidden = false; }
    err.hidden = true;
    if (!/^[0-9]{4,8}$/.test(p1)) { fail("새 PIN은 숫자 4~8자로 입력해 주세요."); return; }
    if (p1 !== p2) { fail("새 PIN 두 개가 서로 다릅니다."); return; }
    var btn = $("btnSavePin");
    btn.disabled = true;
    sb.rpc("agenda_admin_change_pin", { p_pin: state.admin.pin, p_new_pin: p1 }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        if (isPinMismatch(res.error)) { closeModal("settingsModal"); adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요."); return; }
        fail(errText(res.error, "PIN을 바꾸지 못했습니다."));
        return;
      }
      state.admin.pin = p1;
      try { sessionStorage.setItem(PIN_KEY, p1); } catch (e) {}
      $("setNewPin").value = "";
      $("setNewPin2").value = "";
      var hadBio = !!loadBio();
      if (hadBio) { clearBio(); refreshBioSettings(); refreshGateBio(); }
      toast(hadBio ? "관리자 PIN을 바꿨습니다. 얼굴 인식은 다시 등록해 주세요." : "관리자 PIN을 바꿨습니다.");
    }).catch(function () {
      btn.disabled = false;
      fail("PIN을 바꾸지 못했습니다. 인터넷 연결을 확인해 주세요.");
    });
  }

  /* ───────────── 관리자: 회원 관리 ───────────── */
  function setMemberMsg(id, msg) {
    var el = $(id);
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  }

  function sortMembers(list) {
    return (list || []).slice().sort(function (a, b) {
      return String(a.name || "").localeCompare(String(b.name || ""), "ko");
    });
  }

  function renderMembers() {
    var list = state.admin.members || [];
    $("membersCount").textContent = "등록된 회원 " + list.length + "명";
    $("btnMembersClear").disabled = list.length === 0;
    $("membersEmpty").hidden = list.length > 0;
    $("membersList").innerHTML = list.map(function (m) {
      return '<span class="member-chip" data-member-id="' + esc(m.id) + '">' +
        '<span class="member-name">' + esc(m.name) + '</span>' +
        '<button class="member-del" type="button" data-member-del="' + esc(m.id) + '" aria-label="' +
          esc(m.name) + ' 명단에서 삭제" title="명단에서 삭제">×</button>' +
        '</span>';
    }).join("");
  }

  function openMembers() {
    if (!state.admin.authed) return;
    $("memberName").value = "";
    $("memberBulk").value = "";
    $("memberName").classList.remove("invalid");
    setMemberMsg("memberErr", "");
    setMemberMsg("memberBulkErr", "");
    setMemberMsg("memberBulkOk", "");
    renderMembers();
    openModal("membersModal");
    loadMembers(false);
  }

  function loadMembers(silent) {
    var ad = state.admin;
    if (!ad.authed) return;
    sb.rpc("agenda_admin_list_members", { p_pin: ad.pin }).then(function (res) {
      if (res.error) {
        if (isPinMismatch(res.error)) {
          closeModal("membersModal");
          adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요.");
          return;
        }
        if (!silent) toast(errText(res.error, "회원 명단을 불러오지 못했습니다."), true);
        return;
      }
      ad.members = Array.isArray(res.data) ? res.data : [];
      renderMembers();
    }).catch(function () {
      if (!silent) toast("회원 명단을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.", true);
    });
  }

  function addMember() {
    var input = $("memberName");
    var name = input.value.trim();
    setMemberMsg("memberErr", "");
    input.classList.remove("invalid");
    if (!name) {
      input.classList.add("invalid");
      setMemberMsg("memberErr", "회원 이름을 입력해 주세요.");
      try { input.focus(); } catch (e) {}
      return;
    }
    var btn = $("btnMemberAdd");
    if (btn.disabled) return;
    btn.disabled = true;
    sb.rpc("agenda_admin_add_member", { p_pin: state.admin.pin, p_name: name }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        if (isPinMismatch(res.error)) {
          closeModal("membersModal");
          adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요.");
          return;
        }
        var msg = errText(res.error, "회원을 추가하지 못했습니다.");
        input.classList.add("invalid");
        setMemberMsg("memberErr", msg);
        toast(msg, true);
        return;
      }
      var row = res.data && typeof res.data === "object" ? res.data : { id: "", name: name };
      state.admin.members = sortMembers((state.admin.members || []).concat([row]));
      renderMembers();
      input.value = "";
      toast((row.name || name) + " 님을 회원으로 등록했습니다.");
      try { input.focus(); } catch (e) {}
    }).catch(function () {
      btn.disabled = false;
      setMemberMsg("memberErr", "회원을 추가하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    });
  }

  function parseMemberNames(text) {
    return String(text || "").split(/[\n\r,，、;]+/).map(function (s) {
      return s.trim();
    }).filter(function (s) { return s.length > 0; });
  }

  function bulkAddMembers() {
    var ta = $("memberBulk");
    var names = parseMemberNames(ta.value);
    setMemberMsg("memberBulkErr", "");
    setMemberMsg("memberBulkOk", "");
    if (!names.length) {
      setMemberMsg("memberBulkErr", "추가할 회원 이름을 줄바꿈 또는 쉼표로 구분해 입력해 주세요.");
      try { ta.focus(); } catch (e) {}
      return;
    }
    for (var i = 0; i < names.length; i++) {
      if (names[i].length > 40) {
        setMemberMsg("memberBulkErr", "회원 이름은 40자까지 등록할 수 있습니다.");
        return;
      }
    }
    var btn = $("btnMemberBulkAdd");
    if (btn.disabled) return;
    btn.disabled = true;
    sb.rpc("agenda_admin_bulk_add_members", { p_pin: state.admin.pin, p_names: names }).then(function (res) {
      btn.disabled = false;
      if (res.error) {
        if (isPinMismatch(res.error)) {
          closeModal("membersModal");
          adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요.");
          return;
        }
        var msg = errText(res.error, "회원을 추가하지 못했습니다.");
        setMemberMsg("memberBulkErr", msg);
        toast(msg, true);
        return;
      }
      var d = res.data && typeof res.data === "object" ? res.data : {};
      var added = Array.isArray(d.added) ? d.added : [];
      var skipped = Array.isArray(d.skipped) ? d.skipped : [];
      if (Array.isArray(d.members)) state.admin.members = d.members;
      else loadMembers(true);
      renderMembers();
      if (added.length) ta.value = "";
      if (added.length) {
        toast(added.length + "명을 회원으로 등록했습니다.");
        setMemberMsg("memberBulkOk", added.length + "명 등록 완료" +
          (skipped.length ? " · 이미 등록된 " + skipped.length + "명은 건너뜀: " + skipped.join(", ") : ""));
      } else if (skipped.length) {
        setMemberMsg("memberBulkErr", "모두 이미 등록된 이름입니다: " + skipped.join(", "));
        toast("이미 등록된 회원입니다.", true);
      }
    }).catch(function () {
      btn.disabled = false;
      setMemberMsg("memberBulkErr", "회원을 추가하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    });
  }

  function deleteMember(id) {
    var m = null;
    (state.admin.members || []).forEach(function (x) { if (x.id === id) m = x; });
    if (!m) return;
    sb.rpc("agenda_admin_delete_member", { p_pin: state.admin.pin, p_id: id }).then(function (res) {
      if (res.error) {
        if (isPinMismatch(res.error)) {
          closeModal("membersModal");
          adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요.");
          return;
        }
        toast(errText(res.error, "회원을 삭제하지 못했습니다."), true);
        return;
      }
      if (res.data === false) toast("이미 명단에 없는 회원입니다.");
      else toast(m.name + " 님을 명단에서 삭제했습니다.");
      state.admin.members = (state.admin.members || []).filter(function (x) { return x.id !== id; });
      renderMembers();
    }).catch(function () {
      toast("회원을 삭제하지 못했습니다. 인터넷 연결을 확인해 주세요.", true);
    });
  }

  function clearMembers() {
    var total = (state.admin.members || []).length;
    if (!total) { toast("삭제할 회원이 없습니다."); return; }
    openConfirm({
      title: "회원 명단을 전체 삭제할까요?",
      text: "등록된 회원 " + total + "명을 모두 명단에서 삭제합니다.\n회원이 0명이 되면 아무도 안건을 제출할 수 없습니다.",
      okText: "모두 삭제",
      onOk: function () {
        return sb.rpc("agenda_admin_clear_members", { p_pin: state.admin.pin }).then(function (res) {
          if (res.error) {
            if (isPinMismatch(res.error)) {
              closeModal("membersModal");
              adminLock("PIN이 바뀌었습니다. 다시 입력해 주세요.");
              return;
            }
            toast(errText(res.error, "회원 명단을 삭제하지 못했습니다."), true);
            return;
          }
          state.admin.members = [];
          renderMembers();
          setMemberMsg("memberBulkOk", "");
          toast((res.data || total) + "명을 명단에서 모두 삭제했습니다.");
        });
      }
    });
  }

  /* ───────────── 자동 새로고침 ───────────── */
  function canAutoRefresh() {
    return state.admin.authed &&
      document.visibilityState === "visible" &&
      !state.admin.loading &&
      Object.keys(state.admin.dirty).length === 0 &&
      $("settingsModal").hidden && $("membersModal").hidden && $("confirmModal").hidden && $("printModal").hidden;
  }
  function startAutoRefresh() {
    stopAutoRefresh();
    state.admin.timer = setInterval(function () {
      if (canAutoRefresh()) loadList(true);
    }, REFRESH_MS);
  }
  function stopAutoRefresh() {
    if (state.admin.timer) { clearInterval(state.admin.timer); state.admin.timer = null; }
  }

  /* ───────────── 이벤트 연결 ───────────── */
  function bindEvents() {
    $("setDeadlineDate").addEventListener("input", function () {
      $("setDeadlineErr").hidden = true;
      updateDeadlinePreview();
    });
    $("setDeadlineDate").addEventListener("change", updateDeadlinePreview);
    $("btnDeadlineClear").addEventListener("click", clearDeadlineInput);
    $("btnSaveDeadline").addEventListener("click", saveDeadline);
    $("btnSaveSheetsUrl").addEventListener("click", saveSheetsUrl);
    $("btnClearSheetsUrl").addEventListener("click", clearSheetsUrl);
    $("btnCopySheetCode").addEventListener("click", copyAppsScriptCode);
    $("btnTestSheet").addEventListener("click", testSheetRow);

    // 관리자 PIN
    $("pinForm").addEventListener("submit", function (ev) {
      ev.preventDefault();
      tryEnterAdmin($("pinInput").value, false);
    });
    $("pinInput").addEventListener("input", function () {
      $("pinErr").hidden = true;
      $("pinInput").classList.remove("invalid");
    });

    // 대시보드 상단
    $("btnMembers").addEventListener("click", openMembers);
    $("btnSettings").addEventListener("click", openSettings);
    $("btnPrintAll").addEventListener("click", function () { openPrintPreview("전체"); });
    $("btnPrintMonth").addEventListener("click", function () {
      if (state.admin.month !== "전체") openPrintPreview(state.admin.month);
    });
    $("btnCsv").addEventListener("click", exportCsv);
    $("btnLock").addEventListener("click", function () { adminLock(""); });
    $("btnRefresh").addEventListener("click", function () { loadList(false); });
    $("btnClearAll").addEventListener("click", clearAll);

    // 월별 보기 칩
    $("monthBar").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-month]") : null;
      if (!btn) return;
      var m = btn.getAttribute("data-month") || "전체";
      if (m === state.admin.month) return;
      state.admin.month = m;
      renderAdmin();
    });

    // 인쇄 미리보기 모달
    $("optPagePerMonth").addEventListener("change", function () {
      state.print.pagePerMonth = !!this.checked;
      renderPrintPreview();
    });
    $("btnDoPrint").addEventListener("click", doPrint);
    window.addEventListener("resize", fitPrintPreview);
    window.addEventListener("beforeprint", function () {
      if (!state.admin.authed) return;
      if ($("printModal").hidden) {
        state.print.month = "전체";
        state.print.pagePerMonth = false;
      }
      renderPrintPreview();
    });

    // 통계 칩 = 상태 필터
    $("stats").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-filter]") : null;
      if (!btn) return;
      state.admin.filter = btn.getAttribute("data-filter");
      renderAdmin();
    });

    // 검색
    $("searchInput").addEventListener("input", function (ev) {
      state.admin.search = ev.target.value || "";
      renderList();
    });

    // 목록 안 조작
    var list = $("adminList");
    list.addEventListener("input", function (ev) {
      var t = ev.target;
      if (!t.classList || !t.classList.contains("memo-input")) return;
      var article = t.closest(".item");
      if (article) markDirty(article.getAttribute("data-id"), article);
    });
    list.addEventListener("change", function (ev) {
      var t = ev.target;
      if (!t.classList || !t.classList.contains("status-select")) return;
      var article = t.closest(".item");
      if (article) markDirty(article.getAttribute("data-id"), article);
    });
    list.addEventListener("click", function (ev) {
      var pbtn = ev.target.closest ? ev.target.closest("[data-print-month]") : null;
      if (pbtn) { openPrintPreview(pbtn.getAttribute("data-print-month")); return; }
      var btn = ev.target.closest ? ev.target.closest("[data-act]") : null;
      if (!btn) return;
      var article = btn.closest(".item");
      if (!article) return;
      var id = article.getAttribute("data-id");
      var act = btn.getAttribute("data-act");
      if (act === "save") saveItem(id, article);
      else if (act === "del") deleteItem(id);
    });

    // 회원 관리 모달
    $("btnMemberAdd").addEventListener("click", addMember);
    $("memberName").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); addMember(); }
    });
    $("memberName").addEventListener("input", function () {
      $("memberName").classList.remove("invalid");
      setMemberMsg("memberErr", "");
    });
    $("btnMemberBulkAdd").addEventListener("click", bulkAddMembers);
    $("memberBulk").addEventListener("input", function () {
      setMemberMsg("memberBulkErr", "");
      setMemberMsg("memberBulkOk", "");
    });
    $("btnMembersClear").addEventListener("click", clearMembers);
    $("membersList").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-member-del]") : null;
      if (!btn || btn.disabled) return;
      deleteMember(btn.getAttribute("data-member-del"));
    });

    // 설정 모달
    $("btnSaveSettings").addEventListener("click", saveSettings);
    $("btnSavePin").addEventListener("click", savePin);
    $("btnBioRegister").addEventListener("click", registerBio);
    $("btnBioRemove").addEventListener("click", removeBio);
    // 푸시 알림
    $("btnPushOn").addEventListener("click", enablePush);
    $("btnPushOff").addEventListener("click", disablePush);
    $("btnPushTest").addEventListener("click", sendTestPush);
    $("btnPushChip").addEventListener("click", function () {
      openSettings();
      var g = $("pushGroup");
      if (g && g.scrollIntoView) {
        setTimeout(function () { try { g.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {} }, 80);
      }
    });
    $("btnBioLogin").addEventListener("click", loginWithBio);
    $("setTitle").addEventListener("keydown", function (ev) { if (ev.key === "Enter") saveSettings(); });
    $("setLabel").addEventListener("keydown", function (ev) { if (ev.key === "Enter") saveSettings(); });

    // 확인 모달
    $("confirmCancel").addEventListener("click", function () { closeModal("confirmModal"); });
    $("confirmOk").addEventListener("click", function () {
      var cb = confirmCb;
      if (!cb) { closeModal("confirmModal"); return; }
      var btn = $("confirmOk");
      btn.disabled = true;
      Promise.resolve().then(cb).catch(function () {
        toast("처리하지 못했습니다. 인터넷 연결을 확인해 주세요.", true);
      }).then(function () {
        closeModal("confirmModal");
      });
    });

    // 모달 닫기 (배경·✕)
    document.addEventListener("click", function (ev) {
      var closer = ev.target.closest ? ev.target.closest("[data-close]") : null;
      if (!closer) return;
      var mid = closer.getAttribute("data-close");
      if (mid === "printModal") closePrintModal();
      else closeModal(mid);
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      if (!$("confirmModal").hidden) { closeModal("confirmModal"); return; }
      if (!$("printModal").hidden) { closePrintModal(); return; }
      if (!$("settingsModal").hidden) { closeModal("settingsModal"); return; }
      if (!$("membersModal").hidden) closeModal("membersModal");
    });

    // 다른 기기에서 바뀐 목록 반영
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      if (state.admin.authed && canAutoRefresh()) loadList(true);
    });
  }

  /* ───────────── PWA 서비스 워커 ───────────── */
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    if (!/^https:$/.test(location.protocol)) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }

  /* ───────────── 시작 ───────────── */
  function init() {
    bindEvents();
    applySettings(null);
    try { state.admin.pin = sessionStorage.getItem(PIN_KEY) || ""; } catch (e) { state.admin.pin = ""; }
    if (state.admin.pin) tryEnterAdmin(state.admin.pin, true);
    else showGate();
    loadSettings();
    registerSW();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
