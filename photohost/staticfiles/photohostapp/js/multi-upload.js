
document.addEventListener("DOMContentLoaded", () => {

    // ==========================================
    // Shared clipboard function
    // ==========================================

    async function copyToClipboard(text) {

        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }

        // Fallback for browsers without Clipboard API
        const textarea = document.createElement("textarea");

        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        textarea.style.top = "0";

        document.body.appendChild(textarea);

        textarea.focus();
        textarea.select();

        let copied = false;

        try {
            copied = document.execCommand("copy");
        } finally {
            textarea.remove();
        }

        if (!copied) {
            throw new Error("Copy failed");
        }
    }

    // ==========================================
    // 1. Copy all section links
    // ==========================================

    const copyAllBtn = document.getElementById(
        "copyAllSectionLinks"
    );

    const copyAllStatus = document.getElementById(
        "copyAllSectionLinksStatus"
    );

    if (copyAllBtn && copyAllStatus) {

        copyAllBtn.addEventListener("click", async () => {

            // Get all section link input fields
            const linkInputs = document.querySelectorAll(
                ".multi-upload-link-input"
            );

            // Collect all URLs
            const links = Array.from(linkInputs)
                .map(input => input.value.trim())
                .filter(link => link.length > 0);

            if (links.length === 0) {
                copyAllStatus.textContent =
                    "No section links available.";
                return;
            }

            // Each link on a separate line
            const allLinks = links.join("\n");

            try {

                await copyToClipboard(allLinks);

                copyAllStatus.textContent =
                    `${links.length} section links copied!`;

                const icon = copyAllBtn.querySelector("i");

                if (icon) {
                    icon.className = "fa-solid fa-check";
                }

                setTimeout(() => {
                    copyAllStatus.textContent = "";

                    if (icon) {
                        icon.className = "fa-regular fa-copy";
                    }
                }, 2500);

            } catch (error) {

                copyAllStatus.textContent =
                    "Unable to copy links automatically. Please try again.";

                console.error("Copy all links failed:", error);
            }

        });
    }

    // ==========================================
    // 2. Copy individual section links
    // ==========================================

    document.querySelectorAll(".multi-upload-copy-btn")
        .forEach(button => {

            button.addEventListener("click", async () => {

                const inputId = button.dataset.copyTarget;
                const input = document.getElementById(inputId);

                const card = button.closest(
                    ".multi-upload-card"
                );

                const status = card
                    ? card.querySelector(".multi-upload-copy-status")
                    : null;

                if (!input || !status) return;

                try {

                    await copyToClipboard(input.value);

                    status.textContent = "Link copied!";

                    const icon = button.querySelector("i");

                    if (icon) {
                        icon.className = "fa-solid fa-check";
                    }

                    setTimeout(() => {
                        status.textContent = "";

                        if (icon) {
                            icon.className = "fa-regular fa-copy";
                        }
                    }, 2000);

                } catch (error) {

                    status.textContent =
                        "Unable to copy automatically. Please select and copy the link.";

                    input.focus();
                    input.select();

                    console.error(
                        "Copy section link failed:",
                        error
                    );
                }

            });

        });

});
