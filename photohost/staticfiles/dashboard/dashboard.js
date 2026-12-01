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
    document.dispatchEvent(new Event("file-preview:close"));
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
