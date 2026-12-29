/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · settings.js (7. 관리자 설정)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;

  var rulesDraft = null;
  var optsDraft = null;

  function deepCopy(o) { return JSON.parse(JSON.stringify(o)); }
  function saveSettings(patch, okMsg) {
    return CP.rpc("compassion_save_settings", { p_token: S.token, p_settings: patch }).then(function (st) {
      S.settings = st;
      CP.toast(okMsg || "저장했습니다.");
    });
  }

  /* ---------- 학년별 규칙 ---------- */
  function renderRules(canEdit) {
    if (!rulesDraft) rulesDraft = deepCopy((S.settings.grade_rules || []));
    var el = $("gradeRulesList");
    if (!rulesDraft.length) {
      el.innerHTML = '<p class="muted small">등록된 학년별 금액 규칙이 없습니다. ‘+ 규칙 추가’로 추가하세요.</p>';
      return;
    }
    el.innerHTML = rulesDraft.map(function (r) {
      var grades = CP.GRADES.slice();
      if (r.grade && grades.indexOf(r.grade) === -1) grades.push(r.grade);
      var fromOpts = "";
      for (var m = 1; m <= 12; m++) fromOpts += '<option value="' + m + '"' + (Number(r.from_month) === m ? " selected" : "") + ">" + m + "월</option>";
      return '<div class="rule-row" data-id="' + esc(r.id || CP.uid()) + '">' +
        '<label class="fld-inline">학년 <select class="rule-grade sel"' + (canEdit ? "" : " disabled") + ">" +
        grades.map(function (g) { return '<option value="' + esc(g) + '"' + (r.grade === g ? " selected" : "") + ">" + esc(g) + "</option>"; }).join("") + "</select></label>" +
        '<label class="fld-inline"><select class="rule-from sel"' + (canEdit ? "" : " disabled") + ">" + fromOpts + "</select>부터</label>" +
        '<label class="fld-inline">변경 전 <input type="number" class="rule-before inp sm" min="0" step="1000" value="' + esc(r.before_amount) + '"' + (canEdit ? "" : " disabled") + "> 원</label>" +
        '<span class="rule-arrow">→</span>' +
        '<label class="fld-inline">변경 후 <input type="number" class="rule-amount inp sm" min="0" step="1000" value="' + esc(r.amount) + '"' + (canEdit ? "" : " disabled") + "> 원</label>" +
        (canEdit ? '<button type="button" class="btn mini danger-outline" data-act="rule-del">삭제</button>' : "") +
        "</div>";
    }).join("");
  }

  function readRulesFromDom() {
    var out = [];
    document.querySelectorAll("#gradeRulesList .rule-row").forEach(function (row) {
      out.push({
        id: row.getAttribute("data-id") || CP.uid(),
        grade: row.querySelector(".rule-grade").value,
        from_month: Number(row.querySelector(".rule-from").value),
        before_amount: Number(row.querySelector(".rule-before").value),
        amount: Number(row.querySelector(".rule-amount").value)
      });
    });
    return out;
  }

  /* ---------- 금액 선택지 ---------- */
  function renderOptions(canEdit) {
    if (!optsDraft) optsDraft = deepCopy((S.settings.amount_options || [])).sort(function (a, b) { return a - b; });
    $("amountOptionsList").innerHTML = optsDraft.map(function (v) {
      return '<span class="chip">' + (Number(v) === 0 ? "0원" : won(v)) + (canEdit ? '<button type="button" data-act="opt-del" data-v="' + v + '" aria-label="삭제">✕</button>' : "") + "</span>";
    }).join("") || '<span class="muted small">선택지가 없습니다.</span>';
  }

  /* ---------- 동 / 연도 ---------- */
  function renderBuildings(canEdit) {
    var blds = S.settings.buildings || [];
    $("buildingsList").innerHTML = blds.map(function (b) {
      return '<div class="bld-row"><input type="text" class="bld-in inp" maxlength="30" value="' + esc(b) + '"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(b) + ' 이름">' +
        (canEdit ? '<button type="button" class="btn mini ghost" data-act="bld-rename" data-old="' + esc(b) + '">이름 변경</button>' +
          '<button type="button" class="btn mini danger-outline" data-act="bld-del" data-old="' + esc(b) + '">삭제</button>' : "") + "</div>";
    }).join("");
    $("newBuildingName").disabled = !canEdit;
    $("btnAddBuilding").disabled = !canEdit;
  }

  function renderYears(canEdit) {
    var ys = (S.settings.years || []).slice().sort(function (a, b) { return a - b; });
    $("yearsList").innerHTML = ys.map(function (y) {
      return '<span class="chip">' + y + "년" + (canEdit ? '<button type="button" data-act="year-del" data-y="' + y + '" aria-label="삭제">✕</button>' : "") + "</span>";
    }).join("");
    $("newYear").disabled = !canEdit;
    $("btnAddYear").disabled = !canEdit;
  }

  /* ---------- 계정 ---------- */
  function renderUsers(canEdit) {
    var canManage = !!S.perms.manage_users;
    $("usersLockedNote").hidden = canManage;
    $("usersArea").hidden = !canManage;
    if (!canManage) {
      $("usersLockedNote").innerHTML = "관리자 계정 및 권한 관리는 <b>회장</b> 계정만 할 수 있습니다.";
      return;
    }
    $("chkStaffView").checked = !!(S.settings && S.settings.staff_can_view_children);
    var rows = S.users.map(function (u) {
      return "<tr><td class=\"mono\">" + esc(u.username) + "</td><td><b>" + esc(u.display_name || "—") + "</b></td><td>" + CP.ROLE_LABEL[u.role] + "</td>" +
        "<td>" + (u.active ? '<span class="badge ch-active">활성</span>' : '<span class="badge ch-stop">비활성</span>') + "</td>" +
        '<td class="act-cell"><button type="button" class="btn mini ghost" data-act="user-edit" data-id="' + esc(u.id) + '">수정</button>' +
        (S.user && u.id === S.user.id ? "" : '<button type="button" class="btn mini danger-outline" data-act="user-del" data-id="' + esc(u.id) + '" data-name="' + esc(u.username) + '">삭제</button>') + "</td></tr>";
    }).join("");
    $("usersTable").innerHTML = "<thead><tr><th>아이디</th><th>이름</th><th>역할</th><th>상태</th><th>관리</th></tr></thead><tbody>" + rows + "</tbody>";
    $("btnAddUser").onclick = function () { openUserModal(null); };
  }

  function openUserModal(user) {
    var isEdit = !!user;
    var u = user || { username: "", display_name: "", role: "staff", active: true };
    var html = '<div class="modal-head"><h3>' + (isEdit ? "계정 수정" : "계정 추가") + '</h3><button type="button" class="modal-x" data-modal-close aria-label="닫기">✕</button></div>' +
      '<div class="modal-body"><div class="form-grid">' +
        '<label class="fld"><span>아이디</span><input id="ufUsername" type="text" maxlength="30" value="' + esc(u.username) + '"' + (isEdit ? " disabled" : "") + ' placeholder="영문 소문자·숫자 3~30자"></label>' +
        '<label class="fld"><span>이름</span><input id="ufName" type="text" maxlength="60" value="' + esc(u.display_name || "") + '" placeholder="표시 이름"></label>' +
        '<label class="fld"><span>역할</span><select id="ufRole">' +
          ["president", "treasurer", "staff"].map(function (r) { return '<option value="' + r + '"' + (u.role === r ? " selected" : "") + ">" + CP.ROLE_LABEL[r] + " — " + CP.ROLE_DESC[r] + "</option>"; }).join("") + "</select></label>" +
        '<label class="fld"><span>' + (isEdit ? "새 비밀번호 / PIN (변경할 때만 입력)" : "비밀번호 / PIN") + '</span><input id="ufPw" type="password" maxlength="64" placeholder="4자 이상 64자 이하" autocomplete="new-password"></label>' +
        '<label class="fld"><span>상태</span><label class="chk-line"><input type="checkbox" id="ufActive"' + (u.active ? " checked" : "") + "> 활성 (로그인 허용)</label></label>" +
      "</div>" +
      '<p class="field-err" id="ufErr" role="alert" hidden></p>' +
      "</div>" +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-modal-close>취소</button><button type="button" class="btn navy" id="ufSave">저장</button></div>';
    var m = CP.openModal(html);
    $("ufSave").addEventListener("click", function () {
      var errEl = $("ufErr");
      var pw = $("ufPw").value || "";
      var payload = {
        display_name: ($("ufName").value || "").trim(),
        role: $("ufRole").value,
        active: $("ufActive").checked
      };
      if (isEdit) { payload.id = u.id; if (pw) payload.password = pw; }
      else {
        payload.username = ($("ufUsername").value || "").trim().toLowerCase();
        payload.password = pw;
        if (!payload.username) { errEl.textContent = "아이디를 입력해 주세요."; errEl.hidden = false; return; }
        if (!pw || pw.length < 4) { errEl.textContent = "비밀번호는 4자 이상이어야 합니다."; errEl.hidden = false; return; }
      }
      var btn = this; btn.disabled = true; btn.textContent = "저장 중…"; errEl.hidden = true;
      CP.rpc("compassion_user_save", { p_token: S.token, p_user: payload }).then(function () {
        CP.closeModal(); CP.toast(isEdit ? "계정을 수정했습니다." : "계정을 추가했습니다.");
        return CP.reloadData();
      }).then(function () { CP.renderSettings(); })
        .catch(function (e) { btn.disabled = false; btn.textContent = "저장"; errEl.textContent = CP.errText(e); errEl.hidden = false; });
    });
  }

  /* ---------- 렌더 ---------- */
  CP.renderSettings = function () {
    var canEdit = !!S.perms.edit_settings;
    var canManage = !!S.perms.manage_users;
    var s = S.settings;

    var note = $("settingsReadOnlyNote");
    if (!canEdit) {
      note.hidden = false;
      note.innerHTML = "현재 계정(" + esc(CP.ROLE_LABEL[S.user.role]) + ")은 설정을 <b>조회만</b> 할 수 있습니다. 변경은 회장 계정만 가능합니다.";
    } else note.hidden = true;

    $("setOrg").value = s.org_name || "";
    $("setDonor").value = s.donor_name || "";
    $("setManager").value = s.manager_org || "";
    ["setOrg", "setDonor", "setManager"].forEach(function (id) { $(id).disabled = !canEdit; });
    $("btnSaveBasic").disabled = !canEdit;

    var goals = (s.monthly_goals || []).slice();
    var gh = "";
    for (var m = 1; m <= 12; m++) {
      gh += '<label class="goal-cell"><span>' + m + '월</span><input type="number" class="goal-in" data-m="' + m + '" min="0" step="1000" value="' + esc(num(goals[m - 1])) + '"' + (canEdit ? "" : " disabled") + '><em>원</em></label>';
    }
    $("goalGrid").innerHTML = gh;
    $("btnSaveGoals").disabled = !canEdit;

    rulesDraft = deepCopy(s.grade_rules || []);
    optsDraft = null;
    renderRules(canEdit);
    $("btnAddGradeRule").disabled = !canEdit;
    $("btnSaveGradeRules").disabled = !canEdit;
    renderOptions(canEdit);
    $("newAmountOption").disabled = !canEdit;
    $("btnAddAmountOption").disabled = !canEdit;
    $("btnSaveAmountOptions").disabled = !canEdit;
    renderBuildings(canEdit);
    renderYears(canEdit);
    renderUsers(canManage);

    $("meInfo").innerHTML = '<div class="me-row"><span>아이디</span><b class="mono">' + esc(S.user.username) + '</b></div><div class="me-row"><span>이름</span><b>' + esc(S.user.display_name || "—") +
      '</b></div><div class="me-row"><span>역할</span><b>' + esc(CP.ROLE_LABEL[S.user.role]) + "</b></div><div class=\"me-row\"><span>권한</span><span class=\"muted small\">" + esc(CP.ROLE_DESC[S.user.role]) + "</span></div>";

    CP.renderBioArea();

    if (!$("page-settings")._setBound) {
      var page = $("page-settings");
      page._setBound = true;

      $("btnSaveBasic").addEventListener("click", function () {
        var btn = this; btn.disabled = true;
        saveSettings({ org_name: $("setOrg").value.trim(), donor_name: $("setDonor").value.trim(), manager_org: $("setManager").value.trim() }, "기본 정보를 저장했습니다.")
          .then(function () { CP.renderSettings(); CP.updatePrintArea(); })
          .catch(function (e) { CP.handleRpcError(e); btn.disabled = false; });
      });

      $("btnSaveGoals").addEventListener("click", function () {
        var arr = [];
        document.querySelectorAll("#goalGrid .goal-in").forEach(function (inp) { arr.push(Math.max(0, Math.round(num(inp.value)))); });
        var btn = this; btn.disabled = true;
        saveSettings({ monthly_goals: arr }, "월별 기본 후원금 목표를 저장했습니다. (이미 저장된 과거 월 납부 기록은 유지됩니다)")
          .then(function () { CP.renderSettings(); CP.updatePrintArea(); })
          .catch(function (e) { CP.handleRpcError(e); btn.disabled = false; });
      });

      $("gradeRulesList").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act='rule-del']");
        if (!t) return;
        rulesDraft = readRulesFromDom();
        var id = t.closest(".rule-row").getAttribute("data-id");
        rulesDraft = rulesDraft.filter(function (r) { return r.id !== id; });
        renderRules(true);
      });
      $("btnAddGradeRule").addEventListener("click", function () {
        rulesDraft = readRulesFromDom();
        rulesDraft.push({ id: CP.uid(), grade: "초4", from_month: 10, before_amount: 1000, amount: 2000 });
        renderRules(true);
      });
      $("btnSaveGradeRules").addEventListener("click", function () {
        var rules = readRulesFromDom();
        var bad = rules.some(function (r) { return !r.grade || !(r.from_month >= 1 && r.from_month <= 12) || !(r.before_amount >= 0) || !(r.amount >= 0); });
        if (bad) { CP.toast("규칙의 학년·월·금액을 올바르게 입력해 주세요.", "err"); return; }
        var btn = this; btn.disabled = true;
        saveSettings({ grade_rules: rules }, "학년별 금액 규칙을 저장했습니다. (이미 저장된 과거 월 납부 기록은 유지됩니다)")
          .then(function () { CP.renderSettings(); CP.updatePrintArea(); })
          .catch(function (e) { CP.handleRpcError(e); btn.disabled = false; });
      });

      $("amountOptionsList").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act='opt-del']");
        if (!t) return;
        var v = Number(t.getAttribute("data-v"));
        optsDraft = optsDraft.filter(function (x) { return Number(x) !== v; });
        renderOptions(true);
      });
      $("btnAddAmountOption").addEventListener("click", function () {
        var v = Number($("newAmountOption").value);
        if (!isFinite(v) || v < 0 || String($("newAmountOption").value).trim() === "") { CP.toast("0 이상의 금액을 입력해 주세요.", "err"); return; }
        if (optsDraft.indexOf(v) !== -1) { CP.toast("이미 있는 금액입니다.", "err"); return; }
        optsDraft.push(v); optsDraft.sort(function (a, b) { return a - b; });
        $("newAmountOption").value = "";
        renderOptions(true);
      });
      $("btnSaveAmountOptions").addEventListener("click", function () {
        var btn = this; btn.disabled = true;
        saveSettings({ amount_options: optsDraft.slice().sort(function (a, b) { return a - b; }) }, "금액 선택지를 저장했습니다.")
          .then(function () { CP.renderSettings(); })
          .catch(function (e) { CP.handleRpcError(e); btn.disabled = false; });
      });

      $("buildingsList").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act]");
        if (!t) return;
        var old = t.getAttribute("data-old");
        var act = t.getAttribute("data-act");
        if (act === "bld-rename") {
          var row = t.closest(".bld-row");
          var nv = (row.querySelector(".bld-in").value || "").trim();
          if (!nv) { CP.toast("새 동 이름을 입력해 주세요.", "err"); return; }
          if (nv === old) { CP.toast("이름이 바뀌지 않았습니다."); return; }
          t.disabled = true;
          CP.rpc("compassion_rename_building", { p_token: S.token, p_old: old, p_new: nv }).then(function (st) {
            S.settings = st; CP.toast("‘" + old + "’을 ‘" + nv + "’으로 바꿨습니다.");
            return CP.reloadData();
          }).then(function () { CP.renderSettings(); CP.updatePrintArea(); })
            .catch(function (err) { t.disabled = false; CP.handleRpcError(err); });
        } else if (act === "bld-del") {
          var cur = (S.settings.buildings || []).slice();
          if (cur.length <= 1) { CP.toast("동은 최소 1개 이상 있어야 합니다.", "err"); return; }
          CP.confirmModal({
            title: "동 삭제", message: "‘<b>" + esc(old) + "</b>’을 동 목록에서 삭제합니다.<br>기존 확인표 기록과 아동의 소속 동 정보는 남아 있지만, 확인표 표에서 이 동 열은 보이지 않게 됩니다.",
            okLabel: "삭제", danger: true
          }).then(function (ok) {
            if (!ok) return;
            var next = cur.filter(function (b) { return b !== old; });
            saveSettings({ buildings: next }, "‘" + old + "’을 목록에서 삭제했습니다.").then(function () { return CP.reloadData(); })
              .then(function () { CP.renderSettings(); CP.updatePrintArea(); }).catch(function (err) { CP.handleRpcError(err); });
          });
        }
      });
      $("btnAddBuilding").addEventListener("click", function () {
        var nv = ($("newBuildingName").value || "").trim();
        if (!nv) { CP.toast("추가할 동 이름을 입력해 주세요.", "err"); return; }
        var cur = (S.settings.buildings || []).slice();
        if (cur.indexOf(nv) !== -1) { CP.toast("이미 있는 동 이름입니다.", "err"); return; }
        var btn = this; btn.disabled = true;
        saveSettings({ buildings: cur.concat([nv]) }, "‘" + nv + "’을 추가했습니다.").then(function () {
          $("newBuildingName").value = "";
          return CP.reloadData();
        }).then(function () { CP.renderSettings(); CP.updatePrintArea(); })
          .catch(function (err) { CP.handleRpcError(err); btn.disabled = false; });
      });

      $("yearsList").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act='year-del']");
        if (!t) return;
        var y = Number(t.getAttribute("data-y"));
        var ys = (S.settings.years || []).slice();
        if (ys.length <= 1) { CP.toast("연도는 최소 1개 이상 있어야 합니다.", "err"); return; }
        var hasData = S.records.some(function (r) { return r.year === y; }) || S.payments.some(function (p) { return p.year === y; });
        CP.confirmModal({
          title: "연도 삭제",
          message: "연도 목록에서 <b>" + y + "년</b>을 삭제합니다." + (hasData ? "<br>이 연도에 저장된 기록(" + y + "년)은 DB에 보존되지만 화면에서 선택할 수 없게 됩니다." : ""),
          okLabel: "삭제", danger: true
        }).then(function (ok) {
          if (!ok) return;
          var next = ys.filter(function (v) { return v !== y; }).sort(function (a, b) { return a - b; });
          saveSettings({ years: next }, y + "년을 목록에서 삭제했습니다.").then(function () { return CP.reloadData(); })
            .then(function () { CP.renderSettings(); CP.updatePrintArea(); }).catch(function (err) { CP.handleRpcError(err); });
        });
      });
      $("btnAddYear").addEventListener("click", function () {
        var raw = $("newYear").value;
        var y = Number(raw);
        if (!/^\d{4}$/.test(String(raw).trim()) || y < 2000 || y > 2100) { CP.toast("2000~2100 사이의 연도를 입력해 주세요.", "err"); return; }
        var ys = (S.settings.years || []).slice();
        if (ys.indexOf(y) !== -1) { CP.toast("이미 있는 연도입니다.", "err"); return; }
        ys.push(y); ys.sort(function (a, b) { return a - b; });
        var btn = this; btn.disabled = true;
        saveSettings({ years: ys }, y + "년을 추가했습니다.").then(function () { $("newYear").value = ""; return CP.reloadData(); })
          .then(function () { CP.renderSettings(); CP.updatePrintArea(); })
          .catch(function (err) { CP.handleRpcError(err); btn.disabled = false; });
      });

      $("chkStaffView").addEventListener("change", function () {
        var on = this.checked;
        saveSettings({ staff_can_view_children: on }, on ? "담당 관리자의 아동 개인정보 열람을 허용했습니다." : "담당 관리자의 아동 개인정보 열람을 차단했습니다.")
          .then(function () { return CP.reloadData(); })
          .then(function () { CP.renderSettings(); })
          .catch(function (err) { CP.handleRpcError(err); CP.renderSettings(); });
      });
      $("usersTable").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act]");
        if (!t) return;
        var id = t.getAttribute("data-id");
        var act = t.getAttribute("data-act");
        var u = S.users.filter(function (x) { return x.id === id; })[0];
        if (act === "user-edit" && u) openUserModal(u);
        else if (act === "user-del") {
          CP.confirmModal({ title: "계정 삭제", message: "계정 <b>" + esc(t.getAttribute("data-name")) + "</b>을(를) 삭제합니다. 이 계정의 로그인 세션도 끊깁니다.", okLabel: "삭제", danger: true }).then(function (ok) {
            if (!ok) return;
            CP.rpc("compassion_user_delete", { p_token: S.token, p_id: id }).then(function () {
              CP.toast("계정을 삭제했습니다.");
              return CP.reloadData();
            }).then(function () { CP.renderSettings(); }).catch(function (err) { CP.handleRpcError(err); });
          });
        }
      });

      $("btnChangeMyPw").addEventListener("click", function () {
        var oldPw = $("myOldPw").value || "", np = $("myNewPw").value || "", np2 = $("myNewPw2").value || "";
        if (!oldPw) { CP.toast("현재 비밀번호를 입력해 주세요.", "err"); return; }
        if (np.length < 4) { CP.toast("새 비밀번호는 4자 이상으로 입력해 주세요.", "err"); return; }
        if (np !== np2) { CP.toast("새 비밀번호 확인이 일치하지 않습니다.", "err"); return; }
        var btn = this; btn.disabled = true;
        CP.rpc("compassion_change_password", { p_token: S.token, p_old: oldPw, p_new: np }).then(function () {
          CP.toast("비밀번호를 변경했습니다. 다른 기기의 로그인은 해제되었습니다.");
          $("myOldPw").value = ""; $("myNewPw").value = ""; $("myNewPw2").value = "";
        }).catch(function (e) { CP.handleRpcError(e); })
          .then(function () { btn.disabled = false; });
      });
    }
  };
})();
