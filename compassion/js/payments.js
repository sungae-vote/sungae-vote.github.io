/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · payments.js (4. 후원금 수납 내역)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;

  function filteredList() {
    var p = S.pay;
    var q = (p.q || "").trim().toLowerCase();
    return CP.paymentListFor(p.year, p.month).filter(function (it) {
      if (p.building !== "전체" && it.child.building !== p.building) return false;
      if (p.status !== "전체" && it.status !== p.status) return false;
      if (p.onlyOpen && it.status === "paid") return false;
      if (q && String(it.child.name || "").toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function savePayment(y, m, cid, expected, paid, status, paidDate, memo) {
    return CP.rpc("compassion_save_payment", {
      p_token: S.token, p_year: y, p_month: m, p_child_id: cid,
      p_expected_amount: Math.max(0, Math.round(num(expected))),
      p_paid_amount: Math.max(0, Math.round(num(paid))),
      p_status: status, p_paid_date: paidDate || "", p_memo: memo || ""
    }).then(function (saved) {
      var found = false;
      for (var i = 0; i < S.payments.length; i++) {
        var x = S.payments[i];
        if (x.year === y && x.month === m && x.child_id === cid) { S.payments[i] = saved; found = true; break; }
      }
      if (!found) S.payments.push(saved);
      renderPaymentsContent();
      return saved;
    });
  }

  function renderPaymentsContent() {
    var p = S.pay, y = p.year, m = p.month;
    var canEdit = CP.canEditFunds();
    var ms = CP.monthStats(y, m);
    var kpi = function (label, value, cls) {
      return '<div class="kpi' + (cls ? " " + cls : "") + '"><div class="k-label">' + esc(label) + '</div><div class="k-val">' + value + "</div></div>";
    };
    $("paySummary").innerHTML =
      kpi(y + "년 " + m + "월 목표액 합계", esc(won(ms.goal))) +
      kpi("실제 납부 합계", esc(won(ms.actual)), "k-sky") +
      kpi("납부 완료", ms.paid + "명", "k-green") +
      kpi("미납", ms.unpaid + "명", "k-red") +
      kpi("미확인", ms.unknown + "명", "k-amber");

    $("payHint").textContent = canEdit
      ? "각 항목을 바꾸면 즉시 저장됩니다. 이미 저장된 과거 월의 목표액·납부 기록은 금액 규칙을 바꿔도 그대로 유지됩니다."
      : "담당 관리자 계정은 조회만 가능합니다. 금액·상태 수정은 회장 또는 회계 계정으로 로그인하세요.";

    var list = filteredList();
    // 정리: 삭제된 아동 선택 해제
    Object.keys(S.paySel).forEach(function (cid) {
      if (!list.some(function (it) { return it.child.id === cid; })) delete S.paySel[cid];
    });
    var selected = Object.keys(S.paySel).filter(function (k) { return S.paySel[k]; });

    // 일괄 처리 바
    var bar = $("payBulkBar");
    if (canEdit && selected.length) {
      bar.hidden = false;
      bar.innerHTML = '<div class="bulk-inner"><b>선택 ' + selected.length + '명</b>' +
        '<select id="bulkStatus" class="sel"><option value="">상태 변경 안 함</option><option value="paid">납부 완료</option><option value="unpaid">미납</option><option value="unknown">미확인</option></select>' +
        '<input id="bulkAmount" class="inp sm" type="number" min="0" placeholder="금액(비우면 유지)">' +
        '<input id="bulkDate" class="inp sm" type="date" title="납부 날짜">' +
        '<button type="button" id="btnBulkApply" class="btn navy small">선택 일괄 적용</button>' +
        '<button type="button" id="btnBulkClear" class="btn ghost small">선택 해제</button></div>';
      $("btnBulkClear").onclick = function () { S.paySel = {}; renderPaymentsContent(); };
      $("btnBulkApply").onclick = applyBulk;
    } else {
      bar.hidden = true;
      bar.innerHTML = "";
    }

    // 표
    var all = CP.paymentListFor(y, m);
    var thead = "<thead><tr>" +
      (canEdit ? '<th class="chk-col"><input type="checkbox" id="paySelAll" aria-label="전체 선택"></th>' : "") +
      "<th>아동 이름</th><th>소속 동</th><th>학년</th><th>적용 목표액</th><th>실제 납부 금액</th><th>납부 상태</th><th>납부 날짜</th><th>메모</th></tr></thead>";

    var rows = list.map(function (it) {
      var c = it.child, cid = c.id;
      var rec = it.rec;
      return '<tr data-cid="' + esc(cid) + '">' +
        (canEdit ? '<td class="chk-col"><input type="checkbox" class="rowsel" data-cid="' + esc(cid) + '"' + (S.paySel[cid] ? " checked" : "") + ' aria-label="' + esc(c.name) + ' 선택"></td>' : "") +
        "<td><b>" + esc(c.name) + "</b></td>" +
        "<td>" + esc(c.building || "—") + "</td>" +
        "<td>" + esc(c.grade || "—") + "</td>" +
        "<td class=\"num\">" + won(it.expected) + (rec ? "" : ' <span class="muted xs">(규칙 자동)</span>') + "</td>" +
        '<td class="num"><input type="number" class="cell-in num-in" data-cid="' + esc(cid) + '" data-field="paid_amount" min="0" step="1000" value="' + (rec ? it.paid : "") + '" placeholder="0"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(c.name) + ' 납부 금액"></td>' +
        '<td><select class="cell-sel st-' + it.status + '" data-cid="' + esc(cid) + '" data-field="status"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(c.name) + ' 납부 상태">' +
          ["paid", "unpaid", "unknown"].map(function (st) { return '<option value="' + st + '"' + (it.status === st ? " selected" : "") + ">" + CP.ST_LABEL[st] + "</option>"; }).join("") + "</select></td>" +
        '<td><input type="date" class="cell-in date-in2" data-cid="' + esc(cid) + '" data-field="paid_date" value="' + esc(it.paid_date || "") + '"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(c.name) + ' 납부 날짜"></td>' +
        '<td><input type="text" class="cell-in memo-in" data-cid="' + esc(cid) + '" data-field="memo" maxlength="1000" value="' + esc(it.memo || "") + '" placeholder="메모"' + (canEdit ? "" : " disabled") + ' aria-label="' + esc(c.name) + ' 메모"></td>' +
        "</tr>";
    }).join("");

    var emptyText = all.length ?
      (list.length ? "" : "조건에 맞는 아동이 없습니다. 필터를 바꿔 보세요.") :
      "이 달에 표시할 아동이 없습니다. 아동 개인 정보 관리에서 아동을 등록하거나 연도·월을 바꿔 보세요.";
    var tbody = rows || '<tr><td colspan="' + (canEdit ? 9 : 8) + '" class="empty-cell">' + esc(emptyText) + "</td></tr>";
    $("payTable").innerHTML = thead + "<tbody>" + tbody + "</tbody>";

    var selAll = $("paySelAll");
    if (selAll) {
      selAll.checked = list.length > 0 && list.every(function (it) { return !!S.paySel[it.child.id]; });
      selAll.onchange = function () {
        var on = this.checked;
        list.forEach(function (it) { if (on) S.paySel[it.child.id] = true; else delete S.paySel[it.child.id]; });
        renderPaymentsContent();
      };
    }

    // 동별 집계 비교
    var blds = S.settings.buildings || [];
    var cmpRows = blds.map(function (b) {
      var r = CP.recOf(y, m, b) || { amount: 0, checked: false, status: "unknown", paid_date: "", memo: "" };
      var ps = CP.paySumForBuilding(y, m, b);
      var diff = num(r.amount) - ps.sum;
      return '<tr><td><b>' + esc(b) + "</b></td><td class=\"num\">" + won(r.amount) + "</td><td class=\"num\">" + won(ps.sum) + " <span class=\"muted xs\">(" + ps.cnt + "명)</span></td><td class=\"num\">" +
        (diff === 0 ? "0원" : (diff > 0 ? "+" : "") + won(diff)) + "</td>" +
        "<td>" + (canEdit ? '<button type="button" class="btn mini ' + (ps.sum > 0 ? "navy" : "ghost") + '" data-act="apply-building" data-b="' + esc(b) + '"' + (ps.sum > 0 ? "" : " disabled") + ">" + (ps.sum > 0 ? "수납 합계 반영" : "반영할 수납 없음") + "</button>" : "—") + "</td></tr>";
    }).join("");
    var totRec = 0, totPay = 0;
    blds.forEach(function (b) { totRec += num((CP.recOf(y, m, b) || {}).amount); totPay += CP.paySumForBuilding(y, m, b).sum; });
    $("payCompare").innerHTML = "<thead><tr><th>동</th><th>확인표 금액</th><th>아동 수납 합계(납부 완료)</th><th>차이</th><th>확인표 반영</th></tr></thead><tbody>" + cmpRows +
      '<tr class="row-year"><td>합계</td><td class="num">' + won(totRec) + '</td><td class="num">' + won(totPay) + '</td><td class="num">' + ((totRec - totPay) === 0 ? "0원" : (totRec - totPay > 0 ? "+" : "") + won(totRec - totPay)) + "</td><td></td></tr></tbody>";
  }

  function applyBulk() {
    var p = S.pay, y = p.year, m = p.month;
    var ids = Object.keys(S.paySel).filter(function (k) { return S.paySel[k]; });
    if (!ids.length) return;
    var bStatus = $("bulkStatus").value;
    var amtRaw = $("bulkAmount").value;
    var bDate = $("bulkDate").value;
    if (!bStatus && String(amtRaw).trim() === "" && !bDate) { CP.toast("바꿀 상태·금액·날짜 중 하나를 입력해 주세요.", "err"); return; }
    var list = CP.paymentListFor(y, m);
    var btn = $("btnBulkApply");
    btn.disabled = true;
    var jobs = [];
    ids.forEach(function (cid) {
      var it = list.filter(function (x) { return x.child.id === cid; })[0];
      if (!it) return;
      var status = bStatus || it.status;
      var paid = String(amtRaw).trim() !== "" ? Math.max(0, Math.round(num(amtRaw))) : it.paid;
      if (status === "paid" && paid === 0 && it.status !== "paid") paid = it.expected;
      var paidDate = bDate || it.paid_date || "";
      if (status === "paid" && !paidDate) paidDate = CP.todayStr();
      var expected = it.rec ? it.rec.expected_amount : it.expected;
      jobs.push(CP.rpc("compassion_save_payment", {
        p_token: S.token, p_year: y, p_month: m, p_child_id: cid,
        p_expected_amount: expected, p_paid_amount: paid, p_status: status, p_paid_date: paidDate, p_memo: it.memo || ""
      }));
    });
    Promise.all(jobs).then(function () {
      S.paySel = {};
      CP.toast(ids.length + "명에게 일괄 적용했습니다.");
      return CP.reloadData();
    }).then(function () { CP.renderPayments(); })
      .catch(function (e) { btn.disabled = false; CP.handleRpcError(e); });
  }

  function onRowFieldChange(el) {
    if (!CP.canEditFunds()) return;
    var cid = el.getAttribute("data-cid"), field = el.getAttribute("data-field");
    var y = S.pay.year, m = S.pay.month;
    var it = CP.paymentListFor(y, m).filter(function (x) { return x.child.id === cid; })[0];
    if (!it) return;
    var next = {
      expected: it.rec ? num(it.rec.expected_amount) : it.expected,
      paid: it.paid, status: it.status, paid_date: it.paid_date || "", memo: it.memo || ""
    };
    if (field === "paid_amount") {
      next.paid = Math.max(0, Math.round(num(el.value)));
      if (next.paid > 0 && next.status === "unknown") { next.status = "paid"; if (!next.paid_date) next.paid_date = CP.todayStr(); }
    } else if (field === "status") {
      next.status = el.value;
      if (next.status === "paid") {
        if (next.paid === 0) next.paid = next.expected;
        if (!next.paid_date) next.paid_date = CP.todayStr();
      }
    } else if (field === "paid_date") {
      next.paid_date = el.value || "";
    } else if (field === "memo") {
      next.memo = el.value || "";
    }
    el.disabled = true;
    savePayment(y, m, cid, next.expected, next.paid, next.status, next.paid_date, next.memo)
      .catch(function (e) { CP.handleRpcError(e); renderPaymentsContent(); });
  }

  CP.renderPayments = function () {
    var p = S.pay;
    $("payYear").innerHTML = CP.yearOptionsHtml(p.year);
    $("payMonth").innerHTML = CP.monthOptionsHtml(p.month);
    $("payBuilding").innerHTML = CP.buildingOptionsHtml(p.building, true);
    $("payStatus").value = p.status;
    $("payQ").value = p.q || "";
    $("payOnlyOpen").checked = !!p.onlyOpen;
    renderPaymentsContent();

    if (!$("page-payments")._payBound) {
      var page = $("page-payments");
      page._payBound = true;
      $("payYear").addEventListener("change", function () { S.pay.year = Number(this.value); S.paySel = {}; CP.renderPayments(); });
      $("payMonth").addEventListener("change", function () { S.pay.month = Number(this.value); S.paySel = {}; CP.renderPayments(); });
      $("payBuilding").addEventListener("change", function () { S.pay.building = this.value; S.paySel = {}; renderPaymentsContent(); });
      $("payStatus").addEventListener("change", function () { S.pay.status = this.value; S.paySel = {}; renderPaymentsContent(); });
      $("payQ").addEventListener("input", function () { S.pay.q = this.value; renderPaymentsContent(); });
      $("payOnlyOpen").addEventListener("change", function () { S.pay.onlyOpen = this.checked; S.paySel = {}; renderPaymentsContent(); });

      page.addEventListener("change", function (e) {
        var t = e.target;
        if (!t || !t.classList) return;
        if (t.classList.contains("rowsel")) {
          var cid = t.getAttribute("data-cid");
          if (t.checked) S.paySel[cid] = true; else delete S.paySel[cid];
          renderPaymentsContent();
        } else if (t.classList.contains("cell-in") || t.classList.contains("cell-sel")) {
          onRowFieldChange(t);
        }
      });
      page.addEventListener("click", function (e) {
        var t = e.target.closest("[data-act='apply-building']");
        if (!t) return;
        var b = t.getAttribute("data-b");
        var y = S.pay.year, m = S.pay.month;
        var ps = CP.paySumForBuilding(y, m, b);
        if (ps.sum <= 0) return;
        var r = CP.getRec(y, m, b);
        t.disabled = true;
        CP.saveRecord(y, m, b, {
          amount: ps.sum, checked: true, status: "paid",
          paid_date: r.paid_date || CP.todayStr()
        }).then(function () {
          CP.toast(b + " 수납 합계 " + won(ps.sum) + "을 확인표에 반영했습니다.");
          renderPaymentsContent();
        }).catch(function (err) { t.disabled = false; CP.handleRpcError(err); });
      });
    }
  };
})();
