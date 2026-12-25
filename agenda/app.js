/* =========================================================
   자치회 안건 제출 · app.js
   - 제출 화면: 로그인 없이 작성 → agenda_submit() RPC
   - 관리자 화면: PIN 확인(agenda_admin_verify) 후 목록·상태·메모·삭제·설정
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
      submit_label: CFG.DEFAULT_SUBMIT_LABEL || "제출",
      notice: ""
    },
    view: "submit",
    submitting: false,
    admin: {
      pin: "",
      authed: false,
      items: [],
      filter: "전체",
      search: "",
      loading: false,
      timer: null,
      dirty: {}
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
  function isPinMismatch(err) {
    return !!(err && String(err.message || "").indexOf("PIN_MISMATCH") !== -1);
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

  /* ───────────── 화면 전환 ───────────── */
  function showView(name) {
    state.view = name;
    $("view-submit").hidden = name !== "submit";
    $("view-done").hidden = name !== "done";
    $("view-admin").hidden = name !== "admin";
    window.scrollTo(0, 0);
    if (name === "admin") stopAutoRefresh();
    if (name !== "admin") stopAutoRefresh();
  }
  function openAdmin() {
    showView("admin");
    if (state.admin.authed) {
      $("adminGate").hidden = true;
      $("adminDash").hidden = false;
      loadList(true);
      startAutoRefresh();
    } else if (state.admin.pin) {
      tryEnterAdmin(state.admin.pin, true);
    } else {
      showGate();
    }
  }
  function showGate(msg) {
    state.admin.authed = false;
    stopAutoRefresh();
    $("adminDash").hidden = true;
    $("adminGate").hidden = false;
    $("pinErr").hidden = !msg;
    if (msg) $("pinErr").textContent = msg;
    $("pinInput").value = "";
    $("pinInput").classList.remove("invalid");
    setTimeout(function () { try { $("pinInput").focus(); } catch (e) {} }, 60);
  }
  function showDash() {
    state.admin.authed = true;
    $("adminGate").hidden = true;
    $("adminDash").hidden = false;
    startAutoRefresh();
  }
  function adminLock(msg) {
    try { sessionStorage.removeItem(PIN_KEY); } catch (e) {}
    state.admin.pin = "";
    state.admin.items = [];
    state.admin.dirty = {};
    $("adminList").innerHTML = "";
    showGate(msg || "");
  }

  /* ───────────── 설정(앱 제목·버튼 문구·안내) ───────────── */
  function applySettings(s) {
    if (s && typeof s === "object") {
      state.settings.app_title = s.app_title || CFG.DEFAULT_APP_TITLE || "자치회 안건 제출";
      state.settings.submit_label = s.submit_label || CFG.DEFAULT_SUBMIT_LABEL || "제출";
      state.settings.notice = s.notice || "";
    }
    var t = state.settings.app_title;
    $("appTitle").textContent = t;
    document.title = t;
    $("btnSubmit").textContent = state.settings.submit_label;
    var n = $("appNotice");
    if (state.settings.notice) {
      n.textContent = state.settings.notice;
      n.hidden = false;
    } else {
      n.textContent = "";
      n.hidden = true;
    }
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
      !v.content ? "안건 내용을 입력해 주세요." : (v.content.length > 5000 ? "안건 내용은 5000자까지 쓸 수 있습니다." : ""));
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
    if (!validateSubmit()) return;
    var v = readForm();
    var btn = $("btnSubmit");
    state.submitting = true;
    btn.disabled = true;
    btn.textContent = "제출 중...";

    sb.rpc("agenda_submit", {
      p_author: v.author,
      p_title: v.title,
      p_content: v.content,
      p_suggestion: v.suggestion
    }).then(function (res) {
      if (res.error || !res.data) {
        toast(errText(res.error, "제출하지 못했습니다. 잠시 뒤 다시 시도해 주세요."), true);
        return;
      }
      $("doneNo").textContent = fmtNo(res.data.no);
      $("doneAt").textContent = fmtDate(res.data.created_at);
      $("submitForm").reset();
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
      btn.disabled = false;
      btn.textContent = state.settings.submit_label;
    });
  }

  function resetToSubmit() {
    showView("submit");
    $("submitForm").reset();
    ["errAuthor", "errTitle", "errContent", "errSuggestion"].forEach(function (id) {
      $(id).hidden = true; $(id).textContent = "";
    });
    ["fAuthor", "fTitle", "fContent", "fSuggestion"].forEach(function (id) {
      $(id).classList.remove("invalid");
    });
    loadSettings();
    setTimeout(function () { try { $("fAuthor").focus(); } catch (e) {} }, 80);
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
    var c = { "전체": state.admin.items.length };
    STATUSES.forEach(function (s) { c[s] = 0; });
    state.admin.items.forEach(function (it) { if (c[it.status] != null) c[it.status]++; });
    return c;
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

  function filteredItems() {
    var q = state.admin.search.trim().toLowerCase();
    return state.admin.items.filter(function (it) {
      if (state.admin.filter !== "전체" && it.status !== state.admin.filter) return false;
      if (!q) return true;
      var hay = ((it.author || "") + " " + (it.title || "") + " " + (it.content || "") + " " +
                 (it.suggestion || "")).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function itemHtml(it) {
    var dirty = !!state.admin.dirty[it.id];
    var sug = it.suggestion
      ? '<p class="item-txt">' + esc(it.suggestion) + "</p>"
      : '<p class="item-txt empty">건의사항 없음</p>';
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

  function renderList() {
    var list = filteredItems();
    var box = $("adminList");
    var empty = $("adminEmpty");
    box.innerHTML = list.map(itemHtml).join("");
    var total = state.admin.items.length;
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
    if (state.admin.filter !== "전체") meta.push("상태: " + state.admin.filter);
    if (state.admin.search.trim()) meta.push('검색어: "' + state.admin.search.trim() + '"');
    $("listMeta").textContent = meta.length
      ? meta.join(" · ") + " — " + list.length + "건 / 전체 " + total + "건"
      : "전체 " + total + "건";
    $("btnClearAll").disabled = total === 0;
  }

  function renderAdmin() {
    renderStats();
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
    var name = "자치회_안건_" + d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2) + ".csv";
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast(list.length + "건을 CSV로 내보냈습니다.");
  }

  /* ───────────── 모달 ───────────── */
  var confirmCb = null;

  function openModal(id) {
    $(id).hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeModal(id) {
    $(id).hidden = true;
    if ($("settingsModal").hidden && $("confirmModal").hidden) document.body.style.overflow = "";
    if (id === "confirmModal") confirmCb = null;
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
    $("setNewPin").value = "";
    $("setNewPin2").value = "";
    $("setPinErr").hidden = true;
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
      toast("관리자 PIN을 바꿨습니다.");
    }).catch(function () {
      btn.disabled = false;
      fail("PIN을 바꾸지 못했습니다. 인터넷 연결을 확인해 주세요.");
    });
  }

  /* ───────────── 자동 새로고침 ───────────── */
  function canAutoRefresh() {
    return state.view === "admin" && state.admin.authed &&
      document.visibilityState === "visible" &&
      !state.admin.loading &&
      Object.keys(state.admin.dirty).length === 0 &&
      $("settingsModal").hidden && $("confirmModal").hidden;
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
    // 제출 화면
    $("submitForm").addEventListener("submit", onSubmit);
    [["fAuthor", "errAuthor"], ["fTitle", "errTitle"], ["fContent", "errContent"], ["fSuggestion", "errSuggestion"]]
      .forEach(function (pair) {
        $(pair[0]).addEventListener("input", function () {
          if ($(pair[0]).classList.contains("invalid")) setFieldError(pair[0], pair[1], "");
        });
      });
    $("btnAgain").addEventListener("click", resetToSubmit);
    $("btnAdmin").addEventListener("click", openAdmin);

    // 관리자 PIN
    $("pinForm").addEventListener("submit", function (ev) {
      ev.preventDefault();
      tryEnterAdmin($("pinInput").value, false);
    });
    $("pinInput").addEventListener("input", function () {
      $("pinErr").hidden = true;
      $("pinInput").classList.remove("invalid");
    });
    $("btnGateBack").addEventListener("click", function () { showView("submit"); loadSettings(); });

    // 대시보드 상단
    $("btnBackSubmit").addEventListener("click", function () { showView("submit"); loadSettings(); });
    $("btnSettings").addEventListener("click", openSettings);
    $("btnCsv").addEventListener("click", exportCsv);
    $("btnLock").addEventListener("click", function () { adminLock(""); });
    $("btnRefresh").addEventListener("click", function () { loadList(false); });
    $("btnClearAll").addEventListener("click", clearAll);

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
      var btn = ev.target.closest ? ev.target.closest("[data-act]") : null;
      if (!btn) return;
      var article = btn.closest(".item");
      if (!article) return;
      var id = article.getAttribute("data-id");
      var act = btn.getAttribute("data-act");
      if (act === "save") saveItem(id, article);
      else if (act === "del") deleteItem(id);
    });

    // 설정 모달
    $("btnSaveSettings").addEventListener("click", saveSettings);
    $("btnSavePin").addEventListener("click", savePin);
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
      closeModal(closer.getAttribute("data-close"));
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      if (!$("confirmModal").hidden) { closeModal("confirmModal"); return; }
      if (!$("settingsModal").hidden) closeModal("settingsModal");
    });

    // 다른 기기에서 바뀐 설정·목록 반영
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      if (state.view === "submit" || state.view === "done") loadSettings();
      if (state.view === "admin" && state.admin.authed && canAutoRefresh()) loadList(true);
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
