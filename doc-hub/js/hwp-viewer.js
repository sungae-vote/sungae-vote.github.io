/* =====================================================================
   HwpViewer — 한글 5.0 바이너리(.hwp) 문서를 브라우저에서 바로 HTML로 그립니다.
   외부 라이브러리 없이 CFB(복합 파일) → 레코드 → 문단·표·그림 순으로 직접 읽고,
   앱의 .preview-doc 스타일(표 테두리·병합·배경색)에 맞춰 렌더링합니다.
   압축 해제만 pako(또는 브라우저 내장 DecompressionStream)를 씁니다.
   ===================================================================== */
(function (global) {
  "use strict";

  var CFB_SIG = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
  var ENDCHAIN = 0xFFFFFFFA;

  /* ---------------- 바이트 도우미 ---------------- */
  function Reader(buf) {
    this.b = buf;
    this.v = new DataView(buf.buffer ? buf.buffer : buf, buf.byteOffset || 0, buf.byteLength);
  }
  Reader.prototype.u8 = function (o) { return this.v.getUint8(o); };
  Reader.prototype.u16 = function (o) { return this.v.getUint16(o, true); };
  Reader.prototype.i16 = function (o) { return this.v.getInt16(o, true); };
  Reader.prototype.u32 = function (o) { return this.v.getUint32(o, true); };
  Reader.prototype.i32 = function (o) { return this.v.getInt32(o, true); };
  Reader.prototype.bytes = function (o, n) {
    return new Uint8Array(this.b.buffer || this.b, (this.b.byteOffset || 0) + o, n);
  };

  /* ---------------- CFB (Compound File Binary) ---------------- */
  function Cfb(u8) {
    for (var i = 0; i < 8; i++) if (u8[i] !== CFB_SIG[i]) throw new Error("한글 파일 형식이 아닙니다.");
    this.u8 = u8;
    var r = new Reader(u8);
    this.r = r;
    this.secSize = 1 << r.u16(30);
    this.miniSize = 1 << r.u16(32);
    this.numFat = r.u32(44);
    this.dirStart = r.u32(48);
    this.miniCutoff = r.u32(56);
    this.miniFatStart = r.u32(60);
    this.difatStart = r.u32(68);
    this._loadFat();
    this._loadDir();
    this._loadMiniFat();
  }
  Cfb.prototype.sector = function (sid) {
    var off = 512 + sid * this.secSize;
    var start = this.u8.byteOffset + off;
    var avail = Math.max(0, Math.min(this.secSize, this.u8.buffer.byteLength - start));
    return new Uint8Array(this.u8.buffer, start, avail);   // 파일 끝을 넘는 섹터는 있는 만큼만
  };
  Cfb.prototype._fatSectorIds = function () {
    var ids = [], i, sid;
    for (i = 0; i < 109; i++) {
      sid = this.r.u32(76 + i * 4);
      if (sid >= ENDCHAIN) break;
      ids.push(sid);
    }
    sid = this.difatStart;
    var guard = 0, per = this.secSize / 4 - 1;
    while (sid < ENDCHAIN && guard++ < 4096) {
      var s = new Reader(this.sector(sid));
      for (i = 0; i < per; i++) {
        var v = s.u32(i * 4);
        if (v < ENDCHAIN) ids.push(v);
      }
      sid = s.u32(per * 4);
    }
    return this.numFat ? ids.slice(0, this.numFat) : ids;
  };
  Cfb.prototype._loadFat = function () {
    var fat = [], ids = this._fatSectorIds(), i, k;
    for (k = 0; k < ids.length; k++) {
      var s = new Reader(this.sector(ids[k]));
      for (i = 0; i < this.secSize / 4; i++) fat.push(s.u32(i * 4));
    }
    this.fat = fat;
  };
  Cfb.prototype.chain = function (start) {
    var out = [], sid = start, guard = 0;
    while (sid < ENDCHAIN && guard++ < 200000) {
      out.push(sid);
      if (sid >= this.fat.length) break;
      sid = this.fat[sid];
    }
    return out;
  };
  Cfb.prototype._readChain = function (start, size) {
    var parts = [], total = 0, ids = this.chain(start), i;
    for (i = 0; i < ids.length; i++) {
      parts.push(this.sector(ids[i]));
      total += this.secSize;
    }
    var out = new Uint8Array(total), off = 0;
    for (i = 0; i < parts.length; i++) { out.set(parts[i], off); off += this.secSize; }
    return size != null ? out.subarray(0, size) : out;
  };
  Cfb.prototype._loadDir = function () {
    var raw = this._readChain(this.dirStart), r = new Reader(raw), entries = [];
    for (var i = 0; i + 128 <= raw.length; i += 128) {
      var nlen = r.u16(i + 64);
      var name = "";
      if (nlen >= 2) {
        var chars = [];
        for (var c = 0; c + 2 < nlen; c += 2) chars.push(r.u16(i + c));
        name = String.fromCharCode.apply(null, chars);
      }
      entries.push({
        name: name,
        type: r.u8(i + 66),
        start: r.u32(i + 116),
        size: r.u32(i + 120)
      });
    }
    this.entries = entries;
  };
  Cfb.prototype._loadMiniFat = function () {
    var r = new Reader(this._readChain(this.miniFatStart));
    this.miniFat = [];
    if (!this._readChain(this.miniFatStart).length) return;
    var n = this._readChain(this.miniFatStart).length / 4;
    for (var i = 0; i < n; i++) this.miniFat.push(r.u32(i * 4));
  };
  Cfb.prototype.miniStream = function () {
    if (this._mini) return this._mini;
    var root = null, i;
    for (i = 0; i < this.entries.length; i++) if (this.entries[i].type === 5) { root = this.entries[i]; break; }
    this._mini = root ? this._readChain(root.start, root.size) : new Uint8Array(0);
    return this._mini;
  };
  Cfb.prototype.stream = function (name) {
    for (var i = 0; i < this.entries.length; i++) {
      var e = this.entries[i];
      if (e.type !== 2 || e.name !== name) continue;
      if (e.size < this.miniCutoff) {
        var ms = this.miniStream(), out = new Uint8Array(e.size), sid = e.start, guard = 0, off = 0;
        while (sid < ENDCHAIN && guard++ < 200000) {
          var o = sid * this.miniSize;
          var len = Math.min(this.miniSize, e.size - off);
          out.set(ms.subarray(o, o + len), off);
          off += len;
          if (off >= e.size) break;
          if (sid >= this.miniFat.length) break;
          sid = this.miniFat[sid];
        }
        return out;
      }
      return this._readChain(e.start, e.size);
    }
    return null;
  };
  Cfb.prototype.list = function () { return this.entries; };

  /* ---------------- 압축 해제 ---------------- */
  function inflate(u8) {
    if (global.pako && global.pako.inflate) {
      try { return global.pako.inflate(u8); } catch (e) {
        try { return global.pako.inflateRaw(u8); } catch (e2) { /* 아래로 */ }
      }
    }
    return null; // DecompressionStream은 비동기라 여기서는 쓰지 않습니다.
  }

  /* ---------------- 레코드 ---------------- */
  function records(u8) {
    var r = new Reader(u8), out = [], i = 0, n = u8.length;
    while (i + 4 <= n) {
      var h = r.u32(i);
      i += 4;
      var tag = h & 0x3FF, level = (h >>> 10) & 0x3FF, size = (h >>> 20) & 0xFFF;
      if (size === 0xFFF) { size = r.u32(i); i += 4; }
      if (i + size > n) size = Math.max(0, n - i);
      out.push({ tag: tag, level: level, p: u8.subarray(i, i + size) });
      i += size;
    }
    return out;
  }

  var T = {
    PARA_HEADER: 66, PARA_TEXT: 67, PARA_CHAR_SHAPE: 68, PARA_LINE_SEG: 69,
    PARA_RANGE_TAG: 70, CTRL_HEADER: 71, LIST_HEADER: 72, TABLE: 77,
    SHAPE_PICTURE: 85,
    BIN_DATA: 18, FACE_NAME: 19, BORDER_FILL: 20, CHAR_SHAPE: 21,
    TAB_DEF: 22, NUMBERING: 23, BULLET: 24, PARA_SHAPE: 25, STYLE: 26
  };

  var CTRL_SIZE8 = { 0x00: false, 0x0A: false, 0x0D: false, 0x18: false, 0x1E: false, 0x1F: false };

  var BORDER_WIDTH_MM = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0];
  var BORDER_STYLE = ["none", "solid", "dashed", "dotted", "dashed", "dashed", "dashed", "dotted",
    "double", "double", "double", "double", "solid", "double", "solid", "solid"];

  /* ---------------- 문서 모델 ---------------- */
  function HwpDoc(bytes, opts) {
    opts = opts || {};
    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var cfb = new Cfb(u8);
    this.cfb = cfb;
    var fh = cfb.stream("FileHeader");
    if (!fh || fh.length < 40) throw new Error("이 파일은 한글 문서(FileHeader)가 아닙니다.");
    var sig = "";
    for (var i = 0; i < 17; i++) sig += String.fromCharCode(fh[i]);
    if (sig.indexOf("HWP Document File") !== 0) throw new Error("한글 문서 서명을 찾지 못했습니다.");
    var props = fh[36] | (fh[37] << 8) | (fh[38] << 16) | (fh[39] << 24);
    this.compressed = !!(props & 1);
    this.encrypted = !!(props & 2);
    this.distributed = !!(props & 4);
    this.versionRaw = fh[32] | (fh[33] << 8) | (fh[34] << 16) | (fh[35] << 24);
    this.version = [(this.versionRaw >> 24) & 0xFF, (this.versionRaw >> 16) & 0xFF,
      (this.versionRaw >> 8) & 0xFF, this.versionRaw & 0xFF].join(".");
    if (this.encrypted) throw new Error("암호가 걸린 한글 문서입니다. 한글에서 암호를 푼 뒤 올려 주세요.");

    this.faces = [];
    this.charShapes = [];
    this.paraShapes = [];
    this.borderFills = [];
    this.binData = [];
    this.images = {};
    this._readDocInfo(cfb.stream("DocInfo"));
    this._readBinData();
    this.sections = [];
    // SectionN 스트림은 BodyText·ViewText(배포용) 두 곳에 같은 이름으로 있을 수 있어
    // 이름별로 모아 두고, 실제로 문단 레코드가 읽히는 쪽을 씁니다.
    var byName = {};
    var order = [];
    for (var k = 0; k < cfb.entries.length; k++) {
      var e = cfb.entries[k];
      if (e.type !== 2) continue;
      var m = /(?:^|\/)Section(\d+)$/.exec(e.name);
      if (!m) continue;
      var key = "S" + parseInt(m[1], 10);
      if (!byName[key]) { byName[key] = []; order.push(key); }
      byName[key].push(e);
    }
    order.sort(function (a, b) { return parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10); });
    for (var oi = 0; oi < order.length; oi++) {
      var cands = byName[order[oi]], parsed = null;
      for (var ci = 0; ci < cands.length && !parsed; ci++) {
        var raw = cfb.stream(cands[ci].name);
        if (!raw || !raw.length) continue;
        var got = null;
        try { got = this._readSection(raw); } catch (err) { got = null; }
        if (got && got.length) parsed = got;
      }
      if (parsed) this.sections.push(parsed);
    }
    if (!this.sections.length) throw new Error("본문(Section) 스트림을 찾지 못했습니다.");
  }

  HwpDoc.prototype._decompress = function (u8) {
    if (!u8) return null;
    if (!this.compressed) return u8;
    var out = inflate(u8);
    if (out) return out;
    // 마지막 수단: 내장 해제기를 못 쓸 때 원본 그대로 시도
    return u8;
  };

  HwpDoc.prototype._readDocInfo = function (raw) {
    if (!raw) return;
    var buf = this._decompress(raw);
    var recs = records(buf), r = new Reader(buf);
    for (var i = 0; i < recs.length; i++) {
      var rec = recs[i], p = rec.p;
      if (rec.tag === T.FACE_NAME) this.faces.push(this._faceName(p));
      else if (rec.tag === T.CHAR_SHAPE) this.charShapes.push(this._charShape(p));
      else if (rec.tag === T.PARA_SHAPE) this.paraShapes.push(this._paraShape(p));
      else if (rec.tag === T.BORDER_FILL) this.borderFills.push(this._borderFill(p));
      else if (rec.tag === T.BIN_DATA) this.binData.push(this._binDataItem(p));
    }
  };

  HwpDoc.prototype._faceName = function (p) {
    var r = new Reader(p);
    var attr = r.u8(0), o = 1;
    var l1 = r.u16(o); o += 2;
    var name = "";
    for (var i = 0; i < l1; i++) { name += String.fromCharCode(r.u16(o)); o += 2; }
    if (attr & 0x80) { o += 1; var l2 = r.u16(o); o += 2 + 2 * l2; }
    if (attr & 0x40) o += 10;
    return name;
  };

  HwpDoc.prototype._charShape = function (p) {
    var r = new Reader(p), d = { fonts: [], ratios: [], spacings: [], relSizes: [], positions: [] };
    var i, o = 0;
    for (i = 0; i < 7; i++) { d.fonts.push(r.u16(o)); o += 2; }
    for (i = 0; i < 7; i++) { d.ratios.push(r.u8(o)); o += 1; }
    for (i = 0; i < 7; i++) { d.spacings.push(r.v.getInt8(o)); o += 1; }
    for (i = 0; i < 7; i++) { d.relSizes.push(r.v.getInt8(o)); o += 1; }
    for (i = 0; i < 7; i++) { d.positions.push(r.v.getInt8(o)); o += 1; }
    d.baseSize = r.i32(o); o += 4;
    d.flags = r.u32(o); o += 4;
    o += 2;
    d.textColor = r.u32(o); o += 4;
    d.underlineColor = r.u32(o); o += 4;
    d.shadeColor = r.u32(o); o += 4;
    d.shadowColor = r.u32(o); o += 4;
    d.borderFillId = p.length >= o + 2 ? r.u16(o) : 0; o += 2;
    d.strikeColor = p.length >= o + 4 ? r.u32(o) : 0;
    d.italic = !!(d.flags & 1);
    d.bold = !!(d.flags & 2);
    var ut = (d.flags >> 2) & 3;
    d.underline = ut === 1 ? 1 : (ut === 3 ? 3 : 0);
    var skFlag = (d.flags >> 18) & 7, skStyle = (d.flags >> 26) & 0xF;
    d.strike = skFlag !== 0 && skStyle <= 6;
    d.outline = (d.flags >> 8) & 7;
    d.superscript = !!((d.flags >> 15) & 1);
    d.subscript = !!((d.flags >> 16) & 1);
    return d;
  };

  HwpDoc.prototype._paraShape = function (p) {
    var r = new Reader(p), d = {};
    d.flags = r.u32(0);
    d.align = (d.flags >> 2) & 7;
    d.lineSpacingType = d.flags & 3;
    d.marginLeft = r.i32(4);
    d.marginRight = r.i32(8);
    d.indent = r.i32(12);
    d.marginTop = r.i32(16);
    d.marginBottom = r.i32(20);
    d.lineSpacing = r.i32(24);
    d.lineSpacing3 = p.length >= 54 ? r.i32(50) : d.lineSpacing;
    return d;
  };

  HwpDoc.prototype._borderFill = function (p) {
    var r = new Reader(p), d = { sides: [] };
    d.attr = r.u16(0);
    for (var i = 0; i < 5; i++) {
      var o = 2 + i * 6;
      d.sides.push({ stroke: r.u8(o) & 0x0F, width: r.u8(o + 1) & 0x0F, color: r.u32(o + 2) });
    }
    d.fillType = p.length >= 36 ? r.u32(32) : 0;
    d.fillColor = (d.fillType & 1) && p.length >= 40 ? r.u32(36) : 0;
    return d;
  };

  HwpDoc.prototype._binDataItem = function (p) {
    var r = new Reader(p), d = { attr: r.u16(0) }, type = d.attr & 0xF, o = 2;
    if (type === 0) {
      var l1 = r.u16(o); o += 2 + 2 * l1;
      var l2 = r.u16(o); o += 2 + 2 * l2;
    } else {
      d.id = p.length >= o + 2 ? r.u16(o) : 0; o += 2;
      var l3 = p.length >= o + 2 ? r.u16(o) : 0; o += 2;
      var ext = "";
      for (var i = 0; i < l3; i++) { ext += String.fromCharCode(r.u16(o)); o += 2; }
      d.ext = ext;
    }
    return d;
  };

  HwpDoc.prototype._readBinData = function () {
    for (var i = 0; i < this.cfb.entries.length; i++) {
      var e = this.cfb.entries[i];
      var m = /(?:^|\/)BIN([0-9A-Fa-f]{1,8})\.(\w+)$/.exec(e.name);
      if (!m) continue;
      var id = parseInt(m[1], 16);
      var data = this.cfb.stream(e.name);
      if (!data) continue;
      var ext = m[2].toLowerCase();
      var mime = ext === "png" ? "image/png" : ext === "gif" ? "image/gif"
        : ext === "bmp" ? "image/bmp" : ext === "svg" ? "image/svg+xml" : "image/jpeg";
      this.images[id] = { mime: mime, b64: base64(data) };
    }
  };

  function base64(u8) {
    var parts = [], CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CH, u8.length))));
    }
    try { return global.btoa(parts.join("")); } catch (e) { return ""; }
  }

  /* ---------------- 본문 ---------------- */
  HwpDoc.prototype._readSection = function (raw) {
    var buf = this._decompress(raw);
    var recs = records(buf);
    this._recs = recs;
    var flow = [], i = 0;
    while (i < recs.length) {
      var rec = recs[i];
      if (rec.level === 0 && rec.tag === T.PARA_HEADER) {
        var res = this._paragraph(i);
        flow.push(res.node);
        i = res.next;
      } else {
        i++;
      }
    }
    return flow;
  };

  HwpDoc.prototype._childEnd = function (i) {
    var lv0 = this._recs[i].level, j = i + 1;
    while (j < this._recs.length && this._recs[j].level > lv0) j++;
    return j;
  };

  HwpDoc.prototype._paragraph = function (i) {
    var rec = this._recs[i], p = rec.p, r = new Reader(p), lv = rec.level;
    var node = { type: "p", runs: [], children: [], shape: 0, split: 0, ctrl: [] };
    node.nchars = r.u32(0) & 0x7FFFFFFF;
    node.ctrlMask = r.u32(4);
    node.shape = r.u16(8);
    node.split = r.u8(11);
    var text = null, shapes = [], ctrls = [], j = i + 1;
    while (j < this._recs.length && this._recs[j].level > lv) {
      var c = this._recs[j];
      if (c.level === lv + 1) {
        if (c.tag === T.PARA_TEXT) text = c.p;
        else if (c.tag === T.PARA_CHAR_SHAPE) {
          var cr = new Reader(c.p);
          for (var m = 0; m + 8 <= c.p.length; m += 8) shapes.push([cr.u32(m), cr.u32(m + 4)]);
        } else if (c.tag === T.CTRL_HEADER) ctrls.push(j);
      }
      j++;
    }
    node.runs = this._runs(text, shapes);
    for (var k = 0; k < ctrls.length; k++) {
      var ci = ctrls[k], cp = this._recs[ci].p;
      var chid = cp.length >= 4 ? String.fromCharCode(cp[3], cp[2], cp[1], cp[0]) : "";
      if (chid === "tbl ") {
        var t = this._table(ci);
        if (t) node.children.push(t);
      } else if (chid === "$pic" || chid === "gso " || chid === "$con") {
        var pic = this._picture(ci);
        if (pic) node.children.push(pic);
      }
    }
    return { node: node, next: j };
  };

  HwpDoc.prototype._runs = function (text, shapes) {
    if (!text || !text.length) return [];
    var r = new Reader(text), n = text.length >> 1, k = 0, out = [], curShape = null, buf = "";
    function shapeAt(pos) {
      var sid = 0;
      for (var q = 0; q < shapes.length; q++) {
        if (shapes[q][0] <= pos) sid = shapes[q][1]; else break;
      }
      return sid;
    }
    function push(piece, sid) {
      if (sid !== curShape) {
        if (buf) out.push({ t: buf, s: curShape });
        buf = piece; curShape = sid;
      } else buf += piece;
    }
    while (k < n) {
      var c = r.u16(k * 2), size = 1, piece = "";
      if (c <= 0x1F && !(c in CTRL_SIZE8)) size = 8;
      var sid = shapeAt(k);
      if (size === 8) {
        // 컨트롤 문자: 표·그림·각주 등은 따로 그리므로 본문에서는 건너뜁니다.
        if (c === 0x09) piece = "    ";
        k += 8;
        if (piece) push(piece, sid);
        continue;
      }
      if (c === 0x0A) piece = "\n";
      else if (c === 0x1E || c === 0x1F) piece = " ";
      else if (c === 0x00 || c === 0x0D || c === 0x18) piece = "";
      else if (c >= 0xE000 && c <= 0xF8FF) piece = symbolChar(c);
      else piece = String.fromCharCode(c);
      k++;
      push(piece, sid);
    }
    if (buf) out.push({ t: buf, s: curShape });
    return out;
  };

  function symbolChar(c) {
    // 한글 기호 글꼴의 사설 영역 문자 → 자주 쓰는 것만 옮깁니다.
    if (c === 0xF06D) return "●";
    if (c === 0xF06C) return "○";
    if (c === 0xF02D) return "-";
    if (c === 0xF0A7) return "▪";
    return "";
  }

  HwpDoc.prototype._table = function (i) {
    var rec = this._recs[i], lv = rec.level, end = this._childEnd(i);
    var info = null, cells = [], cur = null, j;
    for (j = i + 1; j < end; j++) {
      var c = this._recs[j];
      if (c.level === lv + 1) {
        if (c.tag === T.TABLE) { info = this._tableInfo(c.p); cur = null; }
        else if (c.tag === T.LIST_HEADER && c.p.length >= 38) { cur = this._cell(c.p); cells.push(cur); }
        else if (c.tag === T.PARA_HEADER && cur) {
          var res = this._paragraph(j);
          cur.paras.push(res.node);
          j = res.next - 1;
        }
      }
    }
    if (!info) info = { rows: cells.length || 1, cols: 1, rowHeights: [], padding: [0, 0, 0, 0], attr: 0 };
    return { type: "table", info: info, cells: cells };
  };

  HwpDoc.prototype._tableInfo = function (p) {
    var r = new Reader(p), d = {};
    d.attr = r.u32(0);
    d.rows = r.u16(4);
    d.cols = r.u16(6);
    d.cellSpacing = r.u16(8);
    d.padding = [r.u16(10), r.u16(12), r.u16(14), r.u16(16)];
    d.rowHeights = [];
    for (var i = 0; i < d.rows; i++) {
      var o = 18 + i * 2;
      if (o + 2 > p.length) break;
      d.rowHeights.push(r.u16(o));
    }
    return d;
  };

  HwpDoc.prototype._cell = function (p) {
    var r = new Reader(p), d = { paras: [] };
    d.paragraphs = r.u16(0);
    d.flags = r.u32(4);
    d.col = r.u16(8);
    d.row = r.u16(10);
    d.colspan = Math.max(1, r.u16(12));
    d.rowspan = Math.max(1, r.u16(14));
    d.width = r.u32(16);
    d.height = r.u32(20);
    d.padding = [r.u16(24), r.u16(26), r.u16(28), r.u16(30)];
    d.borderFillId = r.u16(32);
    d.valign = (d.flags >> 5) & 3;
    d.textDir = d.flags & 7;
    return d;
  };

  HwpDoc.prototype._picture = function (i) {
    var rec = this._recs[i], end = this._childEnd(i), box = null;
    if (rec.p.length >= 24) {
      var hr = new Reader(rec.p);
      box = { w: hr.u32(16), h: hr.u32(20) };
    }
    for (var j = i + 1; j < end; j++) {
      var c = this._recs[j];
      if (c.tag === T.SHAPE_PICTURE && c.p.length >= 73) {
        var r = new Reader(c.p);
        return { type: "img", bin: r.u16(71), w: box ? box.w : 0, h: box ? box.h : 0 };
      }
    }
    return null;
  };

  /* ---------------- HTML 렌더 ---------------- */
  var HWPUNIT_PT = 1 / 100; // 1pt = 100 HWPUNIT

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }
  function colorCss(c) {
    var r = c & 0xFF, g = (c >> 8) & 0xFF, b = (c >> 16) & 0xFF;
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function pt(v) { return (v * HWPUNIT_PT).toFixed(1) + "pt"; }

  HwpDoc.prototype._runHtml = function (run) {
    var cs = this.charShapes[run.s] || null;
    var style = [];
    if (cs) {
      var face = this.faces[cs.fonts[0]] || this.faces[cs.fonts[1]] || "";
      if (face) style.push("font-family:'" + face.replace(/'/g, "") + "','Malgun Gothic','맑은 고딕','Noto Sans KR',sans-serif");
      var size = cs.baseSize / 100;
      var rel = cs.relSizes[0] || 100;
      if (rel !== 100) size = size * rel / 100;
      // 자간(%)은 값이 크면 글자가 겹쳐 보여서, 아주 약한 값만 반영합니다.
      var lsSp = cs.spacings[0] || 0;
      if (lsSp && Math.abs(lsSp) <= 3) style.push("letter-spacing:" + (lsSp / 100).toFixed(3) + "em");
      if (size > 0) style.push("font-size:" + size.toFixed(1) + "pt");
      if (cs.bold) style.push("font-weight:700");
      if (cs.italic) style.push("font-style:italic");
      var deco = [];
      if (cs.underline === 1) deco.push("underline");
      else if (cs.underline === 3) deco.push("overline");
      if (cs.strike) deco.push("line-through");
      if (deco.length) style.push("text-decoration:" + deco.join(" "));
      if (cs.textColor && (cs.textColor & 0xFFFFFF) !== 0) style.push("color:" + colorCss(cs.textColor));
      if (cs.shadeColor && (cs.shadeColor & 0xFFFFFF) !== 0xFFFFFF && (cs.shadeColor & 0xFFFFFF) !== 0) {
        style.push("background-color:" + colorCss(cs.shadeColor));
      }
      if (cs.superscript) style.push("vertical-align:super;font-size:0.7em");
      if (cs.subscript) style.push("vertical-align:sub;font-size:0.7em");
    }
    var text = esc(run.t).replace(/\n/g, "<br>");
    if (!style.length) return text;
    if (style.length === 1 && style[0].indexOf("font-size") !== -1) return text;
    return '<span style="' + style.join(";") + '">' + text + "</span>";
  };

  HwpDoc.prototype._paraHtml = function (node, inCell) {
    var ps = this.paraShapes[node.shape] || null;
    var style = [];
    var align = ["justify", "left", "right", "center", "justify", "justify"][ps ? ps.align : 0] || "justify";
    style.push("text-align:" + align);
    if (ps) {
      var ml = ps.marginLeft > 0 ? ps.marginLeft : 0;
      if (ml) style.push("padding-left:" + pt(ml));
      if (ps.marginRight > 0) style.push("padding-right:" + pt(ps.marginRight));
      // 내어쓰기(음수 들여쓰기)는 왼쪽 여백 밖으로 나가지 않게 자릅니다.
      var ind = ps.indent;
      if (ind < -ml) ind = -ml;
      if (ind) style.push("text-indent:" + pt(ind));
      if (ps.marginTop) style.push("margin-top:" + pt(ps.marginTop));
      if (ps.marginBottom) style.push("margin-bottom:" + pt(ps.marginBottom));
      // 한글의 줄 간격(%)을 그대로 쓰면 글꼴에 따라 줄이 겹쳐 보여서 최소 1.55줄을 보장합니다.
      var ls = ps.lineSpacing3 || ps.lineSpacing;
      if (ps.lineSpacingType === 1 && ls > 0) style.push("line-height:max(1.55em," + pt(ls) + ")");
      else if (ls > 0) style.push("line-height:" + Math.max(1.55, ls / 100).toFixed(2));
    }
    var inner = "";
    for (var i = 0; i < node.runs.length; i++) inner += this._runHtml(node.runs[i]);
    var kids = "";
    for (var k = 0; k < node.children.length; k++) kids += this._nodeHtml(node.children[k], inCell);
    if (!inner && !kids) inner = "&nbsp;";
    var tag = inCell ? "p" : "p";
    return "<" + tag + ' style="' + style.join(";") + '">' + inner + "</p>" + kids;
  };

  HwpDoc.prototype._cellStyle = function (cell) {
    var bf = cell.borderFillId > 0 ? (this.borderFills[cell.borderFillId - 1] || null) : null;
    var style = [];
    if (bf) {
      var names = ["left", "right", "top", "bottom"];
      var any = false;
      for (var i = 0; i < 4; i++) if (bf.sides[i] && bf.sides[i].stroke) any = true;
      for (var i2 = 0; i2 < 4; i2++) {
        var side = bf.sides[i2];
        var stroke = side ? side.stroke : 0;
        if (!stroke) { if (any) style.push("border-" + names[i2] + ":0"); continue; }
        var w = BORDER_WIDTH_MM[side.width] || 0.12;
        var px = Math.max(1, Math.round(w * 3.78 * 10) / 10);
        var col = (side.color & 0xFFFFFF) ? colorCss(side.color) : "#000";
        style.push("border-" + names[i2] + ":" + px + "px " + (BORDER_STYLE[stroke] || "solid") + " " + col);
      }
      if (bf.fillType & 1) style.push("background-color:" + colorCss(bf.fillColor));
    }
    var p = cell.padding;
    if (p) style.push("padding:" + (p[2] * HWPUNIT_PT).toFixed(1) + "pt " + (p[1] * HWPUNIT_PT).toFixed(1) + "pt " + (p[3] * HWPUNIT_PT).toFixed(1) + "pt " + (p[0] * HWPUNIT_PT).toFixed(1) + "pt");
    if (cell.rowspan === 1 && cell.height > 0) {
      var hpt = cell.height / 100;
      if (hpt >= 2 && hpt <= 900) style.push("height:" + hpt.toFixed(1) + "pt");
    }
    if (cell.valign === 1) style.push("vertical-align:middle");
    else if (cell.valign === 2) style.push("vertical-align:bottom");
    if (cell.textDir === 1) style.push("writing-mode:vertical-rl");
    return style.join(";");
  };

  HwpDoc.prototype._tableHtml = function (node) {
    var info = node.info, cells = node.cells;
    var rows = Math.max(1, info.rows || 1), cols = Math.max(1, info.cols || 1);
    // 셀 배치: 저장된 (row,col)을 우선 쓰고, 겹치면 빈 자리로 밀어 넣습니다.
    var grid = [], r, c, i;
    for (r = 0; r < rows; r++) { grid.push([]); for (c = 0; c < cols; c++) grid[r].push(null); }
    function free(r0, c0, rs, cs) {
      if (r0 + rs > rows || c0 + cs > cols) return false;
      for (var rr = r0; rr < r0 + rs; rr++)
        for (var cc = c0; cc < c0 + cs; cc++) if (grid[rr][cc]) return false;
      return true;
    }
    function place(cell) {
      var rs = Math.min(cell.rowspan || 1, rows), cs = Math.min(cell.colspan || 1, cols);
      var r0 = Math.min(cell.row || 0, rows - 1), c0 = Math.min(cell.col || 0, cols - 1);
      for (var rr = r0; rr < rows; rr++) {
        for (var cc = (rr === r0 ? c0 : 0); cc < cols; cc++) {
          for (var s = rs; s >= 1; s--) {
            for (var cs2 = cs; cs2 >= 1; cs2--) {
              if (free(rr, cc, s, cs2)) return { r: rr, c: cc, rs: s, cs: cs2 };
            }
          }
        }
      }
      return null;
    }
    var placed = [];
    for (i = 0; i < cells.length; i++) {
      var spot = place(cells[i]);
      if (!spot) continue;
      for (r = spot.r; r < spot.r + spot.rs; r++)
        for (c = spot.c; c < spot.c + spot.cs; c++) grid[r][c] = cells[i];
      placed.push({ cell: cells[i], r: spot.r, c: spot.c, rs: spot.rs, cs: spot.cs });
    }
    // 열 폭(%): 셀 폭 합을 기준으로 비율 계산
    var colW = [];
    for (c = 0; c < cols; c++) colW.push(0);
    for (i = 0; i < placed.length; i++) {
      var pc = placed[i];
      var w = pc.cell.width || 0;
      if (w > 0 && pc.cs === 1) colW[pc.c] = Math.max(colW[pc.c], w);
    }
    var known = 0, knownCnt = 0;
    for (c = 0; c < cols; c++) if (colW[c] > 0) { known += colW[c]; knownCnt++; }
    if (knownCnt && knownCnt < cols) {
      var avg = known / knownCnt;
      for (c = 0; c < cols; c++) if (!colW[c]) colW[c] = avg;
    }
    if (!known) for (c = 0; c < cols; c++) colW[c] = 1;
    var total = 0;
    for (c = 0; c < cols; c++) total += colW[c];

    // 좁은 화면에서 열이 많은 표는 글자가 뭉개지지 않도록 최소 폭을 주고 가로로 넘겨 봅니다.
    var minW = cols <= 2 ? 0 : Math.min(cols * 88, 720);
    var html = '<div class="hwp-tbl-wrap"><table class="doc-table hwp-table" style="table-layout:fixed;width:100%' +
      (minW > 0 ? ";min-width:" + minW + "px" : "") + '"><colgroup>';
    for (c = 0; c < cols; c++) {
      html += '<col style="width:' + (total ? (colW[c] / total * 100).toFixed(3) : (100 / cols).toFixed(3)) + '%">';
    }
    html += "</colgroup><tbody>";
    for (r = 0; r < rows; r++) {
      html += "<tr>";
      for (c = 0; c < cols; c++) {
        var cell = grid[r][c];
        if (!cell) { html += "<td></td>"; continue; }
        // 앵커 셀에서만 그립니다.
        var anchor = placed.filter(function (q) { return q.cell === cell; })[0];
        if (!anchor || anchor.r !== r || anchor.c !== c) continue;
        html += '<td colspan="' + anchor.cs + '" rowspan="' + anchor.rs + '" style="' + this._cellStyle(cell) + '">';
        if (!cell.paras.length) html += "&nbsp;";
        for (i = 0; i < cell.paras.length; i++) html += this._paraHtml(cell.paras[i], true);
        html += "</td>";
      }
      html += "</tr>";
    }
    html += "</tbody></table></div>";
    return html;
  };

  HwpDoc.prototype._imgHtml = function (node) {
    var img = this.images[node.bin];
    if (!img) return "";
    var style = "max-width:100%;height:auto";
    if (node.w > 0 && node.h > 0) {
      var wpt = node.w / 100, hpt = node.h / 100;
      if (wpt <= 480 && hpt <= 700) style = "width:" + wpt.toFixed(1) + "pt;height:" + hpt.toFixed(1) + "pt;max-width:100%";
    }
    return '<p style="text-align:center;margin:6pt 0"><img src="data:' + img.mime + ";base64," + img.b64 +
      '" alt="문서 그림" style="' + style + '"></p>';
  };

  HwpDoc.prototype._nodeHtml = function (node, inCell) {
    if (node.type === "p") return this._paraHtml(node, inCell);
    if (node.type === "table") return this._tableHtml(node);
    if (node.type === "img") return this._imgHtml(node);
    return "";
  };

  HwpDoc.prototype.toHtml = function () {
    var html = "";
    for (var s = 0; s < this.sections.length; s++) {
      var flow = this.sections[s];
      for (var i = 0; i < flow.length; i++) html += this._nodeHtml(flow[i], false);
    }
    return html;
  };

  HwpDoc.prototype.toText = function () {
    var out = [];
    function walk(nodes) {
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.type === "p") {
          var t = "";
          for (var k = 0; k < n.runs.length; k++) t += n.runs[k].t;
          out.push(t);
          walk(n.children);
        } else if (n.type === "table") {
          for (var c = 0; c < n.cells.length; c++) walk(n.cells[c].paras);
        }
      }
    }
    for (var s = 0; s < this.sections.length; s++) walk(this.sections[s]);
    return out.join("\n");
  };

  global.HwpViewer = {
    parse: function (bytes, opts) { return new HwpDoc(bytes, opts); },
    render: function (bytes, opts) {
      var doc = new HwpDoc(bytes, opts);
      return { html: doc.toHtml(), text: doc.toText(), doc: doc };
    },
    version: "1.0.0"
  };
})(typeof window !== "undefined" ? window : this);
