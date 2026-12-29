/* =========================================================
   성애원 컴패션 후원금 관리 시스템 · main.js
   초기화 · 자동 동기화(열려 있는 화면에서 20초 주기, 입력 중이 아닐 때만)
   ========================================================= */
(function () {
  "use strict";
  var CP = window.CP;
  var S = CP.S;

  function init() {
    try {
      var v = localStorage.getItem("compassion_sheet_view_v2");
      if (v === "card" || v === "table") S.sheetView = v;
      else S.sheetView = window.innerWidth < 800 ? "card" : "table";
      S.showPayRef = localStorage.getItem("compassion_sheet_payref_v2") === "1";
    } catch (e) {
      S.sheetView = window.innerWidth < 800 ? "card" : "table";
    }
    CP.setupLogin();
    CP.setupShell();
    CP.restoreSession();

    setInterval(function () {
      if (!S.token || !S.user) return;
      if (document.visibilityState !== "visible") return;
      if (S.modalOpen) return;
      if (S.page === "settings" || S.page === "archive") return;
      var ae = document.activeElement;
      if (ae && /INPUT|SELECT|TEXTAREA/.test(ae.tagName)) return;
      CP.loadBootstrap().then(function () { CP.renderPage(); }).catch(function (e) {
        if (/UNAUTHENTICATED/.test(CP.rawMsg(e))) CP.doLogout(true);
      });
    }, CP.CFG.REFRESH_MS || 20000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
