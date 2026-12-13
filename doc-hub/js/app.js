/* =============================================================
   화면 동작 (메뉴 · 문서 · 결재 · 첨부 · 이력 · 백업 · AI 연결)
   ============================================================= */
(function () {
  const $ = U.$;
  const $$ = U.$$;
  const CATS = window.HUB_CATEGORIES;
  const ROLES = window.HUB_ROLES;
  const STATUS = window.HUB_STATUS;

  const App = {
    state: {
      categoryId: 1,
      folderId: null,
      doc: null,
      searchResults: null,
      saving: false,
      lastSavedAt: null,
      aiKind: null,
      aiResult: null,
      canEdit: false,
      unsubscribe: null,
      remoteBannerShown: false
    }
  };
  window.App = App;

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
    renderCategories();
    renderRibbonActs();
    setStatusBadge(null);
    renderAuthState();

    try {
      await store.initAuth();
    } catch (e) { console.warn(e); }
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
      }
    } catch (e) {
      console.warn("데이터 로드", e);
    }
    renderCategories();
    renderFolders();
    renderDocList();
  };

  const restoreLastDoc = async () => {
    const lastId = localStorage.getItem("hub.lastDoc");
    if (!lastId) { showEmptyDoc(); return; }
    try {
      const d = await store.getDoc(lastId);
      if (d && !d.deleted_at) { App.state.categoryId = d.category; openDoc(d.id); return; }
    } catch (e) { /* 무시 */ }
    showEmptyDoc();
  };

  /* =====================================================================
     권한 · 인증 표시
     ===================================================================== */
  const renderAuthState = () => {
    const role = store.role();
    $("#roleBadge").textContent = store.isActive() ? store.roleLabel() : (store.session ? "승인 대기" : "게스트");
    $("#roleBadge").className = "role-badge role-" + role;
    $("#btnAuth").hidden = !!store.session;
    $("#btnLogout").hidden = !store.session;
    $("#btnAdmin").hidden = !store.isSuper();
    $("#btnAdmin").classList.toggle("admin-only", !store.isSuper());
    App.state.canEdit = store.isActive() && store.isStaff() && (!App.state.doc || store.canWriteCategory(App.state.doc.category));
    const pending = store.session && store.profile && store.profile.status === "pending";
    if (pending && !App.state.remoteBannerShown) {
      App.state.remoteBannerShown = true;
      U.toast("가입 승인 대기 중입니다. 관리자 승인 후 문서를 작성할 수 있습니다.", "warn");
    }
    applyPermissions();
    $$(".admin-only").forEach((n) => { n.hidden = !store.isSuper(); });
  };

  const applyPermissions = () => {
    const editable = store.isActive() && store.isStaff() &&
      (!App.state.doc || store.canWriteCategory(App.state.doc.category));
    const body = $("#docBody");
    body.contentEditable = editable ? "true" : "false";
    $("#docBody").classList.toggle("readonly", !editable);
    $$(".ribbon-tools button").forEach((b) => { b.disabled = !editable; });
    $("#docTitle").disabled = !editable;
    $("#chkPublic").disabled = !editable;
    const banner = $("#readonlyBanner");
    if (editable) {
      if (banner) banner.remove();
      return;
    }
    const msg = store.session
      ? (store.isActive()
        ? (store.isStaff() ? "회계 역할은 통장정리(6번) 분류만 작성할 수 있습니다. 이 문서는 읽기 전용입니다." : "일반 회원은 공개 문서를 열람할 수 있습니다. 작성은 승인된 임원만 가능합니다.")
        : "관리자 승인 후 작성할 수 있습니다.")
      : "게스트 열람 중입니다. 작성·결재는 로그인 후 이용할 수 있습니다. <button class='link' id='bannerLogin'>로그인</button>";
    if (!banner) {
      const el = U.el("div", { id: "readonlyBanner", class: "readonly-banner" });
      el.innerHTML = msg;
      $("#panelEditor").prepend(el);
      const bl = $("#bannerLogin");
      if (bl) bl.addEventListener("click", openAuthModal);
    } else {
      banner.innerHTML = msg;
      const bl = $("#bannerLogin");
      if (bl) bl.addEventListener("click", openAuthModal);
    }
  };

  /* =====================================================================
     분류 · 폴더 · 문서 목록
     ===================================================================== */
  const renderCategories = () => {
    const counts = {};
    store.docIndex.forEach((d) => { counts[d.category] = (counts[d.category] || 0) + 1; });
    $("#categoryList").innerHTML = CATS.map((c) => `
      <button class="cat${c.id === App.state.categoryId ? " active" : ""}" data-cat="${c.id}">
        <span class="cat-ico"><svg class="ic"><use href="#${c.icon}"/></svg></span>
        <span class="cat-text"><b>${c.id}. ${U.esc(c.name)}</b><em>${U.esc(c.sub)}</em></span>
        <span class="cat-count">${counts[c.id] || 0}</span>
      </button>`).join("");
    $$("#categoryList .cat").forEach((b) => b.addEventListener("click", () => {
      App.state.categoryId = Number(b.dataset.cat);
      App.state.folderId = null;
      App.state.searchResults = null;
      $("#globalSearch").value = "";
      $("#btnSearchClear").hidden = true;
      $("#searchPanel").hidden = true;
      renderCategories();
      renderFolders();
      renderDocList();
    }));
  };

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

  const renderFolders = () => {
    const cid = App.state.categoryId;
    const c = cat(cid);
    $("#treeTitle").textContent = `${c.short} 하위 폴더`;
    const countIn = (folderId) => {
      if (!folderId) return store.docIndex.filter((d) => d.category === cid).length;
      const ids = folderDescendants(folderId);
      return store.docIndex.filter((d) => d.category === cid && d.folder_id && ids.has(d.folder_id)).length;
    };
    const top = store.foldersOf(cid, null);
    const rows = [];
    rows.push(`<div class="tree-row tree-all${App.state.folderId === null ? " active" : ""}" data-folder="">
      <svg class="ic"><use href="#i-folder"/></svg><span class="tree-name">전체 문서</span><span class="tree-count">${countIn(null)}</span></div>`);
    const draw = (parentId, depth) => {
      store.foldersOf(cid, parentId).forEach((f) => {
        rows.push(`<div class="tree-row${App.state.folderId === f.id ? " active" : ""}" data-folder="${f.id}" style="padding-left:${8 + depth * 14}px">
          <svg class="ic"><use href="#i-folder"/></svg>
          <span class="tree-name">${U.esc(f.name)}</span>
          <span class="tree-count">${countIn(f.id)}</span>
          <span class="tree-tools">
            ${store.isStaff() ? `<button class="mini" data-fadd="${f.id}" title="하위 폴더 추가">+</button>
            <button class="mini" data-fren="${f.id}" title="이름 변경">✎</button>
            <button class="mini" data-fdel="${f.id}" title="삭제">✕</button>` : ""}
          </span>
        </div>`);
        if (depth < 1) draw(f.id, depth + 1);
      });
    };
    draw(null, 0);
    $("#folderTree").innerHTML = rows.join("");

    $$("#folderTree .tree-row").forEach((r) => r.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      App.state.folderId = r.dataset.folder || null;
      renderFolders();
      renderDocList();
    }));
    $$("#folderTree [data-fadd]").forEach((b) => b.addEventListener("click", () => addFolder(b.dataset.fadd)));
    $$("#folderTree [data-fren]").forEach((b) => b.addEventListener("click", () => renameFolder(b.dataset.fren)));
    $$("#folderTree [data-fdel]").forEach((b) => b.addEventListener("click", () => removeFolder(b.dataset.fdel)));
  };

  const addFolder = async (parentId) => {
    const name = await U.prompt("새 폴더 이름", { title: "폴더 추가", placeholder: "예) 2027년 2분기" });
    if (!name) return;
    try {
      await store.createFolder(App.state.categoryId, name, parentId || null);
      renderFolders();
      U.toast("폴더를 추가했습니다.");
    } catch (e) { U.toast("폴더 추가 실패: " + e.message, "error"); }
  };

  const renameFolder = async (id) => {
    const f = store.folders.find((x) => x.id === id);
    const name = await U.prompt("폴더 이름 변경", { title: "이름 변경", value: f ? f.name : "" });
    if (!name) return;
    try { await store.renameFolder(id, name); renderFolders(); renderDocList(); U.toast("이름을 바꿨습니다."); }
    catch (e) { U.toast("변경 실패: " + e.message, "error"); }
  };

  const removeFolder = async (id) => {
    const f = store.folders.find((x) => x.id === id);
    const ok = await U.confirm(`‘${f ? f.name : "폴더"}’ 폴더를 삭제할까요?\n폴더 안의 문서는 삭제되지 않고 ‘전체 문서’로 남습니다.`, "삭제");
    if (!ok) return;
    try { await store.deleteFolder(id); renderFolders(); renderDocList(); U.toast("폴더를 삭제했습니다."); }
    catch (e) { U.toast("삭제 실패: " + e.message, "error"); }
  };

  const docsInView = () => {
    const cid = App.state.categoryId;
    let rows = store.docIndex.filter((d) => d.category === cid);
    if (App.state.folderId) {
      const ids = folderDescendants(App.state.folderId);
      rows = rows.filter((d) => d.folder_id && ids.has(d.folder_id));
    }
    return rows;
  };

  const docRowHTML = (d) => {
    const st = STATUS[d.status] || STATUS.draft;
    const isOpen = App.state.doc && App.state.doc.id === d.id;
    return `<button class="doc-row${isOpen ? " active" : ""}" data-doc="${d.id}">
      <span class="doc-row-top">
        <span class="doc-row-title">${U.esc(d.title || "제목 없는 문서")}</span>
        ${d.is_public ? '<span class="dot-public" title="공개 문서">공개</span>' : ""}
      </span>
      <span class="doc-row-meta">
        <span class="badge ${st.cls}">${st.label}</span>
        <span>${U.koDate(d.updated_at)}</span>
        <span>${U.esc(d.author_name || "")}</span>
      </span>
    </button>`;
  };

  const renderDocList = () => {
    const rows = docsInView();
    $("#doclistTitle").textContent = App.state.folderId
      ? (store.folders.find((f) => f.id === App.state.folderId) || {}).name || "문서"
      : cat(App.state.categoryId).short;
    $("#doclistCount").textContent = rows.length;
    $("#docList").innerHTML = rows.length
      ? rows.map(docRowHTML).join("")
      : `<div class="empty-hint">${store.isActive() ? "문서가 없습니다. ‘새 문서’로 시작하세요." : "공개된 문서가 없습니다."}</div>`;
    $$("#docList .doc-row").forEach((b) => b.addEventListener("click", () => openDoc(b.dataset.doc)));
  };

  /* =====================================================================
     문서 열기 · 새 문서
     ===================================================================== */
  const openDoc = async (id) => {
    if (App.state.doc && App.state.doc.id !== id && App.state.dirty) {
      try { await saveDoc(true); } catch (e) { console.warn(e); }
    }
    try {
      const d = await store.getDoc(id);
      if (!d || d.deleted_at) { U.toast("문서를 찾을 수 없습니다."); return; }
      App.state.doc = d;
      App.state.categoryId = d.category;
      App.state.folderId = d.folder_id || null;
      App.state.dirty = false;
      localStorage.setItem("hub.lastDoc", d.id);
      Editor.setDoc(d);
      $("#docTitle").value = d.title || "";
      $("#chkPublic").checked = !!d.is_public;
      $("#badgePublic").hidden = !d.is_public;
      setStatusBadge(d.status);
      renderCategories();
      renderFolders();
      renderDocList();
      renderDocMeta();
      renderApproval();
      updateAttachCount();
      renderAuthState();
      loadAiFieldsFromDoc();
      setSaveState("불러옴 · " + U.nowTime(), "ok");
      subscribeCurrentDoc(d.id);
      if (window.innerWidth < 900) setMobileTab("editor");
    } catch (e) {
      console.error(e);
      U.toast("문서를 여는 중 오류: " + e.message, "error");
    }
  };

  const showEmptyDoc = () => {
    App.state.doc = null;
    Editor.setDoc({ title: "", body_html: `<div class="doc-placeholder">왼쪽 목록에서 문서를 선택하거나 <b>+ 새 문서</b>를 눌러 시작하세요.<br><span>문서를 열면 여기에 A4 용지 형태로 표시됩니다. 가운데 AI 도우미로 초안을 만들 수 있습니다.</span></div>`, category: App.state.categoryId, meta: {} });
    $("#docTitle").value = "";
    $("#metaCategory").textContent = cat(App.state.categoryId).short;
    $("#metaDates").textContent = "";
    $("#approvalLine").innerHTML = "";
    $("#badgePublic").hidden = true;
    setStatusBadge(null);
    renderAuthState();
  };

  const newDoc = async (preset) => {
    if (!store.isActive() || !store.isStaff()) {
      U.toast("문서 작성은 승인된 임원만 가능합니다."); openAuthModal(); return;
    }
    const cid0 = (preset && preset.category) || App.state.categoryId;
    const c = cat(cid0);
    const folderOpts = store.foldersOf(cid0, null).map((f) => `<option value="${f.id}">${U.esc(f.name)}</option>`).join("");
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">분류</label>
      <select class="input" id="ndCat">${CATS.map((x) => `<option value="${x.id}"${x.id === cid0 ? " selected" : ""}>${x.id}. ${U.esc(x.name)}</option>`).join("")}</select>
      <label class="form-label">하위 폴더</label>
      <select class="input" id="ndFolder"><option value="">(폴더 없음)</option>${folderOpts}</select>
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
            App.state.categoryId = category;
            App.state.folderId = folderId;
            await openDoc(d.id);
            U.toast("새 문서를 만들었습니다.");
            if (wantAi && !d.body_html) {
              renderAiFields();
              const draft = AI.route("draft", buildAiCtx());
              Editor.setHTML(draft.html);
              if (category === 6 || category === 7) {
                Editor.ensureGrid(App.state.doc);
                Editor.syncGridToBody();
              }
              await saveDoc(true);
            }
          } catch (e) { U.toast("생성 실패: " + e.message, "error"); }
        } }
      ],
      onMount: (b) => {
        b.querySelector("#ndCat").addEventListener("change", (e) => {
          const c2 = cat(Number(e.target.value));
          b.querySelector("#ndType").innerHTML = c2.docTypes.map((t) => `<option>${U.esc(t)}</option>`).join("");
          b.querySelector("#ndFolder").innerHTML = `<option value="">(폴더 없음)</option>` +
            store.foldersOf(Number(e.target.value), null).map((f) => `<option value="${f.id}">${U.esc(f.name)}</option>`).join("");
        });
        setTimeout(() => b.querySelector("#ndTitle").focus(), 60);
      }
    });
  };

  /* =====================================================================
     저장
     ===================================================================== */
  const setSaveState = (text, kind) => {
    const el = $("#saveState");
    el.textContent = text || "";
    el.className = "save-state" + (kind ? " " + kind : "");
    const info = $("#statusDocInfo");
    if (info) info.textContent = text || "";
  };

  const canEditCurrent = () => store.isActive() && store.isStaff() &&
    (!App.state.doc || store.canWriteCategory(App.state.doc.category));

  const saveDoc = async (silent) => {
    const d = App.state.doc;
    if (!d || !canEditCurrent()) return;
    if (App.state.saving) return;
    App.state.saving = true;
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
      if (isRuleCat(d.category)) patch.meta.revision = d.meta && d.meta.revision ? d.meta.revision : defaultRevision();
      const saved = await store.saveDoc(d.id, patch);
      App.state.doc = Object.assign(d, saved);
      App.state.dirty = false;
      App.state.lastSavedAt = new Date();
      setSaveState("저장됨 · " + U.nowTime(), "ok");
      $("#badgePublic").hidden = !saved.is_public;
      $("#metaDates").textContent = metaDatesText(saved);
      // 인덱스 갱신
      const idx = store.docIndex.find((x) => x.id === saved.id);
      if (idx) Object.assign(idx, { title: saved.title, updated_at: saved.updated_at, status: saved.status });
      else { store.docIndex.unshift(saved); }
      renderDocList();
      // 수정 이력 스냅샷
      store.saveVersion(saved, "자동 저장").catch(() => {});
      if (!silent) U.toast("저장했습니다.");
    } catch (e) {
      console.error(e);
      setSaveState("저장 실패", "error");
      U.toast("저장 실패: " + e.message, "error");
    } finally {
      App.state.saving = false;
    }
  };

  const autosave = U.debounce(() => { if (canEditCurrent()) saveDoc(true); }, 1400);
  const autosaveTitle = U.debounce(() => { if (canEditCurrent()) saveDoc(true); }, 900);

  const subscribeCurrentDoc = (id) => {
    if (App.state.unsubscribe) { App.state.unsubscribe(); App.state.unsubscribe = null; }
    App.state.unsubscribe = store.subscribeDoc(id, (row) => {
      if (!row || !App.state.doc || row.id !== App.state.doc.id) return;
      if (row.updated_at === App.state.doc.updated_at) return;
      if (!App.state.dirty) {
        store.getDoc(id).then((full) => {
          if (!full) return;
          App.state.doc = full;
          Editor.setDoc(full);
          $("#docTitle").value = full.title;
          renderDocMeta();
          renderApproval();
          setSaveState("다른 기기에서 수정됨 · " + U.nowTime(), "ok");
        });
      } else {
        U.toast("다른 기기에서 이 문서를 수정했습니다. 저장 후 새로고침하면 반영됩니다.", "warn");
      }
    });
  };

  /* =====================================================================
     문서 메타 · 결재선
     ===================================================================== */
  const metaDatesText = (d) => d ? `작성 ${U.koDate(d.created_at)} · 수정 ${U.relTime(d.updated_at)}` : "";

  const renderDocMeta = () => {
    const d = App.state.doc;
    if (!d) return;
    $("#metaCategory").textContent = `${d.category}. ${cat(d.category).short}`;
    const folder = store.folders.find((f) => f.id === d.folder_id);
    $("#btnMetaFolder").textContent = folder ? folder.name : "폴더 없음";
    $("#metaDates").textContent = metaDatesText(d);
    $("#badgePublic").hidden = !d.is_public;
    $("#chkPublic").checked = !!d.is_public;
    $("#btnLedgerPanel").hidden = !(isLedgerCat(d.category) || isActionCat(d.category));
    $("#btnLedgerPanel").textContent = isLedgerCat(d.category) ? "통장 장부" : "안건 결과 입력";
    $("#btnRevision").hidden = !isRuleCat(d.category);
    $("#btnPublishCopy").hidden = !(store.isStaff() && d.category !== 2);
    setStatusBadge(d.status);
  };

  const setStatusBadge = (st) => {
    const s = STATUS[st] || { label: "새 문서", cls: "st-none" };
    $("#badgeStatus").textContent = s.label;
    $("#badgeStatus").className = "badge " + s.cls;
  };

  const canDecideNow = (d) => {
    if (!d || !store.isActive()) return false;
    if (!["requested", "reviewing"].includes(d.status)) return false;
    const step = (d.approval_step || 0) + 1;
    const role = store.role();
    if (role === "superadmin") return true;
    if (step === 1) return ["chair", "vice_chair", "secretary", "treasurer"].includes(role) || d.author_id === (store.session && store.session.user.id);
    if (step === 2) return role === "chair";
    return false;
  };

  const renderApproval = async () => {
    const d = App.state.doc;
    const line = $("#approvalLine");
    if (!d) { line.innerHTML = ""; return; }
    const done = d.approval_step || 0;
    const chips = window.HUB_APPROVAL_STEPS.map((s) => {
      let cls = "appr-step";
      if (d.status === "approved" || s.step <= done) cls += " done";
      else if (s.step === done + 1 && ["requested", "reviewing"].includes(d.status)) cls += " current";
      if (d.status === "rejected" && s.step === done + 1) cls += " rejected";
      return `<span class="${cls}"><b>${s.name}</b><i>${s.step <= done ? "승인" : (s.step === done + 1 && ["requested", "reviewing"].includes(d.status) ? "진행" : "대기")}</i></span>`;
    }).join('<span class="appr-arrow">→</span>');

    let actions = "";
    if (store.isActive()) {
      if (["draft", "rejected"].includes(d.status) && canEditCurrent()) {
        actions += `<button class="btn primary sm" id="btnSubmitApproval">결재 요청</button>`;
      }
      if (canDecideNow(d)) {
        actions += `<button class="btn primary sm" id="btnApprove">승인</button><button class="btn danger sm" id="btnReject">반려</button>`;
      }
      if (["superadmin", "chair"].includes(store.role()) && d.status !== "draft") {
        actions += `<button class="btn sm" id="btnResetApproval">결재 초기화</button>`;
      }
    }
    actions += `<button class="btn sm ghost" id="btnApprovalLog">결재 이력</button>`;

    line.innerHTML = `<div class="appr-line">${chips}</div><div class="appr-actions">${actions}</div>`;

    const sub = $("#btnSubmitApproval");
    if (sub) sub.addEventListener("click", submitApproval);
    const ap = $("#btnApprove");
    if (ap) ap.addEventListener("click", () => decide(true));
    const rj = $("#btnReject");
    if (rj) rj.addEventListener("click", () => decide(false));
    const rs = $("#btnResetApproval");
    if (rs) rs.addEventListener("click", resetApproval);
    const lg = $("#btnApprovalLog");
    if (lg) lg.addEventListener("click", showApprovalLog);
  };

  const submitApproval = async () => {
    const d = App.state.doc;
    if (!d) return;
    if (App.state.dirty) await saveDoc(true);
    try {
      await store.submitApproval(d.id);
      await refreshDoc(d.id);
      U.toast("결재를 요청했습니다.");
    } catch (e) { U.toast("결재 요청 실패: " + e.message, "error"); }
  };

  const decide = async (approve) => {
    const d = App.state.doc;
    if (!d) return;
    const step = (d.approval_step || 0) + 1;
    const stepName = window.HUB_APPROVAL_STEPS.find((s) => s.step === step);
    const opinion = await U.prompt(
      `${stepName ? stepName.name : ""} 단계 ${approve ? "승인" : "반려"} 의견을 남길 수 있습니다.`,
      { title: approve ? "결재 승인" : "결재 반려", placeholder: "예) 내용 확인하였습니다.", multiline: true, okLabel: approve ? "승인" : "반려" }
    );
    if (opinion === null) return;
    try {
      await store.decide(d.id, approve, opinion);
      await refreshDoc(d.id);
      U.toast(approve ? "승인했습니다." : "반려했습니다.");
    } catch (e) { U.toast("처리 실패: " + e.message, "error"); }
  };

  const resetApproval = async () => {
    const d = App.state.doc;
    if (!d) return;
    if (!(await U.confirm("결재선을 초기화하고 ‘작성 중’으로 되돌릴까요?", "초기화"))) return;
    try { await store.resetApproval(d.id); await refreshDoc(d.id); U.toast("결재선을 초기화했습니다."); }
    catch (e) { U.toast("실패: " + e.message, "error"); }
  };

  const refreshDoc = async (id) => {
    const d = await store.getDoc(id);
    if (!d) return;
    App.state.doc = d;
    setStatusBadge(d.status);
    renderDocMeta();
    renderApproval();
    await store.loadDocIndex();
    renderCategories();
    renderDocList();
  };

  const showApprovalLog = async () => {
    const d = App.state.doc;
    if (!d) return;
    let rows = [];
    try { rows = await store.listApprovals(d.id); } catch (e) { U.toast(e.message, "error"); return; }
    const html = rows.length ? rows.map((r) => `
      <div class="log-row">
        <div class="log-head">
          <b>${U.esc(r.step_name || "-")}</b>
          <span class="badge ${r.action === "approve" ? "st-approved" : r.action === "reject" ? "st-rejected" : "st-draft"}">
            ${r.action === "approve" ? "승인" : r.action === "reject" ? "반려" : r.action === "request" ? "요청" : "초기화"}
          </span>
          <span class="log-when">${U.koDateTime(r.created_at)}</span>
        </div>
        <div class="log-body">${U.esc(r.actor_name || "")} (${(ROLES[r.actor_role] || {}).label || r.actor_role || ""}) ${r.opinion ? "· " + U.esc(r.opinion) : ""}</div>
      </div>`).join("") : `<p class="empty-hint">결재 이력이 없습니다.</p>`;
    U.drawer("결재 이력", `<div class="log-list">${html}</div>`);
  };

  /* =====================================================================
     첨부 · 이력 · 장부
     ===================================================================== */
  const updateAttachCount = async () => {
    const d = App.state.doc;
    if (!d) { $("#attachCount").textContent = "0"; return; }
    try {
      const list = await store.listAttachments(d.id);
      $("#attachCount").textContent = list.length;
    } catch (e) { $("#attachCount").textContent = "0"; }
  };

  const openAttachPanel = async () => {
    const d = App.state.doc;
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
      wrap.querySelector("#attUpload").addEventListener("click", () => {
        if (!store.isStaff()) return;
        const input = $("#fileInput");
        input.value = "";
        input.onchange = async () => {
          const files = Array.from(input.files || []);
          if (!files.length) return;
          U.toast(`${files.length}개 파일을 올리는 중…`);
          for (const f of files) {
            try { await store.addAttachment(d.id, f); } catch (e) { U.toast("업로드 실패: " + e.message, "error"); }
          }
          await updateAttachCount();
          render();
          U.toast("첨부했습니다.");
        };
        input.click();
      });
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

  const previewAttachment = (att) => {
    const url = store.fileUrl(att.storage_path);
    let bodyHTML;
    if (/^image\//.test(att.mime)) bodyHTML = `<img src="${U.attr(url)}" style="max-width:100%">`;
    else if (/pdf/.test(att.mime)) bodyHTML = `<iframe src="${U.attr(url)}" style="width:100%;height:70vh;border:1px solid #ddd"></iframe>`;
    else bodyHTML = `<p>이 형식은 브라우저에서 미리 볼 수 없습니다. <a href="${U.attr(url)}" target="_blank" rel="noopener">내려받기</a></p>`;
    U.modal({ title: att.name, body: bodyHTML, buttons: [{ label: "닫기", value: "close" }] });
  };

  const openHistoryPanel = async () => {
    const d = App.state.doc;
    if (!d) return;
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
        await store.saveVersion(Object.assign({}, App.state.doc), "복원 전 자동 보관", true);
        Editor.setHTML(v.body_html);
        $("#docTitle").value = v.title || $("#docTitle").value;
        Object.assign(App.state.doc.meta || {}, v.meta || {});
        await saveDoc(true);
        renderDocMeta();
        U.closeDrawer();
        U.toast("복원했습니다.");
      } catch (e) { U.toast("복원 실패: " + e.message, "error"); }
    }));
    U.drawer("수정 이력", wrap);
  };

  /* ---------------- 장부 · 안건 표 ---------------- */
  const openGridPanel = () => {
    const d = App.state.doc;
    if (!d) return;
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
          App.state.dirty = true;
        });
      });
      wrap.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
        grid.rows.splice(Number(b.dataset.del), 1);
        App.state.dirty = true;
        render();
      }));
      const addBtn = wrap.querySelector("#addRow");
      addBtn.addEventListener("click", () => {
        const row = {};
        schema.columns.forEach((c) => { row[c.key] = c.type === "select" ? c.options[0] : ""; });
        if (grid.type === "ledger") row.date = U.today();
        grid.rows.push(row);
        App.state.dirty = true;
        render();
        const inputs = wrap.querySelectorAll("tbody tr:last-child input");
        if (inputs[0]) inputs[0].focus();
      });
      const openInp = wrap.querySelector("#openingBal");
      if (openInp) openInp.addEventListener("change", () => {
        grid.opening = Number(String(openInp.value).replace(/[^\d.-]/g, "")) || 0;
        App.state.dirty = true;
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
     백업 · 휴지통 · 이동
     ===================================================================== */
  const exportBackup = async () => {
    if (!store.isActive()) { U.toast("백업은 로그인 후 사용할 수 있습니다."); return; }
    U.toast("백업 파일을 만드는 중…");
    try {
      const docs = await store.sb.from("hub_documents").select("*").is("deleted_at", null);
      if (docs.error) throw docs.error;
      const payload = {
        app: "성애원 아동자치회 통합 문서관리 시스템",
        version: 1,
        exportedAt: new Date().toISOString(),
        exportedBy: (store.profile && store.profile.display_name) || "",
        categories: CATS.map((c) => ({ id: c.id, name: c.name })),
        folders: store.folders,
        documents: docs.data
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

  const openBackup = () => {
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <p class="hint">전체 문서·폴더·장부를 JSON 한 파일로 내려받거나, 백업 파일로 복구할 수 있습니다.</p>
      <div class="row gap">
        <button class="btn primary" id="bkExport">전체 백업 내려받기</button>
        <button class="btn" id="bkImport">백업 파일로 복구</button>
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
              const text = await f.text();
              const data = JSON.parse(text);
              let n = 0;
              for (const d of data.documents || []) {
                const { data: row, error } = await store.sb.from("hub_documents").insert({
                  category: d.category, title: d.title, doc_type: d.doc_type,
                  body_html: d.body_html, body_text: d.body_text, meta: d.meta || {},
                  is_public: false
                }).select().single();
                if (!error) n++;
              }
              await store.loadDocIndex();
              renderCategories(); renderDocList();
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
        renderCategories(); renderDocList();
        U.toast("복원했습니다.");
        openTrash();
      } catch (e) { U.toast(e.message, "error"); }
    }));
    wrap.querySelectorAll("[data-purge]").forEach((b) => b.addEventListener("click", async () => {
      if (!(await U.confirm("완전히 삭제하면 되돌릴 수 없습니다. 삭제할까요?", "완전 삭제"))) return;
      try {
        await store.hardDelete(b.dataset.purge);
        await store.loadDocIndex();
        renderCategories(); renderDocList();
        U.toast("완전 삭제했습니다.");
        openTrash();
      } catch (e) { U.toast(e.message, "error"); }
    }));
    U.modal({ title: "휴지통", body: wrap, buttons: [{ label: "닫기", value: "close" }] });
  };

  const moveDoc = async () => {
    const d = App.state.doc;
    if (!d || !store.isStaff()) return;
    const body = U.el("div", { class: "form" });
    body.innerHTML = `
      <label class="form-label">분류</label>
      <select class="input" id="mvCat">${CATS.map((c) => `<option value="${c.id}"${c.id === d.category ? " selected" : ""}>${c.id}. ${U.esc(c.name)}</option>`).join("")}</select>
      <label class="form-label">폴더</label>
      <select class="input" id="mvFolder"><option value="">(폴더 없음)</option></select>`;
    const fill = (cid) => {
      body.querySelector("#mvFolder").innerHTML = `<option value="">(폴더 없음)</option>` +
        store.foldersOf(cid, null).map((f) => `<option value="${f.id}"${f.id === d.folder_id ? " selected" : ""}>${U.esc(f.name)}</option>`).join("");
    };
    fill(d.category);
    body.querySelector("#mvCat").addEventListener("change", (e) => fill(Number(e.target.value)));
    U.modal({
      title: "문서 이동",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "이동", primary: true, value: "ok", onClick: async () => {
          const category = Number(body.querySelector("#mvCat").value);
          const folder_id = body.querySelector("#mvFolder").value || null;
          if (!store.canWriteCategory(category)) { U.toast("그 분류에 쓸 권한이 없습니다."); return false; }
          try {
            const saved = await store.saveDoc(d.id, { category, folder_id });
            App.state.doc = Object.assign(d, saved);
            App.state.categoryId = category; App.state.folderId = folder_id;
            await store.loadDocIndex();
            renderCategories(); renderFolders(); renderDocList(); renderDocMeta();
            U.toast("문서를 옮겼습니다.");
          } catch (e) { U.toast("이동 실패: " + e.message, "error"); }
        } }
      ]
    });
  };

  const duplicateDoc = async (doc, opts = {}) => {
    const d = doc || App.state.doc;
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
      renderCategories(); renderDocList();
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
    const d = App.state.doc;
    if (!d) return;
    if (!(await U.confirm("이 문서를 개인정보를 가린 ‘게시용’ 문서로 복제할까요?\n복제본은 2번 분류(게시용 회의록)에 공개 문서로 만들어집니다.", "게시용 복제"))) return;
    const created = await duplicateDoc(d, { publish: true });
    if (created) { await openDoc(created.id); U.toast("게시용 문서를 만들었습니다. 개인정보 표시를 확인해 주세요."); }
  };

  const editRevision = async () => {
    const d = App.state.doc;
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
      title: "개정 정보",
      body,
      buttons: [
        { label: "취소", value: null },
        { label: "저장", primary: true, value: "ok", onClick: async () => {
          const history = body.querySelector("#rvHistory").value.split("\n").map((l) => l.trim()).filter(Boolean)
            .map((l) => ({ date: (l.match(/^\d{4}[-.]\s?\d{1,2}[-.]\s?\d{1,2}/) || [""])[0], note: l.replace(/^\d{4}[-.]\s?\d{1,2}[-.]\s?\d{1,2}\s?/, "") }));
          const next = {
            type: body.querySelector("#rvType").value,
            amendedOn: body.querySelector("#rvAmend").value,
            effectiveOn: body.querySelector("#rvEffect").value,
            history
          };
          d.meta = Object.assign({}, d.meta || {}, { revision: next });
          await saveDoc(true);
          U.toast("개정 정보를 저장했습니다.");
        } }
      ]
    });
  };

  const defaultRevision = () => ({ type: "개정안", amendedOn: U.today(), effectiveOn: "", history: [] });

  /* =====================================================================
     AI 도우미
     ===================================================================== */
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
    body.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    btn.querySelector(".caret").textContent = open ? "▾" : "▸";
  };

  const loadAiFieldsFromDoc = () => {
    const d = App.state.doc;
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
    el.textContent = text;
    el.className = "pill " + (cls || "muted");
  };

  const buildAiCtx = () => {
    const f = collectAiFields();
    const d = App.state.doc;
    return {
      ...f,
      title: f.title || (d && d.title) || $("#docTitle").value,
      category: d ? cat(d.category) : cat(App.state.categoryId),
      categoryId: d ? d.category : App.state.categoryId,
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
    App.state.aiKind = kind;
    App.state.aiResult = result;
    out.innerHTML = `<div class="ai-doc">${result.html}</div>`;
    $("#aiResultActions").hidden = false;
    setAiStatus(result.note || "완료", "ok");
    $$("[data-ai-apply]").forEach((b) => {
      b.hidden = false;
      if (kind === "spell") b.hidden = b.dataset.aiApply !== "copy";
    });
  };

  const renderSpellResult = (issues) => {
    const out = $("#aiOutput");
    App.state.aiKind = "spell";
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
    App.state.spellIssues = issues;
    $("#aiResultActions").hidden = false;
    $$("[data-ai-apply]").forEach((b) => { b.hidden = b.dataset.aiApply !== "copy"; });
    setAiStatus(`오류 ${issues.length}건`, "warn");
    $$(".spell-item").forEach((b) => b.addEventListener("click", () => applySpellFix(Number(b.dataset.fix), b)));
  };

  const applySpellFix = (index, btn) => {
    const it = (App.state.spellIssues || [])[index];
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
    $("#aiRunBtn") && ($("#aiRunBtn").disabled = true);
    const out = $("#aiOutput");
    out.innerHTML = `<div class="ai-loading"><span></span>문서를 만들고 있습니다…</div>`;
    await U.sleep(180);

    // 외부 API가 설정되어 있으면 먼저 시도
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
        if (html) {
          renderAiResult(k, { html, note: "외부 AI 모델로 작성했습니다." });
          return;
        }
      } catch (e) {
        console.warn(e);
        U.toast("외부 AI 연결 실패 — 내장 엔진으로 대신 작성합니다.", "warn");
      }
    }

    try {
      if (k === "spell") {
        const issues = AI.spellcheck(Editor.getHTML());
        renderSpellResult(issues);
        return;
      }
      const result = AI.route(k, ctx);
      renderAiResult(k, result);
    } catch (e) {
      console.error(e);
      out.innerHTML = `<div class="ai-empty error">작성 중 오류가 발생했습니다: ${U.esc(e.message)}</div>`;
      setAiStatus("오류", "error");
    }
  };

  const applyAiResult = async (mode) => {
    const result = App.state.aiResult;
    if (!result || !result.html) return;
    if (!canEditCurrent()) { U.toast("편집 권한이 없습니다."); return; }
    if (mode === "insert") {
      Editor.insertHTML(result.html);
      U.toast("커서 위치에 넣었습니다.");
      if (window.innerWidth < 900) setMobileTab("editor");
    } else if (mode === "replace") {
      if (!(await U.confirm("본문 전체를 AI 결과로 바꿀까요?", "교체"))) return;
      Editor.setHTML(result.html);
      U.toast("본문을 교체했습니다.");
    } else if (mode === "newdoc") {
      if (!store.isStaff()) { U.toast("문서 작성 권한이 없습니다."); return; }
      try {
        const sf = collectAiFields();
        const created = await store.newDoc({
          category: App.state.categoryId,
          folderId: App.state.folderId,
          title: sf.title || "AI 작성 문서 " + U.today(),
          docType: (App.state.doc && App.state.doc.doc_type) || "",
          meta: { page: Editor.page, info: sf }
        });
        await store.saveDoc(created.id, { body_html: result.html, body_text: U.htmlToText(result.html) });
        await store.loadDocIndex();
        renderCategories(); renderDocList();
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
          <span class="search-row-meta">${cat(d.category).short} · ${U.esc(d.author_name || "")} · ${U.koDate(d.updated_at)} · ${(STATUS[d.status] || STATUS.draft).label}</span>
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
      title: "로그인 · 회원가입",
      body,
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
          try {
            await store.signIn(email, pw);
            U.toast("로그인했습니다.");
            await finish();
          } catch (e) { U.toast("로그인 실패: " + e.message, "error"); }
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
      title: "설정",
      body,
      buttons: [{ label: "닫기", value: "close" }],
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
    const d = App.state.doc;
    const need = () => { if (!d) { U.toast("문서를 먼저 선택하세요."); return false; } return true; };
    switch (act) {
      case "new": newDoc(); break;
      case "save": saveDoc(); break;
      case "saveas": saveAs(); break;
      case "open": U.drawer("문서 불러오기", buildOpenPicker()); break;
      case "duplicate": duplicateDoc().then((c) => c && openDoc(c.id)); break;
      case "move": moveDoc(); break;
      case "delete": deleteCurrent(); break;
      case "print": case "printpreview": Editor.printPreview(); break;
      case "pdf": pdfSave(); break;
      case "export": Editor.exportHTML(); break;
      case "attach": openAttachPanel(); break;
      case "history": openHistoryPanel(); break;
      case "grid": openGridPanel(); break;
      case "backup": openBackup(); break;
      case "undo": document.execCommand("undo"); break;
      case "redo": document.execCommand("redo"); break;
      case "cut": document.execCommand("cut"); break;
      case "copy": document.execCommand("copy"); break;
      case "paste": U.toast("붙여넣기는 Ctrl+V를 사용하세요."); break;
      case "selectall": document.execCommand("selectAll"); break;
      case "clearformat": document.execCommand("removeFormat"); break;
      case "find": Editor.openFindReplace(); break;
      case "zoomfit": Editor.setZoom(1); break;
      case "toggleGuides": document.body.classList.toggle("show-guides"); break;
      case "headers": openHeaderFooter(); break;
      case "insertTable": openTableModal(); break;
      case "insertImage": pickImage(); break;
      case "hr": Editor.insertHTML("<hr>"); break;
      case "pagebreak": Editor.insertHTML('<div class="page-break"></div><p><br></p>'); break;
      case "insertDate": Editor.insertHTML(U.today()); break;
      case "insertSign": insertApprovalTable(); break;
      case "insertSignBox": Editor.insertHTML(`<p class="doc-sign">${U.today()}<br>작 성 자 : __________________(인)<br>확 인 : __________________(인)</p>`); break;
      case "rowAbove": case "rowBelow": case "rowDelete": case "colLeft": case "colRight": case "colDelete": case "tableDelete": case "cellFill":
        Editor.tableOp(act); break;
      case "togglePageNum": Editor.setPageMeta({ showPageNum: !Editor.page.showPageNum }); break;
      case "resetPage": Editor.setPageMeta({ margins: { top: 20, right: 20, bottom: 20, left: 20 }, header: "", footer: "", showPageNum: true }); U.toast("A4 기본값으로 되돌렸습니다."); break;
      case "paraSpacing": document.execCommand("formatBlock", false, "p"); U.toast("문단 간격을 초기화했습니다."); break;
      case "firstIndent": Editor.applyLineHeight(Editor.page.lineHeight); break;
      default: console.warn("unknown act", act);
    }
  };

  const saveAs = async () => {
    const d = App.state.doc;
    if (!d) return;
    const name = await U.prompt("새 문서 이름", { title: "다른 이름으로 저장", value: d.title + " (사본)" });
    if (!name) return;
    if (!canEditCurrent()) { U.toast("권한이 없습니다."); return; }
    const created = await duplicateDoc(d);
    if (!created) return;
    await store.saveDoc(created.id, { title: name, body_html: Editor.getHTML() });
    await store.loadDocIndex();
    await openDoc(created.id);
    renderDocList();
    U.toast("새 이름으로 저장했습니다.");
  };

  const deleteCurrent = async () => {
    const d = App.state.doc;
    if (!d) return;
    if (!store.isStaff()) { U.toast("삭제 권한이 없습니다."); return; }
    if (!(await U.confirm(`‘${d.title}’ 문서를 휴지통으로 옮길까요?`, "휴지통으로"))) return;
    try {
      await store.softDelete(d.id);
      await store.loadDocIndex();
      App.state.doc = null;
      localStorage.removeItem("hub.lastDoc");
      showEmptyDoc();
      renderCategories(); renderDocList();
      U.toast("휴지통으로 옮겼습니다.");
    } catch (e) { U.toast("삭제 실패: " + e.message, "error"); }
  };

  const pdfSave = () => {
    U.modal({
      title: "PDF 저장",
      body: `<p>인쇄 창이 열리면 <b>대상</b>을 ‘PDF로 저장’으로 고르고 저장하세요.<br>A4 용지·여백 설정대로 한 쪽씩 만들어집니다.</p>`,
      buttons: [
        { label: "닫기", value: "close" },
        { label: "인쇄 창 열기", primary: true, value: "go", onClick: () => { setTimeout(() => Editor.print(), 200); } }
      ]
    });
  };

  const openTableModal = () => {
    const body = U.el("div", { class: "form" });
    body.innerHTML = `<div class="row gap"><label class="rt-field">행 <input class="rt-num" type="number" id="tbRows" value="4" min="1" max="40"></label>
      <label class="rt-field">열 <input class="rt-num" type="number" id="tbCols" value="3" min="1" max="12"></label></div>`;
    U.modal({
      title: "표 삽입",
      body,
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

  const insertApprovalTable = () => {
    const names = window.HUB_APPROVAL_STEPS.map((s) => s.name);
    const html = `<table class="doc-table sign-table"><tbody>
      <tr><th>담당</th><th>자치회장</th><th>과장</th><th>국장</th><th>원장</th></tr>
      <tr>${names.map(() => "<td style='height:46px'>&nbsp;</td>").join("")}</tr>
      <tr>${names.map(() => "<td class='c'>(인)</td>").join("")}</tr>
    </tbody></table><p><br></p>`;
    Editor.insertHTML(html);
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
      title: "머리말 · 꼬리말",
      body,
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

  const buildOpenPicker = () => {
    const wrap = U.el("div", {});
    wrap.innerHTML = CATS.map((c) => {
      const rows = store.docIndex.filter((d) => d.category === c.id).slice(0, 8);
      if (!rows.length) return "";
      return `<div class="picker-cat"><h4>${c.id}. ${U.esc(c.name)}</h4>${rows.map((d) =>
        `<button class="picker-row" data-doc="${d.id}">${U.esc(d.title)}<em>${U.koDate(d.updated_at)}</em></button>`).join("")}</div>`;
    }).join("") || `<p class="empty-hint">문서가 없습니다.</p>`;
    wrap.querySelectorAll("[data-doc]").forEach((b) => b.addEventListener("click", () => {
      U.closeDrawer();
      openDoc(b.dataset.doc);
    }));
    return wrap;
  };

  /* =====================================================================
     전역 이벤트
     ===================================================================== */
  const setMobileTab = (tab) => {
    $("#workspace").dataset.tab = tab;
    $$("#mobileTabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  };

  const bindGlobal = () => {
    document.addEventListener("editor:change", () => {
      if (!canEditCurrent()) return;
      App.state.dirty = true;
      setSaveState("저장 대기…", "busy");
      autosave();
    });
    $("#docTitle").addEventListener("input", () => {
      if (!canEditCurrent()) return;
      App.state.dirty = true;
      setSaveState("저장 대기…", "busy");
      autosaveTitle();
    });
    $("#chkPublic").addEventListener("change", async (e) => {
      const d = App.state.doc;
      if (!d || !store.isStaff()) return;
      try {
        const saved = await store.saveDoc(d.id, { is_public: e.target.checked });
        App.state.doc = Object.assign(d, saved);
        $("#badgePublic").hidden = !saved.is_public;
        const idx = store.docIndex.find((x) => x.id === d.id);
        if (idx) idx.is_public = saved.is_public;
        renderDocList();
        U.toast(saved.is_public ? "공개 문서로 표시했습니다." : "비공개로 바꿨습니다.");
      } catch (err) { U.toast("변경 실패: " + err.message, "error"); }
    });
    $("#btnMetaFolder").addEventListener("click", () => { if (store.isStaff()) moveDoc(); });
    $("#globalSearch").addEventListener("input", doSearch);
    $("#btnSearchClear").addEventListener("click", () => {
      $("#globalSearch").value = "";
      $("#searchPanel").hidden = true;
      $("#menuScroll").hidden = false;
      $("#btnSearchClear").hidden = true;
    });
    $("#btnNewDoc").addEventListener("click", () => newDoc());
    $("#btnAddFolder").addEventListener("click", () => {
      if (!store.isStaff()) { U.toast("폴더 관리는 승인된 임원만 가능합니다."); return; }
      addFolder(null);
    });
    $("#btnBackup").addEventListener("click", openBackup);
    $("#btnTrash").addEventListener("click", openTrash);
    $("#btnSettings").addEventListener("click", openSettings);
    $("#btnAdmin").addEventListener("click", () => window.Admin && Admin.open());
    $("#btnAiFieldsToggle").addEventListener("click", () => {
      toggleAiFields($("#aiFieldsBody").hidden);
    });
    $("#btnAiRun").addEventListener("click", () => runAi(null));
    $("#btnAiClear").addEventListener("click", () => {
      $("#aiInstruction").value = "";
      $("#aiOutput").innerHTML = `<div class="ai-empty">기능 버튼을 누르거나 지시를 적고 <b>실행</b>을 누르세요.</div>`;
      $("#aiResultActions").hidden = true;
      App.state.aiResult = null;
      setAiStatus("대기", "muted");
    });
    $$("[data-ai-apply]").forEach((b) => b.addEventListener("click", async () => {
      if (b.dataset.aiApply === "copy") {
        const text = App.state.aiResult ? U.htmlToText(App.state.aiResult.html) : "";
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
    $("#drawerClose").addEventListener("click", U.closeDrawer);
    $("#drawerBackdrop").addEventListener("click", U.closeDrawer);
    $("#modalClose").addEventListener("click", U.closeModal);
    $("#modalBackdrop").addEventListener("click", (e) => { if (e.target === $("#modalBackdrop")) U.closeModal(); });
    $("#btnAuth").addEventListener("click", openAuthModal);
    $("#btnLogout").addEventListener("click", async () => {
      await store.signOut();
      renderAuthState();
      await refreshData();
      showEmptyDoc();
      U.toast("로그아웃했습니다.");
    });
    $$("#mobileTabs button").forEach((b) => b.addEventListener("click", () => setMobileTab(b.dataset.tab)));
    store.on(async (evt) => {
      if (evt === "auth") { renderAuthState(); }
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); saveDoc(); }
      if ((e.ctrlKey || e.metaKey) && e.key === "p" && document.activeElement === Editor.body()) { e.preventDefault(); Editor.printPreview(); }
    });
    window.addEventListener("resize", U.debounce(() => Editor.setZoom(Editor.zoom), 200));
    $("#aiEngine").textContent = AI.isRemoteOn() ? "외부 API 연결" : "내장 엔진";
  };

  document.addEventListener("DOMContentLoaded", () => App.boot());
})();
