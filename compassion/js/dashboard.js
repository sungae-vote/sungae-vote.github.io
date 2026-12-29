/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · dashboard.js (1. 대시보드)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;

  /* ---------- 공용 SVG 차트 ---------- */
  CP.barChartSvg = function (data, opts) {
    opts = opts || {};
    var W = 720, H = 280, L = 58, R = 14, T = 18, B = 34;
    var innerW = W - L - R, innerH = H - T - B;
    var maxV = 0;
    data.forEach(function (d) { maxV = Math.max(maxV, num(d.goal), num(d.actual)); });
    var max = CP.niceMax(maxV || 1);
    var gridN = 4;
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.aria || "월별 그래프") + '" preserveAspectRatio="xMidYMid meet">';
    for (var i = 0; i <= gridN; i++) {
      var val = max * i / gridN;
      var gy0 = T + innerH - (innerH * i / gridN);
      svg += '<line x1="' + L + '" y1="' + gy0 + '" x2="' + (W - R) + '" y2="' + gy0 + '" stroke="#e2e9f2" stroke-width="1"/>' +
        '<text x="' + (L - 8) + '" y="' + (gy0 + 4) + '" text-anchor="end" font-size="11" fill="#6b7c94">' + esc(CP.wonShort(Math.round(val))) + "</text>";
    }
    var n = data.length || 1;
    var gw = innerW / n;
    var bw = Math.min(15, gw * 0.3);
    data.forEach(function (d, i) {
      var cx = L + gw * i + gw / 2;
      var gh = innerH * (num(d.goal) / max), ah = innerH * (num(d.actual) / max);
      var gy = T + innerH - gh, ay = T + innerH - ah;
      svg += '<rect x="' + (cx - bw - 1.5) + '" y="' + gy + '" width="' + bw + '" height="' + gh + '" rx="2" fill="#bcd6f3"><title>' + d.month + "월 목표 " + won(d.goal) + "</title></rect>";
      svg += '<rect x="' + (cx + 1.5) + '" y="' + ay + '" width="' + bw + '" height="' + ah + '" rx="2" fill="' + (opts.actualColor || "#1b3a63") + '"><title>' + d.month + "월 실제 납부 " + won(d.actual) + "</title></rect>";
      svg += '<text x="' + cx + '" y="' + (H - 12) + '" text-anchor="middle" font-size="11" fill="#475569">' + d.month + "월</text>";
    });
    svg += '<line x1="' + L + '" y1="' + (T + innerH) + '" x2="' + (W - R) + '" y2="' + (T + innerH) + '" stroke="#94a3b8" stroke-width="1"/>';
    svg += "</svg>";
    return svg;
  };

  CP.hBarChartSvg = function (items, opts) {
    opts = opts || {};
    var W = 560, rowH = 30, L = 58, R = 86, T = 8, B = 8;
    var H = T + B + Math.max(1, items.length) * rowH;
    var innerW = W - L - R;
    var max = 1;
    items.forEach(function (it) { max = Math.max(max, num(it.value)); });
    max = CP.niceMax(max);
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.aria || "가로 막대 그래프") + '" preserveAspectRatio="xMidYMid meet">';
    items.forEach(function (it, i) {
      var y = T + i * rowH;
      var bw = innerW * (num(it.value) / max);
      svg += '<text x="' + (L - 8) + '" y="' + (y + 19) + '" text-anchor="end" font-size="12" font-weight="700" fill="#334155">' + esc(it.label) + "</text>";
      svg += '<rect x="' + L + '" y="' + (y + 6) + '" width="' + innerW + '" height="16" rx="4" fill="#eef3f9"/>';
      svg += '<rect x="' + L + '" y="' + (y + 6) + '" width="' + Math.max(bw, num(it.value) > 0 ? 2 : 0) + '" height="16" rx="4" fill="' + (opts.color || "#1b3a63") + '"><title>' + esc(it.label) + " " + won(it.value) + "</title></rect>";
      svg += '<text x="' + (L + innerW + 8) + '" y="' + (y + 19) + '" font-size="12" font-weight="700" fill="#0f2544">' + esc(won(it.value)) + "</text>";
    });
    svg += "</svg>";
    return svg;
  };

  function kpi(label, value, sub, cls) {
    return '<div class="kpi' + (cls ? " " + cls : "") + '"><div class="k-label">' + esc(label) + '</div><div class="k-val">' + value + "</div>" +
      (sub ? '<div class="k-sub">' + sub + "</div>" : "") + "</div>";
  }

  CP.renderDashboard = function () {
    var y = S.dashYear, m = S.dashMonth;
    $("dashYear").innerHTML = CP.yearOptionsHtml(y);
    $("dashMonth").innerHTML = CP.monthOptionsHtml(m);
    $("dashYear").onchange = function () { S.dashYear = Number(this.value); CP.renderDashboard(); };
    $("dashMonth").onchange = function () { S.dashMonth = Number(this.value); CP.renderDashboard(); };

    var active = CP.activeChildren();
    var ms = CP.monthStats(y, m);
    var ys = CP.yearStats(y);

    $("dashKpis").innerHTML =
      kpi("전체 후원 참여 아동 수", active.length + "명", "전체 등록 " + S.childrenBasic.length + "명") +
      kpi(y + "년 " + m + "월 후원금 목표액", esc(won(ms.goal)), "참여 아동 기준 자동 계산") +
      kpi("이번 달 실제 납부 금액", esc(won(ms.actual)), "목표 대비 <b>" + ms.rate + "%</b>", "k-sky") +
      kpi("납부 완료 인원", ms.paid + "명", "이번 달 기준", "k-green") +
      kpi("미납 인원", ms.unpaid + "명", "이번 달 기준", "k-red") +
      kpi("미확인 인원", ms.unknown + "명", "이번 달 기준", "k-amber") +
      kpi("연간 누적 후원금", esc(won(ys.total.actual)), y + "년 1~12월 실제 납부 합계", "k-navy");

    $("dashChart").innerHTML = CP.barChartSvg(ys.months, { aria: y + "년 월별 후원 현황" });

    // 상태 요약
    $("dashSummarySub").textContent = y + "년 " + m + "월 · 총 " + ms.total + "명";
    var pct = function (n) { return ms.total > 0 ? (n / ms.total * 100) : 0; };
    $("dashStatusBar").innerHTML = ms.total > 0 ?
      '<div class="stackbar"><span class="sb-paid" style="width:' + pct(ms.paid) + '%" title="납부 완료 ' + ms.paid + '명"></span><span class="sb-unpaid" style="width:' + pct(ms.unpaid) + '%" title="미납 ' + ms.unpaid + '명"></span><span class="sb-unknown" style="width:' + pct(ms.unknown) + '%" title="미확인 ' + ms.unknown + '명"></span></div>' +
      '<div class="stack-legend"><span><i class="dot paid"></i>납부 완료 ' + ms.paid + '명</span><span><i class="dot unpaid"></i>미납 ' + ms.unpaid + '명</span><span><i class="dot unknown"></i>미확인 ' + ms.unknown + '명</span></div>'
      : '<p class="muted small">이 달에 집계할 아동이 없습니다.</p>';

    var mrows = ys.months.map(function (mm) {
      return '<tr class="' + (mm.month === m ? "row-hl" : "") + '"><td>' + mm.month + "월</td><td>" + won(mm.goal) + "</td><td><b>" + won(mm.actual) + "</b></td><td>" + mm.paid + "</td><td>" + mm.unpaid + "</td><td>" + mm.unknown + "</td><td>" + mm.rate + "%</td></tr>";
    }).join("");
    $("dashMonthSummary").innerHTML = '<table class="tbl compact"><thead><tr><th>월</th><th>목표</th><th>실제 납부</th><th>완료</th><th>미납</th><th>미확인</th><th>달성률</th></tr></thead><tbody>' + mrows + "</tbody></table>";

    // 미납·미확인 빠른 목록
    var openList = ms.list.filter(function (it) { return it.status !== "paid"; });
    $("dashOpenSub").textContent = y + "년 " + m + "월 · " + openList.length + "명";
    if (!S.childrenBasic.length) {
      $("dashOpenList").innerHTML = '<div class="empty-box"><b>아직 등록된 아동이 없습니다.</b><p>아동 개인 정보 관리에서 아동을 추가하거나, 관리자 설정에서 연도·금액 규칙을 확인하세요.</p><button type="button" class="btn ghost" data-act="go-children">아동 개인 정보 관리로 이동</button></div>';
    } else if (!openList.length) {
      $("dashOpenList").innerHTML = '<div class="empty-box"><b>이 달은 미납·미확인 아동이 없습니다.</b><p>모든 참여 아동이 납부 완료되었습니다.</p></div>';
    } else {
      var canEdit = CP.canEditFunds();
      var rows = openList.map(function (it) {
        var c = it.child;
        return '<tr><td><b>' + esc(c.name) + "</b></td><td>" + esc(c.building || "—") + "</td><td>" + esc(c.grade || "—") + "</td><td>" + won(it.expected) + "</td><td>" + CP.statusBadge(it.status) + "</td>" +
          '<td class="act-cell">' + (canEdit ? '<button type="button" class="btn mini navy" data-act="quick-paid" data-cid="' + c.id + '">완료 처리</button>' : "") +
          '<button type="button" class="btn mini ghost" data-act="go-payments">수납 내역에서 보기</button></td></tr>';
      }).join("");
      $("dashOpenList").innerHTML = '<div class="table-wrap"><table class="tbl"><thead><tr><th>아동 이름</th><th>소속 동</th><th>학년</th><th>적용 목표액</th><th>상태</th><th>관리</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
    }

    // 이벤트 (위임)
    var box = $("page-dashboard");
    if (!box._dashBound) {
      box._dashBound = true;
      box.addEventListener("click", function (e) {
        var t = e.target.closest("[data-act]");
        if (!t) return;
        var act = t.getAttribute("data-act");
        if (act === "go-children") { CP.setPage("children"); }
        else if (act === "go-payments") {
          S.pay.year = S.dashYear; S.pay.month = S.dashMonth; S.pay.status = "전체"; S.pay.onlyOpen = false; S.pay.q = ""; S.pay.building = "전체";
          CP.setPage("payments");
        } else if (act === "quick-paid") {
          var cid = t.getAttribute("data-cid");
          var item = CP.paymentListFor(S.dashYear, S.dashMonth).filter(function (x) { return x.child.id === cid; })[0];
          if (!item) return;
          t.disabled = true;
          CP.rpc("compassion_save_payment", {
            p_token: S.token, p_year: S.dashYear, p_month: S.dashMonth, p_child_id: cid,
            p_expected_amount: item.rec ? item.rec.expected_amount : item.expected,
            p_paid_amount: item.expected, p_status: "paid", p_paid_date: CP.todayStr(), p_memo: item.memo || ""
          }).then(function () {
            CP.toast(item.child.name + " 아동을 납부 완료로 처리했습니다.");
            return CP.reloadData();
          }).then(function () { CP.renderDashboard(); })
            .catch(function (err) { t.disabled = false; CP.handleRpcError(err); });
        }
      });
    }
  };
})();
