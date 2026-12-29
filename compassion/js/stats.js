/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · stats.js (5. 월별 통계)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var $ = CP.$, esc = CP.esc, won = CP.won, num = CP.num;

  function kpi(label, value, sub, cls) {
    return '<div class="kpi' + (cls ? " " + cls : "") + '"><div class="k-label">' + esc(label) + '</div><div class="k-val">' + value + "</div>" + (sub ? '<div class="k-sub">' + sub + "</div>" : "") + "</div>";
  }

  CP.renderStats = function () {
    var y = S.statsYear;
    $("statsYear").innerHTML = CP.yearOptionsHtml(y);
    $("statsYear").onchange = function () { S.statsYear = Number(this.value); CP.renderStats(); };

    var ys = CP.yearStats(y);
    var cs = CP.childYearStats(y);
    var blds = S.settings.buildings || [];
    var activeN = CP.activeChildren().length;

    $("statsKpis").innerHTML =
      kpi("연간 총 후원금 (실제 납부)", esc(won(ys.total.actual)), y + "년 1~12월 합계", "k-navy") +
      kpi("연간 목표액", esc(won(ys.total.goal)), "참여 아동 " + activeN + "명 기준") +
      kpi("달성률", ys.total.rate + "%", won(ys.total.actual) + " / " + won(ys.total.goal), "k-sky") +
      kpi("납부 완료 (연간 누적 인원)", ys.total.paid + "명", "월별 완료 인원 합계", "k-green") +
      kpi("미납 · 미확인 (연간 누적)", (ys.total.unpaid + ys.total.unknown) + "명", "미납 " + ys.total.unpaid + " · 미확인 " + ys.total.unknown, "k-amber");

    $("statsMonthTitle").textContent = y + "년 월별 후원 통계";
    var mrows = ys.months.map(function (m) {
      return "<tr><td><b>" + m.month + "월</b></td><td class=\"num\">" + won(m.goal) + "</td><td class=\"num\"><b>" + won(m.actual) + "</b></td><td>" + m.paid + "명</td><td>" + m.unpaid + "명</td><td>" + m.unknown + "명</td><td>" + m.rate + "%</td></tr>";
    }).join("");
    $("statsMonthTable").innerHTML = "<thead><tr><th>월</th><th>목표액</th><th>월별 총 납부 금액</th><th>납부 완료 인원</th><th>미납 인원</th><th>미확인 인원</th><th>달성률</th></tr></thead><tbody>" + mrows +
      '<tr class="row-year"><td>합계</td><td class="num">' + won(ys.total.goal) + '</td><td class="num">' + won(ys.total.actual) + "</td><td>" + ys.total.paid + "명</td><td>" + ys.total.unpaid + "명</td><td>" + ys.total.unknown + "명</td><td>" + ys.total.rate + "%</td></tr></tbody>";

    // 동별 (소속 동이 비었거나 목록에 없는 아동은 ‘미지정’으로 묶어 합계가 일치하도록 함)
    var bStats = CP.buildingBreakdown(y);
    $("statsBuildingChart").innerHTML = bStats.length
      ? CP.hBarChartSvg(bStats.map(function (b) { return { label: b.building, value: b.paid }; }), { aria: y + "년 동별 후원금 합계" })
      : '<p class="muted small">등록된 동이 없습니다.</p>';
    $("statsBuildingTable").innerHTML = "<thead><tr><th>동</th><th>아동 수</th><th>연간 목표</th><th>연간 납부</th><th>달성률</th></tr></thead><tbody>" +
      bStats.map(function (b) {
        return "<tr><td><b>" + esc(b.building) + "</b></td><td>" + b.n + '명</td><td class="num">' + won(b.goal) + '</td><td class="num">' + won(b.paid) + "</td><td>" + b.rate + "%</td></tr>";
      }).join("") +
      '<tr class="row-year"><td>합계</td><td>' + cs.length + '명</td><td class="num">' + won(ys.total.goal) + '</td><td class="num">' + won(ys.total.actual) + "</td><td>" + ys.total.rate + "%</td></tr></tbody>";

    // 월별 비교 그래프
    $("statsCompareChart").innerHTML = CP.barChartSvg(ys.months, { aria: y + "년 월별 목표 대비 실제 납부" }) +
      '<div class="legend center"><span class="lg goal">목표</span><span class="lg act">실제 납부</span></div>';

    // 아동별
    $("statsChildTable").innerHTML = "<thead><tr><th>아동명</th><th>소속 동</th><th>학년</th><th>연간 목표</th><th>연간 납부</th><th>납부 완료 월수</th><th>달성률</th></tr></thead><tbody>" +
      (cs.length ? cs.map(function (o) {
        return "<tr><td><b>" + esc(o.child.name) + "</b></td><td>" + esc(o.child.building || "—") + "</td><td>" + esc(o.child.grade || "—") + "</td><td class=\"num\">" + won(o.goal) + "</td><td class=\"num\"><b>" + won(o.paid) + "</b></td><td>" + o.paidMonths + " / 12개월</td><td>" + (o.goal > 0 ? Math.round(o.paid / o.goal * 100) : 0) + "%</td></tr>";
      }).join("") : '<tr><td colspan="7" class="empty-cell">참여 아동 또는 납부 기록이 없습니다.</td></tr>') +
      (cs.length ? '<tr class="row-year"><td>합계</td><td></td><td></td><td class="num">' + won(ys.total.goal) + '</td><td class="num">' + won(ys.total.actual) + "</td><td></td><td>" + ys.total.rate + "%</td></tr>" : "") + "</tbody>";
  };
})();
