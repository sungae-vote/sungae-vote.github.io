/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · print.js
   A4 인쇄 / PDF (확인표 1페이지 · 통계)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;
  var esc = CP.esc, won = CP.won, num = CP.num;

  function checkedBox(on) {
    return '<span class="pr-box' + (on ? " on" : "") + '">' + (on ? "✓" : "") + "</span>";
  }

  function buildSheetPrintHtml(year) {
    var s = S.settings || {};
    var blds = s.buildings || [];
    var colW = blds.length ? ((100 - 8.4 - 9 - 13) / blds.length) : 12;
    var cg = '<colgroup><col style="width:8.4%">' + blds.map(function () { return '<col style="width:' + colW.toFixed(3) + '%">'; }).join("") +
      '<col style="width:9%"><col style="width:13%"></colgroup>';

    var thead = "<thead><tr><th>월</th>" + blds.map(function (b) { return "<th>" + esc(b) + "</th>"; }).join("") + "<th>합계</th><th>제출일자</th></tr></thead>";

    var body = "";
    var yearTotal = 0;
    var byBld = {};
    blds.forEach(function (b) { byBld[b] = 0; });
    for (var m = 1; m <= 12; m++) {
      var mTotal = 0;
      var chkTds = "", amtTds = "";
      blds.forEach(function (b) {
        var r = CP.getRec(year, m, b);
        mTotal += num(r.amount);
        byBld[b] += num(r.amount);
        chkTds += '<td class="pr-chk">' + checkedBox(!!r.checked) + "</td>";
        amtTds += '<td class="pr-amt">' + (num(r.amount) > 0 ? won(r.amount) : "") + "</td>";
      });
      yearTotal += mTotal;
      var mo = CP.monOf(year, m);
      body +=
        '<tr class="pr-row-check"><th class="pr-m">' + m + '월</th>' + chkTds +
        '<td class="pr-sum" rowspan="2">' + won(mTotal) + "</td>" +
        '<td class="pr-date" rowspan="2">' + esc(mo.submitted_date || "") + "</td></tr>" +
        '<tr class="pr-row-amt"><th class="pr-m2">금액</th>' + amtTds + "</tr>";
    }
    var submitted = 0;
    for (var mm = 1; mm <= 12; mm++) if (CP.monOf(year, mm).submitted_date) submitted++;

    var foot = '<tfoot><tr class="pr-foot"><th>연간 합계</th>' +
      blds.map(function (b) { return "<td>" + won(byBld[b]) + "</td>"; }).join("") +
      '<td class="pr-sum">' + won(yearTotal) + "</td><td>제출 " + submitted + "개월</td></tr></tfoot>";

    return '<div class="pr-sheet">' +
      '<div class="pr-title"><div class="pr-year">' + year + '년</div><div class="pr-name">성애원 컴패션 비 확인표</div></div>' +
      '<table class="pr-info"><colgroup><col style="width:14%"><col style="width:36%"><col style="width:14%"><col style="width:36%"></colgroup><tbody>' +
      "<tr><th>기관</th><td>" + esc(s.org_name || "") + "</td><th>기부자명</th><td>" + esc(s.donor_name || "") + "</td></tr>" +
      "<tr><th>관리기관</th><td>" + esc(s.manager_org || "") + "</td><th>매월 기부금</th><td>" + esc(CP.goalSummaryText(s.monthly_goals || [])) + "</td></tr>" +
      "</tbody></table>" +
      '<table class="pr-tbl">' + cg + thead + "<tbody>" + body + "</tbody>" + foot + "</table>" +
      '<div class="pr-footnote">합계는 동별로 실제 입력한 금액의 합산이며, 연간 합계는 1월~12월 금액의 합계입니다.</div>' +
      "</div>";
  }

  function buildStatsPrintHtml(year) {
    var s = S.settings || {};
    var ys = CP.yearStats(year);
    var cs = CP.childYearStats(year);
    var blds = s.buildings || [];

    var monthRows = ys.months.map(function (m) {
      return "<tr><td>" + m.month + "월</td><td>" + won(m.goal) + "</td><td>" + won(m.actual) + "</td><td>" + m.paid + "명</td><td>" + m.unpaid +
        "명</td><td>" + m.unknown + "명</td><td>" + m.rate + "%</td></tr>";
    }).join("") +
      '<tr class="pr-total"><td>합계</td><td>' + won(ys.total.goal) + "</td><td>" + won(ys.total.actual) + "</td><td>" + ys.total.paid +
      "명</td><td>" + ys.total.unpaid + "명</td><td>" + ys.total.unknown + "명</td><td>" + ys.total.rate + "%</td></tr>";

    var bldRows = CP.buildingBreakdown(year).map(function (b) {
      return "<tr><td>" + esc(b.building) + "</td><td>" + b.n + "</td><td>" + won(b.goal) + "</td><td>" + won(b.paid) + "</td><td>" + b.rate + "%</td></tr>";
    }).join("");

    var childRows = cs.map(function (o) {
      return "<tr><td>" + esc(o.child.name) + "</td><td>" + esc(o.child.building) + "</td><td>" + esc(o.child.grade || "") +
        "</td><td>" + won(o.goal) + "</td><td>" + won(o.paid) + "</td><td>" + o.paidMonths + "개월</td></tr>";
    }).join("");

    return '<div class="pr-sheet pr-stats">' +
      '<div class="pr-title"><div class="pr-year">' + year + '년</div><div class="pr-name">성애원 컴패션 후원금 통계</div></div>' +
      '<div class="pr-meta">기관: ' + esc(s.org_name || "") + " · 관리기관: " + esc(s.manager_org || "") + " · 출력일: " + CP.todayStr() + "</div>" +
      '<table class="pr-info"><colgroup><col style="width:25%"><col style="width:25%"><col style="width:25%"><col style="width:25%"></colgroup><tbody>' +
      "<tr><th>연간 목표액</th><td>" + won(ys.total.goal) + "</td><th>연간 총 후원금(실제 납부)</th><td>" + won(ys.total.actual) + "</td></tr>" +
      "<tr><th>달성률</th><td>" + ys.total.rate + "%</td><th>참여 아동 수</th><td>" + CP.activeChildren().length + "명</td></tr>" +
      "</tbody></table>" +
      '<h4 class="pr-h">월별 통계</h4><table class="pr-tbl pr-stats-tbl"><thead><tr><th>월</th><th>목표액</th><th>총 납부 금액</th><th>납부 완료</th><th>미납</th><th>미확인</th><th>달성률</th></tr></thead><tbody>' + monthRows + "</tbody></table>" +
      '<h4 class="pr-h">동별 후원금 합계</h4><table class="pr-tbl pr-stats-tbl"><thead><tr><th>동</th><th>아동 수</th><th>연간 목표</th><th>연간 납부</th><th>달성률</th></tr></thead><tbody>' + bldRows + "</tbody></table>" +
      '<h4 class="pr-h">아동별 후원금 합계</h4><table class="pr-tbl pr-stats-tbl"><thead><tr><th>아동명</th><th>소속 동</th><th>학년</th><th>연간 목표</th><th>연간 납부</th><th>납부 완료</th></tr></thead><tbody>' + (childRows || '<tr><td colspan="6">참여 아동이 없습니다.</td></tr>') + "</tbody></table>" +
      "</div>";
  }

  CP.updatePrintArea = function () {
    var area = document.getElementById("printArea");
    if (!area || !S.settings) return;
    var mode = S.printMode || "sheet";
    var year = S.printYear || (mode === "stats" ? (S.statsYear || S.sheetYear) : S.sheetYear) || (S.settings.years || [2027]).slice(-1)[0];
    area.innerHTML = mode === "stats" ? buildStatsPrintHtml(year) : buildSheetPrintHtml(year);
  };

  CP.printSheet = function (year) {
    S.printMode = "sheet";
    S.printYear = year;
    CP.updatePrintArea();
    window.print();
  };
  CP.printStats = function (year) {
    S.printMode = "stats";
    S.printYear = year;
    CP.updatePrintArea();
    window.print();
  };
  CP.buildSheetPrintHtml = buildSheetPrintHtml;
  CP.buildStatsPrintHtml = buildStatsPrintHtml;
})();
