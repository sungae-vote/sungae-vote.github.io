/* =============================================================
   성애원 아동자치회 문서 보관함 (파일 업로드 · 폴더 정리 ·
   읽기 전용 미리보기 · 원본 다운로드)
   ============================================================= */
(function () {
  const $ = U.$;
  const $$ = U.$$;
  const BASE_CATS = window.HUB_CATEGORIES;
  const CFG = window.HUB_CONFIG;

  const App = {
    state: {
      view: "list",
      categoryId: 1,
      folderId: null,
      includeSub: true,
      year: "all",
      query: "",
      sort: "new",
      expanded: JSON.parse(localStorage.getItem("hub.tree") || '{"c1":true}'),
      previewDoc: null,
      previewUrl: null,
      previewCleanup: null,
      remoteBannerShown: false
    }
  };
  window.App = App;
  const S = App.state;

  /* 최상위 분류 = 기본 1~9 + 새로 만든 분류
     (삭제해서 빈 자리가 된 1~9 번호를 다시 쓰고 이름은 hub_settings.custom_categories 에 저장) */
  const allCats = () => BASE_CATS.map((c) => {
    const ov = (store.customCats || []).find((x) => Number(x.id) === c.id);
    if (!ov) return c;
    const nm = String(ov.name || "");
    return Object.assign({}, c, { name: nm, short: nm.length > 12 ? nm.slice(0, 12) : nm, desc: "새로 만든 문서 분류", sub: "", custom: true });
  });
  const cat = (id) => allCats().find((c) => c.id === Number(id)) || allCats()[0];
  /* 목록에서 삭제(숨김)한 최상위 분류는 빼고 보여 준다 (hub_settings.hidden_categories) */
  const visibleCats = () => allCats().filter((c) => !store.isCatHidden(c.id));
  const visibleDocs = () => store.docIndex.filter((d) => !store.isCatHidden(d.category));

  /* =====================================================================
     파일 종류 · 아이콘
     ===================================================================== */
  const EXT_GROUPS = {
    pdf: ["pdf"],
    hwp: ["hwp", "hwpx"],
    doc: ["doc", "docx", "rtf", "odt"],
    sheet: ["xls", "xlsx", "csv"],
    ppt: ["ppt", "pptx"],
    img: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "heic", "heif", "avif"],
    etc: ["txt", "md", "markdown", "html", "htm", "zip", "json", "xml", "log"]
  };
  const ICON_OF_KIND = { pdf: "i-pdf", hwp: "i-doc", doc: "i-doc", sheet: "i-table", ppt: "i-doc", img: "i-image", etc: "i-doc" };
  const PREVIEW_TEXT_EXTS = ["hwpx", "docx", "txt", "md", "markdown", "html", "htm", "csv", "xlsx"];
  const PREVIEW_IMAGE_EXTS = EXT_GROUPS.img;

  const extOf = (name) => (String(name || "").split(".").pop() || "").toLowerCase();
  const kindOfExt = (ext) => {
    const e = String(ext || "").toLowerCase();
    for (const k of Object.keys(EXT_GROUPS)) if (EXT_GROUPS[k].includes(e)) return k;
    return "etc";
  };
  const iconOfKind = (kind) => ICON_OF_KIND[kind] || "i-doc";

  /* 업로드 파일이면 meta.file, 기존 HTML 본문 문서면 legacy */
  const fileInfo = (doc) => {
    const f = doc && doc.meta && doc.meta.file;
    if (f && f.path) {
      const ext = String(f.ext || extOf(f.name || doc.title) || "").toLowerCase();
      return {
        uploaded: true, name: f.name || doc.title || "파일",
        ext, kind: kindOfExt(ext), mime: f.mime || "",
        size: Number(f.size) || 0, path: f.path,
        label: ext ? ext.toUpperCase() : "FILE"
      };
    }
    return {
      uploaded: false, name: (doc && doc.title) || "제목 없는 문서",
      ext: "", kind: "doc", mime: "text/html", size: 0, path: "", label: "문서"
    };
  };

  const canManage = () => true;

  /* =====================================================================
     부팅 · 데이터
     ===================================================================== */
  App.boot = async () => {
    bindGlobal();
    const loc = readLoc();
    if (loc) { S.categoryId = loc.c; S.folderId = loc.f || null; }
    renderTree();
    renderRecent();
    setView(S.categoryId === -1 ? "home" : "list");
    renderCurrent();
    await refreshData();
  };

  const readLoc = () => {
    try {
      const loc = JSON.parse(localStorage.getItem("hub.lastLoc") || "null");
      if (!loc) return null;
      if (loc.c === 0 || allCats().some((c) => c.id === loc.c)) return loc;
    } catch (e) { /* 무시 */ }
    return null;
  };
  const saveLoc = () => {
    try { localStorage.setItem("hub.lastLoc", JSON.stringify({ c: S.categoryId, f: S.folderId || null })); } catch (e) { /* 무시 */ }
  };

  const refreshData = async () => {
    try {
      await store.loadHiddenCats();
      await store.loadCustomCats();
      await store.loadFolders();
      await store.loadDocIndex();
    } catch (e) {
      console.warn("데이터 로드", e);
      U.toast("문서 목록을 불러오지 못했습니다: " + (e.message || ""), "warn");
    }
    if (S.categoryId !== 0 && store.isCatHidden(S.categoryId)) { S.categoryId = 0; S.folderId = null; saveLoc(); }
    renderTree();
    renderRecent();
    renderCurrent();
  };

  const ensurePhotoFolder = async () => {
    if (!store.isActive() || !store.isStaff()) return false;
    if (store.folders.some((f) => f.category === 1 && /회의\s*사진/.test(f.name || ""))) return false;
    await store.createFolder(1, "회의 사진", null);
    await store.loadFolders();
    renderTree();
    return true;
  };

  const renderCurrent = () => {
    if (S.view === "home") renderHome(); else renderList();
  };

  /* =====================================================================
     연도 필터 · 공통 계산
     ===================================================================== */
  const docYear = (d) => {
    if (!d) return "";
    const f = store.folders.find((x) => x.id === d.folder_id);
    let m = ((f && f.name) || "").match(/(20\d{2})/);
    if (m) return m[1];
    m = String(d.title || "").match(/(20\d{2})/);
    if (m) return m[1];
    return d.created_at ? String(new Date(d.created_at).getFullYear()) : "";
  };
  const inYear = (d) => S.year === "all" || docYear(d) === S.year;

  const yearList = () => {
    const now = new Date().getFullYear();
    const end = Math.max(now + 3, 2030);
    const set = new Set();
    for (let y = 2022; y <= end; y++) set.add(y);
    store.folders.forEach((f) => {
      if (store.isCatHidden(f.category)) return;
      const m = String(f.name || "").match(/(20\d{2})/);
      if (m) set.add(Number(m[1]));
    });
    visibleDocs().forEach((d) => { const y = Number(docYear(d)); if (y) set.add(y); });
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

  const findFolder = (id) => store.folders.find((f) => f.id === id);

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

  /* =====================================================================
     문서 분류 트리
     ===================================================================== */
  const saveExpanded = () => { try { localStorage.setItem("hub.tree", JSON.stringify(S.expanded)); } catch (e) { /* 무시 */ } };
  const isOpen = (key) => !!S.expanded[key];
  const toggleOpen = (key) => { S.expanded[key] = !S.expanded[key]; saveExpanded(); renderTree(); };

  const quarterLabel = (name) => {
    const m = name.match(/(\d)분기/);
    if (!m) return name;
    const n = Number(m[1]);
    const ranges = { 1: "1~3월", 2: "4~6월", 3: "7~9월", 4: "10~12월" };
    return `${n}분기(${ranges[n] || ""})`;
  };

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
    const active = S.folderId === f.id && S.view === "list";
    const kids = store.foldersOf(f.category, f.id);
    const open = isFolderOpen(f.id);
    const nm = U.esc(label || f.name);
    return `<div class="folder-row${active ? " active" : ""}" data-folder="${f.id}" data-depth="${depth}" style="padding-left:${6 + depth * 11}px" role="button" tabindex="0" title="${nm}">
      ${kids.length
        ? `<svg class="ic caret ${open ? "open" : ""}" data-ftog="${f.id}"><use href="#i-chevron-right"/></svg>`
        : `<span class="caret-gap"></span>`}
      <svg class="ic folder-ico"><use href="#i-folder"/></svg>
      <span class="folder-name">${nm}</span>
      <span class="folder-count">${countInFolder(f.category, f.id)}</span>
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
    const vdocs = visibleDocs();
    const counts = {};
    vdocs.forEach((d) => { counts[d.category] = (counts[d.category] || 0) + 1; });
    const allActive = S.view === "list" && S.categoryId === 0 && !S.query;
    let html = `<div class="cat-row all-row${allActive ? " active" : ""}" data-cat="0" role="button" tabindex="0" title="전체 문서">
        <span class="caret-gap"></span>
        <svg class="ic folder-ico"><use href="#i-archive"/></svg>
        <span class="cat-name">전체 문서</span>
        <span class="cat-count">${vdocs.length}</span>
      </div>`;
    html += visibleCats().map((c) => {
      const open = isOpen("c" + c.id);
      const active = S.categoryId === c.id && !S.folderId && S.view === "list" && !S.query;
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
    html += `<button type="button" class="tree-restore tree-newcat" id="btnNewCategory"><svg class="ic"><use href="#i-plus"/></svg>새 분류 만들기</button>`;
    if (store.hiddenCats.length) {
      html += `<button type="button" class="tree-restore" id="btnRestoreCats">↩ 삭제한 분류 복구 (${store.hiddenCats.length})</button>`;
    }
    $("#categoryTree").innerHTML = html;
    renderYearFilter();
  };

  const selectCategory = (cid) => {
    S.categoryId = Number(cid);
    S.folderId = null;
    S.query = "";
    const gs = $("#globalSearch"); if (gs) gs.value = "";
    const bs = $("#btnSearchClear"); if (bs) bs.hidden = true;
    if (S.categoryId !== 0) { S.expanded["c" + S.categoryId] = true; saveExpanded(); }
    saveLoc();
    renderTree();
    setView("list");
    renderList();
    if (window.innerWidth < 900) setMobileTab("doc");
  };

  const selectFolder = (fid) => {
    if (!fid) {
      S.folderId = null;
      S.query = "";
      const gs = $("#globalSearch"); if (gs) gs.value = "";
      const bs = $("#btnSearchClear"); if (bs) bs.hidden = true;
      saveLoc(); renderTree(); setView("list"); renderList();
      if (window.innerWidth < 900) setMobileTab("doc");
      return;
    }
    const f = findFolder(fid);
    if (!f) return;
    S.categoryId = f.category;
    S.folderId = fid;
    S.query = "";
    const gs = $("#globalSearch"); if (gs) gs.value = "";
    const bs = $("#btnSearchClear"); if (bs) bs.hidden = true;
    openFolderChain(fid);
    saveLoc();
    renderTree();
    setView("list");
    renderList();
    if (window.innerWidth < 900) setMobileTab("doc");
  };

  const bindTreeEvents = () => {
    const tree = $("#categoryTree");
    tree.addEventListener("click", (e) => {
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
      const restore = e.target.closest("#btnRestoreCats");
      if (restore) { e.stopPropagation(); openRestoreCats(); return; }
      const newCat = e.target.closest("#btnNewCategory");
      if (newCat) { e.stopPropagation(); openNewCategoryDialog(); return; }
      const row = e.target.closest("[data-folder]");
      if (row) { e.stopPropagation(); selectFolder(row.dataset.folder); return; }
      const cr = e.target.closest("[data-cat]");
      if (cr) { e.stopPropagation(); selectCategory(cr.dataset.cat); return; }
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
    const isEdit = mode === "edit" && !!folder;
    const cid = isEdit ? folder.category
      : (parentId ? (findFolder(parentId) || {}).category || (S.categoryId || 1) : (S.categoryId || 1));
    if (cid === 0) { U.toast("폴더를 추가할 분류를 왼쪽에서 먼저 선택해 주세요."); return; }
    if (!store.canWriteCategory(cid)) { U.toast("이 분류에는 폴더를 만들 권한이 없습니다."); return; }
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
          renderTree(); renderCurrent();
          U.toast("폴더를 저장했습니다.");
        } else {
          const created = await store.createFolder(cid, name, parent);
          if (parent) openFolderChain(parent);
          S.expanded["c" + cid] = true;
          if (created) S.expanded["f" + created.id] = true;
          saveExpanded(); renderTree(); renderCurrent();
          U.toast(parent ? `‘${(findFolder(parent) || {}).name || "폴더"}’ 안에 하위 폴더를 만들었습니다.` : "폴더를 추가했습니다.");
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

  /* ---------------- 최상위 1~9 분류 삭제 · 복구 ---------------- */
  /* 삭제한 최상위 분류는 hub_settings 의 hidden_categories 에 기록되어
     새로고침·다른 기기에서도 목록에서 빠지고 문서 올리기 분류 목록에도 나오지 않는다. */
  const openCategoryDelete = (cid) => {
    const c = cat(cid);
    if (!c || store.isCatHidden(c.id)) return;
    const catFolders = store.folders.filter((f) => f.category === c.id);
    const docs = visibleDocs().filter((d) => d.category === c.id);
    const folderCount = catFolders.length;
    const hasDocs = docs.length > 0;
    const purgeDesc = `‘${U.esc(c.name)}’ 분류와 하위 폴더 ${folderCount}개${hasDocs ? `, 문서 ${docs.length}개` : ""}를 모두 삭제하고 목록에서 없앱니다.${hasDocs ? " 문서를 삭제하면 되돌릴 수 없습니다." : " 되돌릴 수 없습니다."}`;
    const hideDesc = `‘${U.esc(c.name)}’ 분류를 목록·검색·문서 올리기에서 감춥니다. 하위 폴더 ${folderCount}개${hasDocs ? `와 문서 ${docs.length}개` : ""}는 DB에 그대로 보관됩니다.`;

    const body = U.el("div", { class: "form fdel-form" });
    body.innerHTML = `
      <div class="fdel-target">
        <span class="fdel-ico"><svg class="ic"><use href="#i-trash"/></svg></span>
        <div><b>‘${c.id}. ${U.esc(c.name)}’ 분류를 삭제할까요?</b><span>최상위 문서 분류 · 하위 폴더 ${folderCount}개 · 문서 ${docs.length}개</span></div>
      </div>
      <div class="fdel-counts">
        <span class="fdel-chip"><svg class="ic"><use href="#i-folder"/></svg>하위 폴더 <b>${folderCount}</b>개</span>
        <span class="fdel-chip"><svg class="ic"><use href="#i-doc"/></svg>문서 <b>${docs.length}</b>개</span>
      </div>
      <p class="form-label">삭제 방식</p>
      <label class="fdel-opt">
        <input type="radio" name="fdelCatMode" value="purge"${hasDocs ? "" : " checked"}>
        <span><b>분류와 하위 폴더${hasDocs ? "·문서" : ""} 모두 삭제</b><em>${purgeDesc}</em></span>
      </label>
      <label class="fdel-opt">
        <input type="radio" name="fdelCatMode" value="hide"${hasDocs ? " checked" : ""}>
        <span><b>분류만 목록에서 감추기(보관)</b><em>${hideDesc}</em></span>
      </label>
      <p class="fdel-note">삭제한 분류는 왼쪽 분류 목록 아래 ‘삭제한 분류 복구’에서 다시 살릴 수 있습니다.</p>`;

    U.modal({
      title: "분류 삭제",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "분류 삭제", danger: true, value: "del", onClick: async () => {
            const sel = body.querySelector('input[name="fdelCatMode"]:checked');
            const mode = sel ? sel.value : "hide";
            return await executeCategoryDelete(c.id, mode);
          } }
      ]
    });
  };

  const executeCategoryDelete = async (cid, mode) => {
    try {
      if (mode === "purge") await store.purgeCategory(cid);
      await store.hideCategory(cid);
      if (S.categoryId === Number(cid)) { S.categoryId = 0; S.folderId = null; saveLoc(); }
      await store.loadFolders();
      await store.loadDocIndex();
      renderTree(); renderRecent(); renderCurrent();
      U.toast(mode === "purge" ? "분류와 하위 항목을 삭제했습니다." : "분류를 목록에서 감췄습니다. 보관된 폴더는 ‘삭제한 분류 복구’로 되살릴 수 있습니다.");
      return true;
    } catch (e) { U.toast("분류 삭제 실패: " + e.message, "error"); return false; }
  };

  const openRestoreCats = () => {
    const hidden = allCats().filter((c) => store.isCatHidden(c.id));
    if (!hidden.length) { U.toast("삭제한 분류가 없습니다."); return; }
    const wrap = U.el("div", { class: "form" });
    wrap.innerHTML = `<p class="folder-dialog-hint" style="margin-top:0">삭제한 최상위 분류입니다. 복구를 누르면 분류 목록·문서 올리기 분류에 다시 나타나고, 보관했던 폴더·문서가 그대로 돌아옵니다.</p>` +
      hidden.map((c) => `<div class="restore-row"><span>${c.id}. ${U.esc(c.name)}</span><button type="button" class="btn sm" data-restore-cat="${c.id}">복구</button></div>`).join("");
    wrap.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-restore-cat]");
      if (!b) return;
      const id = Number(b.dataset.restoreCat);
      try {
        await store.restoreCategory(id);
        renderTree(); renderCurrent();
        U.toast(`‘${cat(id).short}’ 분류를 복구했습니다.`);
        U.closeModal();
        setTimeout(() => { if (store.hiddenCats.length) openRestoreCats(); }, 220);
      } catch (err) { U.toast("복구 실패: " + err.message, "error"); }
    });
    U.modal({ title: "삭제한 분류 복구", body: wrap, buttons: [{ label: "닫기", value: null }] });
  };

  /* 빈 상태에서도 새 최상위 분류를 만들 수 있게 — 삭제해서 빈 자리가 된 번호를 다시 쓰고 이름을 저장한다 */
  const openNewCategoryDialog = () => {
    const slots = store.hiddenCats.slice().sort((a, b) => a - b);
    if (!slots.length) {
      U.toast("분류는 9개까지 만들 수 있습니다. 쓰지 않는 분류를 먼저 삭제하거나 이름을 바꿔 주세요.", "warn");
      return;
    }
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">새 최상위 분류 이름</label>
      <input class="input" id="ncatName" placeholder="예) 2027년 자치회 활동" autocomplete="off">
      <p class="folder-dialog-hint">왼쪽 문서 분류에 새 최상위 분류가 추가됩니다. 분류를 만든 뒤 그 안에 폴더를 만들고 문서를 올릴 수 있습니다.<br>(최상위 분류는 최대 9개까지 만들 수 있고, 지금은 ${slots.length}개 자리가 비어 있습니다.)</p>`;
    const submit = async () => {
      const name = body.querySelector("#ncatName").value.trim();
      if (!name) { U.toast("분류 이름을 입력해 주세요."); return false; }
      try {
        const created = await store.createCustomCategory(name);
        S.categoryId = created.id; S.folderId = null; S.query = "";
        const gs = $("#globalSearch"); if (gs) gs.value = "";
        const bs = $("#btnSearchClear"); if (bs) bs.hidden = true;
        S.expanded["c" + created.id] = true; saveExpanded(); saveLoc();
        renderTree(); setView("list"); renderList();
        if (window.innerWidth < 900) setMobileTab("doc");
        U.toast(`‘${name}’ 분류를 만들었습니다.`);
        return true;
      } catch (e) { U.toast("분류 만들기 실패: " + e.message, "error"); return false; }
    };
    U.modal({
      title: "새 분류 만들기",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "만들기", primary: true, value: "ok", onClick: submit }
      ],
      onMount: () => setTimeout(() => { const el = body.querySelector("#ncatName"); if (el) el.focus(); }, 60)
    });
  };

  /* 폴더 삭제 확인 — 안에 있는 하위 폴더·문서 수를 보여 주고 처리 방법을 고르게 한다 */
  const openFolderDelete = (folder) => {
    if (!folder) return;
    const c = cat(folder.category);
    const parent = folder.parent_id ? findFolder(folder.parent_id) : null;
    const parentName = parent ? `‘${U.esc(parent.name)}’ 폴더` : `‘${U.esc(c.short)}’ 분류 바로 아래`;
    const ids = folderDescendants(folder.id);
    const subCount = ids.size - 1;
    const directDocs = store.docIndex.filter((d) => d.category === folder.category && d.folder_id === folder.id);
    const descDocs = store.docIndex.filter((d) => d.category === folder.category && d.folder_id && ids.has(d.folder_id));
    const subDocs = descDocs.length - directDocs.length;
    const hasContent = subCount > 0 || descDocs.length > 0;
    const pathLabel = folderChain(folder.id).map((f) => f.name).join(" › ");

    let optionsHTML = "";
    if (hasContent) {
      const keepDesc = [
        subCount ? `하위 폴더 ${subCount}개를 ${parentName}로 옮깁니다.` : "",
        subDocs ? `하위 폴더 안의 문서 ${subDocs}개는 그대로 유지됩니다.` : "",
        directDocs.length ? `이 폴더에 바로 있던 문서 ${directDocs.length}개도 ${parentName}로 옮깁니다.` : "",
        "아무것도 삭제되지 않습니다."
      ].filter(Boolean).join(" ");
      const cascadeDesc = [
        `이 폴더${subCount ? `와 하위 폴더 ${subCount}개` : ""}가 모두 삭제됩니다.`,
        descDocs.length ? `안에 있던 문서 ${descDocs.length}개는 삭제되지 않고 ‘폴더 없음’으로 남습니다(분류 전체 목록에서 볼 수 있음).` : "안에 문서는 없습니다."
      ].join(" ");
      optionsHTML = `
        <label class="fdel-opt">
          <input type="radio" name="fdelMode" value="keep" checked>
          <span><b>하위 항목은 남기고 이 폴더만 삭제</b><em>${keepDesc}</em></span>
        </label>
        <label class="fdel-opt">
          <input type="radio" name="fdelMode" value="cascade">
          <span><b>하위 폴더까지 함께 삭제</b><em>${cascadeDesc}</em></span>
        </label>`;
    }

    const body = U.el("div", { class: "form fdel-form" });
    body.innerHTML = `
      <div class="fdel-target">
        <span class="fdel-ico"><svg class="ic"><use href="#i-trash"/></svg></span>
        <div><b>‘${U.esc(folder.name)}’ 폴더를 삭제할까요?</b><span>${c.id}. ${U.esc(c.short)}${pathLabel ? " › " + U.esc(pathLabel) : ""}</span></div>
      </div>
      <div class="fdel-counts">
        <span class="fdel-chip"><svg class="ic"><use href="#i-folder"/></svg>하위 폴더 <b>${subCount}</b>개</span>
        <span class="fdel-chip"><svg class="ic"><use href="#i-doc"/></svg>문서 <b>${descDocs.length}</b>개</span>
      </div>
      ${hasContent
        ? `<p class="form-label">하위 항목 처리</p>${optionsHTML}`
        : `<p class="fdel-empty">이 폴더는 비어 있습니다. 하위 폴더나 문서가 없습니다.</p>`}
      <p class="fdel-note">삭제한 폴더는 되돌릴 수 없습니다.</p>`;

    U.modal({
      title: "폴더 삭제",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "폴더 삭제", danger: true, value: "del", onClick: async () => {
            const sel = body.querySelector('input[name="fdelMode"]:checked');
            const mode = sel ? sel.value : "cascade";
            return await executeFolderDelete(folder, mode);
          } }
      ]
    });
  };

  const executeFolderDelete = async (folder, mode) => {
    const f = findFolder(folder.id) || folder;
    const parentId = f.parent_id || null;
    const ids = folderDescendants(f.id);
    try {
      if (mode === "keep") {
        /* 하위 폴더는 상위 폴더로, 이 폴더의 문서는 상위 폴더(또는 폴더 없음)로 옮긴 뒤 빈 폴더만 삭제한다 */
        await store.moveChildFolders(f.id, parentId);
        await store.moveDocsInFolder(f.id, parentId);
        await store.deleteFolder(f.id);
      } else {
        /* DB 의 ON DELETE CASCADE(하위 폴더) · ON DELETE SET NULL(문서는 ‘폴더 없음’으로 남김) */
        await store.deleteFolder(f.id);
      }
      if (S.folderId && ids.has(S.folderId)) { S.folderId = null; saveLoc(); }
      await store.loadDocIndex();
      renderTree(); renderRecent(); renderCurrent();
      U.toast(mode === "keep"
        ? `폴더를 삭제했습니다. 안에 있던 하위 항목은 상위 폴더로 옮겨 두었습니다.`
        : "폴더와 하위 폴더를 삭제했습니다.");
      return true;
    } catch (e) { U.toast("삭제 실패: " + e.message, "error"); return false; }
  };

  const removeFolder = (id) => {
    const f = findFolder(id);
    if (f) openFolderDelete(f);
  };

  /* ---------------- 최근 문서 ---------------- */
  const renderRecent = () => {
    const rows = visibleDocs().filter(inYear).slice(0, 6);
    const box = $("#recentList");
    if (!box) return;
    box.innerHTML = rows.length ? rows.map((d) => {
      const f = fileInfo(d);
      return `<button class="recent-row" data-doc="${d.id}">
        <span class="f-ico ${f.kind}"><svg class="ic"><use href="#${iconOfKind(f.kind)}"/></svg></span>
        <span class="recent-title">${U.esc(f.name)}</span>
        <span class="recent-date">${U.koDate(d.created_at || d.updated_at)}</span>
      </button>`;
    }).join("") : `<div class="recent-empty">아직 올린 문서가 없습니다.</div>`;
    $$("#recentList [data-doc]").forEach((b) => b.addEventListener("click", () => openPreview(b.dataset.doc)));
  };

  const openRecentAll = () => {
    const rows = visibleDocs().filter(inYear);
    const wrap = U.el("div", {});
    wrap.innerHTML = rows.length ? rows.map((d) => {
      const f = fileInfo(d);
      return `<button class="picker-row" data-doc="${d.id}" style="display:flex;justify-content:space-between;gap:10px;width:100%;border:1px solid var(--line);background:#fff;border-radius:6px;padding:7px 9px;margin-bottom:3px;font-size:12px;text-align:left">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(f.name)}</span>
        <em style="font-style:normal;font-size:10.5px;color:var(--muted);white-space:nowrap">${cat(d.category).short} · ${U.koDate(d.created_at || d.updated_at)}</em>
      </button>`;
    }).join("") : `<p class="hint">문서가 없습니다.</p>`;
    wrap.querySelectorAll("[data-doc]").forEach((r) => r.addEventListener("click", () => { U.closeModal(); openPreview(r.dataset.doc); }));
    U.modal({ title: "전체 문서", body: wrap, buttons: [{ label: "닫기", value: "close" }] });
  };

  /* =====================================================================
     홈 대시보드
     ===================================================================== */
  const renderHome = () => {
    const docs = visibleDocs().filter(inYear);
    const now = new Date();
    const month = docs.filter((d) => {
      const dt = new Date(d.created_at || d.updated_at);
      return dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
    });
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const week = docs.filter((d) => d.updated_at && new Date(d.updated_at).getTime() >= weekAgo);
    const pub = docs.filter((d) => d.is_public);
    const counts = {};
    docs.forEach((d) => { counts[d.category] = (counts[d.category] || 0) + 1; });
    const maxCount = Math.max(1, ...Object.values(counts));
    const today = new Date();
    const yo = ["일", "월", "화", "수", "목", "금", "토"][today.getDay()];

    $("#viewHome").innerHTML = `
      <div class="home-hero">
        <div>
          <h1>성애원 아동자치회 문서 보관함</h1>
          <p>${today.getFullYear()}년 ${today.getMonth() + 1}월 ${today.getDate()}일 (${yo}) · 2027 성애원 아동자치회 문서 보관함입니다.</p>
          <div class="hero-actions">
            <button class="btn white" data-ha="upload"><svg class="ic"><use href="#i-upload"/></svg>문서 올리기</button>
            <button class="btn" data-ha="all"><svg class="ic"><use href="#i-archive"/></svg>전체 문서 보기</button>
          </div>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat-card"><span class="lab"><svg class="ic"><use href="#i-doc"/></svg>전체 문서</span><b>${docs.length}<small>개</small></b></div>
        <div class="stat-card blue"><span class="lab"><svg class="ic"><use href="#i-plus"/></svg>이번 달 올림</span><b>${month.length}<small>개</small></b></div>
        <div class="stat-card warn"><span class="lab"><svg class="ic"><use href="#i-refresh"/></svg>최근 7일</span><b>${week.length}<small>개</small></b></div>
        <div class="stat-card ok"><span class="lab"><svg class="ic"><use href="#i-globe"/></svg>공개 문서</span><b>${pub.length}<small>개</small></b></div>
      </div>

      <div class="home-grid">
        <div>
          <div class="panel-card">
            <div class="panel-card-head"><svg class="ic"><use href="#i-clock"/></svg>최근 올린 문서<span class="spacer"></span><button class="link-btn" data-ha="recent">전체 보기 ›</button></div>
            <div class="panel-card-body">
              ${docs.slice(0, 10).map((d) => {
                const f = fileInfo(d);
                return `<button class="mini-doc" data-doc="${d.id}">
                  <span class="f-ico ${f.kind}"><svg class="ic"><use href="#${iconOfKind(f.kind)}"/></svg></span>
                  <span class="md-txt"><span class="md-title">${U.esc(f.name)}</span>
                  <span class="md-sub">${cat(d.category).short}${d.author_name ? " · " + U.esc(d.author_name) : ""} · ${U.koDate(d.created_at || d.updated_at)}</span></span>
                  ${d.is_public ? '<span class="badge-public">공개</span>' : ""}
                </button>`;
              }).join("") || `<p class="hint" style="padding:8px 6px;margin:0">아직 올린 문서가 없습니다. 오른쪽 위 <b>문서 올리기</b>로 파일을 올려 보세요.</p>`}
            </div>
          </div>
        </div>
        <div>
          <div class="panel-card">
            <div class="panel-card-head"><svg class="ic"><use href="#i-folder"/></svg>분류별 문서 현황</div>
            <div class="panel-card-body cat-bars">
              ${visibleCats().map((c) => `
                <div class="cat-bar">
                  <span class="cbl" title="${U.esc(c.name)}">${c.id}. ${U.esc(c.short)}</span>
                  <span class="cbt"><i style="width:${Math.round(((counts[c.id] || 0) / maxCount) * 100)}%"></i></span>
                  <span class="cbn">${counts[c.id] || 0}</span>
                </div>`).join("")}
            </div>
          </div>
        </div>
      </div>`;
  };

  /* =====================================================================
     폴더별 문서 목록
     ===================================================================== */
  const docsInView = () => {
    let rows = visibleDocs().filter(inYear);
    if (S.query) {
      const q = S.query.toLowerCase();
      return rows.filter((d) => matchesQuery(d, q));
    }
    if (S.categoryId === 0) return rows;
    rows = rows.filter((d) => d.category === Number(S.categoryId));
    if (S.folderId) {
      const f = findFolder(S.folderId);
      if (f) {
        if (S.includeSub) {
          const ids = folderDescendants(S.folderId);
          rows = rows.filter((d) => d.folder_id && ids.has(d.folder_id));
        } else {
          rows = rows.filter((d) => d.folder_id === S.folderId);
        }
      }
    }
    return rows;
  };

  const matchesQuery = (d, q) => {
    const f = fileInfo(d);
    const folder = d.folder_id ? findFolder(d.folder_id) : null;
    const hay = [f.name, d.title, d.author_name, d.doc_type, cat(d.category).name, cat(d.category).short, folder ? folder.name : "", f.ext, f.label].join(" ").toLowerCase();
    return hay.includes(q);
  };

  const fileRowHTML = (d) => {
    const f = fileInfo(d);
    const c = cat(d.category);
    const folder = d.folder_id ? findFolder(d.folder_id) : null;
    const sub = [c.short, folder ? folder.name : null].filter(Boolean).join(" › ");
    const staff = store.isStaff();
    return `<div class="file-row" data-doc="${d.id}" role="button" tabindex="0" title="눌러서 미리보기">
      <span class="fr-name">
        <span class="f-ico ${f.kind}"><svg class="ic"><use href="#${iconOfKind(f.kind)}"/></svg></span>
        <span class="fr-name-txt">
          <b class="fr-title">${U.esc(f.name)}</b>
          <em class="fr-sub">${U.esc(sub)}${d.is_public ? ` <span class="badge-public">공개</span>` : ""}</em>
        </span>
      </span>
      <span class="ftc-ext"><span class="ext-chip ${f.kind}">${U.esc(f.label)}</span></span>
      <span class="ftc-size">${f.uploaded ? U.bytes(f.size) : "HTML 문서"}</span>
      <span class="ftc-who">${U.esc(d.author_name || "-")}</span>
      <span class="ftc-date">${U.koDate(d.created_at || d.updated_at)}</span>
      <span class="ftc-act">
        <button class="mini" data-act="preview" title="미리보기"><svg class="ic"><use href="#i-eye"/></svg>미리보기</button>
        <button class="mini" data-act="download" title="원본 다운로드"><svg class="ic"><use href="#i-download"/></svg>다운로드</button>
        ${staff ? `<button class="mini ico" data-act="move" title="폴더 이동" aria-label="폴더 이동"><svg class="ic"><use href="#i-move"/></svg></button>
        <button class="mini ico" data-act="rename" title="이름 변경" aria-label="이름 변경"><svg class="ic"><use href="#i-pencil"/></svg></button>
        <button class="mini ico danger" data-act="delete" title="삭제" aria-label="삭제"><svg class="ic"><use href="#i-trash"/></svg></button>` : ""}
      </span>
    </div>`;
  };

  const renderList = () => {
    const box = $("#viewList");
    if (!box) return;
    const searching = !!S.query;
    const allMode = !searching && S.categoryId === 0;
    const c = allMode ? null : cat(S.categoryId || 1);
    const folder = (!searching && !allMode && S.folderId) ? findFolder(S.folderId) : null;
    const rows = docsInView();
    const totalSize = rows.reduce((n, d) => n + fileInfo(d).size, 0);

    let icon = "i-folder-open";
    let titleHTML;
    let subHTML;
    if (searching) {
      icon = "i-search";
      titleHTML = `‘${U.esc(S.query)}’ 검색 결과`;
      subHTML = `전체 분류에서 제목·올린 사람·폴더 이름으로 찾았습니다 · <b>${rows.length}</b>개 파일`;
    } else if (allMode) {
      icon = "i-archive";
      titleHTML = "전체 문서";
      subHTML = `모든 분류의 파일을 한 번에 봅니다 · <b>${rows.length}</b>개 파일${totalSize ? " · " + U.bytes(totalSize) : ""}`;
    } else if (folder) {
      icon = "i-folder-open";
      const chain = folderChain(folder.id);
      titleHTML = `${c.id}. ${U.esc(c.short)} <span class="crumb-sep">›</span> <span class="crumb-leaf">${U.esc(folder.name)}</span>`;
      subHTML = `${chain.map((f) => U.esc(f.name)).join(" › ")} · <b>${rows.length}</b>개 파일${totalSize ? " · " + U.bytes(totalSize) : ""}`;
    } else {
      icon = c.icon;
      titleHTML = `${c.id}. ${U.esc(c.name)}`;
      subHTML = `${U.esc(c.desc)}${rows.length ? " · <b>" + rows.length + "</b>개 파일" : ""}${totalSize ? " · " + U.bytes(totalSize) : ""}`;
    }

    /* 하위 폴더 탭 (탭마다 바로 삭제할 수 있는 작은 휴지통 버튼) */
    let tabs = "";
    if (!searching && !allMode) {
      const rootTabs = folder ? store.foldersOf(c.id, folder.id) : store.foldersOf(c.id, null);
      const totalInCat = store.docIndex.filter((d) => d.category === c.id && inYear(d)).length;
      const folderTab = (f) => `<span class="hub-tab-wrap">
          <button class="hub-tab" data-folder="${f.id}"><svg class="ic"><use href="#i-folder"/></svg>${U.esc(f.name)}<span class="tab-n">${countInFolder(c.id, f.id)}</span></button>
          ${store.isStaff() ? `<button type="button" class="hub-tab-del" data-fdel-folder="${f.id}" title="${U.esc(f.name)} 폴더 삭제" aria-label="${U.esc(f.name)} 폴더 삭제"><svg class="ic"><use href="#i-trash"/></svg></button>` : ""}
        </span>`;
      tabs += folder
        ? `<button class="hub-tab" data-folder="${folder.parent_id || ""}"><svg class="ic"><use href="#i-chevron-left"/></svg>${folder.parent_id ? "상위 폴더" : "분류 전체"}</button>`
        : `<button class="hub-tab active" data-folder="">전체 <span class="tab-n">${totalInCat}</span></button>`;
      if (!folder) {
        tabs += rootTabs.map(folderTab).join("");
      } else {
        if (rootTabs.length) tabs += `<span class="hub-tab" style="pointer-events:none;background:transparent;border-style:dashed;color:var(--muted-2)">하위 폴더 ${rootTabs.length}</span>`;
        tabs += rootTabs.map(folderTab).join("");
      }
    }

    /* 놓기 안내 */
    let dropDest;
    if (allMode) dropDest = "‘자치회의록(1번)’ 분류";
    else if (folder) dropDest = `‘${folder.name}’ 폴더`;
    else dropDest = `‘${c.short}’ 분류`;
    const dropNote = `<div class="drop-note"><svg class="ic"><use href="#i-upload"/></svg><span>파일을 이 화면으로 끌어다 놓으면 <b>${U.esc(dropDest.replace(/^‘|’/g, ""))}</b>에 바로 저장됩니다.</span></div>`;

    const hasKids = folder && store.foldersOf(c.id, folder.id).length > 0;
    const toolbar = (folder || rows.length) ? `<div class="list-toolbar">
        ${folder ? `<label class="switch"><input type="checkbox" id="chkIncludeSub"${S.includeSub ? " checked" : ""}><span>하위 폴더 포함</span></label>` : ""}
        <span class="spacer"></span>
        <span class="list-count">파일 <b>${rows.length}</b>개${totalSize ? " · 총 용량 <b>" + U.bytes(totalSize) + "</b>" : ""}</span>
      </div>` : "";

    let listHTML;
    if (rows.length) {
      listHTML = `<div class="file-table">
        <div class="ft-head">
          <span>파일명</span><span>형식</span><span>용량</span><span>올린 사람</span><span>올린 날짜</span><span style="text-align:right">미리보기 · 관리</span>
        </div>
        ${rows.map(fileRowHTML).join("")}
      </div>`;
    } else if (!searching && allMode && visibleCats().length === 0) {
      /* 빈 상태 — 분류가 하나도 없을 때 첫 분류를 만들 수 있는 안내 */
      listHTML = `<div class="empty-panel empty-cats">
        <span class="ep-ico"><svg class="ic"><use href="#i-folder-open"/></svg></span>
        <b>아직 문서 분류가 없습니다</b>
        <p>왼쪽 <b>문서 분류</b> 옆 <b>+</b> 버튼이나 아래 <b>새 분류 만들기</b>로 첫 분류를 만들어 보세요.<br>분류를 만든 뒤 그 안에 폴더를 만들고 문서를 올릴 수 있습니다.</p>
        <div class="empty-acts">
          <button class="btn primary" id="emptyNewCategory"><svg class="ic"><use href="#i-plus"/></svg>새 분류 만들기</button>
          ${store.hiddenCats.length ? `<button class="btn" id="emptyRestoreCats">↩ 삭제한 분류 복구 (${store.hiddenCats.length})</button>` : ""}
        </div>
      </div>`;
    } else {
      const emptyTitle = searching ? "검색 결과가 없습니다" : "이 곳에는 아직 문서가 없습니다";
      const emptyDesc = searching
        ? "다른 검색어를 넣거나 왼쪽에서 분류·폴더를 눌러 보세요."
        : "파일을 이 화면으로 끌어다 놓거나 아래 <b>문서 올리기</b> 버튼으로 첫 파일을 올려 보세요.";
      listHTML = `<div class="empty-panel">
        <span class="ep-ico"><svg class="ic"><use href="#i-upload"/></svg></span>
        <b>${emptyTitle}</b>
        ${emptyDesc}
        ${searching ? "" : `<div><button class="btn primary" id="emptyUpload"><svg class="ic"><use href="#i-upload"/></svg>문서 올리기</button></div>`}
      </div>`;
    }

    box.innerHTML = `
      <div class="list-head">
        <span class="hub-ico"><svg class="ic"><use href="#${icon}"/></svg></span>
        <div>
          <h1>${titleHTML}</h1>
          <p>${subHTML}</p>
        </div>
        <div class="hub-actions">
          ${!searching && !allMode && store.isStaff() ? (folder
            ? `<button class="btn" id="listFolderRename"><svg class="ic"><use href="#i-pencil"/></svg>이름 변경</button>
               <button class="btn danger" id="listFolderDelete"><svg class="ic"><use href="#i-trash"/></svg>폴더 삭제</button>`
            : `<button class="btn danger" id="listCatDelete"><svg class="ic"><use href="#i-trash"/></svg>분류 삭제</button>`) : ""}
          ${!searching && !allMode && store.isActive() && store.isStaff() ? `<button class="btn" id="listNewFolder"><svg class="ic"><use href="#i-plus"/></svg>새 폴더</button>` : ""}
          <button class="btn primary" id="listUpload"><svg class="ic"><use href="#i-upload"/></svg>문서 올리기</button>
        </div>
      </div>
      ${tabs ? `<div class="hub-tabs">${tabs}</div>` : ""}
      ${dropNote}
      ${toolbar}
      ${listHTML}`;
  };

  /* =====================================================================
     업로드 (직접 파일 올리기 · 드래그 앤 드롭)
     ===================================================================== */
  let pickCb = null;
  const pickFiles = (cb) => {
    const inp = $("#filePick");
    inp.value = "";
    pickCb = cb;
    inp.click();
  };

  /* 저장소 서버가 파일 크기 한도로 거부(413 Payload too large)하면 실제 서버 한도를 한국어로 안내한다 */
  const isSizeLimitError = (e) => {
    const txt = `${(e && e.status) || ""} ${(e && e.statusCode) || ""} ${(e && e.code) || ""} ${(e && e.message) || ""}`;
    return /413|EntityTooLarge|Payload too large|maximum allowed size|exceeded the maximum/i.test(txt);
  };
  const uploadErrorText = (e, file) => {
    if (isSizeLimitError(e)) {
      return `‘${file.name}’(${U.bytes(file.size)})은(는) 저장소 서버가 한 번에 받을 수 있는 최대 크기(현재 플랜 전역 한도 50MB)를 넘어 올릴 수 없습니다.`;
    }
    return (e && e.message) || "";
  };

  const uploadBatch = async (files, { category, folderId = null, isPublic = false, modalBody = null } = {}) => {
    if (!canManage(category)) { U.toast("이 분류에 파일을 올릴 권한이 없습니다."); return 0; }
    const rows = modalBody ? Array.from(modalBody.querySelectorAll(".up-file")) : [];
    const setRow = (i, cls, text) => {
      if (!modalBody) return;
      const el = modalBody.querySelector(`.up-file[data-i="${i}"]`);
      if (!el) return;
      el.className = "up-file" + (cls ? " " + cls : "");
      const st = el.querySelector(".upf-state"); if (st) st.textContent = text;
    };
    let ok = 0, fail = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        setRow(i, "", "올리는 중…");
        if (!modalBody) U.toast(`(${i + 1}/${files.length}) ‘${file.name}’ 올리는 중…`);
        await store.uploadDocFile(file, { category, folderId, isPublic });
        setRow(i, "done", "완료");
        ok++;
      } catch (e) {
        console.warn("upload", e);
        fail++;
        const sizeErr = isSizeLimitError(e);
        setRow(i, "error", sizeErr ? "용량 초과" : "실패");
        U.toast(`‘${file.name}’ 올리기 실패: ${uploadErrorText(e, file)}`, "error");
      }
    }
    await store.loadDocIndex();
    renderTree();
    renderRecent();
    if (ok && !fail) U.toast(`${ok}개 파일을 올렸습니다.`);
    else if (ok && fail) U.toast(`${ok}개 올림 · ${fail}개 실패`, "warn");
    return { ok, fail };
  };

  const openUploadModal = (preset = {}) => {
    const uploadCats = visibleCats();
    if (!uploadCats.length) {
      U.toast("문서를 올릴 수 있는 분류가 없습니다. 왼쪽 분류 목록 아래 ‘삭제한 분류 복구’로 분류를 되살려 주세요.", "warn");
      return;
    }
    let catId = Number(preset.category || S.categoryId || uploadCats[0].id);
    if (!uploadCats.find((c) => c.id === catId)) catId = uploadCats[0].id;
    let folderId = preset.folderId !== undefined ? (preset.folderId || null) : (S.folderId || null);
    const pf = folderId ? findFolder(folderId) : null;
    if (!pf || Number(pf.category) !== catId) folderId = null;

    const picked = [];
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <div class="dropzone" id="upDrop" tabindex="0">
        <div class="dz-ico"><svg class="ic"><use href="#i-upload"/></svg></div>
        <b>파일을 여기로 끌어다 놓거나 눌러서 선택하세요</b>
        <span>여러 파일을 한 번에 올릴 수 있습니다</span>
      </div>
      <div class="format-list">
        <span class="format-chip"><b>PDF</b> pdf</span>
        <span class="format-chip"><b>한글</b> hwp·hwpx</span>
        <span class="format-chip"><b>워드</b> doc·docx</span>
        <span class="format-chip"><b>엑셀</b> xls·xlsx·csv</span>
        <span class="format-chip"><b>PPT</b> ppt·pptx</span>
        <span class="format-chip"><b>이미지</b> png·jpg·webp</span>
        <span class="format-chip"><b>텍스트</b> txt·md</span>
        <span class="format-chip"><b>압축</b> zip</span>
      </div>
      <div class="up-files" id="upFiles"></div>
      <label class="form-label">저장할 분류</label>
      <select class="input" id="upCat">${uploadCats.map((c) => `<option value="${c.id}"${c.id === catId ? " selected" : ""}>${c.id}. ${U.esc(c.name)}</option>`).join("")}</select>
      <label class="form-label">하위 폴더 <span class="hint">(비우면 분류 바로 아래에 저장)</span></label>
      <select class="input" id="upFolder"></select>
      <div class="up-new-folder" id="upNewFolderRow" hidden>
        <input class="input" id="upNewFolderName" placeholder="새 폴더 이름 (예: 2027년 1분기)">
        <button type="button" class="btn sm" id="upNewFolderOk">만들기</button>
      </div>
      <div class="row gap" style="margin-top:2px"><button type="button" class="btn sm" id="upNewFolderToggle"><svg class="ic"><use href="#i-plus"/></svg>새 폴더 만들기</button></div>`;

    const fillFolders = (selected) => {
      const sel = body.querySelector("#upFolder");
      sel.innerHTML = `<option value="">(폴더 없음 — 분류 바로 아래)</option>` +
        folderOptionsHTML(Number(body.querySelector("#upCat").value), { includeRoot: false, selected: selected || "" });
    };
    fillFolders(folderId || "");

    const renderPicked = () => {
      const box = body.querySelector("#upFiles");
      box.innerHTML = picked.map((f, i) => {
        const ext = extOf(f.name);
        const kind = kindOfExt(ext);
        return `<div class="up-file" data-i="${i}">
          <span class="f-ico ${kind}"><svg class="ic"><use href="#${iconOfKind(kind)}"/></svg></span>
          <span class="upf-txt"><b>${U.esc(f.name)}</b><em>${U.bytes(f.size)} · ${ext ? ext.toUpperCase() : "FILE"}</em></span>
          <span class="upf-state">대기</span>
          <button type="button" class="mini danger" data-up-remove="${i}">빼기</button>
        </div>`;
      }).join("");
      box.querySelectorAll("[data-up-remove]").forEach((b) => b.addEventListener("click", () => {
        picked.splice(Number(b.dataset.upRemove), 1);
        renderPicked();
      }));
    };

    const addFiles = (fileList) => {
      Array.from(fileList || []).forEach((f) => {
        if (!picked.some((p) => p.name === f.name && p.size === f.size && p.lastModified === f.lastModified)) picked.push(f);
      });
      renderPicked();
    };

    const dz = body.querySelector("#upDrop");
    dz.addEventListener("click", () => pickFiles(addFiles));
    dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickFiles(addFiles); } });
    ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.add("drag"); }));
    dz.addEventListener("dragleave", (e) => { e.preventDefault(); dz.classList.remove("drag"); });
    dz.addEventListener("drop", (e) => {
      e.preventDefault(); e.stopPropagation(); dz.classList.remove("drag");
      addFiles(e.dataTransfer && e.dataTransfer.files);
    });

    body.querySelector("#upCat").addEventListener("change", () => fillFolders(""));
    body.querySelector("#upNewFolderToggle").addEventListener("click", () => {
      const row = body.querySelector("#upNewFolderRow");
      row.hidden = !row.hidden;
      if (!row.hidden) body.querySelector("#upNewFolderName").focus();
    });
    body.querySelector("#upNewFolderOk").addEventListener("click", async () => {
      const name = body.querySelector("#upNewFolderName").value.trim();
      if (!name) { U.toast("새 폴더 이름을 입력해 주세요."); return; }
      const cid = Number(body.querySelector("#upCat").value);
      if (!store.canWriteCategory(cid)) { U.toast("그 분류에 폴더를 만들 권한이 없습니다."); return; }
      const parent = body.querySelector("#upFolder").value || null;
      try {
        const created = await store.createFolder(cid, name, parent);
        await store.loadFolders();
        renderTree();
        fillFolders(created.id);
        body.querySelector("#upNewFolderName").value = "";
        body.querySelector("#upNewFolderRow").hidden = true;
        U.toast(`‘${name}’ 폴더를 만들었습니다.`);
      } catch (e) { U.toast("폴더 생성 실패: " + e.message, "error"); }
    });

    U.modal({
      title: "문서 올리기",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "올리기", primary: true, value: "upload", onClick: async () => {
            if (!picked.length) { U.toast("올릴 파일을 먼저 선택해 주세요."); return false; }
            const category = Number(body.querySelector("#upCat").value);
            const folder = body.querySelector("#upFolder").value || null;
            const isPublic = false;
            if (!store.canWriteCategory(category)) { U.toast("그 분류에 올릴 권한이 없습니다."); return false; }
            const res = await uploadBatch(picked, { category, folderId: folder, isPublic, modalBody: body });
            if (res.ok > 0) {
              S.query = "";
              const gs = $("#globalSearch"); if (gs) gs.value = "";
              const bs = $("#btnSearchClear"); if (bs) bs.hidden = true;
              S.categoryId = category;
              S.folderId = folder;
              if (folder) openFolderChain(folder);
              saveLoc();
              renderTree(); renderRecent();
              setView("list");
              renderList();
              if (window.innerWidth < 900) setMobileTab("doc");
              U.closeModal();
            }
            return false;
          } }
      ]
    });
  };

  const dropDestInfo = () => {
    if (S.categoryId === 0) return { category: 1, folderId: null, label: "자치회의록(1번) 분류" };
    const c = cat(S.categoryId || 1);
    const folder = S.folderId ? findFolder(S.folderId) : null;
    if (S.query) return { category: c.id, folderId: null, label: `${c.short} 분류` };
    if (folder && folder.category === c.id) return { category: c.id, folderId: folder.id, label: `‘${folder.name}’ 폴더` };
    return { category: c.id, folderId: null, label: `‘${c.short}’ 분류` };
  };

  const handleGlobalDrop = async (files) => {
    if (!files.length) return;
    const dest = dropDestInfo();
    if (!store.canWriteCategory(dest.category)) { U.toast("이 분류에 파일을 올릴 권한이 없습니다."); return; }
    const res = await uploadBatch(files, { category: dest.category, folderId: dest.folderId, isPublic: false });
    if (res.ok > 0) {
      if (S.view !== "list" || S.query) {
        S.query = "";
        const gs = $("#globalSearch"); if (gs) gs.value = "";
        const bs = $("#btnSearchClear"); if (bs) bs.hidden = true;
        S.categoryId = dest.category; S.folderId = dest.folderId;
        saveLoc();
        setView("list");
      }
      renderTree(); renderRecent(); renderList();
    }
  };

  const isFileDrag = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf("Files") >= 0);
  const showDropHint = (on, text) => {
    const el = $("#dropHint");
    if (el) el.hidden = !on;
    document.body.classList.toggle("dragover-file", !!on);
    const t = $("#dropHintText");
    if (t && text) t.textContent = text;
  };
  const dropHintText = () => {
    const dest = dropDestInfo();
    return `${dest.label}에 원본 파일을 저장합니다`;
  };

  const bindFileDrop = () => {
    let depth = 0;
    const onDragIn = (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = "copy"; } catch (err) { /* 무시 */ }
      if (e.type === "dragenter") depth++;
      if ($("#modalBackdrop").hidden) showDropHint(true, dropHintText());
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
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (!$("#modalBackdrop").hidden) return; /* 업로드 창 안의 드롭 영역이 처리 */
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) { U.toast("파일을 끌어다 놓아 주세요."); return; }
      await handleGlobalDrop(files);
    });
  };

  /* =====================================================================
     미리보기 (읽기 전용) · 원본 다운로드
     ===================================================================== */
  const cleanLegacyHTML = (html) => {
    const div = document.createElement("div");
    div.innerHTML = html || "";
    div.querySelectorAll("script,iframe,object,embed,link,meta,form").forEach((n) => n.remove());
    div.querySelectorAll("*").forEach((el) => {
      Array.from(el.attributes).forEach((a) => {
        const n = a.name.toLowerCase();
        if (n.startsWith("on")) el.removeAttribute(a.name);
        else if ((n === "href" || n === "src") && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
      });
    });
    return div.innerHTML;
  };

  const closePreview = (opts = {}) => {
    if (S.previewCleanup) { try { S.previewCleanup(); } catch (e) { /* 무시 */ } S.previewCleanup = null; }
    if (S.previewUrl) { try { URL.revokeObjectURL(S.previewUrl); } catch (e) { /* 무시 */ } S.previewUrl = null; }
    if (opts.keepOverlay) return;
    const ov = $("#previewOverlay");
    if (ov) ov.hidden = true;
    const body = $("#previewBody");
    if (body) body.innerHTML = "";
    S.previewDoc = null;
  };

  const unsupportedMsg = (ext) => {
    if (ext === "hwp") return "이 한글 문서의 내용을 읽지 못했습니다(암호 설정·손상·지원되지 않는 아주 오래된 형식). 원본을 내려받아 한글에서 확인해 주세요.";
    if (ext === "xls") return "이 엑셀 문서의 내용을 읽지 못했습니다. 원본을 내려받아 확인해 주세요.";
    if (["ppt", "pptx"].includes(ext)) return "파워포인트 파일은 브라우저에서 바로 미리 볼 수 없습니다. 원본을 내려받아 확인해 주세요.";
    if (ext === "doc") return "구형 워드(.doc) 파일은 브라우저에서 바로 미리 볼 수 없습니다. 원본을 내려받아 확인해 주세요.";
    if (ext === "zip") return "압축(zip) 파일은 미리보기를 지원하지 않습니다. 원본을 내려받아 압축을 풀어 확인해 주세요.";
    return "이 형식은 브라우저에서 바로 미리 볼 수 없습니다. 원본 파일을 내려받아 확인해 주세요.";
  };

  const showUnsupported = (doc, f, reason) => {
    const body = $("#previewBody");
    if (!body) return;
    body.innerHTML = `<div class="pv-unsupported">
      <span class="pv-big-ico ${f.kind}">${U.esc(f.label)}</span>
      <b>${U.esc(f.name)}</b>
      <div class="pv-info-row">
        <span>형식 ${U.esc(f.label)}</span>
        ${f.size ? `<span>용량 ${U.bytes(f.size)}</span>` : ""}
        <span>올린 날 ${U.koDate(doc.created_at || doc.updated_at)}</span>
      </div>
      <p>${U.esc(reason || unsupportedMsg(f.ext))}</p>
      <button class="btn primary" id="pvUnsupDl"><svg class="ic"><use href="#i-download"/></svg>원본 다운로드</button>
    </div>`;
    const b = $("#pvUnsupDl");
    if (b) b.addEventListener("click", () => downloadDoc(doc));
  };

  /* ---------- PDF: pdf.js로 각 쪽을 고해상도 캔버스로 그려 PC·모바일 모두 표·양식 그대로 ---------- */
  const renderPdfPreview = async (blob, doc, f, body, isCurrent) => {
    await window.Importer.ensurePdf();
    const lib = window.pdfjsLib;
    if (!lib) throw new Error("PDF 뷰어를 불러오지 못했습니다.");
    lib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.js", document.baseURI).href;
    const data = new Uint8Array(await blob.arrayBuffer());
    const pdf = await lib.getDocument({ data, isEvalSupported: false }).promise;
    if (!isCurrent()) { try { pdf.destroy(); } catch (e) { /* 무시 */ } return; }
    const total = pdf.numPages;
    const STEP = 20;
    let rendered = 0;
    let disposed = false;
    let seq = 0;
    let activeTask = null;
    let resizeTimer = null;

    body.innerHTML = `<div class="pv-pdf-view">
      <div class="pv-pdf-bar">
        <span class="pv-pdf-count" id="pvPdfCount">1 / ${total}쪽</span>
        <span class="pv-pdf-note">문서 원본을 그대로 그립니다 · 화면 폭에 자동 맞춤</span>
      </div>
      <div class="pv-pdf-scroll" id="pvPdfScroll">
        <div class="pv-pdf-pages" id="pvPdfPages"></div>
        <div class="pv-pdf-foot"><button class="btn sm" id="pvPdfMore" hidden></button></div>
      </div>
    </div>`;
    const scrollEl = body.querySelector("#pvPdfScroll");
    const pagesEl = body.querySelector("#pvPdfPages");
    const moreEl = body.querySelector("#pvPdfMore");
    const countEl = body.querySelector("#pvPdfCount");

    const stale = (mySeq) => disposed || mySeq !== seq;
    const updateMore = () => {
      if (disposed) return;
      if (rendered < total) { moreEl.hidden = false; moreEl.disabled = false; moreEl.textContent = `더 보기 (남은 ${total - rendered}쪽)`; }
      else moreEl.hidden = true;
    };
    const drawRange = async (from, to, mySeq) => {
      for (let n = from; n <= to; n++) {
        if (stale(mySeq)) return;
        const page = await pdf.getPage(n);
        if (stale(mySeq)) return;
        const hostW = Math.max(260, scrollEl.clientWidth || body.clientWidth || 800);
        const cssW = Math.max(220, Math.min(hostW - 24, 980));
        const base = page.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const vp = page.getViewport({ scale: (cssW / base.width) * dpr });
        const wrap = document.createElement("div");
        wrap.className = "pv-pdf-page";
        wrap.dataset.page = String(n);
        const canvas = document.createElement("canvas");
        canvas.className = "pv-pdf-canvas";
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        canvas.style.width = Math.floor(cssW) + "px";
        canvas.setAttribute("aria-label", `${n} / ${total}쪽`);
        const badge = document.createElement("span");
        badge.className = "pv-pdf-badge";
        badge.textContent = `${n} / ${total}`;
        wrap.appendChild(canvas);
        wrap.appendChild(badge);
        pagesEl.appendChild(wrap);
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        activeTask = page.render({ canvasContext: ctx, viewport: vp });
        try { await activeTask.promise; }
        catch (err) {
          activeTask = null;
          if (err && (err.name === "RenderingCancelledException" || /cancel/i.test(String(err.message || "")))) return;
          throw err;
        }
        activeTask = null;
        if (stale(mySeq)) return;
        rendered = n;
        countEl.textContent = `${Math.min(n, total)} / ${total}쪽`;
      }
      updateMore();
    };
    const startFromTop = async () => {
      seq++;
      const mySeq = seq;
      if (activeTask) { try { activeTask.cancel(); } catch (e) { /* 무시 */ } activeTask = null; }
      pagesEl.innerHTML = "";
      rendered = 0;
      countEl.textContent = `1 / ${total}쪽`;
      moreEl.hidden = true;
      await drawRange(1, Math.min(STEP, total), mySeq);
    };
    const onResize = () => {
      if (disposed) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (!disposed) startFromTop().catch((e) => console.warn("pdf resize", e)); }, 220);
    };
    const onMore = () => {
      if (disposed) return;
      moreEl.disabled = true;
      const mySeq = seq;
      drawRange(rendered + 1, Math.min(rendered + STEP, total), mySeq).catch((e) => { console.warn("pdf more", e); if (!disposed) moreEl.disabled = false; });
    };
    moreEl.addEventListener("click", onMore);
    window.addEventListener("resize", onResize);
    S.previewCleanup = () => {
      disposed = true;
      seq++;
      clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      if (activeTask) { try { activeTask.cancel(); } catch (e) { /* 무시 */ } activeTask = null; }
      try { pdf.destroy(); } catch (e) { /* 무시 */ }
    };
    await startFromTop();
  };

  /* ---------- HWP: 한글 바이너리(.hwp)를 브라우저에서 직접 읽어 표·양식 그대로 ---------- */
  const renderHwpPreview = async (blob, doc, f, body, isCurrent) => {
    if (!window.HwpViewer) throw new Error("한글 문서 뷰어를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!isCurrent()) return;
    const res = window.HwpViewer.render(bytes);
    if (!isCurrent()) return;
    if (!res || !res.html || !res.html.replace(/<p[^>]*>(&nbsp;)?<\/p>/g, "").trim()) {
      throw new Error("문서 본문을 읽지 못했습니다");
    }
    body.innerHTML = `<div class="pv-doc-scroll"><div class="preview-doc hwp-doc">${res.html}</div></div>`;
    const scroller = body.querySelector(".pv-doc-scroll");
    const wide = Array.from(body.querySelectorAll(".hwp-doc .hwp-tbl-wrap")).some((w) => w.scrollWidth - w.clientWidth > 4);
    if (wide && scroller) {
      const note = document.createElement("p");
      note.className = "hwp-side-note";
      note.textContent = "표가 화면보다 넓습니다. 표를 좌우로 넘겨서 볼 수 있어요.";
      scroller.insertBefore(note, scroller.firstChild);
    }
  };

  /* ---------- 구형 엑셀(.xls): SheetJS를 그때만 불러와 시트 표로 ---------- */
  const ensureSheetJS = () => {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = new URL("vendor/xlsx.full.min.js", document.baseURI).href;
      s.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error("엑셀 변환기를 불러오지 못했습니다.")));
      s.onerror = () => reject(new Error("엑셀 변환기를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."));
      document.head.appendChild(s);
    });
  };

  const xlsSheets = (buffer) => {
    const XLSX = window.XLSX;
    const wb = XLSX.read(new Uint8Array(buffer), { type: "array", cellDates: false });
    const out = [];
    (wb.SheetNames || []).forEach((name) => {
      const ws = wb.Sheets[name];
      if (!ws) return;
      let html = XLSX.utils.sheet_to_html(ws, { editable: false, header: "", footer: "" });
      const m = /<table[^>]*>([\s\S]*)<\/table>/i.exec(html);
      const body = m ? m[1] : html;
      out.push({ name: name, html: `<p class="xls-sheet-name">${U.esc(name)}</p><table class="doc-table xls-table"><tbody>${body}</tbody></table>` });
    });
    return out;
  };

  /* ---------- XLSX: 시트 탭 전환 + 표 미리보기 ---------- */
  const renderXlsxPreview = async (doc, f, body, isCurrent) => {
    const blob = await store.downloadBlob(f.path);
    if (!isCurrent()) return;
    let sheets = [];
    if (f.ext === "xls") {
      await ensureSheetJS();
      if (!isCurrent()) return;
      sheets = xlsSheets(await blob.arrayBuffer());
    } else {
      const res = await window.Importer.parseXlsx(await blob.arrayBuffer());
      if (!isCurrent()) return;
      sheets = (res && res.sheets) || [];
    }
    if (!sheets.length) throw new Error("엑셀 문서에서 표시할 시트를 찾지 못했습니다.");
    body.innerHTML = `<div class="pv-doc-scroll"><div class="pv-xlsx">
      <div class="pv-xlsx-tabs" role="tablist" aria-label="엑셀 시트"></div>
      <div class="preview-doc pv-xlsx-doc" id="pvXlsxSheet"></div>
    </div></div>`;
    const scroller = body.querySelector(".pv-doc-scroll");
    const tabsEl = body.querySelector(".pv-xlsx-tabs");
    const sheetEl = body.querySelector("#pvXlsxSheet");
    tabsEl.innerHTML = sheets.map((s, i) =>
      `<button type="button" class="pv-xlsx-tab${i === 0 ? " active" : ""}" data-sheet="${i}" role="tab" aria-selected="${i === 0 ? "true" : "false"}">${U.esc(s.name || ("시트 " + (i + 1)))}</button>`).join("");
    const show = (i) => {
      const idx = Math.max(0, Math.min(sheets.length - 1, Number(i) || 0));
      tabsEl.querySelectorAll("button[data-sheet]").forEach((b) => {
        const on = Number(b.dataset.sheet) === idx;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      sheetEl.innerHTML = sheets[idx].html || "<p><br></p>";
      if (scroller) scroller.scrollTop = 0;
    };
    tabsEl.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-sheet]");
      if (!b || !tabsEl.contains(b)) return;
      show(Number(b.dataset.sheet));
    });
    show(0);
  };

  const renderPreviewBody = async (doc, f) => {
    const body = $("#previewBody");
    const isCurrent = () => S.previewDoc && S.previewDoc.id === doc.id;
    try {
      if (!f.uploaded) {
        body.innerHTML = `<div class="pv-doc-scroll"><div class="preview-doc legacy-html">${cleanLegacyHTML(doc.body_html || "")}</div></div>`;
        return;
      }
      if (f.ext === "pdf") {
        const blob = await store.downloadBlob(f.path);
        if (!isCurrent()) return;
        await renderPdfPreview(blob, doc, f, body, isCurrent);
        return;
      }
      if (PREVIEW_IMAGE_EXTS.includes(f.ext)) {
        const url = store.fileUrl(f.path);
        body.innerHTML = `<div class="pv-image-wrap"><img class="pv-image" src="${U.attr(url)}" alt="${U.attr(f.name)}"></div>`;
        const img = body.querySelector("img");
        if (img) img.addEventListener("error", () => { if (isCurrent()) showUnsupported(doc, f, "이미지를 불러오지 못했습니다. 원본을 내려받아 확인해 주세요."); });
        return;
      }
      if (f.ext === "hwp") {
        const blob = await store.downloadBlob(f.path);
        if (!isCurrent()) return;
        await renderHwpPreview(blob, doc, f, body, isCurrent);
        return;
      }
      if (f.ext === "xlsx" || f.ext === "xls") {
        await renderXlsxPreview(doc, f, body, isCurrent);
        if (!isCurrent()) return;
        return;
      }
      if (PREVIEW_TEXT_EXTS.includes(f.ext)) {
        const blob = await store.downloadBlob(f.path);
        if (!isCurrent()) return;
        const file = new File([blob], f.name, { type: f.mime || blob.type || "application/octet-stream" });
        const res = await window.Importer.parse(file);
        if (!isCurrent()) return;
        body.innerHTML = `<div class="pv-doc-scroll"><div class="preview-doc">${res.html}</div></div>`;
        return;
      }
      showUnsupported(doc, f);
    } catch (e) {
      console.warn("preview", e);
      if (isCurrent()) {
        const tooBig = /memory|allocation|array buffer|RangeError|Invalid string length/i.test(`${(e && e.name) || ""} ${(e && e.message) || ""}`);
        const prefix = tooBig ? "파일이 너무 커서 브라우저에서 미리보기를 열지 못했습니다. " : (e && e.message ? e.message + " · " : "");
        showUnsupported(doc, f, prefix + unsupportedMsg(f.ext));
      }
    }
  };

  const openPreview = async (id) => {
    let doc;
    try { doc = await store.getDoc(id); } catch (e) { U.toast("파일을 불러오지 못했습니다: " + e.message, "error"); return; }
    if (!doc || doc.deleted_at) { U.toast("파일을 찾을 수 없습니다."); return; }
    closePreview({ keepOverlay: true });
    S.previewDoc = doc;
    const f = fileInfo(doc);
    const ico = $("#pvIco");
    ico.className = "pv-ico f-ico " + f.kind;
    ico.innerHTML = `<svg class="ic"><use href="#${iconOfKind(f.kind)}"/></svg>`;
    $("#pvName").textContent = f.name;
    const c = cat(doc.category);
    const folder = doc.folder_id ? findFolder(doc.folder_id) : null;
    const metaParts = [
      [c.short, folder ? folder.name : null].filter(Boolean).join(" › "),
      f.uploaded ? U.bytes(f.size) : "HTML 문서",
      doc.author_name || "",
      U.koDate(doc.created_at || doc.updated_at)
    ].filter(Boolean);
    $("#pvMeta").textContent = metaParts.join(" · ") + (doc.is_public ? " · 공개" : "");

    const legacy = !f.uploaded;
    $("#pvDownloadLabel").textContent = legacy ? "HTML 다운로드" : "원본 다운로드";
    const legacyBox = $("#pvLegacyActions");
    if (legacy) {
      legacyBox.innerHTML = `<button class="btn sm" id="pvPrint"><svg class="ic"><use href="#i-print"/></svg>인쇄</button>
        <button class="btn sm" id="pvPdf"><svg class="ic"><use href="#i-pdf"/></svg>PDF로 저장</button>`;
      const bp = $("#pvPrint");
      if (bp) bp.addEventListener("click", () => printLegacy(doc));
      const bd = $("#pvPdf");
      if (bd) bd.addEventListener("click", () => {
        U.toast("인쇄 창에서 대상을 ‘PDF로 저장’으로 골라 주세요.");
        setTimeout(() => printLegacy(doc), 500);
      });
    } else legacyBox.innerHTML = "";

    $("#previewOverlay").hidden = false;
    $("#previewBody").innerHTML = `<div class="pv-loading"><i></i><span>미리보기를 준비하는 중…</span></div>`;
    await renderPreviewBody(doc, f);
  };

  const downloadDoc = async (doc) => {
    const d = doc || S.previewDoc;
    if (!d) return;
    const f = fileInfo(d);
    if (!f.uploaded) { downloadLegacyHTML(d); return; }
    try {
      U.toast(`‘${f.name}’ 내려받는 중…`);
      const blob = await store.downloadBlob(f.path);
      const a = document.createElement("a");
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = f.name;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      U.toast(`‘${f.name}’을(를) 내려받았습니다.`);
    } catch (e) {
      console.warn(e);
      U.toast("다운로드 실패: " + (e.message || ""), "error");
    }
  };

  const legacyStandaloneHTML = (doc) => `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<title>${U.esc(doc.title || "문서")}</title>
<style>
body{font-family:"Malgun Gothic","맑은 고딕","Noto Sans KR",sans-serif;font-size:11pt;line-height:1.7;margin:15mm 20mm;color:#111}
h1{text-align:center;font-size:18pt;margin:0 0 14pt;font-weight:800}
h2{font-size:12pt;background:#143764;color:#fff;padding:5pt 9pt;margin:13pt 0 6pt}
table.doc-table{border-collapse:collapse;width:100%;margin:8pt 0;table-layout:fixed}
table.doc-table th,table.doc-table td{border:1px solid #3A4654;padding:4pt 6pt;vertical-align:top;word-break:break-word}
table.doc-table th{background:#EEF2F7;text-align:center}
.doc-sign{margin-top:20pt;line-height:2}.doc-center{text-align:center}.doc-right{text-align:right}
.doc-table.mnt{border-collapse:collapse;table-layout:fixed;width:100%;font-size:9.5pt}
.doc-table.mnt td{border:1px solid #000;padding:2.5pt 4pt}
.doc-table.mnt .mnt-lab{background:#FAF3DB;font-weight:700;text-align:center}
.doc-table.mnt .mnt-vert,.doc-table.mnt .mnt-signh,.doc-table.mnt .mnt-th,.doc-table.mnt .mnt-title{background:#fff}
img{max-width:100%}
</style></head><body>${doc.body_html || ""}</body></html>`;

  const downloadLegacyHTML = (doc) => {
    const blob = new Blob([legacyStandaloneHTML(doc)], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = String(doc.title || "문서").replace(/[\\/:*?"<>|]/g, "_") + ".html";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    U.toast("HTML 문서로 내려받았습니다.");
  };

  const printLegacy = (doc) => {
    const root = $("#printRoot");
    root.innerHTML = `<div class="legacy-print">${doc.body_html || ""}</div>`;
    document.body.classList.add("printing");
    setTimeout(() => {
      try { window.print(); } catch (e) { console.warn(e); }
      setTimeout(() => { document.body.classList.remove("printing"); root.innerHTML = ""; }, 900);
    }, 150);
  };

  /* =====================================================================
     파일 관리: 이름 변경 · 폴더 이동 · 삭제
     ===================================================================== */
  const renameDoc = async (doc) => {
    const f = fileInfo(doc);
    const name = await U.prompt("새 파일 이름", { title: "이름 변경", value: f.name, okLabel: "저장" });
    if (!name || name === f.name) return;
    try {
      const meta = Object.assign({}, doc.meta || {});
      if (meta.file) meta.file = Object.assign({}, meta.file, { name });
      const saved = await store.saveDoc(doc.id, { title: name, meta });
      await store.updateAttachmentName(doc.id, name);
      await store.loadDocIndex();
      if (S.previewDoc && S.previewDoc.id === doc.id) {
        S.previewDoc = Object.assign({}, S.previewDoc, saved);
        $("#pvName").textContent = name;
      }
      renderTree(); renderRecent(); renderCurrent();
      U.toast("이름을 바꿨습니다.");
    } catch (e) { U.toast("이름 변경 실패: " + e.message, "error"); }
  };

  const moveDoc = async (doc) => {
    const mvCats = visibleCats();
    if (!mvCats.length) { U.toast("옮길 수 있는 분류가 없습니다."); return; }
    const catId = mvCats.some((c) => c.id === Number(doc.category)) ? Number(doc.category) : mvCats[0].id;
    const folderId = doc.folder_id || null;
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">분류</label>
      <select class="input" id="mvCat">${mvCats.map((c) => `<option value="${c.id}"${c.id === catId ? " selected" : ""}>${c.id}. ${U.esc(c.name)}</option>`).join("")}</select>
      <label class="form-label">폴더</label>
      <select class="input" id="mvFolder"></select>
      <p class="hint">‘${U.esc(fileInfo(doc).name)}’ 파일을 선택한 폴더로 옮깁니다. 원본 파일과 미리보기는 그대로 유지됩니다.</p>`;
    const fill = (cid, sel) => {
      body.querySelector("#mvFolder").innerHTML = `<option value="">(폴더 없음 — 분류 바로 아래)</option>` +
        folderOptionsHTML(cid, { includeRoot: false, selected: sel || "" });
    };
    fill(catId, folderId || "");
    body.querySelector("#mvCat").addEventListener("change", (e) => fill(Number(e.target.value), ""));
    U.modal({
      title: "폴더 이동", body,
      buttons: [
        { label: "취소", value: null },
        { label: "이동", primary: true, value: "ok", onClick: async () => {
            const category = Number(body.querySelector("#mvCat").value);
            const folder_id = body.querySelector("#mvFolder").value || null;
            if (!store.canWriteCategory(category)) { U.toast("그 분류로 옮길 권한이 없습니다."); return false; }
            try {
              const saved = await store.saveDoc(doc.id, { category, folder_id });
              await store.loadDocIndex();
              if (S.previewDoc && S.previewDoc.id === doc.id) S.previewDoc = Object.assign({}, S.previewDoc, saved);
              renderTree(); renderRecent(); renderCurrent();
              const destName = folder_id ? ((findFolder(folder_id) || {}).name || "폴더") : cat(category).short + " 바로 아래";
              U.toast(`‘${fileInfo(doc).name}’을(를) ‘${destName}’으로 옮겼습니다.`);
            } catch (e) { U.toast("이동 실패: " + e.message, "error"); }
          } }
      ]
    });
  };

  const deleteDoc = async (doc) => {
    const f = fileInfo(doc);
    const ok = await U.confirm(`‘${f.name}’ 파일을 삭제할까요?\n원본 파일도 함께 지워지며 되돌릴 수 없습니다.`, "삭제");
    if (!ok) return;
    try {
      const paths = [];
      if (f.path) paths.push(f.path);
      try {
        const atts = await store.listAttachments(doc.id);
        atts.forEach((a) => { if (a.storage_path) paths.push(a.storage_path); });
      } catch (e) { /* 무시 */ }
      try { await store.removeStoragePaths(paths); } catch (e) { console.warn("storage", e); }
      await store.deleteAttachmentRows(doc.id);
      const { error } = await store.sb.from("hub_documents").delete().eq("id", doc.id);
      if (error) await store.softDelete(doc.id); /* 최고 관리자가 아니면 휴지통 처리 */
      if (S.previewDoc && S.previewDoc.id === doc.id) closePreview();
      await store.loadDocIndex();
      renderTree(); renderRecent(); renderCurrent();
      U.toast("파일을 삭제했습니다.");
    } catch (e) { U.toast("삭제 실패: " + e.message, "error"); }
  };

  /* =====================================================================
     검색
     ===================================================================== */
  const applySearch = () => {
    const q = $("#globalSearch").value.trim();
    $("#btnSearchClear").hidden = !q;
    S.query = q;
    if (q) {
      setView("list");
      renderTree();
      renderList();
    } else {
      renderTree();
      renderCurrent();
    }
  };
  const doSearch = U.debounce(applySearch, 220);

  /* =====================================================================
     모바일 · 전역 이벤트
     ===================================================================== */
  const setView = (name) => {
    S.view = name === "home" ? "home" : "list";
    $("#viewHome").hidden = S.view !== "home";
    $("#viewList").hidden = S.view !== "list";
  };

  const setMobileTab = (tab) => {
    if (tab === "upload") { openUploadModal(); return; }
    document.body.dataset.mtab = tab;
    $$("#mobileTabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  };

  const EXPLORER_KEY = "hub.explorerCollapsed";
  const applyExplorer = (collapsed) => {
    const c = !!collapsed && window.innerWidth > 900;
    document.body.classList.toggle("explorer-collapsed", c);
    $("#explorer").hidden = c;
    $("#btnExplorerOpen").hidden = !c;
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

    /* 파일 선택기 (공용) */
    $("#filePick").addEventListener("change", () => {
      const files = Array.from($("#filePick").files || []);
      if (pickCb) { const cb = pickCb; pickCb = null; cb(files); }
    });

    /* 왼쪽 트리 밖: 최근 문서 클릭은 renderRecent에서 처리 */
    $("#yearFilter").addEventListener("change", (e) => {
      S.year = e.target.value;
      renderTree(); renderRecent(); renderCurrent();
      U.toast(S.year === "all" ? "모든 연도 문서를 봅니다." : S.year + "년 문서만 봅니다.");
    });

    $("#globalSearch").addEventListener("input", doSearch);
    $("#btnSearchClear").addEventListener("click", () => {
      $("#globalSearch").value = "";
      S.query = "";
      $("#btnSearchClear").hidden = true;
      renderTree(); renderCurrent();
    });

    /* 상단 버튼 */
    const goHome = () => { setView("home"); renderHome(); };
    $("#btnBrand").addEventListener("click", goHome);
    $("#btnHome").addEventListener("click", goHome);
    $("#btnTopUpload").addEventListener("click", () => openUploadModal());
    $("#btnAddRootFolder").addEventListener("click", () => {
      if (!visibleCats().length || S.categoryId === 0) { openNewCategoryDialog(); return; }
      openFolderDialog({ mode: "add", parentId: S.folderId || null });
    });
    $("#btnRecentMore").addEventListener("click", openRecentAll);

    /* 미리보기 */
    $("#pvClose").addEventListener("click", () => closePreview());
    $("#previewOverlay").addEventListener("click", (e) => { if (e.target === $("#previewOverlay")) closePreview(); });
    $("#pvDownload").addEventListener("click", () => downloadDoc(S.previewDoc));

    /* 모달 */
    $("#modalClose").addEventListener("click", U.closeModal);
    $("#modalBackdrop").addEventListener("click", (e) => { if (e.target === $("#modalBackdrop")) U.closeModal(); });

    /* 목록 화면 이벤트(위임) */
    $("#viewList").addEventListener("click", (e) => {
      const actBtn = e.target.closest("[data-act]");
      if (actBtn) {
        e.stopPropagation();
        const row = actBtn.closest(".file-row");
        const doc = row && store.docIndex.find((d) => d.id === row.dataset.doc);
        if (!doc) return;
        const act = actBtn.dataset.act;
        if (act === "preview") openPreview(doc.id);
        else if (act === "download") downloadDoc(doc);
        else if (act === "move") moveDoc(doc);
        else if (act === "rename") renameDoc(doc);
        else if (act === "delete") deleteDoc(doc);
        return;
      }
      const fdelBtn = e.target.closest("[data-fdel-folder]");
      if (fdelBtn) { e.stopPropagation(); openFolderDelete(findFolder(fdelBtn.dataset.fdelFolder)); return; }
      if (e.target.closest("#listFolderDelete")) { if (S.folderId) openFolderDelete(findFolder(S.folderId)); return; }
      if (e.target.closest("#listFolderRename")) { if (S.folderId) openFolderDialog({ mode: "edit", folder: findFolder(S.folderId) }); return; }
      if (e.target.closest("#listCatDelete")) { openCategoryDelete(S.categoryId); return; }
      const row = e.target.closest(".file-row");
      if (row && row.dataset.doc) { openPreview(row.dataset.doc); return; }
      if (e.target.closest("#listUpload") || e.target.closest("#emptyUpload")) { openUploadModal(); return; }
      if (e.target.closest("#emptyNewCategory")) { openNewCategoryDialog(); return; }
      if (e.target.closest("#emptyRestoreCats")) { openRestoreCats(); return; }
      if (e.target.closest("#listNewFolder")) { openFolderDialog({ mode: "add", parentId: S.folderId || null }); return; }
      const folderBtn = e.target.closest("[data-folder]");
      if (folderBtn && !e.target.closest(".folder-row")) { selectFolder(folderBtn.dataset.folder || null); return; }
    });
    $("#viewList").addEventListener("change", (e) => {
      if (e.target.id === "chkIncludeSub") { S.includeSub = e.target.checked; renderList(); }
    });
    $("#viewList").addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const row = e.target.closest(".file-row");
      if (row && e.target === row) { e.preventDefault(); openPreview(row.dataset.doc); }
    });

    /* 홈 화면 이벤트(위임) */
    $("#viewHome").addEventListener("click", (e) => {
      const a = e.target.closest("[data-ha]");
      if (a) {
        const v = a.dataset.ha;
        if (v === "upload") openUploadModal();
        else if (v === "all") selectCategory(0);
        else if (v === "recent") openRecentAll();
        return;
      }
      const row = e.target.closest("[data-doc]");
      if (row) openPreview(row.dataset.doc);
    });

    /* 분류 패널 접기/펼치기 */
    $("#btnExplorerCollapse").addEventListener("click", () => setExplorerCollapsed(true));
    $("#btnExplorerOpen").addEventListener("click", () => setExplorerCollapsed(false));
    applyExplorer(explorerPref());

    /* 모바일 하단 탭 */
    $$("#mobileTabs button").forEach((b) => b.addEventListener("click", () => setMobileTab(b.dataset.tab)));

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("#previewOverlay").hidden) closePreview();
      }
    });
    window.addEventListener("resize", U.debounce(() => { applyExplorer(explorerPref()); }, 200));
    setMobileTab("doc");
  };

  document.addEventListener("DOMContentLoaded", () => App.boot());
})();
