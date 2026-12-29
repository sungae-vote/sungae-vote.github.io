/* =========================================================
   성애원 컴패션 관리 · app.js  (/compassion/)
   - PIN 잠금(서버 sha256 검증 RPC) 뒤에만 데이터 접근
   - 탭 1 확인표: 연도별 12개월 A~F동 체크·금액·제출일자, 자동 저장,
     모바일 카드 보기, A4 인쇄/PDF, CSV
   - 탭 2 아동 개인 정보: 카드 목록·검색·상태 필터·등록/수정/삭제,
     리사이즈 사진(DB photo_data), 편지 기록, A4 프로필 인쇄
   - 탭 3 설정: 기관/기부자/매월 기부금/동/금액 선택지/연도/PIN/얼굴 인식
   모든 읽기·쓰기는 Supabase RPC(compassion_*) 로만 동작합니다.
   ========================================================= */
(function () {
  "use strict";

  var CFG = window.COMPASSION_CONFIG || {};
  var REFRESH_MS = CFG.REFRESH_MS || 15000;
  var PHOTO_MAX = CFG.PHOTO_MAX || 600;
  var PHOTO_QUALITY = CFG.PHOTO_QUALITY || 0.78;
  var PHOTO_MAX_CHARS = CFG.PHOTO_MAX_CHARS || 1400000;
  var PIN_KEY = "compassion_pin_v1";
  var BIO_KEY = "compassion_bio_v1";
  var VIEW_KEY = "compassion_view_mode";

  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function won(n) { return Number(n || 0).toLocaleString("ko-KR") + "원"; }
  function fmtDateTime(ts) {
    if (!ts) return "—";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    return d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate()) + " " +
      pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }
  function relTime(ts) {
    if (!ts) return "";
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 10) return "방금";
    if (s < 60) return s + "초 전";
    if (s < 3600) return Math.floor(s / 60) + "분 전";
    var d = new Date(ts);
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  function calcAge(bd) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bd || "")) return null;
    var p = bd.split("-").map(Number);
    var now = new Date();
    var age = now.getFullYear() - p[0];
    var mm = now.getMonth() + 1, dd = now.getDate();
    if (mm < p[1] || (mm === p[1] && dd < p[2])) age--;
    if (age < 0 || age > 150) return null;
    return age;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  var state = {
    pin: "",
    tab: "sheet",
    year: null,
    viewMode: "table",
    settings: null,
    records: {},
    months: {},
    children: [],
    photos: {},        // id -> { ver, data }
    photoLoading: {},
    lastSync: 0,
    pending: 0,
    timers: {},
    loadingAll: false,
    netErr: null,
    fp: "",
    dataVersion: 0,
    needRender: false,
    childQuery: "",
    childFilter: "전체",
    modalAct: null,
    pollTimer: null
  };

  /* ───────────── 토스트 ───────────── */
  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $("toast");
    el.textContent = msg;
    el.className = "toast" + (isErr ? " is-err" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, isErr ? 3600 : 2200);
  }

  /* ───────────── Supabase RPC ───────────── */
  function rawRpc(fn, args) {
    return sb.rpc(fn, args).then(function (res) {
      if (res.error) {
        var m = res.error.message || "요청을 처리하지 못했습니다.";
        throw new Error(m);
      }
      return res.data;
    }, function () {
      throw new Error("인터넷 연결을 확인해 주세요.");
    });
  }
  function isPinErr(e) { return !!(e && String(e.message || "").indexOf("PIN_MISMATCH") !== -1); }
  function rpc(fn, args) {
    return rawRpc(fn, args).catch(function (e) {
      if (isPinErr(e)) {
        // PIN 변경 직후 아직 날아가던 옛 PIN 요청이면 잠그지 않고 조용히 버린다
        if (!args || args.p_pin === state.pin) {
          lock("PIN이 변경되었거나 일치하지 않습니다. 다시 입력해 주세요.");
        }
      }
      throw e;
    });
  }

  /* ═════════════ PIN 잠금 ═════════════ */
  function setPinErr(text) {
    var e = $("pinErr");
    if (!text) { e.hidden = true; e.textContent = ""; return; }
    e.textContent = text;
    e.hidden = false;
  }
  function pinValue() { return $("pinInput").value.replace(/[^0-9]/g, "").slice(0, 8); }
  function setPinValue(v) {
    $("pinInput").value = v;
    $("btnPinGo").disabled = v.length < 1;
  }
  function showLock(msg) {
    $("app").hidden = true;
    $("lockScreen").hidden = false;
    $("pinInput").classList.remove("has-err");
    setPinValue("");
    setPinErr(msg || "");
    refreshGateBio();
    window.scrollTo(0, 0);
  }
  function lock(msg) {
    state.pin = "";
    try { sessionStorage.removeItem(PIN_KEY); } catch (e) {}
    closeModal();
    // 예약된 저장 타이머 정리
    Object.keys(state.timers).forEach(function (k) { clearTimeout(state.timers[k]); delete state.timers[k]; });
    state.pending = 0;
    state.settings = null;
    state.records = {};
    state.months = {};
    state.children = [];
    state.photos = {};
    state.fp = "";
    state.lastSync = 0;
    $("sheetPaper").innerHTML = "";
    $("childGrid").innerHTML = "";
    showLock(msg || "");
  }
  function lockErr() {
    var el = $("pinInput");
    el.classList.remove("has-err");
    void el.offsetWidth;
    el.classList.add("has-err");
  }

  function submitPin() {
    var pin = pinValue();
    if (pin.length < 4) {
      setPinErr("PIN 4자리 이상을 입력해 주세요.");
      lockErr();
      return;
    }
    setPinErr("");
    var btn = $("btnPinGo");
    btn.disabled = true;
    btn.textContent = "확인 중…";
    rawRpc("compassion_verify_pin", { p_pin: pin }).then(function (ok) {
      if (ok === true) {
        state.pin = pin;
        try { sessionStorage.setItem(PIN_KEY, pin); } catch (e) {}
        enterApp();
      } else {
        setPinErr("PIN이 맞지 않습니다. 다시 입력해 주세요.");
        lockErr();
        setPinValue("");
      }
    }).catch(function () {
      setPinErr("확인하지 못했습니다. 인터넷 연결을 확인해 주세요.");
    }).then(function () {
      btn.disabled = false;
      btn.textContent = "잠금 해제";
    });
  }

  function pressKey(k) {
    if (k === "clear") { setPinValue(pinValue().slice(0, -1)); setPinErr(""); return; }
    if (k === "ok") { submitPin(); return; }
    if (/^[0-9]$/.test(k)) {
      var v = pinValue();
      if (v.length < 8) { setPinValue(v + k); setPinErr(""); }
    }
  }

  document.addEventListener("keydown", function (e) {
    if ($("lockScreen").hidden) {
      if (e.key === "Escape" && !$("modalRoot").hidden) closeModal();
      return;
    }
    if (e.key >= "0" && e.key <= "9") { pressKey(e.key); e.preventDefault(); }
    else if (e.key === "Backspace") { pressKey("clear"); e.preventDefault(); }
    else if (e.key === "Enter") { pressKey("ok"); e.preventDefault(); }
  });

  /* ═════════════ 얼굴 인식(WebAuthn · 이 기기 전용) ═════════════ */
  function bioSupported() {
    return !!(window.PublicKeyCredential && navigator.credentials &&
      typeof navigator.credentials.create === "function" &&
      typeof navigator.credentials.get === "function");
  }
  function bioPlatformCheck() {
    if (!bioSupported() || !window.isSecureContext) return Promise.resolve(false);
    try {
      if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") return Promise.resolve(false);
      return window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then(function (v) { return !!v; }).catch(function () { return false; });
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
    (window.crypto || window.msCrypto).getRandomValues(a);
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
  function saveBio(o) { try { localStorage.setItem(BIO_KEY, JSON.stringify(o)); return true; } catch (e) { return false; } }
  function clearBio() { try { localStorage.removeItem(BIO_KEY); } catch (e) {} }

  function bioErrText(err) {
    var n = err && err.name ? String(err.name) : "";
    if (n === "NotAllowedError" || n === "AbortError") return "얼굴 인식이 취소되었거나 일치하지 않습니다. PIN으로 입력해 주세요.";
    if (n === "NotSupportedError") return "이 기기에서는 얼굴 인식을 사용할 수 없습니다. PIN으로 입력해 주세요.";
    if (n === "SecurityError") return "얼굴 인식은 보안 연결(HTTPS)에서만 사용할 수 있습니다.";
    if (n === "InvalidStateError") return "이 기기에 이미 등록된 인증 정보가 있습니다. 해제 후 다시 등록해 주세요.";
    if (n === "ConstraintError") return "이 기기에 화면 잠금(생체인증)이 설정되어 있어야 등록할 수 있습니다.";
    return "얼굴 인식에 실패했습니다. PIN으로 입력해 주세요.";
  }
  function setBioMsg(text, ok) {
    var m = $("bioMsg");
    if (!m) return;
    if (!text) { m.hidden = true; m.textContent = ""; m.className = "set-msg"; return; }
    m.textContent = text;
    m.className = "set-msg" + (ok ? " ok" : "");
    m.hidden = false;
  }
  function refreshBioSettings() {
    var desc = $("bioDesc"), reg = $("btnBioRegister"), rem = $("btnBioRemove");
    if (!desc) return;
    var bio = loadBio();
    if (bio) {
      desc.textContent = "이 기기에 얼굴 인식이 등록되어 있습니다. 잠금 화면에서 PIN 대신 얼굴 인식으로 열 수 있습니다.";
      reg.hidden = true;
      rem.hidden = false;
      return;
    }
    rem.hidden = true;
    reg.hidden = true;
    bioPlatformCheck().then(function (ok) {
      if (loadBio()) return;
      if (ok) {
        desc.textContent = "이 기기에서 잠금을 풀 때 PIN 대신 얼굴 인식(Face ID / Touch ID / Windows Hello)을 쓸 수 있습니다.";
        reg.hidden = false;
      } else {
        desc.textContent = "이 브라우저·기기에서는 얼굴 인식(생체인증)을 지원하지 않습니다. PIN으로 계속 사용해 주세요.";
      }
    });
  }
  function registerBio() {
    var pin = state.pin;
    if (!pin) return;
    if (!bioSupported() || !window.isSecureContext) { setBioMsg("이 브라우저·기기에서는 얼굴 인식을 지원하지 않습니다."); return; }
    var btn = $("btnBioRegister"), label = btn.textContent;
    setBioMsg("");
    btn.disabled = true; btn.textContent = "얼굴 인식 등록 중…";
    navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: "성애원 컴패션 관리", id: location.hostname },
        user: { id: randomBytes(16), name: "compassion-admin", displayName: "성애원 컴패션 관리자" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
        timeout: 60000,
        attestation: "none"
      }
    }).then(function (cred) {
      if (!cred || !cred.rawId) throw { name: "NotAllowedError" };
      if (!saveBio({ id: b64urlEncode(cred.rawId), pin: pin, addedAt: new Date().toISOString() })) throw { name: "NotSupportedError" };
      refreshBioSettings();
      setBioMsg("이 기기에 얼굴 인식을 등록했습니다.", true);
      toast("얼굴 인식을 등록했습니다.");
    }).catch(function (err) {
      setBioMsg(bioErrText(err));
    }).then(function () {
      btn.disabled = false; btn.textContent = label;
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
    var wrap = $("bioLoginWrap"), sub = $("lockSub"), msg = $("bioGateMsg");
    if (!wrap) return;
    if (msg) { msg.hidden = true; msg.textContent = ""; }
    if (bio && bioSupported()) {
      wrap.hidden = false;
      if (sub) sub.innerHTML = "얼굴 인식으로 열거나 관리자 PIN을 입력해 주세요.";
    } else {
      wrap.hidden = true;
      if (sub) sub.innerHTML = "아동 개인 정보 보호를 위해<br>관리자 PIN을 입력해 주세요.";
    }
    var btn = $("btnBioLogin");
    if (btn) { btn.disabled = false; if ($("btnBioLoginTxt")) $("btnBioLoginTxt").textContent = "얼굴 인식(Face ID)으로 열기"; }
  }
  function bioGateErr(text) {
    var m = $("bioGateMsg");
    if (!m) return;
    if (!text) { m.hidden = true; m.textContent = ""; return; }
    m.textContent = text; m.hidden = false;
  }
  function loginWithBio() {
    var bio = loadBio();
    if (!bio) { refreshGateBio(); return; }
    if (!bioSupported()) { bioGateErr("이 브라우저에서는 얼굴 인식을 사용할 수 없습니다. PIN으로 입력해 주세요."); return; }
    var btn = $("btnBioLogin"), txt = $("btnBioLoginTxt"), old = txt.textContent;
    bioGateErr("");
    btn.disabled = true; txt.textContent = "얼굴 확인 중…";
    function done() { btn.disabled = false; txt.textContent = old; }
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
      txt.textContent = "PIN 확인 중…";
      return rawRpc("compassion_verify_pin", { p_pin: bio.pin }).then(function (ok) { return { ok: ok === true }; },
        function () { return { net: true }; });
    }).then(function (r) {
      if (r.net) { bioGateErr("확인하지 못했습니다. 인터넷 연결을 확인해 주세요."); return; }
      if (r.ok) {
        state.pin = bio.pin;
        try { sessionStorage.setItem(PIN_KEY, bio.pin); } catch (e) {}
        enterApp();
        return;
      }
      clearBio();
      showLock("PIN이 변경되어 얼굴 인식을 다시 등록해 주세요.");
    }).catch(function (err) {
      bioGateErr(bioErrText(err));
    }).then(done);
  }

  /* ═════════════ 데이터 · 동기화 ═════════════ */
  function normalizeSettings(s) {
    s = s || {};
    return {
      org_name: s.org_name || "한국컴패션",
      donor_name: s.donor_name || "사회복지 법인 성애원 (아동자치회)",
      monthly_goal: Number(s.monthly_goal) || 0,
      buildings: Array.isArray(s.buildings) && s.buildings.length ? s.buildings.map(String) : ["A동", "B동", "C동", "D동", "E동", "F동"],
      amount_options: Array.isArray(s.amount_options) && s.amount_options.length ? s.amount_options.map(Number).sort(function (a, b) { return a - b; }) : [0, 5000, 10000, 15000, 20000, 25000, 30000, 50000],
      years: Array.isArray(s.years) && s.years.length ? s.years.map(Number).sort(function (a, b) { return a - b; }) : [2026, 2027]
    };
  }
  function recKey(y, m, b) { return y + "|" + m + "|" + b; }
  function monKey(y, m) { return y + "|" + m; }
  function rec(y, m, b) { return state.records[recKey(y, m, b)] || { checked: false, amount: 0 }; }
  function mon(y, m) { return state.months[monKey(y, m)] || { submitted_date: "", memo: "" }; }

  function applyData(d) {
    var fp = JSON.stringify([d.settings, d.records, d.months, d.children]);
    var changed = fp !== state.fp;
    state.fp = fp;
    state.settings = normalizeSettings(d.settings);
    var recs = {};
    (d.records || []).forEach(function (r) {
      recs[recKey(r.year, r.month, r.building)] = { checked: !!r.checked, amount: Number(r.amount) || 0, updated_at: r.updated_at };
    });
    state.records = recs;
    var mons = {};
    (d.months || []).forEach(function (m) {
      mons[monKey(m.year, m.month)] = { submitted_date: m.submitted_date || "", memo: m.memo || "", updated_at: m.updated_at };
    });
    state.months = mons;
    var keep = {};
    var list = (d.children || []).map(function (c) {
      var obj = {};
      Object.keys(c).forEach(function (k) { obj[k] = c[k]; });
      obj.letters = Array.isArray(c.letters) ? c.letters : [];
      if (obj.has_photo && state.photos[obj.id] && state.photos[obj.id].ver === obj.photo_ver) keep[obj.id] = state.photos[obj.id];
      return obj;
    });
    state.children = list;
    state.photos = keep;
    ensureYear();
    return changed;
  }

  function ensureYear() {
    if (!state.settings) return;
    var years = state.settings.years;
    if (!state.year || years.indexOf(state.year) === -1) {
      // 기본은 가장 최근 연도 (참고 양식처럼 다음 해 확인표가 먼저 보임)
      state.year = years[years.length - 1];
    }
  }

  function updateSyncChip() {
    var chip = $("syncChip"), txt = $("syncChipTxt");
    if (!chip) return;
    chip.classList.remove("is-saving", "is-err");
    if (state.netErr) {
      chip.classList.add("is-err");
      txt.textContent = "연결 오류";
    } else if (state.pending > 0) {
      chip.classList.add("is-saving");
      txt.textContent = "저장 중…";
    } else {
      txt.textContent = "동기화됨 · " + (state.lastSync ? relTime(state.lastSync) : "—");
    }
    var ls = $("setLastSync"), pd = $("setPending");
    if (ls) ls.textContent = fmtDateTime(state.lastSync);
    if (pd) pd.textContent = state.pending + "건";
  }

  function loadAll(initial) {
    if (!state.pin) return Promise.resolve();
    if (state.loadingAll) return Promise.resolve();
    state.loadingAll = true;
    if (initial) updateSyncChip();
    return rpc("compassion_get_all", { p_pin: state.pin }).then(function (d) {
      state.netErr = null;
      var changed = applyData(d);
      state.lastSync = Date.now();
      state.dataVersion++;
      updateSyncChip();
      if (initial) {
        renderAll();
      } else if (changed) {
        var ae = document.activeElement;
        var typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && !ae.classList.contains("chk");
        if (typing) { state.needRender = true; }
        else { renderAll(); }
      }
    }).catch(function (e) {
      if (!isPinErr(e)) {
        state.netErr = e.message || "연결 오류";
        updateSyncChip();
      }
    }).then(function () { state.loadingAll = false; });
  }

  function startPoll() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(function () {
      if (!state.pin || document.hidden) return;
      if (!$("modalRoot").hidden) return;
      if (state.pending > 0 || state.loadingAll) return;
      loadAll(false);
    }, REFRESH_MS);
    setInterval(updateSyncChip, 15000);
  }

  function enterApp() {
    $("lockScreen").hidden = true;
    $("app").hidden = false;
    initViewMode();
    setTab(state.tab || "sheet", true);
    loadAll(true).then(function () {
      if (!state.pollTimer) startPoll();
    });
  }

  function renderAll() {
    renderSheet();
    renderChildren();
    renderSettings();
    updateSyncChip();
  }

  /* ═════════════ 탭 전환 ═════════════ */
  function setTab(tab, skipRender) {
    state.tab = tab;
    var tabs = document.querySelectorAll("#mainTabs .tab");
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute("data-tab") === tab;
      tabs[i].classList.toggle("is-active", on);
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
    }
    ["sheet", "children", "settings"].forEach(function (t) {
      var el = $("tab-" + t);
      if (!el) return;
      el.hidden = t !== tab;
      el.classList.toggle("is-active", t === tab);
    });
    if (tab === "children" && !skipRender) renderChildren();
    if (tab === "settings" && !skipRender) { renderSettings(); refreshBioSettings(); }
    if (tab === "sheet" && !skipRender) renderSheet();
    window.scrollTo(0, 0);
  }

  /* ═════════════ 탭 1: 확인표 ═════════════ */
  function initViewMode() {
    var v = "";
    try { v = localStorage.getItem(VIEW_KEY) || ""; } catch (e) {}
    if (v !== "table" && v !== "card") v = window.innerWidth < 800 ? "card" : "table";
    state.viewMode = v;
  }
  function setViewMode(v) {
    state.viewMode = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch (e) {}
    var btns = document.querySelectorAll("#viewToggle button");
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle("is-active", btns[i].getAttribute("data-view") === v);
    var paper = $("sheetPaper");
    if (paper) paper.classList.toggle("mode-card", v === "card");
  }

  function optionList(base, cur) {
    var arr = (base || []).slice();
    if (arr.indexOf(cur) === -1) arr.push(cur);
    arr.sort(function (a, b) { return a - b; });
    return arr;
  }
  function amountOptionsHtml(base, cur) {
    return optionList(base, cur).map(function (v) {
      return '<option value="' + v + '"' + (v === cur ? " selected" : "") + ">" + (v === 0 ? "선택 안 함" : won(v)) + "</option>";
    }).join("");
  }

  function renderYearTabs() {
    var el = $("yearTabs");
    if (!state.settings) return;
    el.innerHTML = state.settings.years.map(function (y) {
      return '<button type="button" class="year-chip' + (y === state.year ? " is-active" : "") + '" data-year="' + y + '" role="tab" aria-selected="' + (y === state.year) + '">' +
        "<b>" + y + "년</b><small>컴패션 비 확인표</small></button>";
    }).join("") + '<button type="button" class="year-chip add" data-act="add-year">+ 연도 추가</button>';
  }

  function renderSheet() {
    if (!state.settings) return;
    ensureYear();
    renderYearTabs();
    setViewMode(state.viewMode);

    var y = state.year, S = state.settings, blds = S.buildings;
    var n = blds.length;
    var bWidth = ((100 - 8.4 - 9.6 - 18.5) / n).toFixed(3);
    var colgroup = '<colgroup><col class="c-month">' + blds.map(function () { return '<col style="width:' + bWidth + '%">'; }).join("") +
      '<col class="c-sum"><col class="c-date"></colgroup>';

    var rowsHtml = "";
    for (var m = 1; m <= 12; m++) {
      var mTotal = 0, mChecks = 0;
      var chkTds = "", amtTds = "";
      blds.forEach(function (b) {
        var r = rec(y, m, b);
        mTotal += r.amount || 0;
        if (r.checked) mChecks++;
        chkTds += '<td class="bcell"><input type="checkbox" class="chk" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '"' + (r.checked ? " checked" : "") + ' aria-label="' + esc(b) + " " + m + '월 확인"></td>';
        amtTds += '<td class="bcell"><select class="amt-sel' + (r.amount ? "" : " is-zero") + '" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '" aria-label="' + esc(b) + " " + m + '월 금액">' + amountOptionsHtml(S.amount_options, r.amount) +
          '</select><span class="print-only amt-print' + (r.amount ? "" : " is-zero") + '">' + (r.amount ? won(r.amount) : "&nbsp;") + "</span></td>";
      });
      var mo = mon(y, m);
      rowsHtml +=
        '<tr class="row-check"><th class="mcell">' + m + "월</th>" + chkTds +
        '<td class="sumcell" rowspan="2" data-sum="' + m + '">' + won(mTotal) + "</td>" +
        '<td class="datecell" rowspan="2"><input type="date" class="date-in" data-y="' + y + '" data-m="' + m + '" value="' + esc(mo.submitted_date || "") + '" aria-label="' + m + '월 제출일자">' +
        '<span class="print-only date-print">' + esc(mo.submitted_date || "") + "</span></td></tr>" +
        '<tr class="row-amt"><th class="mcell-amt">금액</th>' + amtTds + "</tr>";
    }

    var cardsHtml = "";
    for (var cm = 1; cm <= 12; cm++) {
      var cTotal = 0, cChecks = 0, cRows = "";
      blds.forEach(function (b) {
        var r = rec(y, cm, b);
        cTotal += r.amount || 0;
        if (r.checked) cChecks++;
        cRows += '<div class="mc-row"><input type="checkbox" class="chk" data-y="' + y + '" data-m="' + cm + '" data-b="' + esc(b) + '"' + (r.checked ? " checked" : "") + ' aria-label="' + esc(b) + " " + cm + '월 확인">' +
          '<span class="mc-bname">' + esc(b) + '</span><select class="amt-sel' + (r.amount ? "" : " is-zero") + '" data-y="' + y + '" data-m="' + cm + '" data-b="' + esc(b) + '" aria-label="' + esc(b) + " " + cm + '월 금액">' + amountOptionsHtml(S.amount_options, r.amount) + "</select></div>";
      });
      var cmo = mon(y, cm);
      cardsHtml +=
        '<section class="month-card" data-mc="' + cm + '">' +
        '<div class="mc-head"><div class="mc-month"><b>' + cm + '월</b><span class="mc-sum" data-csum="' + cm + '">' + won(cTotal) + '</span><span class="mc-count" data-ccount="' + cm + '">확인 ' + cChecks + "건</span></div></div>" +
        '<div class="mc-body">' + cRows + "</div>" +
        '<div class="mc-foot"><label>제출일자 <input type="date" class="date-in" data-y="' + y + '" data-m="' + cm + '" value="' + esc(cmo.submitted_date || "") + '" aria-label="' + cm + '월 제출일자"></label>' +
        '<label class="mc-memo">메모 <input type="text" class="memo-in" data-y="' + y + '" data-m="' + cm + '" maxlength="1000" value="' + esc(cmo.memo || "") + '" placeholder="선택" aria-label="' + cm + '월 메모"></label></div>' +
        "</section>";
    }

    var goalYear = (S.monthly_goal || 0) * 12;
    var html =
      '<div class="paper-head"><h2 class="paper-year">' + y + '년</h2><h3 class="paper-title">성애원 컴패션 비 확인표</h3></div>' +
      '<table class="info-tbl"><colgroup>' + colgroup.replace("<colgroup>", "").replace("</colgroup>", "") + "</colgroup>" +
      "<tbody>" +
      "<tr><th>기관</th><td colspan=\"3\">" + esc(S.org_name) + "</td><th colspan=\"2\">기부자명</th><td colspan=\"3\">" + esc(S.donor_name) + "</td></tr>" +
      "<tr class=\"info-row2\"><th>매월 기부금</th><td colspan=\"8\">매월_" + Number(S.monthly_goal || 0).toLocaleString("ko-KR") + "원</td></tr>" +
      "</tbody></table>" +
      '<div class="sheet-tbl-wrap"><table class="sheet-tbl">' + colgroup +
      "<thead><tr><th>월</th>" + blds.map(function (b) { return "<th>" + esc(b) + "</th>"; }).join("") + "<th>합계</th><th>제출일자</th></tr></thead>" +
      "<tbody>" + rowsHtml + "</tbody></table></div>" +
      '<div class="month-cards">' + cardsHtml + "</div>" +
      '<div class="paper-foot">' +
      '<div class="foot-top"><div class="foot-label">연간 합계</div><div class="foot-total" data-ytotal>0원</div>' +
      '<div class="foot-goal">연간 목표 <b data-ygoal>' + won(goalYear) + '</b></div>' +
      '<div class="foot-rate-wrap"><div class="foot-bar"><i data-ybar style="width:0%"></i></div><span class="foot-rate" data-yrate>0%</span></div></div>' +
      '<div class="foot-stats"><span>확인 <b data-ychecks>0</b>건</span><span>제출 완료 <b data-ysubmits>0</b>/12개월</span><span>연간 목표 <b data-ygoal2>' + won(goalYear) + "</b> (매월 " + won(S.monthly_goal) + " × 12)</span></div>" +
      "</div>";

    var paper = $("sheetPaper");
    paper.innerHTML = html;
    paper.classList.toggle("mode-card", state.viewMode === "card");
    refreshSheetDerived();
  }

  function setAll(sel, text) {
    var els = document.querySelectorAll(sel);
    for (var i = 0; i < els.length; i++) els[i].textContent = text;
  }

  function refreshSheetDerived() {
    if (!state.settings || !state.year) return;
    var y = state.year, S = state.settings, blds = S.buildings;
    var yTotal = 0, yChecks = 0, ySubmits = 0;
    for (var m = 1; m <= 12; m++) {
      var mt = 0, mc = 0;
      blds.forEach(function (b) {
        var r = rec(y, m, b);
        mt += r.amount || 0;
        if (r.checked) mc++;
      });
      yTotal += mt; yChecks += mc;
      if (mon(y, m).submitted_date) ySubmits++;
      setAll('[data-sum="' + m + '"]', won(mt));
      setAll('[data-csum="' + m + '"]', won(mt));
      setAll('[data-ccount="' + m + '"]', "확인 " + mc + "건");
    }
    var goal = (S.monthly_goal || 0) * 12;
    var pct = goal > 0 ? Math.round(yTotal / goal * 100) : 0;
    setAll("[data-ytotal]", won(yTotal));
    setAll("[data-ygoal]", won(goal));
    setAll("[data-ygoal2]", won(goal));
    setAll("[data-yrate]", pct + "%");
    setAll("[data-ychecks]", String(yChecks));
    setAll("[data-ysubmits]", String(ySubmits));
    var bars = document.querySelectorAll("[data-ybar]");
    for (var i = 0; i < bars.length; i++) bars[i].style.width = Math.max(0, Math.min(100, pct)) + "%";
  }

  function syncCellInputs(y, m, b) {
    var r = rec(y, m, b);
    var inputs = document.querySelectorAll(".chk");
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      if (el.dataset.y === String(y) && el.dataset.m === String(m) && el.dataset.b === b) el.checked = !!r.checked;
    }
    var sels = document.querySelectorAll(".amt-sel");
    for (var j = 0; j < sels.length; j++) {
      var s = sels[j];
      if (s.dataset.y === String(y) && s.dataset.m === String(m) && s.dataset.b === b) {
        s.value = String(r.amount || 0);
        s.classList.toggle("is-zero", !r.amount);
      }
    }
    // 인쇄 전용 금액 표시 갱신 (양식 표)
    var td = document.querySelector('.row-amt .amt-sel[data-y="' + y + '"][data-m="' + m + '"][data-b="' + cssEsc(b) + '"]');
    if (td && td.parentNode) {
      var span = td.parentNode.querySelector(".amt-print");
      if (span) {
        span.textContent = r.amount ? won(r.amount) : "\u00a0";
        span.classList.toggle("is-zero", !r.amount);
      }
    }
  }
  function cssEsc(s) { return String(s).replace(/["\\]/g, "\\$&"); }

  function syncDateInputs(y, m) {
    var mo = mon(y, m);
    var ins = document.querySelectorAll(".date-in");
    for (var i = 0; i < ins.length; i++) {
      if (ins[i].dataset.y === String(y) && ins[i].dataset.m === String(m)) ins[i].value = mo.submitted_date || "";
    }
    var cell = document.querySelector('.sheet-tbl .date-in[data-y="' + y + '"][data-m="' + m + '"]');
    if (cell && cell.parentNode) {
      var sp = cell.parentNode.querySelector(".date-print");
      if (sp) sp.textContent = mo.submitted_date || "";
    }
  }

  function queueSaveRecord(y, m, b) {
    var k = "r:" + recKey(y, m, b);
    if (!state.timers[k]) state.pending++;
    clearTimeout(state.timers[k]);
    state.timers[k] = setTimeout(function () {
      delete state.timers[k];
      var r = rec(y, m, b);
      rpc("compassion_save_record", {
        p_pin: state.pin, p_year: Number(y), p_month: Number(m), p_building: b,
        p_checked: !!r.checked, p_amount: r.amount || 0
      }).then(function (row) {
        if (row && row.updated_at) r.updated_at = row.updated_at;
        state.netErr = null;
      }).catch(function (e) {
        if (!isPinErr(e)) toast("확인표를 저장하지 못했습니다. " + e.message, true);
      }).then(function () {
        state.pending = Math.max(0, state.pending - 1);
        state.lastSync = Date.now();
        updateSyncChip();
      });
    }, 320);
    updateSyncChip();
  }

  function queueSaveMonth(y, m) {
    var k = "m:" + monKey(y, m);
    if (!state.timers[k]) state.pending++;
    clearTimeout(state.timers[k]);
    state.timers[k] = setTimeout(function () {
      delete state.timers[k];
      var mo = mon(y, m);
      rpc("compassion_save_month", {
        p_pin: state.pin, p_year: Number(y), p_month: Number(m),
        p_submitted_date: mo.submitted_date || "", p_memo: mo.memo || ""
      }).then(function (row) {
        if (row) mo.updated_at = row.updated_at;
        state.netErr = null;
      }).catch(function (e) {
        if (!isPinErr(e)) toast("제출일자를 저장하지 못했습니다. " + e.message, true);
      }).then(function () {
        state.pending = Math.max(0, state.pending - 1);
        state.lastSync = Date.now();
        updateSyncChip();
      });
    }, 320);
    updateSyncChip();
  }

  function onSheetChange(e) {
    var t = e.target;
    if (t.classList.contains("chk")) {
      var y = +t.dataset.y, m = +t.dataset.m, b = t.dataset.b;
      var k = recKey(y, m, b);
      var r = state.records[k] || (state.records[k] = { checked: false, amount: 0 });
      r.checked = t.checked;
      syncCellInputs(y, m, b);
      refreshSheetDerived();
      queueSaveRecord(y, m, b);
    } else if (t.classList.contains("amt-sel")) {
      var ay = +t.dataset.y, am = +t.dataset.m, ab = t.dataset.b;
      var ak = recKey(ay, am, ab);
      var ar = state.records[ak] || (state.records[ak] = { checked: false, amount: 0 });
      ar.amount = parseInt(t.value, 10) || 0;
      syncCellInputs(ay, am, ab);
      refreshSheetDerived();
      queueSaveRecord(ay, am, ab);
    } else if (t.classList.contains("date-in")) {
      var dy = +t.dataset.y, dm = +t.dataset.m;
      var dk = monKey(dy, dm);
      var dmo = state.months[dk] || (state.months[dk] = { submitted_date: "", memo: "" });
      dmo.submitted_date = t.value || "";
      syncDateInputs(dy, dm);
      refreshSheetDerived();
      queueSaveMonth(dy, dm);
    } else if (t.classList.contains("memo-in")) {
      var my = +t.dataset.y, mm = +t.dataset.m;
      var mk = monKey(my, mm);
      var mmo = state.months[mk] || (state.months[mk] = { submitted_date: "", memo: "" });
      mmo.memo = t.value || "";
      queueSaveMonth(my, mm);
    }
  }

  /* ── CSV ── */
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    if (!state.settings || !state.year) return;
    var y = state.year, S = state.settings, blds = S.buildings;
    var rows = [];
    rows.push([y + "년 성애원 컴패션 비 확인표"]);
    rows.push(["기관", S.org_name]);
    rows.push(["기부자명", S.donor_name]);
    rows.push(["매월 기부금", S.monthly_goal]);
    rows.push([]);
    var head = ["월"];
    blds.forEach(function (b) { head.push(b + " 확인"); head.push(b + " 금액"); });
    head.push("합계", "제출일자", "메모");
    rows.push(head);
    var yearTotal = 0, yearChecks = 0;
    for (var m = 1; m <= 12; m++) {
      var row = [m + "월"], total = 0;
      blds.forEach(function (b) {
        var r = rec(y, m, b);
        row.push(r.checked ? "O" : "");
        row.push(r.amount || 0);
        total += r.amount || 0;
        if (r.checked) yearChecks++;
      });
      yearTotal += total;
      var mo = mon(y, m);
      row.push(total, mo.submitted_date || "", mo.memo || "");
      rows.push(row);
    }
    var foot = ["연간 합계"];
    blds.forEach(function () { foot.push(""); foot.push(""); });
    foot.push(yearTotal, "", "");
    rows.push(foot);

    var csv = "\uFEFF" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "성애원_컴패션_비확인표_" + y + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
    toast(y + "년 확인표를 CSV로 내보냈습니다.");
  }

  function printSheet() {
    document.body.classList.remove("print-child");
    window.print();
  }

  function openYearModal() {
    var next = Math.min(2100, Math.max.apply(null, state.settings.years) + 1);
    openModal(
      '<div class="modal-head"><h2>연도 추가</h2><button class="modal-close" data-close aria-label="닫기">×</button></div>' +
      '<div class="modal-body"><p class="set-hint">새 연도의 ‘성애원 컴패션 비 확인표’가 추가됩니다.</p>' +
      '<label class="field"><span>추가할 연도</span><input id="ymYear" type="number" min="2000" max="2100" value="' + next + '" inputmode="numeric"></label></div>' +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn primary" data-act="add">추가</button></div>'
    );
    state.modalAct = function (act) { if (act === "add") submitYearModal(); };
    setTimeout(function () { var el = $("ymYear"); if (el) { el.focus(); el.select(); } }, 40);
  }
  function submitYearModal() {
    var inp = $("ymYear");
    var v = Number(String(inp.value).trim());
    if (!inp.value || !isFinite(v) || Math.floor(v) !== v || v < 2000 || v > 2100) { toast("연도를 2000~2100 사이 숫자로 입력해 주세요.", true); return; }
    if (state.settings.years.indexOf(v) !== -1) { toast("이미 있는 연도입니다.", true); return; }
    if (state.settings.years.length >= 20) { toast("연도는 최대 20개까지 둘 수 있습니다.", true); return; }
    var years = state.settings.years.concat([v]);
    var prevYear = state.year;
    state.year = v;
    saveSettingsPatch({ years: years }, v + "년을 추가했습니다.").then(function (ok) {
      if (!ok) { state.year = prevYear; return; }
      state.year = v;
      closeModal();
      renderSheet();
      renderSettings();
    });
  }

  /* ═════════════ 탭 2: 아동 개인 정보 ═════════════ */
  function photoHtml(id, hasPhoto, name) {
    return '<img data-photo-id="' + id + '" alt=""' + (hasPhoto ? "" : " hidden") + ">" +
      '<span data-photoph="' + id + '"' + (hasPhoto ? " hidden" : "") + ">" + esc((name || "?").slice(0, 1)) + "</span>";
  }
  function paintPhoto(id) {
    var p = state.photos[id];
    var data = p && p.data ? p.data : "";
    var imgs = document.querySelectorAll("img[data-photo-id]");
    for (var i = 0; i < imgs.length; i++) {
      if (imgs[i].getAttribute("data-photo-id") !== id) continue;
      if (data) { imgs[i].src = data; imgs[i].hidden = false; } else { imgs[i].removeAttribute("src"); imgs[i].hidden = true; }
    }
    var phs = document.querySelectorAll("[data-photoph]");
    for (var j = 0; j < phs.length; j++) {
      if (phs[j].getAttribute("data-photoph") === id) phs[j].hidden = !!data;
    }
  }
  function ensurePhoto(child) {
    if (!child || !child.has_photo || !child.id) return;
    var p = state.photos[child.id];
    if (p && p.ver === child.photo_ver) { paintPhoto(child.id); return; }
    if (state.photoLoading[child.id]) return;
    state.photoLoading[child.id] = true;
    var ver = child.photo_ver;
    rpc("compassion_get_photo", { p_pin: state.pin, p_id: child.id }).then(function (data) {
      delete state.photoLoading[child.id];
      state.photos[child.id] = { ver: ver, data: data || "" };
      paintPhoto(child.id);
    }).catch(function (e) {
      delete state.photoLoading[child.id];
      if (!isPinErr(e)) console.warn("photo load failed", e);
    });
  }

  function childCardHtml(c) {
    var age = calcAge(c.birth_date);
    var meta = [c.country, age != null ? "만 " + age + "세" : "", c.gender].filter(Boolean).join(" · ");
    var sub = [c.school, c.hobby].filter(Boolean).join(" · ");
    return '<button type="button" class="child-card" data-child="' + c.id + '">' +
      '<div class="cc-photo">' + photoHtml(c.id, c.has_photo, c.name) + "</div>" +
      '<div class="cc-body"><div class="cc-top"><h3 class="cc-name">' + esc(c.name) + '</h3><span class="badge ' + (c.status === "후원중" ? "st-active" : "st-end") + '">' + esc(c.status) + "</span></div>" +
      '<p class="cc-code">' + esc(c.child_code || "아동번호 미입력") + "</p>" +
      '<p class="cc-meta">' + esc(meta || "국가·생년월일 미입력") + "</p>" +
      (sub ? '<p class="cc-sub">' + esc(sub) + "</p>" : "") +
      "</div></button>";
  }

  function renderChildren() {
    var list = state.children;
    var active = list.filter(function (c) { return c.status === "후원중"; }).length;
    var sumEl = $("childrenSummary");
    if (sumEl) sumEl.textContent = "전체 " + list.length + "명 · 후원중 " + active + "명 · 종료 " + (list.length - active) + "명";

    var q = state.childQuery.trim().toLowerCase();
    var f = state.childFilter;
    var filtered = list.filter(function (c) {
      if (f !== "전체" && c.status !== f) return false;
      if (!q) return true;
      return [c.name, c.child_code, c.country, c.school, c.hobby].join(" ").toLowerCase().indexOf(q) !== -1;
    });
    filtered.sort(function (a, b) {
      if (a.status !== b.status) return a.status === "후원중" ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""), "ko");
    });

    var grid = $("childGrid"), empty = $("childEmpty");
    grid.innerHTML = filtered.map(childCardHtml).join("");
    var showEmpty = filtered.length === 0;
    empty.hidden = !showEmpty;
    if (showEmpty) {
      if (list.length === 0) {
        $("childEmptyTitle").textContent = "등록된 아동이 없습니다";
        $("childEmptySub").textContent = "‘아동 등록’ 버튼을 눌러 첫 아동을 등록해 주세요.";
        $("btnAddChild2").hidden = false;
      } else {
        $("childEmptyTitle").textContent = "검색 결과가 없습니다";
        $("childEmptySub").textContent = "검색어나 상태 필터를 바꿔 보세요.";
        $("btnAddChild2").hidden = true;
      }
    }
    filtered.forEach(function (c) { if (c.has_photo) ensurePhoto(c); });
  }

  function openDetail(id) {
    var c = state.children.find(function (x) { return x.id === id; });
    if (!c) return;
    var age = calcAge(c.birth_date);
    var letters = (c.letters || []).slice().sort(function (a, b) { return String(b.date || "").localeCompare(String(a.date || "")); });
    function row(label, val) { return "<dt>" + esc(label) + "</dt><dd>" + (val ? esc(val) : "—") + "</dd>"; }
    var html =
      '<div class="modal-head"><h2>' + esc(c.name) + ' <span class="badge ' + (c.status === "후원중" ? "st-active" : "st-end") + '">' + esc(c.status) + '</span></h2><button type="button" class="modal-close" data-close aria-label="닫기">×</button></div>' +
      '<div class="modal-body">' +
      '<div class="detail-top">' +
      '<div class="detail-photo">' + photoHtml(c.id, c.has_photo, c.name) + "</div>" +
      '<div class="detail-info"><h3>' + esc(c.name) + '</h3><p class="detail-code">' + esc(c.child_code || "컴패션 아동번호 미입력") + "</p>" +
      '<dl class="info-grid">' +
      row("국가/지역", c.country) +
      row("생년월일", c.birth_date ? c.birth_date + (age != null ? " (만 " + age + "세)" : "") : "") +
      row("성별", c.gender) +
      row("학교/학년", c.school) +
      row("좋아하는 것", c.hobby) +
      row("후원 시작일", c.start_date) +
      row("등록일", (c.created_at || "").slice(0, 10)) +
      "</dl></div></div>" +
      (c.memo ? '<h4 class="detail-sec-title">메모</h4><p class="detail-memo">' + esc(c.memo) + "</p>" : "") +
      '<h4 class="detail-sec-title">편지 기록 <span style="font-weight:600;font-size:12px;color:#7c8fa9">' + letters.length + "건</span></h4>" +
      (letters.length ?
        '<div class="letter-list">' + letters.map(function (l) {
          return '<div class="letter-item"><span class="letter-date">' + esc(l.date || "날짜 없음") + '</span><p class="letter-text">' + esc(l.content || "") + "</p></div>";
        }).join("") + "</div>"
        : '<p class="no-letters">아직 기록된 편지가 없습니다. ‘수정’에서 추가할 수 있어요.</p>') +
      "</div>" +
      '<div class="modal-foot"><button type="button" class="btn danger" data-act="delete">삭제</button><span class="spacer"></span>' +
      '<button type="button" class="btn ghost" data-act="print">프로필 인쇄</button>' +
      '<button type="button" class="btn primary" data-act="edit">수정</button></div>';

    openModal(html, "modal-wide");
    state.modalAct = function (act) {
      if (act === "edit") openChildForm(c);
      else if (act === "print") printChild(c.id);
      else if (act === "delete") confirmDeleteChild(c);
    };
    if (c.has_photo) ensurePhoto(c);
    paintPhoto(c.id);
  }

  function confirmDeleteChild(c) {
    confirmModal({
      title: "아동 정보 삭제",
      message: "‘" + esc(c.name) + "’ 아동의 정보·사진·편지 기록을 모두 삭제할까요?<br>삭제하면 되돌릴 수 없습니다.",
      okLabel: "삭제",
      danger: true
    }).then(function (ok) {
      if (!ok) { openDetail(c.id); return; }
      rpc("compassion_delete_child", { p_pin: state.pin, p_id: c.id }).then(function () {
        state.children = state.children.filter(function (x) { return x.id !== c.id; });
        delete state.photos[c.id];
        closeModal();
        renderChildren();
        toast("아동 정보를 삭제했습니다.");
      }).catch(function (e) {
        if (!isPinErr(e)) toast("삭제하지 못했습니다. " + e.message, true);
      });
    });
  }

  function fileToResizedDataUrl(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) { reject(new Error("이미지 파일만 선택할 수 있습니다.")); return; }
      if (file.size > 15 * 1024 * 1024) { reject(new Error("사진 파일이 너무 큽니다(15MB 이하).")); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("사진을 읽지 못했습니다.")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("사진 형식이 올바르지 않습니다.")); };
        img.onload = function () {
          try {
            var max = PHOTO_MAX, q = PHOTO_QUALITY, data = "";
            for (var attempt = 0; attempt < 5; attempt++) {
              var scale = Math.min(1, max / Math.max(img.width, img.height));
              var w = Math.max(1, Math.round(img.width * scale));
              var h = Math.max(1, Math.round(img.height * scale));
              var canvas = document.createElement("canvas");
              canvas.width = w; canvas.height = h;
              var ctx = canvas.getContext("2d");
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              data = canvas.toDataURL("image/jpeg", q);
              if (data.length <= PHOTO_MAX_CHARS) break;
              max = Math.round(max * 0.8);
              q = Math.max(0.5, q - 0.08);
            }
            if (data.length > PHOTO_MAX_CHARS) { reject(new Error("사진을 줄이지 못했습니다. 다른 사진을 선택해 주세요.")); return; }
            resolve(data);
          } catch (e) { reject(new Error("사진을 처리하지 못했습니다.")); }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function letterRowHtml(l) {
    return '<div class="letter-edit-row"><input type="date" class="le-date" value="' + esc(l.date || "") + '" aria-label="편지 날짜">' +
      '<textarea class="le-text" maxlength="3000" placeholder="주고받은 편지 내용" aria-label="편지 내용">' + esc(l.content || "") + "</textarea>" +
      '<button type="button" class="mini-x le-del" aria-label="편지 기록 삭제">×</button></div>';
  }

  function openChildForm(child) {
    var finish = function () {
      var c = child ? JSON.parse(JSON.stringify(child)) : {
        id: null, name: "", child_code: "", country: "", birth_date: "", gender: "", school: "", hobby: "",
        start_date: "", status: "후원중", memo: "", letters: []
      };
      if (!Array.isArray(c.letters)) c.letters = [];
      var cached = c.id && state.photos[c.id] ? state.photos[c.id].data : "";
      var formPhoto = cached || "";
      var formPhotoChanged = false;
      var formStatus = c.status === "종료" ? "종료" : "후원중";
      var genders = ["여", "남", "기타"];
      if (c.gender && genders.indexOf(c.gender) === -1) genders.push(c.gender);

      var html =
        '<div class="modal-head"><h2>' + (c.id ? "아동 정보 수정" : "아동 등록") + '</h2><button type="button" class="modal-close" data-close aria-label="닫기">×</button></div>' +
        '<div class="modal-body">' +
        '<div class="photo-edit"><div class="photo-prev" id="cfPrev">' +
        (formPhoto ? '<img src="' + formPhoto + '" alt="">' : "<span>" + esc((c.name || "?").slice(0, 1)) + "</span>") + "</div>" +
        '<div class="photo-actions"><label class="btn ghost file-btn">사진 ' + (formPhoto ? "변경" : "선택") + '<input id="cfPhoto" type="file" accept="image/*"></label>' +
        '<button type="button" class="btn ghost" id="cfPhotoDel"' + (formPhoto ? "" : " hidden") + ">사진 삭제</button>" +
        "<small>사진은 자동으로 600px 이하 JPEG 로 줄여<br>PIN 잠금 뒤에만 보관됩니다.</small></div></div>" +
        '<div class="form-grid">' +
        '<label class="field span2"><span>아동 이름 *</span><input id="cfName" type="text" maxlength="80" value="' + esc(c.name) + '" autocomplete="off" placeholder="이름"></label>' +
        '<label class="field"><span>컴패션 아동번호</span><input id="cfCode" type="text" maxlength="40" value="' + esc(c.child_code) + '" placeholder="예: KE-0123-0456" autocomplete="off"></label>' +
        '<label class="field"><span>국가 / 지역</span><input id="cfCountry" type="text" maxlength="60" value="' + esc(c.country) + '" placeholder="예: 케냐" autocomplete="off"></label>' +
        '<label class="field"><span>생년월일</span><input id="cfBirth" type="date" value="' + esc(c.birth_date) + '"></label>' +
        '<label class="field"><span>성별</span><select id="cfGender"><option value="">선택 안 함</option>' +
        genders.map(function (g) { return '<option value="' + esc(g) + '"' + (c.gender === g ? " selected" : "") + ">" + esc(g) + "</option>"; }).join("") + "</select></label>" +
        '<label class="field"><span>학교 / 학년</span><input id="cfSchool" type="text" maxlength="100" value="' + esc(c.school) + '" placeholder="예: ○○초등학교 4학년" autocomplete="off"></label>' +
        '<label class="field"><span>좋아하는 것 / 취미</span><input id="cfHobby" type="text" maxlength="300" value="' + esc(c.hobby) + '" placeholder="예: 축구, 그림 그리기" autocomplete="off"></label>' +
        '<label class="field"><span>후원 시작일</span><input id="cfStart" type="date" value="' + esc(c.start_date) + '"></label>' +
        '<div class="field"><span>상태</span><div class="status-seg" id="cfStatus">' +
        '<button type="button" data-st="후원중" class="' + (formStatus === "후원중" ? "is-active" : "") + '">후원중</button>' +
        '<button type="button" data-st="종료" class="' + (formStatus === "종료" ? "is-active" : "") + '">종료</button></div></div>' +
        '<label class="field span2"><span>메모</span><textarea id="cfMemo" maxlength="5000" placeholder="연락·특이사항 등">' + esc(c.memo) + "</textarea></label>" +
        "</div>" +
        '<div class="letters-edit"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 8px">' +
        '<span style="font-size:13px;font-weight:800;color:#14233c">편지 기록</span>' +
        '<button type="button" class="btn ghost" id="cfAddLetter" style="min-height:34px;font-size:12.5px">+ 편지 기록 추가</button></div>' +
        '<div id="cfLetters">' + c.letters.map(letterRowHtml).join("") + "</div></div>" +
        "</div>" +
        '<div class="modal-foot"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn primary" data-act="save" id="cfSave">저장</button></div>';

      openModal(html, "modal-form");

      // 사진 선택
      $("cfPhoto").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0];
        if (!f) return;
        fileToResizedDataUrl(f).then(function (data) {
          formPhoto = data;
          formPhotoChanged = true;
          $("cfPrev").innerHTML = '<img src="' + data + '" alt="">';
          $("cfPhotoDel").hidden = false;
          toast("사진을 준비했습니다. ‘저장’을 눌러 반영해 주세요.");
        }).catch(function (err) { toast(err.message, true); });
      });
      $("cfPhotoDel").addEventListener("click", function () {
        formPhoto = "";
        formPhotoChanged = true;
        $("cfPrev").innerHTML = "<span>" + esc(($("cfName").value.trim() || "?").slice(0, 1)) + "</span>";
        $("cfPhotoDel").hidden = true;
      });
      // 상태 세그먼트
      $("cfStatus").addEventListener("click", function (ev) {
        var b = ev.target.closest("button[data-st]");
        if (!b) return;
        formStatus = b.getAttribute("data-st");
        var all = $("cfStatus").querySelectorAll("button");
        for (var i = 0; i < all.length; i++) all[i].classList.toggle("is-active", all[i] === b);
      });
      // 편지 추가·삭제
      $("cfAddLetter").addEventListener("click", function () {
        $("cfLetters").insertAdjacentHTML("afterbegin", letterRowHtml({ date: "", content: "" }));
        var first = $("cfLetters").querySelector(".le-text");
        if (first) first.focus();
      });
      $("cfLetters").addEventListener("click", function (ev) {
        var del = ev.target.closest(".le-del");
        if (del) { var row = del.closest(".letter-edit-row"); if (row) row.remove(); }
      });

      state.modalAct = function (act) {
        if (act !== "save") return;
        var name = $("cfName").value.trim();
        if (!name) { toast("아동 이름을 입력해 주세요.", true); $("cfName").focus(); return; }
        var letters = [];
        var rows = $("cfLetters").querySelectorAll(".letter-edit-row");
        for (var i = 0; i < rows.length; i++) {
          var content = rows[i].querySelector(".le-text").value.trim();
          var date = rows[i].querySelector(".le-date").value || "";
          if (!content && !date) continue;
          if (!content) continue;
          letters.push({ id: uid(), date: date, content: content });
        }
        var payload = {
          id: c.id || null,
          name: name,
          child_code: $("cfCode").value.trim(),
          country: $("cfCountry").value.trim(),
          birth_date: $("cfBirth").value || "",
          gender: $("cfGender").value || "",
          school: $("cfSchool").value.trim(),
          hobby: $("cfHobby").value.trim(),
          start_date: $("cfStart").value || "",
          status: formStatus,
          memo: $("cfMemo").value || "",
          letters: letters,
          photo_data: formPhoto || ""
        };
        var btn = $("cfSave");
        btn.disabled = true; btn.textContent = "저장 중…";
        rpc("compassion_save_child", { p_pin: state.pin, p_child: payload }).then(function (res) {
          var summary = {};
          Object.keys(res).forEach(function (k) { summary[k] = res[k]; });
          summary.letters = Array.isArray(res.letters) ? res.letters : [];
          var idx = -1;
          for (var j = 0; j < state.children.length; j++) if (state.children[j].id === res.id) { idx = j; break; }
          if (idx >= 0) state.children[idx] = summary; else state.children.push(summary);
          if (formPhoto) state.photos[res.id] = { ver: res.photo_ver, data: formPhoto };
          else delete state.photos[res.id];
          closeModal();
          renderChildren();
          openDetail(res.id);
          toast(c.id ? "아동 정보를 수정했습니다." : "아동을 등록했습니다.");
        }).catch(function (e) {
          btn.disabled = false; btn.textContent = "저장";
          if (!isPinErr(e)) toast("저장하지 못했습니다. " + e.message, true);
        });
      };
    };

    if (child && child.has_photo) {
      var cached = state.photos[child.id];
      if (cached && cached.ver === child.photo_ver) finish();
      else {
        rawRpc("compassion_get_photo", { p_pin: state.pin, p_id: child.id }).then(function (data) {
          state.photos[child.id] = { ver: child.photo_ver, data: data || "" };
          finish();
        }).catch(function (e) {
          if (!isPinErr(e)) toast("사진을 불러오지 못했습니다. " + e.message, true);
          finish();
        });
      }
    } else {
      finish();
    }
  }

  function printChild(id) {
    var c = state.children.find(function (x) { return x.id === id; });
    if (!c) return;
    var age = calcAge(c.birth_date);
    var photo = state.photos[id] && state.photos[id].data ? state.photos[id].data : "";
    var letters = (c.letters || []).slice().sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || "")); });
    var today = new Date();
    var todayStr = today.getFullYear() + "-" + pad2(today.getMonth() + 1) + "-" + pad2(today.getDate());
    function row(k, v) { return "<tr><th>" + esc(k) + "</th><td>" + (v ? esc(v) : "—") + "</td></tr>"; }
    var html =
      '<div class="cp-sheet">' +
      '<div class="cp-head"><div><p>성애원 아동자치회 · 한국컴패션</p><h2>후원 아동 프로필</h2></div><span>출력일 ' + todayStr + "</span></div>" +
      '<div class="cp-main"><div class="cp-photo">' + (photo ? '<img src="' + photo + '" alt="">' : esc((c.name || "?").slice(0, 1))) + "</div>" +
      '<table class="cp-info"><tbody>' +
      '<tr><th>이름</th><td class="cp-name-row">' + esc(c.name) + " (" + esc(c.status) + ")</td></tr>" +
      row("컴패션 아동번호", c.child_code) +
      row("국가 / 지역", c.country) +
      row("생년월일", c.birth_date ? c.birth_date + (age != null ? " (만 " + age + "세)" : "") : "") +
      row("성별", c.gender) +
      row("학교 / 학년", c.school) +
      row("좋아하는 것", c.hobby) +
      row("후원 시작일", c.start_date) +
      "</tbody></table></div>" +
      '<h3 class="cp-sec">메모</h3>' +
      '<p class="cp-memo">' + (c.memo ? esc(c.memo) : "") + "</p>" +
      '<h3 class="cp-sec">편지 기록 (' + letters.length + "건)</h3>" +
      (letters.length ?
        '<table class="cp-letters"><thead><tr><th>날짜</th><th>내용</th></tr></thead><tbody>' +
        letters.map(function (l) { return "<tr><td>" + esc(l.date || "—") + '</td><td class="cp-lcontent">' + esc(l.content || "") + "</td></tr>"; }).join("") +
        "</tbody></table>"
        : '<p class="cp-memo">기록된 편지가 없습니다.</p>') +
      '<div class="cp-foot"><span>성애원 컴패션 관리 · 내부 보관용</span><span>아동 개인 정보 — 외부 유출 금지</span></div>' +
      "</div>";
    $("childPrint").innerHTML = html;
    document.body.classList.add("print-child");
    closeModal();
    setTimeout(function () {
      window.print();
      setTimeout(function () { document.body.classList.remove("print-child"); }, 1200);
    }, 80);
  }

  /* ═════════════ 탭 3: 설정 ═════════════ */
  function setValIfIdle(id, val) {
    var el = $(id);
    if (!el) return;
    if (document.activeElement === el) return;
    el.value = val;
  }

  function renderSettings() {
    if (!state.settings) return;
    var S = state.settings;
    setValIfIdle("setOrg", S.org_name);
    setValIfIdle("setDonor", S.donor_name);
    setValIfIdle("setGoal", String(S.monthly_goal));
    var gh = $("setGoalHint");
    if (gh) gh.textContent = "연간 목표: " + won(S.monthly_goal * 12) + " (매월 " + won(S.monthly_goal) + " × 12)";

    // 동 목록
    var ul = $("setBuildings");
    if (ul) {
      ul.innerHTML = S.buildings.map(function (b) {
        return '<li><input type="text" maxlength="20" data-old="' + esc(b) + '" value="' + esc(b) + '" aria-label="동 이름"><button type="button" class="mini-x" data-del-building="' + esc(b) + '" aria-label="' + esc(b) + ' 삭제">×</button></li>';
      }).join("");
    }
    // 금액 선택지
    var ac = $("setAmounts");
    if (ac) {
      ac.innerHTML = S.amount_options.map(function (v) {
        return '<span class="chip' + (v === 0 ? " is-gray" : "") + '">' + (v === 0 ? "0원 · 선택 안 함" : won(v)) + '<button type="button" data-del-amount="' + v + '" aria-label="' + won(v) + ' 삭제">×</button></span>';
      }).join("");
    }
    // 연도
    var yc = $("setYears");
    if (yc) {
      yc.innerHTML = S.years.map(function (y) {
        return '<span class="chip' + (y === state.year ? "" : " is-gray") + '">' + y + '년' + (y === state.year ? " · 보는 중" : "") + '<button type="button" data-del-year="' + y + '" aria-label="' + y + '년 삭제">×</button></span>';
      }).join("");
    }
    refreshBioSettings();
    updateSyncChip();
  }

  function saveSettingsPatch(patch, okMsg) {
    return rpc("compassion_save_settings", { p_pin: state.pin, p_settings: patch }).then(function (s) {
      state.settings = normalizeSettings(s);
      ensureYear();
      if (okMsg) toast(okMsg);
      return true;
    }).catch(function (e) {
      if (!isPinErr(e)) toast("설정을 저장하지 못했습니다. " + e.message, true);
      return false;
    });
  }

  function onSettingInputChange(e) {
    var t = e.target;
    if (t.id === "setOrg") {
      var v = t.value.trim();
      if (!v) { toast("기관명을 입력해 주세요.", true); t.value = state.settings.org_name; return; }
      if (v === state.settings.org_name) return;
      saveSettingsPatch({ org_name: v }, "기관명을 저장했습니다.").then(function (ok) { if (ok) renderSheet(); });
    } else if (t.id === "setDonor") {
      var d = t.value.trim();
      if (!d) { toast("기부자명을 입력해 주세요.", true); t.value = state.settings.donor_name; return; }
      if (d === state.settings.donor_name) return;
      saveSettingsPatch({ donor_name: d }, "기부자명을 저장했습니다.").then(function (ok) { if (ok) renderSheet(); });
    } else if (t.id === "setGoal") {
      var g = Number(t.value);
      if (t.value === "" || !isFinite(g) || g < 0 || g > 100000000) { toast("매월 기부금을 0~100,000,000 사이 숫자로 입력해 주세요.", true); t.value = state.settings.monthly_goal; return; }
      g = Math.round(g);
      if (g === state.settings.monthly_goal) return;
      saveSettingsPatch({ monthly_goal: g }, "매월 기부금을 저장했습니다.").then(function (ok) { if (ok) { renderSheet(); renderSettings(); } });
    }
  }

  function onBuildingChange(e) {
    var t = e.target;
    if (t.tagName !== "INPUT") return;
    var oldName = t.getAttribute("data-old");
    var newName = t.value.trim();
    if (!newName || newName === oldName) { if (!newName) t.value = oldName; return; }
    var S = state.settings;
    if (S.buildings.indexOf(newName) !== -1) { toast("같은 이름의 동이 이미 있습니다.", true); t.value = oldName; return; }
    if (newName.length > 20) { toast("동 이름은 20자까지 입력할 수 있습니다.", true); t.value = oldName; return; }
    rpc("compassion_rename_building", { p_pin: state.pin, p_old: oldName, p_new: newName }).then(function (s) {
      state.settings = normalizeSettings(s);
      toast("‘" + oldName + "’ → ‘" + newName + "’ 이름을 바꿨습니다.");
      return loadAll(true);
    }).catch(function (err) {
      if (!isPinErr(err)) toast("이름을 바꾸지 못했습니다. " + err.message, true);
      renderSettings();
    });
  }

  function addBuilding() {
    var inp = $("newBuilding");
    var v = inp.value.trim();
    if (!v) { inp.focus(); return; }
    if (v.length > 20) { toast("동 이름은 20자까지 입력할 수 있습니다.", true); return; }
    var S = state.settings;
    if (S.buildings.indexOf(v) !== -1) { toast("이미 있는 동입니다.", true); return; }
    if (S.buildings.length >= 20) { toast("동은 최대 20개까지 둘 수 있습니다.", true); return; }
    saveSettingsPatch({ buildings: S.buildings.concat([v]) }, "‘" + v + "’ 동을 추가했습니다.").then(function (ok) {
      if (!ok) return;
      inp.value = "";
      renderSettings();
      renderSheet();
    });
  }

  function deleteBuilding(name) {
    var S = state.settings;
    if (S.buildings.length <= 1) { toast("동은 최소 1개가 필요합니다.", true); return; }
    confirmModal({
      title: "동 삭제",
      message: "‘" + esc(name) + "’ 동을 확인표에서 뺄까요?<br>입력한 기록은 남아 있고, 같은 이름으로 다시 추가하면 그대로 보입니다.",
      okLabel: "삭제"
    }).then(function (ok) {
      if (!ok) return;
      var next = state.settings.buildings.filter(function (b) { return b !== name; });
      saveSettingsPatch({ buildings: next }, "‘" + name + "’ 동을 목록에서 뺐습니다.").then(function (done) {
        if (done) { renderSettings(); renderSheet(); }
      });
    });
  }

  function addAmount() {
    var inp = $("newAmount");
    var raw = inp.value.trim();
    var v = Number(raw);
    if (raw === "" || !isFinite(v) || v < 0 || v > 10000000) { toast("금액을 0~10,000,000 사이 숫자로 입력해 주세요.", true); return; }
    v = Math.round(v);
    var S = state.settings;
    if (S.amount_options.indexOf(v) !== -1) { toast("이미 있는 금액입니다.", true); return; }
    if (S.amount_options.length >= 40) { toast("금액 선택지는 최대 40개까지 둘 수 있습니다.", true); return; }
    saveSettingsPatch({ amount_options: S.amount_options.concat([v]) }, won(v) + " 선택지를 추가했습니다.").then(function (ok) {
      if (!ok) return;
      inp.value = "";
      renderSettings();
      renderSheet();
    });
  }
  function deleteAmount(v) {
    var S = state.settings;
    if (S.amount_options.length <= 1) { toast("금액 선택지는 최소 1개가 필요합니다.", true); return; }
    var next = S.amount_options.filter(function (x) { return x !== v; });
    saveSettingsPatch({ amount_options: next }, won(v) + " 선택지를 뺐습니다.").then(function (ok) {
      if (ok) { renderSettings(); renderSheet(); }
    });
  }

  function addYearFromSettings() {
    var inp = $("newYear");
    var raw = inp.value.trim();
    var v = Number(raw);
    if (raw === "" || !isFinite(v) || Math.floor(v) !== v || v < 2000 || v > 2100) { toast("연도를 2000~2100 사이 숫자로 입력해 주세요.", true); return; }
    if (state.settings.years.indexOf(v) !== -1) { toast("이미 있는 연도입니다.", true); return; }
    if (state.settings.years.length >= 20) { toast("연도는 최대 20개까지 둘 수 있습니다.", true); return; }
    saveSettingsPatch({ years: state.settings.years.concat([v]) }, v + "년을 추가했습니다.").then(function (ok) {
      if (!ok) return;
      inp.value = "";
      state.year = v;
      renderSettings();
      renderSheet();
    });
  }
  function deleteYear(y) {
    var S = state.settings;
    if (S.years.length <= 1) { toast("연도는 최소 1개가 필요합니다.", true); return; }
    confirmModal({
      title: "연도 삭제",
      message: y + "년을 확인표 연도 목록에서 뺄까요?<br>입력한 기록은 남아 있고, 다시 추가하면 그대로 보입니다.",
      okLabel: "삭제"
    }).then(function (ok) {
      if (!ok) return;
      var next = state.settings.years.filter(function (x) { return x !== y; });
      saveSettingsPatch({ years: next }, y + "년을 목록에서 뺐습니다.").then(function (done) {
        if (!done) return;
        ensureYear();
        renderSettings();
        renderSheet();
      });
    });
  }

  function changePin() {
    var cur = $("curPin").value.trim();
    var np = $("newPin").value.trim();
    var np2 = $("newPin2").value.trim();
    var msg = $("pinChangeMsg");
    function show(text, ok) {
      msg.textContent = text;
      msg.className = "set-msg" + (ok ? " ok" : "");
      msg.hidden = false;
    }
    if (!cur) { show("현재 PIN을 입력해 주세요."); return; }
    if (!/^[0-9]{4,8}$/.test(np)) { show("새 PIN은 숫자 4~8자리로 입력해 주세요."); return; }
    if (np !== np2) { show("새 PIN과 확인이 일치하지 않습니다."); return; }
    var btn = $("btnChangePin");
    btn.disabled = true; btn.textContent = "변경 중…";
    rawRpc("compassion_change_pin", { p_pin: cur, p_new_pin: np }).then(function () {
      state.pin = np;
      try { sessionStorage.setItem(PIN_KEY, np); } catch (e) {}
      var bio = loadBio();
      if (bio) { bio.pin = np; saveBio(bio); }
      $("curPin").value = ""; $("newPin").value = ""; $("newPin2").value = "";
      show("관리자 PIN을 변경했습니다.", true);
      toast("관리자 PIN을 변경했습니다.");
    }).catch(function (e) {
      if (isPinErr(e)) show("현재 PIN이 맞지 않습니다.");
      else show("변경하지 못했습니다. " + e.message);
    }).then(function () {
      btn.disabled = false; btn.textContent = "PIN 변경";
    });
  }

  /* ═════════════ 모달 ═════════════ */
  var modalCleanup = null;
  function openModal(html, cls) {
    var root = $("modalRoot");
    root.innerHTML = '<div class="modal ' + (cls || "") + '" role="dialog" aria-modal="true">' + html + "</div>";
    root.hidden = false;
    document.body.style.overflow = "hidden";
    modalCleanup = null;
    state.modalAct = null;
  }
  function closeModal() {
    var root = $("modalRoot");
    if (root.hidden) return;
    root.hidden = true;
    root.innerHTML = "";
    document.body.style.overflow = "";
    state.modalAct = null;
    var c = modalCleanup; modalCleanup = null;
    if (typeof c === "function") c();
  }
  function confirmModal(opts) {
    return new Promise(function (resolve) {
      var html =
        '<div class="modal-head"><h2>' + esc(opts.title) + '</h2><button type="button" class="modal-close" data-close aria-label="닫기">×</button></div>' +
        '<div class="modal-body"><p style="margin:2px 0 10px;font-size:14.5px;line-height:1.65;color:#334a6b">' + opts.message + "</p></div>" +
        '<div class="modal-foot"><button type="button" class="btn ghost" data-cf="0">취소</button><button type="button" class="btn ' + (opts.danger ? "danger" : "primary") + '" data-cf="1">' + esc(opts.okLabel || "확인") + "</button></div>";
      openModal(html);
      modalCleanup = function () { resolve(false); };
      $("modalRoot").querySelector('[data-cf="0"]').addEventListener("click", function () { modalCleanup = null; closeModal(); resolve(false); });
      $("modalRoot").querySelector('[data-cf="1"]').addEventListener("click", function () { modalCleanup = null; closeModal(); resolve(true); });
    });
  }

  /* ═════════════ 정적 이벤트 연결 ═════════════ */
  function bindEvents() {
    // 잠금 화면
    $("pinForm").addEventListener("submit", function (e) { e.preventDefault(); submitPin(); });
    $("pinInput").addEventListener("click", function () { $("pinInput").blur(); });
    $("keypad").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-k]");
      if (b) pressKey(b.getAttribute("data-k"));
    });
    $("btnBioLogin").addEventListener("click", loginWithBio);

    // 상단
    $("btnLock").addEventListener("click", function () { lock(); });
    $("btnLock2").addEventListener("click", function () { lock(); });
    $("btnRefresh").addEventListener("click", function () {
      if (!state.pin) return;
      loadAll(false).then(function () { renderAll(); toast("새로고침했습니다."); });
    });

    // 탭
    $("mainTabs").addEventListener("click", function (e) {
      var b = e.target.closest(".tab[data-tab]");
      if (b) setTab(b.getAttribute("data-tab"));
    });

    // 확인표
    $("yearTabs").addEventListener("click", function (e) {
      var add = e.target.closest('[data-act="add-year"]');
      if (add) { openYearModal(); return; }
      var b = e.target.closest(".year-chip[data-year]");
      if (!b) return;
      var y = Number(b.getAttribute("data-year"));
      if (y === state.year) return;
      state.year = y;
      renderSheet();
    });
    $("viewToggle").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-view]");
      if (b) setViewMode(b.getAttribute("data-view"));
    });
    $("sheetPaper").addEventListener("change", onSheetChange);
    $("btnCsv").addEventListener("click", exportCsv);
    $("btnPrintSheet").addEventListener("click", printSheet);

    // 아동
    $("btnAddChild").addEventListener("click", function () { openChildForm(null); });
    $("btnAddChild2").addEventListener("click", function () { openChildForm(null); });
    $("childSearch").addEventListener("input", function (e) { state.childQuery = e.target.value || ""; renderChildren(); });
    $("childFilters").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-f]");
      if (!b) return;
      state.childFilter = b.getAttribute("data-f");
      var all = $("childFilters").querySelectorAll("button");
      for (var i = 0; i < all.length; i++) all[i].classList.toggle("is-active", all[i] === b);
      renderChildren();
    });
    $("childGrid").addEventListener("click", function (e) {
      var card = e.target.closest("[data-child]");
      if (card) openDetail(card.getAttribute("data-child"));
    });

    // 설정
    ["setOrg", "setDonor", "setGoal"].forEach(function (id) {
      $(id).addEventListener("change", onSettingInputChange);
    });
    $("setBuildings").addEventListener("change", onBuildingChange);
    $("setBuildings").addEventListener("click", function (e) {
      var b = e.target.closest("[data-del-building]");
      if (b) deleteBuilding(b.getAttribute("data-del-building"));
    });
    $("btnAddBuilding").addEventListener("click", addBuilding);
    $("newBuilding").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addBuilding(); } });
    $("setAmounts").addEventListener("click", function (e) {
      var b = e.target.closest("[data-del-amount]");
      if (b) deleteAmount(Number(b.getAttribute("data-del-amount")));
    });
    $("btnAddAmount").addEventListener("click", addAmount);
    $("newAmount").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addAmount(); } });
    $("setYears").addEventListener("click", function (e) {
      var b = e.target.closest("[data-del-year]");
      if (b) deleteYear(Number(b.getAttribute("data-del-year")));
    });
    $("btnAddYear").addEventListener("click", addYearFromSettings);
    $("newYear").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addYearFromSettings(); } });
    $("btnChangePin").addEventListener("click", changePin);
    $("btnBioRegister").addEventListener("click", registerBio);
    $("btnBioRemove").addEventListener("click", removeBio);
    $("btnRefreshNow").addEventListener("click", function () {
      loadAll(false).then(function () { renderAll(); toast("새로고침했습니다."); });
    });

    // 모달 공통
    $("modalRoot").addEventListener("click", function (e) {
      if (e.target === $("modalRoot")) { closeModal(); return; }
      var cb = e.target.closest("[data-close]");
      if (cb) { closeModal(); return; }
      var act = e.target.closest("[data-act]");
      if (act && typeof state.modalAct === "function") state.modalAct(act.getAttribute("data-act"), act, e);
    });

    // 탭 복귀·화면 복귀 시 동기화
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) return;
      if (!state.pin) return;
      if (state.pending === 0) loadAll(false);
    });
    window.addEventListener("focus", function () {
      if (state.needRender && state.pin && state.pending === 0) {
        state.needRender = false;
        var ae = document.activeElement;
        if (!ae || !/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) renderAll();
      }
    });
  }

  /* ═════════════ 시작 ═════════════ */
  function init() {
    bindEvents();
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("./sw.js").catch(function () {});
      });
    }
    var saved = "";
    try { saved = sessionStorage.getItem(PIN_KEY) || ""; } catch (e) {}
    if (saved && saved.length >= 4) {
      rawRpc("compassion_verify_pin", { p_pin: saved }).then(function (ok) {
        if (ok === true) { state.pin = saved; enterApp(); }
        else { try { sessionStorage.removeItem(PIN_KEY); } catch (e) {} showLock(); }
      }).catch(function () { showLock(); });
    } else {
      showLock();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
