/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · sheet.js (3. 컴패션 후원금 확인표)
   - 체크박스는 납부 확인 표시일 뿐, 금액은 실제 입력한 값으로만 합산
   - 동별 상세(상태·납부일·메모·아동별 수납 연결)·제출일자·월별 자료 저장·A4 인쇄
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;
  var ST_SHORT = CP.ST_SHORT;

  function amtSelectHtml(y, m, b, amount, canEdit) {
    var opts = ((S.settings.amount_options) || []).slice().sort(function (a, c) { return a - c; });
    var has = opts.indexOf(amount) !== -1;
    var h = '<select class="amt-sel' + (amount ? "" : " is-zero") + '" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '" aria-label="' + esc(b) + " " + m + '월 금액"' + (canEdit ? "" : " disabled") + ">";
    opts.forEach(function (v) {
      h += '<option value="' + v + '"' + (v === amount ? " selected" : "") + ">" + (v === 0 ? "—" : won(v)) + "</option>";
    });
    if (!has) h += '<option value="' + amount + '" selected>' + won(amount) + " (직접)</option>";
    h += '<option value="__custom">직접 입력…</option></select>';
    return h;
  }

  function payRefHtml(y, m, b) {
    var sum = 0, cnt = 0, paidCnt = 0;
    CP.paymentListFor(y, m).forEach(function (it) {
      if (it.child.building === b) { cnt++; if (it.status === "paid") { sum += it.paid; paidCnt++; } }
    });
    return "아동 수납 " + paidCnt + "/" + cnt + "명 · " + won(sum);
  }

  function buildPaper(y) {
    var s = S.settings;
    var blds = s.buildings || [];
    var canEdit = CP.canEditFunds();
    var n = blds.length || 1;
    var bW = ((100 - 5.5 - 10 - 12.5) / n).toFixed(3);
    var colgroup = '<colgroup><col style="width:5.5%">' + blds.map(function () { return '<col style="width:' + bW + '%">'; }).join("") +
      '<col style="width:10%"><col style="width:12.5%"></colgroup>';

    var monthRows = "";
    var cardHtml = "";
    var yearTotal = 0, yearChecked = 0;
    var byBld = {};
    blds.forEach(function (b) { byBld[b] = 0; });

    for (var m = 1; m <= 12; m++) {
      var mTotal = 0;
      var chkTds = "", amtTds = "", cardRows = "";
      blds.forEach(function (b) {
        var r = CP.getRec(y, m, b);
        mTotal += num(r.amount);
        byBld[b] += num(r.amount);
        if (r.checked) yearChecked++;
        var payRef = S.showPayRef ? '<div class="payref-line">' + esc(payRefHtml(y, m, b)) + "</div>" : "";
        var subTxt = [];
        if (r.paid_date) subTxt.push("납부일 " + esc(r.paid_date));
        if (r.memo) subTxt.push("메모");
        var subLabel = subTxt.length ? subTxt.join(" · ") : "납부일 · 메모";

        chkTds += '<td class="bcell chkcell">' +
          '<input type="checkbox" class="chk" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '"' + (r.checked ? " checked" : "") + (canEdit ? "" : " disabled") + ' aria-label="' + esc(b) + " " + m + '월 납부 확인">' +
          '<button type="button" class="badge st-' + r.status + '" data-act="rec-detail" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '" title="상세 보기">' + ST_SHORT[r.status] + "</button>" +
          "</td>";

        amtTds += '<td class="bcell amtcell">' +
          '<div class="amt-row">' + amtSelectHtml(y, m, b, num(r.amount), canEdit) +
          '<input type="number" class="amt-in" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '" min="0" step="1000" inputmode="numeric" value="' + (num(r.amount) ? num(r.amount) : "") + '" placeholder="0"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(b) + " " + m + '월 직접 금액"></div>' +
          payRef +
          '<div class="rec-sub"><button type="button" class="link-btn" data-act="rec-detail" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '">' + subLabel + "</button></div>" +
          '<span class="print-only amt-print' + (num(r.amount) ? "" : " is-zero") + '">' + (num(r.amount) ? won(r.amount) : "&nbsp;") + "</span>" +
          "</td>";

        cardRows += '<div class="mc-row">' +
          '<input type="checkbox" class="chk" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '"' + (r.checked ? " checked" : "") + (canEdit ? "" : " disabled") + ' aria-label="' + esc(b) + " " + m + '월 납부 확인">' +
          '<span class="mc-bname">' + esc(b) + "</span>" +
          '<button type="button" class="badge st-' + r.status + '" data-act="rec-detail" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '">' + ST_SHORT[r.status] + "</button>" +
          '<div class="mc-amt">' + amtSelectHtml(y, m, b, num(r.amount), canEdit) +
          '<input type="number" class="amt-in" data-y="' + y + '" data-m="' + m + '" data-b="' + esc(b) + '" min="0" step="1000" inputmode="numeric" value="' + (num(r.amount) ? num(r.amount) : "") + '" placeholder="0"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(b) + " " + m + '월 직접 금액"></div>' +
          payRef +
          "</div>";
      });
      var mo = CP.monOf(y, m);
      yearTotal += mTotal;

      monthRows +=
        '<tr class="row-check"><th class="mcell" rowspan="2">' + m + "월</th>" + chkTds +
        '<td class="sumcell" rowspan="2" data-summ="' + m + '">' + won(mTotal) + "</td>" +
        '<td class="datecell" rowspan="2"><input type="date" class="date-in" data-y="' + y + '" data-m="' + m + '" value="' + esc(mo.submitted_date || "") + '"' + (canEdit ? "" : " disabled") + ' aria-label="' + m + '월 제출일자">' +
        '<span class="print-only date-print">' + esc(mo.submitted_date || "") + "</span></td></tr>" +
        '<tr class="row-amt"><th class="mcell-amt">금액</th>' + amtTds + "</tr>";

      cardHtml += '<section class="month-card" data-mc="' + m + '">' +
        '<div class="mc-head"><div class="mc-title"><b>' + m + "월</b></div>" +
        '<div class="mc-headright"><span class="mc-sum">' + won(mTotal) + '</span><label class="mc-date">제출일자 <input type="date" class="date-in" data-y="' + y + '" data-m="' + m + '" value="' + esc(mo.submitted_date || "") + '"' + (canEdit ? "" : " disabled") + ' aria-label="' + m + '월 제출일자"></label></div></div>' +
        '<div class="mc-body">' + cardRows + "</div></section>";
    }

    var ys = CP.yearStats(y);
    var rate = ys.total.goal > 0 ? Math.round(yearTotal / ys.total.goal * 100) : 0;
    var submitted = 0;
    for (var mm = 1; mm <= 12; mm++) if (CP.monOf(y, mm).submitted_date) submitted++;

    var donorCell = canEdit
      ? '<input id="donorNameIn" class="donor-in" type="text" maxlength="120" value="' + esc(s.donor_name || "") + '" placeholder="기부자명 입력" aria-label="기부자명">'
      : "<span>" + esc(s.donor_name || "—") + "</span>";

    var head =
      '<div class="paper-head"><div class="paper-year">' + y + '년</div><h3 class="paper-title">성애원 컴패션 비 확인표</h3></div>' +
      '<table class="info-tbl"><colgroup><col style="width:14%"><col style="width:36%"><col style="width:14%"><col style="width:36%"></colgroup><tbody>' +
      "<tr><th>기관</th><td>" + esc(s.org_name || "") + "</td><th>기부자명</th><td>" + donorCell + "</td></tr>" +
      '<tr><th>관리기관</th><td>' + esc(s.manager_org || "") + "</td><th>매월 기부금</th><td>" + esc(CP.goalSummaryText(s.monthly_goals || [])) +
      (canEdit ? ' <button type="button" class="link-btn" data-act="go-goals">금액 규칙</button>' : "") + "</td></tr>" +
      "</tbody></table>";

    var table =
      '<div class="sheet-tbl-wrap"><table class="sheet-tbl">' + colgroup +
      "<thead><tr><th>월</th>" + blds.map(function (b) { return "<th>" + esc(b) + "</th>"; }).join("") + "<th>합계</th><th>제출일자</th></tr></thead>" +
      "<tbody>" + monthRows + "</tbody>" +
      '<tfoot><tr class="row-year"><th>연간 합계</th>' +
      blds.map(function (b) { return "<td>" + won(byBld[b]) + "</td>"; }).join("") +
      '<td class="sumcell">' + won(yearTotal) + '</td><td class="datecell">' + submitted + " / 12개월</td></tr></tfoot>" +
      "</table></div>";

    var foot =
      '<div class="paper-foot">' +
      '<div class="foot-item"><span>연간 누적 합계 (확인표 입력 금액)</span><b>' + won(yearTotal) + "</b></div>" +
      '<div class="foot-item"><span>연간 목표 (참여 아동 기준)</span><b>' + won(ys.total.goal) + "</b></div>" +
      '<div class="foot-item"><span>목표 대비 달성률</span><b>' + rate + "%</b></div>" +
      '<div class="foot-item"><span>제출 완료 월</span><b>' + submitted + " / 12개월</b></div>" +
      '<div class="foot-item"><span>납부 확인 체크</span><b>' + yearChecked + "건</b></div>" +
      "</div>";

    return head + table + '<div class="month-cards">' + cardHtml + "</div>" + foot;
  }

  function saveRecord(y, m, b, patch) {
    var r = CP.getRec(y, m, b);
    var next = { checked: !!r.checked, amount: num(r.amount), paid_date: r.paid_date || "", status: r.status || "unknown", memo: r.memo || "" };
    Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
    if (next.status !== "paid" && next.status !== "unpaid" && next.status !== "unknown") next.status = "unknown";
    return CP.rpc("compassion_save_record", {
      p_token: S.token, p_year: y, p_month: m, p_building: b,
      p_checked: !!next.checked, p_amount: Math.max(0, Math.round(num(next.amount))),
      p_paid_date: next.paid_date || "", p_status: next.status, p_memo: next.memo || ""
    }).then(function (saved) {
      var idx = -1;
      for (var i = 0; i < S.records.length; i++) {
        if (S.records[i].year === y && S.records[i].month === m && S.records[i].building === b) { idx = i; break; }
      }
      if (idx >= 0) S.records[idx] = saved; else S.records.push(saved);
      CP.renderSheet();
      CP.updatePrintArea();
      return saved;
    });
  }
  CP.saveRecord = saveRecord;

  function onChkChange(el) {
    var y = Number(el.getAttribute("data-y")), m = Number(el.getAttribute("data-m")), b = el.getAttribute("data-b");
    var r = CP.getRec(y, m, b);
    var checked = el.checked;
    var status = r.status || "unknown";
    var amount = num(r.amount);
    if (checked) {
      if (amount > 0) status = "paid";
      else if (status === "paid") status = "unknown";
    } else {
      if (status === "paid") status = "unpaid";
    }
    el.disabled = true;
    saveRecord(y, m, b, { checked: checked, status: status }).then(function () {
      if (checked && amount === 0) CP.toast("체크만으로는 금액이 확정되지 않습니다. 금액을 선택하거나 직접 입력하세요.");
    }).catch(function (e) { el.disabled = false; el.checked = !checked; CP.handleRpcError(e); });
  }

  function onSetAmount(y, m, b, val) {
    val = Math.max(0, Math.round(num(val)));
    var r = CP.getRec(y, m, b);
    var status = r.status || "unknown";
    if (val > 0 && r.checked && status !== "paid") status = "paid";
    if (val === 0 && status === "paid") status = "unknown";
    return saveRecord(y, m, b, { amount: val, status: status }).catch(function (e) { CP.handleRpcError(e); });
  }

  function onAmtSelChange(el) {
    var y = Number(el.getAttribute("data-y")), m = Number(el.getAttribute("data-m")), b = el.getAttribute("data-b");
    if (el.value === "__custom") {
      var wrap = el.parentNode;
      var inp = wrap ? wrap.querySelector(".amt-in") : null;
      CP.renderSheet();
      if (inp) {
        var again = document.querySelector('.sheet-tbl-wrap .amt-in[data-y="' + y + '"][data-m="' + m + '"][data-b="' + CSS.escape(b) + '"]');
        if (again) { again.focus(); if (again.select) again.select(); }
      }
      return;
    }
    var v = Number(el.value);
    if (!isFinite(v)) v = 0;
    el.disabled = true;
    onSetAmount(y, m, b, v).then(function () { });
  }

  function onDateChange(el) {
    var y = Number(el.getAttribute("data-y")), m = Number(el.getAttribute("data-m"));
    var mo = CP.monOf(y, m);
    el.disabled = true;
    CP.rpc("compassion_save_month", { p_token: S.token, p_year: y, p_month: m, p_submitted_date: el.value || "", p_memo: mo.memo || "" })
      .then(function (row) {
        S.months = S.months.filter(function (x) { return !(x.year === y && x.month === m); });
        if (row) S.months.push(row);
        CP.renderSheet();
        CP.updatePrintArea();
      }).catch(function (e) { el.disabled = false; CP.handleRpcError(e); });
  }

  function onDonorChange(el) {
    var val = (el.value || "").trim();
    if (val === (S.settings.donor_name || "")) return;
    el.disabled = true;
    CP.rpc("compassion_save_settings", { p_token: S.token, p_settings: { donor_name: val } }).then(function (st) {
      S.settings = st;
      CP.renderSheet();
      CP.toast("기부자명을 저장했습니다.");
    }).catch(function (e) { el.disabled = false; CP.handleRpcError(e); });
  }

  /* ---------- 동별 상세 모달 ---------- */
  function openRecDetail(y, m, b) {
    var r = CP.getRec(y, m, b);
    var canEdit = CP.canEditFunds();
    var items = CP.paymentListFor(y, m).filter(function (it) { return it.child.building === b; });
    var sum = 0;
    items.forEach(function (it) { if (it.status === "paid") sum += it.paid; });

    var payTable = items.length ?
      '<div class="table-wrap"><table class="tbl compact"><thead><tr><th>아동명</th><th>학년</th><th>적용 목표액</th><th>납부액</th><th>상태</th></tr></thead><tbody>' +
      items.map(function (it) {
        return "<tr><td>" + esc(it.child.name) + "</td><td>" + esc(it.child.grade || "—") + "</td><td>" + won(it.expected) + "</td><td>" + won(it.paid) + "</td><td>" + CP.statusBadge(it.status) + "</td></tr>";
      }).join("") + '</tbody><tfoot><tr><th colspan="3">납부 완료 합계</th><th>' + won(sum) + "</th><th>" + items.filter(function (x) { return x.status === "paid"; }).length + "명</th></tr></tfoot></table></div>"
      : '<p class="muted small">이 달 ' + esc(b) + "에 해당하는 아동 수납 기록이 없습니다. 아동의 소속 동이 ‘" + esc(b) + "’인지 확인하세요.</p>";

    var html = '<div class="modal-head"><h3>' + y + "년 " + m + "월 · " + esc(b) + ' 상세</h3><button type="button" class="modal-x" data-modal-close aria-label="닫기">✕</button></div>' +
      '<div class="modal-body">' +
        '<div class="form-grid">' +
          '<label class="fld"><span>납부 여부 체크</span><label class="chk-line"><input type="checkbox" id="rdChecked"' + (r.checked ? " checked" : "") + (canEdit ? "" : " disabled") + '> 납부 확인</label></label>' +
          '<label class="fld"><span>상태</span><select id="rdStatus"' + (canEdit ? "" : " disabled") + '>' +
            ["paid", "unpaid", "unknown"].map(function (st) { return '<option value="' + st + '"' + (r.status === st ? " selected" : "") + ">" + CP.ST_LABEL[st] + "</option>"; }).join("") + "</select></label>" +
          '<label class="fld"><span>납부 금액</span><input id="rdAmount" type="number" min="0" step="1000" value="' + (num(r.amount) ? num(r.amount) : "") + '" placeholder="0"' + (canEdit ? "" : " disabled") + "></label>" +
          '<label class="fld"><span>납부 날짜</span><input id="rdDate" type="date" value="' + esc(r.paid_date || "") + '"' + (canEdit ? "" : " disabled") + "></label>" +
          '<label class="fld span2"><span>메모</span><input id="rdMemo" type="text" maxlength="1000" value="' + esc(r.memo || "") + '" placeholder="메모(선택)"' + (canEdit ? "" : " disabled") + "></label>" +
        "</div>" +
        '<div class="detail-pay">' +
          '<div class="card-head"><h4>이 달 ' + esc(b) + " 아동별 수납 내역</h4>" +
          (canEdit ? '<button type="button" class="btn small ' + (sum > 0 ? "navy" : "ghost") + '" id="rdApplySum"' + (sum > 0 ? "" : " disabled") + ">" + (sum > 0 ? won(sum) + " 확인표에 반영" : "반영할 수납 없음") + "</button>" : "") +
          "</div>" + payTable +
          '<p class="hint">금액·상태는 ‘수납 내역’에서 아동별로 입력합니다. 여기서는 그 합계를 이 동의 확인표 금액에 반영할 수 있습니다.</p>' +
        "</div>" +
        '<p class="field-err" id="rdErr" role="alert" hidden></p>' +
      "</div>" +
      '<div class="modal-foot"><button type="button" class="btn ghost" data-modal-close>닫기</button>' +
      (canEdit ? '<button type="button" class="btn navy" id="rdSave">저장</button>' : "") + "</div>";

    var mEl = CP.openModal(html);
    if (!canEdit) return;

    function readForm() {
      return {
        checked: $("rdChecked").checked,
        status: $("rdStatus").value,
        amount: Math.max(0, Math.round(num($("rdAmount").value))),
        paid_date: $("rdDate").value || "",
        memo: $("rdMemo").value || ""
      };
    }
    $("rdStatus").addEventListener("change", function () {
      if (this.value === "paid") { $("rdChecked").checked = true; if (!num($("rdAmount").value) && !$("rdAmount").value) { /* leave empty */ } }
      if (this.value === "unpaid" || this.value === "unknown") $("rdChecked").checked = false;
    });
    $("rdSave").addEventListener("click", function () {
      var btn = this; btn.disabled = true;
      var f = readForm();
      if (f.status === "paid" && !$("rdAmount").value) {
        // 금액을 비워 둔 채 완료라면 0원으로 저장되지 않도록 막지 않고 그대로 저장하되 안내
      }
      saveRecord(y, m, b, f).then(function () {
        CP.closeModal(); CP.toast(y + "년 " + m + "월 " + b + " 기록을 저장했습니다.");
      }).catch(function (e) { btn.disabled = false; $("rdErr").textContent = CP.errText(e); $("rdErr").hidden = false; });
    });
    $("rdApplySum").addEventListener("click", function () {
      if (sum <= 0) return;
      var f = readForm();
      f.amount = sum;
      f.checked = true;
      f.status = "paid";
      if (!$("rdDate").value) f.paid_date = CP.todayStr();
      saveRecord(y, m, b, f).then(function () {
        CP.closeModal();
        CP.toast("아동별 수납 합계 " + won(sum) + "을 " + b + " 확인표 금액에 반영했습니다.");
      }).catch(function (e) { $("rdErr").textContent = CP.errText(e); $("rdErr").hidden = false; });
    });
  }
  CP.openRecDetail = openRecDetail;

  /* ---------- 확인표 렌더 ---------- */
  CP.renderSheet = function () {
    var y = S.sheetYear;
    $("sheetYearSel").innerHTML = CP.yearOptionsHtml(y);
    $("sheetYearSel").onchange = function () { S.sheetYear = Number(this.value); CP.renderSheet(); CP.updatePrintArea(); };
    $("btnSheetView").textContent = S.sheetView === "card" ? "표 보기" : "카드 보기";
    $("btnSheetView").onclick = function () {
      S.sheetView = S.sheetView === "card" ? "table" : "card";
      try { localStorage.setItem("compassion_sheet_view_v2", S.sheetView); } catch (e) {}
      CP.renderSheet();
    };
    $("chkPayRef").checked = !!S.showPayRef;
    $("chkPayRef").onchange = function () {
      S.showPayRef = this.checked;
      try { localStorage.setItem("compassion_sheet_payref_v2", S.showPayRef ? "1" : "0"); } catch (e) {}
      CP.renderSheet();
    };
    $("btnSheetPrint").onclick = function () { CP.printSheet(S.sheetYear); };
    $("btnSheetSnapshot").onclick = function () { CP.openSnapshotModal(S.sheetYear); };

    var paper = $("sheetPaper");
    paper.classList.toggle("mode-card", S.sheetView === "card");
    paper.innerHTML = buildPaper(y);

    if (!$("page-sheet")._sheetBound) {
      $("page-sheet")._sheetBound = true;
      var page = $("page-sheet");
      page.addEventListener("change", function (e) {
        var t = e.target;
        if (!t || !t.classList) return;
        if (t.classList.contains("chk")) onChkChange(t);
        else if (t.classList.contains("amt-sel")) onAmtSelChange(t);
        else if (t.classList.contains("amt-in")) {
          var y2 = Number(t.getAttribute("data-y")), m2 = Number(t.getAttribute("data-m")), b2 = t.getAttribute("data-b");
          t.disabled = true;
          onSetAmount(y2, m2, b2, Number(t.value) || 0);
        } else if (t.classList.contains("date-in")) onDateChange(t);
        else if (t.id === "donorNameIn") onDonorChange(t);
      });
      page.addEventListener("click", function (e) {
        var t = e.target.closest("[data-act]");
        if (!t) return;
        var act = t.getAttribute("data-act");
        if (act === "rec-detail") openRecDetail(Number(t.getAttribute("data-y")), Number(t.getAttribute("data-m")), t.getAttribute("data-b"));
        else if (act === "go-goals") CP.setPage("settings");
      });
    }
  };
})();
