/* =============================================================
   내 기기 파일 불러오기 (가져오기 → 편집 가능한 HTML)
   - .hwpx  : 한글 표준 OWPML(zip) → 문단·표
   - .docx  : mammoth.js → 문단·표·제목
   - .txt .md .html .csv : 텍스트·마크다운·HTML·표
   - .pdf   : pdf.js 텍스트 추출 (스캔본은 안내 후 첨부 연결)
   변환 결과는 A4 편집기(#docBody)에서 그대로 수정·저장됩니다.
   ============================================================= */
(function () {
  const M = {
    SUPPORTED: ["hwpx", "docx", "txt", "md", "markdown", "html", "htm", "csv", "pdf"],
    MAX_BYTES: 25 * 1024 * 1024
  };

  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  const extOf = (name) => (String(name || "").split(".").pop() || "").toLowerCase();

  /* ---------------- 동적 라이브러리 로드 ---------------- */
  const loaded = {};
  const loadScript = (src) => new Promise((resolve, reject) => {
    if (loaded[src]) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => { loaded[src] = true; resolve(); };
    s.onerror = () => reject(new Error("변환 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."));
    document.head.appendChild(s);
  });
  const ensureZip = () => (window.JSZip ? Promise.resolve() : loadScript("vendor/jszip.min.js"));
  const ensureMammoth = () => (window.mammoth ? Promise.resolve() : loadScript("vendor/mammoth.browser.min.js"));
  const ensurePdf = () => {
    if (window.pdfjsLib) return Promise.resolve();
    return loadScript("vendor/pdf.min.js");
  };

  /* ---------------- HTML 정리 ---------------- */
  const ALLOWED = new Set(["P", "BR", "B", "STRONG", "I", "EM", "U", "S", "SPAN", "H1", "H2", "H3", "H4", "UL", "OL", "LI",
    "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "A", "IMG", "HR", "BLOCKQUOTE", "DIV", "SUP", "SUB", "COLGROUP", "COL"]);
  const SAFE_STYLE = ["text-align", "font-weight", "font-style", "text-decoration", "font-size", "color", "vertical-align"];

  const sanitize = (html) => {
    const root = document.createElement("div");
    root.innerHTML = html || "";
    root.querySelectorAll("script,style,link,meta,iframe,object,embed,svg,form,input,button,textarea,select,noscript").forEach((n) => n.remove());
    Array.from(root.querySelectorAll("*")).forEach((el) => {
      if (!el.parentNode) return;
      if (!ALLOWED.has(el.tagName)) {
        const frag = document.createDocumentFragment();
        while (el.firstChild) frag.appendChild(el.firstChild);
        el.replaceWith(frag);
        return;
      }
      Array.from(el.attributes).forEach((a) => {
        const n = a.name.toLowerCase();
        if (n.startsWith("on")) return el.removeAttribute(a.name);
        if ((n === "href" || n === "src") && /^\s*(javascript:|data:text\/html)/i.test(a.value)) return el.removeAttribute(a.name);
        if (n === "style") {
          const keep = [];
          a.value.split(";").forEach((decl) => {
            const i = decl.indexOf(":");
            if (i < 0) return;
            const prop = decl.slice(0, i).trim().toLowerCase();
            const val = decl.slice(i + 1).trim();
            if (SAFE_STYLE.includes(prop) && !/url\s*\(|expression/i.test(val)) keep.push(prop + ":" + val);
          });
          if (keep.length) el.setAttribute("style", keep.join(";"));
          else el.removeAttribute("style");
          return;
        }
        if (!["href", "src", "alt", "title", "colspan", "rowspan", "class"].includes(n)) el.removeAttribute(a.name);
      });
      if (el.tagName === "A" && el.getAttribute("href")) {
        el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener");
      }
      if (el.tagName === "IMG") { el.removeAttribute("width"); el.removeAttribute("height"); }
    });
    // 표는 문서 서식으로 통일
    root.querySelectorAll("table").forEach((t) => {
      t.className = "doc-table";
      if (!t.querySelector("thead") && t.rows.length > 1) {
        const first = t.rows[0];
        if (first && Array.from(first.cells).every((c) => c.tagName === "TD")) {
          // 첫 줄이 머리글처럼 보이면 th 로 바꾼다
          const ths = Array.from(first.cells).map((c) => (c.textContent || "").trim().length <= 20);
          if (ths.every(Boolean)) {
            Array.from(first.cells).forEach((c) => {
              const th = document.createElement("th");
              th.innerHTML = c.innerHTML;
              if (c.colSpan > 1) th.colSpan = c.colSpan;
              c.replaceWith(th);
            });
          }
        }
      }
      t.querySelectorAll("td,th").forEach((c) => {
        if (!c.innerHTML.trim()) c.innerHTML = "&nbsp;";
      });
    });
    // 빈 문단 정리
    root.querySelectorAll("p,div").forEach((p) => {
      if (!p.textContent.trim() && !p.querySelector("img,br,table,hr")) p.innerHTML = "<br>";
    });
    return root.innerHTML;
  };

  /* ---------------- 텍스트 / 마크다운 / CSV ---------------- */
  const linesToHtml = (text) => {
    const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let buf = [];
    const flush = () => { if (buf.length) { out.push(`<p>${buf.map(esc).join("<br>")}</p>`); buf = []; } };
    lines.forEach((line) => {
      if (!line.trim()) { flush(); return; }
      buf.push(line);
    });
    flush();
    return out.join("") || "<p><br></p>";
  };

  const inlineMd = (s) => {
    let t = esc(s);
    t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
    t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/__([^_]+)__/g, "<b>$1</b>");
    t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>").replace(/(^|[^_])_([^_\n]+)_/g, "$1<i>$2</i>");
    t = t.replace(/~~([^~]+)~~/g, "<s>$1</s>");
    t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, url) => /^https?:\/\//i.test(url) ? `<a href="${url}" target="_blank" rel="noopener">${txt}</a>` : txt);
    return t;
  };

  const mdToHtml = (text) => {
    const src = String(text).replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;
    while (i < src.length) {
      const line = src[i];
      if (/^\s*$/.test(line)) { i++; continue; }
      if (/^\s*```/.test(line)) {
        i++; const code = [];
        while (i < src.length && !/^\s*```/.test(src[i])) { code.push(src[i]); i++; }
        i++;
        out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
        continue;
      }
      const h = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
      if (h) {
        const lv = Math.min(3, h[1].length);
        out.push(`<h${lv}>${inlineMd(h[2].replace(/#+\s*$/, ""))}</h${lv}>`);
        i++; continue;
      }
      if (/^\s*([-*_]\s*){3,}$/.test(line)) { out.push("<hr>"); i++; continue; }
      if (/^\s*>/.test(line)) {
        const q = [];
        while (i < src.length && /^\s*>/.test(src[i])) { q.push(src[i].replace(/^\s*>\s?/, "")); i++; }
        out.push(`<blockquote>${q.map(inlineMd).join("<br>")}</blockquote>`);
        continue;
      }
      // 표
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < src.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(src[i + 1])) {
        const cellsOf = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
        const head = cellsOf(line);
        i += 2;
        const rows = [];
        while (i < src.length && /^\s*\|.*\|\s*$/.test(src[i])) { rows.push(cellsOf(src[i])); i++; }
        out.push(`<table class="doc-table"><thead><tr>${head.map((c) => `<th>${inlineMd(c)}</th>`).join("")}</tr></thead><tbody>${
          rows.map((r) => `<tr>${head.map((_, k) => `<td>${inlineMd(r[k] || "")}</td>`).join("")}</tr>`).join("")
        }</tbody></table>`);
        continue;
      }
      // 목록
      if (/^\s*([-*+]|\d{1,3}[.)])\s+/.test(line)) {
        const ordered = /^\s*\d/.test(line);
        const items = [];
        while (i < src.length && /^\s*([-*+]|\d{1,3}[.)])\s+/.test(src[i])) {
          items.push(src[i].replace(/^\s*([-*+]|\d{1,3}[.)])\s+/, ""));
          i++;
        }
        out.push(`<${ordered ? "ol" : "ul"}>${items.map((t) => `<li>${inlineMd(t)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`);
        continue;
      }
      // 문단 (연속 줄 묶음)
      const para = [];
      while (i < src.length && !/^\s*$/.test(src[i]) && !/^\s{0,3}(#{1,6}\s|>|```|([-*+]|\d{1,3}[.)])\s)/.test(src[i]) && !/^\s*\|.*\|\s*$/.test(src[i])) {
        para.push(src[i]); i++;
      }
      if (!para.length) { para.push(src[i]); i++; }
      out.push(`<p>${para.map(inlineMd).join("<br>")}</p>`);
    }
    return out.join("") || "<p><br></p>";
  };

  const parseDelimited = (text) => {
    const first = text.split(/\r?\n/)[0] || "";
    const delim = (first.split("\t").length > first.split(",").length) ? "\t" : ",";
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (ch === "\r") { /* skip */ }
      else cell += ch;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
  };

  const csvToHtml = (text) => {
    const rows = parseDelimited(text);
    if (!rows.length) return "<p><br></p>";
    const head = rows[0];
    return `<table class="doc-table"><thead><tr>${head.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${
      rows.slice(1).map((r) => `<tr>${head.map((_, k) => `<td>${esc(r[k] == null ? "" : r[k]) || "&nbsp;"}</td>`).join("")}</tr>`).join("")
    }</tbody></table>`;
  };

  /* ---------------- HWPX (OWPML) ---------------- */
  const local = (el) => (el.localName || el.nodeName || "").toLowerCase();

  const hwpxTexts = (node, out) => {
    Array.from(node.childNodes).forEach((ch) => {
      if (ch.nodeType === 3) { out.push({ t: "t", v: ch.nodeValue }); return; }
      if (ch.nodeType !== 1) return;
      const ln = local(ch);
      if (ln === "t") out.push({ t: "t", v: ch.textContent });
      else if (ln === "linebreak" || ln === "br") out.push({ t: "br" });
      else if (ln === "tab") out.push({ t: "t", v: "\u00a0\u00a0\u00a0\u00a0" });
      else if (ln === "tbl" || ln === "pic") return; // 별도 처리
      else hwpxTexts(ch, out);
    });
    return out;
  };

  const hwpxParaHTML = (p) => {
    const parts = hwpxTexts(p, []);
    let html = "", hasText = false;
    parts.forEach((part) => {
      if (part.t === "br") { html += "<br>"; return; }
      if (part.v) hasText = true;
      html += esc(part.v);
    });
    html = html.replace(/(<br>\s*)+$/, "");
    if (!hasText && !html) return "<p><br></p>";
    return `<p>${html}</p>`;
  };

  const hwpxTableHTML = (tbl) => {
    const rows = [];
    const walkRows = (node) => {
      Array.from(node.children || []).forEach((ch) => {
        const ln = local(ch);
        if (ln === "tr") rows.push(ch);
        else if (ln !== "tbl") walkRows(ch);
      });
    };
    walkRows(tbl);
    if (!rows.length) return "";
    const body = rows.map((tr) => {
      const cells = Array.from(tr.children || []).filter((c) => local(c) === "tc");
      const tds = cells.map((tc) => {
        const paras = Array.from(tc.getElementsByTagName("*")).filter((e) => local(e) === "p");
        const inner = paras.length
          ? paras.map((p) => hwpxParaHTML(p).replace(/^<p>|<\/p>$/g, "")).join("<br>")
          : esc(tc.textContent || "");
        let span = "";
        const cs = Array.from(tc.getElementsByTagName("*")).find((e) => local(e) === "cellspan");
        if (cs) {
          const col = Number(cs.getAttribute("colSpan") || cs.getAttribute("colspan") || 1);
          const row = Number(cs.getAttribute("rowSpan") || cs.getAttribute("rowspan") || 1);
          if (col > 1) span += ` colspan="${col}"`;
          if (row > 1) span += ` rowspan="${row}"`;
        }
        return `<td${span}>${inner || "&nbsp;"}</td>`;
      }).join("");
      return `<tr>${tds}</tr>`;
    }).join("");
    return `<table class="doc-table"><tbody>${body}</tbody></table>`;
  };

  const hwpxSectionHTML = (xml) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("한글 문서 구조를 읽지 못했습니다.");
    const out = [];
    const root = doc.documentElement;
    const walk = (node) => {
      Array.from(node.children || []).forEach((ch) => {
        const ln = local(ch);
        if (ln === "p") out.push(hwpxParaHTML(ch));
        else if (ln === "tbl") { out.push(hwpxTableHTML(ch)); }
        else if (["sec", "sublist", "body", "head", "foot", "page"].includes(ln)) walk(ch);
      });
    };
    walk(root);
    if (!out.length && root.textContent.trim()) out.push(`<p>${esc(root.textContent.trim())}</p>`);
    return out.join("");
  };

  const parseHwpx = async (buf) => {
    await ensureZip();
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files)
      .filter((n) => /^Contents\/section\d+\.xml$/i.test(n))
      .sort((a, b) => (Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0])));
    if (!names.length) throw new Error("한글(.hwpx) 문서의 본문(section)을 찾지 못했습니다.");
    let html = "";
    for (const n of names) {
      const xml = await zip.file(n).async("string");
      html += hwpxSectionHTML(xml);
    }
    return html;
  };

  /* ---------------- DOCX ---------------- */
  const DOCX_STYLE_MAP = [
    "p[style-name='Title'] => h1:fresh",
    "p[style-name='Title Char'] => h1",
    "p[style-name='Heading 1'] => h1:fresh",
    "p[style-name='Heading 2'] => h2:fresh",
    "p[style-name='Heading 3'] => h3:fresh",
    "p[style-name='Heading 4'] => h3:fresh",
    "p[style-name='제목'] => h1:fresh",
    "p[style-name='제목 1'] => h1:fresh",
    "p[style-name='제목 2'] => h2:fresh",
    "p[style-name='제목 3'] => h3:fresh",
    "p[style-name='개요 1'] => h1:fresh",
    "p[style-name='개요 2'] => h2:fresh",
    "p[style-name='개요 3'] => h3:fresh"
  ];

  const parseDocx = async (buf) => {
    await ensureMammoth();
    const res = await window.mammoth.convertToHtml({ arrayBuffer: buf }, { styleMap: DOCX_STYLE_MAP });
    if (!res || !res.value || !res.value.trim()) throw new Error("워드 문서에서 내용을 찾지 못했습니다.");
    return res.value;
  };

  /* ---------------- PDF ---------------- */
  const parsePdf = async (buf) => {
    await ensurePdf();
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
    const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    const maxPages = Math.min(doc.numPages, 80);
    const out = [];
    let chars = 0;
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const rows = [];
      content.items.forEach((it) => {
        if (!it.str || !it.str.trim()) return;
        const y = Math.round(it.transform[5]);
        const x = it.transform[4];
        let row = rows.find((r) => Math.abs(r.y - y) <= 3);
        if (!row) { row = { y, items: [] }; rows.push(row); }
        row.items.push({ x, w: it.width || 0, s: it.str });
      });
      rows.sort((a, b) => b.y - a.y);
      rows.forEach((r) => {
        r.items.sort((a, b) => a.x - b.x);
        let line = "";
        r.items.forEach((it, i) => {
          if (i === 0) { line = it.s; return; }
          const prev = r.items[i - 1];
          const gap = it.x - (prev.x + prev.w);
          line += (gap > 1.2 ? " " : "") + it.s;
        });
        const t = line.replace(/\s+/g, " ").trim();
        if (!t) return;
        chars += t.length;
        out.push(`<p>${esc(t)}</p>`);
      });
      if (p < maxPages) out.push('<hr class="import-page-sep">');
    }
    if (chars < 15) {
      const err = new Error("이 PDF는 스캔 이미지라 글자를 추출할 수 없습니다. 파일은 문서 첨부로 연결해 두었으니, 필요하면 원본을 열어 확인해 주세요.");
      err.code = "PDF_NO_TEXT";
      throw err;
    }
    return out.join("");
  };

  /* ---------------- 공개 API ---------------- */
  M.parse = async (file) => {
    if (!file) throw new Error("파일이 없습니다.");
    if (file.size > M.MAX_BYTES) throw new Error(`파일이 너무 큽니다(${(file.size / 1024 / 1024).toFixed(1)}MB). 25MB 이하 파일만 불러올 수 있습니다.`);
    const ext = extOf(file.name);
    const base = String(file.name).replace(/\.[^.]+$/, "");
    if (ext === "hwp") {
      const err = new Error("한글 2007 이전 형식(.hwp)은 지원하지 않습니다. 한글에서 ‘다른 이름으로 저장 → .hwpx’로 저장한 뒤 불러와 주세요.");
      err.code = "NEED_HWPX";
      throw err;
    }
    if (!M.SUPPORTED.includes(ext)) {
      throw new Error(`지원하지 않는 형식(.${ext || "?"})입니다. hwpx · docx · txt · md · html · csv · pdf 파일을 불러올 수 있습니다.`);
    }
    let html = "";
    if (["txt", "md", "markdown", "csv", "html", "htm"].includes(ext)) {
      const text = await file.text();
      if (ext === "md" || ext === "markdown") html = mdToHtml(text);
      else if (ext === "csv") html = csvToHtml(text);
      else if (ext === "html" || ext === "htm") {
        const doc = new DOMParser().parseFromString(text, "text/html");
        const body = doc.body || doc.documentElement;
        body.querySelectorAll("script,style,noscript").forEach((n) => n.remove());
        html = body.innerHTML;
        if (!html.trim() && text.trim()) html = linesToHtml(text);
      } else html = linesToHtml(text);
    } else {
      const buf = await file.arrayBuffer();
      if (ext === "hwpx") html = await parseHwpx(buf);
      else if (ext === "docx") html = await parseDocx(buf);
      else if (ext === "pdf") html = await parsePdf(buf);
    }
    html = sanitize(html);
    const plain = (() => { const d = document.createElement("div"); d.innerHTML = html; return (d.textContent || "").replace(/\s+/g, " ").trim(); })();
    if (!plain && !/<(img|table)/i.test(html)) {
      throw new Error("파일에서 옮길 내용을 찾지 못했습니다. 빈 문서이거나 보호된 파일일 수 있습니다.");
    }
    return {
      html,
      title: base,
      ext,
      chars: plain.length,
      preview: plain.slice(0, 260),
      note: ext === "pdf" ? "PDF의 글자를 추출해 편집 가능한 문단으로 옮겼습니다." : ""
    };
  };

  M.extOf = extOf;
  M.sanitize = sanitize;
  window.Importer = M;
})();
