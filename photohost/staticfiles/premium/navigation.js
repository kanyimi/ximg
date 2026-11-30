/* Keep fixed navigation offsets accurate when language or viewport size changes. */
(() => {
    const navigation = document.querySelector(".ximg-premium > .nav-links");

    if (!navigation) {
        return;
    }

    function updateNavigationHeight() {
        const offset = Math.ceil(navigation.getBoundingClientRect().bottom) + 24;
        document.documentElement.style.setProperty("--x-navigation-height", `${offset}px`);
    }

    updateNavigationHeight();
    new ResizeObserver(updateNavigationHeight).observe(navigation);
    window.addEventListener("resize", updateNavigationHeight);

    const sidebarToggle = document.getElementById("dashToggle");
    const dashboard = document.getElementById("dashboardShell");

    if (sidebarToggle && dashboard) {
        function updateExpandedState() {
            sidebarToggle.setAttribute(
                "aria-expanded",
                String(!dashboard.classList.contains("is-collapsed")),
            );
        }

        sidebarToggle.setAttribute("aria-controls", "dashSidebar");
        updateExpandedState();
        new MutationObserver(updateExpandedState).observe(dashboard, {
            attributes: true,
            attributeFilter: ["class"],
        });
    }
})();
