/* =============================================================
   구성원 관리 (최고 관리자)
   ============================================================= */
(function () {
  const $ = U.$;
  const ROLES = window.HUB_ROLES;

  const Admin = {
    open: async () => {
      if (!store.isActive() || !store.isSuper()) {
        U.toast("구성원 관리는 최고 관리자만 사용할 수 있습니다.");
        return;
      }
      const wrap = U.el("div", { class: "admin-panel" });
      wrap.innerHTML = `<div class="admin-loading">불러오는 중…</div>`;
      U.modal({ title: "구성원 관리", body: wrap, buttons: [{ label: "닫기", value: "close" }] });

      const render = async () => {
        let profiles = [], invites = [];
        try { profiles = await store.listProfiles(); } catch (e) { wrap.innerHTML = `<p class="error-text">${U.esc(e.message)}</p>`; return; }
        try { invites = await store.listInvites(); } catch (e) { invites = []; }

        const roleOptions = (cur) => ["superadmin", "chair", "vice_chair", "secretary", "treasurer", "member"]
          .map((r) => `<option value="${r}"${r === cur ? " selected" : ""}>${ROLES[r].label}</option>`).join("");
        const statusOptions = (cur) => [["active", "승인"], ["pending", "대기"], ["disabled", "중지"]]
          .map(([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${l}</option>`).join("");

        wrap.innerHTML = `
          <div class="admin-section">
            <h4>구성원 <span class="count">${profiles.length}</span></h4>
            <p class="hint">역할을 바꾸면 즉시 서버 권한이 적용됩니다. ‘일반 회원’은 공개 문서만 열람합니다.</p>
            <div class="admin-table-wrap">
              <table class="admin-table">
                <thead><tr><th>이름</th><th>이메일</th><th>역할</th><th>상태</th><th>가입일</th><th></th></tr></thead>
                <tbody>
                  ${profiles.map((p) => `<tr data-id="${p.id}">
                    <td><input class="mini-input" data-name value="${U.attr(p.display_name || "")}" ${p.id === (store.session && store.session.user.id) ? "" : ""}></td>
                    <td class="muted">${U.esc(p.email || "")}</td>
                    <td><select data-role>${roleOptions(p.role)}</select></td>
                    <td><select data-status>${statusOptions(p.status)}</select></td>
                    <td class="muted">${U.koDate(p.created_at)}</td>
                    <td><button class="btn sm" data-save>저장</button></td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>
          </div>
          <div class="admin-section">
            <h4>초대 코드</h4>
            <p class="hint">이메일을 적으면 그 주소로만 가입할 수 있습니다. 코드를 받은 사람이 회원가입 화면의 ‘초대 코드’에 넣으면 바로 승인됩니다.</p>
            <div class="row gap wrap">
              <input class="input" id="invEmail" placeholder="이메일 (비우면 누구나 사용 가능)">
              <select class="input" id="invRole">${roleOptions("secretary")}</select>
              <button class="btn primary sm" id="invCreate">코드 만들기</button>
            </div>
            <div class="invite-list">
              ${invites.length ? invites.map((i) => `
                <div class="invite-row">
                  <code>${U.esc(i.code)}</code>
                  <span>${U.esc(i.email || "이메일 제한 없음")} · ${ROLES[i.role] ? ROLES[i.role].label : i.role}</span>
                  <span class="badge ${i.used_at ? "st-approved" : "st-requested"}">${i.used_at ? "사용됨" : "사용 가능"}</span>
                  <button class="mini" data-copy="${U.attr(i.code)}">복사</button>
                </div>`).join("") : `<p class="empty-hint">발급한 초대 코드가 없습니다.</p>`}
            </div>
          </div>`;

        wrap.querySelectorAll("tr[data-id]").forEach((tr) => {
          tr.querySelector("[data-save]").addEventListener("click", async () => {
            const id = tr.dataset.id;
            const role = tr.querySelector("[data-role]").value;
            const status = tr.querySelector("[data-status]").value;
            const name = tr.querySelector("[data-name]").value.trim();
            try {
              await store.adminSetRole(id, role, status);
              if (name && store.isSuper()) {
                await store.sb.from("hub_profiles").update({ display_name: name }).eq("id", id);
              }
              U.toast("저장했습니다.");
            } catch (e) { U.toast("저장 실패: " + e.message, "error"); }
          });
        });
        wrap.querySelector("#invCreate").addEventListener("click", async () => {
          const email = wrap.querySelector("#invEmail").value.trim();
          const role = wrap.querySelector("#invRole").value;
          try {
            const inv = await store.createInvite(email, role, "");
            await render();
            U.toast("초대 코드 " + inv.code + " 를 만들었습니다.");
          } catch (e) { U.toast("생성 실패: " + e.message, "error"); }
        });
        wrap.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
          const ok = await U.copyText(b.dataset.copy);
          U.toast(ok ? "복사했습니다." : "복사 실패");
        }));
      };
      render();
    }
  };

  window.Admin = Admin;
})();
