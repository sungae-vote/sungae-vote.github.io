/* =============================================================
   데이터 계층 (Supabase)
   - hub_* 표만 사용합니다.
   ============================================================= */
(function () {
  const CFG = window.HUB_CONFIG;
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  const S = {
    sb,
    session: null,
    profile: null,
    folders: [],
    docIndex: [],
    currentDoc: null,
    listeners: []
  };

  /* ---------------- 상태 ---------------- */
  S.emit = (evt) => S.listeners.forEach((fn) => { try { fn(evt); } catch (e) { console.warn(e); } });
  S.on = (fn) => { S.listeners.push(fn); };

  S.role = () => {
    if (!S.session) return "guest";
    return (S.profile && S.profile.role) || "guest";
  };
  S.status = () => (S.profile ? S.profile.status : "guest");
  S.isActive = () => !!S.session && S.profile && S.profile.status === "active";
  S.isStaff = () => ["superadmin", "chair", "vice_chair", "secretary", "treasurer"].includes(S.role());
  S.isAdmin = () => ["superadmin", "chair"].includes(S.role());
  S.isSuper = () => S.role() === "superadmin";
  S.canWriteCategory = (cat) => {
    if (!S.isActive()) return false;
    if (!S.isStaff()) return false;
    if (S.role() === "treasurer" && Number(cat) !== 6) return false;
    return true;
  };
  S.roleLabel = () => (window.HUB_ROLES[S.role()] || window.HUB_ROLES.guest).label;

  /* ---------------- 인증 ---------------- */
  S.initAuth = async () => {
    const { data } = await sb.auth.getSession();
    S.session = data.session || null;
    if (S.session) await S.loadProfile();
    sb.auth.onAuthStateChange(async (evt, session) => {
      S.session = session || null;
      if (S.session) await S.loadProfile(); else S.profile = null;
      S.emit("auth");
    });
    return S.session;
  };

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

  S.deleteFolder = async (id) => {
    const { error } = await sb.from("hub_folders").delete().eq("id", id);
    if (error) throw error;
    await S.loadFolders();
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
          category: cat.id, name, sort_order: i, created_by: S.session.user.id
        }));
      });
    });
    if (!jobs.length) return false;
    await Promise.all(jobs);
    await S.loadFolders();
    return true;
  };

  /* ---------------- 문서 ---------------- */
  const INDEX_COLS = "id,title,category,folder_id,doc_type,is_public,status,approval_step,author_name,updated_at,created_at,deleted_at";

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
    if (!S.isActive()) return null;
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
      note: note || "자동 저장", saved_by: S.session.user.id, saved_by_name: (S.profile && S.profile.display_name) || ""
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

  /* ---------------- 결재 ---------------- */
  S.listApprovals = async (docId) => {
    const { data, error } = await sb.from("hub_approvals").select("*")
      .eq("doc_id", docId).order("created_at", { ascending: true });
    if (error) throw error;
    return data || [];
  };

  S.submitApproval = async (docId) => {
    const { data, error } = await sb.rpc("hub_submit_approval", { p_doc_id: docId });
    if (error) throw error;
    return data;
  };

  S.decide = async (docId, approve, opinion) => {
    const { data, error } = await sb.rpc("hub_decide", { p_doc_id: docId, p_approve: approve, p_opinion: opinion || "" });
    if (error) throw error;
    return data;
  };

  S.resetApproval = async (docId) => {
    const { data, error } = await sb.rpc("hub_reset_approval", { p_doc_id: docId });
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
      size_bytes: file.size, uploaded_by: S.session.user.id,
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
      code, email: email || "", role, note: note || "", created_by: S.session.user.id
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
