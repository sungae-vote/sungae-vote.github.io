/* =============================================================
   A4 문서 편집기 · 리본 · 인쇄/PDF · 구조화 표(장부·안건)
   ============================================================= */
(function () {
  const MM = 3.7795275591; // 1mm in px @96dpi

  const DEFAULT_PAGE = {
    v: 2,
    /* 한글 편집용지 기준: 위 15 · 아래 15 · 왼쪽 20 · 오른쪽 20 · 머리말 10 · 꼬리말 10 · 제본 0 (mm) */
    margins: { top: 15, right: 20, bottom: 15, left: 20, header: 10, footer: 10, gutter: 0 },
    header: "", footer: "", showPageNum: true,
    fontFamily: "맑은 고딕", fontSize: 11, lineHeight: 1.7
  };

  const FONTS = ["맑은 고딕", "나눔고딕", "바탕", "돋움", "굴림", "함초롬바탕"];
  const SIZES = [9, 10, 10.5, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36];

  const GRIDS = {
    ledger: {
      title: "통장 장부 입력",
      opening: true,
      columns: [
        { key: "date", label: "일자", width: "12%", type: "text", placeholder: "2027-01-05" },
        { key: "desc", label: "적요", width: "30%", type: "text", placeholder: "회비 납부" },
        { key: "kind", label: "구분", width: "9%", type: "select", options: ["수입", "지출"] },
        { key: "amount", label: "금액", width: "13%", type: "money", placeholder: "0" },
        { key: "proof", label: "증빙", width: "14%", type: "text", placeholder: "영수증" },
        { key: "memo", label: "비고", width: "16%", type: "text" }
      ]
    },
    actions: {
      title: "안건 처리 결과 입력",
      opening: false,
      columns: [
        { key: "agenda", label: "안건", width: "26%", type: "text" },
        { key: "decision", label: "결정 사항", width: "30%", type: "text" },
        { key: "owner", label: "담당자", width: "12%", type: "text" },
        { key: "due", label: "처리 기한", width: "12%", type: "text", placeholder: "2027-02-10" },
        { key: "status", label: "진행 상태", width: "12%", type: "select", options: ["예정", "진행 중", "완료", "보류"] },
        { key: "memo", label: "비고", width: "20%", type: "text" }
      ]
    }
  };

  const E = {
    doc: null,
    page: JSON.parse(JSON.stringify(DEFAULT_PAGE)),
    zoom: 1,
    fit: true,
    ready: false,
    dirty: false,
    gridType: null
  };

  const $ = U.$;

  /* ---------------- 초기화 ---------------- */
  E.init = () => {
    if (E.ready) return;
    E.ready = true;
    const body = E.body();
    document.execCommand("styleWithCSS", false, true);
    body.addEventListener("input", () => { E.dirty = true; E.emitChange(); });
    body.addEventListener("keyup", E.emitChange);
    body.addEventListener("mouseup", E.emitChange);
    body.addEventListener("click", (e) => {
      const photo = e.target.closest && e.target.closest(".mnt-photo-cell");
      if (photo && !photo.querySelector("img") && window.App && App.onPhotoCellClick) {
        App.onPhotoCellClick(photo);
        return;
      }
      const a = e.target.closest("a");
      if (a && a.getAttribute("href")) {
        e.preventDefault();
        window.open(a.getAttribute("href"), "_blank", "noopener");
      }
    });
    // 붙여넣기: 서식 제거(외부 스타일 유입 방지)
    body.addEventListener("paste", (e) => {
      const text = e.clipboardData && e.clipboardData.getData("text/plain");
      const html = e.clipboardData && e.clipboardData.getData("text/html");
      if (html && /<(table|img|h[1-3])/i.test(html)) return; // 표·이미지는 그대로
      if (text != null) {
        e.preventDefault();
        const lines = text.split(/\n/);
        document.execCommand("insertHTML", false, lines.map((l) => `<p>${U.esc(l) || "<br>"}</p>`).join(""));
      }
    });
    // 마지막 선택 영역 기억 (도구 모음·드롭다운을 눌러도 서식이 적용되도록)
    document.addEventListener("selectionchange", () => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const r = sel.getRangeAt(0);
      if (E.body().contains(r.commonAncestorContainer)) E.lastRange = r.cloneRange();
    });
    E.renderRibbon("파일");
    E.applyPage();
  };

  E.lastRange = null;
  E.restoreSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && E.body().contains(sel.anchorNode)) return true;
    if (E.lastRange) {
      E.body().focus();
      sel.removeAllRanges();
      sel.addRange(E.lastRange);
      return true;
    }
    E.body().focus();
    return false;
  };

  E.body = () => $("#docBody");
  E.emitChange = U.throttle(() => { E.updateStats(); document.dispatchEvent(new CustomEvent("editor:change")); }, 120);

  E.updateStats = () => {
    const b = E.body();
    if (!b) return;
    const raw = (b.innerText || "").replace(/\u00a0/g, " ");
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    const chars = raw.replace(/\s/g, "").length;
    const el = $("#statusChars");
    if (el) el.textContent = `단어 수 : ${words.toLocaleString()}`;
    E._words = words;
    E._chars = chars;
    E.schedulePageCount();
  };

  /* 쪽수 계산 (인쇄 쪽 나눔과 같은 규칙) */
  E.schedulePageCount = U.debounce(() => {
    try {
      const html = E.paginate(E.getHTML());
      const total = (html.match(/class="print-page"/g) || []).length || 1;
      E._pages = total;
      const el = $("#statusPages");
      if (el) el.textContent = `페이지 1 / ${total}`;
    } catch (e) { /* 무시 */ }
  }, 700);

  E.pageCount = () => E._pages || 1;

  /* ---------------- 문서 로드 / 저장 ---------------- */
  E.setDoc = (doc) => {
    E.init();
    E.doc = doc;
    const stored = (doc && doc.meta && doc.meta.page) || {};
    const storedM = stored.margins || {};
    /* 예전 기본값(사방 20mm)이 문서에 글어 있으면 새 기본값(위·아래 15, 좌·우 20)으로 옮긴다 */
    const legacyDefault = Object.keys(storedM).length > 0 &&
      !("header" in storedM) &&
      Number(storedM.top) === 20 && Number(storedM.bottom) === 20 &&
      Number(storedM.left) === 20 && Number(storedM.right) === 20;
    E.page = Object.assign(JSON.parse(JSON.stringify(DEFAULT_PAGE)), stored);
    E.page.margins = Object.assign({}, DEFAULT_PAGE.margins, legacyDefault ? {} : storedM);
    E.page.v = DEFAULT_PAGE.v;
    const body = E.body();
    body.innerHTML = (doc && doc.body_html) || "";
    if (!body.innerHTML.trim()) body.innerHTML = "<p><br></p>";
    E.gridType = (doc && doc.meta && doc.meta.grid) ? doc.meta.grid.type : null;
    E.applyPage();
    E.updateStats();
    E.dirty = false;
  };

  E.getHTML = () => E.body().innerHTML;
  E.getText = () => U.htmlToText(E.getHTML());

  E.setHTML = (html, { keepCursor = false } = {}) => {
    E.body().innerHTML = html || "<p><br></p>";
    E.dirty = true;
    E.updateStats();
    document.dispatchEvent(new CustomEvent("editor:change"));
  };

  E.focus = () => { E.body().focus(); };

  E.insertHTML = (html) => {
    E.body().focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !E.body().contains(sel.anchorNode)) {
      E.body().insertAdjacentHTML("beforeend", html);
    } else {
      document.execCommand("insertHTML", false, html);
    }
    E.dirty = true;
    E.updateStats();
    document.dispatchEvent(new CustomEvent("editor:change"));
  };

  E.setPageMeta = (patch) => {
    E.page = Object.assign(E.page, patch);
    E.applyPage();
    document.dispatchEvent(new CustomEvent("editor:change"));
  };

  E.applyPage = () => {
    const page = $("#a4page");
    const m = E.page.margins;
    const g = Number(m.gutter) || 0;
    page.style.paddingTop = m.top + "mm";
    page.style.paddingBottom = m.bottom + "mm";
    page.style.paddingLeft = (Number(m.left) + g) + "mm";
    page.style.paddingRight = m.right + "mm";
    page.style.fontFamily = `"${E.page.fontFamily}", "Malgun Gothic", sans-serif`;
    page.style.fontSize = E.page.fontSize + "pt";
    page.style.lineHeight = E.page.lineHeight;
    const head = $("#pageHead"), foot = $("#pageFoot");
    head.textContent = E.expandTokens(E.page.header || "");
    foot.textContent = E.expandTokens(E.page.footer || "");
    head.style.display = E.page.header ? "block" : "none";
    foot.style.display = (E.page.footer || E.page.showPageNum) ? "block" : "none";
    /* 머리말·꼬리말은 종이 가장자리에서 잰다 (머리말 10mm · 꼬리말 10mm) */
    head.style.top = (Number(m.header) || 0) + "mm";
    head.style.left = (Number(m.left) + g) + "mm";
    head.style.right = m.right + "mm";
    foot.style.bottom = (Number(m.footer) || 0) + "mm";
    foot.style.left = (Number(m.left) + g) + "mm";
    foot.style.right = m.right + "mm";
    $("#badgeStatus");
    E.relayout();
  };

  E.expandTokens = (t) => {
    if (!t) return "";
    const d = E.doc || {};
    return t
      .replace(/\{제목\}/g, d.title || "")
      .replace(/\{분류\}/g, (window.HUB_CATEGORIES.find((c) => c.id === d.category) || {}).short || "")
      .replace(/\{작성자\}/g, d.author_name || "")
      .replace(/\{날짜\}/g, U.today())
      .replace(/\{페이지\}/g, "1");
  };

  /* A4(210mm) 실제 픽셀 폭 */
  E.a4Width = () => {
    if (!E._a4w) {
      const d = document.createElement("div");
      d.style.cssText = "position:absolute;left:-9999px;top:0;width:210mm;height:0;visibility:hidden";
      document.body.appendChild(d);
      E._a4w = Math.round(d.offsetWidth) || 794;
      d.remove();
    }
    return E._a4w;
  };

  /* 편집 영역 폭에 A4 용지를 꼭 맞추는 배율 (넘칠 때만 축소, 1을 넘지 않음) */
  E.fitZoom = () => {
    const stage = $("#editorStage");
    if (!stage || !stage.clientWidth) return E.zoom;
    const cs = getComputedStyle(stage);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const avail = stage.clientWidth - pad;
    if (avail <= 0) return E.zoom;
    const z = avail / E.a4Width();
    return Math.max(0.3, Math.min(1, Math.floor(z * 100) / 100));
  };

  E.syncZoomUI = () => {
    const zv = $("#statusZoom");
    if (zv) zv.textContent = Math.round(E.zoom * 100) + "%";
    const slider = $("#zoomSlider");
    if (slider) slider.value = String(Math.round(E.zoom * 100));
    const sel = $("#zoomSelect");
    if (sel) {
      if (E.fit) sel.value = "fit";
      else {
        const v = Math.round(E.zoom * 100);
        const nums = Array.from(sel.options || []).map((o) => Number(o.value)).filter((n) => !isNaN(n));
        if (nums.length) {
          const near = nums.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), nums[0]);
          sel.value = String(near);
        }
      }
    }
    const b = $("#btnFitWidth");
    if (b) {
      b.classList.toggle("active", !!E.fit);
      b.title = E.fit ? "A4 용지를 화면 폭에 딱 맞춤 · 켜짐" : "A4 용지를 화면 폭에 딱 맞춤";
      b.setAttribute("aria-pressed", E.fit ? "true" : "false");
    }
  };

  /* 배율 적용: A4 용지 폭(210mm)은 그대로 두고 화면에서만 비율대로 줄여 보여줌 */
  E.setZoom = (z, opts = {}) => {
    E.zoom = Math.min(1.5, Math.max(0.3, Number(z) || 1));
    if (opts.fit) E.fit = true;
    else if (opts.user) E.fit = false;
    const page = $("#a4page"), wrap = $("#pageWrap");
    if (!page || !wrap) return;
    const w = E.a4Width();
    page.style.transform = `scale(${E.zoom})`;
    page.style.transformOrigin = "top left";
    wrap.style.width = Math.floor(w * E.zoom) + "px";
    wrap.style.height = Math.ceil(page.offsetHeight * E.zoom) + "px";
    E.syncZoomUI();
  };

  E.fitToScreen = () => E.setZoom(E.fitZoom(), { fit: true });
  E.userZoom = (z) => E.setZoom(z, { user: true });
  /* 화면 폭이 바뀌었을 때: 맞춤 모드면 다시 맞추고, 직접 고른 배율은 그대로 */
  E.relayout = () => {
    const stage = $("#editorStage");
    if (!stage || !stage.clientWidth) return;
    if (E.fit) E.fitToScreen(); else E.setZoom(E.zoom);
  };

  E.fitToScreenNow = () => E.fitToScreen();

  /* ---------------- 리본 ---------------- */
  const RIBBON_TABS = ["파일", "편집", "보기", "삽입", "서식", "표", "문단", "페이지 설정"];

  E.renderRibbon = (tabName) => {
    const tabs = $("#ribbonTabs");
    if (!tabs) return;
    tabs.innerHTML = RIBBON_TABS.map((t) =>
      `<button class="ribbon-tab${t === tabName ? " active" : ""}" data-ribbon-tab="${t}">${t}</button>`).join("");
    const name = tabName || "파일";
    const tools = $("#ribbonTools");
    tools.innerHTML = RIBBON_HTML[name] ? RIBBON_HTML[name]() : "";
    E.bindRibbonTools();
  };

  const btn = (label, act, icon, opts = {}) =>
    `<button class="rt-btn${opts.cls ? " " + opts.cls : ""}" data-act="${act}" title="${U.attr(opts.title || label)}">` +
    (icon ? `<svg class="ic"><use href="#${icon}"/></svg>` : "") + `<span>${label}</span></button>`;
  const sep = `<span class="rt-sep"></span>`;
  const grp = (...items) => `<div class="rt-group">${items.join("")}</div>`;
  const cmdBtn = (label, cmd, icon, opts = {}) =>
    `<button class="rt-btn" data-cmd="${cmd}" title="${U.attr(opts.title || label)}" ${opts.val ? `data-val="${opts.val}"` : ""}>` +
    (icon ? `<svg class="ic"><use href="#${icon}"/></svg>` : "") + (opts.hideLabel ? "" : `<span>${label}</span>`) + `</button>`;

  const RIBBON_HTML = {
    "파일": () => [
      grp(btn("새 문서", "new", "i-plus"), btn("열기", "open", "i-folder-open"), btn("저장", "save", "i-save"), btn("다른 이름으로 저장", "saveas", "i-download"), btn("회의록 양식", "minutesForm", "i-clipboard")),
      grp(btn("PDF 출력", "pdf", "i-pdf"), btn("인쇄", "print", "i-print"), btn("HTML 내보내기", "export", "i-upload")),
      grp(btn("복제", "duplicate", "i-copy"), btn("이동", "move", "i-move"), btn("삭제", "delete", "i-trash", { cls: "danger" })),
      grp(btn("첨부파일", "attach", "i-clip"), btn("수정 이력", "history", "i-clock"), btn("백업·복구", "backup", "i-shield"), btn("장부·표 입력", "grid", "i-table"))
    ].join(""),
    "편집": () => [
      grp(btn("실행 취소", "undo", "i-chevron-left"), btn("다시 실행", "redo", "i-chevron-right")),
      grp(btn("잘라내기", "cut", "i-cut"), btn("복사하기", "copy", "i-copy"), btn("붙여넣기", "paste", "i-paste")),
      grp(btn("전체 선택", "selectall", "i-doc"), btn("서식 지우기", "clearformat", "i-eraser")),
      grp(btn("찾기 · 바꾸기", "find", "i-search"))
    ].join(""),
    "보기": () => [
      grp(`<label class="rt-field"><span>확대</span><select id="zoomSelect"><option value="fit">화면 맞춤</option>${[30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150].map((z) => `<option value="${z}"${z === 100 ? " selected" : ""}>${z}%</option>`).join("")}</select></label>`,
        btn("화면 폭 맞춤", "zoomfit", "i-expand")),
      grp(btn("눈금선", "toggleGuides", "i-table"), btn("인쇄 미리보기", "printpreview", "i-print")),
      grp(btn("머리말·꼬리말", "headers", "i-doc"))
    ].join(""),
    "삽입": () => [
      grp(btn("표", "insertTable", "i-table"), btn("그림", "insertImage", "i-image"), btn("링크", "link", "i-link")),
      grp(btn("가로줄", "hr", "i-more"), btn("페이지 나눔", "pagebreak", "i-doc"), btn("오늘 날짜", "insertDate", "i-calendar")),
      grp(btn("서명란", "insertSignBox", "i-badge"))
    ].join(""),
    "서식": () => [
      grp(`<label class="rt-field"><span>글꼴</span><select id="fontSelect">${FONTS.map((f) => `<option value="${f}">${f}</option>`).join("")}</select></label>`,
        `<label class="rt-field"><span>크기</span><select id="sizeSelect">${SIZES.map((s) => `<option value="${s}"${s === 11 ? " selected" : ""}>${s}pt</option>`).join("")}</select></label>`),
      grp(cmdBtn("굵게", "bold", "i-bold"), cmdBtn("기울임", "italic", "i-italic"), cmdBtn("밑줄", "underline", "i-underline"), cmdBtn("취소선", "strikeThrough", "i-strike")),
      grp(`<label class="rt-color" title="글자 색"><svg class="ic"><use href="#i-color"/></svg><input type="color" id="colorText" value="#111111"><span>글자색</span></label>`,
        `<label class="rt-color" title="형광펜"><svg class="ic"><use href="#i-color"/></svg><input type="color" id="colorHilite" value="#fff3a8"><span>형광펜</span></label>`),
      grp(cmdBtn("아래첨자", "subscript", null, { hideLabel: false }), cmdBtn("위첨자", "superscript", null, { hideLabel: false }), cmdBtn("대문자", "uppercase", null, { hideLabel: false }))
    ].join(""),
    "표": () => [
      grp(btn("표 삽입", "insertTable", "i-table")),
      grp(btn("행 추가(위)", "rowAbove", "i-plus"), btn("행 추가(아래)", "rowBelow", "i-plus"), btn("행 삭제", "rowDelete", "i-trash")),
      grp(btn("열 추가(좌)", "colLeft", "i-plus"), btn("열 추가(우)", "colRight", "i-plus"), btn("열 삭제", "colDelete", "i-trash")),
      grp(btn("셀 채우기", "cellFill", "i-color"), btn("표 삭제", "tableDelete", "i-trash", { cls: "danger" }))
    ].join(""),
    "문단": () => [
      grp(cmdBtn("왼쪽", "justifyLeft", "i-align-left"), cmdBtn("가운데", "justifyCenter", "i-align-center"), cmdBtn("오른쪽", "justifyRight", "i-align-right"), cmdBtn("양쪽", "justifyFull", "i-align-justify")),
      grp(`<label class="rt-field"><span>줄 간격</span><select id="lineHeightSelect">${[1, 1.15, 1.3, 1.5, 1.7, 2, 2.5].map((v) => `<option value="${v}"${v === 1.7 ? " selected" : ""}>${v.toFixed(2)}</option>`).join("")}</select></label>`),
      grp(cmdBtn("글머리 기호", "insertUnorderedList", "i-bullet"), cmdBtn("번호 매기기", "insertOrderedList", "i-number")),
      grp(cmdBtn("들여쓰기", "indent", "i-chevron-right"), cmdBtn("내어쓰기", "outdent", "i-chevron-left")),
      grp(btn("문단 간격", "paraSpacing", "i-linespace"), btn("첫 줄 들여쓰기", "firstIndent", "i-align-left"))
    ].join(""),
    "페이지 설정": () => [
      grp(`<label class="rt-field"><span>위 여백</span><input class="rt-num" type="number" id="mgTop" min="0" max="60" step="0.5" value="${E.page.margins.top}"></label>`,
        `<label class="rt-field"><span>아래 여백</span><input class="rt-num" type="number" id="mgBottom" min="0" max="60" step="0.5" value="${E.page.margins.bottom}"></label>`,
        `<label class="rt-field"><span>왼쪽 여백</span><input class="rt-num" type="number" id="mgLeft" min="0" max="60" step="0.5" value="${E.page.margins.left}"></label>`,
        `<label class="rt-field"><span>오른쪽 여백</span><input class="rt-num" type="number" id="mgRight" min="0" max="60" step="0.5" value="${E.page.margins.right}"></label>`),
      grp(`<label class="rt-field"><span>머리말</span><input class="rt-num" type="number" id="mgHeader" min="0" max="40" step="0.5" value="${E.page.margins.header}"></label>`,
        `<label class="rt-field"><span>꼬리말</span><input class="rt-num" type="number" id="mgFooter" min="0" max="40" step="0.5" value="${E.page.margins.footer}"></label>`,
        `<label class="rt-field"><span>제본</span><input class="rt-num" type="number" id="mgGutter" min="0" max="30" step="0.5" value="${E.page.margins.gutter}"></label>`),
      grp(btn("머리말·꼬리말", "headers", "i-doc"), btn("페이지 번호", "togglePageNum", "i-number")),
      grp(btn("A4 기본값", "resetPage", "i-refresh"), btn("인쇄 미리보기", "printpreview", "i-print"))
    ].join("")
  };

  E.bindRibbonTools = () => {
    const tools = $("#ribbonTools");
    // 서식 명령
    U.$$("[data-cmd]", tools).forEach((b) => {
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => {
        const cmd = b.dataset.cmd;
        E.restoreSelection();
        if (cmd === "uppercase") {
          const sel = window.getSelection();
          const t = sel && sel.toString();
          if (t) document.execCommand("insertHTML", false, U.esc(t.toUpperCase()));
          return;
        }
        try { document.execCommand(cmd, false, b.dataset.val || null); } catch (e) { console.warn(e); }
        E.emitChange();
      });
    });
    const fontSel = $("#fontSelect");
    if (fontSel) {
      fontSel.addEventListener("change", () => {
        E.restoreSelection();
        document.execCommand("fontName", false, fontSel.value);
        E.emitChange();
      });
    }
    const sizeSel = $("#sizeSelect");
    if (sizeSel) sizeSel.addEventListener("change", () => E.applyFontSize(parseFloat(sizeSel.value)));
    const lh = $("#lineHeightSelect");
    if (lh) lh.addEventListener("change", () => E.applyLineHeight(parseFloat(lh.value)));
    const ct = $("#colorText");
    if (ct) ct.addEventListener("input", () => { E.restoreSelection(); document.execCommand("foreColor", false, ct.value); });
    const ch = $("#colorHilite");
    if (ch) ch.addEventListener("input", () => { E.restoreSelection(); document.execCommand("hiliteColor", false, ch.value); });
    const zs = $("#zoomSelect");
    if (zs) zs.addEventListener("change", () => {
      if (zs.value === "fit") E.fitToScreen();
      else E.userZoom(parseInt(zs.value, 10) / 100);
    });
    ["mgTop", "mgBottom", "mgLeft", "mgRight", "mgHeader", "mgFooter", "mgGutter"].forEach((id) => {
      const inp = $("#" + id);
      if (!inp) return;
      inp.addEventListener("change", () => {
        const key = {
          mgTop: "top", mgBottom: "bottom", mgLeft: "left", mgRight: "right",
          mgHeader: "header", mgFooter: "footer", mgGutter: "gutter"
        }[id];
        const max = (key === "header" || key === "footer") ? 40 : (key === "gutter" ? 30 : 60);
        E.page.margins[key] = Math.min(max, Math.max(0, Number(inp.value) || 0));
        E.applyPage();
        document.dispatchEvent(new CustomEvent("editor:change"));
      });
    });
  };

  /* ---------------- 서식 헬퍼 ---------------- */
  E.applyFontSize = (pt) => {
    E.restoreSelection();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    if (sel.isCollapsed) {
      document.execCommand("insertHTML", false, `<span style="font-size:${pt}pt">&#8203;</span>`);
      return;
    }
    const range = sel.getRangeAt(0);
    const startsInBlock = (node) => {
      let n = node.nodeType === 3 ? node.parentNode : node;
      return n && n.closest ? n.closest("p,li,h1,h2,h3,td,th,div") : null;
    };
    const a = startsInBlock(range.startContainer);
    const b = startsInBlock(range.endContainer);
    if (a && a === b) {
      const span = document.createElement("span");
      span.style.fontSize = pt + "pt";
      try {
        range.surroundContents(span);
      } catch (e) {
        const frag = range.extractContents();
        span.appendChild(frag);
        range.insertNode(span);
      }
    } else {
      const blocks = E.selectedBlocks();
      blocks.forEach((el) => { el.style.fontSize = pt + "pt"; });
    }
    E.emitChange();
  };

  E.applyLineHeight = (v) => {
    E.restoreSelection();
    const blocks = E.selectedBlocks();
    if (!blocks.length) E.page.lineHeight = v, E.applyPage();
    blocks.forEach((b) => { b.style.lineHeight = String(v); });
    E.emitChange();
  };

  E.selectedBlocks = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return [];
    const range = sel.getRangeAt(0);
    const out = [];
    const blocks = U.$$("p,li,h1,h2,h3,div,td,th", E.body());
    blocks.forEach((b) => {
      if (range.intersectsNode(b)) {
        if (!blocks.some((o) => o !== b && o.contains(b))) out.push(b);
      }
    });
    return out;
  };

  /* ---------------- 표 ---------------- */
  E.insertTable = (rows = 4, cols = 3) => {
    let html = '<table class="doc-table grid"><tbody>';
    for (let r = 0; r < rows; r++) {
      html += "<tr>";
      for (let c = 0; c < cols; c++) html += `<td>${r === 0 ? `<b>항목 ${c + 1}</b>` : "&nbsp;"}</td>`;
      html += "</tr>";
    }
    html += "</tbody></table><p><br></p>";
    E.insertHTML(html);
  };

  E.currentCell = () => {
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode) return null;
    let n = sel.anchorNode;
    if (n.nodeType === 3) n = n.parentNode;
    return n.closest ? n.closest("td,th") : null;
  };

  E.tableOp = (op) => {
    const cell = E.currentCell();
    if (!cell) { U.toast("표 안에서 셀을 먼저 선택하세요."); return; }
    const row = cell.parentElement;
    const table = cell.closest("table");
    const rowIndex = Array.prototype.indexOf.call(table.rows, row);
    const colIndex = Array.prototype.indexOf.call(row.cells, cell);
    if (op === "rowAbove" || op === "rowBelow") {
      const newRow = table.insertRow(op === "rowAbove" ? rowIndex : rowIndex + 1);
      for (let i = 0; i < row.cells.length; i++) {
        const c = newRow.insertCell(-1);
        c.innerHTML = "&nbsp;";
      }
    } else if (op === "rowDelete") {
      if (table.rows.length <= 1) { table.deleteRow(rowIndex); }
      else table.deleteRow(rowIndex);
    } else if (op === "colLeft" || op === "colRight") {
      Array.from(table.rows).forEach((r) => {
        const c = r.insertCell(op === "colLeft" ? colIndex : colIndex + 1);
        c.innerHTML = "&nbsp;";
      });
    } else if (op === "colDelete") {
      if (row.cells.length <= 1) return;
      Array.from(table.rows).forEach((r) => { if (r.cells[colIndex]) r.deleteCell(colIndex); });
    } else if (op === "tableDelete") {
      table.remove();
    } else if (op === "cellFill") {
      const color = cell.style.backgroundColor ? "" : "#EEF4FF";
      Array.from(table.rows).forEach((r) => {
        if (r.cells[colIndex]) r.cells[colIndex].style.backgroundColor = color;
      });
      if (color) Array.from(row.cells).forEach((c) => { c.style.backgroundColor = color; });
    }
    E.emitChange();
  };

  /* ---------------- 이미지 ---------------- */
  E.insertImageFromUrl = (url, widthPct = 60) => {
    E.insertHTML(`<p class="doc-img-wrap" style="text-align:center"><img src="${U.attr(url)}" style="width:${widthPct}%"></p><p><br></p>`);
  };

  /* ---------------- 표(장부·안건) ---------------- */
  E.gridSchema = (type) => GRIDS[type];

  E.gridTypeFor = (doc) => {
    if (!doc) return null;
    if (doc.meta && doc.meta.grid && doc.meta.grid.type) return doc.meta.grid.type;
    if (doc.category === 6) return "ledger";
    if (doc.category === 7) return "actions";
    return null;
  };

  E.ensureGrid = (doc) => {
    const type = E.gridTypeFor(doc);
    if (!type) return null;
    doc.meta = doc.meta || {};
    if (!doc.meta.grid || doc.meta.grid.type !== type) {
      doc.meta.grid = {
        type,
        opening: type === "ledger" ? 0 : undefined,
        rows: []
      };
    }
    if (!Array.isArray(doc.meta.grid.rows)) doc.meta.grid.rows = [];
    return doc.meta.grid;
  };

  const num = (v) => {
    const n = Number(String(v == null ? "" : v).replace(/[^\d.-]/g, ""));
    return isNaN(n) ? 0 : n;
  };
  const money = (n) => (n === 0 ? "0" : Number(n).toLocaleString("ko-KR"));

  E.gridTotals = (grid) => {
    let income = 0, expense = 0;
    grid.rows.forEach((r) => {
      if (r.kind === "수입") income += num(r.amount);
      else if (r.kind === "지출") expense += num(r.amount);
    });
    const opening = num(grid.opening);
    return { opening, income, expense, balance: opening + income - expense };
  };

  E.gridHTML = (grid) => {
    if (!grid) return "";
    const schema = GRIDS[grid.type];
    if (grid.type === "ledger") {
      const t = E.gridTotals(grid);
      let running = t.opening;
      const rows = grid.rows.map((r) => {
        const amt = num(r.amount);
        if (r.kind === "수입") running += amt;
        else if (r.kind === "지출") running -= amt;
        return `<tr>
          <td class="c">${U.esc(r.date || "")}</td>
          <td>${U.esc(r.desc || "")}</td>
          <td class="c">${U.esc(r.kind || "")}</td>
          <td class="r">${r.kind === "수입" ? money(amt) : ""}</td>
          <td class="r">${r.kind === "지출" ? money(amt) : ""}</td>
          <td class="r">${money(running)}</td>
          <td class="c">${U.esc(r.proof || "")}</td>
          <td>${U.esc(r.memo || "")}</td>
        </tr>`;
      }).join("");
      const empty = grid.rows.length ? "" : `<tr><td colspan="8" class="c muted">장부에 입력된 내역이 없습니다. ‘장부’ 버튼으로 내역을 추가하세요.</td></tr>`;
      return `<table class="doc-table ledger-table">
        <colgroup><col style="width:13%"><col style="width:25%"><col style="width:8%"><col style="width:11%"><col style="width:11%"><col style="width:12%"><col style="width:10%"><col style="width:10%"></colgroup>
        <thead>
          <tr><th>일자</th><th>적요</th><th>구분</th><th>수입</th><th>지출</th><th>잔액</th><th>증빙</th><th>비고</th></tr>
        </thead>
        <tbody>
          <tr class="opening"><td class="c" colspan="2">기초 잔액(이월)</td><td class="c">—</td><td colspan="2"></td><td class="r">${money(t.opening)}</td><td colspan="2"></td></tr>
          ${rows}${empty}
          <tr class="total"><td colspan="3" class="c"><b>합 계</b></td><td class="r"><b>${money(t.income)}</b></td><td class="r"><b>${money(t.expense)}</b></td><td class="r"><b>${money(t.balance)}</b></td><td colspan="2"></td></tr>
        </tbody>
      </table>
      <p class="doc-note">※ 위와 같이 수입·지출 내역을 정리하였으며, 모든 지출에 대하여 영수증 등 증빙을 갖추었음을 확인합니다.<br>작 성 자 : ${U.esc((E.doc && E.doc.author_name) || "")}　　확 인 : __________________(인)</p>`;
    }
    // actions
    const rows = grid.rows.map((r) => `<tr>
        <td>${U.esc(r.agenda || "")}</td>
        <td>${U.esc(r.decision || "")}</td>
        <td class="c">${U.esc(r.owner || "")}</td>
        <td class="c">${U.esc(r.due || "")}</td>
        <td class="c">${U.esc(r.status || "")}</td>
        <td>${U.esc(r.memo || "")}</td>
      </tr>`).join("");
    return `<table class="doc-table action-table">
      <colgroup><col style="width:26%"><col style="width:30%"><col style="width:11%"><col style="width:12%"><col style="width:11%"><col style="width:10%"></colgroup>
      <thead>
        <tr><th>안건</th><th>결정 사항</th><th>담당자</th><th>처리 기한</th><th>진행 상태</th><th>비고</th></tr>
      </thead>
      <tbody>${rows || `<tr><td colspan="6" class="c muted">입력된 안건이 없습니다.</td></tr>`}</tbody>
    </table>`;
  };

  E.syncGridToBody = () => {
    const grid = E.doc && E.doc.meta && E.doc.meta.grid;
    if (!grid) return;
    const html = E.gridHTML(grid);
    const body = E.body();
    const existing = body.querySelector("table.ledger-table, table.action-table");
    if (existing) {
      existing.outerHTML = html;
    } else {
      body.insertAdjacentHTML("beforeend", html + "<p><br></p>");
    }
    E.dirty = true;
    E.updateStats();
    document.dispatchEvent(new CustomEvent("editor:change"));
  };

  /* ---------------- 인쇄 · PDF ---------------- */
  E.paginate = (bodyHTML) => {
    const m = E.page.margins;
    const gut = Number(m.gutter) || 0;
    const contentW = (210 - m.left - gut - m.right) * MM;
    const contentH = (297 - m.top - m.bottom) * MM;

    const meas = document.createElement("div");
    meas.style.cssText = `position:fixed;left:-10000px;top:0;width:${contentW}px;visibility:hidden;font-family:"${E.page.fontFamily}",sans-serif;font-size:${E.page.fontSize}pt;line-height:${E.page.lineHeight};`;
    meas.innerHTML = '<div class="doc-body-measure"></div>';
    document.body.appendChild(meas);
    const host = meas.firstChild;

    const src = document.createElement("div");
    src.innerHTML = bodyHTML;
    const pages = [];
    let current = document.createElement("div");
    current.className = "pp-body";
    host.innerHTML = "";
    host.appendChild(current);

    const pushPage = () => { pages.push(current); current = document.createElement("div"); current.className = "pp-body"; host.innerHTML = ""; host.appendChild(current); };
    /* 빈 쪽(가로줄·빈 문단만 있는 쪽)에는 쪽 나눔을 만들지 않음 */
    const pageHasContent = (el) => !!el.querySelector("img,table") || !!el.textContent.trim();

    // 끝에 붙은 빈 문단은 인쇄에서 제외 (불필요한 빈 쪽 방지)
    while (src.lastElementChild && /^\s*$/.test(src.lastElementChild.textContent || "") &&
           !src.lastElementChild.querySelector("img,table,hr")) {
      src.removeChild(src.lastElementChild);
    }
    const blocks = Array.from(src.childNodes);
    blocks.forEach((node) => {
      if (node.nodeType === 3 && !node.nodeValue.trim()) return;
      if (node.nodeType === 1 && node.classList && node.classList.contains("page-break")) {
        if (pageHasContent(current)) pushPage();
        return;
      }
      const clone = node.cloneNode(true);
      current.appendChild(clone);
      if (host.scrollHeight > contentH + 1) {
        if (current.childNodes.length > 1) {
          current.removeChild(clone);
          pushPage();
          current.appendChild(clone);
          // 제목(h1~h3)만 이전 쪽 끝에 남는 것을 방지
          const prevPage = pages[pages.length - 1];
          const lastEl = prevPage && prevPage.lastElementChild;
          if (lastEl && /^H[1-3]$/.test(lastEl.tagName)) {
            prevPage.removeChild(lastEl);
            current.insertBefore(lastEl, current.firstChild);
          }
          // 표가 페이지보다 크면 행 단위로 분할
          if (host.scrollHeight > contentH && clone.tagName === "TABLE") {
            current.removeChild(clone);
            const rows = Array.from(clone.querySelectorAll("tr"));
            const headHTML = clone.querySelector("thead") ? clone.querySelector("thead").outerHTML : "";
            let sub = document.createElement("table");
            sub.className = clone.className + " split";
            sub.innerHTML = headHTML + "<tbody></tbody>";
            current.appendChild(sub);
            const tbody = sub.querySelector("tbody");
            rows.forEach((r) => {
              if (r.closest("thead")) return;
              tbody.appendChild(r.cloneNode(true));
              if (host.scrollHeight > contentH && tbody.rows.length > 1) {
                tbody.removeChild(tbody.lastElementChild);
                pushPage();
                sub = document.createElement("table");
                sub.className = clone.className + " split";
                sub.innerHTML = headHTML + "<tbody></tbody>";
                current.appendChild(sub);
                sub.querySelector("tbody").appendChild(r.cloneNode(true));
              }
            });
          }
        } else if (clone.tagName === "TABLE") {
          // 표 하나만으로 페이지를 넘는 경우
          current.removeChild(clone);
          const rows = Array.from(clone.querySelectorAll("tbody tr"));
          const headHTML = clone.querySelector("thead") ? clone.querySelector("thead").outerHTML : "";
          let sub = document.createElement("table");
          sub.className = clone.className + " split";
          sub.innerHTML = headHTML + "<tbody></tbody>";
          current.appendChild(sub);
          rows.forEach((r) => {
            sub.querySelector("tbody").appendChild(r.cloneNode(true));
            if (host.scrollHeight > contentH && sub.querySelector("tbody").rows.length > 1) {
              sub.querySelector("tbody").removeChild(sub.querySelector("tbody").lastElementChild);
              pushPage();
              sub = document.createElement("table");
              sub.className = clone.className + " split";
              sub.innerHTML = headHTML + "<tbody></tbody>";
              current.appendChild(sub);
              sub.querySelector("tbody").appendChild(r.cloneNode(true));
            }
          });
        }
      }
    });
    pages.push(current);
    if (!pages.length || (pages.length === 1 && !pages[0].innerHTML.trim())) pages.push(document.createElement("div"));
    meas.remove();

    const total = pages.length;
    return pages.map((pg, i) => {
      const headText = E.expandTokens(E.page.header || "").replace(/\{페이지\}/g, String(i + 1));
      const footText = E.expandTokens(E.page.footer || "").replace(/\{페이지\}/g, String(i + 1));
      const pageNum = E.page.showPageNum ? `<span class="pp-num">${i + 1} / ${total}</span>` : "";
      return `<div class="print-page" style="padding-top:${m.top}mm;padding-bottom:${m.bottom}mm;padding-left:${(Number(m.left) + gut)}mm;padding-right:${m.right}mm;">
        ${E.page.header ? `<div class="pp-head" style="top:${Number(m.header) || 0}mm;left:${(Number(m.left) + gut)}mm;right:${m.right}mm;">${U.esc(headText)}</div>` : ""}
        <div class="pp-body-wrap">${pg.innerHTML}</div>
        ${(E.page.footer || E.page.showPageNum) ? `<div class="pp-foot" style="bottom:${Number(m.footer) || 0}mm;left:${(Number(m.left) + gut)}mm;right:${m.right}mm;">${U.esc(footText)}${pageNum}</div>` : ""}
      </div>`;
    }).join("");
  };

  E.buildPrintRoot = () => {
    const root = $("#printRoot");
    root.innerHTML = E.paginate(E.getHTML());
    return root;
  };

  /* 링크 삽입 */
  E.insertLink = async () => {
    const url = await U.prompt("링크 주소(https://...)", { title: "링크 삽입", placeholder: "https://" });
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) { U.toast("http:// 또는 https://로 시작하는 주소를 넣어 주세요."); return; }
    const sel = window.getSelection();
    const label = sel && sel.toString().trim();
    E.restoreSelection();
    E.insertHTML(`<a href="${U.attr(url)}" target="_blank" rel="noopener">${U.esc(label || url)}</a>`);
  };

  E.printPreview = () => {
    const html = E.paginate(E.getHTML());
    const box = U.el("div", { class: "print-preview" });
    box.innerHTML = `<div class="pp-stack">${html}</div>`;
    const info = U.el("p", { class: "pp-info", text: `A4 ${($$(html, "print-page")).length}쪽 · 여백 상${E.page.margins.top} 하${E.page.margins.bottom} 좌${E.page.margins.left} 우${E.page.margins.right}mm · 머리말 ${E.page.margins.header} 꼬리말 ${E.page.margins.footer} 제본 ${E.page.margins.gutter}mm` });
    const wrap = U.el("div", {}, [info, box]);
    U.modal({
      title: "인쇄 미리보기",
      body: wrap,
      wide: true,
      buttons: [
        { label: "닫기", value: "close" },
        { label: "인쇄 · PDF 저장", primary: true, value: "print", onClick: () => { setTimeout(() => E.print(), 200); } }
      ]
    });
  };

  function $$(html, cls) {
    const d = document.createElement("div");
    d.innerHTML = html;
    return d.querySelectorAll("." + cls);
  }

  E.print = () => {
    E.buildPrintRoot();
    document.body.classList.add("printing");
    setTimeout(() => {
      window.print();
      setTimeout(() => document.body.classList.remove("printing"), 600);
    }, 120);
  };

  /* 브라우저 인쇄(Ctrl+P / 공유 → 프린트)에서도 화면이 아닌 A4 문서만 나가도록 */
  window.addEventListener("beforeprint", () => {
    if (!document.body.classList.contains("printing")) {
      E.buildPrintRoot();
      document.body.classList.add("printing");
      E._autoPrint = true;
    }
  });
  window.addEventListener("afterprint", () => {
    if (E._autoPrint) {
      document.body.classList.remove("printing");
      E._autoPrint = false;
    }
  });

  E.printDoc = E.print;

  E.exportHTML = () => {
    const doc = E.doc || {};
    const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<title>${U.esc(doc.title || "문서")}</title>
<style>body{font-family:"${E.page.fontFamily}",sans-serif;font-size:${E.page.fontSize}pt;line-height:${E.page.lineHeight};margin:${E.page.margins.top}mm ${E.page.margins.right}mm ${E.page.margins.bottom}mm ${(Number(E.page.margins.left) + (Number(E.page.margins.gutter) || 0))}mm}
table.doc-table{border-collapse:collapse;width:100%;margin:8px 0}table.doc-table th,table.doc-table td{border:1px solid #444;padding:5px 7px;font-size:0.95em}
h1.doc-h1{text-align:center;font-size:1.6em;margin:0 0 14px}h2.doc-h2{font-size:1.15em;margin:16px 0 6px}
.doc-sign{margin-top:28px;line-height:2}</style></head><body>${E.getHTML()}</body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (doc.title || "문서").replace(/[\\/:*?"<>|]/g, "_") + ".html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  /* ---------------- 찾기 / 바꾸기 ---------------- */
  E.openFindReplace = () => {
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">찾을 내용</label><input class="input" id="frFind">
      <label class="form-label">바꿀 내용</label><input class="input" id="frReplace">`;
    U.modal({
      title: "찾기 · 바꾸기",
      body,
      buttons: [
        { label: "닫기", value: "close" },
        { label: "모두 바꾸기", primary: true, value: "go", onClick: () => {
          const find = $("#frFind").value;
          const rep = $("#frReplace").value;
          if (!find) return false;
          const walker = document.createTreeWalker(E.body(), NodeFilter.SHOW_TEXT);
          let n, count = 0;
          const nodes = [];
          while ((n = walker.nextNode())) nodes.push(n);
          nodes.forEach((node) => {
            if (node.nodeValue.includes(find)) {
              node.nodeValue = node.nodeValue.split(find).join(rep);
              count++;
            }
          });
          E.dirty = true; E.emitChange();
          U.toast(`${count}곳을 바꿨습니다.`);
        } }
      ],
      onMount: () => setTimeout(() => $("#frFind").focus(), 60)
    });
  };

  window.Editor = E;
})();
