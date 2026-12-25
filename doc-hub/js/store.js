/* =============================================================
   데이터 계층 (Supabase)
   - hub_* 표만 사용합니다.
   ============================================================= */
(function () {
  const CFG = window.HUB_CONFIG;
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  const S = {
    sb,
    session: null,
    profile: null,
    folders: [],
    docIndex: [],
    hiddenCats: [],
    customCats: [],
    currentDoc: null,
    listeners: []
  };

  /* ---------------- 상태 ---------------- */
  S.emit = (evt) => S.listeners.forEach((fn) => { try { fn(evt); } catch (e) { console.warn(e); } });
  S.on = (fn) => { S.listeners.push(fn); };

  S.role = () => "guest";
  S.status = () => "active";
  /* 로그인 없이 누구나 모든 기능을 쓴다 (hub_* · hub-files 공개 정책) */
  S.isActive = () => true;
  S.isStaff = () => true;
  S.isAdmin = () => false;
  S.isSuper = () => false;
  S.canWriteCategory = () => true;
  S.roleLabel = () => "";

  /* ---------------- 인증 (로그인 UI 없음 — 세션을 쓰지 않는다) ---------------- */
  S.initAuth = async () => { S.session = null; S.profile = null; return null; };

  S.loadProfile = async () => {
    if (!S.session) { S.profile = null; return null; }
    const { data, error } = await sb.from("hub_profiles").select("*").eq("id", S.session.user.id).maybeSingle();
    if (error) { console.warn("profile", error.message); S.profile = null; return null; }
    S.profile = data || null;
    return S.profile;
  };

  S.signIn = async (email, password) => {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    S.session = data.session;
    await S.loadProfile();
    S.emit("auth");
    return S.profile;
  };

  S.signUp = async (email, password, displayName) => {
    const { data, error } = await sb.auth.signUp({
      email, password,
      options: { data: { display_name: displayName } }
    });
    if (error) throw error;
    S.session = data.session;
    await S.loadProfile();
    S.emit("auth");
    return { profile: S.profile, needsConfirm: !data.session };
  };

  S.signOut = async () => {
    await sb.auth.signOut();
    S.session = null; S.profile = null;
    S.emit("auth");
  };

  S.updateMyName = async (name) => {
    const { error } = await sb.from("hub_profiles").update({ display_name: name }).eq("id", S.session.user.id);
    if (error) throw error;
    await S.loadProfile();
    S.emit("auth");
  };

  /* ---------------- 폴더 ---------------- */
  S.loadFolders = async () => {
    const { data, error } = await sb.from("hub_folders").select("*").order("sort_order").order("created_at");
    if (error) throw error;
    S.folders = data || [];
    return S.folders;
  };

  S.foldersOf = (cat, parentId = null) =>
    S.folders.filter((f) => f.category === Number(cat) && (f.parent_id || null) === (parentId || null));

  S.createFolder = async (cat, name, parentId) => {
    const payload = { category: Number(cat), name, parent_id: parentId || null, created_by: S.session ? S.session.user.id : null };
    const { data, error } = await sb.from("hub_folders").insert(payload).select().single();
    if (error) throw error;
    S.folders.push(data);
    return data;
  };

  S.renameFolder = async (id, name) => {
    const { error } = await sb.from("hub_folders").update({ name }).eq("id", id);
    if (error) throw error;
    await S.loadFolders();
  };

  S.moveFolder = async (id, parentId) => {
    const { error } = await sb.from("hub_folders").update({ parent_id: parentId || null }).eq("id", id);
    if (error) throw error;
    await S.loadFolders();
  };

  S.deleteFolder = async (id) => {
    const { error } = await sb.from("hub_folders").delete().eq("id", id);
    if (error) throw error;
    await S.loadFolders();
  };

  /* ---------------- 최상위 분류(1~9) 삭제 기록 — hub_settings.hidden_categories ---------------- */
  const HIDDEN_CATS_KEY = "hidden_categories";
  S.loadHiddenCats = async () => {
    const { data, error } = await sb.from("hub_settings").select("value").eq("key", HIDDEN_CATS_KEY).maybeSingle();
    if (error) throw error;
    const v = data ? data.value : [];
    const ids = Array.isArray(v) ? v : (v && Array.isArray(v.ids) ? v.ids : []);
    S.hiddenCats = ids.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    return S.hiddenCats;
  };
  S.isCatHidden = (id) => S.hiddenCats.includes(Number(id));
  const saveHiddenCats = async (ids) => {
    const clean = Array.from(new Set(ids.map(Number))).sort((a, b) => a - b);
    const { error } = await sb.from("hub_settings").upsert(
      { key: HIDDEN_CATS_KEY, value: clean, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw error;
    S.hiddenCats = clean;
  };
  S.hideCategory = async (id) => {
    if (S.isCatHidden(id)) return;
    await saveHiddenCats([...S.hiddenCats, Number(id)]);
  };
  S.restoreCategory = async (id) => {
    await saveHiddenCats(S.hiddenCats.filter((x) => x !== Number(id)));
  };

  /* 새로 만든 최상위 분류 — 삭제해서 빈 자리가 된 1~9 번호를 다시 쓰고 이름을 hub_settings.custom_categories 에 저장한다 */
  const CUSTOM_CATS_KEY = "custom_categories";
  S.loadCustomCats = async () => {
    const { data, error } = await sb.from("hub_settings").select("value").eq("key", CUSTOM_CATS_KEY).maybeSingle();
    if (error) throw error;
    const v = data ? data.value : [];
    const arr = Array.isArray(v) ? v : (v && Array.isArray(v.list) ? v.list : []);
    S.customCats = arr.filter((x) => x && Number.isFinite(Number(x.id)) && String(x.name || "").trim());
    return S.customCats;
  };
  S.createCustomCategory = async (name) => {
    const nm = String(name || "").trim();
    if (!nm) throw new Error("분류 이름이 비어 있습니다");
    const slots = S.hiddenCats.slice().sort((a, b) => a - b);
    if (!slots.length) throw new Error("빈 분류 자리가 없습니다 (최대 9개)");
    const id = Number(slots[0]);
    const nextCustom = S.customCats.filter((c) => Number(c.id) !== id).concat([{ id, name: nm }]);
    const { error } = await sb.from("hub_settings").upsert(
      { key: CUSTOM_CATS_KEY, value: nextCustom, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw error;
    S.customCats = nextCustom;
    await saveHiddenCats(S.hiddenCats.filter((x) => Number(x) !== id));
    return { id, name: nm };
  };
  /* 분류에 속한 폴더와 문서(원본 파일·첨부 기록 포함)를 모두 지운다 */
  S.purgeCategory = async (catId) => {
    const id = Number(catId);
    const { data: docs, error: e1 } = await sb.from("hub_documents").select("id,meta").eq("category", id);
    if (e1) throw e1;
    const docIds = (docs || []).map((d) => d.id);
    const paths = [];
    (docs || []).forEach((d) => { const p = d.meta && d.meta.file && d.meta.file.path; if (p) paths.push(p); });
    if (docIds.length) {
      const { data: atts } = await sb.from("hub_attachments").select("storage_path").in("doc_id", docIds);
      (atts || []).forEach((a) => { if (a.storage_path) paths.push(a.storage_path); });
      const uniq = Array.from(new Set(paths));
      if (uniq.length) { try { await sb.storage.from(CFG.BUCKET).remove(uniq); } catch (e) { console.warn("storage", e); } }
      const { error: e2 } = await sb.from("hub_documents").delete().eq("category", id);
      if (e2) throw e2;
    }
    const { error: e3 } = await sb.from("hub_folders").delete().eq("category", id);
    if (e3) throw e3;
  };

  /* 폴더를 지우기 전에 하위 폴더를 다른 상위 폴더로 옮긴다 */
  S.moveChildFolders = async (parentId, newParentId) => {
    const { data, error } = await sb.from("hub_folders")
      .update({ parent_id: newParentId || null }).eq("parent_id", parentId).select("id");
    if (error) throw error;
    return (data || []).length;
  };

  /* 한 폴더에 바로 들어 있는 문서들을 다른 폴더(또는 폴더 없음)로 옮긴다 */
  S.moveDocsInFolder = async (fromFolderId, toFolderId) => {
    const { data, error } = await sb.from("hub_documents")
      .update({ folder_id: toFolderId || null }).eq("folder_id", fromFolderId).select("id");
    if (error) throw error;
    return (data || []).length;
  };

  S.ensureDefaultFolders = async () => {
    if (!S.isActive()) return false;
    const byCat = {};
    S.folders.forEach((f) => { byCat[f.category] = true; });
    const jobs = [];
    window.HUB_CATEGORIES.forEach((cat) => {
      if (byCat[cat.id]) return;
      cat.defaultFolders.forEach((name, i) => {
        jobs.push(sb.from("hub_folders").insert({
          category: cat.id, name, sort_order: i, created_by: S.session ? S.session.user.id : null
        }));
      });
    });
    if (!jobs.length) return false;
    await Promise.all(jobs);
    await S.loadFolders();
    return true;
  };

  /* ---------------- 문서 ---------------- */
  const INDEX_COLS = "id,title,category,folder_id,doc_type,is_public,status,approval_step,author_name,updated_at,created_at,deleted_at,meta";

  S.loadDocIndex = async () => {
    let q = sb.from("hub_documents").select(INDEX_COLS).is("deleted_at", null).order("updated_at", { ascending: false }).limit(2000);
    const { data, error } = await q;
    if (error) throw error;
    S.docIndex = data || [];
    return S.docIndex;
  };

  S.loadTrash = async () => {
    const { data, error } = await sb.from("hub_documents").select(INDEX_COLS).not("deleted_at", "is", null).order("deleted_at", { ascending: false }).limit(500);
    if (error) throw error;
    return data || [];
  };

  S.getDoc = async (id) => {
    const { data, error } = await sb.from("hub_documents").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  };

  S.newDoc = async ({ category, folderId = null, title = "", docType = "", meta = {} }) => {
    const payload = {
      category: Number(category), folder_id: folderId, title, doc_type: docType,
      body_html: "", body_text: "", meta, is_public: false
    };
    const { data, error } = await sb.from("hub_documents").insert(payload).select().single();
    if (error) throw error;
    return data;
  };

  S.saveDoc = async (id, patch) => {
    const body = { ...patch };
    if (body.body_html != null && body.body_text == null) body.body_text = U.htmlToText(body.body_html);
    const { data, error } = await sb.from("hub_documents").update(body).eq("id", id).select().single();
    if (error) throw error;
    return data;
  };

  S.softDelete = async (id) => {
    const { error } = await sb.from("hub_documents").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
  };
  S.restoreDoc = async (id) => {
    const { error } = await sb.from("hub_documents").update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
  };
  S.hardDelete = async (id) => {
    const { error } = await sb.from("hub_documents").delete().eq("id", id);
    if (error) throw error;
  };

  S.searchDocs = async (q) => {
    const term = q.trim().replace(/[%,()]/g, " ").trim();
    if (!term) return [];
    const pat = `%${term}%`;
    const { data, error } = await sb.from("hub_documents")
      .select(INDEX_COLS + ",body_text")
      .is("deleted_at", null)
      .or(`title.ilike.${pat},body_text.ilike.${pat},author_name.ilike.${pat},doc_type.ilike.${pat}`)
      .order("updated_at", { ascending: false })
      .limit(60);
    if (error) throw error;
    const catHit = window.HUB_CATEGORIES.filter((c) => c.name.includes(term) || c.short.includes(term)).map((c) => c.id);
    let rows = data || [];
    if (catHit.length) {
      const { data: d2 } = await sb.from("hub_documents").select(INDEX_COLS).is("deleted_at", null)
        .in("category", catHit).order("updated_at", { ascending: false }).limit(60);
      const map = new Map(rows.map((r) => [r.id, r]));
      (d2 || []).forEach((r) => { if (!map.has(r.id)) map.set(r.id, r); });
      rows = Array.from(map.values());
    }
    return rows;
  };

  /* ---------------- 수정 이력 ---------------- */
  S.saveVersion = async (doc, note, force) => {
    if (!S.session) return null;
    if (!doc || !doc.id) return null;
    const { data: last } = await sb.from("hub_doc_versions").select("created_at,body_html")
      .eq("doc_id", doc.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!force && last) {
      const gap = Date.now() - new Date(last.created_at).getTime();
      if (gap < 5 * 60 * 1000 && last.body_html === doc.body_html) return null;
      if (gap < 60 * 1000) return null;
    }
    const { data, error } = await sb.from("hub_doc_versions").insert({
      doc_id: doc.id, title: doc.title, body_html: doc.body_html, meta: doc.meta || {},
      note: note || "자동 저장", saved_by: S.session ? S.session.user.id : null, saved_by_name: (S.profile && S.profile.display_name) || ""
    }).select().single();
    if (error) { console.warn("version", error.message); return null; }
    return data;
  };

  S.listVersions = async (docId) => {
    const { data, error } = await sb.from("hub_doc_versions").select("*")
      .eq("doc_id", docId).order("created_at", { ascending: false }).limit(80);
    if (error) throw error;
    return data || [];
  };

  S.getVersion = async (id) => {
    const { data, error } = await sb.from("hub_doc_versions").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  };

  /* ---------------- 첨부 ---------------- */
  S.listAllAttachments = async () => {
    const { data, error } = await sb.from("hub_attachments").select("*")
      .order("created_at", { ascending: false }).limit(300);
    if (error) throw error;
    return data || [];
  };

  S.listAttachments = async (docId) => {
    const { data, error } = await sb.from("hub_attachments").select("*")
      .eq("doc_id", docId).order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  };

  S.uploadFile = async (file, prefix) => {
    const ext = (file.name.split(".").pop() || "bin").toLowerCase();
    const path = `${prefix}/${new Date().getFullYear()}/${U.uid()}.${ext}`;
    const { error } = await sb.storage.from(CFG.BUCKET).upload(path, file, { upsert: false, contentType: file.type });
    if (error) throw error;
    const { data } = sb.storage.from(CFG.BUCKET).getPublicUrl(path);
    return { path, url: data.publicUrl };
  };

  S.addAttachment = async (docId, file) => {
    const { path, url } = await S.uploadFile(file, "attachments");
    const { data, error } = await sb.from("hub_attachments").insert({
      doc_id: docId, name: file.name, storage_path: path, mime: file.type || "",
      size_bytes: file.size, uploaded_by: S.session ? S.session.user.id : null,
      uploader_name: (S.profile && S.profile.display_name) || ""
    }).select().single();
    if (error) throw error;
    return { ...data, url };
  };

  S.deleteAttachment = async (att) => {
    try { await sb.storage.from(CFG.BUCKET).remove([att.storage_path]); } catch (e) { console.warn(e); }
    const { error } = await sb.from("hub_attachments").delete().eq("id", att.id);
    if (error) throw error;
  };

  S.fileUrl = (path) => sb.storage.from(CFG.BUCKET).getPublicUrl(path).data.publicUrl;

  /* ---------------- 문서 저장소 (파일 업로드 · 원본 보관) ---------------- */
  const MIME_BY_EXT = {
    pdf: "application/pdf", hwp: "application/x-hwp", hwpx: "application/hwp+zip",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    gif: "image/gif", bmp: "image/bmp", svg: "image/svg+xml", heic: "image/heic",
    txt: "text/plain", csv: "text/csv", md: "text/markdown", html: "text/html", htm: "text/html",
    json: "application/json", zip: "application/zip"
  };
  S.mimeOf = (ext, given) => given || MIME_BY_EXT[String(ext || "").toLowerCase()] || "application/octet-stream";

  /* 원본 파일을 hub-files 버킷에 저장하고 hub_documents(+hub_attachments)에 기록한다 */
  S.uploadDocFile = async (file, { category, folderId = null, isPublic = false } = {}) => {
    const ext = (String(file.name || "").split(".").pop() || "bin").toLowerCase();
    const mime = S.mimeOf(ext, file.type || "");
    const path = `docs/${Number(category)}/${U.uid()}.${ext}`;
    const up = await sb.storage.from(CFG.BUCKET).upload(path, file, { upsert: false, contentType: mime });
    if (up.error) throw up.error;
    const meta = {
      file: { name: file.name || `file.${ext}`, ext, mime, size: file.size || 0, path }
    };
    const { data: doc, error } = await sb.from("hub_documents").insert({
      category: Number(category), folder_id: folderId || null, title: file.name || `file.${ext}`,
      doc_type: "업로드 파일", body_html: "", body_text: "", meta, is_public: !!isPublic,
      author_name: "자치회"
    }).select().single();
    if (error) {
      try { await sb.storage.from(CFG.BUCKET).remove([path]); } catch (e) { console.warn(e); }
      throw error;
    }
    try {
      const { error: aerr } = await sb.from("hub_attachments").insert({
        doc_id: doc.id, name: file.name || `file.${ext}`, storage_path: path, mime,
        size_bytes: file.size || 0, uploaded_by: S.session ? S.session.user.id : null,
        uploader_name: (S.profile && S.profile.display_name) || "자치회"
      });
      if (aerr) console.warn("attachment", aerr.message);
    } catch (e) { console.warn(e); }
    return doc;
  };

  /* Storage에서 원본 파일을 내려받아 Blob으로 돌려준다 */
  S.downloadBlob = async (path) => {
    const { data, error } = await sb.storage.from(CFG.BUCKET).download(path);
    if (error) throw error;
    return data;
  };

  S.removeStoragePaths = async (paths) => {
    const list = Array.from(new Set((paths || []).filter(Boolean)));
    if (!list.length) return;
    const { error } = await sb.storage.from(CFG.BUCKET).remove(list);
    if (error) throw error;
  };

  S.updateAttachmentName = async (docId, name) => {
    try { await sb.from("hub_attachments").update({ name }).eq("doc_id", docId); } catch (e) { console.warn(e); }
  };

  S.deleteAttachmentRows = async (docId) => {
    try { await sb.from("hub_attachments").delete().eq("doc_id", docId); } catch (e) { console.warn(e); }
  };

  /* ---------------- 구성원 관리 ---------------- */
  S.listProfiles = async () => {
    const { data, error } = await sb.from("hub_profiles").select("*").order("created_at");
    if (error) throw error;
    return data || [];
  };
  S.adminSetRole = async (userId, role, status) => {
    const { data, error } = await sb.rpc("hub_admin_set_role", { p_user: userId, p_role: role, p_status: status || null });
    if (error) throw error;
    return data;
  };
  S.listInvites = async () => {
    const { data, error } = await sb.from("hub_invites").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  };
  S.createInvite = async (email, role, note) => {
    const code = "SG-" + Math.random().toString(36).slice(2, 6).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    const { data, error } = await sb.from("hub_invites").insert({
      code, email: email || "", role, note: note || "", created_by: S.session ? S.session.user.id : null
    }).select().single();
    if (error) throw error;
    return data;
  };
  S.redeemInvite = async (code) => {
    const { data, error } = await sb.rpc("hub_redeem_invite", { p_code: code });
    if (error) throw error;
    await S.loadProfile();
    S.emit("auth");
    return data;
  };

  /* ---------------- 실시간 ---------------- */
  S.subscribeDoc = (docId, cb) => {
    const ch = sb.channel("hub-doc-" + docId)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "hub_documents", filter: `id=eq.${docId}` },
        (payload) => cb(payload.new))
      .subscribe();
    return () => sb.removeChannel(ch);
  };

  window.store = S;
})();
