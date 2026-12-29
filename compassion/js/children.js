/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · children.js (2. 아동 개인 정보 관리)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;

  function childStatusBadge(st) {
    var cls = st === "참여중" ? "ch-active" : st === "중단" ? "ch-stop" : "ch-grad";
    return '<span class="badge ' + cls + '">' + esc(st || "참여중") + "</span>";
  }
  CP.childStatusBadge = childStatusBadge;

  function fullChildren() { return Array.isArray(S.childrenFull) ? S.childrenFull : []; }

  function filteredChildren() {
    var f = S.childFilter;
    var q = (f.q || "").trim().toLowerCase();
    return fullChildren().filter(function (c) {
      if (q && String(c.name || "").toLowerCase().indexOf(q) === -1 && String(c.sponsor_child_name || "").toLowerCase().indexOf(q) === -1) return false;
      if (f.building !== "전체" && c.building !== f.building) return false;
      if (f.status !== "전체" && c.status !== f.status) return false;
      return true;
    }).sort(function (a, b) {
      var d = CP.buildingOrder(a.building) - CP.buildingOrder(b.building);
      if (d !== 0) return d;
      return String(a.name).localeCompare(String(b.name), "ko");
    });
  }

  function renderGrid() {
    var grid = $("childrenGrid");
    var canEdit = !!S.perms.edit_children;
    var list = filteredChildren();
    var total = fullChildren().length;
    $("childCount").textContent = "표시 " + list.length + "명 / 전체 " + total + "명";
    if (!total) {
      grid.innerHTML = '<div class="empty-box wide"><b>등록된 아동이 없습니다.</b><p>' +
        (canEdit ? "오른쪽 위 ‘+ 아동 추가’ 버튼으로 첫 아동을 등록하세요." : "회장이 아동 정보를 등록하면 여기에 표시됩니다.") + "</p></div>";
      return;
    }
    if (!list.length) {
      grid.innerHTML = '<div class="empty-box wide"><b>조건에 맞는 아동이 없습니다.</b><p>검색어나 필터를 바꿔 보세요.</p></div>';
      return;
    }
    var cm = (new Date()).getMonth() + 1;
    grid.innerHTML = list.map(function (c) {
      var photoInner = c.has_photo ? "" : '<span class="cc-initial">' + esc(String(c.name || "?").slice(0, 1)) + "</span>";
      var amtTxt = (c.monthly_amount !== null && c.monthly_amount !== undefined && c.monthly_amount !== "")
        ? won(c.monthly_amount) + " <small>(개인 설정)</small>"
        : "기본 규칙 · " + cm + "월 " + won(CP.expectedFor(c, cm));
      var toggleLabel = c.status === "참여중" ? "참여 중단" : "참여 재개";
      var toggleStatus = c.status === "참여중" ? "중단" : "참여중";
      return '<article class="child-card" data-id="' + esc(c.id) + '">' +
        '<div class="cc-top">' +
          '<div class="cc-photo" data-photo="' + esc(c.id) + '" data-ver="' + esc(c.photo_ver || "") + '" data-has="' + (c.has_photo ? "1" : "0") + '">' + photoInner + "</div>" +
          '<div class="cc-main"><div class="cc-name">' + esc(c.name) + " " + childStatusBadge(c.status) + "</div>" +
            '<div class="cc-meta">' + esc(c.building || "동 미지정") + " · " + esc(c.grade || "학년 미지정") + "</div>" +
            '<div class="cc-sponsor">후원 아동: <b>' + esc(c.sponsor_child_name || "—") + "</b></div>" +
          "</div>" +
        "</div>" +
        '<dl class="cc-info">' +
          "<div><dt>후원 시작일</dt><dd>" + esc(c.start_date || "—") + "</dd></div>" +
          "<div><dt>월별 후원금</dt><dd>" + amtTxt + "</dd></div>" +
          "<div><dt>특이사항</dt><dd>" + esc(c.notes || "—") + "</dd></div>" +
        "</dl>" +
        (canEdit ?
          '<div class="cc-actions">' +
            '<button type="button" class="btn mini ghost" data-act="child-edit" data-id="' + esc(c.id) + '">정보 수정</button>' +
            '<button type="button" class="btn mini ghost" data-act="child-toggle" data-id="' + esc(c.id) + '" data-to="' + toggleStatus + '">' + toggleLabel + "</button>" +
            '<button type="button" class="btn mini danger-outline" data-act="child-delete" data-id="' + esc(c.id) + '" data-name="' + esc(c.name) + '">삭제</button>' +
          "</div>" : "") +
        "</article>";
    }).join("");

    grid.querySelectorAll(".cc-photo").forEach(function (el) {
      if (el.getAttribute("data-has") === "1") CP.loadPhotoInto(el, el.getAttribute("data-photo"), el.getAttribute("data-ver"));
    });
  }

  CP.renderChildren = function () {
    var locked = $("childrenLocked"), main = $("childrenMain"), addBtn = $("btnAddChild");
    var canView = !!S.perms.view_children && Array.isArray(S.childrenFull);
    if (!canView) {
      locked.hidden = false;
      main.hidden = true;
      addBtn.hidden = true;
      locked.innerHTML = '<div class="lock-icon" aria-hidden="true">🔒</div>' +
        "<h3>아동 개인 정보 열람 권한이 없습니다</h3>" +
        "<p>담당 관리자 계정은 아동 개인 정보를 볼 수 없도록 설정되어 있습니다.<br>" +
        "회장이 <b>관리자 설정 → 관리자 계정 및 권한 관리</b>에서 ‘담당 관리자에게 아동 개인정보 열람 허용’을 켜면 볼 수 있습니다.<br>" +
        "서버에서도 권한 없는 계정의 아동 정보·사진 조회를 거부합니다.</p>";
      return;
    }
    locked.hidden = true;
    main.hidden = false;
    addBtn.hidden = !S.perms.edit_children;

    $("childSearch").value = S.childFilter.q || "";
    $("childBuildingFilter").innerHTML = CP.buildingOptionsHtml(S.childFilter.building, true);
    $("childStatusFilter").innerHTML = '<option value="전체"' + (S.childFilter.status === "전체" ? " selected" : "") + ">전체 상태</option>" +
      CP.STATUSES.map(function (st) { return '<option value="' + st + '"' + (S.childFilter.status === st ? " selected" : "") + ">" + st + "</option>"; }).join("");
    renderGrid();

    if (!$("page-children")._childBound) {
      $("page-children")._childBound = true;
      $("childSearch").addEventListener("input", function () { S.childFilter.q = this.value; renderGrid(); });
      $("childBuildingFilter").addEventListener("change", function () { S.childFilter.building = this.value; renderGrid(); });
      $("childStatusFilter").addEventListener("change", function () { S.childFilter.status = this.value; renderGrid(); });
      $("btnAddChild").addEventListener("click", function () { openChildModal(null); });
      $("childrenGrid").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act]");
        if (!t) return;
        var id = t.getAttribute("data-id");
        var child = fullChildren().filter(function (c) { return c.id === id; })[0];
        var act = t.getAttribute("data-act");
        if (act === "child-edit" && child) openChildModal(child);
        else if (act === "child-delete" && child) {
          CP.confirmModal({
            title: "아동 정보 삭제",
            message: "<b>" + esc(child.name) + "</b> 아동의 개인 정보를 삭제합니다.<br>이 아동의 <b>수납 내역도 함께 삭제</b>되며 되돌릴 수 없습니다.",
            okLabel: "삭제", danger: true
          }).then(function (ok) {
            if (!ok) return;
            CP.rpc("compassion_delete_child", { p_token: S.token, p_id: child.id }).then(function () {
              CP.toast("‘" + child.name + "’ 아동 정보를 삭제했습니다.");
              return CP.reloadData();
            }).then(function () { CP.renderChildren(); })
              .catch(function (err) { CP.handleRpcError(err); });
          });
        } else if (act === "child-toggle" && child) {
          var to = t.getAttribute("data-to");
          var payload = {
            id: child.id, name: child.name, building: child.building, grade: child.grade,
            sponsor_child_name: child.sponsor_child_name, start_date: child.start_date,
            monthly_amount: child.monthly_amount, status: to, notes: child.notes
          };
          t.disabled = true;
          CP.rpc("compassion_save_child", { p_token: S.token, p_child: payload }).then(function () {
            CP.toast("‘" + child.name + "’ 아동을 " + to + " 상태로 변경했습니다.");
            return CP.reloadData();
          }).then(function () { CP.renderChildren(); })
            .catch(function (err) { t.disabled = false; CP.handleRpcError(err); });
        }
      });
    }
  };

  /* ---------- 아동 추가/수정 모달 ---------- */
  function field(label, control, extraCls) {
    return '<label class="fld ' + (extraCls || "") + '"><span>' + label + "</span>" + control + "</label>";
  }

  function openChildModal(child) {
    var isEdit = !!child;
    var c = child || { name: "", building: "", grade: "", sponsor_child_name: "", start_date: "", monthly_amount: null, status: "참여중", notes: "", has_photo: false };
    var blds = (S.settings.buildings || []).slice();
    if (c.building && blds.indexOf(c.building) === -1) blds.push(c.building);
    var grades = CP.GRADES.slice();
    if (c.grade && grades.indexOf(c.grade) === -1) grades.push(c.grade);

    var html = '<div class="modal-head"><h3>' + (isEdit ? "아동 정보 수정" : "아동 추가") + '</h3><button type="button" class="modal-x" data-modal-close aria-label="닫기">✕</button></div>' +
      '<div class="modal-body"><div class="child-form">' +
        '<div class="cf-photo">' +
          '<div class="cc-photo big" id="cfPhoto">' + (c.has_photo ? "" : '<span class="cc-initial">' + esc(String(c.name || "?").slice(0, 1)) + "</span>") + "</div>" +
          '<label class="btn ghost small">사진 선택<input type="file" id="cfPhotoFile" accept="image/*" hidden></label>' +
          (c.has_photo ? '<label class="chk-line"><input type="checkbox" id="cfPhotoRemove"> 사진 삭제</label>' : "") +
          '<p class="hint">600px 이하 JPEG로 자동 축소 저장</p>' +
        "</div>" +
        '<div class="cf-fields">' +
          field("아동 이름 *", '<input id="cfName" type="text" maxlength="80" value="' + esc(c.name) + '" placeholder="아동 이름">') +
          field("소속 동", '<select id="cfBuilding"><option value="">선택</option>' + blds.map(function (b) { return '<option value="' + esc(b) + '"' + (c.building === b ? " selected" : "") + ">" + esc(b) + "</option>"; }).join("") + "</select>") +
          field("학년", '<select id="cfGrade"><option value="">선택</option>' + grades.map(function (g) { return '<option value="' + esc(g) + '"' + (c.grade === g ? " selected" : "") + ">" + esc(g) + "</option>"; }).join("") + "</select>") +
          field("후원 아동 이름", '<input id="cfSponsor" type="text" maxlength="80" value="' + esc(c.sponsor_child_name || "") + '" placeholder="예: 에토">') +
          field("후원 시작일", '<input id="cfStart" type="date" value="' + esc(c.start_date || "") + '">') +
          field("월별 후원금", '<input id="cfAmount" type="number" min="0" step="1000" value="' + (c.monthly_amount !== null && c.monthly_amount !== undefined ? esc(c.monthly_amount) : "") + '" placeholder="비우면 기본 규칙 적용">') +
          field("참여 상태", '<select id="cfStatus">' + CP.STATUSES.map(function (st) { return '<option value="' + st + '"' + (c.status === st ? " selected" : "") + ">" + st + "</option>"; }).join("") + "</select>") +
          field("특이사항", '<textarea id="cfNotes" rows="3" maxlength="2000" placeholder="메모, 주의사항 등">' + esc(c.notes || "") + "</textarea>", "span2") +
        "</div>" +
      "</div>" +
      '<p class="field-err" id="cfErr" role="alert" hidden></p>' +
      '<p class="hint">월별 후원금을 비워 두면 [학년별 금액 규칙 → 전체 월별 기본 목표] 순서로 자동 적용됩니다.</p>' +
      "</div>" +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-modal-close>취소</button><button type="button" class="btn navy" id="cfSave">저장</button></div>';

    var m = CP.openModal(html);
    var photoChanged = false, photoData = null;

    if (c.has_photo && c.id) {
      CP.rpc("compassion_get_photo", { p_token: S.token, p_child_id: c.id }).then(function (data) {
        if (data) $("cfPhoto").innerHTML = '<img src="' + data + '" alt="아동 사진">';
      }).catch(function (e) { if (/UNAUTHENTICATED/.test(CP.rawMsg(e))) CP.doLogout(true); });
    }

    $("cfPhotoFile").addEventListener("change", function () {
      var file = this.files && this.files[0];
      if (!file) return;
      CP.resizeImageFile(file).then(function (data) {
        if (data.length > (CP.CFG.PHOTO_MAX_CHARS || 1400000)) throw new Error("PHOTO_TOO_LARGE");
        photoData = data; photoChanged = true;
        $("cfPhoto").innerHTML = '<img src="' + data + '" alt="아동 사진">';
        if ($("cfPhotoRemove")) $("cfPhotoRemove").checked = false;
      }).catch(function (e) {
        CP.toast(CP.errText(e), "err");
      });
      this.value = "";
    });
    if ($("cfPhotoRemove")) {
      $("cfPhotoRemove").addEventListener("change", function () {
        if (this.checked) {
          photoChanged = true; photoData = "";
          $("cfPhoto").innerHTML = '<span class="cc-initial">' + esc(String($("cfName").value || "?").slice(0, 1)) + "</span>";
        } else {
          photoChanged = false; photoData = null;
        }
      });
    }

    $("cfSave").addEventListener("click", function () {
      var errEl = $("cfErr");
      function showErr(t) { errEl.textContent = t; errEl.hidden = false; }
      var name = ($("cfName").value || "").trim();
      if (!name) { showErr("아동 이름을 입력해 주세요."); $("cfName").focus(); return; }
      var amtRaw = $("cfAmount").value;
      var amt = null;
      if (String(amtRaw).trim() !== "") {
        amt = Number(amtRaw);
        if (!isFinite(amt) || amt < 0) { showErr("월별 후원금은 0 이상의 숫자로 입력해 주세요."); return; }
      }
      var payload = {
        name: name,
        building: $("cfBuilding").value || "",
        grade: $("cfGrade").value || "",
        sponsor_child_name: ($("cfSponsor").value || "").trim(),
        start_date: $("cfStart").value || "",
        monthly_amount: amt,
        status: $("cfStatus").value || "참여중",
        notes: $("cfNotes").value || ""
      };
      if (isEdit) payload.id = c.id;
      if (photoChanged) payload.photo_data = photoData || "";
      var btn = this; btn.disabled = true; btn.textContent = "저장 중…"; errEl.hidden = true;
      CP.rpc("compassion_save_child", { p_token: S.token, p_child: payload }).then(function () {
        CP.closeModal();
        CP.toast(isEdit ? "아동 정보를 수정했습니다." : "아동을 추가했습니다.");
        return CP.reloadData();
      }).then(function () { CP.renderChildren(); })
        .catch(function (e) {
          btn.disabled = false; btn.textContent = "저장";
          if (/UNAUTHENTICATED/.test(CP.rawMsg(e))) { CP.closeModal(); CP.doLogout(true); return; }
          showErr(CP.errText(e));
        });
    });
  }
  CP.openChildModal = openChildModal;
})();
