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
    SUPPORTED: ["hwpx", "docx", "xlsx", "txt", "md", "markdown", "html", "htm", "csv", "pdf"],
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
    "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "A", "IMG", "HR", "BLOCKQUOTE", "DIV", "SUP", "SUB", "COLGROUP", "COL",
    "PRE", "CODE", "CAPTION", "SMALL"]);
  /* 표·양식 서식(배경색·테두리·너비·여백·정렬·줄 높이)을 그대로 살린다. url()/expression 은 계속 차단. */
  const SAFE_STYLE = [
    "text-align", "font-weight", "font-style", "text-decoration", "font-size", "color", "vertical-align",
    "background-color", "background", "border", "border-top", "border-right", "border-bottom", "border-left",
    "border-collapse", "border-spacing", "width", "min-width", "max-width", "height", "min-height", "max-height",
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "line-height", "letter-spacing", "white-space", "word-break", "overflow-wrap", "table-layout", "text-indent"
  ];
  const SAFE_ATTR = {
    width: /^\d{1,4}%?$/, height: /^\d{1,4}%?$/,
    align: /^(left|right|center|justify)$/i, valign: /^(top|middle|bottom|baseline)$/i,
    bgcolor: /^#[0-9a-f]{3,8}$/i, span: /^\d{1,3}$/,
    colspan: /^\d{1,3}$/, rowspan: /^\d{1,3}$/,
    scope: /^(row|col|rowgroup|colgroup)$/i
  };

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
            if (SAFE_STYLE.includes(prop) && val.length <= 220 && !/url\s*\(|expression|javascript:/i.test(val)) keep.push(prop + ":" + val);
          });
          if (keep.length) el.setAttribute("style", keep.join(";"));
          else el.removeAttribute("style");
          return;
        }
        if (n === "href" || n === "src" || n === "alt" || n === "title" || n === "class") return;
        if (Object.prototype.hasOwnProperty.call(SAFE_ATTR, n)) {
          if (SAFE_ATTR[n].test(a.value.trim())) return;
          return el.removeAttribute(a.name);
        }
        el.removeAttribute(a.name);
      });
      if (el.tagName === "A" && el.getAttribute("href")) {
        el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener");
      }
      if (el.tagName === "IMG") { el.removeAttribute("width"); el.removeAttribute("height"); }
    });
    // 표는 문서 서식 클래스를 '보태기만' 하고, 원래 클래스·첫 행 구조(양식 표)는 건드리지 않는다.
    root.querySelectorAll("table").forEach((t) => {
      if (!t.classList.contains("doc-table")) t.classList.add("doc-table");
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
  const kidsOf = (el, name) => Array.from((el && el.children) || []).filter((c) => local(c) === name);
  const firstKid = (el, name) => kidsOf(el, name)[0] || null;
  const allOf = (el, name) => {
    if (!el || !el.getElementsByTagName) return [];
    return Array.from(el.getElementsByTagName("*")).filter((c) => local(c) === name);
  };
  const hwpxColor = (c) => {
    const s = String(c == null ? "" : c).trim();
    if (!s || /^none$/i.test(s) || /^transparent$/i.test(s)) return "";
    if (/^#[0-9a-f]{3,8}$/i.test(s)) return s.toUpperCase();
    if (/^[0-9a-f]{6}$/i.test(s)) return "#" + s.toUpperCase();
    return "";
  };

  /* header.xml → 테두리/채우기(faceColor), 글자 모양(굵기·색·크기), 문단 모양(정렬·줄 간격) */
  const parseHwpxHeader = (xml) => {
    const header = { borderFills: new Map(), charProps: new Map(), paraProps: new Map() };
    if (!xml) return header;
    let doc;
    try { doc = new DOMParser().parseFromString(xml, "application/xml"); } catch (e) { return header; }
    if (!doc || !doc.documentElement) return header;
    const root = doc.documentElement;

    allOf(root, "borderfill").forEach((bf) => {
      const id = bf.getAttribute("id");
      if (id == null) return;
      let face = "";
      const brush = allOf(bf, "winbrush")[0] || allOf(bf, "brush")[0];
      if (brush) face = hwpxColor(brush.getAttribute("faceColor") || brush.getAttribute("faceColor2") || "");
      const borders = {};
      ["left", "right", "top", "bottom"].forEach((side) => {
        const b = allOf(bf, side + "border")[0];
        if (!b) return;
        const type = String(b.getAttribute("type") || "").toUpperCase();
        if (type === "NONE") { borders[side] = "none"; return; }
        borders[side] = { type, width: b.getAttribute("width") || "0.12 mm", color: hwpxColor(b.getAttribute("color") || "") || "#000000" };
      });
      header.borderFills.set(String(id), { face, borders });
    });

    allOf(root, "charpr").forEach((cp) => {
      const id = cp.getAttribute("id");
      if (id == null) return;
      const h = parseFloat(cp.getAttribute("height") || "");
      const pt = isFinite(h) && h > 0 ? (h > 400 ? h / 100 : h) : 0;
      const color = hwpxColor(cp.getAttribute("textColor") || "");
      const boldEl = firstKid(cp, "bold");
      const bold = !!boldEl && !/^(0|false)$/i.test(boldEl.getAttribute("val") || "");
      const italEl = firstKid(cp, "italic");
      const italic = !!italEl && !/^(0|false)$/i.test(italEl.getAttribute("val") || "");
      const uEl = firstKid(cp, "underline");
      const underline = !!uEl && !/^NONE$/i.test(uEl.getAttribute("type") || "NONE");
      const sEl = firstKid(cp, "strikeout");
      const strike = !!sEl && !/^NONE$/i.test(sEl.getAttribute("shape") || "NONE");
      header.charProps.set(String(id), { pt, color, bold, italic, underline, strike });
    });

    allOf(root, "parapr").forEach((pp) => {
      const id = pp.getAttribute("id");
      if (id == null) return;
      const al = firstKid(pp, "align");
      let align = (al ? (al.getAttribute("horizontal") || "") : "").toUpperCase();
      if (align === "JUSTIFY" || align === "DISTRIBUTE") align = "justify";
      else if (align === "LEFT") align = "left";
      else if (align === "CENTER") align = "center";
      else if (align === "RIGHT") align = "right";
      else align = "";
      let lineHeight = 0;
      const ls = firstKid(pp, "linespacing");
      if (ls && /percent/i.test(ls.getAttribute("type") || "")) {
        const v = parseFloat(ls.getAttribute("value") || "");
        if (isFinite(v) && v > 0) lineHeight = Math.max(1, Math.min(2.6, v / 100));
      }
      const marginEl = firstKid(pp, "margin") || firstKid(pp, "intent");
      header.paraProps.set(String(id), { align, lineHeight });
    });
    return header;
  };

  const hwpxRenderer = (header, media) => {
    const styleAttr = (styles) => styles.filter(Boolean).join(";");

    const charStyle = (id) => {
      const c = header.charProps.get(String(id == null ? "0" : id)) || header.charProps.get("0");
      if (!c) return "";
      const st = [];
      if (c.pt > 0) st.push("font-size:" + Number(c.pt.toFixed(1)) + "pt");
      if (c.color && c.color.toUpperCase() !== "#000000") st.push("color:" + c.color);
      if (c.bold) st.push("font-weight:700");
      if (c.italic) st.push("font-style:italic");
      if (c.underline && c.strike) st.push("text-decoration:underline line-through");
      else if (c.underline) st.push("text-decoration:underline");
      else if (c.strike) st.push("text-decoration:line-through");
      return st.join(";");
    };

    const paraStyle = (id) => {
      const p = header.paraProps.get(String(id == null ? "0" : id));
      const st = [];
      if (p && p.align) st.push("text-align:" + p.align);
      if (p && p.lineHeight > 0) st.push("line-height:" + Number(p.lineHeight.toFixed(2)));
      return st.join(";");
    };

    const borderCss = (b) => {
      if (!b) return "";
      if (b === "none") return "none";
      const mm = parseFloat(b.width);
      const px = Math.max(1, Math.min(4, (isFinite(mm) && mm > 0 ? mm : 0.12) * 3.78));
      const type = String(b.type || "SOLID").toUpperCase();
      const line = /DASH/i.test(type) ? "dashed" : /DOT/i.test(type) ? "dotted" : /DOUBLE/i.test(type) ? "double" : "solid";
      return px.toFixed(2) + "px " + line + " " + (b.color || "#334155");
    };

    const picHTML = (pic) => {
      const imgEl = firstKid(pic, "img") || allOf(pic, "img")[0] || firstKid(pic, "imgbinaryitem");
      let ref = "";
      if (imgEl) ref = imgEl.getAttribute("binaryItemIDRef") || imgEl.getAttribute("binaryItemIdRef") || imgEl.getAttribute("src") || imgEl.getAttribute("href") || "";
      if (!ref) ref = pic.getAttribute("binaryItemIDRef") || "";
      const key = String(ref).split(/[\/\\]/).pop().replace(/\.[^.]+$/, "").toLowerCase();
      const data = key ? (media.get(key) || media.get(key.replace(/\s+/g, ""))) : "";
      if (!data) return "";
      const sz = firstKid(pic, "sz");
      const w = sz ? Number(sz.getAttribute("width") || 0) : 0;
      const wpx = w > 0 ? Math.round(Math.min(w / 75, 1400)) : 0;
      const st = (wpx > 0 ? "width:" + wpx + "px;" : "") + "max-width:100%;height:auto;";
      return '<img src="' + data + '" alt="문서 그림" style="' + st + '">';
    };

    function paragraph(p, out) {
      const pst = paraStyle(p.getAttribute("paraPrIDRef"));
      const open = pst ? '<p style="' + pst + '">' : "<p>";
      let inline = "";
      let emitted = false;
      const flush = () => {
        if (inline !== "") { out.push(open + inline + "</p>"); inline = ""; emitted = true; }
      };
      const walkRun = (node, cs) => {
        let buf = "";
        const flushBuf = () => { if (buf !== "") { inline += cs ? '<span style="' + cs + '">' + buf + "</span>" : buf; buf = ""; } };
        Array.from(node.children || []).forEach((ch) => {
          const ln = local(ch);
          if (ln === "t") buf += esc(ch.textContent || "");
          else if (ln === "tab") buf += "&nbsp;&nbsp;&nbsp;&nbsp;";
          else if (ln === "linebreak" || ln === "br") buf += "<br>";
          else if (ln === "tbl") { flushBuf(); flush(); out.push(table(ch)); emitted = true; }
          else if (ln === "pic") { buf += picHTML(ch); }
          else if (ln === "eq" || ln === "equation") { /* 수식은 생략 */ }
          else if (ch.children && ch.children.length) walkRun(ch, cs);
        });
        flushBuf();
      };
      Array.from(p.children || []).forEach((ch) => {
        const ln = local(ch);
        if (ln === "run") walkRun(ch, charStyle(ch.getAttribute("charPrIDRef")));
        else if (ln === "tbl") { flush(); out.push(table(ch)); emitted = true; }
        else if (ln === "pic") { inline += picHTML(ch); }
        else if (ln === "ctrl") {
          const t = allOf(ch, "tbl")[0];
          if (t) { flush(); out.push(table(t)); emitted = true; }
        } else if (ln === "linesegarray" || ln === "lineseg") { /* 줄 배치 정보 */ }
      });
      if (inline !== "" || !emitted) out.push(open + inline + "</p>");
    }

    function table(tbl) {
      const rows = kidsOf(tbl, "tr").length
        ? kidsOf(tbl, "tr")
        : allOf(tbl, "tr").filter((tr) => { let p = tr.parentNode; while (p && local(p) !== "tbl") p = p.parentNode; return p === tbl; });
      if (!rows.length) return "";
      const info = rows.map((tr, ri) => {
        let curCol = 0;
        return kidsOf(tr, "tc").map((tc, ci) => {
          const addr = firstKid(tc, "celladdr");
          const cs = firstKid(tc, "cellspan");
          const sz = firstKid(tc, "cellsz");
          let colAddr = addr ? Number(addr.getAttribute("colAddr") || 0) : curCol;
          if (!isFinite(colAddr) || colAddr < 0) colAddr = curCol;
          const colSpan = Math.max(1, Number((cs && (cs.getAttribute("colSpan") || cs.getAttribute("colspan"))) || 1));
          const rowSpan = Math.max(1, Number((cs && (cs.getAttribute("rowSpan") || cs.getAttribute("rowspan"))) || 1));
          curCol = colAddr + colSpan;
          const w = sz ? Number(sz.getAttribute("width") || 0) : 0;
          return { tc, colAddr, colSpan, rowSpan, w: isFinite(w) ? w : 0 };
        });
      });
      let colCount = Math.max(1, Number(tbl.getAttribute("colCnt") || 0) || 0);
      info.forEach((row) => row.forEach((c) => { colCount = Math.max(colCount, c.colAddr + c.colSpan); }));
      const cols = new Array(colCount).fill(0);
      info.forEach((row) => row.forEach((c) => { if (c.colSpan === 1 && c.w > 0) cols[c.colAddr] = Math.max(cols[c.colAddr] || 0, c.w); }));
      info.forEach((row) => row.forEach((c) => {
        if (c.colSpan <= 1 || c.w <= 0) return;
        const unk = [];
        let known = 0;
        for (let i = c.colAddr; i < c.colAddr + c.colSpan; i++) { if (cols[i] > 0) known += cols[i]; else unk.push(i); }
        if (!unk.length) return;
        const per = Math.max(1, (c.w - known) / unk.length);
        if (per > 0) unk.forEach((i) => { cols[i] = per; });
      }));
      const knownCols = cols.filter((w) => w > 0);
      const avg = knownCols.length ? knownCols.reduce((a, b) => a + b, 0) / knownCols.length : 1;
      for (let i = 0; i < cols.length; i++) if (!(cols[i] > 0)) cols[i] = avg;
      let colgroup = "";
      if (cols.some((w) => w > 0)) {
        let total = cols.reduce((a, b) => a + b, 0) || 1;
        let pcts = cols.map((w) => Math.max(3.5, (w / total) * 100));
        const sum = pcts.reduce((a, b) => a + b, 0) || 1;
        pcts = pcts.map((p) => (p / sum) * 100);
        colgroup = "<colgroup>" + pcts.map((p) => '<col style="width:' + p.toFixed(2) + '%">').join("") + "</colgroup>";
      }
      const tdsOf = (tr, rIdx) => {
        const list = info[rIdx];
        return list.map((c) => {
          const tc = c.tc;
          const st = [];
          const bf = header.borderFills.get(String(tc.getAttribute("borderFillIDRef") || ""));
          if (bf) {
            if (bf.face) st.push("background-color:" + bf.face);
            ["left", "right", "top", "bottom"].forEach((side) => {
              const v = borderCss(bf.borders[side]);
              if (v) st.push("border-" + side + ":" + v);
            });
          }
          const sub = firstKid(tc, "sublist");
          const va = String((sub && sub.getAttribute("vertAlign")) || "CENTER").toUpperCase();
          st.push("vertical-align:" + (va === "TOP" ? "top" : va === "BOTTOM" ? "bottom" : "middle"));
          const cm = firstKid(tc, "cellmargin");
          if (cm) {
            const u2px = (v) => { const n = parseFloat(v); return isFinite(n) ? Math.max(0, Math.min(24, n / 75)) : 0; };
            const l = u2px(cm.getAttribute("left") || 0), r = u2px(cm.getAttribute("right") || 0);
            const t = u2px(cm.getAttribute("top") || 0), b = u2px(cm.getAttribute("bottom") || 0);
            st.push("padding:" + t.toFixed(1) + "px " + r.toFixed(1) + "px " + b.toFixed(1) + "px " + l.toFixed(1) + "px");
          }
          let blocks = [];
          if (sub) {
            Array.from(sub.children || []).forEach((ch) => {
              const ln = local(ch);
              if (ln === "p") paragraph(ch, blocks);
              else if (ln === "tbl") blocks.push(table(ch));
              else if (ln === "pic") blocks.push(picHTML(ch));
            });
          } else {
            const txt = (tc.textContent || "").trim();
            if (txt) blocks.push("<p>" + esc(txt) + "</p>");
          }
          const isEmptyPara = (h) => /^<p[^>]*>(<br>)*<\/p>$/.test(h);
          if (blocks.some((h) => !isEmptyPara(h) && h !== "")) blocks = blocks.filter((h) => !isEmptyPara(h));
          let inner = blocks.join("");
          if (!inner.trim() || (!/<(table|img)/i.test(inner) && !(tc.textContent || "").trim())) inner = "&nbsp;";
          let span = "";
          if (c.colSpan > 1) span += ' colspan="' + c.colSpan + '"';
          if (c.rowSpan > 1) span += ' rowspan="' + c.rowSpan + '"';
          const sst = styleAttr(st);
          return "<td" + span + (sst ? ' style="' + sst + '"' : "") + ">" + inner + "</td>";
        }).join("");
      };
      const body = rows.map((tr, ri) => "<tr>" + tdsOf(tr, ri) + "</tr>").join("");
      return '<table class="doc-table hwpx-table">' + colgroup + "<tbody>" + body + "</tbody></table>";
    }

    const section = (xml) => {
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      if (doc.getElementsByTagName("parsererror").length) throw new Error("한글 문서 구조를 읽지 못했습니다.");
      const out = [];
      const walk = (node) => {
        Array.from(node.children || []).forEach((ch) => {
          const ln = local(ch);
          if (ln === "p") paragraph(ch, out);
          else if (ln === "tbl") out.push(table(ch));
          else if (["sec", "sublist", "body", "head", "foot", "page"].includes(ln)) walk(ch);
        });
      };
      walk(doc.documentElement);
      if (!out.length && doc.documentElement.textContent.trim()) out.push("<p>" + esc(doc.documentElement.textContent.trim()) + "</p>");
      return out.join("");
    };
    return { section };
  };

  const HWPX_IMG_MIME = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp",
    webp: "image/webp", svg: "image/svg+xml"
  };

  const parseHwpx = async (buf) => {
    await ensureZip();
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files)
      .filter((n) => /^Contents\/section\d+\.xml$/i.test(n))
      .sort((a, b) => (Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0])));
    if (!names.length) throw new Error("한글(.hwpx) 문서의 본문(section)을 찾지 못했습니다.");
    let header = { borderFills: new Map(), charProps: new Map(), paraProps: new Map() };
    const hfName = Object.keys(zip.files).find((n) => /^Contents\/header\.xml$/i.test(n));
    if (hfName) {
      try { header = parseHwpxHeader(await zip.file(hfName).async("string")); } catch (e) { console.warn("hwpx header", e); }
    }
    const media = new Map();
    const binNames = Object.keys(zip.files).filter((n) => /^BinData\//i.test(n) && !zip.files[n].dir);
    for (const n of binNames) {
      const e = extOf(n);
      const mime = HWPX_IMG_MIME[e];
      if (!mime) continue;
      try {
        const b64 = await zip.file(n).async("base64");
        const key = n.split("/").pop().replace(/\.[^.]+$/, "").toLowerCase();
        media.set(key, "data:" + mime + ";base64," + b64);
      } catch (e) { /* 그림 하나를 못 읽어도 문서는 계속 */ }
    }
    const renderer = hwpxRenderer(header, media);
    let html = "";
    for (const n of names) html += renderer.section(await zip.file(n).async("string"));
    return html;
  };

  /* ---------------- XLSX (여러 시트 · 병합 셀 · 채우기 색) ---------------- */
  const XLSX_NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const XLSX_INDEXED = ["#000000","#FFFFFF","#FF0000","#00FF00","#0000FF","#FFFF00","#FF00FF","#00FFFF","#000000","#FFFFFF","#FF0000","#00FF00","#0000FF","#FFFF00","#FF00FF","#00FFFF","#800000","#008000","#000080","#808000","#800080","#008080","#C0C0C0","#808080","#9999FF","#993366","#FFFFCC","#CCFFFF","#660066","#FF8080","#0066CC","#CCCCFF","#000080","#FF00FF","#FFFF00","#00FFFF","#800080","#800000","#008080","#0000FF","#00CCFF","#CCFFFF","#CCFFCC","#FFFF99","#99CCFF","#FF99CC","#CC99FF","#FFCC99","#3366FF","#33CCCC","#99CC00","#FFCC00","#FF9900","#FF6600","#666699","#969696","#003366","#339966","#003300","#333300","#993300","#993366","#333399","#333333"];
  const XLSX_THEME = ["#FFFFFF","#000000","#E7E6E6","#44546A","#4472C4","#ED7D31","#A5A5A5","#FFC000","#5B9BD5","#70AD47"];
  const xlsxRead = async (zip, re) => {
    const name = Object.keys(zip.files).find((n) => re.test(n) && !zip.files[n].dir);
    return name ? zip.file(name).async("string") : null;
  };
  const xmlDoc = (text) => new DOMParser().parseFromString(text || "", "application/xml");
  const xlsxColNum = (letters) => { let n = 0; for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n; };
  const xlsxRef = (ref) => {
    const m = /^\s*\$?([A-Z]{1,3})\$?(\d{1,7})\s*$/i.exec(String(ref || ""));
    return m ? { c: xlsxColNum(m[1]), r: Number(m[2]) } : null;
  };
  const xlsxColorOf = (el) => {
    if (!el) return "";
    const rgb = el.getAttribute("rgb");
    if (rgb) {
      const s = String(rgb).replace(/^#/, "");
      if (/^[0-9a-f]{6}$/i.test(s)) return "#" + s.toUpperCase();
      if (/^[0-9a-f]{8}$/i.test(s)) return "#" + s.slice(2).toUpperCase();
    }
    const idx = el.getAttribute("indexed");
    if (idx != null && idx !== "") { const c = XLSX_INDEXED[Number(idx)]; if (c) return c; }
    const theme = el.getAttribute("theme");
    if (theme != null && theme !== "") { const c = XLSX_THEME[Number(theme)]; if (c) return c; }
    return "";
  };
  const xlsxText = (node) => {
    let s = "";
    Array.from((node && node.children) || []).forEach((ch) => {
      const l = local(ch);
      if (l === "rph" || l === "phoneticpr") return;
      if (l === "t") s += ch.textContent || "";
      else s += xlsxText(ch);
    });
    return s;
  };
  const parseXlsxShared = (doc) => {
    const out = [];
    if (!doc || !doc.documentElement) return out;
    allOf(doc.documentElement, "si").forEach((si) => out.push(xlsxText(si)));
    return out;
  };
  const parseXlsxStyles = (doc) => {
    const fills = [], fonts = [], xfs = [];
    if (!doc || !doc.documentElement) return { fills, fonts, xfs };
    const root = doc.documentElement;
    const fillsEl = allOf(root, "fills")[0];
    if (fillsEl) kidsOf(fillsEl, "fill").forEach((f) => {
      let color = "";
      const pf = firstKid(f, "patternfill") || allOf(f, "patternfill")[0];
      if (pf) {
        const pt = String(pf.getAttribute("patternType") || "").toLowerCase();
        const fg = firstKid(pf, "fgcolor");
        const bg = firstKid(pf, "bgcolor");
        if (pt !== "none") color = xlsxColorOf(fg) || (pt === "solid" ? xlsxColorOf(bg) : "");
      } else {
        const gf = allOf(f, "gradientfill")[0];
        if (gf) { const stop = allOf(gf, "stop")[0]; if (stop) color = xlsxColorOf(firstKid(stop, "color")); }
      }
      fills.push(color || "");
    });
    const fontsEl = allOf(root, "fonts")[0];
    if (fontsEl) kidsOf(fontsEl, "font").forEach((fn) => {
      const b = firstKid(fn, "b");
      const bold = !!b && !/^(0|false)$/i.test(b.getAttribute("val") || "");
      const color = xlsxColorOf(firstKid(fn, "color"));
      fonts.push({ bold, color });
    });
    const xfList = allOf(root, "cellxfs")[0];
    if (xfList) kidsOf(xfList, "xf").forEach((xf) => {
      xfs.push({ fillId: Number(xf.getAttribute("fillId") || 0), fontId: Number(xf.getAttribute("fontId") || 0) });
    });
    return { fills, fonts, xfs };
  };
  const parseXlsxSheet = (xml, shared, styles) => {
    const doc = xmlDoc(xml);
    if (doc.getElementsByTagName("parsererror").length) throw new Error("엑셀 시트를 읽지 못했습니다.");
    const root = doc.documentElement;
    const rowsMap = new Map();
    let maxR = 0, maxC = 0, maxRowAny = 0, rowLimitHit = 0;
    const ROW_LIMIT = 400, COL_LIMIT = 60;
    const sheetData = allOf(root, "sheetdata")[0];
    if (sheetData) {
      let autoRow = 0;
      kidsOf(sheetData, "row").forEach((rowEl) => {
        let r = Number(rowEl.getAttribute("r") || 0);
        if (!r) r = autoRow + 1;
        autoRow = r;
        let autoCol = 0;
        kidsOf(rowEl, "c").forEach((cEl) => {
          const ref = xlsxRef(cEl.getAttribute("r"));
          let col = ref ? ref.c : autoCol + 1;
          if (ref) r = ref.r || r;
          autoCol = col;
          if (!(r > 0) || !(col > 0)) return;
          const t = String(cEl.getAttribute("t") || "").toLowerCase();
          let val = "";
          if (t === "inlinestr") { const is = firstKid(cEl, "is"); val = is ? xlsxText(is) : ""; }
          else {
            const v = firstKid(cEl, "v");
            const raw = v ? (v.textContent || "") : "";
            if (t === "s") { const si = Number(raw); val = shared[si] != null ? shared[si] : ""; }
            else if (t === "b") val = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
            else if (raw === "") val = "";
            else if (t === "str" || t === "e") val = raw;
            else if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw)) {
              const n = Number(raw);
              val = isFinite(n) ? String(Number(n.toPrecision(12))) : raw;
            } else val = raw;
          }
          const xf = styles.xfs[Number(cEl.getAttribute("s") || 0)];
          const fill = xf ? (styles.fills[xf.fillId] || "") : "";
          const font = xf ? styles.fonts[xf.fontId] : null;
          const cell = { text: String(val == null ? "" : val), fill, bold: !!(font && font.bold), color: (font && font.color) || "" };
          if (cell.text === "" && !fill && !cell.bold && !cell.color) return;
          if (!rowsMap.has(r)) rowsMap.set(r, new Map());
          rowsMap.get(r).set(col, cell);
          if (r > maxRowAny) maxRowAny = r;
          if (r <= ROW_LIMIT) maxR = Math.max(maxR, r);
          maxC = Math.max(maxC, col);
        });
      });
    }
    const merges = new Map();
    const covered = new Set();
    const mcEl = allOf(root, "mergecells")[0];
    if (mcEl) kidsOf(mcEl, "mergecell").forEach((m) => {
      const parts = String(m.getAttribute("ref") || "").split(":");
      const a = xlsxRef(parts[0]), b = xlsxRef(parts[1] || parts[0]);
      if (!a || !b) return;
      const r1 = Math.min(a.r, b.r), r2 = Math.max(a.r, b.r), c1 = Math.min(a.c, b.c), c2 = Math.max(a.c, b.c);
      if (r1 > ROW_LIMIT) return;
      const rr2 = Math.min(r2, ROW_LIMIT);
      merges.set(r1 + "," + c1, { rowSpan: rr2 - r1 + 1, colSpan: c2 - c1 + 1 });
      for (let r = r1; r <= rr2; r++) for (let c = c1; c <= c2; c++) { if (r === r1 && c === c1) continue; covered.add(r + "," + c); }
      maxR = Math.max(maxR, rr2); maxC = Math.max(maxC, c2); maxRowAny = Math.max(maxRowAny, r2);
    });
    if (maxC > COL_LIMIT) maxC = COL_LIMIT;
    if (rowsMap.size && !maxR) maxR = Math.min(maxRowAny, ROW_LIMIT);
    if (!maxR) maxR = 1;
    if (!maxC) maxC = 1;
    /* 열 너비 → 비율 */
    const colW = new Array(maxC + 1).fill(0);
    const colsEl = allOf(root, "cols")[0];
    if (colsEl) kidsOf(colsEl, "col").forEach((c) => {
      const mn = Number(c.getAttribute("min") || 0), mx = Number(c.getAttribute("max") || 0), w = parseFloat(c.getAttribute("width") || "0");
      if (mn > 0 && mx >= mn && w > 0) for (let i = mn; i <= Math.min(mx, maxC); i++) colW[i] = w;
    });
    let colgroup = "";
    if (colW.some((w) => w > 0)) {
      const total = colW.slice(1).reduce((a, b) => a + b, 0);
      const cells = [];
      for (let c = 1; c <= maxC; c++) cells.push('<col style="width:' + ((colW[c] > 0 ? colW[c] : 8.43) / (total || 1) * 100).toFixed(2) + '%">');
      colgroup = "<colgroup>" + cells.join("") + "</colgroup>";
    }
    let body = "";
    for (let r = 1; r <= maxR; r++) {
      const row = rowsMap.get(r);
      if (!row) continue;
      let tds = "";
      for (let c = 1; c <= maxC; c++) {
        const key = r + "," + c;
        if (covered.has(key)) continue;
        const cell = row.get(c);
        const mg = merges.get(key);
        let span = "";
        if (mg) { if (mg.colSpan > 1) span += ' colspan="' + mg.colSpan + '"'; if (mg.rowSpan > 1) span += ' rowspan="' + mg.rowSpan + '"'; }
        const st = [];
        if (cell && cell.fill) st.push("background-color:" + cell.fill);
        if (cell && cell.bold) st.push("font-weight:700");
        if (cell && cell.color) st.push("color:" + cell.color);
        const txt = cell ? esc(cell.text).replace(/\r?\n/g, "<br>") : "";
        tds += "<td" + span + (st.length ? ' style="' + st.join(";") + '"' : "") + ">" + (txt || "&nbsp;") + "</td>";
      }
      if (tds) body += "<tr>" + tds + "</tr>";
    }
    let note = "";
    if (maxRowAny > ROW_LIMIT) note = '<p class="xlsx-more-note">전체 ' + maxRowAny + "행 중 " + ROW_LIMIT + "행까지 미리 보여 줍니다. 나머지는 원본 파일에서 확인해 주세요.</p>";
    if (maxC >= COL_LIMIT) note += '<p class="xlsx-more-note">열이 많아 가로 ' + COL_LIMIT + "열까지 표시합니다. 표는 좌우로 밀어서 볼 수 있습니다.</p>";
    return { html: '<table class="doc-table xlsx-table">' + colgroup + "<tbody>" + body + "</tbody></table>" + note, rows: maxRowAny };
  };
  const parseXlsx = async (buf) => {
    await ensureZip();
    const zip = await JSZip.loadAsync(buf);
    const wbXml = await xlsxRead(zip, /^xl\/workbook\.xml$/i);
    if (!wbXml) throw new Error("엑셀(.xlsx) 통합 문서를 읽지 못했습니다.");
    const wb = xmlDoc(wbXml);
    if (wb.getElementsByTagName("parsererror").length) throw new Error("엑셀(.xlsx) 통합 문서를 읽지 못했습니다.");
    const rels = new Map();
    const relsXml = await xlsxRead(zip, /^xl\/_rels\/workbook\.xml\.rels$/i);
    if (relsXml) {
      const rd = xmlDoc(relsXml);
      allOf(rd.documentElement, "relationship").forEach((el) => {
        const id = el.getAttribute("Id") || el.getAttribute("id");
        const target = el.getAttribute("Target") || el.getAttribute("target");
        if (id && target) rels.set(id, target);
      });
    }
    const ssXml = await xlsxRead(zip, /^xl\/sharedStrings\.xml$/i);
    const shared = parseXlsxShared(ssXml ? xmlDoc(ssXml) : null);
    const stXml = await xlsxRead(zip, /^xl\/styles\.xml$/i);
    const styles = parseXlsxStyles(stXml ? xmlDoc(stXml) : null);
    const resolveTarget = (t) => {
      let s = String(t || "").replace(/\\/g, "/");
      if (!s || /^https?:/i.test(s)) return "";
      if (s.startsWith("/")) s = s.slice(1);
      if (/^xl\//i.test(s)) return s;
      const out = [];
      ("xl/" + s).split("/").forEach((p) => { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); });
      return out.join("/");
    };
    const sheetEls = allOf(wb.documentElement, "sheet");
    const sheets = [];
    for (let i = 0; i < sheetEls.length; i++) {
      const el = sheetEls[i];
      const name = el.getAttribute("name") || ("시트 " + (i + 1));
      let rid = el.getAttribute("r:id") || el.getAttributeNS(XLSX_NS_REL, "id");
      if (!rid) { const at = Array.from(el.attributes || []).find((a) => /:id$/i.test(a.name) && a.name.toLowerCase() !== "sheetid"); if (at) rid = at.value; }
      let target = resolveTarget(rels.get(rid) || "");
      if (!target) target = "xl/worksheets/sheet" + (i + 1) + ".xml";
      const rx = new RegExp("^" + target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
      const sxml = await xlsxRead(zip, rx);
      if (!sxml) { sheets.push({ name, html: "<p>‘" + esc(name) + "’ 시트 내용을 찾지 못했습니다.</p>" }); continue; }
      const parsed = parseXlsxSheet(sxml, shared, styles);
      sheets.push({ name, html: sanitize(parsed.html) });
    }
    if (!sheets.length) throw new Error("엑셀 통합 문서에 표시할 시트가 없습니다.");
    return { sheets };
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
      throw new Error(`지원하지 않는 형식(.${ext || "?"})입니다. hwpx · docx · xlsx · txt · md · html · csv · pdf 파일을 불러올 수 있습니다.`);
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
      else if (ext === "xlsx") { const res = await parseXlsx(buf); html = res.sheets[0].html; }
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
  M.parseHwpx = parseHwpx;
  M.parseXlsx = parseXlsx;
  M.ensurePdf = ensurePdf;
  M.ensureZip = ensureZip;
  M.ensureMammoth = ensureMammoth;
  window.Importer = M;
})();
