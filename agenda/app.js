/* =========================================================
   자치회 안건 제출 · app.js
   - 제출 화면 전용: 로그인 없이 작성 → agenda_submit() RPC
   - 안건 관리는 별도 사이트(/agenda-admin/)에서 합니다.
   ========================================================= */
(function () {
  "use strict";

  var CFG = window.AGENDA_CONFIG || {};
  var CONTENT_MAX = 1000;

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
      deadline_enforce: false
    },
    view: "submit",
    submitting: false
  };

  /* ───────────── 공통 유틸 ───────────── */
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
  function isMemberError(err) {
    var m = err && err.message ? String(err.message) : "";
    return m.indexOf("자치회 회원") !== -1;
  }
  function isDeadlineError(err) {
    var m = err && err.message ? String(err.message) : "";
    return m.indexOf("제출 기한") !== -1;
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
  function todaySeoulIso() {
    try {
      var s = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date());
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    } catch (e) {}
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1, 2) + "-" + pad(d.getDate(), 2);
  }
  function isDeadlineClosed() {
    var dl = state.settings.deadline_date;
    if (!dl || !state.settings.deadline_enforce) return false;
    if (!parseIsoDate(dl)) return false;
    return todaySeoulIso() > dl;
  }
  function updateCharCount() {
    var c = $("fContent"), el = $("charCount");
    if (!c || !el) return;
    el.textContent = c.value.length + " / " + CONTENT_MAX;
  }
  function renderDeadline() {
    var dl = state.settings.deadline_date;
    var closed = isDeadlineClosed();
    var txt = $("deadlineText");
    if (txt) txt.textContent = fmtDeadlineText(dl);
    var badge = $("deadlineBadge");
    if (badge) badge.hidden = !closed;
    var row = $("deadlineRow");
    if (row) row.classList.toggle("closed", closed);
    var note = $("closedNotice");
    if (note) note.hidden = !closed;
    var btn = $("btnSubmit");
    if (btn) btn.disabled = closed && !state.submitting;
  }

  /* ───────────── 구글 시트 연동 (Apps Script 웹 앱) ───────────── */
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

  /* ───────────── ntfy 즉시 푸시 (논블로킹 · 개인정보 없음) ───────────── */
  // 제출 성공 직후 호출. 실패해도 제출 완료 화면에는 영향이 없습니다.
  // 본문에는 접수번호만 들어가고 작성자 이름·안건 제목·내용·건의사항은 보내지 않습니다.
  function sendAgendaPush(no) {
    try {
      var topic = CFG.NTFY_TOPIC;
      if (!topic) return;
      fetch("https://ntfy.sh/", {
        method: "POST",
        mode: "cors",
        cache: "no-store",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: topic,
          title: "새 안건이 등록되었습니다! (No. " + fmtNo(no) + ")",
          message: "안건 관리 사이트에서 확인해 주세요.",
          click: "https://sungae-vote.github.io/agenda-admin/",
          priority: 4
        })
      }).catch(function () {});
    } catch (e) {}
  }

  function errText(err, fallback) { 
    var m = err && err.message ? String(err.message) : "";
    if (!m) return fallback || "문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.";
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

  /* ───────────── 화면 전환 ───────────── */
  function showView(name) {
    state.view = name;
    $("view-submit").hidden = name !== "submit";
    $("view-done").hidden = name !== "done";
    window.scrollTo(0, 0);
  }

  /* ───────────── 설정(앱 제목·버튼 문구·안내·제출 기한) ───────────── */
  function applySettings(s) {
    if (s && typeof s === "object") {
      state.settings.app_title = s.app_title || CFG.DEFAULT_APP_TITLE || "자치회 안건 제출";
      state.settings.submit_label = s.submit_label || CFG.DEFAULT_SUBMIT_LABEL || "제출하기";
      state.settings.notice = s.notice || "";
      state.settings.deadline_date = typeof s.deadline_date === "string" ? s.deadline_date : "";
      state.settings.deadline_enforce = !!s.deadline_enforce;
    }
    var t = state.settings.app_title;
    $("appTitle").textContent = t;
    document.title = t;
    var labelEl = $("btnSubmitTxt") || $("btnSubmit");
    labelEl.textContent = state.settings.submit_label;
    var n = $("noticeText");
    if (state.settings.notice) {
      n.textContent = state.settings.notice;
      n.hidden = false;
    } else {
      n.textContent = "";
      n.hidden = true;
    }
    renderDeadline();
  }
  function loadSettings() {
    return sb.rpc("agenda_public_settings").then(function (res) {
      if (!res.error && res.data) applySettings(res.data);
      return res;
    }).catch(function () {});
  }

  /* ───────────── 제출 화면 ───────────── */
  function setFieldError(inputId, errId, msg) {
    var input = $(inputId), err = $(errId);
    if (msg) {
      input.classList.add("invalid");
      input.setAttribute("aria-invalid", "true");
      err.textContent = msg;
      err.hidden = false;
    } else {
      input.classList.remove("invalid");
      input.removeAttribute("aria-invalid");
      err.textContent = "";
      err.hidden = true;
    }
    return !msg;
  }

  function readForm() {
    return {
      author: $("fAuthor").value.trim(),
      title: $("fTitle").value.trim(),
      content: $("fContent").value.trim(),
      suggestion: $("fSuggestion").value.trim()
    };
  }

  function validateSubmit() {
    var v = readForm();
    var ok = true;
    var first = null;
    var a = setFieldError("fAuthor", "errAuthor",
      !v.author ? "작성자를 입력해 주세요." : (v.author.length > 40 ? "작성자는 40자까지 쓸 수 있습니다." : ""));
    if (!a && !first) first = $("fAuthor");
    var t = setFieldError("fTitle", "errTitle",
      !v.title ? "안건 제목을 입력해 주세요." : (v.title.length > 120 ? "안건 제목은 120자까지 쓸 수 있습니다." : ""));
    if (!t && !first) first = $("fTitle");
    var c = setFieldError("fContent", "errContent",
      !v.content ? "안건 내용을 입력해 주세요." : (v.content.length > CONTENT_MAX ? "안건 내용은 " + CONTENT_MAX + "자까지 쓸 수 있습니다." : ""));
    if (!c && !first) first = $("fContent");
    var s = setFieldError("fSuggestion", "errSuggestion",
      v.suggestion.length > 2000 ? "건의사항은 2000자까지 쓸 수 있습니다." : "");
    if (!s && !first) first = $("fSuggestion");
    ok = a && t && c && s;
    if (!ok && first) { try { first.focus(); } catch (e) {} }
    return ok;
  }

  function onSubmit(ev) {
    ev.preventDefault();
    if (state.submitting) return;
    if (isDeadlineClosed()) {
      renderDeadline();
      toast("제출 기한이 마감되었습니다.", true);
      return;
    }
    if (!validateSubmit()) return;
    var v = readForm();
    var btn = $("btnSubmit");
    var btnTxt = $("btnSubmitTxt");
    state.submitting = true;
    btn.disabled = true;
    btnTxt.textContent = "제출 중...";

    sb.rpc("agenda_submit", {
      p_author: v.author,
      p_title: v.title,
      p_content: v.content,
      p_suggestion: v.suggestion
    }).then(function (res) {
      if (res.error || !res.data) {
        var msg = errText(res.error, "제출하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
        if (isMemberError(res.error)) {
          // 회원 명단에 없는 이름 · 등록된 회원 0명 → 입력한 값은 그대로 두고 작성자 칸 아래에 빨간 안내
          setFieldError("fAuthor", "errAuthor", msg);
          toast(msg, true);
        } else {
          toast(msg, true);
          if (isDeadlineError(res.error)) loadSettings();
        }
        return;
      }
      $("doneNo").textContent = fmtNo(res.data.no);
      $("doneAt").textContent = fmtDate(res.data.created_at);
      sendAgendaPush(res.data.no);
      if (res.data.sheets_webhook_url) {
        sendToSheets(res.data.sheets_webhook_url, {
          no: res.data.no,
          createdAt: res.data.created_at,
          author: v.author,
          title: v.title,
          content: v.content,
          suggestion: v.suggestion,
          status: "접수",
          adminNote: ""
        });
      }
      $("submitForm").reset();
      updateCharCount();
      ["fAuthor", "fTitle", "fContent", "fSuggestion"].forEach(function (id) {
        $(id).classList.remove("invalid");
      });
      ["errAuthor", "errTitle", "errContent", "errSuggestion"].forEach(function (id) {
        $(id).hidden = true; $(id).textContent = "";
      });
      showView("done");
    }).catch(function (err) {
      toast(errText(err, "제출하지 못했습니다. 인터넷 연결을 확인해 주세요."), true);
    }).then(function () {
      state.submitting = false;
      btnTxt.textContent = state.settings.submit_label;
      renderDeadline();
    });
  }

  function resetToSubmit() {
    showView("submit");
    $("submitForm").reset();
    updateCharCount();
    ["errAuthor", "errTitle", "errContent", "errSuggestion"].forEach(function (id) {
      $(id).hidden = true; $(id).textContent = "";
    });
    ["fAuthor", "fTitle", "fContent", "fSuggestion"].forEach(function (id) {
      $(id).classList.remove("invalid");
    });
    loadSettings();
    setTimeout(function () { try { $("fAuthor").focus(); } catch (e) {} }, 80);
  }

  /* ───────────── 이벤트 연결 ───────────── */
  function bindEvents() {
    // 제출 화면
    $("submitForm").addEventListener("submit", onSubmit);
    [["fAuthor", "errAuthor"], ["fTitle", "errTitle"], ["fContent", "errContent"], ["fSuggestion", "errSuggestion"]]
      .forEach(function (pair) {
        $(pair[0]).addEventListener("input", function () {
          if ($(pair[0]).classList.contains("invalid")) setFieldError(pair[0], pair[1], "");
        });
      });
    $("btnAgain").addEventListener("click", resetToSubmit);
    $("fContent").addEventListener("input", updateCharCount);

    // 다른 기기에서 바뀐 설정 반영
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      if (state.view === "submit" || state.view === "done") loadSettings();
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
    updateCharCount();
    showView("submit");
    loadSettings();
    registerSW();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
