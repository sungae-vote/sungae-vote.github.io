/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · archive.js (6. 연도별 자료 관리)
   엑셀(.xlsx)·CSV 내보내기, PDF 인쇄, 월별 스냅샷, 납부 기록 검색, 백업/복원
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;

  function downloadText(filename, text, mime) {
    var blob = new Blob([text], { type: mime || "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 800);
  }
  function csvCell(v) {
    v = v == null ? "" : String(v);
    if (/[",\r\n]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
    return v;
  }
  function csvText(rows) { return "\ufeff" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n"; }

  function sheetAoa(year) {
    var s = S.settings, blds = s.buildings || [];
    var head = ["월"];
    blds.forEach(function (b) { head.push(b + " 확인", b + " 상태", b + " 금액"); });
    head.push("합계", "제출일자");
    var rows = [];
    rows.push([year + "년 성애원 컴패션 비 확인표"]);
    rows.push(["기관", s.org_name || "", "기부자명", s.donor_name || ""]);
    rows.push(["관리기관", s.manager_org || "", "매월 기부금", CP.goalSummaryText(s.monthly_goals || [])]);
    rows.push([]);
    rows.push(head);
    var yearTotal = 0, byBld = {};
    blds.forEach(function (b) { byBld[b] = 0; });
    for (var m = 1; m <= 12; m++) {
      var row = [m + "월"], mt = 0;
      blds.forEach(function (b) {
        var r = CP.getRec(year, m, b);
        mt += num(r.amount); byBld[b] += num(r.amount);
        row.push(r.checked ? "✓" : "", CP.ST_LABEL[r.status] || "미확인", num(r.amount));
      });
      row.push(mt, CP.monOf(year, m).submitted_date || "");
      rows.push(row);
      yearTotal += mt;
    }
    var totRow = ["연간 합계"];
    blds.forEach(function (b) { totRow.push("", "", byBld[b]); });
    totRow.push(yearTotal, "");
    rows.push(totRow);
    return rows;
  }

  function paymentsAoa(year) {
    var rows = [["연도", "월", "아동명", "소속 동", "학년", "적용 목표액", "납부 금액", "납부 상태", "납부 날짜", "메모"]];
    for (var m = 1; m <= 12; m++) {
      CP.paymentListFor(year, m).forEach(function (it) {
        rows.push([year, m + "월", it.child.name, it.child.building || "", it.child.grade || "", it.expected, it.paid, CP.ST_LABEL[it.status], it.paid_date || "", it.memo || ""]);
      });
    }
    return rows;
  }

  function statsAoa(year) {
    var ys = CP.yearStats(year);
    var cs = CP.childYearStats(year);
    var blds = S.settings.buildings || [];
    var full = {};
    (Array.isArray(S.childrenFull) ? S.childrenFull : []).forEach(function (c) { full[c.id] = c; });
    var rows = [];
    rows.push([year + "년 성애원 컴패션 후원금 통계"]);
    rows.push([]);
    rows.push(["■ 월별 통계"]);
    rows.push(["월", "목표액", "총 납부 금액", "납부 완료 인원", "미납 인원", "미확인 인원", "달성률"]);
    ys.months.forEach(function (m) { rows.push([m.month + "월", m.goal, m.actual, m.paid, m.unpaid, m.unknown, m.rate + "%"]); });
    rows.push(["합계", ys.total.goal, ys.total.actual, ys.total.paid, ys.total.unpaid, ys.total.unknown, ys.total.rate + "%"]);
    rows.push([]);
    rows.push(["■ 동별 후원금 합계"]);
    rows.push(["동", "아동 수", "연간 목표", "연간 납부", "달성률"]);
    CP.buildingBreakdown(year).forEach(function (b) {
      rows.push([b.building, b.n, b.goal, b.paid, b.rate + "%"]);
    });
    rows.push([]);
    rows.push(["■ 아동별 후원금 합계 · 아동 명단"]);
    rows.push(["아동명", "소속 동", "학년", "후원 아동 이름", "후원 시작일", "개별 월 후원금", "참여 상태", "특이사항", "연간 목표", "연간 납부", "납부 완료 월수"]);
    cs.forEach(function (o) {
      var f = full[o.child.id] || {};
      rows.push([o.child.name, o.child.building || "", o.child.grade || "", f.sponsor_child_name || "", f.start_date || "",
        (o.child.monthly_amount !== null && o.child.monthly_amount !== undefined && o.child.monthly_amount !== "") ? o.child.monthly_amount : "기본 규칙",
        o.child.status, f.notes || "", o.goal, o.paid, o.paidMonths]);
    });
    return rows;
  }

  function exportXlsx() {
    if (!window.XLSX) { CP.toast("엑셀 라이브러리를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.", "err"); return; }
    var y = S.archYear;
    try {
      var wb = XLSX.utils.book_new();
      var ws1 = XLSX.utils.aoa_to_sheet(sheetAoa(y));
      ws1["!cols"] = [{ wch: 10 }, { wch: 9 }, { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 11 }, { wch: 11 }, { wch: 12 }];
      XLSX.utils.book_append_sheet(wb, ws1, "확인표");
      var ws2 = XLSX.utils.aoa_to_sheet(paymentsAoa(y));
      ws2["!cols"] = [{ wch: 7 }, { wch: 7 }, { wch: 12 }, { wch: 8 }, { wch: 7 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 24 }];
      XLSX.utils.book_append_sheet(wb, ws2, "수납내역");
      var ws3 = XLSX.utils.aoa_to_sheet(statsAoa(y));
      ws3["!cols"] = [{ wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
      XLSX.utils.book_append_sheet(wb, ws3, "통계");
      XLSX.writeFile(wb, "성애원_컴패션_후원금_" + y + ".xlsx");
      CP.toast(y + "년 엑셀 파일을 내려받았습니다. (확인표 · 수납내역 · 통계)");
    } catch (e) {
      CP.toast("엑셀 생성 실패: " + CP.errText(e), "err");
    }
  }

  /* ---------- 스냅샷 저장 모달 ---------- */
  CP.openSnapshotModal = function (year) {
    var y = year || S.archYear || S.sheetYear;
    var defM = (new Date()).getMonth() + 1;
    var html = '<div class="modal-head"><h3>' + y + '년 월별 자료 저장 (확정 스냅샷)</h3><button type="button" class="modal-x" data-modal-close aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<p class="hint">지금 화면의 ' + y + '년 확인표·수납 내역·아동 명단을 서버(compassion_snapshots)에 그대로 저장합니다. 나중에 연도별 자료 관리에서 조회할 수 있습니다.</p>' +
        '<div class="form-grid">' +
          '<label class="fld"><span>월</span><select id="snMonth">' + CP.monthOptionsHtml(defM) + "</select></label>" +
          '<label class="fld"><span>라벨</span><input id="snLabel" type="text" maxlength="200" value="' + y + "년 " + defM + '월 확인표 스냅샷"></label>' +
        "</div>" +
        '<div id="snPreview" class="sn-preview"></div>' +
        '<p class="field-err" id="snErr" role="alert" hidden></p>' +
      "</div>" +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-modal-close>취소</button><button type="button" class="btn navy" id="snSave"' + (S.perms.save_snapshots ? "" : " disabled") + ">저장</button></div>";
    var m = CP.openModal(html);
    function preview() {
      var mm = Number($("snMonth").value);
      var ms = CP.monthStats(y, mm);
      var blds = S.settings.buildings || [];
      var byB = blds.map(function (b) {
        return "<tr><td>" + esc(b) + '</td><td class="num">' + won(CP.getRec(y, mm, b).amount) + "</td></tr>";
      }).join("");
      $("snPreview").innerHTML = '<h4>' + y + "년 " + mm + "월 요약</h4>" +
        '<div class="kv-row"><span>확인표 월 합계</span><b>' + won((function () { var t = 0; blds.forEach(function (b) { t += num(CP.getRec(y, mm, b).amount); }); return t; })()) + "</b></div>" +
        '<div class="kv-row"><span>아동 수납: 목표 / 실제</span><b>' + won(ms.goal) + " / " + won(ms.actual) + "</b></div>" +
        '<div class="kv-row"><span>완료 / 미납 / 미확인</span><b>' + ms.paid + " / " + ms.unpaid + " / " + ms.unknown + "</b></div>" +
        '<div class="kv-row"><span>제출일자</span><b>' + esc(CP.monOf(y, mm).submitted_date || "—") + "</b></div>" +
        '<table class="tbl compact"><thead><tr><th>동</th><th>확인표 금액</th></tr></thead><tbody>' + byB + "</tbody></table>";
    }
    $("snMonth").addEventListener("change", function () {
      var label = $("snLabel").value || "";
      var autoPrev = y + "년 ";
      if (label.indexOf(autoPrev) === 0 && /확인표 스냅샷$/.test(label)) $("snLabel").value = y + "년 " + this.value + "월 확인표 스냅샷";
      preview();
    });
    preview();
    if (!S.perms.save_snapshots) { $("snErr").textContent = "담당 관리자 계정은 조회만 가능하며 자료 저장은 회장·회계만 할 수 있습니다."; $("snErr").hidden = false; }

    $("snSave").addEventListener("click", function () {
      var btn = this; btn.disabled = true; btn.textContent = "저장 중…";
      var mm = Number($("snMonth").value);
      var blds = S.settings.buildings || [];
      var byB = {}, monthTotal = 0, yearTotal = 0, recordCount = 0;
      blds.forEach(function (b) {
        var r = CP.getRec(y, mm, b);
        byB[b] = num(r.amount);
        monthTotal += num(r.amount);
        if (r.checked || num(r.amount) > 0 || r.status !== "unknown") recordCount++;
      });
      for (var m2 = 1; m2 <= 12; m2++) {
        blds.forEach(function (b) { yearTotal += num(CP.getRec(y, m2, b).amount); });
      }
      var ms = CP.monthStats(y, mm);
      var summary = {
        year: y, month: mm, month_total: monthTotal, year_total: yearTotal, by_building: byB,
        submitted_date: CP.monOf(y, mm).submitted_date || "", record_count: recordCount,
        goal: ms.goal, actual: ms.actual, paid: ms.paid, unpaid: ms.unpaid, unknown: ms.unknown,
        child_count: CP.activeChildren().length
      };
      var payload = {
        generated_at: new Date().toISOString(), year: y, settings: S.settings,
        records: S.records.filter(function (r) { return r.year === y; }),
        months: S.months.filter(function (mo) { return mo.year === y; }),
        payments: S.payments.filter(function (p) { return p.year === y; }),
        children: S.childrenBasic
      };
      CP.rpc("compassion_save_snapshot", {
        p_token: S.token, p_year: y, p_month: mm, p_label: ($("snLabel").value || "").trim(),
        p_summary: summary, p_payload: payload
      }).then(function () {
        CP.closeModal();
        CP.toast(y + "년 " + mm + "월 스냅샷을 저장했습니다.");
        return CP.reloadData();
      }).then(function () { CP.renderPage(); })
        .catch(function (e) {
          btn.disabled = false; btn.textContent = "저장";
          if (/UNAUTHENTICATED/.test(CP.rawMsg(e))) { CP.closeModal(); CP.doLogout(true); return; }
          $("snErr").textContent = CP.errText(e); $("snErr").hidden = false;
        });
    });
  };

  /* ---------- 스냅샷 목록·조회 ---------- */
  function renderSnapshots() {
    var el = $("archSnapshots");
    if (!S.snapshots.length) { el.innerHTML = '<p class="muted small">저장된 자료가 없습니다. ‘월별 자료 저장’ 버튼으로 현재 확인표·수납 내역을 스냅샷으로 남길 수 있습니다.</p>'; return; }
    var rows = S.snapshots.map(function (s) {
      var sm = s.summary || {};
      return "<tr><td>" + CP.fmtDateTime(s.created_at) + "</td><td>" + s.year + "년</td><td>" + s.month + "월</td><td>" + esc(s.label || "—") + "</td>" +
        '<td class="num">' + won(sm.month_total) + ' <span class="muted xs">· 확인 ' + num(sm.record_count) + '건 · 수납 ' + won(sm.actual) + "</span></td>" +
        "<td>" + esc(s.created_by || "—") + "</td>" +
        '<td class="act-cell"><button type="button" class="btn mini ghost" data-act="sn-view" data-id="' + esc(s.id) + '">조회</button>' +
        (S.perms.delete_snapshots ? '<button type="button" class="btn mini danger-outline" data-act="sn-del" data-id="' + esc(s.id) + '">삭제</button>' : "") + "</td></tr>";
    }).join("");
    el.innerHTML = '<table class="tbl"><thead><tr><th>저장일시</th><th>연도</th><th>월</th><th>라벨</th><th>요약</th><th>작성자</th><th>관리</th></tr></thead><tbody>' + rows + "</tbody></table>";
  }

  function viewSnapshot(id) {
    CP.rpc("compassion_get_snapshot", { p_token: S.token, p_id: id }).then(function (sn) {
      var sm = sn.summary || {}, pl = sn.payload || {};
      var blds = (pl.settings && pl.settings.buildings) || [];
      var recs = pl.records || [];
      var recMonth = recs.filter(function (r) { return r.month === sn.month; });
      var rowByB = blds.map(function (b) {
        var r = recMonth.filter(function (x) { return x.building === b; })[0] || { checked: false, amount: 0, status: "unknown", paid_date: "", memo: "" };
        return "<tr><td><b>" + esc(b) + "</b></td><td>" + (r.checked ? "✓" : "") + '</td><td class="num">' + won(r.amount) + "</td><td>" + CP.statusBadge(r.status || "unknown", true) + "</td><td>" + esc(r.paid_date || "—") + "</td><td>" + esc(r.memo || "") + "</td></tr>";
      }).join("");
      var html = '<div class="modal-head"><h3>' + sn.year + "년 " + sn.month + "월 스냅샷 · " + esc(sn.label || "") + '</h3><button type="button" class="modal-x" data-modal-close aria-label="닫기">✕</button></div>' +
        '<div class="modal-body">' +
          '<p class="hint">' + CP.fmtDateTime(sn.created_at) + " · " + esc(sn.created_by || "") + ' 저장. 저장 시점의 데이터입니다.</p>' +
          '<div class="kpi-grid">' +
            '<div class="kpi"><div class="k-label">확인표 월 합계</div><div class="k-val">' + won(sm.month_total) + "</div></div>" +
            '<div class="kpi k-sky"><div class="k-label">연간 누적(확인표)</div><div class="k-val">' + won(sm.year_total) + "</div></div>" +
            '<div class="kpi k-green"><div class="k-label">아동 수납 실제</div><div class="k-val">' + won(sm.actual) + "</div></div>" +
            '<div class="kpi"><div class="k-label">완료 / 미납 / 미확인</div><div class="k-val">' + num(sm.paid) + " / " + num(sm.unpaid) + " / " + num(sm.unknown) + "</div></div>" +
          "</div>" +
          '<div class="table-wrap"><table class="tbl"><thead><tr><th>동</th><th>확인</th><th>금액</th><th>상태</th><th>납부일</th><th>메모</th></tr></thead><tbody>' + rowByB + "</tbody></table></div>" +
          '<p class="hint">아동 ' + (pl.children || []).length + "명 · 수납 기록 " + (pl.payments || []).length + "건 · 확인표 기록 " + recs.length + "건이 함께 저장되어 있습니다.</p>" +
        "</div>" +
        '<div class="modal-foot"><button type="button" class="btn navy" data-modal-close>닫기</button></div>';
      CP.openModal(html);
    }).catch(function (e) { CP.handleRpcError(e); });
  }

  /* ---------- 납부 기록 검색 ---------- */
  function renderSearchTable() {
    var f = S.archiveSearch;
    var table = $("asTable"), count = $("asCount");
    if (!f) {
      table.innerHTML = '<thead><tr><th>연월</th><th>아동명</th><th>소속 동</th><th>학년</th><th>목표액</th><th>납부 금액</th><th>상태</th><th>납부 날짜</th><th>메모</th></tr></thead><tbody><tr><td colspan="9" class="empty-cell">검색 조건을 입력하고 [검색]을 눌러 주세요. (전체 연도 대상)</td></tr></tbody>';
      count.textContent = "";
      return;
    }
    var q = (f.name || "").trim().toLowerCase();
    var minV = f.min === "" ? null : Number(f.min);
    var maxV = f.max === "" ? null : Number(f.max);
    var fromKey = f.from ? Number(f.from.replace("-", "")) : null;
    var toKey = f.to ? Number(f.to.replace("-", "")) : null;
    var res = [];
    S.payments.forEach(function (p) {
      var c = CP.childBasic(p.child_id);
      if (!c) return;
      if (q && String(c.name || "").toLowerCase().indexOf(q) === -1) return;
      if (f.building && f.building !== "전체" && c.building !== f.building) return;
      var amt = num(p.paid_amount);
      if (minV !== null && isFinite(minV) && amt < minV) return;
      if (maxV !== null && isFinite(maxV) && amt > maxV) return;
      var key = p.year * 100 + p.month;
      if (fromKey !== null && isFinite(fromKey) && key < fromKey) return;
      if (toKey !== null && isFinite(toKey) && key > toKey) return;
      res.push({ p: p, c: c });
    });
    res.sort(function (a, b) {
      if (b.p.year !== a.p.year) return b.p.year - a.p.year;
      if (b.p.month !== a.p.month) return b.p.month - a.p.month;
      return String(a.c.name).localeCompare(String(b.c.name), "ko");
    });
    count.textContent = "검색 결과 " + res.length + "건" + (res.length > 300 ? " (최대 300건 표시)" : "");
    var rows = res.slice(0, 300).map(function (x) {
      var p = x.p, c = x.c;
      return "<tr><td>" + p.year + "년 " + p.month + "월</td><td><b>" + esc(c.name) + "</b></td><td>" + esc(c.building || "—") + "</td><td>" + esc(c.grade || "—") + "</td><td class=\"num\">" + won(p.expected_amount) + '</td><td class="num">' + won(p.paid_amount) + "</td><td>" + CP.statusBadge(p.status, true) + "</td><td>" + esc(p.paid_date || "—") + "</td><td>" + esc(p.memo || "") + "</td></tr>";
    }).join("");
    table.innerHTML = '<thead><tr><th>연월</th><th>아동명</th><th>소속 동</th><th>학년</th><th>목표액</th><th>납부 금액</th><th>상태</th><th>납부 날짜</th><th>메모</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="9" class="empty-cell">조건에 맞는 납부 기록이 없습니다.</td></tr>') + "</tbody>";
  }

  /* ---------- 백업 / 복원 ---------- */
  function renderBackupArea() {
    var el = $("archBackupArea");
    if (!S.perms.backup) {
      el.innerHTML = '<p class="notice">데이터 백업(JSON)과 복원은 <b>회장</b> 계정만 사용할 수 있습니다.</p>';
      return;
    }
    el.innerHTML = '<div class="btn-row">' +
      '<button type="button" class="btn navy" id="btnBackup">데이터 백업 (JSON 다운로드)</button>' +
      '<label class="btn ghost">JSON 백업 파일 복원<input type="file" id="fileRestore" accept="application/json,.json" hidden></label>' +
      "</div>" +
      '<p class="hint">백업 파일에는 관리자 계정·비밀번호를 제외한 설정·아동 정보(사진 포함)·확인표·수납 내역·스냅샷이 담깁니다. 복원은 기존 데이터를 모두 대체하며, 복원 전 확인 창이 뜹니다.</p>';
    $("btnBackup").addEventListener("click", function () {
      var btn = this; btn.disabled = true; btn.textContent = "백업 만드는 중…";
      CP.rpc("compassion_backup", { p_token: S.token }).then(function (data) {
        var txt = JSON.stringify(data, null, 1);
        var d = new Date();
        var name = "성애원_컴패션_백업_" + d.getFullYear() + CP.pad2(d.getMonth() + 1) + CP.pad2(d.getDate()) + ".json";
        downloadText(name, txt, "application/json;charset=utf-8");
        CP.toast("백업 파일을 내려받았습니다. (" + name + ")");
      }).catch(function (e) { CP.handleRpcError(e); })
        .then(function () { btn.disabled = false; btn.textContent = "데이터 백업 (JSON 다운로드)"; });
    });
    $("fileRestore").addEventListener("change", function () {
      var file = this.files && this.files[0];
      var input = this;
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var data;
        try { data = JSON.parse(reader.result); }
        catch (e) { CP.toast("JSON 파일을 읽지 못했습니다.", "err"); input.value = ""; return; }
        if (!data || typeof data !== "object" || (data.format && data.format !== "compassion-backup-v2")) {
          CP.toast("이 앱의 백업 파일 형식이 아닙니다.", "err"); input.value = ""; return;
        }
        var nc = (data.children || []).length, nr = (data.records || []).length, nm = (data.months || []).length, np = (data.payments || []).length, ns = (data.snapshots || []).length;
        CP.confirmModal({
          title: "데이터 복원 확인",
          message: "백업 파일 내용으로 <b>현재 데이터를 모두 대체</b>합니다.<br><br>" +
            "· 아동 <b>" + nc + "명</b><br>· 확인표 기록 <b>" + nr + "건</b><br>· 제출일자 <b>" + nm + "건</b><br>· 수납 내역 <b>" + np + "건</b><br>· 스냅샷 <b>" + ns + "건</b><br><br>" +
            "복원 후에는 되돌릴 수 없습니다. 계속할까요? (관리자 계정·비밀번호는 그대로 유지됩니다.)",
          okLabel: "복원 실행", danger: true
        }).then(function (ok) {
          if (!ok) { input.value = ""; return; }
          var btn = $("fileRestore");
          CP.toast("복원 중…");
          CP.rpc("compassion_restore", { p_token: S.token, p_data: data }).then(function (r) {
            CP.toast("복원 완료 — 아동 " + r.children + "명 · 확인표 " + r.records + "건 · 수납 " + r.payments + "건 · 스냅샷 " + r.snapshots + "건");
            return CP.reloadData();
          }).then(function () { CP.renderPage(); })
            .catch(function (e) { CP.handleRpcError(e); });
          input.value = "";
        });
      };
      reader.readAsText(file, "utf-8");
    });
  }

  /* ---------- 렌더 ---------- */
  CP.renderArchive = function () {
    var y = S.archYear;
    $("archYear").innerHTML = CP.yearOptionsHtml(y);
    $("archYear").onchange = function () { S.archYear = Number(this.value); CP.renderArchive(); };

    var ys = CP.yearStats(y);
    var recYear = S.records.filter(function (r) { return r.year === y; });
    var recTotal = 0, recCnt = 0;
    recYear.forEach(function (r) { recTotal += num(r.amount); if (r.checked || num(r.amount) > 0 || r.status !== "unknown") recCnt++; });
    var payCnt = S.payments.filter(function (p) { return p.year === y; }).length;
    var snapCnt = S.snapshots.filter(function (s) { return s.year === y; }).length;
    var kp = function (label, val, cls) { return '<div class="kpi' + (cls ? " " + cls : "") + '"><div class="k-label">' + esc(label) + '</div><div class="k-val">' + val + "</div></div>"; };
    $("archSummary").innerHTML =
      kp(y + "년 확인표 입력 합계", esc(won(recTotal)), "k-sky") +
      kp(y + "년 아동 수납 실제 합계", esc(won(ys.total.actual)), "k-navy") +
      kp("확인표 기록", recCnt + "건", "동×월 기록") +
      kp("수납 내역", payCnt + "건", "아동×월 기록") +
      kp("저장된 스냅샷", snapCnt + "개", "월별 자료 저장");

    $("btnExportXlsx").onclick = exportXlsx;
    $("btnExportCsvSheet").onclick = function () {
      var rows = sheetAoa(y);
      downloadText("성애원_컴패션_확인표_" + y + ".csv", csvText(rows));
      CP.toast(y + "년 확인표 CSV를 내려받았습니다.");
    };
    $("btnExportCsvPay").onclick = function () {
      downloadText("성애원_컴패션_수납내역_" + y + ".csv", csvText(paymentsAoa(y)));
      CP.toast(y + "년 수납내역 CSV를 내려받았습니다.");
    };
    $("btnPrintSheet").onclick = function () { CP.printSheet(y); };
    $("btnPrintStats").onclick = function () { CP.printStats(y); };
    $("btnArchSnapshot").onclick = function () { CP.openSnapshotModal(y); };

    $("asBuilding").innerHTML = CP.buildingOptionsHtml(S.archiveSearch ? S.archiveSearch.building : "전체", true);
    if (S.archiveSearch) {
      $("asName").value = S.archiveSearch.name || "";
      $("asMin").value = S.archiveSearch.min || "";
      $("asMax").value = S.archiveSearch.max || "";
      $("asFrom").value = S.archiveSearch.from || "";
      $("asTo").value = S.archiveSearch.to || "";
    }
    renderSnapshots();
    renderSearchTable();
    renderBackupArea();

    if (!$("page-archive")._archBound) {
      $("page-archive")._archBound = true;
      $("btnArchSearch").addEventListener("click", function () {
        S.archiveSearch = {
          name: $("asName").value || "", building: $("asBuilding").value || "전체",
          min: $("asMin").value, max: $("asMax").value, from: $("asFrom").value || "", to: $("asTo").value || ""
        };
        renderSearchTable();
      });
      $("btnArchSearchReset").addEventListener("click", function () {
        S.archiveSearch = null;
        $("asName").value = ""; $("asMin").value = ""; $("asMax").value = ""; $("asFrom").value = ""; $("asTo").value = "";
        $("asBuilding").value = "전체";
        renderSearchTable();
      });
      $("archSnapshots").addEventListener("click", function (e) {
        var t = e.target.closest("[data-act]");
        if (!t) return;
        var id = t.getAttribute("data-id");
        var act = t.getAttribute("data-act");
        if (act === "sn-view") viewSnapshot(id);
        else if (act === "sn-del") {
          CP.confirmModal({ title: "스냅샷 삭제", message: "저장된 월별 자료 스냅샷을 삭제합니다. 되돌릴 수 없습니다.", okLabel: "삭제", danger: true }).then(function (ok) {
            if (!ok) return;
            CP.rpc("compassion_delete_snapshot", { p_token: S.token, p_id: id }).then(function () {
              CP.toast("스냅샷을 삭제했습니다.");
              return CP.reloadData();
            }).then(function () { CP.renderArchive(); }).catch(function (err) { CP.handleRpcError(err); });
          });
        }
      });
    }
  };
})();
