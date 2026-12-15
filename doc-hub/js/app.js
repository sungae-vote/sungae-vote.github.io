/* =============================================================
   화면 동작 (메뉴 11개 · 문서 트리 · 편집기 · 파일 불러오기 · AI)
   ============================================================= */
(function () {
  const $ = U.$;
  const $$ = U.$$;
  const CATS = window.HUB_CATEGORIES;
  const MENUS = [
    { key: "home", label: "홈", icon: "i-home" },
    { key: "meetings", label: "회의 관리", icon: "i-calendar" },
    { key: "agenda", label: "안건 관리", icon: "i-clipboard" },
    { key: "docs", label: "문서 관리", icon: "i-doc" },
    { key: "staff", label: "임원 관리", icon: "i-users" },
    { key: "election", label: "선거 관리", icon: "i-ballot" },
    { key: "notice", label: "공지 관리", icon: "i-megaphone" },
    { key: "projects", label: "사업 관리", icon: "i-briefcase" },
    { key: "finance", label: "회계 관리", icon: "i-wallet" },
    { key: "archive", label: "자료실", icon: "i-archive" },
    { key: "handover", label: "인수인계", icon: "i-handover" }
  ];

  /* 왼쪽 사이드바 = 자치회 서식 목록 (9개) */
  const SIDE_ITEMS = [
    { key: "minutes", label: "자치회의록 관리", icon: "i-hall" },
    { key: "results", label: "자치회의 결과보고서", icon: "i-check" },
    { key: "photos", label: "회의 사진", icon: "i-image" },
    { key: "plan", label: "프로그램 계획서", icon: "i-plan" },
    { key: "report", label: "프로그램 보고서", icon: "i-plan" },
    { key: "compassion", label: "컴패션 관리", icon: "i-globe" },
    { key: "members", label: "회원 명단", icon: "i-users" },
    { key: "officers", label: "임원 명단", icon: "i-badge" },
    { key: "permissions", label: "권한 관리", icon: "i-shield", noBadge: true }
  ];

  const App = {
    state: {
      view: "docs",
      categoryId: 1,
      folderId: null,
      doc: null,
      dirty: false,
      saving: false,
      lastSavedAt: null,
      canEdit: false,
      year: "all",
      expanded: JSON.parse(localStorage.getItem("hub.tree") || '{"c1":true}'),
      unsubscribe: null,
      remoteBannerShown: false,
      aiResult: null,
      aiKind: null,
      spellIssues: null,
      hubFilter: null,
      programFilter: "plan",
      members: null
    }
  };
  window.App = App;
  const S = App.state;

  const cat = (id) => CATS.find((c) => c.id === Number(id)) || CATS[0];
  const isLedgerCat = (id) => Number(id) === 6;
  const isActionCat = (id) => Number(id) === 7;
  const isRuleCat = (id) => [3, 4].includes(Number(id));

  /* =====================================================================
     부팅
     ===================================================================== */
  App.boot = async () => {
    Editor.init();
    renderAiTools();
    renderAiFields();
    bindGlobal();
    renderMenu();
    renderTree();
    renderRecent();
    renderAuthState();
    showEmptyDoc();
    setView("docs", { silent: true });

    try { await store.initAuth(); } catch (e) { console.warn(e); }
    renderAuthState();
    await refreshData();
    restoreLastDoc();
  };

  const refreshData = async () => {
    try {
      await store.loadFolders();
      await store.loadDocIndex();
      if (store.isAdmin() && store.isActive()) {
        try { await store.ensureDefaultFolders(); } catch (e) { console.warn(e); }
        try { await ensurePhotoFolder(); } catch (e) { console.warn(e); }
      }
    } catch (e) { console.warn("데이터 로드", e); }
    await loadMembers();
    renderMenu();
    renderTree();
    renderRecent();
    renderAuthState();
    renderCurrentView();
  };

  /* 1번 분류에 ‘회의 사진’ 폴더가 없으면 만들어 둔다 (관리자 로그인 때) */
  const ensurePhotoFolder = async () => {
    if (!store.isActive() || !store.isStaff()) return false;
    if (store.folders.some((f) => f.category === 1 && /회의\s*사진/.test(f.name || ""))) return false;
    await store.createFolder(1, "회의 사진", null);
    await store.loadFolders();
    renderTree();
    return true;
  };

  const restoreLastDoc = async () => {
    const lastId = localStorage.getItem("hub.lastDoc");
    if (!lastId) { showEmptyDoc(); return; }
    try {
      const d = await store.getDoc(lastId);
      if (d && !d.deleted_at) { S.categoryId = d.category; await openDoc(d.id, { silent: true }); return; }
    } catch (e) { /* 무시 */ }
    showEmptyDoc();
  };

  /* =====================================================================
     공통 표시
     ===================================================================== */
  const docYear = (d) => {
    if (!d) return "";
    const f = store.folders.find((x) => x.id === d.folder_id);
    let m = (f && f.name || "").match(/(20\d{2})/);
    if (m) return m[1];
    m = String(d.title || "").match(/(20\d{2})/);
    if (m) return m[1];
    return d.created_at ? String(new Date(d.created_at).getFullYear()) : "";
  };
  const inYear = (d) => S.year === "all" || docYear(d) === S.year;

  /* 연도 목록: 2022년부터 (올해+3, 최소 2030)년까지 + 실제 폴더·문서에 있는 연도 */
  const yearList = () => {
    const now = new Date().getFullYear();
    const end = Math.max(now + 3, 2030);
    const set = new Set();
    for (let y = 2022; y <= end; y++) set.add(y);
    store.folders.forEach((f) => {
      const m = String(f.name || "").match(/(20\d{2})/);
      if (m) set.add(Number(m[1]));
    });
    store.docIndex.forEach((d) => { const y = Number(docYear(d)); if (y) set.add(y); });
    return Array.from(set).filter((y) => y >= 1990 && y <= 2100).sort((a, b) => a - b);
  };
  let yearFilterKey = "";
  const renderYearFilter = () => {
    const sel = $("#yearFilter");
    if (!sel) return;
    const years = yearList();
    const key = years.join(",");
    if (key !== yearFilterKey) {
      yearFilterKey = key;
      sel.innerHTML = `<option value="all">전체 연도</option>` + years.map((y) => `<option value="${y}">${y}년</option>`).join("");
    }
    if (S.year !== "all" && !years.includes(Number(S.year))) S.year = "all";
    sel.value = S.year;
  };

  const docsByCat = (cid, withYear = true) =>
    store.docIndex.filter((d) => d.category === Number(cid) && (!withYear || inYear(d)));

  const folderDescendants = (id) => {
    const set = new Set([id]);
    let added = true;
    while (added) {
      added = false;
      store.folders.forEach((f) => {
        if (f.parent_id && set.has(f.parent_id) && !set.has(f.id)) { set.add(f.id); added = true; }
      });
    }
    return set;
  };

  const countInFolder = (cid, folderId) => {
    const ids = folderDescendants(folderId);
    return store.docIndex.filter((d) => d.category === Number(cid) && d.folder_id && ids.has(d.folder_id)).length;
  };

  const fileKind = (d) => {
    const t = (d.doc_type || "") + " " + (d.title || "");
    if (/통장|장부|회계/.test(t)) return "sheet";
    if (/pdf/i.test(t)) return "pdf";
    if (/hwp|한글/.test(t)) return "hwp";
    if (/계획|보고|회의록|규칙|회칙|공지/.test(t)) return "doc";
    return "doc";
  };
  const fileIcon = (d) => (isLedgerCat(d.category) ? "i-wallet" : isActionCat(d.category) ? "i-check" : cat(d.category).icon);

  const docCard = (d) => `
    <div class="doc-card" data-doc="${d.id}" role="button" tabindex="0">
      <span class="dc-ico"><svg class="ic"><use href="#${fileIcon(d)}"/></svg></span>
      <span class="dc-main">
        <span class="dc-title">${U.esc(d.title || "제목 없는 문서")}</span>
        <span class="dc-meta"><span>${cat(d.category).short}</span><span>·</span><span>${U.esc(d.author_name || "작성자 없음")}</span><span>·</span><span>${U.koDate(d.updated_at)}</span></span>
        ${d.is_public ? `<span class="dc-tags"><span class="badge badge-public">공개</span></span>` : ""}
      </span>
      <button class="dc-edit" data-doc-open="${d.id}">열기</button>
    </div>`;

  const bindDocCards = (root) => {
    (root || document).querySelectorAll("[data-doc]").forEach((el) => {
      if (el.dataset.bound === "1") return;
      el.dataset.bound = "1";
      const go = (e) => {
        if (e.target.closest("[data-doc-open]")) return;
        openDoc(el.dataset.doc);
      };
      el.addEventListener("click", go);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
    });
    (root || document).querySelectorAll("[data-doc-open]").forEach((b) => {
      b.addEventListener("click", (e) => { e.stopPropagation(); openDoc(b.dataset.docOpen); });
    });
  };

  /* =====================================================================
     사이드 메뉴 · 자치회 서식 목록
     ===================================================================== */
  /* 프로그램 계획서 / 보고서 (9번 분류를 문서 유형·제목으로 나눔) */
  const programDocs = (kind) => {
    const rows = docsByCat(9);
    const txt = (d) => (d.doc_type || "") + " " + (d.title || "");
    const isPlan = (d) => /계획/.test(txt(d));
    const isReport = (d) => /보고|결과/.test(txt(d));
    if (kind === "report") return rows.filter((d) => isReport(d) && !isPlan(d));
    if (kind === "all") return rows;
    return rows.filter(isPlan);
  };

  const rosterCount = () => {
    if (!S.members) return 0;
    return S.members.filter((m) => m.status !== "disabled").length;
  };

  const sideBadge = (it) => {
    switch (it.key) {
      case "minutes": return docsByCat(1).length + docsByCat(2).length;
      case "results": return docsByCat(7).length;
      case "photos": { const f = meetingPhotoFolder(); return f ? countInFolder(1, f.id) : 0; }
      case "plan": return programDocs("plan").length;
      case "report": return programDocs("report").length;
      case "compassion": return docsByCat(8).length;
      case "members": return rosterCount();
      case "officers": return docsByCat(5).length;
      default: return null;
    }
  };

  const renderMenu = () => {
    $("#sideMenu").innerHTML = SIDE_ITEMS.map((it) => {
      const n = it.noBadge ? null : sideBadge(it);
      return `<button class="side-item" data-side="${it.key}" title="${U.attr(it.label)}">
        <svg class="ic"><use href="#${it.icon}"/></svg>
        <span class="sn-label">${U.esc(it.label)}</span>
        ${it.noBadge ? "" : `<span class="sn-badge">${n == null ? 0 : n}</span>`}
      </button>`;
    }).join("");
    $$("#sideMenu .side-item").forEach((b) => b.addEventListener("click", () => goSide(b.dataset.side)));
    markMenu();
  };

  /* 문서 수가 바뀔 때 배지만 다시 칠한다 */
  const renderSideCounts = () => {
    $$("#sideMenu .side-item").forEach((b) => {
      const it = SIDE_ITEMS.find((x) => x.key === b.dataset.side);
      if (!it || it.noBadge) return;
      const badge = b.querySelector(".sn-badge");
      if (badge) { const n = sideBadge(it); badge.textContent = n == null ? 0 : n; }
    });
  };

  const sideKeyFor = () => {
    if (S.view === "minutes") return "minutes";
    if (S.view === "results") return "results";
    if (S.view === "program") return S.programFilter === "report" ? "report" : S.programFilter === "plan" ? "plan" : null;
    if (S.view === "members") return "members";
    if (S.view === "category" || S.view === "docs") {
      if (S.folderId) {
        const f = findFolder(S.folderId);
        if (f && Number(f.category) === 1 && /회의\s*사진/.test(f.name || "")) return "photos";
      }
      const cid = Number(S.categoryId);
      if (cid === 1 || cid === 2) return "minutes";
      if (cid === 7) return "results";
      if (cid === 8) return "compassion";
      if (cid === 5) return "officers";
      if (cid === 9) return "plan";
    }
    return null;
  };

  const markMenu = () => {
    const key = sideKeyFor();
    $$("#sideMenu .side-item").forEach((b) => b.classList.toggle("active", b.dataset.side === key));
  };

  const goSide = (key) => {
    closeSidenav();
    if (key === "permissions") {
      if (window.Admin) Admin.open();
      return;
    }
    if (key === "photos") { openMeetingPhotoFolder(); return; }
    if (key === "compassion") { S.categoryId = 8; S.folderId = null; setView("category"); return; }
    if (key === "officers") { S.categoryId = 5; S.folderId = null; setView("category"); return; }
    if (key === "members") { S.folderId = null; setView("members"); return; }
    if (key === "plan" || key === "report") { S.folderId = null; S.programFilter = key; setView("program"); return; }
    setView(key); /* minutes · results → 허브 */
  };

  /* 회원 명단 (관리자는 구성원 명부, 그 외는 명단 문서) */
  const loadMembers = async () => {
    if (!store.isAdmin()) { S.members = null; return; }
    try { S.members = await store.listProfiles(); } catch (e) { S.members = null; }
  };

  const setView = (name, opts = {}) => {
    S.view = name;
    $("#viewHome").hidden = name !== "home";
    $("#viewHub").hidden = !["category", "archive", "finance", "meetings", "agenda", "staff", "election", "notice", "projects", "handover", "minutes", "results", "program", "members"].includes(name);
    $("#viewDoc").hidden = name !== "docs";
    markMenu();
    if (!opts.silent) renderCurrentView();
    if (window.innerWidth < 900) setMobileTab("doc");
  };

  const renderCurrentView = () => {
    if (S.view === "home") renderHome();
    else if (S.view === "docs") { /* 편집기 화면 유지 */ renderDocChrome(); }
    else if (S.view === "category") renderCategory();
    else if (S.view === "archive") renderArchive();
    else if (S.view === "finance") renderFinance();
    else if (S.view === "program") renderProgram();
    else if (S.view === "members") renderMembers();
    else renderHub(S.view);
  };

  /* =====================================================================
     문서 분류 트리
     ===================================================================== */
  const saveExpanded = () => localStorage.setItem("hub.tree", JSON.stringify(S.expanded));
  const isOpen = (key) => !!S.expanded[key];
  const toggleOpen = (key) => { S.expanded[key] = !S.expanded[key]; saveExpanded(); renderTree(); };

  const quarterLabel = (name) => {
    const m = name.match(/(\d)분기/);
    if (!m) return name;
    const n = Number(m[1]);
    const ranges = { 1: "1~3월", 2: "4~6월", 3: "7~9월", 4: "10~12월" };
    return `${n}분기(${ranges[n] || ""})`;
  };

  /* 폴더 펼침 상태 (기본: 펼쳐짐) */
  const isFolderOpen = (id) => S.expanded["f" + id] !== false;
  const toggleFolder = (id) => { S.expanded["f" + id] = !isFolderOpen(id); saveExpanded(); renderTree(); };
  const openFolderChain = (id) => {
    let cur = findFolder(id);
    let guard = 0;
    while (cur && guard++ < 30) {
      S.expanded["f" + cur.id] = true;
      S.expanded["c" + cur.category] = true;
      cur = cur.parent_id ? findFolder(cur.parent_id) : null;
    }
    saveExpanded();
  };
  const folderChain = (id) => {
    const out = [];
    let cur = id ? findFolder(id) : null;
    let guard = 0;
    while (cur && guard++ < 30) { out.unshift(cur); cur = cur.parent_id ? findFolder(cur.parent_id) : null; }
    return out;
  };

  const folderRowHTML = (f, depth, label) => {
    const active = S.folderId === f.id;
    const kids = store.foldersOf(f.category, f.id);
    const open = isFolderOpen(f.id);
    return `<div class="folder-row${active ? " active" : ""}" data-folder="${f.id}" data-depth="${depth}" style="padding-left:${6 + depth * 11}px" role="button" tabindex="0" title="${U.esc(label || f.name)}">
      ${kids.length
        ? `<svg class="ic caret ${open ? "open" : ""}" data-ftog="${f.id}"><use href="#i-chevron-right"/></svg>`
        : `<span class="caret-gap"></span>`}
      <svg class="ic folder-ico"><use href="#i-folder"/></svg>
      <span class="folder-name">${U.esc(label || f.name)}</span>
      <span class="folder-count">${countInFolder(f.category, f.id)}</span>
      ${store.isStaff() ? `<span class="folder-tools"><button class="mini" data-fadd="${f.id}" title="하위 폴더 만들기">+</button><button class="mini" data-fren="${f.id}" title="이름 변경">✎</button><button class="mini" data-fmov="${f.id}" title="폴더 이동">↔</button><button class="mini" data-fdel="${f.id}" title="삭제">✕</button></span>` : ""}
    </div>`;
  };

  const realFolderTree = (f, depth, seen, label) => {
    const guard = seen || new Set();
    if (guard.has(f.id)) return "";
    guard.add(f.id);
    let html = folderRowHTML(f, depth, label);
    const kids = store.foldersOf(f.category, f.id);
    if (kids.length && isFolderOpen(f.id)) kids.forEach((k) => { html += realFolderTree(k, depth + 1, guard); });
    return html;
  };

  const renderCatChildren = (c) => {
    const roots = store.foldersOf(c.id, null);
    if (!roots.length) return `<div class="tree-empty">폴더가 없습니다. 위 + 로 추가할 수 있어요.</div>`;
    let html = "";

    if (c.id === 1) {
      const yearOnly = roots.filter((f) => /^\d{4}년$/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
      const quarters = roots.filter((f) => /^\d{4}년\s*\d분기/.test(f.name));
      const rest = roots.filter((f) => !yearOnly.includes(f) && !quarters.includes(f));
      if (yearOnly.length) {
        const key = "g-years";
        html += `<div class="group-row" data-group="${key}">
          <svg class="ic caret ${isOpen(key) ? "open" : ""}" data-toggle-group="${key}"><use href="#i-chevron-right"/></svg>
          <svg class="ic folder-ico"><use href="#i-folder"/></svg>
          <span class="group-name">2022년 ~ 현재</span>
          <span class="folder-count">${yearOnly.reduce((n, f) => n + countInFolder(c.id, f.id), 0)}</span>
        </div>`;
        if (isOpen(key)) yearOnly.forEach((f) => { html += realFolderTree(f, 2); });
      }
      const byYear = {};
      quarters.forEach((f) => {
        const y = (f.name.match(/^(\d{4})/) || [])[1];
        (byYear[y] = byYear[y] || []).push(f);
      });
      Object.keys(byYear).sort((a, b) => b.localeCompare(a)).forEach((y) => {
        const key = "g-" + y;
        const items = byYear[y].sort((a, b) => a.name.localeCompare(b.name));
        html += `<div class="group-row" data-group="${key}">
          <svg class="ic caret ${isOpen(key) ? "open" : ""}" data-toggle-group="${key}"><use href="#i-chevron-right"/></svg>
          <svg class="ic folder-ico"><use href="#i-folder"/></svg>
          <span class="group-name">${y}년</span>
          <span class="folder-count">${items.reduce((n, f) => n + countInFolder(c.id, f.id), 0)}</span>
        </div>`;
        if (isOpen(key)) items.forEach((f) => { html += realFolderTree(f, 2, null, quarterLabel(f.name.replace(/^\d{4}년\s*/, ""))); });
      });
      rest.forEach((f) => { html += realFolderTree(f, 1); });
      return html;
    }

    roots.forEach((f) => { html += realFolderTree(f, 1); });
    return html;
  };

  const renderTree = () => {
    const counts = {};
    store.docIndex.forEach((d) => { counts[d.category] = (counts[d.category] || 0) + 1; });
    $("#categoryTree").innerHTML = CATS.map((c) => {      const open = isOpen("c" + c.id);
      const active = S.categoryId === c.id && !S.folderId && (S.view === "category");
      return `<div class="cat-node">
        <div class="cat-row${active ? " active" : ""}" data-cat="${c.id}" role="button" tabindex="0" title="${U.esc(c.name)}">
          <svg class="ic caret ${open ? "open" : ""}" data-toggle-cat="${c.id}"><use href="#i-chevron-right"/></svg>
          <svg class="ic folder-ico"><use href="#i-folder"/></svg>
          <span class="cat-num">${c.id}.</span>
          <span class="cat-name">${U.esc(c.name)}</span>
          <span class="cat-count">${counts[c.id] || 0}</span>
        </div>
        <div class="cat-children">${open ? renderCatChildren(c) : ""}</div>
      </div>`;
    }).join("");
    renderYearFilter();
  };

  const findFolder = (id) => store.folders.find((f) => f.id === id);

  const selectCategory = (cid) => {
    S.categoryId = Number(cid);
    S.folderId = null;
    S.expanded["c" + cid] = true;
    saveExpanded();
    renderTree();
    setView("category");
    if (window.innerWidth < 900) setMobileTab("doc");
  };
  const selectFolder = (fid) => {
    const f = findFolder(fid);
    if (!f) return;
    S.categoryId = f.category;
    S.folderId = fid;
    renderTree();
    setView("category");
    if (window.innerWidth < 900) setMobileTab("doc");
  };

  const bindTreeEvents = () => {
    const tree = $("#categoryTree");
    tree.addEventListener("click", async (e) => {
      const tcat = e.target.closest("[data-toggle-cat]");
      if (tcat) { e.stopPropagation(); toggleOpen("c" + tcat.dataset.toggleCat); return; }
      const tgrp = e.target.closest("[data-toggle-group]");
      if (tgrp) { e.stopPropagation(); toggleOpen(tgrp.dataset.toggleGroup); return; }
      const ftog = e.target.closest("[data-ftog]");
      if (ftog) { e.stopPropagation(); toggleFolder(ftog.dataset.ftog); return; }
      const add = e.target.closest("[data-fadd]");
      if (add) { e.stopPropagation(); openFolderDialog({ mode: "add", parentId: add.dataset.fadd }); return; }
      const ren = e.target.closest("[data-fren]");
      if (ren) { e.stopPropagation(); openFolderDialog({ mode: "edit", folder: findFolder(ren.dataset.fren) }); return; }
      const mov = e.target.closest("[data-fmov]");
      if (mov) { e.stopPropagation(); openFolderDialog({ mode: "edit", folder: findFolder(mov.dataset.fmov), focus: "parent" }); return; }
      const del = e.target.closest("[data-fdel]");
      if (del) { e.stopPropagation(); removeFolder(del.dataset.fdel); return; }
      const row = e.target.closest("[data-folder]");
      if (row) { selectFolder(row.dataset.folder); return; }
      const cr = e.target.closest("[data-cat]");
      if (cr) { selectCategory(cr.dataset.cat); return; }
    });
  };

  /* ---------------- 폴더 관리 ---------------- */
  const folderOptionsHTML = (cid, { exclude = new Set(), selected = "", includeRoot = true, depthOffset = 0, rootLabel = "(최상위 분류)" } = {}) => {
    const rows = [];
    const seen = new Set();
    const walk = (parentId, depth) => {
      store.foldersOf(cid, parentId).forEach((f) => {
        if (seen.has(f.id)) return;
        seen.add(f.id);
        if (!exclude.has(f.id)) {
          const pad = "\u3000".repeat(depth + depthOffset) + (depth ? "└ " : "");
          rows.push(`<option value="${f.id}"${selected === f.id ? " selected" : ""}>${U.esc(pad + f.name)}</option>`);
          walk(f.id, depth + 1);
        }
      });
    };
    walk(null, 0);
    return (includeRoot ? `<option value=""${!selected ? " selected" : ""}>${U.esc(rootLabel)}</option>` : "") + rows.join("");
  };

  const openFolderDialog = ({ mode = "add", folder = null, parentId = null } = {}) => {
    if (!store.isStaff()) { U.toast("폴더 관리는 승인된 임원만 가능합니다."); return; }
    const isEdit = mode === "edit" && !!folder;
    const cid = isEdit ? folder.category
      : (parentId ? (findFolder(parentId) || {}).category || S.categoryId : S.categoryId);
    const exclude = isEdit ? folderDescendants(folder.id) : new Set();
    const years = yearList();
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">분류</label>
      <div class="folder-dialog-cat">${cid}. ${U.esc(cat(cid).name)}</div>
      <label class="form-label">폴더 이름</label>
      <input class="input" id="fdName" placeholder="예) 2027년 2분기" value="${U.attr(isEdit ? folder.name : "")}">
      <div class="year-chips" id="fdYears" aria-label="연도 선택">
        ${years.map((y) => `<button type="button" class="ychip" data-year="${y}">${y}년</button>`).join("")}
      </div>
      <label class="form-label">${isEdit ? "위치(상위 폴더)" : "상위 폴더"}</label>
      <select class="input" id="fdParent">${folderOptionsHTML(cid, { exclude, selected: isEdit ? (folder.parent_id || "") : (parentId || "") })}</select>
      <p class="folder-dialog-hint">${isEdit
        ? "이름을 바꾸거나 다른 폴더 안으로 옮길 수 있습니다. 하위 폴더와 문서도 함께 따라갑니다."
        : "상위 폴더를 고르면 그 폴더 안에 하위 폴더가 만들어집니다. 연도를 누르면 이름이 채워집니다."}</p>`;

    const submit = async () => {
      const name = body.querySelector("#fdName").value.trim();
      if (!name) { U.toast("폴더 이름을 입력해 주세요."); return false; }
      const parent = body.querySelector("#fdParent").value || null;
      try {
        if (isEdit) {
          if (name !== folder.name) await store.renameFolder(folder.id, name);
          if (parent !== (folder.parent_id || null)) await store.moveFolder(folder.id, parent);
          openFolderChain(folder.id);
          renderTree(); renderCurrentView();
          U.toast("폴더를 저장했습니다.");
        } else {
          const created = await store.createFolder(cid, name, parent);
          if (parent) openFolderChain(parent);
          S.expanded["c" + cid] = true;
          saveExpanded(); renderTree(); renderCurrentView();
          U.toast(parent ? `‘${(findFolder(parent) || {}).name || "폴더"}’ 안에 하위 폴더를 만들었습니다.` : "폴더를 추가했습니다.");
          if (created && !parent) S.expanded["f" + created.id] = true;
        }
        return true;
      } catch (e) { U.toast("저장 실패: " + e.message, "error"); return false; }
    };

    const buttons = [
      { label: "취소", value: null },
      ...(isEdit ? [{ label: "삭제", danger: true, value: "del", onClick: () => { setTimeout(() => removeFolder(folder.id), 220); return true; } }] : []),
      { label: isEdit ? "저장" : "만들기", primary: true, value: "ok", onClick: submit }
    ];

    U.modal({
      title: isEdit ? "폴더 설정" : "폴더 추가",
      body,
      buttons,
      onMount: () => {
        body.querySelectorAll("#fdYears .ychip").forEach((b) => b.addEventListener("click", () => {
          const inp = body.querySelector("#fdName");
          const cur = inp.value.trim();
          const q = cur.match(/(\d분기)/);
          inp.value = `${b.dataset.year}년${q ? " " + q[1] : ""}`;
          inp.focus();
        }));
        const focusEl = body.querySelector("#fdName");
        setTimeout(() => focusEl && focusEl.focus(), 60);
      }
    });
  };

  const removeFolder = async (id) => {
    if (!store.isStaff()) { U.toast("폴더 관리는 승인된 임원만 가능합니다."); return; }
    const f = findFolder(id);
    const kids = f ? store.foldersOf(f.category, f.id) : [];
    const ok = await U.confirm(`‘${f ? f.name : "폴더"}’ 폴더를 삭제할까요?`
      + (kids.length ? `\n하위 폴더 ${kids.length}개도 함께 삭제됩니다.` : "")
      + "\n폴더 안의 문서는 삭제되지 않고 ‘전체 문서’로 남습니다.", "삭제");
    if (!ok) return;
    const ids = folderDescendants(id);
    try {
      await store.deleteFolder(id);
      if (S.folderId && ids.has(S.folderId)) S.folderId = null;
      renderTree(); renderCurrentView(); U.toast("폴더를 삭제했습니다.");
    } catch (e) { U.toast("삭제 실패: " + e.message, "error"); }
  };

  /* ---------------- 최근 문서 ---------------- */
  const renderRecent = () => {
    renderSideCounts();
    const rows = store.docIndex.filter(inYear).slice(0, 6);
    $("#recentList").innerHTML = rows.length ? rows.map((d) => `
      <button class="recent-row" data-doc="${d.id}">
        <span class="f-ico ${fileKind(d)}"><svg class="ic"><use href="#${fileIcon(d)}"/></svg></span>
        <span class="recent-title">${U.esc(d.title || "제목 없는 문서")}</span>
        <span class="recent-date">${U.koDate(d.updated_at)}</span>
      </button>`).join("") : `<div class="recent-empty">아직 문서가 없습니다.</div>`;
    $$("#recentList [data-doc]").forEach((b) => b.addEventListener("click", () => openDoc(b.dataset.doc)));
  };

  const openRecentAll = () => {
    const rows = store.docIndex.filter(inYear);
    const wrap = U.el("div", {});
    wrap.innerHTML = rows.length ? rows.map((d) => `
      <div class="picker-row" data-doc="${d.id}">
        <span>${U.esc(d.title || "제목 없는 문서")}</span>
        <em>${cat(d.category).short} · ${U.koDate(d.updated_at)}</em>
      </div>`).join("") : `<p class="empty-hint">문서가 없습니다.</p>`;
    wrap.querySelectorAll("[data-doc]").forEach((r) => r.addEventListener("click", () => { U.closeModal(); openDoc(r.dataset.doc); }));
    U.modal({ title: "최근 문서", body: wrap, buttons: [{ label: "닫기", value: "close" }] });
  };

  /* =====================================================================
     권한 · 인증 표시
     ===================================================================== */
  const renderAuthState = () => {
    const logged = !!store.session;
    const role = store.role();
    const name = (store.profile && store.profile.display_name) || (logged ? "승인 대기" : "게스트");
    $("#profileName").textContent = logged ? name + " 님" : "게스트";
    $("#profileRole").textContent = logged ? store.roleLabel() : "로그인이 필요합니다";
    $("#pmName").textContent = logged ? name + " 님" : "게스트";
    $("#pmRole").textContent = logged ? (store.isActive() ? store.roleLabel() : "승인 대기") : "로그인하면 문서를 작성할 수 있습니다";
    $("#roleBadge") && 0;
    $("#btnLogout").hidden = !logged;
    $("#pmLogin").hidden = logged;
    $("#pmLogout").hidden = !logged;
    $("#pmAdmin").hidden = !store.isSuper();
    S.canEdit = store.isActive() && store.isStaff() && (!S.doc || store.canWriteCategory(S.doc.category));
    const pending = logged && store.profile && store.profile.status === "pending";
    if (pending && !S.remoteBannerShown) {
      S.remoteBannerShown = true;
      U.toast("가입 승인 대기 중입니다. 관리자 승인 후 문서를 작성할 수 있습니다.", "warn");
    }
    applyPermissions();
  };

  const applyPermissions = () => {
    const editable = store.isActive() && store.isStaff() && (!S.doc || store.canWriteCategory(S.doc.category));
    S.canEdit = editable;
    const body = $("#docBody");
    if (body) {
      body.contentEditable = editable ? "true" : "false";
      body.classList.toggle("readonly", !editable);
    }
    $$(".ribbon-tools button").forEach((b) => { b.disabled = !editable; });
    $$(".ribbon-tools input, .ribbon-tools select").forEach((b) => { b.disabled = !editable; });
    const zs = $("#zoomSelect");
    if (zs) zs.disabled = false;
    const t = $("#docTitle");
    if (t) t.disabled = !editable;
    const pub = $("#chkPublic");
    if (pub) pub.disabled = !editable;
    ["#btnSave", "#btnSaveAs"].forEach((sel) => { const b = $(sel); if (b) b.disabled = !editable; });

    let banner = $("#readonlyBanner");
    if (editable) { if (banner) banner.remove(); return; }
    const msg = store.session
      ? (store.isActive()
        ? (store.isStaff() ? "회계 역할은 통장정리(6번) 분류만 작성할 수 있습니다. 이 문서는 읽기 전용입니다." : "일반 회원은 공개 문서를 열람할 수 있습니다. 작성은 승인된 임원만 가능합니다.")
        : "관리자 승인 후 작성할 수 있습니다.")
      : "게스트 열람 중입니다. 작성은 로그인 후 이용할 수 있습니다. <button class='link' id='bannerLogin'>로그인</button>";
    if (!banner) {
      banner = U.el("div", { id: "readonlyBanner", class: "readonly-banner" });
      const stage = $("#editorStage");
      if (stage && stage.parentNode) stage.parentNode.insertBefore(banner, stage);
      else $("#viewDoc").prepend(banner);
    }
    banner.innerHTML = msg;
    const bl = $("#bannerLogin");
    if (bl) bl.addEventListener("click", openAuthModal);
  };

  /* =====================================================================
     홈 대시보드
     ===================================================================== */
  const renderHome = () => {
    const docs = store.docIndex.filter(inYear);
    const pub = docs.filter((d) => d.is_public);
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const week = docs.filter((d) => d.updated_at && new Date(d.updated_at).getTime() >= weekAgo);
    const month = new Date().getMonth();
    const thisMonth = docs.filter((d) => d.created_at && new Date(d.created_at).getMonth() === month && new Date(d.created_at).getFullYear() === new Date().getFullYear());
    const name = (store.profile && store.profile.display_name) || "게스트";
    const today = new Date();
    const yo = ["일", "월", "화", "수", "목", "금", "토"][today.getDay()];
    const counts = {};
    docs.forEach((d) => { counts[d.category] = (counts[d.category] || 0) + 1; });
    const maxCount = Math.max(1, ...Object.values(counts));

    $("#viewHome").innerHTML = `
      <div class="home-hero">
        <div>
          <h1>안녕하세요, ${U.esc(name)} 님</h1>

          <p>${today.getFullYear()}년 ${today.getMonth() + 1}월 ${today.getDate()}일 (${yo}) · 2027 성애원 아동자치회 문서 현황입니다.</p>
          <div class="hero-actions">
            <button class="btn white" data-ha="new"><svg class="ic"><use href="#i-plus"/></svg>새 문서</button>
            <button class="btn" data-ha="import"><svg class="ic"><use href="#i-upload"/></svg>파일 불러오기</button>
            <button class="btn" data-ha="ai"><svg class="ic"><use href="#i-sparkle"/></svg>AI 도우미</button>
            <button class="btn" data-ha="backup"><svg class="ic"><use href="#i-shield"/></svg>백업</button>
          </div>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat-card"><span class="lab"><svg class="ic"><use href="#i-doc"/></svg>전체 문서</span><b>${docs.length}<small>건</small></b></div>
        <div class="stat-card blue"><span class="lab"><svg class="ic"><use href="#i-plus"/></svg>이번 달 작성</span><b>${thisMonth.length}<small>건</small></b></div>
        <div class="stat-card warn"><span class="lab"><svg class="ic"><use href="#i-refresh"/></svg>최근 7일 수정</span><b>${week.length}<small>건</small></b></div>
        <div class="stat-card ok"><span class="lab"><svg class="ic"><use href="#i-globe"/></svg>공개 문서</span><b>${pub.length}<small>건</small></b></div>
      </div>

      <div class="home-grid">
        <div>
          <div class="panel-card">
            <div class="panel-card-head"><svg class="ic"><use href="#i-clock"/></svg>최근 문서<span class="spacer"></span><button class="link-btn" data-ha="recent">전체 보기 ›</button></div>
            <div class="panel-card-body">
              ${docs.slice(0, 10).map((d) => `
                <button class="mini-doc" data-doc="${d.id}">
                  <span class="f-ico ${fileKind(d)}"><svg class="ic"><use href="#${fileIcon(d)}"/></svg></span>
                  <span class="md-txt"><span class="md-title">${U.esc(d.title || "제목 없는 문서")}</span>
                  <span class="md-sub">${cat(d.category).short} · ${U.esc(d.author_name || "")} · ${U.koDate(d.updated_at)}</span></span>
                  ${d.is_public ? '<span class="badge badge-public">공개</span>' : ""}
                </button>`).join("") || `<p class="empty-hint">아직 문서가 없습니다. 새 문서로 시작하세요.</p>`}
            </div>
          </div>
        </div>
        <div>
          <div class="panel-card">
            <div class="panel-card-head"><svg class="ic"><use href="#i-folder"/></svg>분류별 문서 현황</div>
            <div class="panel-card-body cat-bars">
              ${CATS.map((c) => `
                <div class="cat-bar">
                  <span class="cbl" title="${U.esc(c.name)}">${c.id}. ${U.esc(c.short)}</span>
                  <span class="cbt"><i style="width:${Math.round(((counts[c.id] || 0) / maxCount) * 100)}%"></i></span>
                  <span class="cbn">${counts[c.id] || 0}</span>
                </div>`).join("")}
            </div>
          </div>
          <div class="panel-card">
            <div class="panel-card-head"><svg class="ic"><use href="#i-doc"/></svg>바로가기</div>
            <div class="panel-card-body" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px">
              ${MENUS.filter((m) => !["home", "docs"].includes(m.key)).map((m) => `
                <button class="btn sm" style="justify-content:flex-start" data-ha="menu:${m.key}"><svg class="ic"><use href="#${m.icon}"/></svg>${m.label}</button>`).join("")}
            </div>
          </div>
        </div>
      </div>`;

    $$("#viewHome [data-ha]").forEach((b) => b.addEventListener("click", () => {
      const v = b.dataset.ha;
      if (v === "new") newDoc();
      else if (v === "import") openOpenDialog({ tab: "local" });
      else if (v === "ai") openAi();
      else if (v === "backup") openBackup();
      else if (v === "recent") openRecentAll();
      else if (v.startsWith("menu:")) setView(v.slice(5));
    }));
    bindDocCards($("#viewHome"));
  };

  /* =====================================================================
     분류별 문서 목록
     ===================================================================== */
  const docsInView = () => {
    let rows = store.docIndex.filter((d) => d.category === S.categoryId && inYear(d));
    if (S.folderId) {
      const ids = folderDescendants(S.folderId);
      rows = rows.filter((d) => d.folder_id && ids.has(d.folder_id));
    }
    return rows;
  };

  const renderCategory = () => {
    const c = cat(S.categoryId);
    const rows = docsInView();
    const folder = S.folderId ? findFolder(S.folderId) : null;
    const chain = folder ? folderChain(folder.id) : [];
    const tabFolders = folder ? store.foldersOf(c.id, folder.id) : store.foldersOf(c.id, null);
    const pathText = chain.length ? chain.map((f) => U.esc(f.name)).join(" › ") : "전체 문서";
    $("#viewHub").innerHTML = `
      <div class="hub-head">
        <span class="hub-ico"><svg class="ic"><use href="#${c.icon}"/></svg></span>
        <div>
          <h1>${c.id}. ${U.esc(c.name)}</h1>
          <p>${U.esc(c.desc)} · ${pathText} <b style="color:var(--navy)">${rows.length}</b>건</p>
        </div>
        <div class="hub-actions">
          <button class="btn primary" id="catNew"><svg class="ic"><use href="#i-plus"/></svg>새 문서</button>
          <button class="btn" id="catImport"><svg class="ic"><use href="#i-upload"/></svg>파일 불러오기</button>
          <button class="btn" id="catAi"><svg class="ic"><use href="#i-sparkle"/></svg>AI 초안</button>
        </div>
      </div>
      <div class="hub-tabs">
        <button class="hub-tab${!S.folderId ? " active" : ""}" data-folder="">전체 문서</button>
        ${folder ? `<button class="hub-tab" data-folder="${folder.parent_id || ""}">↑ 상위</button>` : ""}
        ${tabFolders.map((f) => `<button class="hub-tab${S.folderId === f.id ? " active" : ""}" data-folder="${f.id}">${U.esc(f.name)}<span class="tab-n">${countInFolder(c.id, f.id)}</span></button>`).join("")}
      </div>
      ${rows.length ? `<div class="doc-grid">${rows.map(docCard).join("")}</div>` : `
        <div class="empty-panel"><b>${tabFolders.length ? "이 폴더에는 문서가 없습니다" : "문서가 없습니다"}</b>
          ${tabFolders.length ? "위 폴더를 눌러 들어가거나, ‘새 문서’로 이 폴더에 문서를 만들 수 있습니다." : (store.isActive() ? "‘새 문서’로 새로 쓰거나, 내 기기 파일을 불러와 바로 편집할 수 있습니다." : "로그인하면 문서를 작성할 수 있습니다.")}
        </div>`}`;
    $$("#viewHub [data-folder]").forEach((b) => b.addEventListener("click", () => {
      S.folderId = b.dataset.folder || null;
      renderTree();
      renderCategory();
    }));
    $("#catNew").addEventListener("click", () => newDoc());
    $("#catImport").addEventListener("click", () => openOpenDialog({ tab: "local", category: c.id }));
    $("#catAi").addEventListener("click", () => openAi());
    bindDocCards($("#viewHub"));
  };

  /* =====================================================================
     메뉴별 허브
     ===================================================================== */
  const HUB = {
    minutes: {
      title: "자치회의록 관리", icon: "i-hall", cats: [1, 2],
      desc: "자치회의록 원본(1번)과 게시용 회의록(2번)을 함께 봅니다.",
      actions: [
        { label: "새 회의록", icon: "i-plus", primary: true, run: () => newDoc({ category: 1 }) },
        { label: "회의록 AI 초안", icon: "i-sparkle", run: () => { S.categoryId = 1; openAi("minutes"); } },
        { label: "회의 사진", icon: "i-image", run: () => openMeetingPhotoFolder() }
      ]
    },
    results: {
      title: "자치회의 결과보고서", icon: "i-check", cats: [7],
      desc: "안건별 결정 사항·담당자·처리 결과를 결과보고서로 정리합니다.",
      actions: [
        { label: "결과보고서 작성", icon: "i-plus", primary: true, run: () => newDoc({ category: 7 }) },
        { label: "결과보고서 AI 초안", icon: "i-sparkle", run: () => { S.categoryId = 7; openAi("report"); } }
      ]
    },
    meetings: {
      title: "회의 관리", icon: "i-calendar", cats: [1, 7],
      desc: "자치회의록(1번)과 회의 결과(7번)를 함께 봅니다. 회의록 초안은 AI 도우미로 만들 수 있어요.",
      actions: [
        { label: "새 회의록", icon: "i-plus", primary: true, run: () => newDoc({ category: 1 }) },
        { label: "회의록 AI 초안", icon: "i-sparkle", run: () => { S.categoryId = 1; openAi("draft"); } },
        { label: "회의 사진", icon: "i-image", run: () => openMeetingPhotoFolder() }
      ]
    },
    agenda: {
      title: "안건 관리", icon: "i-clipboard", cats: [7],
      desc: "안건별 결정 사항·담당자·처리 기한·진행 상태를 표로 정리합니다.",
      actions: [
        { label: "안건 결과 입력", icon: "i-table", primary: true, run: () => newDoc({ category: 7 }) },
        { label: "안건 결과 문서 보기", icon: "i-folder-open", run: () => { S.categoryId = 7; S.folderId = null; setView("category"); } }
      ]
    },
    staff: {
      title: "임원 관리", icon: "i-users", cats: [5],
      desc: "회장·부회장·서기·회계 임원서류와 임명장, 후보 등록 서류를 관리합니다.",
      actions: [
        { label: "임원서류 등록", icon: "i-plus", primary: true, run: () => newDoc({ category: 5 }) },
        { label: "구성원·권한 관리", icon: "i-users", admin: true, run: () => window.Admin && Admin.open() }
      ]
    },
    election: {
      title: "선거 관리", icon: "i-ballot", cats: [5],
      desc: "후보 서류와 선거 결과를 보관하고, 실제 투표는 자치회 선거 앱에서 진행합니다.",
      actions: [
        { label: "투표 앱 열기", icon: "i-ballot", primary: true, run: () => window.open("https://sungae-vote.github.io/", "_blank", "noopener") },
        { label: "후보 서류 등록", icon: "i-plus", run: () => newDoc({ category: 5 }) }
      ]
    },
    notice: {
      title: "공지 관리", icon: "i-megaphone", cats: [2],
      desc: "게시용 자치회의록(2번)과 공지문을 관리합니다. 게시용 문서는 공개 표시되어 누구나 열람할 수 있습니다.",
      actions: [
        { label: "공지문 작성", icon: "i-plus", primary: true, run: () => newDoc({ category: 2 }) },
        { label: "공지문 AI 작성", icon: "i-sparkle", run: () => { S.categoryId = 2; openAi("notice"); } }
      ]
    },
    projects: {
      title: "사업 관리", icon: "i-briefcase", cats: [8, 9],
      desc: "컴패션 에토 후원 사업(8번)과 프로그램 계획서·보고서(9번)를 관리합니다.",
      actions: [
        { label: "계획서 작성", icon: "i-plus", primary: true, run: () => newDoc({ category: 9 }) },
        { label: "계획서 AI 작성", icon: "i-sparkle", run: () => { S.categoryId = 9; openAi("plan"); } }
      ]
    },
    handover: {
      title: "인수인계", icon: "i-handover", cats: [3, 4],
      desc: "아동생활 규칙(3번)과 자치회칙(4번), 개정 이력과 인수인계 자료를 한 곳에 모았습니다.",
      actions: [
        { label: "규칙·회칙 문서", icon: "i-folder-open", primary: true, run: () => { S.categoryId = 3; S.folderId = null; setView("category"); } },
        { label: "인수인계 묶음 내려받기", icon: "i-download", run: () => exportBundle([3, 4], "인수인계") }
      ]
    }
  };

  const renderHub = (name) => {
    const cfg = HUB[name];
    if (!cfg) { setView("docs"); return; }
    const totalDocs = cfg.cats.reduce((n, cid) => n + docsByCat(cid).length, 0);
    $("#viewHub").innerHTML = `
      <div class="hub-head">
        <span class="hub-ico"><svg class="ic"><use href="#${cfg.icon}"/></svg></span>
        <div>
          <h1>${cfg.title}</h1>
          <p>${cfg.desc} <b style="color:var(--navy)">${totalDocs}</b>건</p>
        </div>
        <div class="hub-actions">
          ${cfg.actions.map((a, i) => `<button class="btn${a.primary ? " primary" : ""}" data-hact="${i}"><svg class="ic"><use href="#${a.icon}"/></svg>${a.label}</button>`).join("")}
        </div>
      </div>
      ${cfg.cats.map((cid) => {
        const c = cat(cid);
        const rows = docsByCat(cid);
        return `
          <div class="hub-section-title">${cid}. ${U.esc(c.name)} <span class="count">${rows.length}</span>
            <span class="spacer"></span>
            <button class="link-btn" data-gocat="${cid}">전체 보기 ›</button>
          </div>
          ${rows.length ? `<div class="doc-grid">${rows.slice(0, 6).map(docCard).join("")}</div>`
            : `<div class="empty-panel"><b>${U.esc(c.short)} 문서가 없습니다</b>‘새 문서’를 눌러 작성하거나 파일을 불러와 주세요.</div>`}`;
      }).join("")}`;
    $$("#viewHub [data-hact]").forEach((b) => b.addEventListener("click", () => cfg.actions[Number(b.dataset.hact)].run()));
    $$("#viewHub [data-gocat]").forEach((b) => b.addEventListener("click", () => { S.categoryId = Number(b.dataset.gocat); S.folderId = null; setView("category"); }));
    bindDocCards($("#viewHub"));
  };

  /* ---------------- 프로그램 계획서 · 보고서 (9번 분류) ---------------- */
  const renderProgram = () => {
    const kind = ["plan", "report", "all"].includes(S.programFilter) ? S.programFilter : "plan";
    const rows = programDocs(kind);
    const title = kind === "report" ? "프로그램 보고서" : kind === "all" ? "프로그램 계획서 및 보고서" : "프로그램 계획서";
    $("#viewHub").innerHTML = `
      <div class="hub-head">
        <span class="hub-ico"><svg class="ic"><use href="#${kind === "report" ? "i-check" : "i-plan"}"/></svg></span>
        <div>
          <h1>${title}</h1>
          <p>9번 분류 ‘프로그램 계획서 및 보고서’에서 ${kind === "all" ? "전체 문서" : kind === "report" ? "보고서" : "계획서"}를 모았습니다. <b style="color:var(--navy)">${rows.length}</b>건</p>
        </div>
        <div class="hub-actions">
          <button class="btn primary" id="progNew"><svg class="ic"><use href="#i-plus"/></svg>${kind === "report" ? "보고서 작성" : "계획서 작성"}</button>
          <button class="btn" id="progAi"><svg class="ic"><use href="#i-sparkle"/></svg>AI 초안</button>
          <button class="btn" id="progImport"><svg class="ic"><use href="#i-upload"/></svg>파일 불러오기</button>
        </div>
      </div>
      <div class="hub-tabs">
        <button class="hub-tab${kind === "plan" ? " active" : ""}" data-prog="plan">계획서 (${programDocs("plan").length})</button>
        <button class="hub-tab${kind === "report" ? " active" : ""}" data-prog="report">보고서 (${programDocs("report").length})</button>
        <button class="hub-tab${kind === "all" ? " active" : ""}" data-prog="all">9번 전체 (${programDocs("all").length})</button>
      </div>
      ${rows.length ? `<div class="doc-grid">${rows.map(docCard).join("")}</div>`
        : `<div class="empty-panel"><b>${kind === "report" ? "보고서" : "계획서"} 문서가 없습니다 </b>‘${kind === "report" ? "보고서 작성" : "계획서 작성"}’으로 새로 쓰거나, 9번 분류의 문서를 ‘9번 전체’에서 확인할 수 있습니다.</div>`}`;
    $$("#viewHub [data-prog]").forEach((b) => b.addEventListener("click", () => { S.programFilter = b.dataset.prog; renderProgram(); markMenu(); }));
    $("#progNew").addEventListener("click", () => newDoc({ category: 9 }));
    $("#progAi").addEventListener("click", () => { S.categoryId = 9; openAi(kind === "report" ? "report" : "plan"); });
    $("#progImport").addEventListener("click", () => openOpenDialog({ tab: "local", category: 9 }));
    bindDocCards($("#viewHub"));
  };

  /* ---------------- 회원 명단 ---------------- */
  const renderMembers = () => {
    const roster = S.members || [];
    const ROLES = window.HUB_ROLES;
    const roleName = (r) => (ROLES[r] ? ROLES[r].label : r || "-");
    const statusName = { active: "승인", pending: "대기", disabled: "중지" };
    const nameDocs = docsByCat(5).filter((d) => /명단/.test((d.doc_type || "") + " " + (d.title || "")));
    $("#viewHub").innerHTML = `
      <div class="hub-head">
        <span class="hub-ico"><svg class="ic"><use href="#i-users"/></svg></span>
        <div>
          <h1>회원 명단</h1>
          <p>자치회 구성원 명부입니다. <b style="color:var(--navy)">${rosterCount()}</b>명</p>
        </div>
        <div class="hub-actions">
          <button class="btn" id="memReload"><svg class="ic"><use href="#i-refresh"/></svg>새로고침</button>
          <button class="btn" id="memPerm"><svg class="ic"><use href="#i-shield"/></svg>권한 관리</button>
        </div>
      </div>
      ${roster.length ? `
        <div class="panel-card"><div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>번호</th><th>이름</th><th>직책</th><th>상태</th><th>가입일</th></tr></thead>
            <tbody>${roster.map((m, i) => `<tr>
              <td class="muted">${i + 1}</td>
              <td><b>${U.esc(m.display_name || "이름 없음")}</b></td>
              <td>${U.esc(roleName(m.role))}</td>
              <td>${U.esc(statusName[m.status] || m.status || "-")}</td>
              <td class="muted">${U.koDate(m.created_at)}</td>
            </tr>`).join("")}</tbody>
          </table>
        </div></div>`
        : `<div class="empty-panel"><b>구성원 명부를 볼 수 없습니다</b>${store.isActive() ? "구성원 명단은 최고 관리자·회장만 볼 수 있습니다." : "로그인하면 자치회 구성원 명부를 볼 수 있습니다."}</div>`}
      ${nameDocs.length ? `<div class="hub-section-title">임원서류·후보의 명단 문서 <span class="count">${nameDocs.length}</span></div>
        <div class="doc-grid">${nameDocs.map(docCard).join("")}</div>` : ""}`;
    $("#memReload").addEventListener("click", async () => { await loadMembers(); renderMembers(); renderSideCounts(); });
    $("#memPerm").addEventListener("click", () => { if (window.Admin) Admin.open(); });
    bindDocCards($("#viewHub"));
  };

  /* ---------------- 회계 관리 ---------------- */
  const renderFinance = () => {
    const rows = docsByCat(6);
    $("#viewHub").innerHTML = `
      <div class="hub-head">
        <span class="hub-ico"><svg class="ic"><use href="#i-wallet"/></svg></span>
        <div>
          <h1>회계 관리</h1>
          <p>자치회 통장정리 사용 내역(6번) 원장입니다. 수입·지출·잔액이 자동 계산됩니다. <b style="color:var(--navy)">${rows.length}</b>건</p>
        </div>
        <div class="hub-actions">
          <button class="btn primary" id="finNew"><svg class="ic"><use href="#i-plus"/></svg>장부 만들기</button>
          <button class="btn" id="finOpen"><svg class="ic"><use href="#i-folder-open"/></svg>통장정리 목록</button>
        </div>
      </div>
      <div class="stat-grid" id="finStats">
        <div class="stat-card"><span class="lab">기초 잔액 합계</span><b id="finOpening">-</b></div>
        <div class="stat-card ok"><span class="lab">수입 합계</span><b id="finIncome">-</b></div>
        <div class="stat-card warn"><span class="lab">지출 합계</span><b id="finExpense">-</b></div>
        <div class="stat-card blue"><span class="lab">현재 잔액 합계</span><b id="finBalance">-</b></div>
      </div>
      ${rows.length ? `<div class="doc-grid">${rows.map(docCard).join("")}</div>` : `<div class="empty-panel"><b>통장정리 문서가 없습니다</b>‘장부 만들기’로 새 장부를 만들면 일자·적요·금액을 넣어 잔액이 자동 계산됩니다.</div>`}`;
    $("#finNew").addEventListener("click", () => newDoc({ category: 6 }));
    $("#finOpen").addEventListener("click", () => { S.categoryId = 6; S.folderId = null; setView("category"); });
    bindDocCards($("#viewHub"));

    (async () => {
      let opening = 0, income = 0, expense = 0, balance = 0, n = 0;
      for (const d of rows.slice(0, 12)) {
        try {
          const full = await store.getDoc(d.id);
          const grid = full && full.meta && full.meta.grid;
          if (!grid || grid.type !== "ledger") continue;
          const t = Editor.gridTotals(grid);
          opening += t.opening; income += t.income; expense += t.expense; balance += t.balance; n++;
        } catch (e) { /* 무시 */ }
      }
      const fmt = (v) => v.toLocaleString("ko-KR") + "원";
      if ($("#finOpening") && n) {
        $("#finOpening").textContent = fmt(opening);
        $("#finIncome").textContent = fmt(income);
        $("#finExpense").textContent = fmt(expense);
        $("#finBalance").textContent = fmt(balance);
      } else if ($("#finOpening")) {
        $("#finOpening").textContent = "0원"; $("#finIncome").textContent = "0원";
        $("#finExpense").textContent = "0원"; $("#finBalance").textContent = "0원";
      }
    })();
  };

  /* ---------------- 자료실 ---------------- */
  const PHOTO_FOLDER_NAME = "회의 사진";
  const meetingPhotoFolder = () => store.folders.find((f) => f.category === 1 && /회의\s*사진/.test(f.name || ""));
  const openMeetingPhotoFolder = () => {
    const f = meetingPhotoFolder();
    S.categoryId = 1;
    if (f) { S.folderId = f.id; S.expanded["c1"] = true; }
    else { S.folderId = null; U.toast("‘회의 사진’ 폴더가 아직 없습니다. 분류 패널의 + 로 만들 수 있어요."); }
    setView("category");
  };
  const isPhotoAttachment = (a) => {
    if (/^image\//.test(a.mime || "")) return true;
    const d = store.docIndex.find((x) => x.id === a.doc_id);
    const f = d && store.folders.find((x) => x.id === d.folder_id);
    return !!(f && /사진/.test(f.name || "")) || /사진|photo|image/i.test(a.name || "");
  };

  const renderArchive = () => {
    $("#viewHub").innerHTML = `
      <div class="hub-head">
        <span class="hub-ico"><svg class="ic"><use href="#i-archive"/></svg></span>
        <div>
          <h1>자료실</h1>
          <p>문서에 첨부된 파일을 모아 보고, 전체 문서를 JSON으로 백업하거나 복구합니다.</p>
        </div>
        <div class="hub-actions">
          <button class="btn primary" id="arcBackup"><svg class="ic"><use href="#i-shield"/></svg>백업 · 복구</button>
          <button class="btn" id="arcTrash"><svg class="ic"><use href="#i-trash"/></svg>휴지통</button>
          <button class="btn" id="arcImport"><svg class="ic"><use href="#i-upload"/></svg>파일 불러오기</button>
        </div>
      </div>
      <div class="hub-section-title">첨부 파일 <span class="count" id="arcCount">…</span></div>
      <div class="hub-tabs" id="arcTabs">
        <button class="hub-tab active" data-arc="all">전체</button>
        <button class="hub-tab" data-arc="photo">회의 사진</button>
        <button class="hub-tab" data-arc="doc">문서·기타</button>
      </div>
      <div class="panel-card"><div class="panel-card-body" id="arcFiles"><p class="empty-hint">불러오는 중…</p></div></div>`;
    $("#arcBackup").addEventListener("click", openBackup);
    $("#arcTrash").addEventListener("click", openTrash);
    $("#arcImport").addEventListener("click", () => openOpenDialog({ tab: "local" }));

    (async () => {
      let list = [];
      try { list = await store.listAllAttachments(); } catch (e) { list = []; }
      const paint = (tab) => {
        const rows = list.filter((a) => tab === "all" ? true : tab === "photo" ? isPhotoAttachment(a) : !isPhotoAttachment(a));
        const box = $("#arcFiles");
        if (!box) return; /* 다른 화면으로 이동한 뒤 응답이 오면 무시 */
        $("#arcCount").textContent = `${rows.length} / ${list.length}`;
        box.innerHTML = rows.length ? rows.map((a) => `
        <div class="attach-row">
          <span class="attach-ico">${/image/.test(a.mime) ? "🖼" : /pdf/.test(a.mime) ? "📄" : "📎"}</span>
          <span class="attach-name">${U.esc(a.name)}<em>${U.bytes(a.size_bytes)} · ${U.esc(a.uploader_name || "")} · ${U.koDate(a.created_at)}</em></span>
          <span class="attach-btns">
            <a class="mini" href="${U.attr(store.fileUrl(a.storage_path))}" target="_blank" rel="noopener" download="${U.attr(a.name)}">내려받기</a>
          </span>
        </div>`).join("") : `<p class="empty-hint">${tab === "photo" ? "회의 사진이 아직 없습니다. 자치회의록 2쪽 사진 칸을 누르거나 문서에 사진을 첨부하면 여기에 모입니다." : "첨부된 파일이 없습니다. 문서 편집기에서 ‘첨부’로 파일을 올릴 수 있습니다."}</p>`;
      };
      paint("all");
      $$("#arcTabs .hub-tab").forEach((b) => b.addEventListener("click", () => {
        $$("#arcTabs .hub-tab").forEach((x) => x.classList.toggle("active", x === b));
        paint(b.dataset.arc);
      }));
    })();
  };

  /* =====================================================================
     문서 열기 · 새 문서 · 저장
     ===================================================================== */
  const openDoc = async (id, opts = {}) => {
    if (S.doc && S.doc.id !== id && S.dirty) {
      try { await saveDoc(true); } catch (e) { console.warn(e); }
    }
    try {
      const d = await store.getDoc(id);
      if (!d || d.deleted_at) { U.toast("문서를 찾을 수 없습니다."); return; }
      S.doc = d;
      S.categoryId = d.category;
      S.folderId = d.folder_id || null;
      S.dirty = false;
      localStorage.setItem("hub.lastDoc", d.id);
      setView("docs", { silent: true });
      Editor.setDoc(d);
      $("#docTitle").value = d.title || "";
      $("#chkPublic").checked = !!d.is_public;
      $("#badgePublic").hidden = !d.is_public;
      renderTree();
      renderRecent();
      renderDocMeta();
      updateAttachCount();
      renderAuthState();
      loadAiFieldsFromDoc();
      setSaveState("불러옴 · " + U.nowTime(), "ok");
      subscribeCurrentDoc(d.id);
      if (window.innerWidth < 900) setMobileTab("doc");
    } catch (e) {
      console.error(e);
      U.toast("문서를 여는 중 오류: " + e.message, "error");
    }
  };

  const showEmptyDoc = () => {
    S.doc = null;
    Editor.setDoc({ title: "", body_html: `<div class="doc-placeholder">왼쪽 <b>문서 분류</b>에서 분류·폴더를 고르거나 <b>+ 새 문서</b>를 눌러 시작하세요.<br><span>문서를 열면 이 자리에 A4 용지로 표시됩니다. 상단 <b>AI 도우미</b>로 초안을 만들 수도 있습니다.</span></div>`, category: S.categoryId, meta: {} });
    $("#docTitle").value = "";
    $("#metaCategory").textContent = cat(S.categoryId).short;
    $("#metaDates").textContent = "";
    $("#badgePublic").hidden = true;
    renderDocMeta();
    renderAuthState();
  };

  const newDoc = async (preset = {}) => {
    if (!store.isActive() || !store.isStaff()) {
      U.toast("문서 작성은 승인된 임원만 가능합니다."); openAuthModal(); return;
    }
    const cid0 = preset.category || (preset.folderCategory) || S.categoryId;
    const c = cat(cid0);
    const folderOpts = folderOptionsHTML(cid0, { includeRoot: false });
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">분류</label>
      <select class="input" id="ndCat">${CATS.map((x) => `<option value="${x.id}"${x.id === cid0 ? " selected" : ""}>${x.id}. ${U.esc(x.name)}</option>`).join("")}</select>
      <label class="form-label">하위 폴더</label>
      <select class="input" id="ndFolder"><option value="${preset.folderId || ""}">(폴더 없음)</option>${folderOpts}</select>
      <label class="form-label">문서 유형</label>
      <select class="input" id="ndType">${c.docTypes.map((t) => `<option>${U.esc(t)}</option>`).join("")}</select>
      <label class="form-label">제목</label>
      <input class="input" id="ndTitle" placeholder="예) 2027년 1분기 정기회의 회의록">
      <label class="switch inline" style="margin-top:10px"><input type="checkbox" id="ndAi" checked><span>AI 초안 자동 작성 (분류에 맞는 기본 서식·내용을 채웁니다)</span></label>`;
    U.modal({
      title: "새 문서",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "만들기", primary: true, value: "ok", onClick: async () => {
          const category = Number($("#ndCat").value);
          const folderId = $("#ndFolder").value || null;
          const docType = $("#ndType").value;
          const title = $("#ndTitle").value.trim() || `${cat(category).short} ${U.today()}`;
          try {
            const wantAi = $("#ndAi") ? $("#ndAi").checked : true;
            const d = await store.newDoc({ category, folderId, title, docType, meta: { page: {}, info: {} } });
            await store.loadDocIndex();
            S.categoryId = category;
            S.folderId = folderId;
            await openDoc(d.id);
            if (wantAi && !d.body_html) {
              renderAiFields();
              const draft = AI.route("draft", buildAiCtx());
              Editor.setHTML(draft.html);
              if (category === 6 || category === 7) {
                Editor.ensureGrid(S.doc);
                Editor.syncGridToBody();
              }
              await saveDoc(true);
            } else if (category === 1 && !d.body_html) {
              /* AI 초안을 쓰지 않아도 자치회의록은 실제 서식에서 시작 */
              Editor.setHTML(AI.minutesForm(buildAiCtx(), { fill: false }));
              await saveDoc(true);
            }
            renderTree();
            U.toast("새 문서를 만들었습니다.");
          } catch (e) { U.toast("생성 실패: " + e.message, "error"); }
        } }
      ],
      onMount: (b) => {
        b.querySelector("#ndCat").addEventListener("change", (e) => {
          const c2 = cat(Number(e.target.value));
          b.querySelector("#ndType").innerHTML = c2.docTypes.map((t) => `<option>${U.esc(t)}</option>`).join("");
          b.querySelector("#ndFolder").innerHTML = `<option value="">(폴더 없음)</option>` +
            folderOptionsHTML(Number(e.target.value), { includeRoot: false });
        });
        setTimeout(() => b.querySelector("#ndTitle").focus(), 60);
      }
    });
  };

  const setSaveState = (text, kind) => {
    const el = $("#saveState");
    if (el) { el.textContent = text || ""; el.className = "save-state" + (kind ? " " + kind : ""); }
    const info = $("#statusDocInfo");
    if (info) info.textContent = text || "";
    const tb = $("#docStateText");
    if (tb) tb.textContent = text || "";
  };

  const canEditCurrent = () => store.isActive() && store.isStaff() &&
    (!S.doc || store.canWriteCategory(S.doc.category));

  const saveDoc = async (silent) => {
    const d = S.doc;
    if (!d || !canEditCurrent()) return false;
    if (S.saving) return false;
    S.saving = true;
    setSaveState("저장 중…", "busy");
    try {
      const patch = {
        title: $("#docTitle").value.trim() || "제목 없는 문서",
        body_html: Editor.getHTML(),
        body_text: Editor.getText(),
        meta: Object.assign({}, d.meta || {}, {
          page: Editor.page,
          info: collectAiFields(),
          grid: (d.meta && d.meta.grid) || undefined
        })
      };
      if (isRuleCat(d.category)) patch.meta.revision = (d.meta && d.meta.revision) ? d.meta.revision : defaultRevision();
      const saved = await store.saveDoc(d.id, patch);
      S.doc = Object.assign(d, saved);
      S.dirty = false;
      S.lastSavedAt = new Date();
      setSaveState("저장됨 · " + U.nowTime(), "ok");
      $("#badgePublic").hidden = !saved.is_public;
      $("#metaDates").textContent = metaDatesText(saved);
      const idx = store.docIndex.find((x) => x.id === saved.id);
      if (idx) Object.assign(idx, { title: saved.title, updated_at: saved.updated_at });
      else store.docIndex.unshift(saved);
      renderRecent();
      store.saveVersion(saved, "자동 저장").catch(() => {});
      if (!silent) U.toast("저장했습니다.");
      return true;
    } catch (e) {
      console.error(e);
      setSaveState("저장 실패", "error");
      U.toast("저장 실패: " + e.message, "error");
      return false;
    } finally { S.saving = false; }
  };

  const autosave = U.debounce(() => { if (canEditCurrent()) saveDoc(true); }, 1400);
  const autosaveTitle = U.debounce(() => { if (canEditCurrent()) saveDoc(true); }, 900);

  const subscribeCurrentDoc = (id) => {
    if (S.unsubscribe) { S.unsubscribe(); S.unsubscribe = null; }
    S.unsubscribe = store.subscribeDoc(id, (row) => {
      if (!row || !S.doc || row.id !== S.doc.id) return;
      if (row.updated_at === S.doc.updated_at) return;
      if (!S.dirty) {
        store.getDoc(id).then((full) => {
          if (!full) return;
          S.doc = full;
          Editor.setDoc(full);
          $("#docTitle").value = full.title;
          renderDocMeta();
          setSaveState("다른 기기에서 수정됨 · " + U.nowTime(), "ok");
        });
      } else {
        U.toast("다른 기기에서 이 문서를 수정했습니다. 저장 후 새로고침하면 반영됩니다.", "warn");
      }
    });
  };

  /* =====================================================================
     문서 메타
     ===================================================================== */
  const metaDatesText = (d) => d ? `작성 ${U.koDate(d.created_at)} · 수정 ${U.relTime(d.updated_at)}` : "";

  const renderDocChrome = () => {
    if (S.doc) renderDocMeta();
  };

  const renderDocMeta = () => {
    const d = S.doc;
    $("#metaCategory").textContent = d ? `${d.category}. ${cat(d.category).short}` : cat(S.categoryId).short;
    const folder = d ? store.folders.find((f) => f.id === d.folder_id) : null;
    $("#btnMetaFolder").textContent = folder ? folder.name : "폴더 없음";
    $("#metaDates").textContent = d ? metaDatesText(d) : "";
    if (d) {
      $("#badgePublic").hidden = !d.is_public;
      $("#chkPublic").checked = !!d.is_public;
      $("#btnLedgerPanel").hidden = !(isLedgerCat(d.category) || isActionCat(d.category));
      $("#btnLedgerPanel").textContent = isLedgerCat(d.category) ? "통장 장부" : "안건 결과 입력";
      $("#btnRevision").hidden = !isRuleCat(d.category);
      $("#btnPublishCopy").hidden = !(store.isStaff() && d.category !== 2);
    } else {
      $("#btnLedgerPanel").hidden = true;
      $("#btnRevision").hidden = true;
      $("#btnPublishCopy").hidden = true;
    }
  };

  /* =====================================================================
     첨부 · 이력 · 장부
     ===================================================================== */
  const updateAttachCount = async () => {
    const d = S.doc;
    if (!d) { $("#attachCount").textContent = "0"; return; }
    try {
      const list = await store.listAttachments(d.id);
      $("#attachCount").textContent = list.length;
    } catch (e) { $("#attachCount").textContent = "0"; }
  };

  const openAttachPanel = async () => {
    const d = S.doc;
    if (!d) { U.toast("문서를 먼저 선택하세요."); return; }
    const wrap = U.el("div", { class: "attach-panel" });
    const render = async () => {
      let list = [];
      try { list = await store.listAttachments(d.id); } catch (e) { U.toast(e.message, "error"); }
      wrap.innerHTML = `
        <div class="drawer-actions">
          <button class="btn primary sm" id="attUpload"><svg class="ic"><use href="#i-clip"/></svg>파일 올리기</button>
          <span class="hint">${store.isStaff() ? "PDF·이미지·한글·엑셀 등 25MB까지" : "읽기 전용"}</span>
        </div>
        <div class="attach-list">
          ${list.length ? list.map((a) => `
            <div class="attach-row">
              <span class="attach-ico">${/image/.test(a.mime) ? "🖼" : /pdf/.test(a.mime) ? "📄" : "📎"}</span>
              <span class="attach-name">${U.esc(a.name)}<em>${U.bytes(a.size_bytes)} · ${U.esc(a.uploader_name || "")} · ${U.koDate(a.created_at)}</em></span>
              <span class="attach-btns">
                <button class="mini" data-prev="${a.id}">보기</button>
                <a class="mini" href="${U.attr(store.fileUrl(a.storage_path))}" target="_blank" rel="noopener" download="${U.attr(a.name)}">내려받기</a>
                ${store.isStaff() ? `<button class="mini danger" data-del="${a.id}">삭제</button>` : ""}
              </span>
            </div>`).join("") : `<p class="empty-hint">첨부된 파일이 없습니다.</p>`}
        </div>`;
      wrap.querySelector("#attUpload").addEventListener("click", () => uploadAttachments(d, render));
      wrap.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
        const att = list.find((x) => x.id === b.dataset.del);
        if (!att) return;
        if (!(await U.confirm(`‘${att.name}’ 파일을 삭제할까요?`, "삭제"))) return;
        try { await store.deleteAttachment(att); render(); updateAttachCount(); U.toast("삭제했습니다."); }
        catch (e) { U.toast("삭제 실패: " + e.message, "error"); }
      }));
      wrap.querySelectorAll("[data-prev]").forEach((b) => b.addEventListener("click", () => {
        const att = list.find((x) => x.id === b.dataset.prev);
        if (att) previewAttachment(att);
      }));
    };
    await render();
    U.drawer("첨부 파일", wrap);
  };

  const uploadAttachments = (doc, after) => {
    if (!store.isStaff()) return;
    const input = $("#fileInput");
    input.value = "";
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;
      U.toast(`${files.length}개 파일을 올리는 중…`);
      for (const f of files) {
        try { await store.addAttachment(doc.id, f); } catch (e) { U.toast("업로드 실패: " + e.message, "error"); }
      }
      await updateAttachCount();
      if (after) after();
      U.toast("첨부했습니다.");
    };
    input.click();
  };

  const previewAttachment = (att) => {
    const url = store.fileUrl(att.storage_path);
    let bodyHTML;
    if (/^image\//.test(att.mime)) bodyHTML = `<img src="${U.attr(url)}" style="max-width:100%">`;
    else if (/pdf/.test(att.mime)) bodyHTML = `<iframe src="${U.attr(url)}" style="width:100%;height:70vh;border:1px solid #ddd"></iframe>`;
    else bodyHTML = `<p>이 형식은 브라우저에서 미리 볼 수 없습니다. <a href="${U.attr(url)}" target="_blank" rel="noopener">내려받기</a></p>`;
    U.modal({ title: att.name, body: bodyHTML, buttons: [{ label: "닫기", value: "close" }] });
  };

  const openHistoryPanel = async () => {
    const d = S.doc;
    if (!d) { U.toast("문서를 먼저 선택하세요."); return; }
    let list = [];
    try { list = await store.listVersions(d.id); } catch (e) { U.toast(e.message, "error"); return; }
    const wrap = U.el("div", { class: "history-panel" });
    wrap.innerHTML = list.length ? list.map((v) => `
      <div class="hist-row">
        <div class="hist-head"><b>${U.koDateTime(v.created_at)}</b><span>${U.esc(v.saved_by_name || "")}</span><span class="badge st-draft">${U.esc(v.note || "")}</span></div>
        <div class="hist-body">${U.esc(v.title || "")} · ${U.htmlToText(v.body_html).length.toLocaleString()}자</div>
        <button class="btn sm" data-restore="${v.id}">이 버전으로 복원</button>
      </div>`).join("") : `<p class="empty-hint">저장된 버전이 없습니다. 편집 후 자동 저장되면 기록이 쌓입니다.</p>`;
    wrap.querySelectorAll("[data-restore]").forEach((b) => b.addEventListener("click", async () => {
      if (!store.isStaff()) { U.toast("복원은 작성 권한이 있는 임원만 가능합니다."); return; }
      if (!(await U.confirm("현재 본문을 이 버전으로 되돌릴까요? 현재 내용은 새 버전으로 보관됩니다.", "복원"))) return;
      try {
        const v = await store.getVersion(b.dataset.restore);
        if (!v) return;
        await store.saveVersion(Object.assign({}, S.doc), "복원 전 자동 보관", true);
        Editor.setHTML(v.body_html);
        $("#docTitle").value = v.title || $("#docTitle").value;
        Object.assign(S.doc.meta || {}, v.meta || {});
        await saveDoc(true);
        renderDocMeta();
        U.closeDrawer();
        U.toast("복원했습니다.");
      } catch (e) { U.toast("복원 실패: " + e.message, "error"); }
    }));
    U.drawer("수정 이력", wrap);
  };

  const openGridPanel = () => {
    const d = S.doc;
    if (!d) { U.toast("문서를 먼저 선택하세요."); return; }
    if (!isLedgerCat(d.category) && !isActionCat(d.category)) { U.toast("통장정리·회의결과 분류에서 사용할 수 있습니다."); return; }
    if (!store.isStaff()) { U.toast("장부 입력은 승인된 임원만 가능합니다."); return; }
    const grid = Editor.ensureGrid(d);
    const schema = Editor.gridSchema(grid.type);
    const wrap = U.el("div", { class: "grid-panel" });

    const totalsHTML = () => {
      if (grid.type !== "ledger") return "";
      const t = Editor.gridTotals(grid);
      return `<div class="ledger-totals">
        <span>기초 잔액 <b>${t.opening.toLocaleString()}</b>원</span>
        <span>수입 <b class="in">${t.income.toLocaleString()}</b>원</span>
        <span>지출 <b class="out">${t.expense.toLocaleString()}</b>원</span>
        <span>현재 잔액 <b class="bal">${t.balance.toLocaleString()}</b>원</span>
      </div>`;
    };

    const render = () => {
      const head = schema.columns.map((c) => `<th style="width:${c.width}">${c.label}</th>`).join("") + "<th></th>";
      const rows = grid.rows.map((r, i) => `<tr>${schema.columns.map((c) => {
        if (c.type === "select") {
          return `<td><select data-i="${i}" data-k="${c.key}">${c.options.map((o) => `<option${r[c.key] === o ? " selected" : ""}>${o}</option>`).join("")}</select></td>`;
        }
        if (c.type === "money") {
          return `<td><input inputmode="numeric" data-i="${i}" data-k="${c.key}" value="${U.attr(r[c.key] == null ? "" : r[c.key])}" placeholder="0"></td>`;
        }
        return `<td><input data-i="${i}" data-k="${c.key}" value="${U.attr(r[c.key] == null ? "" : r[c.key])}" placeholder="${U.attr(c.placeholder || "")}"></td>`;
      }).join("")}<td class="row-del"><button class="mini danger" data-del="${i}">✕</button></td></tr>`).join("");

      wrap.innerHTML = `
        <div class="drawer-actions">
          ${grid.type === "ledger" ? `<label class="rt-field">기초 잔액 <input class="rt-num" id="openingBal" inputmode="numeric" value="${grid.opening || 0}">원</label>` : ""}
          <button class="btn primary sm" id="addRow">+ 항목 추가</button>
          <button class="btn sm" id="syncGrid">본문 표에 반영</button>
        </div>
        ${totalsHTML()}
        <div class="table-scroll">
          <table class="grid-input"><thead><tr>${head}</tr></thead><tbody>${rows || `<tr><td colspan="${schema.columns.length + 1}" class="empty-hint">‘항목 추가’를 눌러 입력하세요.</td></tr>`}</tbody></table>
        </div>
        <p class="hint">${grid.type === "ledger" ? "수입·지출 금액과 구분을 넣으면 잔액이 자동 계산됩니다. ‘본문 표에 반영’을 누르면 A4 본문에 표가 만들어집니다." : "결정 사항과 진행 상태를 넣으면 본문 표에 반영됩니다."}</p>`;

      wrap.querySelectorAll("input[data-i],select[data-i]").forEach((inp) => {
        inp.addEventListener("change", () => {
          const i = Number(inp.dataset.i);
          grid.rows[i][inp.dataset.k] = inp.value;
          if (grid.type === "ledger") {
            const t = Editor.gridTotals(grid);
            const box = wrap.querySelector(".ledger-totals");
            if (box) box.innerHTML = `<span>기초 잔액 <b>${t.opening.toLocaleString()}</b>원</span><span>수입 <b class="in">${t.income.toLocaleString()}</b>원</span><span>지출 <b class="out">${t.expense.toLocaleString()}</b>원</span><span>현재 잔액 <b class="bal">${t.balance.toLocaleString()}</b>원</span>`;
          }
          S.dirty = true;
        });
      });
      wrap.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
        grid.rows.splice(Number(b.dataset.del), 1);
        S.dirty = true;
        render();
      }));
      wrap.querySelector("#addRow").addEventListener("click", () => {
        const row = {};
        schema.columns.forEach((c) => { row[c.key] = c.type === "select" ? c.options[0] : ""; });
        if (grid.type === "ledger") row.date = U.today();
        grid.rows.push(row);
        S.dirty = true;
        render();
        const inputs = wrap.querySelectorAll("tbody tr:last-child input");
        if (inputs[0]) inputs[0].focus();
      });
      const openInp = wrap.querySelector("#openingBal");
      if (openInp) openInp.addEventListener("change", () => {
        grid.opening = Number(String(openInp.value).replace(/[^\d.-]/g, "")) || 0;
        S.dirty = true;
        render();
      });
      wrap.querySelector("#syncGrid").addEventListener("click", async () => {
        Editor.syncGridToBody();
        await saveDoc(true);
        U.toast("본문 표에 반영했습니다.");
      });
    };
    render();
    U.drawer(schema.title, wrap);
  };

  /* =====================================================================
     파일 불러오기 (열기 → DB 문서 / 내 기기 파일)
     ===================================================================== */
  const openOpenDialog = (opts = {}) => {
    const wrap = U.el("div", { class: "form" });
    wrap.innerHTML = `
      <div class="import-tabs">
        <button data-itab="db" class="${opts.tab === "local" ? "" : "active"}"><svg class="ic"><use href="#i-doc"/></svg>보관 중인 문서</button>
        <button data-itab="local" class="${opts.tab === "local" ? "active" : ""}"><svg class="ic"><use href="#i-upload"/></svg>내 기기 파일</button>
      </div>
      <div class="import-pane" id="paneDb"></div>
      <div class="import-pane" id="paneLocal" ${opts.tab === "local" ? "" : "hidden"}></div>`;

    const dbPane = wrap.querySelector("#paneDb");
    const buildDb = () => {
      dbPane.innerHTML = `<input class="input" id="dbPickSearch" placeholder="문서 제목으로 찾기" style="margin-bottom:10px">` +
        CATS.map((c) => {
          const rows = store.docIndex.filter((d) => d.category === c.id && inYear(d)).slice(0, 6);
          if (!rows.length) return "";
          return `<div class="picker-cat" data-cat="${c.id}"><h4>${c.id}. ${U.esc(c.name)}</h4>${rows.map((d) =>
            `<button class="picker-row" data-doc="${d.id}"><span>${U.esc(d.title || "제목 없음")}</span><em>${U.koDate(d.updated_at)}</em></button>`).join("")}</div>`;
        }).join("") || `<p class="empty-hint">문서가 없습니다. ‘내 기기 파일’에서 파일을 불러와 새 문서로 만들 수 있습니다.</p>`;
      dbPane.querySelectorAll("[data-doc]").forEach((b) => b.addEventListener("click", () => { U.closeModal(); openDoc(b.dataset.doc); }));
      const sq = dbPane.querySelector("#dbPickSearch");
      sq.addEventListener("input", () => {
        const q = sq.value.trim().toLowerCase();
        dbPane.querySelectorAll(".picker-cat").forEach((box) => {
          let any = false;
          box.querySelectorAll(".picker-row").forEach((r) => {
            const hit = !q || r.textContent.toLowerCase().includes(q);
            r.style.display = hit ? "" : "none";
            if (hit) any = true;
          });
          box.style.display = any ? "" : "none";
        });
      });
    };
    buildDb();

    const localPane = wrap.querySelector("#paneLocal");
    const catOpts = CATS.map((c) => `<option value="${c.id}"${(opts.category || S.categoryId) === c.id ? " selected" : ""}>${c.id}. ${U.esc(c.name)}</option>`).join("");
    const canInsertCurrent = () => !!S.doc && canEditCurrent();
    localPane.innerHTML = `
      <div class="dropzone" id="dropZone" tabindex="0">
        <div class="dz-ico"><svg class="ic"><use href="#i-upload"/></svg></div>
        <b>파일을 여기로 끌어다 놓으세요</b>
        <span>또는 눌러서 내 기기에서 선택 (한글·워드·텍스트·PDF)</span>
      </div>
      <div class="format-list">
        <span class="format-chip"><b>.hwpx</b> 한글</span>
        <span class="format-chip"><b>.docx</b> 워드</span>
        <span class="format-chip"><b>.txt</b> 텍스트</span>
        <span class="format-chip"><b>.md</b> 마크다운</span>
        <span class="format-chip"><b>.html</b> 웹문서</span>
        <span class="format-chip"><b>.csv</b> 표</span>
        <span class="format-chip"><b>.pdf</b> PDF(글자 추출)</span>
      </div>
      <div class="import-options">
        <label class="import-radio"><input type="radio" name="impMode" value="new" checked><span style="color:var(--text);font-weight:700">새 문서로 열기<span>불러온 내용을 새 문서로 저장하고 A4 편집기에서 바로 편집합니다.</span></span></label>
        <label class="import-radio"><input type="radio" name="impMode" value="current" ${canInsertCurrent() ? "" : "disabled"}><span style="color:var(--text);font-weight:700">지금 문서에 넣기<span>${canInsertCurrent() ? "현재 문서 본문 끝에 내용을 붙입니다." : "편집 중인 문서가 있어야 사용할 수 있습니다."}</span></span></label>
      </div>
      <label class="form-label">분류</label>
      <select class="input" id="impCat">${catOpts}</select>
      <label class="form-label">하위 폴더</label>
      <select class="input" id="impFolder"><option value="">(폴더 없음)</option></select>
      <label class="form-label">문서 제목</label>
      <input class="input" id="impTitle" placeholder="파일을 고르면 파일 이름으로 채워집니다">
      <label class="switch inline" style="margin-top:6px"><input type="checkbox" id="impAttach"><span>원본 파일을 첨부파일로도 보관</span></label>
      <div id="impStatus"></div>`;

    const fillFolders = () => {
      const cid = Number(localPane.querySelector("#impCat").value);
      localPane.querySelector("#impFolder").innerHTML = `<option value="">(폴더 없음)</option>` +
        folderOptionsHTML(cid, { includeRoot: false, selected: localPane.querySelector("#impFolder").value || "" });
    };
    fillFolders();
    localPane.querySelector("#impCat").addEventListener("change", fillFolders);

    let pickedFile = null;
    let parsed = null;

    const statusBox = () => localPane.querySelector("#impStatus");
    const choose = () => {
      const input = $("#docFileInput");
      input.value = "";
      input.onchange = () => { if (input.files && input.files[0]) handleFile(input.files[0]); };
      input.click();
    };

    const handleFile = async (file) => {
      pickedFile = file; parsed = null;
      statusBox().innerHTML = `<div class="import-spinner"><i></i><span>‘${U.esc(file.name)}’ 파일을 불러오는 중…</span></div>`;
      if (!$("#impTitle").value.trim()) $("#impTitle").value = file.name.replace(/\.[^.]+$/, "");
      try {
        const res = await window.Importer.parse(file);
        parsed = res;
        statusBox().innerHTML = `
          <div class="import-result">
            <b>${U.esc(file.name)}</b> · ${U.bytes(file.size)} · ${res.chars.toLocaleString()}자 변환 완료<br>
            문단·표를 편집 가능한 서식으로 옮겼습니다. 아래 <b>불러오기</b>를 누르면 편집기가 열립니다.
            ${res.note ? `<br>${U.esc(res.note)}` : ""}
            ${res.preview ? `<div class="import-preview">${U.esc(res.preview)}…</div>` : ""}
          </div>`;
      } catch (err) {
        console.warn(err);
        const isAttachCase = err.code === "PDF_NO_TEXT";
        statusBox().innerHTML = `<div class="import-error"><b>${isAttachCase ? "텍스트를 추출할 수 없는 PDF입니다." : "불러오지 못했습니다."}</b><br>${U.esc(err.message || "")}
          ${isAttachCase && S.doc && store.isStaff() ? `<div style="margin-top:8px"><button class="btn sm" id="attPdfNow">현재 문서 첨부로 연결</button></div>` : ""}
        </div>`;
        const attBtn = statusBox().querySelector("#attPdfNow");
        if (attBtn) attBtn.addEventListener("click", async () => {
          try {
            await store.addAttachment(S.doc.id, file);
            await updateAttachCount();
            U.toast("현재 문서에 첨부로 연결했습니다.");
            U.closeModal();
          } catch (e) { U.toast("첨부 실패: " + e.message, "error"); }
        });
      }
    };

    const dz = localPane.querySelector("#dropZone");
    dz.addEventListener("click", choose);
    dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
    ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
    ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
    dz.addEventListener("drop", (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });

    wrap.querySelectorAll("[data-itab]").forEach((t) => t.addEventListener("click", () => {
      wrap.querySelectorAll("[data-itab]").forEach((x) => x.classList.toggle("active", x === t));
      wrap.querySelector("#paneDb").hidden = t.dataset.itab !== "db";
      wrap.querySelector("#paneLocal").hidden = t.dataset.itab !== "local";
    }));

    U.modal({
      title: "문서 열기 · 파일 불러오기",
      wide: true,
      body: wrap,
      buttons: [
        { label: "닫기", value: null },
        { label: "불러오기", primary: true, value: "import", keepOpen: true, onClick: async () => {
          if (wrap.querySelector("#paneLocal").hidden) return false;
          if (!pickedFile || !parsed) { U.toast("먼저 파일을 선택해 주세요."); return false; }
          const mode = wrap.querySelector('input[name="impMode"]:checked').value;
          const catId = Number(localPane.querySelector("#impCat").value);
          const folderId = localPane.querySelector("#impFolder").value || null;
          const title = localPane.querySelector("#impTitle").value.trim() || pickedFile.name.replace(/\.[^.]+$/, "");
          const attach = localPane.querySelector("#impAttach").checked;
          try {
            await applyImport(pickedFile, parsed, { mode, catId, folderId, title, attach });
            U.closeModal();
          } catch (e) { U.toast("불러오기 실패: " + e.message, "error"); }
          return false;
        } }
      ],
      onMount: () => {
        if (opts.tab === "local") setTimeout(() => localPane.querySelector("#dropZone").focus(), 80);
      }
    });
  };

  const applyImport = async (file, parsed, { mode, catId, folderId, title, attach }) => {
    if (mode === "current") {
      if (!S.doc) { U.toast("먼저 문서를 열어 주세요."); return; }
      if (!canEditCurrent()) { U.toast("이 문서를 편집할 권한이 없습니다."); return; }
      Editor.insertHTML(parsed.html + "<p><br></p>");
      await saveDoc(true);
      if (attach) { try { await store.addAttachment(S.doc.id, file); await updateAttachCount(); } catch (e) { console.warn(e); } }
      U.toast("현재 문서에 불러온 내용을 넣었습니다.");
      return;
    }
    if (!store.isActive() || !store.isStaff()) {
      U.toast("파일을 새 문서로 불러오려면 승인된 임원으로 로그인해 주세요.");
      openAuthModal();
      return;
    }
    const docType = "불러온 문서 (." + (window.Importer.extOf(file.name) || "file") + ")";
    const d = await store.newDoc({ category: catId, folderId, title, docType, meta: { page: {}, info: {} } });
    await store.saveDoc(d.id, { body_html: parsed.html, body_text: U.htmlToText(parsed.html) });
    if (attach) {
      try { await store.addAttachment(d.id, file); } catch (e) { console.warn(e); }
    }
    await store.loadDocIndex();
    S.categoryId = Number(catId);
    S.folderId = folderId;
    renderTree();
    await openDoc(d.id);
    U.toast(`‘${title}’ 문서로 불러왔습니다. 내용을 바로 수정할 수 있습니다.`);
  };

  /* =====================================================================
     파일 끌어다 놓기 (문서 목록·폴더·A4 편집기 어디에든)
     ===================================================================== */
  const DROP_EXTS = ["hwpx", "hwp", "docx", "txt", "md", "markdown", "html", "htm", "csv", "pdf"];
  const isImageFile = (f) => /^image\//i.test(f.type || "") || /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif)$/i.test(f.name || "");
  const isDroppable = (f) => isImageFile(f) || DROP_EXTS.includes(String(window.Importer.extOf(f.name) || ""));
  const isFileDrag = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf("Files") >= 0);

  const showDropHint = (on, text) => {
    const el = $("#dropHint");
    if (el) el.hidden = !on;
    document.body.classList.toggle("dragover-file", !!on);
    const t = $("#dropHintText");
    if (t && text) t.textContent = text;
  };

  const dropZoneOf = (el) => {
    if (!el || !el.closest) return "";
    if (el.closest("#docBody, #a4page, #editorStage, #viewDoc")) return "editor";
    if (el.closest("#explorer, #sidenav, #viewHub, #categoryTree, #menuScroll")) return "folder";
    return "";
  };

  const dropHintTextFor = (zone) => zone === "editor"
    ? "지금 열린 문서 본문에 넣습니다"
    : (zone === "folder" ? "현재 폴더에 새 문서로 불러옵니다" : "새 문서로 불러옵니다");

  const dropAsNewDoc = async (file) => {
    if (!store.isActive() || !store.isStaff()) {
      U.toast("파일을 문서로 불러오려면 승인된 임원으로 로그인해 주세요.");
      openAuthModal();
      return;
    }
    const catId = S.categoryId || 1;
    const folderId = S.folderId || null;
    const parsed = await window.Importer.parse(file);
    const title = file.name.replace(/\.[^.]+$/, "");
    const d = await store.newDoc({
      category: catId, folderId, title,
      docType: "불러온 문서 (." + (window.Importer.extOf(file.name) || "file") + ")",
      meta: { page: {}, info: {} }
    });
    await store.saveDoc(d.id, { body_html: parsed.html, body_text: U.htmlToText(parsed.html) });
    await store.loadDocIndex();
    renderTree();
    await openDoc(d.id);
    U.toast(`‘${title}’ 문서로 불러왔습니다. 내용을 바로 고칠 수 있습니다.`);
  };

  const dropImage = async (file, zone) => {
    if (!store.isActive() || !store.isStaff()) {
      U.toast("이미지를 넣으려면 승인된 임원으로 로그인해 주세요.");
      openAuthModal();
      return;
    }
    const title = file.name.replace(/\.[^.]+$/, "");
    if (zone === "editor" && S.doc && canEditCurrent()) {
      const up = await store.uploadFile(file, "attachments");
      Editor.insertHTML(`<p style="text-align:center"><img src="${U.attr(up.url)}" alt="${U.attr(file.name)}" style="max-width:100%"></p>`);
      await saveDoc(true);
      U.toast("이미지를 문서에 넣었습니다.");
      return;
    }
    const catId = S.categoryId || 1;
    const folderId = S.folderId || null;
    const d = await store.newDoc({ category: catId, folderId, title, docType: "이미지", meta: { page: {}, info: {} } });
    const up = await store.uploadFile(file, "attachments");
    await store.saveDoc(d.id, {
      body_html: `<p style="text-align:center"><img src="${U.attr(up.url)}" alt="${U.attr(file.name)}" style="max-width:100%"></p>`,
      body_text: title
    });
    await store.loadDocIndex();
    renderTree();
    await openDoc(d.id);
    U.toast(`‘${title}’ 문서로 이미지를 불러왔습니다.`);
  };

  const handleDroppedFiles = async (files, zone) => {
    const usable = files.filter(isDroppable);
    if (!usable.length) {
      U.toast("지원하는 파일이 아닙니다. 한글·워드·텍스트·PDF·이미지를 놓아 주세요.", "error");
      return;
    }
    if (usable.length < files.length) U.toast(`${files.length - usable.length}개 파일은 지원하지 않는 형식이라 건너뜁니다.`);
    for (const file of usable) {
      try {
        if (isImageFile(file)) {
          await dropImage(file, zone);
        } else if (zone === "editor" && S.doc && canEditCurrent()) {
          U.toast(`‘${file.name}’ 불러오는 중…`);
          const parsed = await window.Importer.parse(file);
          Editor.insertHTML(parsed.html + "<p><br></p>");
          await saveDoc(true);
          U.toast(`‘${file.name}’ 내용을 지금 문서에 넣었습니다.`);
        } else {
          U.toast(`‘${file.name}’ 불러오는 중…`);
          await dropAsNewDoc(file);
        }
      } catch (err) {
        console.warn(err);
        U.toast(`‘${file.name}’을(를) 불러오지 못했습니다: ${err.message || ""}`, "error");
      }
    }
  };

  const bindFileDrop = () => {
    let depth = 0;
    const onDragIn = (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) { try { e.dataTransfer.dropEffect = "copy"; } catch (err) { /* 무시 */ } }
      if (e.type === "dragenter") depth++;
      showDropHint(true, dropHintTextFor(dropZoneOf(e.target) || (S.doc && canEditCurrent() ? "editor" : "folder")));
    };
    window.addEventListener("dragenter", onDragIn);
    window.addEventListener("dragover", onDragIn);
    window.addEventListener("dragleave", (e) => {
      if (!isFileDrag(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) showDropHint(false);
    });
    window.addEventListener("dragend", () => { depth = 0; showDropHint(false); });
    window.addEventListener("drop", async (e) => {
      if (!isFileDrag(e)) return;
      depth = 0;
      showDropHint(false);
      if (e.defaultPrevented) return; /* 불러오기 창의 드롭 영역이 이미 처리함 */
      e.preventDefault();
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) { U.toast("폴더는 놓을 수 없습니다. 파일을 끌어다 놓아 주세요."); return; }
      const zone = dropZoneOf(e.target) || (S.doc && canEditCurrent() ? "editor" : "folder");
      await handleDroppedFiles(files, zone);
    });
  };

  /* =====================================================================
     백업 · 휴지통 · 이동 · 복제
     ===================================================================== */
  const exportBackup = async () => {
    if (!store.isActive()) { U.toast("백업은 로그인 후 사용할 수 있습니다."); return; }
    U.toast("백업 파일을 만드는 중…");
    try {
      const docs = await store.sb.from("hub_documents").select("*").is("deleted_at", null);
      if (docs.error) throw docs.error;
      const payload = {
        app: "성애원 아동자치회 통합 문서관리 시스템", version: 1,
        exportedAt: new Date().toISOString(),
        exportedBy: (store.profile && store.profile.display_name) || "",
        categories: CATS.map((c) => ({ id: c.id, name: c.name })),
        folders: store.folders, documents: docs.data
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `성애원_문서백업_${U.today()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      U.toast(`문서 ${docs.data.length}건을 백업했습니다.`);
    } catch (e) { U.toast("백업 실패: " + e.message, "error"); }
  };

  const exportBundle = async (cats, label) => {
    if (!store.isActive()) { U.toast("내려받기는 로그인 후 사용할 수 있습니다."); return; }
    try {
      const docs = await store.sb.from("hub_documents").select("*").in("category", cats).is("deleted_at", null);
      if (docs.error) throw docs.error;
      const payload = { app: "성애원 아동자치회 통합 문서관리 시스템", bundle: label, exportedAt: new Date().toISOString(), documents: docs.data };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `성애원_${label}_${U.today()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      U.toast(`${label} 문서 ${docs.data.length}건을 내려받았습니다.`);
    } catch (e) { U.toast("내려받기 실패: " + e.message, "error"); }
  };

  const openBackup = () => {
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <p class="hint">전체 문서·폴더·장부를 JSON 한 파일로 내려받거나, 백업 파일로 복구할 수 있습니다.</p>
      <div class="row gap">
        <button class="btn primary" id="bkExport"><svg class="ic"><use href="#i-download"/></svg>전체 백업 내려받기</button>
        <button class="btn" id="bkImport"><svg class="ic"><use href="#i-upload"/></svg>백업 파일로 복구</button>
      </div>`;
    U.modal({
      title: "정기 백업 · 복구",
      body,
      buttons: [{ label: "닫기", value: "close" }],
      onMount: (b) => {
        b.querySelector("#bkExport").addEventListener("click", exportBackup);
        b.querySelector("#bkImport").addEventListener("click", () => {
          const input = $("#backupInput");
          input.value = "";
          input.onchange = async () => {
            const f = input.files && input.files[0];
            if (!f) return;
            if (!(await U.confirm("백업 파일의 문서를 새 문서로 복구합니다. 계속할까요?", "복구"))) return;
            try {
              const data = JSON.parse(await f.text());
              let n = 0;
              for (const d of data.documents || []) {
                const { error } = await store.sb.from("hub_documents").insert({
                  category: d.category, title: d.title, doc_type: d.doc_type,
                  body_html: d.body_html, body_text: d.body_text, meta: d.meta || {}, is_public: false
                }).select().single();
                if (!error) n++;
              }
              await store.loadDocIndex();
              renderTree(); renderRecent(); renderCurrentView();
              U.toast(`${n}건을 복구했습니다.`);
            } catch (e) { U.toast("복구 실패: " + e.message, "error"); }
          };
          input.click();
        });
      }
    });
  };

  const openTrash = async () => {
    let rows = [];
    try { rows = await store.loadTrash(); } catch (e) { U.toast(e.message, "error"); return; }
    const wrap = U.el("div", {});
    wrap.innerHTML = rows.length ? rows.map((d) => `
      <div class="trash-row">
        <div><b>${U.esc(d.title)}</b><em>${cat(d.category).short} · 삭제 ${U.koDate(d.deleted_at)}</em></div>
        <div class="row gap">
          <button class="btn sm" data-restore="${d.id}">복원</button>
          ${store.isSuper() ? `<button class="btn sm danger" data-purge="${d.id}">완전 삭제</button>` : ""}
        </div>
      </div>`).join("") : `<p class="empty-hint">휴지통이 비어 있습니다.</p>`;
    wrap.querySelectorAll("[data-restore]").forEach((b) => b.addEventListener("click", async () => {
      try {
        await store.restoreDoc(b.dataset.restore);
        await store.loadDocIndex();
        renderTree(); renderRecent(); renderCurrentView();
        U.toast("복원했습니다.");
        openTrash();
      } catch (e) { U.toast(e.message, "error"); }
    }));
    wrap.querySelectorAll("[data-purge]").forEach((b) => b.addEventListener("click", async () => {
      if (!(await U.confirm("완전히 삭제하면 되돌릴 수 없습니다. 삭제할까요?", "완전 삭제"))) return;
      try {
        await store.hardDelete(b.dataset.purge);
        await store.loadDocIndex();
        renderTree(); renderRecent(); renderCurrentView();
        U.toast("완전 삭제했습니다.");
        openTrash();
      } catch (e) { U.toast(e.message, "error"); }
    }));
    U.modal({ title: "휴지통", body: wrap, buttons: [{ label: "닫기", value: "close" }] });
  };

  const moveDoc = async () => {
    const d = S.doc;
    if (!d || !store.isStaff()) return;
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">분류</label>
      <select class="input" id="mvCat">${CATS.map((c) => `<option value="${c.id}"${c.id === d.category ? " selected" : ""}>${c.id}. ${U.esc(c.name)}</option>`).join("")}</select>
      <label class="form-label">폴더</label>
      <select class="input" id="mvFolder"><option value="">(폴더 없음)</option></select>`;
    const fill = (cid) => {
      body.querySelector("#mvFolder").innerHTML = `<option value="">(폴더 없음)</option>` +
        folderOptionsHTML(cid, { includeRoot: false, selected: d.folder_id || "" });
    };
    fill(d.category);
    body.querySelector("#mvCat").addEventListener("change", (e) => fill(Number(e.target.value)));
    U.modal({
      title: "문서 이동", body,
      buttons: [
        { label: "취소", value: null },
        { label: "이동", primary: true, value: "ok", onClick: async () => {
          const category = Number(body.querySelector("#mvCat").value);
          const folder_id = body.querySelector("#mvFolder").value || null;
          if (!store.canWriteCategory(category)) { U.toast("그 분류에 쓸 권한이 없습니다."); return false; }
          try {
            const saved = await store.saveDoc(d.id, { category, folder_id });
            S.doc = Object.assign(d, saved);
            S.categoryId = category; S.folderId = folder_id;
            await store.loadDocIndex();
            renderTree(); renderRecent(); renderDocMeta();
            U.toast("문서를 옮겼습니다.");
          } catch (e) { U.toast("이동 실패: " + e.message, "error"); }
        } }
      ]
    });
  };

  const duplicateDoc = async (doc, opts = {}) => {
    const d = doc || S.doc;
    if (!d) return null;
    try {
      let body = d.body_html;
      let title = `${d.title} (복사)`;
      const meta = JSON.parse(JSON.stringify(d.meta || {}));
      if (opts.publish) {
        body = maskHTML(body);
        title = `[게시용] ${d.title.replace(/^\[게시용\]\s*/, "")}`;
        meta.publishedFrom = d.id;
      }
      const created = await store.newDoc({
        category: opts.publish ? 2 : d.category,
        folderId: opts.publish ? null : d.folder_id,
        title,
        docType: opts.publish ? "게시용" : d.doc_type,
        meta
      });
      await store.saveDoc(created.id, { body_html: body, body_text: U.htmlToText(body), is_public: !!opts.publish });
      await store.loadDocIndex();
      renderTree(); renderRecent();
      return created;
    } catch (e) { U.toast("복제 실패: " + e.message, "error"); return null; }
  };

  const maskHTML = (html) => {
    const div = document.createElement("div");
    div.innerHTML = html;
    const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((n) => { n.nodeValue = U.maskPersonal(n.nodeValue); });
    return div.innerHTML;
  };

  const publishCopy = async () => {
    const d = S.doc;
    if (!d) return;
    if (!(await U.confirm("이 문서를 개인정보를 가린 ‘게시용’ 문서로 복제할까요?\n복제본은 2번 분류(게시용 회의록)에 공개 문서로 만들어집니다.", "게시용 복제"))) return;
    const created = await duplicateDoc(d, { publish: true });
    if (created) { await openDoc(created.id); U.toast("게시용 문서를 만들었습니다. 개인정보 표시를 확인해 주세요."); }
  };

  const defaultRevision = () => ({ type: "개정안", amendedOn: U.today(), effectiveOn: "", history: [] });

  const editRevision = async () => {
    const d = S.doc;
    if (!d) return;
    const rev = (d.meta && d.meta.revision) || defaultRevision();
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">구분</label>
      <select class="input" id="rvType">
        <option${rev.type === "개정안" ? " selected" : ""}>개정안</option>
        <option${rev.type === "최종 시행본" ? " selected" : ""}>최종 시행본</option>
        <option${rev.type === "제정" ? " selected" : ""}>제정</option>
      </select>
      <label class="form-label">개정일</label><input class="input" type="date" id="rvAmend" value="${U.attr(rev.amendedOn || "")}">
      <label class="form-label">시행일</label><input class="input" type="date" id="rvEffect" value="${U.attr(rev.effectiveOn || "")}">
      <label class="form-label">변경 이력 (한 줄에 하나)</label>
      <textarea class="input" id="rvHistory" rows="4">${U.esc((rev.history || []).map((h) => `${h.date || ""} ${h.note || ""}`.trim()).join("\n"))}</textarea>`;
    U.modal({
      title: "개정 정보", body,
      buttons: [
        { label: "취소", value: null },
        { label: "저장", primary: true, value: "ok", onClick: async () => {
          const history = body.querySelector("#rvHistory").value.split("\n").map((l) => l.trim()).filter(Boolean)
            .map((l) => ({ date: (l.match(/^\d{4}[-.]\s?\d{1,2}[-.]\s?\d{1,2}/) || [""])[0], note: l.replace(/^\d{4}[-.]\s?\d{1,2}[-.]\s?\d{1,2}\s?/, "") }));
          const next = { type: body.querySelector("#rvType").value, amendedOn: body.querySelector("#rvAmend").value, effectiveOn: body.querySelector("#rvEffect").value, history };
          d.meta = Object.assign({}, d.meta || {}, { revision: next });
          await saveDoc(true);
          U.toast("개정 정보를 저장했습니다.");
        } }
      ]
    });
  };

  /* =====================================================================
     AI 도우미
     ===================================================================== */
  const openAi = (kind) => {
    $("#aiDrawer").classList.add("show");
    $("#aiDrawer").setAttribute("aria-hidden", "false");
    $("#aiBackdrop").hidden = false;
    renderAiFields();
    if (kind) runAi(kind);
  };
  const closeAi = () => {
    $("#aiDrawer").classList.remove("show");
    $("#aiDrawer").setAttribute("aria-hidden", "true");
    $("#aiBackdrop").hidden = true;
  }

  const renderAiTools = () => {
    $("#aiTools").innerHTML = AI.KINDS.map((k) => `
      <button class="ai-tool" data-kind="${k.key}">
        <span class="ai-tool-ico">${k.icon}</span>
        <span class="ai-tool-text"><b>${k.label}</b><em>${k.desc}</em></span>
      </button>`).join("");
    $$("#aiTools .ai-tool").forEach((b) => b.addEventListener("click", () => runAi(b.dataset.kind)));
  };

  const renderAiFields = () => {
    const box = $("#aiFieldsBody");
    if (!box) return;
    box.innerHTML = AI.FIELDS.map((f) => {
      const val = (App.aiFields && App.aiFields[f.key]) || "";
      if (f.type === "textarea") {
        return `<label class="ai-field full"><span>${f.label}</span><textarea rows="2" data-ai-field="${f.key}" placeholder="${U.attr(f.placeholder || "")}">${U.esc(val)}</textarea></label>`;
      }
      return `<label class="ai-field"><span>${f.label}</span><input type="text" data-ai-field="${f.key}" value="${U.attr(val)}" placeholder="${U.attr(f.placeholder || "")}"></label>`;
    }).join("");
    $$("[data-ai-field]", box).forEach((inp) => inp.addEventListener("input", () => {
      App.aiFields = App.aiFields || {};
      App.aiFields[inp.dataset.aiField] = inp.value;
      localStorage.setItem("hub.aiFields", JSON.stringify(App.aiFields));
    }));
    toggleAiFields(true);
  };

  const toggleAiFields = (open) => {
    const body = $("#aiFieldsBody");
    const btn = $("#btnAiFieldsToggle");
    if (!body || !btn) return;
    body.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    const c = btn.querySelector(".caret");
    if (c) c.textContent = open ? "▾" : "▸";
  };

  const loadAiFieldsFromDoc = () => {
    const d = S.doc;
    const saved = JSON.parse(localStorage.getItem("hub.aiFields") || "{}");
    const info = (d && d.meta && d.meta.info) || {};
    App.aiFields = Object.assign({}, saved, info);
    if (d) {
      App.aiFields.title = info.title || d.title || "";
      if (!App.aiFields.date) App.aiFields.date = U.today();
    }
    renderAiFields();
  };

  const collectAiFields = () => {
    const out = {};
    $$("[data-ai-field]").forEach((inp) => { out[inp.dataset.aiField] = inp.value; });
    return out;
  };

  const setAiStatus = (text, cls) => {
    const el = $("#aiStatus");
    if (el) { el.textContent = text; el.className = "pill " + (cls || "muted"); }
  };

  const buildAiCtx = () => {
    const f = collectAiFields();
    const d = S.doc;
    return {
      ...f,
      title: f.title || (d && d.title) || $("#docTitle").value,
      category: d ? cat(d.category) : cat(S.categoryId),
      categoryId: d ? d.category : S.categoryId,
      docType: d ? d.doc_type : "",
      author: (store.profile && store.profile.display_name) || "자치회 서기",
      instruction: $("#aiInstruction").value.trim(),
      text: d ? Editor.getHTML() : "",
      doc: d
    };
  };

  const renderAiResult = (kind, result) => {
    const out = $("#aiOutput");
    if (kind === "spell") { renderSpellResult(result); return; }
    if (!result.html) {
      out.innerHTML = `<div class="ai-empty">${U.esc(result.note || "결과가 없습니다.")}</div>`;
      $("#aiResultActions").hidden = true;
      setAiStatus("결과 없음", "muted");
      return;
    }
    S.aiKind = kind;
    S.aiResult = result;
    out.innerHTML = `<div class="ai-doc">${result.html}</div>`;
    $("#aiResultActions").hidden = false;
    setAiStatus(result.note || "완료", "ok");
    $$("[data-ai-apply]").forEach((b) => { b.hidden = false; });
  };

  const renderSpellResult = (issues) => {
    const out = $("#aiOutput");
    S.aiKind = "spell";
    if (!issues.length) {
      out.innerHTML = `<div class="ai-empty ok">맞춤법·띄어쓰기 오류를 찾지 못했습니다. 👍</div>`;
      $("#aiResultActions").hidden = true;
      setAiStatus("이상 없음", "ok");
      return;
    }
    out.innerHTML = `
      <div class="spell-head">오류 <b>${issues.length}</b>건 · 항목을 누르면 바로 교정됩니다.</div>
      <div class="spell-list">
        ${issues.map((it, i) => `
          <button class="spell-item" data-fix="${i}">
            <span class="spell-bad">${U.esc(it.match)}</span>
            <span class="spell-arrow">→</span>
            <span class="spell-good">${U.esc(it.suggestion)}</span>
            <em>${U.esc(it.why)}</em>
            <span class="spell-ctx">…${U.esc(it.context)}…</span>
          </button>`).join("")}
      </div>`;
    S.spellIssues = issues;
    $("#aiResultActions").hidden = false;
    $$("[data-ai-apply]").forEach((b) => { b.hidden = b.dataset.aiApply !== "copy"; });
    setAiStatus(`오류 ${issues.length}건`, "warn");
    $$(".spell-item").forEach((b) => b.addEventListener("click", () => applySpellFix(Number(b.dataset.fix), b)));
  };

  const applySpellFix = (index, btn) => {
    const it = (S.spellIssues || [])[index];
    if (!it) return;
    if (!canEditCurrent()) { U.toast("편집 권한이 없습니다."); return; }
    const walker = document.createTreeWalker(Editor.body(), NodeFilter.SHOW_TEXT);
    let node, done = false;
    while ((node = walker.nextNode()) && !done) {
      if (node.nodeValue.includes(it.match)) {
        node.nodeValue = node.nodeValue.replace(it.match, it.suggestion);
        done = true;
      }
    }
    if (done) {
      Editor.dirty = true;
      Editor.emitChange();
      btn.classList.add("fixed");
      btn.disabled = true;
      U.toast("교정했습니다.");
    } else {
      U.toast("본문에서 해당 부분을 찾지 못했습니다.");
    }
  };

  const runAi = async (kind) => {
    const ctx = buildAiCtx();
    let k = kind;
    if (!k) {
      const instr = $("#aiInstruction").value.trim();
      if (!instr) { U.toast("기능을 선택하거나 지시 사항을 적어 주세요."); return; }
      k = AI.routeByInstruction(instr);
    }
    setAiStatus("작성 중…", "busy");
    const out = $("#aiOutput");
    out.innerHTML = `<div class="ai-loading"><span></span>문서를 만들고 있습니다…</div>`;
    await U.sleep(180);
    if (AI.isRemoteOn() && !["spell"].includes(k)) {
      try {
        const promptMap = {
          draft: "선택한 분류에 맞는 문서 초안을 작성해 주세요.",
          refine: "아래 본문의 문장을 공문서 문체로 다듬어 주세요.",
          minutes: "아래 메모를 회의록으로 정리해 주세요.",
          agenda: "아래 내용을 안건별 결과 표로 정리해 주세요.",
          notice: "아래 내용으로 게시용 공지문을 작성해 주세요.",
          plan: "아래 정보로 프로그램 계획서를 작성해 주세요.",
          report: "아래 정보로 결과 보고서를 작성해 주세요.",
          summary: "아래 문서를 요약해 주세요."
        };
        const html = await AI.callRemote((promptMap[k] || "문서를 작성해 주세요.") + "\n" + ctx.instruction, JSON.stringify(ctx).slice(0, 6000));
        if (html) { renderAiResult(k, { html, note: "외부 AI 모델로 작성했습니다." }); return; }
      } catch (e) {
        console.warn(e);
        U.toast("외부 AI 연결 실패 — 내장 엔진으로 대신 작성합니다.", "warn");
      }
    }
    try {
      if (k === "spell") { renderSpellResult(AI.spellcheck(Editor.getHTML())); return; }
      renderAiResult(k, AI.route(k, ctx));
    } catch (e) {
      console.error(e);
      out.innerHTML = `<div class="ai-empty error">작성 중 오류가 발생했습니다: ${U.esc(e.message)}</div>`;
      setAiStatus("오류", "error");
    }
  };

  const applyAiResult = async (mode) => {
    const result = S.aiResult;
    if (!result || !result.html) return;
    if (!canEditCurrent()) { U.toast("편집 권한이 없습니다. 로그인 후 임원 계정으로 사용해 주세요."); return; }
    if (mode === "insert") {
      Editor.insertHTML(result.html);
      U.toast("커서 위치에 넣었습니다.");
      setMobileTab("doc");
    } else if (mode === "replace") {
      if (!(await U.confirm("본문 전체를 AI 결과로 바꿀까요?", "교체"))) return;
      Editor.setHTML(result.html);
      U.toast("본문을 교체했습니다.");
    } else if (mode === "newdoc") {
      if (!store.isStaff()) { U.toast("문서 작성 권한이 없습니다."); return; }
      try {
        const sf = collectAiFields();
        const created = await store.newDoc({
          category: S.categoryId, folderId: S.folderId,
          title: sf.title || "AI 작성 문서 " + U.today(),
          docType: (S.doc && S.doc.doc_type) || "",
          meta: { page: Editor.page, info: sf }
        });
        await store.saveDoc(created.id, { body_html: result.html, body_text: U.htmlToText(result.html) });
        await store.loadDocIndex();
        renderTree(); renderRecent();
        await openDoc(created.id);
        U.toast("새 문서로 저장했습니다.");
      } catch (e) { U.toast("저장 실패: " + e.message, "error"); }
    }
    saveDoc(true);
  };

  /* =====================================================================
     검색
     ===================================================================== */
  const doSearch = U.debounce(async () => {
    const q = $("#globalSearch").value.trim();
    $("#btnSearchClear").hidden = !q;
    if (!q) {
      $("#searchPanel").hidden = true;
      $("#menuScroll").hidden = false;
      return;
    }
    let rows = [];
    try { rows = await store.searchDocs(q); } catch (e) { U.toast("검색 실패: " + e.message, "error"); }
    const panel = $("#searchPanel");
    panel.hidden = false;
    $("#menuScroll").hidden = true;
    panel.innerHTML = `
      <div class="search-head">‘${U.esc(q)}’ 검색 결과 <b>${rows.length}</b>건</div>
      ${rows.length ? rows.map((d) => `
        <button class="search-row" data-doc="${d.id}">
          <span class="search-row-title">${U.esc(d.title)}</span>
          <span class="search-row-meta">${cat(d.category).short} · ${U.esc(d.author_name || "")} · ${U.koDate(d.updated_at)}</span>
          <span class="search-row-snip">${U.esc(snippet(d.body_text, q))}</span>
        </button>`).join("") : `<p class="empty-hint">일치하는 문서가 없습니다.</p>`}`;
    panel.querySelectorAll("[data-doc]").forEach((b) => b.addEventListener("click", () => {
      $("#searchPanel").hidden = true;
      $("#menuScroll").hidden = false;
      openDoc(b.dataset.doc);
    }));
  }, 320);

  const snippet = (text, q) => {
    if (!text) return "";
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return text.slice(0, 70);
    return text.slice(Math.max(0, i - 30), i + 50).replace(/\n/g, " ");
  };

  /* =====================================================================
     인증 · 설정
     ===================================================================== */
  const openAuthModal = () => {
    const body = U.el("div", { class: "auth-modal" });
    body.innerHTML = `
      <div class="auth-tabs">
        <button class="active" data-auth-tab="login">로그인</button>
        <button data-auth-tab="signup">회원가입</button>
        <button data-auth-tab="invite">초대 코드</button>
      </div>
      <div class="auth-pane" id="paneLogin">
        <label class="form-label">이메일</label><input class="input" id="loginEmail" type="email" autocomplete="username" placeholder="name@example.com">
        <label class="form-label">비밀번호</label><input class="input" id="loginPw" type="password" autocomplete="current-password">
        <button class="btn primary block" id="btnDoLogin">로그인</button>
        <p class="hint">성애원 아동자치회 구성원만 사용할 수 있습니다. 계정은 관리자가 발급하거나 가입 후 승인받습니다.</p>
      </div>
      <div class="auth-pane" id="paneSignup" hidden>
        <label class="form-label">이름</label><input class="input" id="suName" placeholder="예) 이규민">
        <label class="form-label">이메일</label><input class="input" id="suEmail" type="email" autocomplete="username">
        <label class="form-label">비밀번호 (6자 이상)</label><input class="input" id="suPw" type="password" autocomplete="new-password">
        <label class="form-label">초대 코드 (있으면)</label><input class="input" id="suInvite" placeholder="SG-XXXX">
        <button class="btn primary block" id="btnDoSignup">가입하기</button>
        <p class="hint">가입 후에는 관리자 승인 전까지 읽기만 가능합니다. 초대 코드가 있으면 즉시 사용할 수 있습니다.</p>
      </div>
      <div class="auth-pane" id="paneInvite" hidden>
        <label class="form-label">초대 코드</label><input class="input" id="invCode" placeholder="SG-XXXX">
        <button class="btn primary block" id="btnDoInvite">코드 등록</button>
        <p class="hint">로그인한 상태에서 관리자가 발급한 초대 코드를 등록하면 역할이 부여됩니다.</p>
      </div>`;
    U.modal({
      title: "로그인 · 회원가입", body,
      buttons: [{ label: "닫기", value: "close" }],
      onMount: (b) => {
        b.querySelectorAll("[data-auth-tab]").forEach((t) => t.addEventListener("click", () => {
          b.querySelectorAll("[data-auth-tab]").forEach((x) => x.classList.toggle("active", x === t));
          b.querySelector("#paneLogin").hidden = t.dataset.authTab !== "login";
          b.querySelector("#paneSignup").hidden = t.dataset.authTab !== "signup";
          b.querySelector("#paneInvite").hidden = t.dataset.authTab !== "invite";
        }));
        const finish = async () => { U.closeModal(); renderAuthState(); await refreshData(); };
        b.querySelector("#btnDoLogin").addEventListener("click", async () => {
          const email = b.querySelector("#loginEmail").value.trim();
          const pw = b.querySelector("#loginPw").value;
          if (!email || !pw) { U.toast("이메일과 비밀번호를 입력하세요."); return; }
          try { await store.signIn(email, pw); U.toast("로그인했습니다. " + store.roleLabel()); await finish(); }
          catch (e) { U.toast("로그인 실패: " + e.message, "error"); }
        });
        b.querySelector("#btnDoSignup").addEventListener("click", async () => {
          const name = b.querySelector("#suName").value.trim();
          const email = b.querySelector("#suEmail").value.trim();
          const pw = b.querySelector("#suPw").value;
          const code = b.querySelector("#suInvite").value.trim();
          if (!email || pw.length < 6) { U.toast("이메일과 6자 이상 비밀번호를 입력하세요."); return; }
          try {
            await store.signUp(email, pw, name);
            if (code) { try { await store.redeemInvite(code); } catch (e) { U.toast("초대 코드: " + e.message, "warn"); } }
            U.toast("가입되었습니다. 관리자 승인 후 작성할 수 있습니다.");
            await finish();
          } catch (e) { U.toast("가입 실패: " + e.message, "error"); }
        });
        b.querySelector("#btnDoInvite").addEventListener("click", async () => {
          const code = b.querySelector("#invCode").value.trim();
          if (!code) return;
          try { await store.redeemInvite(code); U.toast("초대 코드를 등록했습니다."); await finish(); }
          catch (e) { U.toast("실패: " + e.message, "error"); }
        });
      }
    });
  };

  const openSettings = () => {
    const s = AI.aiSettings();
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <h4 class="settings-h">내 정보</h4>
      <label class="form-label">표시 이름</label>
      <div class="row gap"><input class="input" id="stName" value="${U.attr((store.profile && store.profile.display_name) || "")}" ${store.session ? "" : "disabled"}>
      <button class="btn sm" id="stSaveName" ${store.session ? "" : "disabled"}>저장</button></div>
      <h4 class="settings-h">AI 도우미</h4>
      <p class="hint">비워 두면 내장 엔진으로 동작합니다. OpenAI 호환 API를 연결하면 더 다양한 문장을 만들 수 있습니다. 키는 이 브라우저에만 저장되며 서버로 전송되지 않습니다.</p>
      <label class="form-label">API 주소</label><input class="input" id="stAiEndpoint" placeholder="https://api.openai.com/v1" value="${U.attr(s.endpoint || "")}">
      <label class="form-label">모델</label><input class="input" id="stAiModel" placeholder="gpt-4o-mini" value="${U.attr(s.model || "")}">
      <label class="form-label">API 키</label><input class="input" id="stAiKey" type="password" placeholder="sk-..." value="${U.attr(s.key || "")}">
      <div class="row gap"><button class="btn sm" id="stSaveAi">AI 설정 저장</button><button class="btn sm" id="stClearAi">연결 해제</button></div>
      <h4 class="settings-h">문서 기본값</h4>
      <div class="row gap">
        <label class="rt-field">글꼴 <select id="stFont">${["맑은 고딕", "나눔고딕", "바탕", "돋움", "굴림"].map((f) => `<option${f === Editor.page.fontFamily ? " selected" : ""}>${f}</option>`).join("")}</select></label>
        <label class="rt-field">크기 <input class="rt-num" type="number" id="stSize" min="8" max="24" value="${Editor.page.fontSize}">pt</label>
        <button class="btn sm" id="stSaveFont">적용</button>
      </div>
      <h4 class="settings-h">앱 정보</h4>
      <p class="hint">${U.esc(window.HUB_CONFIG.APP_NAME)}<br>데이터: Supabase(doc-manager-cloud) · 이 앱 전용 hub_* 표<br>현재 역할: ${store.isActive() ? store.roleLabel() : (store.session ? "승인 대기" : "게스트")}</p>`;
    U.modal({
      title: "설정", body, buttons: [{ label: "닫기", value: "close" }],
      onMount: (b) => {
        b.querySelector("#stSaveName").addEventListener("click", async () => {
          try { await store.updateMyName(b.querySelector("#stName").value.trim()); U.toast("이름을 저장했습니다."); renderAuthState(); }
          catch (e) { U.toast(e.message, "error"); }
        });
        b.querySelector("#stSaveAi").addEventListener("click", () => {
          AI.saveAiSettings({
            endpoint: b.querySelector("#stAiEndpoint").value.trim(),
            model: b.querySelector("#stAiModel").value.trim(),
            key: b.querySelector("#stAiKey").value.trim()
          });
          $("#aiEngine").textContent = AI.isRemoteOn() ? "외부 API 연결" : "내장 엔진";
          U.toast("AI 설정을 저장했습니다.");
        });
        b.querySelector("#stClearAi").addEventListener("click", () => {
          AI.saveAiSettings({});
          $("#aiEngine").textContent = "내장 엔진";
          U.toast("연결을 해제했습니다.");
        });
        b.querySelector("#stSaveFont").addEventListener("click", () => {
          Editor.page.fontFamily = b.querySelector("#stFont").value;
          Editor.page.fontSize = Number(b.querySelector("#stSize").value) || 11;
          Editor.applyPage();
          saveDoc(true);
          U.toast("문서 기본 서식을 적용했습니다.");
        });
      }
    });
  };

  /* =====================================================================
     리본 액션
     ===================================================================== */
  const renderRibbonActs = () => {
    $("#ribbonTabs").addEventListener("click", (e) => {
      const t = e.target.closest("[data-ribbon-tab]");
      if (!t) return;
      Editor.renderRibbon(t.dataset.ribbonTab);
      applyPermissions();
    });
    $("#ribbonTools").addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      e.preventDefault();
      handleAct(b.dataset.act);
    });
  };

  const handleAct = (act) => {
    const d = S.doc;
    const need = () => { if (!d) { U.toast("문서를 먼저 선택하세요."); return false; } return true; };
    switch (act) {
      case "new": newDoc(); break;
      case "open": openOpenDialog(); break;
      case "save": saveDoc(); break;
      case "saveas": saveAs(); break;
      case "duplicate": duplicateDoc().then((c) => c && openDoc(c.id)); break;
      case "move": moveDoc(); break;
      case "delete": deleteCurrent(); break;
      case "print": if (need()) Editor.print(); else U.toast("문서를 먼저 선택하세요."); break;
      case "printpreview": Editor.printPreview(); break;
      case "pdf": pdfSave(); break;
      case "export": if (need()) Editor.exportHTML(); break;
      case "attach": if (need()) openAttachPanel(); break;
      case "history": if (need()) openHistoryPanel(); break;
      case "grid": if (need()) openGridPanel(); break;
      case "backup": openBackup(); break;
      case "undo": document.execCommand("undo"); break;
      case "redo": document.execCommand("redo"); break;
      case "cut": document.execCommand("cut"); break;
      case "copy": document.execCommand("copy"); break;
      case "paste": U.toast("붙여넣기는 Ctrl+V(모바일은 길게 눌러 붙여넣기)를 사용하세요."); break;
      case "selectall": document.execCommand("selectAll"); break;
      case "clearformat": document.execCommand("removeFormat"); break;
      case "find": Editor.openFindReplace(); break;
      case "zoomfit": Editor.fitToScreen(); break;
      case "toggleGuides": document.body.classList.toggle("show-guides"); break;
      case "headers": openHeaderFooter(); break;
      case "insertTable": openTableModal(); break;
      case "insertImage": pickImage(); break;
      case "link": Editor.insertLink(); break;
      case "hr": Editor.insertHTML("<hr>"); break;
      case "pagebreak": Editor.insertHTML('<div class="page-break"></div><p><br></p>'); break;
      case "insertDate": Editor.insertHTML(U.today()); break;
      case "minutesForm": applyMinutesForm(); break;
      case "insertSignBox": Editor.insertHTML(`<p class="doc-sign">${U.today()}<br>작 성 자 : __________________(인)<br>확 인 : __________________(인)</p>`); break;
      case "rowAbove": case "rowBelow": case "rowDelete": case "colLeft": case "colRight": case "colDelete": case "tableDelete": case "cellFill":
        Editor.tableOp(act); break;
      case "togglePageNum": Editor.setPageMeta({ showPageNum: !Editor.page.showPageNum }); break;
      case "resetPage": Editor.setPageMeta({ margins: { top: 15, right: 20, bottom: 15, left: 20, header: 10, footer: 10, gutter: 0 }, header: "", footer: "", showPageNum: true }); U.toast("A4 기본값(위·아래 15mm, 좌·우 20mm)으로 되돌렸습니다."); break;
      case "paraSpacing": document.execCommand("formatBlock", false, "p"); U.toast("문단 간격을 초기화했습니다."); break;
      case "firstIndent": Editor.applyLineHeight(Editor.page.lineHeight); break;
      default: console.warn("unknown act", act);
    }
  };

  const saveAs = async () => {
    const d = S.doc;
    if (!d) { U.toast("문서를 먼저 선택하세요."); return; }
    const name = await U.prompt("새 문서 이름", { title: "다른 이름으로 저장", value: d.title + " (사본)" });
    if (!name) return;
    if (!canEditCurrent()) { U.toast("권한이 없습니다."); return; }
    const created = await duplicateDoc(d);
    if (!created) return;
    await store.saveDoc(created.id, { title: name, body_html: Editor.getHTML() });
    await store.loadDocIndex();
    await openDoc(created.id);
    renderTree();
    U.toast("새 이름으로 저장했습니다.");
  };

  const deleteCurrent = async () => {
    const d = S.doc;
    if (!d) return;
    if (!store.isStaff()) { U.toast("삭제 권한이 없습니다."); return; }
    if (!(await U.confirm(`‘${d.title}’ 문서를 휴지통으로 옮길까요?`, "휴지통으로"))) return;
    try {
      await store.softDelete(d.id);
      await store.loadDocIndex();
      S.doc = null;
      localStorage.removeItem("hub.lastDoc");
      showEmptyDoc();
      renderTree(); renderRecent();
      U.toast("휴지통으로 옮겼습니다.");
    } catch (e) { U.toast("삭제 실패: " + e.message, "error"); }
  };

  const pdfSave = () => {
    U.modal({
      title: "PDF 출력 · A4 인쇄",
      body: `<p style="margin-top:0">A4 용지(210 × 297mm) 규격으로 인쇄 창이 열립니다. 화면의 메뉴·리본·버튼은 인쇄되지 않고 <b>문서 본문만</b> 나갑니다.</p>
        <ol class="hint" style="line-height:1.8;padding-left:18px">
          <li>아래 <b>인쇄 창 열기</b>를 누릅니다.</li>
          <li>대상(프린터)에서 <b>‘PDF로 저장’</b>을 고르면 A4 PDF 파일로 바로 저장됩니다.</li>
          <li>용지 크기는 <b>A4</b>, 여백은 <b>기본</b>, 배율 <b>100%</b>, <b>배경 그래픽</b> 켜기를 권장합니다.</li>
        </ol>
        <p class="hint">종이로 바로 인쇄하려면 같은 창에서 프린터를 고르면 됩니다.</p>`,
      buttons: [
        { label: "닫기", value: "close" },
        { label: "미리보기", value: "preview", onClick: () => { setTimeout(() => Editor.printPreview(), 150); } },
        { label: "인쇄 창 열기", primary: true, value: "go", onClick: () => { setTimeout(() => Editor.print(), 200); } }
      ]
    });
  };

  const openTableModal = () => {
    const body = U.el("div", { class: "form" });
    body.innerHTML = `<div class="row gap"><label class="rt-field">행 <input class="rt-num" type="number" id="tbRows" value="4" min="1" max="40"></label>
      <label class="rt-field">열 <input class="rt-num" type="number" id="tbCols" value="3" min="1" max="12"></label></div>`;
    U.modal({
      title: "표 삽입", body,
      buttons: [
        { label: "취소", value: null },
        { label: "삽입", primary: true, value: "ok", onClick: () => {
          const r = Math.max(1, Math.min(40, Number(body.querySelector("#tbRows").value) || 1));
          const c = Math.max(1, Math.min(12, Number(body.querySelector("#tbCols").value) || 1));
          Editor.insertTable(r, c);
        } }
      ]
    });
  };

  const pickImage = () => {
    if (!canEditCurrent()) { U.toast("편집 권한이 없습니다."); return; }
    const input = $("#imageInput");
    input.value = "";
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      try {
        U.toast("이미지를 올리는 중…");
        const { url } = await store.uploadFile(f, "images");
        Editor.insertImageFromUrl(url, 60);
        U.toast("이미지를 넣었습니다.");
      } catch (e) { U.toast("이미지 업로드 실패: " + e.message, "error"); }
    };
    input.click();
  };

  /* 자치회의록 양식(실제 서식) — 지금 문서를 양식으로 */
  const applyMinutesForm = async () => {
    if (!canEditCurrent()) { U.toast("편집 권한이 없습니다."); return; }
    const empty = !U.htmlToText(Editor.getHTML()).replace(/\s/g, "");
    if (!empty && !(await U.confirm("지금 본문을 자치회의록 양식으로 바꿀까요?\n적힌 내용은 사라집니다.", "회의록 양식"))) return;
    Editor.setHTML(AI.minutesForm(buildAiCtx(), { fill: false }));
    await saveDoc(true);
    U.toast("자치회의록 양식을 넣었습니다.");
  };

  /* 회의록 2쪽 사진 칸: 클릭 → 사진 올리기 */
  App.onPhotoCellClick = (cell) => {
    if (!canEditCurrent()) { U.toast("편집 권한이 없습니다."); return; }
    const input = $("#imageInput");
    input.value = "";
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      try {
        U.toast("사진을 올리는 중…");
        const { url } = await store.uploadFile(f, "images");
        cell.innerHTML = `<img src="${U.attr(url)}">`;
        cell.classList.add("has-img");
        document.dispatchEvent(new CustomEvent("editor:change"));
        U.toast("사진을 넣었습니다.");
      } catch (e) { U.toast("사진 업로드 실패: " + e.message, "error"); }
    };
    input.click();
  };

  const openHeaderFooter = () => {
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">머리말</label>
      <input class="input" id="hfHead" value="${U.attr(Editor.page.header || "")}" placeholder="예) 성애원 아동자치회 · {분류}">
      <label class="form-label">꼬리말</label>
      <input class="input" id="hfFoot" value="${U.attr(Editor.page.footer || "")}" placeholder="예) {제목}">
      <label class="switch inline"><input type="checkbox" id="hfNum"${Editor.page.showPageNum ? " checked" : ""}><span>페이지 번호 표시</span></label>
      <p class="hint">{제목} {분류} {작성자} {날짜} {페이지} 를 넣을 수 있습니다.</p>`;
    U.modal({
      title: "머리말 · 꼬리말", body,
      buttons: [
        { label: "취소", value: null },
        { label: "적용", primary: true, value: "ok", onClick: () => {
          Editor.setPageMeta({
            header: body.querySelector("#hfHead").value,
            footer: body.querySelector("#hfFoot").value,
            showPageNum: body.querySelector("#hfNum").checked
          });
          saveDoc(true);
        } }
      ]
    });
  };

  /* =====================================================================
     모바일 · 전역 이벤트
     ===================================================================== */
  const setMobileTab = (tab) => {
    document.body.dataset.mtab = tab;
    $$("#mobileTabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    if (tab === "doc") setTimeout(() => { try { Editor.relayout(); } catch (e) { /* 무시 */ } }, 40);
  };
  const openSidenav = () => { $("#sidenav").classList.add("open"); $("#sidenavBackdrop").hidden = false; };
  const closeSidenav = () => { $("#sidenav").classList.remove("open"); $("#sidenavBackdrop").hidden = true; };

  /* 서식 목록 사이드바 접기/펼치기 (PC·태블릿) */
  const SIDE_KEY = "hub.sideCollapsed";
  const sidePref = () => { try { return localStorage.getItem(SIDE_KEY) === "1"; } catch (e) { return false; } };
  const applySideCollapsed = (collapsed) => {
    const c = !!collapsed && window.innerWidth > 900;
    $("#sidenav").classList.toggle("collapsed", c);
    document.body.classList.toggle("sidenav-collapsed", c);
    const btn = $("#btnSideCollapse");
    if (btn) {
      const use = btn.querySelector("use");
      if (use) use.setAttribute("href", c ? "#i-panel-right" : "#i-panel-left");
      btn.title = c ? "서식 목록 펼치기" : "서식 목록 접기";
      btn.setAttribute("aria-label", btn.title);
    }
    try { Editor.relayout(); } catch (e) { /* 편집기 준비 전이면 무시 */ }
  };
  const setSideCollapsed = (collapsed) => {
    try { localStorage.setItem(SIDE_KEY, collapsed ? "1" : "0"); } catch (e) { /* 무시 */ }
    applySideCollapsed(collapsed);
  };

  /* 분류 패널 접기/펼치기 (PC·태블릿) */
  const EXPLORER_KEY = "hub.explorerCollapsed";
  const applyExplorer = (collapsed) => {
    const c = !!collapsed && window.innerWidth > 900;
    document.body.classList.toggle("explorer-collapsed", c);
    $("#explorer").hidden = c;
    $("#btnExplorerOpen").hidden = !c;
    try { Editor.relayout(); } catch (e) { /* 편집기 준비 전이면 무시 */ }
  };
  const setExplorerCollapsed = (collapsed) => {
    try { localStorage.setItem(EXPLORER_KEY, collapsed ? "1" : "0"); } catch (e) { /* 무시 */ }
    applyExplorer(collapsed);
  };
  const explorerPref = () => {
    try { return localStorage.getItem(EXPLORER_KEY) === "1"; } catch (e) { return false; }
  };

  const bindGlobal = () => {
    bindTreeEvents();
    bindFileDrop();
    renderRibbonActs();

    document.addEventListener("editor:change", () => {
      if (!canEditCurrent()) return;
      S.dirty = true;
      setSaveState("저장 대기…", "busy");
      autosave();
    });
    $("#docTitle").addEventListener("input", () => {
      if (!canEditCurrent()) return;
      S.dirty = true;
      setSaveState("저장 대기…", "busy");
      autosaveTitle();
    });
    $("#chkPublic").addEventListener("change", async (e) => {
      const d = S.doc;
      if (!d || !store.isStaff()) return;
      try {
        const saved = await store.saveDoc(d.id, { is_public: e.target.checked });
        S.doc = Object.assign(d, saved);
        $("#badgePublic").hidden = !saved.is_public;
        const idx = store.docIndex.find((x) => x.id === d.id);
        if (idx) idx.is_public = saved.is_public;
        renderRecent();
        U.toast(saved.is_public ? "공개 문서로 표시했습니다." : "비공개로 바꿨습니다.");
      } catch (err) { U.toast("변경 실패: " + err.message, "error"); }
    });
    $("#btnMetaFolder").addEventListener("click", () => { if (store.isStaff()) moveDoc(); else U.toast("폴더 이동은 임원만 가능합니다."); });
    $("#globalSearch").addEventListener("input", doSearch);
    $("#btnSearchClear").addEventListener("click", () => {
      $("#globalSearch").value = "";
      $("#searchPanel").hidden = true;
      $("#menuScroll").hidden = false;
      $("#btnSearchClear").hidden = true;
    });
    $("#btnNewDoc").addEventListener("click", () => newDoc());
    $("#btnOpen").addEventListener("click", () => openOpenDialog());
    $("#btnSave").addEventListener("click", () => saveDoc());
    $("#btnSaveAs").addEventListener("click", saveAs);
    $("#btnPdf").addEventListener("click", pdfSave);
    $("#btnPrint").addEventListener("click", () => { if (S.doc) Editor.print(); else U.toast("문서를 먼저 선택하세요."); });
    $("#btnAddRootFolder").addEventListener("click", () => {
      if (!store.isStaff()) { U.toast("폴더 관리는 승인된 임원만 가능합니다."); return; }
      openFolderDialog({ mode: "add" });
    });
    $("#btnRecentMore").addEventListener("click", openRecentAll);
    $("#btnAiToggle").addEventListener("click", () => {
      if ($("#aiDrawer").classList.contains("show")) closeAi(); else openAi();
    });
    $("#aiDrawerClose").addEventListener("click", closeAi);
    $("#aiBackdrop").addEventListener("click", closeAi);
    $("#btnAiFieldsToggle").addEventListener("click", () => toggleAiFields($("#aiFieldsBody").hidden));
    $("#btnAiRun").addEventListener("click", () => runAi(null));
    $("#btnAiClear").addEventListener("click", () => {
      $("#aiInstruction").value = "";
      $("#aiOutput").innerHTML = `<div class="ai-empty">기능 버튼을 누르거나 지시를 적고 <b>실행</b>을 누르세요.</div>`;
      $("#aiResultActions").hidden = true;
      S.aiResult = null;
      setAiStatus("대기", "muted");
    });
    $$("[data-ai-apply]").forEach((b) => b.addEventListener("click", async () => {
      if (b.dataset.aiApply === "copy") {
        const text = S.aiResult ? U.htmlToText(S.aiResult.html) : "";
        const ok = await U.copyText(text);
        U.toast(ok ? "복사했습니다." : "복사에 실패했습니다.");
        return;
      }
      applyAiResult(b.dataset.aiApply);
    }));
    $("#btnAttachPanel").addEventListener("click", openAttachPanel);
    $("#btnHistoryPanel").addEventListener("click", openHistoryPanel);
    $("#btnLedgerPanel").addEventListener("click", openGridPanel);
    $("#btnRevision").addEventListener("click", editRevision);
    $("#btnPublishCopy").addEventListener("click", publishCopy);
    $("#btnImportLocal").addEventListener("click", () => openOpenDialog({ tab: "local" }));
    $("#drawerClose").addEventListener("click", U.closeDrawer);
    $("#drawerBackdrop").addEventListener("click", U.closeDrawer);
    $("#modalClose").addEventListener("click", U.closeModal);
    $("#modalBackdrop").addEventListener("click", (e) => { if (e.target === $("#modalBackdrop")) U.closeModal(); });

    $("#btnProfile").addEventListener("click", (e) => {
      e.stopPropagation();
      const menu = $("#profileMenu");
      menu.hidden = !menu.hidden;
      $("#btnProfile").setAttribute("aria-expanded", String(!menu.hidden));
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#profile")) { $("#profileMenu").hidden = true; }
    });
    $$("#profileMenu [data-pm]").forEach((b) => b.addEventListener("click", () => {
      $("#profileMenu").hidden = true;
      const v = b.dataset.pm;
      if (v === "login") openAuthModal();
      else if (v === "settings") openSettings();
      else if (v === "admin") window.Admin && Admin.open();
      else if (v === "logout") doLogout();
    }));
    $("#btnLogout").addEventListener("click", doLogout);
    $("#btnBurger").addEventListener("click", () => {
      /* PC에서는 접혀 있던 서식 목록을 다시 연다 */
      if (window.innerWidth > 900) { setSideCollapsed(false); return; }
      openSidenav(); setMobileTab("doc");
    });
    $("#sidenavBackdrop").addEventListener("click", closeSidenav);
    $("#btnSideCollapse").addEventListener("click", () => {
      if (window.innerWidth <= 900) { closeSidenav(); return; }
      setSideCollapsed(!$("#sidenav").classList.contains("collapsed"));
    });
    $("#btnBrand").addEventListener("click", () => setView("home"));
    $("#btnHome").addEventListener("click", () => setView("home"));
    $("#btnArchive").addEventListener("click", () => setView("archive"));
    $("#btnExplorerCollapse").addEventListener("click", () => setExplorerCollapsed(true));
    $("#btnExplorerOpen").addEventListener("click", () => setExplorerCollapsed(false));
    applyExplorer(explorerPref());
    applySideCollapsed(sidePref());
    $$("#mobileTabs button").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.tab === "menu") { openSidenav(); setMobileTab("doc"); return; }
      closeSidenav();
      setMobileTab(b.dataset.tab);
    }));

    $("#yearFilter").addEventListener("change", (e) => {
      S.year = e.target.value;
      renderTree(); renderRecent(); renderCurrentView();
      if (S.doc) { /* 문서는 그대로 열어 둔다 */ }
      U.toast(S.year === "all" ? "모든 연도 문서를 봅니다." : S.year + "년 문서만 봅니다.");
    });

    $("#btnZoomOut").addEventListener("click", () => Editor.userZoom(Editor.zoom - 0.1));
    $("#btnZoomIn").addEventListener("click", () => Editor.userZoom(Editor.zoom + 0.1));
    $("#zoomSlider").addEventListener("input", (e) => Editor.userZoom(Number(e.target.value) / 100));
    $("#btnFitWidth").addEventListener("click", () => Editor.fitToScreen());
    $("#btnFullscreen").addEventListener("click", () => {
      const el = $("#viewDoc");
      if (!document.fullscreenElement) {
        (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
      } else {
        (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
      }
    });

    store.on((evt) => { if (evt === "auth") renderAuthState(); });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); saveDoc(); }
      if ((e.ctrlKey || e.metaKey) && e.key === "p" && document.activeElement === Editor.body()) { e.preventDefault(); Editor.printPreview(); }
      if (e.key === "Escape") { closeAi(); closeSidenav(); }
    });
    window.addEventListener("resize", U.debounce(() => {
      Editor.relayout();
      if (window.innerWidth >= 900) closeSidenav();
      applyExplorer(explorerPref());
      applySideCollapsed(sidePref());
    }, 200));
    $("#aiEngine").textContent = AI.isRemoteOn() ? "외부 API 연결" : "내장 엔진";
    setMobileTab("doc");
  };

  const doLogout = async () => {
    await store.signOut();
    renderAuthState();
    await refreshData();
    showEmptyDoc();
    U.toast("로그아웃했습니다.");
  };

  document.addEventListener("DOMContentLoaded", () => App.boot());
})();
