/* =============================================================
   공통 유틸
   ============================================================= */
(function () {
  const U = {};

  U.$ = (sel, root) => (root || document).querySelector(sel);
  U.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  U.el = (tag, attrs, children) => {
    const node = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "html") node.innerHTML = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(node.dataset, v);
      else node.setAttribute(k, v);
    }
    (Array.isArray(children) ? children : children ? [children] : []).forEach((c) => {
      if (c == null) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  };

  U.esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  U.attr = (s) => U.esc(s).replace(/`/g, "&#96;");

  U.debounce = (fn, ms) => {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  };

  U.throttle = (fn, ms) => {
    let last = 0, timer;
    return function (...args) {
      const now = Date.now();
      if (now - last >= ms) { last = now; fn.apply(this, args); }
      else { clearTimeout(timer); timer = setTimeout(() => { last = Date.now(); fn.apply(this, args); }, ms - (now - last)); }
    };
  };

  U.pad = (n) => String(n).padStart(2, "0");

  U.today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`;
  };

  U.nowTime = () => {
    const d = new Date();
    return `${U.pad(d.getHours())}:${U.pad(d.getMinutes())}`;
  };

  U.koDate = (d) => {
    if (!d) return "";
    const dt = typeof d === "string" ? new Date(d) : d;
    if (isNaN(dt)) return "";
    return `${dt.getFullYear()}. ${dt.getMonth() + 1}. ${dt.getDate()}.`;
  };

  U.koDateTime = (d) => {
    if (!d) return "";
    const dt = typeof d === "string" ? new Date(d) : d;
    if (isNaN(dt)) return "";
    return `${dt.getFullYear()}. ${U.pad(dt.getMonth() + 1)}. ${U.pad(dt.getDate())} ${U.pad(dt.getHours())}:${U.pad(dt.getMinutes())}`;
  };

  U.relTime = (d) => {
    const dt = typeof d === "string" ? new Date(d) : d;
    if (!dt || isNaN(dt)) return "";
    const diff = (Date.now() - dt.getTime()) / 1000;
    if (diff < 60) return "방금";
    if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
    if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}일 전`;
    return U.koDate(dt);
  };

  U.htmlToText = (html) => {
    const div = document.createElement("div");
    div.innerHTML = html || "";
    div.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
    div.querySelectorAll("p,div,tr,h1,h2,h3,li").forEach((n) => n.append("\n"));
    return (div.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  };

  U.bytes = (n) => {
    if (!n && n !== 0) return "";
    if (n < 1024) return n + "B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + "KB";
    return (n / 1024 / 1024).toFixed(1) + "MB";
  };

  /* ---------- 토스트 ---------- */
  let toastTimer;
  U.toast = (msg, kind) => {
    const t = U.$("#toast");
    if (!t) return;
    t.textContent = msg;
    t.className = "toast" + (kind ? " " + kind : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  };

  /* ---------- 모달 ---------- */
  U.modal = (opts) => {
    const backdrop = U.$("#modalBackdrop");
    const modalEl = U.$("#modal");
    if (modalEl) modalEl.classList.toggle("wide", !!opts.wide);
    const title = U.$("#modalTitle");
    const body = U.$("#modalBody");
    const foot = U.$("#modalFoot");
    title.textContent = opts.title || "";
    body.innerHTML = "";
    foot.innerHTML = "";
    if (typeof opts.body === "string") body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);
    (opts.buttons || [{ label: "닫기", value: "close" }]).forEach((b) => {
      const btn = U.el("button", { class: "btn" + (b.primary ? " primary" : "") + (b.danger ? " danger" : ""), type: "button" }, b.label);
      btn.addEventListener("click", async () => {
        if (b.onClick) {
          const r = await b.onClick();
          if (r === false) return;
        }
        if (b.keepOpen !== true) U.closeModal();
        if (opts.onClose) opts.onClose(b.value);
      });
      foot.appendChild(btn);
    });
    backdrop.hidden = false;
    requestAnimationFrame(() => backdrop.classList.add("show"));
    if (opts.onMount) opts.onMount(body);
    return { body, close: U.closeModal };
  };

  U.closeModal = () => {
    const backdrop = U.$("#modalBackdrop");
    if (!backdrop) return;
    backdrop.classList.remove("show");
    setTimeout(() => { backdrop.hidden = true; }, 120);
  };

  U.confirm = (message, okLabel = "확인") => new Promise((resolve) => {
    U.modal({
      title: "확인",
      body: `<p class="confirm-msg">${U.esc(message)}</p>`,
      buttons: [
        { label: "취소", value: false },
        { label: okLabel, primary: true, value: true, onClick: () => { resolve(true); } }
      ],
      onClose: (v) => { if (v !== true) resolve(false); }
    });
  });

  U.prompt = (message, { title = "입력", value = "", placeholder = "", multiline = false, okLabel = "확인" } = {}) => new Promise((resolve) => {
    const input = multiline
      ? U.el("textarea", { class: "input", rows: 4, placeholder })
      : U.el("input", { class: "input", type: "text", placeholder });
    input.value = value;
    const wrap = U.el("div", { class: "form" }, [U.el("label", { class: "form-label", text: message }), input]);
    let done = false;
    U.modal({
      title,
      body: wrap,
      buttons: [
        { label: "취소", value: null },
        { label: okLabel, primary: true, value: "ok", onClick: () => { done = true; resolve(input.value.trim()); } }
      ],
      onClose: (v) => { if (!done) resolve(null); },
      onMount: () => setTimeout(() => input.focus(), 60)
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !multiline) {
        e.preventDefault();
        done = true; resolve(input.value.trim()); U.closeModal();
      }
    });
  });

  /* ---------- 드로어 ---------- */
  U.drawer = (title, node) => {
    const d = U.$("#drawer"), b = U.$("#drawerBackdrop"), body = U.$("#drawerBody");
    U.$("#drawerTitle").textContent = title;
    body.innerHTML = "";
    if (typeof node === "string") body.innerHTML = node;
    else if (node) body.appendChild(node);
    d.hidden = false; b.hidden = false;
    requestAnimationFrame(() => { d.classList.add("show"); b.classList.add("show"); });
  };
  U.closeDrawer = () => {
    const d = U.$("#drawer"), b = U.$("#drawerBackdrop");
    if (!d) return;
    d.classList.remove("show"); b.classList.remove("show");
    setTimeout(() => { d.hidden = true; b.hidden = true; }, 150);
  };

  /* ---------- 개인정보 마스킹 (게시용 복제) ---------- */
  U.maskPersonal = (text) => {
    if (!text) return "";
    let t = String(text);
    // 휴대폰·일반 전화
    t = t.replace(/\b(01[016789])[-.\s]?(\d{3,4})[-.\s]?(\d{4})\b/g, "$1-****-****");
    t = t.replace(/\b(0\d{1,2})[-.\s]?(\d{3,4})[-.\s]?(\d{4})\b/g, "$1-****-****");
    // 주민등록번호
    t = t.replace(/\b(\d{6})[-]?([1-4])\d{6}\b/g, "$1-$2******");
    // 이메일
    t = t.replace(/([\w.+-]+)@([\w-]+\.[\w.-]+)/g, (m, a) => a.slice(0, 2) + "***@" + m.split("@")[1]);
    // 계좌번호
    t = t.replace(/\b(\d{2,6})[-](\d{2,6})[-](\d{4,8})\b/g, "$1-****-****");
    // 만 나이 표현
    t = t.replace(/(\d{1,2})\s*세/g, "$1세");
    return t;
  };

  U.uid = () => (crypto && crypto.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(36).slice(2));

  U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  U.copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
      ta.remove();
      return ok;
    }
  };

  window.U = U;
})();
