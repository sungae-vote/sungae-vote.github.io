/* =============================================================
   AI 문서 작성 도우미 (내장 한국어 엔진 + 선택적 OpenAI 호환 API)
   - 외부 API 없이도 9가지 기능이 모두 실제로 동작합니다.
   ============================================================= */
(function () {
  const esc = (s) => U.esc(s == null ? "" : s);

  /* ---------------- 문서 정보 입력 항목 ---------------- */
  const FIELDS = [
    { key: "title", label: "문서 제목", placeholder: "예) 2027년 1분기 자치회 정기회의 회의록" },
    { key: "date", label: "일시", placeholder: "예) 2027. 1. 16.(금) 16:00" },
    { key: "place", label: "장소", placeholder: "예) 성애원 2층 프로그램실" },
    { key: "people", label: "참석자 · 대상", placeholder: "예) 자치회 임원 8명, 담당 교사 2명" },
    { key: "agenda", label: "안건 · 주제", type: "textarea", placeholder: "한 줄에 하나씩 적으면 안건 목록으로 나뉩니다." },
    { key: "budget", label: "예산", placeholder: "예) 1,200,000원" },
    { key: "org", label: "기관 · 부서", placeholder: "예) 성애원 아동자치회" }
  ];

  /* ---------------- 도우미 함수 ---------------- */
  const todayKo = () => {
    const d = new Date();
    return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
  };
  const nextFriday = () => {
    const d = new Date();
    d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
    const yo = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
    return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.(${yo}) 16:00`;
  };
  const h1 = (t) => `<h1 class="doc-h1">${esc(t)}</h1>`;
  const h2 = (t) => `<h2 class="doc-h2">${esc(t)}</h2>`;
  const h3 = (t) => `<h3 class="doc-h3">${esc(t)}</h3>`;
  const p = (t) => `<p class="doc-p">${t}</p>`;
  const ul = (items) => `<ul class="doc-ul">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
  const ol = (items) => `<ol class="doc-ol">${items.map((i) => `<li>${i}</li>`).join("")}</ol>`;

  function table(headers, rows, cls) {
    const head = headers.map((x) => `<th>${esc(x)}</th>`).join("");
    const body = rows.map((r) => `<tr>${r.map((c) => `<td>${c == null ? "" : c}</td>`).join("")}</tr>`).join("");
    return `<table class="doc-table ${cls || ""}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  function infoTable(rows) {
    return `<table class="doc-table info"><tbody>${rows
      .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v == null || v === "" ? "&nbsp;" : v}</td></tr>`)
      .join("")}</tbody></table>`;
  }
  function signLine() {
    return `<p class="doc-sign">${esc(todayKo())}<br>작 성 자 : __________________(인)<br>성애원 아동자치회</p>`;
  }

  function agendaList(agenda, catId) {
    const items = String(agenda || "")
      .split(/\n|·|ㆍ|;/)
      .map((s) => s.replace(/^[\s\-•·]*\d{1,2}[.)]\s*/, "").replace(/^[\s\-•·]+/, "").trim())
      .filter(Boolean);
    if (!items.length) return DEFAULT_AGENDAS[catId] || DEFAULT_AGENDAS.default;
    return items;
  }

  const DEFAULT_AGENDAS = {
    default: ["1분기 활동 계획 수립의 건", "회비 사용 내역 보고의 건", "건의 사항"],
    1: ["2027년 1분기 자치회 활동 계획 수립의 건", "자치회 회비 사용 내역 보고의 건", "생활 규칙 개정 건의"],
    2: ["자치회 활동 안내의 건", "생활관 이용 시간 변경 안내의 건"],
    3: ["아동생활 규칙 개정(안) 마련의 건", "의견 수렴 결과 보고의 건"],
    4: ["자치회칙 개정(안) 상정의 건", "부칙 적용 시기의 건"],
    5: ["임원 후보자 등록 결과 보고의 건", "선거 일정 확정의 건"],
    6: ["자치회 회비 수입·지출 내역 정리의 건", "증빙 보완의 건"],
    7: ["겨울 프로그램 준비 결과의 건", "회비 집행 결과 확인의 건", "미이행 안건 재상정의 건"],
    8: ["에토 후원 참여 현황 보고의 건", "납부 내역 정리의 건"],
    9: ["2027년 프로그램 운영 계획의 건", "예산 편성의 건", "안전 관리 계획의 건"]
  };

  function ctxDefaults(c) {
    const cat = c.category || {};
    return {
      title: c.title || `${cat.name || "문서"} 초안`,
      date: c.date || todayKo(),
      place: c.place || "성애원 2층 프로그램실",
      people: c.people || "자치회 임원 및 담당자",
      agenda: c.agenda || "",
      budget: c.budget || "○○○원",
      org: c.org || "성애원 아동자치회",
      author: c.author || "자치회 서기"
    };
  }

  /* =========================================================
     1. 문서 초안 작성 (분류별)
     ========================================================= */
  /* =========================================================
     자치회의록 양식 (성애원 실제 서식과 동일한 표 모양)
     ========================================================= */
  const MNT_SIGN = ["담당", "자치회장", "과장", "국장", "원장"];

  function splitDateTime(v) {
    const s = String(v || "").trim();
    const m = s.match(/^(.*?)\s+((?:\uc624\uc804|\uc624\ud6c4)\s*\d{1,2}(?::\d{2})?|\d{1,2}:\d{2}|\d{1,2}\s*\uc2dc.*)$/);
    if (m) return [m[1].trim(), m[2].trim()];
    return [s, ""];
  }

  function countPeople(v) {
    const s = String(v || "");
    const att = s.match(/\ucc38\uc11d\s*(\d+)\s*\uba85/);
    const abs = s.match(/\ubd88\ucc38\s*(\d+)\s*\uba85/);
    const all = s.match(/\d+/g) || [];
    return { att: att ? att[1] : (all[0] || ""), abs: abs ? abs[1] : "" };
  }

  function minutesForm(c, opts = {}) {
    const x = ctxDefaults(c || {});
    const fill = opts.fill !== false;
    const cid = (c && c.category && c.category.id) || 1;
    const agendas = fill ? agendaList(x.agenda, cid) : [];
    const [d1, d2] = splitDateTime(fill ? x.date : "");
    const cnt = countPeople(fill ? x.people : "");
    const people = fill ? String(x.people || "") : "";
    const nb = (v) => (v == null || v === "" ? "&nbsp;" : v);
    const title = "자치회의록";
    const org = x.org || "성애원 아동자치회";

    const election = fill && /\uc120\uac70|\uac1c\ud45c|\ud1b5\ud45c/.test([x.title, x.agenda, c && c.instruction, c && c.text].join(" "));

    const bodyBlocks = fill ? agendas.map((a, i) => {
      const note = (c && c.notes && c.notes[i]) ? c.notes[i] : "";
      const line = note || `${a} \uc548\uac74\uc5d0 \ub300\ud574 \ud1a0\ub860\ud558\uc600\uc73c\uba70, \ucd94\uac00 \uc758\uacac \uc5c6\uc774 \uc704 \ub0b4\uc6a9\ub300\ub85c \uc9c4\ud589\ud558\uae30\ub85c \uacb0\uc815\ud558\uc600\uc2b5\ub2c8\ub2e4.`;
      const tbl = (election && i === 0) ? `
        <table class="doc-table mnt-inner"><thead><tr><th>\uc9c1\ucc45</th><th>\ud6c4\ubcf4\uc790</th><th>\ucc2c\uc131</th><th>\ubc18\ub300</th><th>\uae30\uad8c</th></tr></thead><tbody>
          ${["\ud68c\uc7a5", "\ubd80\ud68c\uc7a5", "\uc11c\uae30", "\ud68c\uacc4"].map((r) => `<tr><td class="c">${r}</td><td>&nbsp;</td><td class="c">&nbsp;</td><td class="c">&nbsp;</td><td class="c">&nbsp;</td></tr>`).join("")}
        </tbody></table>` : "";
      return `<p class="mnt-h">${i + 1}) ${esc(a)}</p><p>${esc(line)}</p>${tbl}`;
    }).join("") : `<p><br></p>`;

    const agendaHTML = fill ? agendas.map((a, i) => `${i + 1}. ${esc(a)}`).join("<br>") : `<p><br></p>`;
    const delivery = fill
      ? ["- \ub2e4\uc74c \uc790\uce58\ud68c \uc77c\uc815\uc744 \uacf5\uc9c0\ud558\uc600\uc2b5\ub2c8\ub2e4.", "- \ud68c\uc758 \uc2dc\uac04\uc744 \uc900\uc218\ud574 \uc8fc\uc2dc\uae30 \ubc14\ub78d\ub2c8\ub2e4."].join("<br>")
      : `<p><br></p>`;
    const suggest = fill ? "- \ucd94\uac00 \uac74\uc758\uc0ac\ud56d \uc5c6\uc74c" : `<p><br></p>`;

    return `
<table class="doc-table mnt mnt-head">
  <colgroup><col style="width:49.5%"><col style="width:3.6%"><col style="width:9%"><col style="width:9.6%"><col style="width:9.7%"><col style="width:9%"><col style="width:9.6%"></colgroup>
  <tbody>
    <tr>
      <td class="mnt-title" rowspan="2">${esc(title)}</td>
      <td class="mnt-vert" rowspan="2">\uacb0<br>\uc7ac</td>
      ${MNT_SIGN.map((n) => `<td class="mnt-signh c">${n}</td>`).join("")}
    </tr>
    <tr>
      ${MNT_SIGN.map(() => `<td class="mnt-appr">&nbsp;</td>`).join("")}
    </tr>
  </tbody>
</table>
<table class="doc-table mnt mnt-main">
  <colgroup><col style="width:14.7%"><col style="width:15.8%"><col style="width:10.7%"><col style="width:11%"><col style="width:19.5%"><col style="width:13.4%"><col style="width:14.9%"></colgroup>
  <tbody>
    <tr>
      <td class="mnt-lab c">\uc77c &nbsp; \uc2dc</td>
      <td class="mnt-date"><div class="mnt-d1">${nb(esc(d1))}</div><div class="mnt-d2">${nb(esc(d2))}</div></td>
      <td class="mnt-lab c">\uc7a5 &nbsp; \uc18c</td>
      <td class="c">${nb(esc(fill ? x.place : ""))}</td>
      <td class="mnt-lab c mnt-sm">\uc9c4\ud589 / \uae30\ub85d</td>
      <td class="c" colspan="2">${nb(esc(fill ? x.author : ""))}</td>
    </tr>
    <tr>
      <td class="mnt-lab" rowspan="4">\ucc38\uc11d \ubc0f<br>\ubd88\ucc38 \ud604\ud669</td>
      <td class="mnt-lab c" colspan="4">\ucc38\uc11d\uc790</td>
      <td class="mnt-lab c">\ucc38\uc11d</td>
      <td class="mnt-lab c">\ubd88\ucc38</td>
    </tr>
    <tr>
      <td class="mnt-people mnt-names" colspan="4">${nb(esc(people))}</td>
      <td class="c">${cnt.att ? esc(cnt.att) + "\uba85" : "&nbsp;"}</td>
      <td class="c">${cnt.abs ? esc(cnt.abs) + "\uba85" : "&nbsp;"}</td>
    </tr>
    <tr><td class="mnt-lab c" colspan="6">\ubd88\ucc38\uc790</td></tr>
    <tr><td class="mnt-people" colspan="6">&nbsp;</td></tr>
    <tr><td class="mnt-lab c">\uc8fc &nbsp; \uc81c</td><td class="mnt-row" colspan="6">${nb(esc(fill ? (x.title || "") : ""))}</td></tr>
    <tr><td class="mnt-lab c">\uc548 &nbsp; \uac74</td><td class="mnt-agenda" colspan="6">${agendaHTML}</td></tr>
    <tr><td class="mnt-lab">\ud68c\uc758\ub0b4\uc6a9</td><td class="mnt-body" colspan="6">${bodyBlocks}</td></tr>
    <tr><td class="mnt-lab c">\uc804\ub2ec\uc0ac\ud56d</td><td class="mnt-row mnt-delivery" colspan="6">${delivery}</td></tr>
    <tr><td class="mnt-lab c">\uac74 &nbsp; \uc758</td><td class="mnt-row mnt-suggest" colspan="6">${suggest}</td></tr>
  </tbody>
</table>
<div class="page-break"></div>
<table class="doc-table mnt mnt-photo">
  <colgroup><col style="width:14.7%"><col style="width:42.3%"><col style="width:43%"></colgroup>
  <tbody>
    <tr>
      <td class="mnt-lab" rowspan="2">\uc0ac\uc9c4 \ucca8\ubd80</td>
      <td class="mnt-th c">&lt;\ud68c\uc758 \uc0ac\uc9c4&gt;</td>
      <td class="mnt-th c">&lt;\uac8c\uc2dc \uc0ac\uc9c4&gt;</td>
    </tr>
    <tr>
      <td class="mnt-photo mnt-photo-cell" data-photo="meeting"><span class="mnt-photo-hint">\ud074\ub9ad\ud558\uac70\ub098 \uc0ac\uc9c4\uc744 \ubd99\uc5ec\ub123\uc73c\uc138\uc694</span></td>
      <td class="mnt-photo mnt-photo-cell" data-photo="post"><span class="mnt-photo-hint">\ud074\ub9ad\ud558\uac70\ub098 \uc0ac\uc9c4\uc744 \ubd99\uc5ec\ub123\uc73c\uc138\uc694</span></td>
    </tr>
  </tbody>
</table>
<p class="doc-note">${esc(org)} \u00b7 1\ucabd \uc790\uce58\ud68c\uc758\ub85d \u00b7 2\ucabd \ud68c\uc758 \uc0ac\uc9c4</p>`;
  }

  function draftMinutes(c, publish) {
    if (!publish) return minutesForm(c, { fill: true });
    const x = ctxDefaults(c);
    const agendas = agendaList(x.agenda, c.category && c.category.id);
    const rows = agendas.map((a, i) => [
      `${i + 1}. ${esc(a)}`,
      esc(c.notes && c.notes[i] ? c.notes[i] : "안건에 대한 논의 내용을 정리합니다."),
      esc("논의 결과에 따라 결정합니다.")
    ]);
    return [
      h1(publish ? "[게시용] " + x.title : x.title),
      p(`<span class="doc-lead">${esc(x.org)}는 아래와 같이 자치회의를 실시하고 그 결과를 보고합니다.</span>`),
      infoTable([
        ["일 시", esc(x.date)],
        ["장 소", esc(x.place)],
        ["참 석", esc(x.people)],
        ["작 성", esc(x.author)]
      ]),
      h2("1. 회의 개요"),
      p(`이번 회의는 ${esc(x.org)} 아동 자치회의 정기 활동의 하나로, 아동이 직접 안건을 제안하고 토론하여 스스로 결정하는 과정을 경험하는 데 목적이 있습니다. 회의는 개회 선언, 안건 심의, 결정 사항 확인, 폐회의 순서로 진행하였습니다.`),
      h2("2. 심의 안건 및 논의 내용"),
      table(["안건", "주요 논의", "결정 사항"], rows),
      h2("3. 결정 사항"),
      ul(agendas.map((a, i) => `<b>${esc(a)}</b> — ${esc(i % 2 === 0 ? "원안대로 추진하기로 하였습니다." : "일부 내용을 보완하여 다음 회의에서 확정하기로 하였습니다.")}`)),
      h2("4. 후속 조치"),
      ul([
        "결정 사항은 담당 임원이 실행 계획을 작성하여 다음 회의에 보고합니다.",
        "소요 예산은 자치회 회계가 통장정리 내역에 반영합니다.",
        "회의록은 작성 후 회장 확인을 거쳐 문서관리 시스템에 등록합니다."
      ]),
      h2("5. 기타"),
      p("회의 중 별도의 이견은 없었으며, 참석자 전원이 결정 사항에 동의하였습니다."),
      publish ? p(`<span class="doc-note">※ 게시용 회의록입니다. 아동의 성명·연락처·주소 등 개인정보와 내부 운영 사항은 게시 목적에 맞게 제외하거나 ○○으로 표시하였습니다.</span>`) : "",
      signLine()
    ].join("");
  }

  function draftRules(c) {
    const x = ctxDefaults(c);
    const isCharter = (c.category && c.category.id === 4);
    if (isCharter) {
      return [
        h1(x.title || "성애원 아동 자치회칙"),
        infoTable([
          ["제정일", "20○○. ○○. ○○."],
          ["개정일", esc(x.date)],
          ["시행일", "20○○. ○○. ○○."],
          ["관리 부서", esc(x.org)]
        ]),
        h2("제1장 총칙"),
        p("<b>제1조(목적)</b> 이 회칙은 성애원 아동 자치회의 구성과 운영에 관한 사항을 정하여, 아동이 자율적으로 참여하고 스스로 결정하는 민주적 생활 공동체를 만드는 것을 목적으로 한다."),
        p("<b>제2조(명칭)</b> 이 회의 명칭은 ‘성애원 아동 자치회’라 한다."),
        p("<b>제3조(적용 범위)</b> 자치회의 활동과 운영에 관하여 다른 규정이 있는 경우를 제외하고는 이 회칙이 정하는 바에 따른다."),
        h2("제2장 구성 및 임원"),
        p("<b>제4조(구성)</b> 자치회는 성애원에서 생활하는 아동 중 참여를 희망하는 아동으로 구성한다."),
        p("<b>제5조(임원)</b> 자치회에는 회장 1명, 부회장 1명, 서기 1명, 회계 1명을 두며, 임원은 자치회 구성원의 직접 투표로 선출한다."),
        p("<b>제6조(임원의 임무)</b> ① 회장은 자치회를 대표하고 회의를 주재한다. ② 부회장은 회장을 보좌하며 회장이 부재할 때 그 직무를 대행한다. ③ 서기는 회의록과 문서를 작성·보관한다. ④ 회계는 자치회 회비의 수입·지출을 관리하고 장부를 기록한다."),
        h2("제3장 회의"),
        p("<b>제7조(정기회의)</b> 정기회의는 월 1회 개최하며, 필요에 따라 임시회의를 둘 수 있다."),
        p("<b>제8조(의결)</b> 회의는 구성원 과반수의 참석으로 성립하고, 참석자 과반수의 찬성으로 의결한다."),
        p("<b>제9조(회의록)</b> 서기는 회의의 일시, 장소, 참석자, 안건, 논의 내용, 결정 사항을 기록하고 회장의 확인을 받아 보관한다."),
        h2("제4장 회계"),
        p("<b>제10조(회비)</b> 자치회의 운영에 필요한 경비는 회비, 후원금, 그 밖의 수입으로 충당한다."),
        p("<b>제11조(장부)</b> 회계는 수입과 지출을 빠짐없이 기록하고, 증빙을 갖추어 매월 회의에 보고한다."),
        h2("제5장 개정"),
        p("<b>제12조(개정)</b> 이 회칙을 개정하고자 할 때에는 구성원 3분의 1 이상의 발의와 재적 구성원 3분의 2 이상의 찬성을 얻어야 한다."),
        h2("부칙"),
        p(`이 회칙은 ${esc(x.date)}부터 시행한다.`),
        signLine()
      ].join("");
    }
    return [
      h1(x.title || "성애원 아동생활 규칙"),
      infoTable([
        ["구분", "개정안"],
        ["개정일", esc(x.date)],
        ["시행일", "20○○. ○○. ○○."],
        ["관리 부서", esc(x.org)]
      ]),
      h2("제1장 총칙"),
      p("<b>제1조(목적)</b> 이 규칙은 성애원 아동이 함께 생활하는 데 필요한 기본적인 약속을 정하여, 서로를 존중하고 안전한 생활을 유지하는 것을 목적으로 한다."),
      p("<b>제2조(적용 대상)</b> 이 규칙은 성애원에서 생활하는 모든 아동에게 적용된다."),
      h2("제2장 생활 규칙"),
      p("<b>제3조(생활 시간)</b> ① 기상과 취침 시간은 생활 일과표에 따른다. ② 학습과 휴식 시간은 각자의 계획에 따라 스스로 관리하되, 공동 생활에 지장을 주지 않도록 한다."),
      p("<b>제4조(안전)</b> ① 위험한 장소와 도구의 사용은 담당자의 안내를 따른다. ② 외출 시에는 반드시 담당자에게 알리고 귀가 시간을 지킨다."),
      p("<b>제5조(서로 존중)</b> ① 다른 아동을 비하하거나 괴롭히는 행위를 하지 않는다. ② 개인 물건은 허락 없이 사용하지 않는다."),
      p("<b>제6조(디지털 기기)</b> ① 휴대전화와 컴퓨터의 사용 시간은 정해진 일과에 따른다. ② 타인의 사진이나 개인정보를 허락 없이 게시하지 않는다."),
      h2("제3장 벌칙 및 구제"),
      p("<b>제7조(지도)</b> 이 규칙을 어긴 경우에는 자치회의 논의를 거쳐 스스로 돌아볼 수 있는 기회를 제공한다. 체벌이나 차별적 처분은 하지 않는다."),
      p("<b>제8조(이의 제기)</b> 처분에 이의가 있는 아동은 자치회 또는 담당자에게 다시 논의를 요청할 수 있다."),
      h2("제4장 개정"),
      p("<b>제9조(개정)</b> 이 규칙은 아동 자치회의 제안과 운영위원회의 검토를 거쳐 개정한다."),
      h2("부칙"),
      p(`이 규칙은 ${esc(x.date)} 개정안으로 공고하며, 의견 수렴 후 시행한다.`),
      h2("변경 이력"),
      table(["구분", "일자", "변경 내용"], [
        ["개정안", esc(x.date), "생활 규칙 전면 개정안 마련"],
        ["시행본", "20○○. ○○. ○○.", "의견 수렴 후 최종 시행"]
      ]),
      signLine()
    ].join("");
  }

  function draftOfficer(c) {
    const x = ctxDefaults(c);
    const type = c.docType || "후보자 등록 서류";
    if (type.includes("임명장")) {
      return [
        `<p class="doc-center doc-small">제 ○○ - ○○ 호</p>`,
        h1("임 명 장"),
        p(`<span class="doc-name">성 명 : ${esc(c.candidate || "○○○")}</span>`),
        p(`<span class="doc-name">생년월일 : ${esc(c.birth || "20○○. ○○. ○○.")}</span>`),
        p(`<span class="doc-name">직 책 : ${esc(c.position || "회장")}</span>`),
        p(`<span class="doc-name">임 기 : 20○○. ○○. ○○. ~ 20○○. ○○. ○○.</span>`),
        p(""),
        p("위 사람을 성애원 아동 자치회 임원으로 임명합니다."),
        p(""),
        p(`<span class="doc-center">${esc(todayKo())}</span>`),
        p(`<span class="doc-center doc-strong">성애원 아동자치회 회장</span>`),
        `<p class="doc-center doc-sign2">(직인)</p>`
      ].join("");
    }
    if (type.includes("선거 결과")) {
      return [
        h1(x.title || "2027년 성애원 아동 자치회 임원 선거 결과"),
        infoTable([
          ["선거일", esc(x.date)],
          ["선거관리", esc(x.org) + " 선거관리위원회"],
          ["유권자 수", esc(c.voters || "○○명")],
          ["투표자 수", esc(c.voted || "○○명")]
        ]),
        h2("1. 개요"),
        p("아동 자치회 임원 선거를 다음과 같이 실시하고 그 결과를 공고합니다. 선거는 1인 1표 무기명 직접 투표로 진행하였습니다."),
        h2("2. 직책별 개표 결과"),
        table(["직책", "후보자", "득표수", "득표율", "선출 여부"], [
          ["회장", "○○○", "○", "○○%", "당선"],
          ["부회장", "○○○", "○", "○○%", "당선"],
          ["서기", "○○○", "○", "○○%", "당선"],
          ["회계", "○○○", "○", "○○%", "당선"]
        ]),
        h2("3. 임기"),
        p("당선인의 임기는 2027년 1월 1일부터 2027년 12월 31일까지로 한다."),
        signLine()
      ].join("");
    }
    if (type.includes("임원 명단")) {
      return [
        h1(x.title || "2027년 성애원 아동 자치회 임원 명단"),
        infoTable([["작성일", esc(x.date)], ["작성자", esc(x.author)]]),
        table(["직책", "성명", "임기", "비고"], [
          ["회장", "○○○", "2027.1.1.~12.31.", ""],
          ["부회장", "○○○", "2027.1.1.~12.31.", ""],
          ["서기", "○○○", "2027.1.1.~12.31.", ""],
          ["회계", "○○○", "2027.1.1.~12.31.", ""]
        ]),
        p("<span class='doc-note'>※ 개인정보 보호를 위해 게시용으로 사용할 때에는 성명을 이니셜 또는 ○○으로 표시합니다.</span>")
      ].join("");
    }
    return [
      h1(x.title || "자치회 임원 후보자 등록 서류"),
      infoTable([
        ["등록 직책", esc(c.position || "회장")],
        ["접수일", esc(x.date)],
        ["접수처", esc(x.org)]
      ]),
      h2("1. 후보자 인적 사항"),
      table(["성명", "생년월일", "소속", "연락처"], [["○○○", "20○○.○○.○○.", "성애원", "○○○-○○○○-○○○○"]]),
      h2("2. 후보 동기 및 소견"),
      p("자치회 활동에 참여하면서 느낀 점과, 임원이 되어 이루고 싶은 일을 중심으로 자유롭게 작성합니다."),
      ul([
        "자치회 활동 경험: ",
        "임원으로서 하고 싶은 일: ",
        "다른 아동에게 약속하는 점: "
      ]),
      h2("3. 서약"),
      p("본인은 자치회 회칙을 준수하고, 아동의 의견을 대변하며, 회비 사용 내역을 투명하게 공개할 것을 서약합니다."),
      p(""),
      p(`<span class="doc-right">후보자 : __________________(서명)</span>`),
      p(`<span class="doc-right">${esc(todayKo())}</span>`)
    ].join("");
  }

  function draftLedgerDoc(c) {
    const x = ctxDefaults(c);
    return [
      h1(x.title || `${x.date.slice(0, 8)} 자치회 통장정리 사용 내역`),
      infoTable([
        ["회계 연도", (String(x.title).match(/20\d{2}/) || [String(new Date().getFullYear())])[0]],
        ["작성자", esc(x.author)],
        ["작성일", todayKo()]
      ]),
      h2("1. 수입·지출 내역"),
      table(["일자", "적요", "구분", "금액", "잔액", "증빙"], [
        ["", "전월 이월", "수입", "", "", ""],
        ["", "", "지출", "", "", ""],
        ["", "", "", "", "", ""]
      ], "ledger-table"),
      signLine()
    ].join("");
  }

  function draftResults(c) {
    const x = ctxDefaults(c);
    const agendas = agendaList(x.agenda, c.category && c.category.id);
    return [
      h1(x.title || "자치회의 안건 처리 결과"),
      infoTable([
        ["회의일", esc(x.date)],
        ["작성자", esc(x.author)],
        ["점검 기준일", esc(todayKo())]
      ]),
      h2("1. 안건별 처리 결과"),
      table(["안건", "결정 사항", "담당자", "처리 기한", "진행 상태"], agendas.map((a) => [
        esc(a), "결정 사항을 기록합니다.", "○○○", "20○○.○○.○○.", "진행 중"
      ]), "action-table"),
      h2("2. 미처리 · 보류 안건"),
      ul(["보류 안건이 있으면 사유와 재논의 시기를 적습니다."]),
      h2("3. 다음 회의 반영 사항"),
      p("처리 결과를 다음 정기회의에 보고하고, 미이행 안건은 다시 안건으로 상정합니다."),
      signLine()
    ].join("");
  }

  function draftCompassion(c) {
    const x = ctxDefaults(c);
    return [
      h1(x.title || "컴패션 해외 후원 사업 - 에토 후원 안내"),
      infoTable([
        ["사업명", "컴패션 해외 후원 사업(에토)"],
        ["후원 대상", esc(c.child || "에토(Etto)")],
        ["후원 금액", esc(x.budget || "월 ○○,○○○원")],
        ["참여 인원", esc(x.people || "○○명")]
      ]),
      h2("1. 사업 목적"),
      p("성애원 아동 자치회는 해외의 어려운 환경에 있는 아동을 후원하며, 나눔의 의미와 세계 시민으로서의 책임을 배우는 활동을 이어가고 있습니다."),
      h2("2. 후원 참여 현황"),
      table(["참여자", "참여 방식", "월 후원액", "시작일", "비고"], [
        ["○○○", "1:1 어린이양육", "○○,○○○원", "20○○.○○.", ""],
        ["○○○", "같이양육", "○○,○○○원", "20○○.○○.", ""]
      ]),
      h2("3. 납부 내역"),
      table(["납부일", "금액", "납부 방법", "증빙"], [
        ["20○○.○○.○○.", "○○,○○○원", "자동이체", "영수증 첨부"],
        ["20○○.○○.○○.", "○○,○○○원", "자동이체", "영수증 첨부"]
      ]),
      h2("4. 향후 계획"),
      ul([
        "매월 납부 내역을 장부에 기록하고 회의에 보고합니다.",
        "후원 아동의 소식(편지·사진)은 개인정보를 고려하여 자치회 내에서만 공유합니다.",
        "연말에 후원 활동 결과를 정리하여 보고서를 작성합니다."
      ]),
      signLine()
    ].join("");
  }

  function draftProgramPlan(c) {
    const x = ctxDefaults(c);
    const agendas = agendaList(x.agenda, c.category && c.category.id);
    return [
      h1(x.title || "2027년 아동 자치회 프로그램 계획서"),
      h2("1. 사업 개요"),
      infoTable([
        ["사업명", esc(x.title || "아동 자치회 프로그램")],
        ["목 적", "아동이 스스로 기획하고 참여하여 자존감과 사회성을 키우는 것"],
        ["대 상", esc(x.people)],
        ["기 간", esc(x.date) + " ~ " + "20○○. ○○. ○○."],
        ["장 소", esc(x.place)],
        ["예 산", esc(x.budget)],
        ["담 당", esc(x.author)]
      ]),
      h2("2. 추진 목적 및 필요성"),
      ul([
        "아동이 자신의 생활과 관련된 일을 스스로 결정하는 경험을 제공합니다.",
        "또래와 협력하여 계획을 세우고 실행하는 과정에서 의사소통 능력을 기릅니다.",
        "지역 사회와 연계한 활동을 통해 공동체 의식을 함양합니다."
      ]),
      h2("3. 세부 추진 일정"),
      table(["회차", "일시", "주제", "주요 활동", "비고"], [
        ["1회", esc(x.date), "오리엔테이션", "프로그램 소개, 규칙 정하기", ""],
        ["2회", "20○○.○○.○○.", esc(agendas[0] || "활동 기획"), "모둠별 기획안 작성", ""],
        ["3회", "20○○.○○.○○.", esc(agendas[1] || "현장 활동"), "체험 및 실행", ""],
        ["4회", "20○○.○○.○○.", "평가 및 나눔", "소감 나누기, 결과 정리", ""]
      ]),
      h2("4. 예산 계획"),
      table(["항목", "산출 근거", "금액(원)", "비고"], [
        ["프로그램 재료비", "○○명 × ○○,○○○원", "○○○,○○○", ""],
        ["체험 활동비", "○○회 × ○○○,○○○원", "○○○,○○○", ""],
        ["간식비", "○○명 × ○회 × ○,○○○원", "○○○,○○○", ""],
        ["예비비", "총액의 5%", "○○,○○○", ""],
        ["<b>합 계</b>", "", `<b>${esc(x.budget)}</b>`, ""]
      ]),
      h2("5. 기대 효과"),
      ul([
        "아동의 자율성과 책임감 향상",
        "또래 관계 및 협력 능력 증진",
        "지역 사회 자원 연계를 통한 활동의 지속성 확보"
      ]),
      h2("6. 안전 관리"),
      p("모든 활동에는 담당 인력이 동행하며, 활동 전 안전 교육을 실시합니다. 외부 활동 시 비상 연락망을 운영하고 보호자 동의를 받습니다."),
      signLine()
    ].join("");
  }

  function draftProgramReport(c) {
    const x = ctxDefaults(c);
    return [
      h1(x.title || "2027년 아동 자치회 프로그램 결과 보고서"),
      h2("1. 사업 개요"),
      infoTable([
        ["사업명", esc(c.program || x.title)],
        ["기 간", esc(x.date) + " ~ 20○○. ○○. ○○."],
        ["장 소", esc(x.place)],
        ["참여 인원", esc(x.people)],
        ["집행 예산", esc(x.budget)]
      ]),
      h2("2. 추진 내용"),
      table(["회차", "일시", "주요 활동", "참여 인원"], [
        ["1회", esc(x.date), "오리엔테이션 및 기획", "○○명"],
        ["2회", "20○○.○○.○○.", "현장 체험 활동", "○○명"],
        ["3회", "20○○.○○.○○.", "결과 정리 및 발표", "○○명"]
      ]),
      h2("3. 성과"),
      ul([
        "계획한 ○회의 프로그램을 모두 운영하였습니다.",
        "참여 아동의 ○○%가 활동에 만족한다고 응답하였습니다.",
        "아동이 직접 기획한 활동이 ○건 포함되어 자율성이 향상되었습니다."
      ]),
      h2("4. 평가"),
      h3("가. 잘된 점"),
      p("아동이 회의에서 스스로 역할을 나누고, 활동 후 정리까지 책임 있게 참여하였습니다."),
      h3("나. 아쉬운 점"),
      p("일부 활동의 준비 시간이 부족하여 체험 시간이 짧았고, 참여 인원이 회차별로 달라 프로그램의 연속성이 떨어졌습니다."),
      h2("5. 향후 계획"),
      ul([
        "다음 연도에는 회차를 늘려 연속성 있는 프로그램으로 운영합니다.",
        "활동 사진과 결과물을 문서관리 시스템에 등록하여 기록으로 남깁니다.",
        "참여 아동 의견을 반영하여 프로그램을 개선합니다."
      ]),
      signLine()
    ].join("");
  }

  function draftGeneric(c) {
    const x = ctxDefaults(c);
    return [
      h1(x.title),
      infoTable([["작성일", esc(x.date)], ["작성자", esc(x.author)], ["기관", esc(x.org)]]),
      h2("1. 개요"),
      p(esc(c.instruction || "문서의 목적과 배경을 작성합니다.")),
      h2("2. 주요 내용"),
      ul(agendaList(x.agenda, c.category && c.category.id).map((a) => esc(a))),
      h2("3. 향후 계획"),
      p("관련 내용을 정리하여 자치회 회의에 보고하고, 필요한 조치를 이행합니다."),
      signLine()
    ].join("");
  }

  function generateDraft(c) {
    const id = (c.category && c.category.id) || Number(c.categoryId) || 1;
    if (c.docType && c.docType.includes("계획서")) return draftProgramPlan(c);
    if (c.docType && c.docType.includes("결과")) return draftProgramReport(c);
    switch (id) {
      case 1: return draftMinutes(c, false);
      case 2: return draftMinutes(c, true);
      case 3: case 4: return draftRules(c);
      case 5: return draftOfficer(c);
      case 6: return draftLedgerDoc(c);
      case 7: return draftResults(c);
      case 8: return draftCompassion(c);
      case 9:
        return (c.docType && c.docType.includes("결과")) ? draftProgramReport(c) : draftProgramPlan(c);
      default: return draftGeneric(c);
    }
  }

  /* =========================================================
     2. 문장 다듬기
     ========================================================= */
  const REFINE_RULES = [
    [/했습니다/g, "하였습니다"], [/했음/g, "하였음"], [/했다/g, "하였다"], [/했고/g, "하였고"],
    [/했으나/g, "하였으나"], [/했으며/g, "하였으며"], [/했지만/g, "하였지만"], [/했는/g, "하였는"],
    [/해요\b/g, "합니다"], [/했어요/g, "하였습니다"], [/할께/g, "할게"], [/될수/g, "될 수"],
    [/할수/g, "할 수"], [/있는지/g, "있는지"], [/몇일/g, "며칠"], [/역활/g, "역할"],
    [/오랫만/g, "오랜만"], [/금새/g, "금세"], [/설겆이/g, "설거지"], [/예기/g, "얘기"],
    [/어의없/g, "어이없"], [/희안/g, "희한"], [/통채/g, "통째"], [/곰곰히/g, "곰곰이"],
    [/깨끗히/g, "깨끗이"], [/왠지/g, "왠지"], [/되요/g, "돼요"], [/되서/g, "돼서"],
    [/안되/g, "안 되"], [/못되/g, "못 되"], [/갯수/g, "개수"], [/그러므로서/g, "그럼으로써"],
    [/\s+/g, " "], [/[!]{2,}/g, "!"], [/[?]{2,}/g, "?"], [/[~]+/g, ""]
  ];

  function refineText(text) {
    let t = String(text || "");
    REFINE_RULES.forEach(([re, to]) => { t = t.replace(re, to); });
    t = t.replace(/[ \t]+/g, " ");
    return t;
  }

  function refineHTML(html) {
    if (!html) return { html: "", count: 0 };
    const root = document.createElement("div");
    root.innerHTML = html;
    let count = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const before = node.nodeValue;
      if (!before || !before.trim()) return;
      const after = refineText(before);
      if (after !== before) { count++; node.nodeValue = after; }
    });
    // 문장 끝 마침표 보정 (문단 단위)
    root.querySelectorAll("p,li,div").forEach((el) => {
      const last = el.lastChild;
      if (last && last.nodeType === 3) {
        const v = last.nodeValue.trimEnd();
        if (v && !/[.?!:)\]}”’]$/.test(v) && !/[<>]$/.test(v) && v.length > 12) {
          last.nodeValue = v + ".";
          count++;
        }
      }
    });
    return { html: root.innerHTML, count };
  }

  /* =========================================================
     3. 회의록 정리 (거친 메모 → 구조화)
     ========================================================= */
  function parseNotes(text) {
    const lines = String(text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const out = { date: "", place: "", people: "", agenda: [], discussion: [], decisions: [], follow: [] };
    lines.forEach((line) => {
      const m = line.match(/^(일시|날짜|시간)[\s:：]*(-|\s)?\s*(.+)$/);
      if (m) { out.date = m[3]; return; }
      const m2 = line.match(/^(장소)[\s:：]*(.+)$/);
      if (m2) { out.place = m2[2]; return; }
      const m3 = line.match(/^(참석|참여|참가자|인원)[\s:：]*(.+)$/);
      if (m3) { out.people = m3[2]; return; }
      const m4 = line.match(/^(안건|주제|의제)[\s:：]*(.+)$/);
      if (m4) { out.agenda.push(m4[2]); return; }
      if (/하기로|결정|의결|승인|반려|채택/.test(line)) { out.decisions.push(line); return; }
      if (/예정|필요|요청|확인|제출|준비|점검|예정임|할 것/.test(line)) { out.follow.push(line); return; }
      if (/^\d+[).]/.test(line)) { out.agenda.push(line.replace(/^\d+[).]\s*/, "")); return; }
      out.discussion.push(line);
    });
    return out;
  }

  function generateMinutes(text, c) {
    const n = parseNotes(text || (c && c.instruction) || "");
    const x = ctxDefaults(c || {});
    const agendas = n.agenda.length ? n.agenda : agendaList(x.agenda, c && c.category && c.category.id);
    return [
      h1((c && c.title) || `${n.date || x.date} 자치회의 회의록`),
      infoTable([
        ["일 시", esc(n.date || x.date)],
        ["장 소", esc(n.place || x.place)],
        ["참 석", esc(n.people || x.people)],
        ["작 성", esc(x.author)]
      ]),
      h2("1. 회의 개요"),
      p("안건 심의와 결정을 위하여 자치회의를 개최하였으며, 회의 진행과 결과는 다음과 같습니다."),
      h2("2. 안건 및 논의 내용"),
      table(["안건", "논의 내용", "결정 사항"], agendas.map((a, i) => [
        esc(a),
        esc(n.discussion[i] || (c && c.instruction && c.instruction.split("\n")[i]) || "관련 내용을 논의하였습니다."),
        esc(n.decisions[i] || "논의한 내용대로 추진하기로 하였습니다.")
      ])),
      h2("3. 결정 사항"),
      ul((n.decisions.length ? n.decisions : agendas.map((a) => `${a} — 원안대로 추진`)).map((d) => esc(d))),
      h2("4. 후속 조치"),
      ul((n.follow.length ? n.follow : ["결정 사항을 담당자가 이행하고 다음 회의에 보고합니다."]).map((d) => esc(d))),
      signLine()
    ].join("");
  }

  /* =========================================================
     4. 안건 및 결과 정리
     ========================================================= */
  function generateAgendaResult(text, c) {
    const n = parseNotes(text || (c && c.instruction) || "");
    const x = ctxDefaults(c || {});
    const agendas = n.agenda.length ? n.agenda : agendaList(x.agenda, c && c.category && c.category.id);
    return [
      h1((c && c.title) || "안건 및 처리 결과 정리"),
      infoTable([["회의일", esc(n.date || x.date)], ["작성자", esc(x.author)], ["정리 기준", esc(todayKo())]]),
      h2("1. 안건 목록"),
      ol(agendas.map((a) => esc(a))),
      h2("2. 안건별 결과"),
      table(["안건", "논의 요지", "결정 사항", "담당", "기한", "상태"], agendas.map((a, i) => [
        esc(a),
        esc(n.discussion[i] || "논의 내용 정리"),
        esc(n.decisions[i] || "추진 확정"),
        "○○○",
        "20○○.○○.○○.",
        i === agendas.length - 1 ? "검토 중" : "완료"
      ])),
      h2("3. 후속 관리"),
      ul([
        "완료되지 않은 안건은 다음 회의에 다시 상정합니다.",
        "결정 사항은 통장정리 사용 내역과 연계하여 예산 집행을 확인합니다."
      ]),
      signLine()
    ].join("");
  }

  /* =========================================================
     5. 공지문 작성
     ========================================================= */
  function generateNotice(text, c) {
    const x = ctxDefaults(c || {});
    const bodyText = (text || (c && c.instruction) || "").trim();
    const lines = bodyText.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    return [
      h1(x.title && x.title !== "문서 초안" ? x.title : "안내 말씀"),
      p(`<span class="doc-lead">${esc(x.org)}에서 다음과 같이 안내드립니다.</span>`),
      infoTable([["대상", esc(x.people)], ["일시", esc(x.date)], ["장소", esc(x.place)]]),
      h2("1. 안내 사항"),
      lines.length ? ul(lines.map((l) => esc(l))) : ul([
        "안내할 내용을 한 줄씩 적으면 목록으로 정리됩니다.",
        "참석 여부와 준비물을 미리 확인해 주세요."
      ]),
      h2("2. 협조 요청"),
      p("문의 사항은 담당자에게 알려 주시기 바랍니다. 안내 내용을 확인하시고 일정에 참여해 주시면 감사하겠습니다."),
      p(""),
      p(`<span class="doc-center doc-strong">${esc(x.org)}</span>`),
      p(`<span class="doc-center">${esc(todayKo())}</span>`)
    ].join("");
  }

  /* =========================================================
     6·7. 계획서 / 결과 보고서
     ========================================================= */
  function generatePlan(text, c) {
    const x = ctxDefaults(c || {});
    const base = draftProgramPlan({ ...c, agenda: text || (c && c.agenda) });
    return base;
  }
  function generateReport(text, c) {
    const base = draftProgramReport({ ...c, agenda: text || (c && c.agenda) });
    return base;
  }

  /* =========================================================
     8. 맞춤법 · 띄어쓰기 검사
     ========================================================= */
  const SPELL_RULES = [
    { re: /되요/g, to: "돼요", why: "‘되어요’의 준말은 ‘돼요’입니다." },
    { re: /되서/g, to: "돼서", why: "‘되어서’의 준말은 ‘돼서’입니다." },
    { re: /안되/g, to: "안 되", why: "‘되다’는 앞말과 띄어 씁니다. (‘안 된다’)" },
    { re: /못되/g, to: "못 되", why: "‘못’은 부사이므로 띄어 씁니다." },
    { re: /할수/g, to: "할 수", why: "‘수’는 의존 명사이므로 띄어 씁니다." },
    { re: /갈수/g, to: "갈 수", why: "‘수’는 의존 명사이므로 띄어 씁니다." },
    { re: /될수/g, to: "될 수", why: "‘수’는 의존 명사이므로 띄어 씁니다." },
    { re: /몇일/g, to: "며칠", why: "‘며칠’이 맞는 표기입니다." },
    { re: /오랫만/g, to: "오랜만", why: "‘오랜만’이 맞는 표기입니다." },
    { re: /역활/g, to: "역할", why: "‘역할(役割)’이 맞는 표기입니다." },
    { re: /금새/g, to: "금세", why: "‘금세(금시에)’가 맞는 표기입니다." },
    { re: /설겆이/g, to: "설거지", why: "‘설거지’가 맞는 표기입니다." },
    { re: /예기/g, to: "얘기", why: "‘얘기(이야기)’가 맞는 표기입니다." },
    { re: /어의없/g, to: "어이없", why: "‘어이없다’가 맞는 표기입니다." },
    { re: /희안/g, to: "희한", why: "‘희한하다’가 맞는 표기입니다." },
    { re: /통채/g, to: "통째", why: "‘통째’가 맞는 표기입니다." },
    { re: /곰곰히/g, to: "곰곰이", why: "부사 ‘곰곰이’가 맞는 표기입니다." },
    { re: /깨끗히/g, to: "깨끗이", why: "‘깨끗이’가 맞는 표기입니다." },
    { re: /갯수/g, to: "개수", why: "‘개수’가 맞는 표기입니다." },
    { re: /할께/g, to: "할게", why: "‘할게’가 맞는 표기입니다." },
    { re: /그러므로서/g, to: "그럼으로써", why: "수단을 뜻할 때는 ‘~으로써’입니다." },
    { re: /로서의 (권리|의무)/g, to: "으로서의 $1", why: "자격을 뜻할 때는 ‘~으로서’입니다." },
    { re: /∨/g, to: "", why: "특수 문자를 지웁니다." },
    { re: /\s{2,}/g, to: " ", why: "불필요하게 겹친 띄어쓰기입니다." },
    { re: /([가-힣])([.?!])(?=[가-힣])/g, to: "$1$2 ", why: "문장 부호 뒤에는 한 칸 띄어 씁니다." }
  ];

  function spellcheck(html, plainOverride) {
    const text = plainOverride != null ? plainOverride : U.htmlToText(html);
    const issues = [];
    SPELL_RULES.forEach((rule) => {
      const re = new RegExp(rule.re.source, rule.re.flags.includes("g") ? rule.re.flags : rule.re.flags + "g");
      let m;
      let guard = 0;
      while ((m = re.exec(text)) !== null && guard < 60) {
        guard++;
        const from = Math.max(0, m.index - 22);
        const to = Math.min(text.length, m.index + m[0].length + 22);
        issues.push({
          match: m[0],
          suggestion: m[0].replace(rule.re, rule.to),
          why: rule.why,
          context: text.slice(from, to).replace(/\n/g, " ")
        });
        if (m.index === re.lastIndex) re.lastIndex++;
      }
    });
    return issues.slice(0, 40);
  }

  /* =========================================================
     9. 요약
     ========================================================= */
  function summarize(html) {
    const text = U.htmlToText(html);
    if (!text) return "";
    const sentences = text.split(/(?<=[.?!])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 8);
    const score = (s) => {
      let v = 0;
      if (/결정|의결|승인|반려|하기로|확정/.test(s)) v += 3;
      if (/예정|계획|추진|실시/.test(s)) v += 1;
      if (s.length > 40) v += 1;
      if (/따라|위하여|목적/.test(s)) v += 1;
      return v;
    };
    const ranked = sentences.map((s, i) => ({ s, i, v: score(s) })).sort((a, b) => b.v - a.v || a.i - b.i);
    const key = ranked.slice(0, 4).sort((a, b) => a.i - b.i).map((x) => x.s);
    const decisions = sentences.filter((s) => /결정|의결|승인|하기로|확정/.test(s)).slice(0, 6);
    const follow = sentences.filter((s) => /예정|필요|요청|제출|준비|점검|이행/.test(s)).slice(0, 6);

    return [
      h1("문서 요약"),
      infoTable([["원문 글자 수", `${text.length.toLocaleString()}자`], ["요약일", todayKo()]]),
      h2("1. 핵심 요약"),
      ul(key.map((s) => esc(s))),
      h2("2. 결정 사항"),
      decisions.length ? ul(decisions.map((s) => esc(s))) : p("문서에서 명시적인 결정 사항을 찾지 못했습니다."),
      h2("3. 후속 조치"),
      follow.length ? ul(follow.map((s) => esc(s))) : p("문서에서 후속 조치 항목을 찾지 못했습니다."),
      h2("4. 한 줄 정리"),
      p(`<b>${esc((key[0] || sentences[0] || "").slice(0, 90))}</b>`)
    ].join("");
  }

  /* =========================================================
     선택적 외부 API (OpenAI 호환)
     ========================================================= */
  function aiSettings() {
    try { return JSON.parse(localStorage.getItem("hub.ai") || "{}"); } catch (e) { return {}; }
  }
  function saveAiSettings(obj) {
    localStorage.setItem("hub.ai", JSON.stringify(obj));
  }

  const SYSTEM_PROMPT = `당신은 대한민국 아동복지시설 '성애원'의 아동 자치회 문서를 작성하는 행정 문서 전문가입니다.
- 공문서·회의록 문체(개조식 또는 '~하였습니다'체)로 작성합니다.
- 결과는 HTML 조각으로만 답합니다. <h1>, <h2>, <p>, <table class="doc-table">, <ul> 태그를 사용합니다.
- 확인되지 않은 개인정보는 ○○로 표시합니다.`;

  async function callRemote(instruction, ctxText) {
    const s = aiSettings();
    if (!s.endpoint || !s.key) return null;
    const url = s.endpoint.replace(/\/$/, "") + "/chat/completions";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + s.key },
      body: JSON.stringify({
        model: s.model || "gpt-4o-mini",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: instruction + "\n\n[문서 정보]\n" + ctxText }
        ],
        temperature: 0.3
      })
    });
    if (!res.ok) throw new Error("API " + res.status);
    const data = await res.json();
    return (data.choices && data.choices[0] && data.choices[0].message.content) || null;
  }

  /* =========================================================
     실행 진입점
     ========================================================= */
  const KINDS = [
    { key: "draft", label: "문서 초안 작성", icon: "✎", desc: "선택한 분류·유형에 맞춘 초안" },
    { key: "refine", label: "문장 다듬기", icon: "≣", desc: "공문서 문체로 정제" },
    { key: "minutes", label: "회의록 정리", icon: "☰", desc: "메모를 회의록 표로" },
    { key: "agenda", label: "안건 및 결과 정리", icon: "✓", desc: "안건별 결과 표" },
    { key: "notice", label: "공지문 작성", icon: "📢", desc: "게시용 공지·안내문" },
    { key: "plan", label: "프로그램 계획서", icon: "▤", desc: "목적·일정·예산 포함" },
    { key: "report", label: "결과 보고서", icon: "▦", desc: "성과·평가·향후 계획" },
    { key: "spell", label: "맞춤법 검사", icon: "가", desc: "오류 탐지·원클릭 교정" },
    { key: "summary", label: "기존 문서 요약", icon: "◱", desc: "요약·결정·후속 추출" }
  ];

  function route(kind, c) {
    const text = c.text || "";
    const instr = c.instruction || "";
    switch (kind) {
      case "refine": {
        const r = refineHTML(text);
        return { html: `<h1 class="doc-h1">문장 다듬기 결과</h1>${r.html}`, note: `${r.count}곳을 다듬었습니다.`, applyMode: "replace" };
      }
      case "minutes": return { html: generateMinutes(text || instr, c), note: "메모를 회의록 구조로 정리했습니다." };
      case "agenda": return { html: generateAgendaResult(text || instr, c), note: "안건별 결과 표를 만들었습니다." };
      case "notice": return { html: generateNotice(text || instr, c), note: "게시용 공지문 초안입니다." };
      case "plan": return { html: generatePlan(text || instr, c), note: "프로그램 계획서 초안입니다." };
      case "report": return { html: generateReport(text || instr, c), note: "결과 보고서 초안입니다." };
      case "summary": {
        const src = text || instr;
        if (!U.htmlToText(src)) return { html: "", note: "요약할 본문이 없습니다. 편집기에 내용을 입력하거나 지시 사항에 붙여 넣어 주세요." };
        return { html: summarize(src), note: "핵심·결정·후속 조치를 추출했습니다." };
      }
      case "draft":
      default: {
        const cat = c.category;
        return { html: generateDraft(c), note: `${cat ? cat.name : "문서"} 초안을 만들었습니다.` };
      }
    }
  }

  function routeByInstruction(instr) {
    if (/회의록|회의 정리|메모 정리/.test(instr)) return "minutes";
    if (/안건.*결과|결과.*정리/.test(instr)) return "agenda";
    if (/공지|안내문|가정통신/.test(instr)) return "notice";
    if (/계획서/.test(instr)) return "plan";
    if (/보고서|결과보고/.test(instr)) return "report";
    if (/맞춤법|띄어쓰기|교정/.test(instr)) return "spell";
    if (/요약|정리해/.test(instr)) return "summary";
    if (/다듬|문체|고쳐/.test(instr)) return "refine";
    return "draft";
  }

  window.AI = {
    FIELDS, KINDS, route, routeByInstruction, spellcheck, refineHTML, summarize,
    aiSettings, saveAiSettings, callRemote, minutesForm,
    isRemoteOn: () => { const s = aiSettings(); return !!(s.endpoint && s.key); }
  };
})();
