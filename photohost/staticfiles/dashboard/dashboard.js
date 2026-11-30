(function () {
  const shell = document.getElementById("dashboardShell");
  const content = document.getElementById("dashContent");
  const toggle = document.getElementById("dashToggle");
  const navLinks = document.querySelectorAll(".dash-nav .dash-link[data-route]");

  const dashboardBase = new URL(shell.dataset.baseUrl, window.location.origin);
  let latestRouteRequest = 0;

  const partialMap = {
    stats: "partials/stats/",
    sections: "partials/sections/",
    files: "partials/files/",
    secret_notes: "partials/secret-notes/",
    twofa: "partials/2fa/",
  };

  function setActive(route) {
    navLinks.forEach((a) => {
      a.classList.toggle("active", a.dataset.route === route);
    });
  }

  function prettyUrlFor(route) {
    const paths = {
      stats: "stats/",
      sections: "sections/",
      files: "files/",
      secret_notes: "secret-notes/",
      twofa: "2fa/",
    };
    return new URL(paths[route] || "stats/", dashboardBase);
  }

  function showRouteMessage(message, isError = false) {
    const element = document.createElement("div");
    element.className = isError ? "dash-error" : "dash-loading";
    element.setAttribute("role", isError ? "alert" : "status");
    element.textContent = message;
    content.replaceChildren(element);
  }

  async function loadRoute(route, params = {}, push = true) {
    // Guard both response headers and body: an older request can finish either
    // stage after a newer request has already rendered.
    const requestId = ++latestRouteRequest;
    const partial = partialMap[route];
    if (!partial) {
      showRouteMessage(shell.dataset.errorMessage, true);
      return;
    }

    const url = new URL(partial, dashboardBase);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).length) {
        url.searchParams.set(key, value);
      }
    });

    setActive(route);
    showRouteMessage(shell.dataset.loadingMessage);
    try {
      const response = await fetch(url.toString(), {
        headers: { "X-Requested-With": "XMLHttpRequest" },
        credentials: "same-origin",
      });
      const html = await response.text();
      if (requestId !== latestRouteRequest) return;

      if (!response.ok) {
        showRouteMessage(shell.dataset.errorMessage, true);
        return;
      }
      content.innerHTML = html;

      if (push) {
        const newUrl = prettyUrlFor(route);
        Object.entries(params).forEach(([key, value]) => {
          if (value !== undefined && value !== null && String(value).length) {
            newUrl.searchParams.set(key, value);
          }
        });
        history.pushState({ route, params }, "", newUrl.toString());
      }
      wireDynamicForms(route);
    } catch (error) {
      if (requestId === latestRouteRequest) {
        showRouteMessage(shell.dataset.errorMessage, true);
      }
    }
  }

  function getCsrfToken() {
    const el = document.querySelector('[name=csrfmiddlewaretoken]');
    return el ? el.value : "";
  }

  async function postAndReload(route, postUrl, formEl) {
    const fd = new FormData(formEl);
    const csrf = getCsrfToken();

    const res = await fetch(postUrl, {
      method: "POST",
      body: fd,
      headers: csrf ? { "X-CSRFToken": csrf } : {},
      credentials: "same-origin",
    });

    if (!res.ok) {
      const txt = await res.text();
      content.innerHTML = txt || `<div class="dash-error">Action failed (${res.status}).</div>`;
      wireDynamicForms(route);
      return;
    }

    await loadRoute(route, {}, false);
  }

  async function submitDeleteForm(route, form) {
    const btn = form.querySelector("[data-confirm]");
    const message = btn?.getAttribute("data-confirm") || "Are you sure?";
    if (!window.confirm(message)) return;

    const fd = new FormData(form);
    const csrf = getCsrfToken();

    const res = await fetch(form.action, {
      method: "POST",
      body: fd,
      headers: {
        "X-Requested-With": "XMLHttpRequest",
        ...(csrf ? { "X-CSRFToken": csrf } : {}),
      },
      credentials: "same-origin",
    });

    if (!res.ok) {
      let txt = "";
      try {
        txt = await res.text();
      } catch (_) {
        txt = "";
      }
      alert(txt || `Delete failed (${res.status}).`);
      return;
    }

    const currentParams = Object.fromEntries(new URL(window.location.href).searchParams.entries());
    await loadRoute(route, currentParams, false);
  }

  function bindDeleteForms(route) {
    document.querySelectorAll(".dash-delete-form").forEach((form) => {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        submitDeleteForm(route, form);
      });
    });
  }

  function wireDynamicForms(route) {
    // Stats range form
    if (route === "stats") {
      const form = document.getElementById("statsRangeForm");
      if (form) {
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          loadRoute("stats", { start: fd.get("start"), end: fd.get("end") });
        });
      }
    }

    // =========================
    // Sections (search + pagination + delete)
    // =========================
    if (route === "sections") {
      const form = document.getElementById("sectionsSearchForm");
      if (form) {
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          loadRoute("sections", { q: fd.get("q"), page: 1 });
        });
      }

      document.querySelectorAll(".dash-pager a").forEach((a) => {
        a.addEventListener("click", (e) => {
          e.preventDefault();
          const url = new URL(a.href);
          const page = url.searchParams.get("page") || 1;
          const qVal = url.searchParams.get("q") || "";
          loadRoute("sections", { q: qVal, page });
        });
      });

      bindDeleteForms("sections");
    }

    // =========================
    // Files (search + pagination + delete)
    // =========================
    if (route === "files") {
      const form = document.getElementById("filesSearchForm");
      if (form) {
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          loadRoute("files", { q: fd.get("q"), page: 1 });
        });
      }

      document.querySelectorAll(".dash-pager a").forEach((a) => {
        a.addEventListener("click", (e) => {
          e.preventDefault();
          const url = new URL(a.href);
          const page = url.searchParams.get("page") || 1;
          const qVal = url.searchParams.get("q") || "";
          loadRoute("files", { q: qVal, page });
        });
      });

      bindDeleteForms("files");
    }

    // =========================
    // Secret Notes (search + tabs + pagination + modal)
    // =========================
    if (route === "secret_notes") {
      const currentUrl = new URL(window.location.href);

      function currentTabFromDomOrUrl() {
        const btn = document.querySelector(".dash-tabs .dash-tab.is-active");
        if (btn && btn.id === "tab-active-btn") return "active";
        if (btn && btn.id === "tab-retention-btn") return "retention";
        if (btn && btn.id === "tab-flagged-btn") return "flagged";
        return currentUrl.searchParams.get("tab") || "active";
      }

      function currentPagesFromUrl() {
        const u = new URL(window.location.href);
        return {
          page_active: u.searchParams.get("page_active") || 1,
          page_retention: u.searchParams.get("page_retention") || 1,
          page_flagged: u.searchParams.get("page_flagged") || 1,
        };
      }

      const form = document.getElementById("notesSearchForm");
      if (form) {
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const tab = currentTabFromDomOrUrl();
          loadRoute("secret_notes", {
            q: fd.get("q"),
            tab,
            page_active: 1,
            page_retention: 1,
            page_flagged: 1,
          });
        });
      }

      const tabActiveBtn = document.getElementById("tab-active-btn");
      const tabRetentionBtn = document.getElementById("tab-retention-btn");
      const tabFlaggedBtn = document.getElementById("tab-flagged-btn");

      const tabActive = document.getElementById("tab-active");
      const tabRetention = document.getElementById("tab-retention");
      const tabFlagged = document.getElementById("tab-flagged");

      const tabs = [
        { key: "active", btn: tabActiveBtn, pane: tabActive },
        { key: "retention", btn: tabRetentionBtn, pane: tabRetention },
        { key: "flagged", btn: tabFlaggedBtn, pane: tabFlagged },
      ].filter((t) => t.btn && t.pane);

      const setTab = (key) => {
        tabs.forEach((t) => {
          const isOn = t.key === key;
          t.btn.classList.toggle("is-active", isOn);
          t.pane.classList.toggle("is-active", isOn);
          t.btn.setAttribute("aria-selected", isOn ? "true" : "false");
        });
      };

      const initialTab = currentTabFromDomOrUrl();
      if (tabs.length) setTab(initialTab);

      tabs.forEach((t) =>
        t.btn.addEventListener("click", () => {
          const q = new URL(window.location.href).searchParams.get("q") || "";
          const pages = currentPagesFromUrl();

          loadRoute("secret_notes", {
            q,
            tab: t.key,
            ...pages,
          });
        })
      );

      document.querySelectorAll(".dash-pager a").forEach((a) => {
        a.addEventListener("click", (e) => {
          e.preventDefault();
          const url = new URL(a.href);
          const params = Object.fromEntries(url.searchParams.entries());
          loadRoute("secret_notes", params);
        });
      });

      const modal = document.getElementById("retentionModal");
      const modalId = document.getElementById("retentionModalId");
      const modalText = document.getElementById("retentionModalText");
      const copyBtn = document.getElementById("retentionCopyBtn");

      function openModal(noteId, plaintext) {
        if (!modal) return;
        if (modalId) modalId.textContent = noteId || "";
        if (modalText) modalText.value = plaintext || "";
        modal.classList.add("is-open");
        modal.setAttribute("aria-hidden", "false");
      }

      function closeModal() {
        if (!modal) return;
        modal.classList.remove("is-open");
        modal.setAttribute("aria-hidden", "true");
      }

      document.querySelectorAll(".js-view-note").forEach((btn) => {
        btn.addEventListener("click", () => {
          const noteId = btn.getAttribute("data-note-id") || "";
          const plaintext = btn.getAttribute("data-plaintext") || "";
          openModal(noteId, plaintext);

          const pane = btn.closest(".dash-tabpane");
          if (pane?.id === "tab-retention") setTab("retention");
          if (pane?.id === "tab-flagged") setTab("flagged");
        });
      });

      if (modal) {
        modal.querySelectorAll("[data-close='1']").forEach((el) => {
          el.addEventListener("click", closeModal);
        });

        if (!document.__dashModalEscBound) {
          document.__dashModalEscBound = true;
          document.addEventListener("keydown", (e) => {
            const m = document.getElementById("retentionModal");
            if (e.key === "Escape" && m && m.classList.contains("is-open")) {
              closeModal();
            }
          });
        }
      }

      if (copyBtn && modalText) {
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(modalText.value || "");
            copyBtn.innerHTML = `<i class="fa-solid fa-check"></i> Copied`;
            setTimeout(() => {
              copyBtn.innerHTML = `<i class="fa-regular fa-copy"></i> Copy`;
            }, 1200);
          } catch {
            modalText.focus();
            modalText.select();
            document.execCommand("copy");
          }
        });
      }
    }

    // ✅ 2FA settings partial
    if (route === "twofa") {
      const enableForm = document.getElementById("twofaEnableForm");
      if (enableForm) {
        enableForm.addEventListener("submit", (e) => {
          e.preventDefault();
          postAndReload("twofa", enableForm.action, enableForm);
        });
      }

      const disableForm = document.getElementById("twofaDisableForm");
      if (disableForm) {
        disableForm.addEventListener("submit", (e) => {
          e.preventDefault();
          postAndReload("twofa", disableForm.action, disableForm);
        });
      }
    }
  }

  if (shell && window.matchMedia("(max-width: 768px)").matches) {
    shell.classList.add("is-collapsed");
  }

  if (toggle && shell) {
    toggle.addEventListener("click", () => shell.classList.toggle("is-collapsed"));
  }

  navLinks.forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      loadRoute(a.dataset.route);
    });
  });

  window.addEventListener("popstate", (e) => {
    const st = e.state;
    if (st && st.route) loadRoute(st.route, st.params || {}, false);
  });

  const path = window.location.pathname;

  const initial =
    path.includes("/dashboard/sections/") ? "sections" :
    path.includes("/dashboard/files/") ? "files" :
    path.includes("/dashboard/secret-notes/") ? "secret_notes" :
    path.includes("/dashboard/2fa/") ? "twofa" :
    (shell?.dataset.initialRoute || "stats");

  const params = Object.fromEntries(new URL(window.location.href).searchParams.entries());
  loadRoute(initial, params, false);
})();

/* =========================================================
   Image Preview Modal (Files page)
   Put this at the END of dashboard.js
   ========================================================= */
(function () {
  if (window.__dashImgPreviewBound) return;
  window.__dashImgPreviewBound = true;

  function ensureImgModalExists() {
    let modal = document.getElementById("imgPreviewModal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "imgPreviewModal";
    modal.className = "dash-img-modal";
    modal.setAttribute("aria-hidden", "true");

    modal.innerHTML = `
      <div class="dash-img-modal__overlay" data-close="1"></div>

      <div class="dash-img-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="imgPreviewTitle">
        <div class="dash-img-modal__head">
          <div class="dash-img-modal__title" id="imgPreviewTitle">Preview</div>

          <button type="button" class="dash-img-modal__close" id="imgPreviewClose" aria-label="Close">
            <i class="fa fa-times"></i>
          </button>
        </div>

        <div class="dash-img-modal__body">
          <img id="imgPreviewImg" alt="" />
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    return modal;
  }

  function openImgModal(src, filename) {
    const modal = ensureImgModalExists();
    const img = modal.querySelector("#imgPreviewImg");
    const title = modal.querySelector("#imgPreviewTitle");
    const closeBtn = modal.querySelector("#imgPreviewClose");

    title.textContent = filename || "Preview";
    img.src = src;
    img.alt = filename || "Image preview";

    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");

    if (closeBtn) closeBtn.focus();
  }

  function closeImgModal() {
    const modal = document.getElementById("imgPreviewModal");
    if (!modal) return;

    const img = modal.querySelector("#imgPreviewImg");
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");

    if (img) {
      img.src = "";
      img.alt = "";
    }
  }

  document.addEventListener("click", function (e) {
    const a = e.target.closest(".js-img-preview");
    if (!a) return;

    e.preventDefault();
    openImgModal(a.href, a.dataset.filename || "");
  });

  document.addEventListener("click", function (e) {
    const modal = document.getElementById("imgPreviewModal");
    if (!modal || !modal.classList.contains("is-open")) return;

    if (e.target.matches("#imgPreviewClose") || e.target.closest("#imgPreviewClose")) {
      closeImgModal();
      return;
    }

    if (e.target && e.target.dataset && e.target.dataset.close === "1") {
      closeImgModal();
      return;
    }
  });

  document.addEventListener("keydown", function (e) {
    const modal = document.getElementById("imgPreviewModal");
    if (e.key === "Escape" && modal && modal.classList.contains("is-open")) {
      closeImgModal();
    }
  });
})();


//(function () {
//  const shell = document.getElementById("dashboardShell");
//  const content = document.getElementById("dashContent");
//  const toggle = document.getElementById("dashToggle");
//  const navLinks = document.querySelectorAll(".dash-nav .dash-link[data-route]");
//
//  const partialMap = {
//    stats: "/dashboard/partials/stats/",
//    sections: "/dashboard/partials/sections/",
//    files: "/dashboard/partials/files/",
//    secret_notes: "/dashboard/partials/secret-notes/",
//    twofa: "/dashboard/partials/2fa/",
//  };
//
//  function setActive(route) {
//    navLinks.forEach((a) => {
//      a.classList.toggle("active", a.dataset.route === route);
//    });
//  }
//
//  function prettyUrlFor(route) {
//    if (route === "stats") return "/dashboard/stats/";
//    if (route === "sections") return "/dashboard/sections/";
//    if (route === "files") return "/dashboard/files/";
//    if (route === "secret_notes") return "/dashboard/secret-notes/";
//    if (route === "twofa") return "/dashboard/2fa/";
//    return "/dashboard/stats/";
//  }
//
//  async function loadRoute(route, params = {}, push = true) {
//    const partial = partialMap[route];
//    if (!partial) {
//      content.innerHTML = `<div class="dash-error">Unknown route: ${route}</div>`;
//      return;
//    }
//
//    const url = new URL(partial, window.location.origin);
//    Object.entries(params).forEach(([k, v]) => {
//      if (v !== undefined && v !== null && String(v).length) url.searchParams.set(k, v);
//    });
//
//    setActive(route);
//    content.innerHTML = `<div class="dash-loading">Loading...</div>`;
//
//    const res = await fetch(url.toString(), {
//      headers: { "X-Requested-With": "XMLHttpRequest" },
//      credentials: "same-origin",
//    });
//
//    if (!res.ok) {
//      content.innerHTML = `<div class="dash-error">Failed to load (${res.status}).</div>`;
//      return;
//    }
//
//    content.innerHTML = await res.text();
//
//    if (push) {
//      const newUrl = new URL(prettyUrlFor(route), window.location.origin);
//
//      Object.entries(params).forEach(([k, v]) => {
//        if (v !== undefined && v !== null && String(v).length) newUrl.searchParams.set(k, v);
//      });
//
//      history.pushState({ route, params }, "", newUrl.toString());
//    }
//
//    wireDynamicForms(route);
//  }
//
//  function getCsrfToken() {
//    const el = document.querySelector('[name=csrfmiddlewaretoken]');
//    return el ? el.value : "";
//  }
//
//  async function postAndReload(route, postUrl, formEl) {
//    const fd = new FormData(formEl);
//    const csrf = getCsrfToken();
//
//    const res = await fetch(postUrl, {
//      method: "POST",
//      body: fd,
//      headers: csrf ? { "X-CSRFToken": csrf } : {},
//      credentials: "same-origin",
//    });
//
//    if (!res.ok) {
//      const txt = await res.text();
//      content.innerHTML = txt || `<div class="dash-error">Action failed (${res.status}).</div>`;
//      wireDynamicForms(route);
//      return;
//    }
//
//    await loadRoute(route, {}, false);
//  }
//
//  function wireDynamicForms(route) {
//    // Stats range form
//    if (route === "stats") {
//      const form = document.getElementById("statsRangeForm");
//      if (form) {
//        form.addEventListener("submit", (e) => {
//          e.preventDefault();
//          const fd = new FormData(form);
//          loadRoute("stats", { start: fd.get("start"), end: fd.get("end") });
//        });
//      }
//    }
//
//    // =========================
//    // Sections (search + pagination)
//    // =========================
//    if (route === "sections") {
//      const form = document.getElementById("sectionsSearchForm");
//      if (form) {
//        form.addEventListener("submit", (e) => {
//          e.preventDefault();
//          const fd = new FormData(form);
//          // reset to page 1 when searching
//          loadRoute("sections", { q: fd.get("q"), page: 1 });
//        });
//      }
//
//      // Pagination links (AJAX)
//      document.querySelectorAll(".dash-pager a").forEach((a) => {
//        a.addEventListener("click", (e) => {
//          e.preventDefault();
//          const url = new URL(a.href);
//          const page = url.searchParams.get("page") || 1;
//          const qVal = url.searchParams.get("q") || "";
//          loadRoute("sections", { q: qVal, page });
//        });
//      });
//    }
//
//    // =========================
//    // Files (search + pagination)
//    // =========================
//    if (route === "files") {
//      const form = document.getElementById("filesSearchForm");
//      if (form) {
//        form.addEventListener("submit", (e) => {
//          e.preventDefault();
//          const fd = new FormData(form);
//          // reset to page 1 when searching
//          loadRoute("files", { q: fd.get("q"), page: 1 });
//        });
//      }
//
//      // Pagination links (AJAX)
//      document.querySelectorAll(".dash-pager a").forEach((a) => {
//        a.addEventListener("click", (e) => {
//          e.preventDefault();
//          const url = new URL(a.href);
//          const page = url.searchParams.get("page") || 1;
//          const qVal = url.searchParams.get("q") || "";
//          loadRoute("files", { q: qVal, page });
//        });
//      });
//    }
//
//    // =========================
//    // Secret Notes (search + tabs + pagination + modal)
//    // =========================
//    if (route === "secret_notes") {
//      const currentUrl = new URL(window.location.href);
//
//      function currentTabFromDomOrUrl() {
//        // Prefer DOM state if present (server sets is-active)
//        const btn = document.querySelector(".dash-tabs .dash-tab.is-active");
//        if (btn && btn.id === "tab-active-btn") return "active";
//        if (btn && btn.id === "tab-retention-btn") return "retention";
//        if (btn && btn.id === "tab-flagged-btn") return "flagged";
//        return currentUrl.searchParams.get("tab") || "active";
//      }
//
//      function currentPagesFromUrl() {
//        const u = new URL(window.location.href);
//        return {
//          page_active: u.searchParams.get("page_active") || 1,
//          page_retention: u.searchParams.get("page_retention") || 1,
//          page_flagged: u.searchParams.get("page_flagged") || 1,
//        };
//      }
//
//      // Search (resets ALL pages to 1, keeps tab)
//      const form = document.getElementById("notesSearchForm");
//      if (form) {
//        form.addEventListener("submit", (e) => {
//          e.preventDefault();
//          const fd = new FormData(form);
//          const tab = currentTabFromDomOrUrl();
//          loadRoute("secret_notes", {
//            q: fd.get("q"),
//            tab,
//            page_active: 1,
//            page_retention: 1,
//            page_flagged: 1,
//          });
//        });
//      }
//
//      // Tabs (Active / Retention / Flagged) -> reload partial with tab param
//      const tabActiveBtn = document.getElementById("tab-active-btn");
//      const tabRetentionBtn = document.getElementById("tab-retention-btn");
//      const tabFlaggedBtn = document.getElementById("tab-flagged-btn");
//
//      const tabActive = document.getElementById("tab-active");
//      const tabRetention = document.getElementById("tab-retention");
//      const tabFlagged = document.getElementById("tab-flagged");
//
//      const tabs = [
//        { key: "active", btn: tabActiveBtn, pane: tabActive },
//        { key: "retention", btn: tabRetentionBtn, pane: tabRetention },
//        { key: "flagged", btn: tabFlaggedBtn, pane: tabFlagged },
//      ].filter((t) => t.btn && t.pane);
//
//      const setTab = (key) => {
//        tabs.forEach((t) => {
//          const isOn = t.key === key;
//          t.btn.classList.toggle("is-active", isOn);
//          t.pane.classList.toggle("is-active", isOn);
//          t.btn.setAttribute("aria-selected", isOn ? "true" : "false");
//        });
//      };
//
//      // Server already set correct tab; keep it
//      const initialTab = currentTabFromDomOrUrl();
//      if (tabs.length) setTab(initialTab);
//
//      // Clicking a tab loads from server (so tab param is persisted)
//      tabs.forEach((t) =>
//        t.btn.addEventListener("click", () => {
//          const q = (new URL(window.location.href)).searchParams.get("q") || "";
//          const pages = currentPagesFromUrl();
//
//          loadRoute("secret_notes", {
//            q,
//            tab: t.key,
//            ...pages,
//          });
//        })
//      );
//
//      // Pagination links inside secret notes (AJAX)
//      document.querySelectorAll(".dash-pager a").forEach((a) => {
//        a.addEventListener("click", (e) => {
//          e.preventDefault();
//          const url = new URL(a.href);
//          const params = Object.fromEntries(url.searchParams.entries());
//          loadRoute("secret_notes", params);
//        });
//      });
//
//      // Modal (shared)
//      const modal = document.getElementById("retentionModal");
//      const modalId = document.getElementById("retentionModalId");
//      const modalText = document.getElementById("retentionModalText");
//      const copyBtn = document.getElementById("retentionCopyBtn");
//
//      function openModal(noteId, plaintext) {
//        if (!modal) return;
//        if (modalId) modalId.textContent = noteId || "";
//        if (modalText) modalText.value = plaintext || "";
//        modal.classList.add("is-open");
//        modal.setAttribute("aria-hidden", "false");
//      }
//
//      function closeModal() {
//        if (!modal) return;
//        modal.classList.remove("is-open");
//        modal.setAttribute("aria-hidden", "true");
//      }
//
//      // Bind view buttons (your class)
//      document.querySelectorAll(".js-view-note").forEach((btn) => {
//        btn.addEventListener("click", () => {
//          const noteId = btn.getAttribute("data-note-id") || "";
//          const plaintext = btn.getAttribute("data-plaintext") || "";
//          openModal(noteId, plaintext);
//
//          // Keep correct tab highlighted if button is inside retention/flagged panes
//          const pane = btn.closest(".dash-tabpane");
//          if (pane?.id === "tab-retention") setTab("retention");
//          if (pane?.id === "tab-flagged") setTab("flagged");
//        });
//      });
//
//      // Close handlers
//      if (modal) {
//        modal.querySelectorAll("[data-close='1']").forEach((el) => {
//          el.addEventListener("click", closeModal);
//        });
//
//        if (!document.__dashModalEscBound) {
//          document.__dashModalEscBound = true;
//          document.addEventListener("keydown", (e) => {
//            const m = document.getElementById("retentionModal");
//            if (e.key === "Escape" && m && m.classList.contains("is-open")) closeModal();
//          });
//        }
//      }
//
//      // Copy plaintext
//      if (copyBtn && modalText) {
//        copyBtn.addEventListener("click", async () => {
//          try {
//            await navigator.clipboard.writeText(modalText.value || "");
//            copyBtn.innerHTML = `<i class="fa-solid fa-check"></i> Copied`;
//            setTimeout(() => {
//              copyBtn.innerHTML = `<i class="fa-regular fa-copy"></i> Copy`;
//            }, 1200);
//          } catch {
//            modalText.focus();
//            modalText.select();
//            document.execCommand("copy");
//          }
//        });
//      }
//    }
//
//    // ✅ 2FA settings partial
//    if (route === "twofa") {
//      const enableForm = document.getElementById("twofaEnableForm");
//      if (enableForm) {
//        enableForm.addEventListener("submit", (e) => {
//          e.preventDefault();
//          postAndReload("twofa", enableForm.action, enableForm);
//        });
//      }
//
//      const disableForm = document.getElementById("twofaDisableForm");
//      if (disableForm) {
//        disableForm.addEventListener("submit", (e) => {
//          e.preventDefault();
//          postAndReload("twofa", disableForm.action, disableForm);
//        });
//      }
//    }
//  }
//
//  // Sidebar collapse
//  if (shell && window.matchMedia("(max-width: 768px)").matches) {
//    shell.classList.add("is-collapsed");
//  }
//  if (toggle && shell) {
//    toggle.addEventListener("click", () => shell.classList.toggle("is-collapsed"));
//  }
//
//  // Intercept SPA nav clicks (only data-route links)
//  navLinks.forEach((a) => {
//    a.addEventListener("click", (e) => {
//      e.preventDefault();
//      loadRoute(a.dataset.route);
//    });
//  });
//
//  // Back/forward buttons
//  window.addEventListener("popstate", (e) => {
//    const st = e.state;
//    if (st && st.route) loadRoute(st.route, st.params || {}, false);
//  });
//
//  // Initial route based on URL path
//  const path = window.location.pathname;
//
//  const initial =
//    path.includes("/dashboard/sections/") ? "sections" :
//    path.includes("/dashboard/files/") ? "files" :
//    path.includes("/dashboard/secret-notes/") ? "secret_notes" :
//    path.includes("/dashboard/2fa/") ? "twofa" :
//    (shell?.dataset.initialRoute || "stats");
//
//  // Preserve query params
//  const params = Object.fromEntries(new URL(window.location.href).searchParams.entries());
//  loadRoute(initial, params, false);
//})();
//
//
///* =========================================================
//   Image Preview Modal (Files page)
//   Put this at the END of dashboard.js
//   ========================================================= */
//(function () {
//  // Prevent double-binding if dashboard.js is loaded twice
//  if (window.__dashImgPreviewBound) return;
//  window.__dashImgPreviewBound = true;
//
//  function ensureImgModalExists() {
//    let modal = document.getElementById("imgPreviewModal");
//    if (modal) return modal;
//
//    // Create modal markup once and append to body
//    modal = document.createElement("div");
//    modal.id = "imgPreviewModal";
//    modal.className = "dash-img-modal";
//    modal.setAttribute("aria-hidden", "true");
//
//    modal.innerHTML = `
//      <div class="dash-img-modal__overlay" data-close="1"></div>
//
//      <div class="dash-img-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="imgPreviewTitle">
//        <div class="dash-img-modal__head">
//          <div class="dash-img-modal__title" id="imgPreviewTitle">Preview</div>
//
//          <button type="button" class="dash-img-modal__close" id="imgPreviewClose" aria-label="Close">
//            <i class="fa fa-times"></i>
//          </button>
//        </div>
//
//        <div class="dash-img-modal__body">
//          <img id="imgPreviewImg" alt="" />
//        </div>
//      </div>
//    `;
//
//    document.body.appendChild(modal);
//    return modal;
//  }
//
//  function openImgModal(src, filename) {
//    const modal = ensureImgModalExists();
//    const img = modal.querySelector("#imgPreviewImg");
//    const title = modal.querySelector("#imgPreviewTitle");
//    const closeBtn = modal.querySelector("#imgPreviewClose");
//
//    title.textContent = filename || "Preview";
//    img.src = src;
//    img.alt = filename || "Image preview";
//
//    modal.classList.add("is-open");
//    modal.setAttribute("aria-hidden", "false");
//
//    if (closeBtn) closeBtn.focus();
//  }
//
//  function closeImgModal() {
//    const modal = document.getElementById("imgPreviewModal");
//    if (!modal) return;
//
//    const img = modal.querySelector("#imgPreviewImg");
//    modal.classList.remove("is-open");
//    modal.setAttribute("aria-hidden", "true");
//
//    if (img) {
//      img.src = "";
//      img.alt = "";
//    }
//  }
//
//  // Open modal when clicking image preview links in Files table
//  document.addEventListener("click", function (e) {
//    const a = e.target.closest(".js-img-preview");
//    if (!a) return;
//
//    e.preventDefault();
//    openImgModal(a.href, a.dataset.filename || "");
//  });
//
//  // Close: overlay click or close button click
//  document.addEventListener("click", function (e) {
//    const modal = document.getElementById("imgPreviewModal");
//    if (!modal || !modal.classList.contains("is-open")) return;
//
//    if (e.target.matches("#imgPreviewClose") || e.target.closest("#imgPreviewClose")) {
//      closeImgModal();
//      return;
//    }
//    if (e.target && e.target.dataset && e.target.dataset.close === "1") {
//      closeImgModal();
//      return;
//    }
//  });
//
//  // Close on ESC
//  document.addEventListener("keydown", function (e) {
//    const modal = document.getElementById("imgPreviewModal");
//    if (e.key === "Escape" && modal && modal.classList.contains("is-open")) {
//      closeImgModal();
//    }
//  });
//})();
//
