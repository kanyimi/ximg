
document.addEventListener('DOMContentLoaded', () => {

    /* ==========================================
       1. CLIPBOARD UTILITY
       ========================================== */

    async function copyToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (error) {
                console.warn('Clipboard API unavailable:', error);
            }
        }

        const textarea = document.createElement('textarea');
        const activeElement = document.activeElement;

        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '0';
        textarea.setAttribute('readonly', '');

        document.body.appendChild(textarea);

        textarea.focus();
        textarea.select();

        let copied = false;

        try {
            copied = document.execCommand('copy');
        } catch (error) {
            console.error('Clipboard copy failed:', error);
        } finally {
            textarea.remove();

            if (activeElement) {
                activeElement.focus();
            }
        }

        return copied;
    }


    /* ==========================================
       2. COPY SECTION URL
       ========================================== */

    const sectionCopyBtn = document.getElementById('copyBtn');
    const sectionUrl = document.getElementById('sectionUrl');
    const copyMsg = document.getElementById('copyMsg');

    let sectionCopyTimer = null;

    if (sectionCopyBtn && sectionUrl) {

        sectionCopyBtn.addEventListener('click', async () => {

            const copied = await copyToClipboard(sectionUrl.value);

            if (copied && copyMsg) {

                clearTimeout(sectionCopyTimer);

                copyMsg.style.display = 'inline';

                sectionCopyTimer = setTimeout(() => {
                    copyMsg.style.display = 'none';
                }, 2000);
            }
        });
    }


    /* ==========================================
       3. MODAL ELEMENTS
       ========================================== */

    const modal = document.getElementById('filePreviewModal');

    if (!modal) {
        return;
    }

    const closeBtn = document.getElementById('filePreviewClose');
    const prevBtn = document.getElementById('filePreviewPrev');
    const nextBtn = document.getElementById('filePreviewNext');

    const titleEl = document.getElementById('filePreviewTitle');
    const typeEl = document.getElementById('filePreviewType');

    const imageEl = document.getElementById('filePreviewImage');
    const imageZoom = window.createFilePreviewImageZoom?.(
        imageEl,
        document.getElementById('filePreviewContent'),
        document.getElementById('imageZoomToolbar')
    );
    const textEl = document.getElementById('filePreviewText');

    const loadingEl = document.getElementById('filePreviewLoading');
    const errorEl = document.getElementById('filePreviewError');
    const unsupportedEl = document.getElementById('filePreviewUnsupported');

    const errorMessageEl = document.getElementById(
        'filePreviewErrorMessage'
    );

    const defaultErrorMessage = errorMessageEl.textContent.trim();

    const counterEl = document.getElementById('filePreviewCounter');

    const downloadBtn = document.getElementById('filePreviewDownload');

    const copyTextBtn = document.getElementById('copyTextPreviewBtn');

    const copyTextLabel = document.getElementById(
        'copyTextPreviewLabel'
    );


    /* ==========================================
       4. PDF.JS ELEMENTS
       ========================================== */

    const pdfViewer = document.getElementById('filePreviewPdf');

    const pdfCanvasContainer = document.getElementById(
        'pdfCanvasContainer'
    );

    const pdfPagesContainer = document.getElementById(
        'pdfPagesContainer'
    );

    const pdfPrevPageBtn = document.getElementById('pdfPrevPage');

    const pdfNextPageBtn = document.getElementById('pdfNextPage');

    const pdfPageInput = document.getElementById('pdfPageInput');

    const pdfTotalPages = document.getElementById('pdfTotalPages');

    const pdfZoomOutBtn = document.getElementById('pdfZoomOut');

    const pdfZoomInBtn = document.getElementById('pdfZoomIn');

    const pdfZoomLevel = document.getElementById('pdfZoomLevel');

    const pdfFitWidthBtn = document.getElementById('pdfFitWidth');

    if (!pdfCanvasContainer || !pdfPagesContainer) {
        console.error('Continuous PDF viewer container is missing.');
        return;
    }


    /* ==========================================
       5. LOCAL PDF.JS RESOURCE PATHS

       static/vendor/build/pdf.mjs
       static/vendor/build/pdf.worker.mjs
       static/vendor/web/cmaps/
       static/vendor/web/standard_fonts/
       static/vendor/web/wasm/
       static/vendor/web/iccs/
       ========================================== */

    const pdfjsPaths = {

        module: modal.dataset.pdfjsModule,

        worker: modal.dataset.pdfjsWorker,

        cmaps: modal.dataset.pdfjsCmaps,

        fonts: modal.dataset.pdfjsFonts,

        wasm: modal.dataset.pdfjsWasm,

        iccs: modal.dataset.pdfjsIccs
    };


    /* ==========================================
       6. PDF.JS STATE
       ========================================== */

    let pdfjsLibraryPromise = null;

    let pdfDocument = null;
    let pdfLoadingTask = null;

    let pdfCleanupPromise = Promise.resolve();

    let pdfCurrentPage = 1;
    let pdfPageCount = 0;

    let pdfScale = 1;
    let pdfFitMode = true;

    let pdfRenderGeneration = 0;

    let pdfPageObserver = null;
    let pdfScrollFrame = null;

    let pdfPages = new Map();
    let pdfRenderTasks = new Map();

    let pdfRenderQueue = new Set();
    let pdfQueueRunning = false;

    let pdfLayoutChanging = false;
    let pdfNavigationTarget = null;
    let pdfNavigationTimer = null;

    let resizeTimer = null;

    const PDF_MIN_SCALE = 0.25;
    const PDF_MAX_SCALE = 3;
    const PDF_ZOOM_STEP = 0.25;

    const PDF_MAX_CANVAS_PIXELS = 8000000;
    const PDF_MAX_CANVAS_DIMENSION = 8192;

    const PDF_RENDER_BUFFER = 3;
    const PDF_PRELOAD_DISTANCE = 600;


    /* ==========================================
       7. COLLECT PREVIEWABLE FILES
       ========================================== */

    let previewFiles = [];
    let previewPage = null;
    let pageRequest = null;
    let previewSession = 0;
    const pageStatus = document.getElementById('filePreviewPageStatus');

    function collectPreviewFiles(buttons) {
        return buttons.map(button => ({
            type: button.dataset.type || 'file',
            title: button.dataset.title || '',
            url: button.dataset.url || '',
            downloadUrl: button.dataset.download || '',
            text: button.dataset.text || ''
        }));
    }

    let currentIndex = -1;

    let modalIsOpen = false;

    let previousFocusedElement = null;
    let previousBodyOverflow = '';

    let previewGeneration = 0;

    let copyTextTimer = null;


    /* ==========================================
       8. URL VALIDATION
       ========================================== */

    function getSafeUrl(value) {

        if (!value) {
            return null;
        }

        try {

            const url = new URL(
                value,
                window.location.href
            );

            if (!['http:', 'https:'].includes(url.protocol)) {
                return null;
            }

            return url.href;

        } catch (error) {
            return null;
        }
    }


    function getLocalResourceUrl(value) {

        const safeUrl = getSafeUrl(value);

        if (!safeUrl) {
            return null;
        }

        const url = new URL(safeUrl);

        if (url.origin !== window.location.origin) {
            return null;
        }

        return url.href;
    }


    /* ==========================================
       9. LOAD PDF.JS LOCALLY
       ========================================== */

    async function loadPdfJs() {

        if (!pdfjsLibraryPromise) {

            const moduleUrl = getLocalResourceUrl(
                pdfjsPaths.module
            );

            const workerUrl = getLocalResourceUrl(
                pdfjsPaths.worker
            );

            if (!moduleUrl || !workerUrl) {

                throw new Error(
                    'Local PDF.js module or worker path is missing.'
                );
            }

            pdfjsLibraryPromise = import(moduleUrl)

                .then(pdfjs => {

                    pdfjs.GlobalWorkerOptions.workerSrc =
                        workerUrl;

                    return pdfjs;
                })

                .catch(error => {

                    pdfjsLibraryPromise = null;

                    throw error;
                });
        }

        return pdfjsLibraryPromise;
    }


    /* ==========================================
       10. PDF NAVIGATION TIMER
       ========================================== */

    function clearPdfNavigationTarget() {

        clearTimeout(pdfNavigationTimer);

        pdfNavigationTimer = null;

        pdfNavigationTarget = null;
    }


    /* ==========================================
       11. CLEAN UP PDF RESOURCES
       ========================================== */

    function cleanupPdf() {

        pdfRenderGeneration++;

        clearPdfNavigationTarget();

        clearTimeout(resizeTimer);

        pdfLayoutChanging = false;

        if (pdfPageObserver) {

            pdfPageObserver.disconnect();

            pdfPageObserver = null;
        }

        if (pdfScrollFrame !== null) {

            cancelAnimationFrame(pdfScrollFrame);

            pdfScrollFrame = null;
        }

        const oldLoadingTask = pdfLoadingTask;
        const oldDocument = pdfDocument;

        const oldRenderTasks = Array.from(
            pdfRenderTasks.values()
        );

        const oldPages = Array.from(
            pdfPages.values()
        );

        pdfRenderTasks.clear();
        pdfRenderQueue.clear();
        pdfPages.clear();

        pdfDocument = null;
        pdfLoadingTask = null;

        pdfCurrentPage = 1;
        pdfPageCount = 0;

        pdfScale = 1;
        pdfFitMode = true;

        pdfPagesContainer.replaceChildren();

        oldRenderTasks.forEach(task => {

            try {
                task.cancel();
            } catch (error) {
                // Rendering may already have completed.
            }
        });

        pdfCleanupPromise = pdfCleanupPromise

            .catch(() => {})

            .then(async () => {

                await Promise.allSettled(
                    oldRenderTasks.map(task => task.promise)
                );

                oldPages.forEach(item => {

                    if (item.canvas) {

                        item.canvas.width = 0;
                        item.canvas.height = 0;
                    }
                });

                try {

                    if (oldLoadingTask) {

                        await oldLoadingTask.destroy();

                    } else if (oldDocument) {

                        await oldDocument.destroy();
                    }

                } catch (error) {

                    console.warn('PDF cleanup:', error);
                }
            });

        pdfPageInput.value = 1;
        pdfPageInput.max = 1;
        pdfPageInput.disabled = true;

        pdfTotalPages.textContent = '0';
        pdfZoomLevel.textContent = '100%';

        pdfPrevPageBtn.disabled = true;
        pdfNextPageBtn.disabled = true;

        pdfZoomOutBtn.disabled = true;
        pdfZoomInBtn.disabled = true;
        pdfFitWidthBtn.disabled = true;

        return pdfCleanupPromise;
    }


    /* ==========================================
       12. RESET PREVIEW
       ========================================== */

    function resetPreview() {
        imageZoom?.reset();

        previewGeneration++;

        imageEl.onload = null;
        imageEl.onerror = null;

        imageEl.hidden = true;
        pdfViewer.hidden = true;
        textEl.hidden = true;

        loadingEl.hidden = true;
        errorEl.hidden = true;
        unsupportedEl.hidden = true;

        copyTextBtn.hidden = true;

        imageEl.removeAttribute('src');

        imageEl.alt = '';

        textEl.textContent = '';

        errorMessageEl.textContent = defaultErrorMessage;

        clearTimeout(copyTextTimer);

        copyTextLabel.textContent =
            copyTextBtn.dataset.copyLabel || 'Copy';

        cleanupPdf();
    }


    /* ==========================================
       13. LOADING AND ERROR STATES
       ========================================== */

    function showLoading() {

        loadingEl.hidden = false;
    }


    function hideLoading() {

        loadingEl.hidden = true;
    }


    function showError(message = '') {

        hideLoading();

        imageEl.hidden = true;
        pdfViewer.hidden = true;
        textEl.hidden = true;

        copyTextBtn.hidden = true;

        errorMessageEl.textContent =
            message || defaultErrorMessage;

        errorEl.hidden = false;
    }


    /* ==========================================
       14. FILE NAVIGATION
       ========================================== */

    function updateNavigation() {
        const total = previewPage ? previewPage.total : previewFiles.length;
        const position = (previewPage ? previewPage.startIndex : 1) + currentIndex;
        counterEl.textContent = `${position} / ${total}`;
        prevBtn.disabled = Boolean(pageRequest) ||
            (currentIndex <= 0 && !previewPage?.previousUrl);
        nextBtn.disabled = Boolean(pageRequest) ||
            (currentIndex >= previewFiles.length - 1 && !previewPage?.nextUrl);
        prevBtn.hidden = total <= 1;
        nextBtn.hidden = total <= 1;
    }


    /* ==========================================
       15. IMAGE PREVIEW
       ========================================== */

    function renderImage(file) {

        const url = getSafeUrl(file.url);

        if (!url) {

            showError();

            return;
        }

        const generation = previewGeneration;

        showLoading();

        imageEl.alt = file.title;
        imageEl.loading = 'eager';
        imageEl.fetchPriority = 'high';
        imageEl.decoding = 'async';
        // Let the browser paint progressive images while their data arrives.
        imageEl.hidden = false;

        imageEl.onload = () => {

            if (generation !== previewGeneration) {
                return;
            }

            hideLoading();

            imageEl.hidden = false;
            imageZoom?.ready();
        };

        imageEl.onerror = () => {

            if (generation !== previewGeneration) {
                return;
            }

            showError();
        };

        imageEl.src = url;
        if (imageEl.complete && imageEl.naturalWidth > 0) imageEl.onload();
    }


    /* ==========================================
       16. TEXT PREVIEW
       ========================================== */

    function renderText(file) {

        textEl.textContent = file.text;

        textEl.hidden = false;

        copyTextBtn.hidden = false;

        textEl.scrollTop = 0;
        textEl.scrollLeft = 0;

        hideLoading();
    }


    /* ==========================================
       17. PDF TOOLBAR STATE
       ========================================== */

    function updatePdfToolbar(forcePageInput = false) {

        const ready =
            Boolean(pdfDocument) &&
            pdfPages.size > 0 &&
            !pdfLayoutChanging;

        if (
            forcePageInput ||
            document.activeElement !== pdfPageInput
        ) {

            pdfPageInput.value = pdfCurrentPage;
        }

        pdfPageInput.max = pdfPageCount || 1;

        pdfPageInput.disabled = !ready;

        pdfTotalPages.textContent = pdfPageCount;

        pdfZoomLevel.textContent =
            `${Math.round(pdfScale * 100)}%`;

        pdfPrevPageBtn.disabled =
            !ready || pdfCurrentPage <= 1;

        pdfNextPageBtn.disabled =
            !ready || pdfCurrentPage >= pdfPageCount;

        pdfZoomOutBtn.disabled =
            !ready || pdfScale <= PDF_MIN_SCALE;

        pdfZoomInBtn.disabled =
            !ready || pdfScale >= PDF_MAX_SCALE;

        pdfFitWidthBtn.disabled = !ready;
    }


    /* ==========================================
       18. CALCULATE PDF FIT-WIDTH SCALE
       ========================================== */

    function calculateFitWidth(baseWidth) {

        const styles = window.getComputedStyle(
            pdfCanvasContainer
        );

        const horizontalPadding =
            (parseFloat(styles.paddingLeft) || 0) +
            (parseFloat(styles.paddingRight) || 0);

        const availableWidth = Math.max(

            1,

            pdfCanvasContainer.clientWidth -
            horizontalPadding - 4
        );

        return Math.min(

            PDF_MAX_SCALE,

            availableWidth / Math.max(1, baseWidth)
        );
    }


    function getPdfPageScale(item) {

        if (pdfFitMode) {

            return calculateFitWidth(item.baseWidth);
        }

        return pdfScale;
    }


    /* ==========================================
       19. CREATE PDF PAGE PLACEHOLDERS
       ========================================== */

    async function createPdfPages() {

        if (!pdfDocument) {
            return;
        }

        const documentRef = pdfDocument;

        const generation = pdfRenderGeneration;

        const firstPage = await documentRef.getPage(1);

        if (
            generation !== pdfRenderGeneration ||
            documentRef !== pdfDocument
        ) {
            return;
        }

        const firstViewport = firstPage.getViewport({
            scale: 1
        });

        if (pdfFitMode) {

            pdfScale = calculateFitWidth(
                firstViewport.width
            );
        }

        const fragment = document.createDocumentFragment();

        for (
            let pageNumber = 1;
            pageNumber <= pdfPageCount;
            pageNumber++
        ) {

            const wrapper = document.createElement('div');

            wrapper.className = 'fp-pdf-page';

            wrapper.dataset.pageNumber = pageNumber;

            wrapper.setAttribute(
                'aria-label',
                `PDF page ${pageNumber}`
            );

            wrapper.style.width =
                `${firstViewport.width * pdfScale}px`;

            wrapper.style.height =
                `${firstViewport.height * pdfScale}px`;

            const placeholder = document.createElement('div');

            placeholder.className =
                'fp-pdf-page-placeholder';

            placeholder.textContent =
                `Page ${pageNumber}`;

            wrapper.appendChild(placeholder);

            fragment.appendChild(wrapper);

            pdfPages.set(pageNumber, {

                wrapper: wrapper,

                placeholder: placeholder,

                canvas: null,

                rendered: false,

                rendering: false,

                failed: false,

                baseWidth: firstViewport.width,

                baseHeight: firstViewport.height
            });
        }

        pdfPagesContainer.replaceChildren(fragment);

        updatePdfToolbar(true);

        setupPdfPageObserver();

        queuePdfPage(1);
    }


    /* ==========================================
       20. RENDER INDIVIDUAL PDF PAGE
       ========================================== */

    async function renderPdfPage(pageNumber) {

        if (!pdfDocument || pdfLayoutChanging) {
            return;
        }

        const item = pdfPages.get(pageNumber);

        if (
            !item ||
            item.rendered ||
            item.rendering ||
            item.failed
        ) {
            return;
        }

        const generation = pdfRenderGeneration;

        const documentRef = pdfDocument;

        item.rendering = true;

        let task = null;
        let canvas = null;

        try {

            const page = await documentRef.getPage(
                pageNumber
            );

            if (
                generation !== pdfRenderGeneration ||
                documentRef !== pdfDocument
            ) {
                return;
            }

            const baseViewport = page.getViewport({
                scale: 1
            });

            item.baseWidth = baseViewport.width;
            item.baseHeight = baseViewport.height;

            const pageScale = getPdfPageScale(item);

            const viewport = page.getViewport({
                scale: pageScale
            });

            /*
             * Correct placeholder dimensions for
             * documents containing different page sizes.
             */

            const oldHeight = item.wrapper.offsetHeight;

            const wrapperRect =
                item.wrapper.getBoundingClientRect();

            const containerRect =
                pdfCanvasContainer.getBoundingClientRect();

            const pageIsAboveViewport =
                wrapperRect.bottom <= containerRect.top;

            item.wrapper.style.width =
                `${viewport.width}px`;

            item.wrapper.style.height =
                `${viewport.height}px`;

            if (pageIsAboveViewport) {

                pdfCanvasContainer.scrollTop +=
                    item.wrapper.offsetHeight - oldHeight;
            }

            /*
             * Limit canvas resolution to avoid excessive
             * browser memory consumption.
             */

            const deviceScale = Math.min(

                window.devicePixelRatio || 1,

                2
            );

            const pixelScale = Math.sqrt(

                PDF_MAX_CANVAS_PIXELS /

                (viewport.width * viewport.height)
            );

            const dimensionScale = Math.min(

                PDF_MAX_CANVAS_DIMENSION / viewport.width,

                PDF_MAX_CANVAS_DIMENSION / viewport.height
            );

            const outputScale = Math.min(

                deviceScale,

                pixelScale,

                dimensionScale
            );

            canvas = document.createElement('canvas');

            canvas.className = 'fp-pdf-page-canvas';

            canvas.setAttribute(

                'aria-label',

                `PDF page ${pageNumber}`
            );

            canvas.width = Math.max(

                1,

                Math.floor(viewport.width * outputScale)
            );

            canvas.height = Math.max(

                1,

                Math.floor(viewport.height * outputScale)
            );

            canvas.style.width = '100%';

            canvas.style.height = '100%';

            const context = canvas.getContext('2d', {
                alpha: false
            });

            if (!context) {

                throw new Error(
                    'Unable to initialize PDF canvas.'
                );
            }

            item.canvas = canvas;

            task = page.render({

                canvas: canvas,

                canvasContext: context,

                viewport: viewport,

                transform: [

                    outputScale,
                    0,
                    0,
                    outputScale,
                    0,
                    0
                ],

                background: '#ffffff'
            });

            pdfRenderTasks.set(pageNumber, task);

            await task.promise;

            if (
                generation !== pdfRenderGeneration ||
                documentRef !== pdfDocument
            ) {

                canvas.width = 0;
                canvas.height = 0;

                return;
            }

            item.wrapper.replaceChildren(canvas);

            item.rendered = true;

            if (pageNumber === pdfCurrentPage) {

                pdfScale = pageScale;

                updatePdfToolbar();
            }

        } catch (error) {

            if (
                generation !== pdfRenderGeneration ||
                error.name === 'RenderingCancelledException'
            ) {
                return;
            }

            console.error(

                `Failed to render PDF page ${pageNumber}:`,

                error
            );

            item.failed = true;

            item.placeholder.textContent =
                `Unable to render page ${pageNumber}`;

            item.wrapper.replaceChildren(
                item.placeholder
            );

            if (canvas) {

                canvas.width = 0;
                canvas.height = 0;
            }

            item.canvas = null;

        } finally {

            if (pdfRenderTasks.get(pageNumber) === task) {

                pdfRenderTasks.delete(pageNumber);
            }

            if (generation === pdfRenderGeneration) {

                item.rendering = false;
            }
        }
    }


    /* ==========================================
       21. PDF PAGE RENDERING QUEUE
       ========================================== */

    function queuePdfPage(pageNumber) {

        const item = pdfPages.get(pageNumber);

        if (
            !item ||
            item.rendered ||
            item.rendering ||
            item.failed
        ) {
            return;
        }

        pdfRenderQueue.add(pageNumber);

        processPdfRenderQueue();
    }


    async function processPdfRenderQueue() {

        if (pdfQueueRunning || pdfLayoutChanging) {
            return;
        }

        pdfQueueRunning = true;

        try {

            while (
                pdfRenderQueue.size > 0 &&
                pdfDocument &&
                !pdfLayoutChanging
            ) {

                const targetPage =
                    pdfNavigationTarget || pdfCurrentPage;

                const pageNumber = Array.from(
                    pdfRenderQueue
                ).sort((a, b) =>

                    Math.abs(a - targetPage) -
                    Math.abs(b - targetPage)

                )[0];

                pdfRenderQueue.delete(pageNumber);

                await renderPdfPage(pageNumber);
            }

        } finally {

            pdfQueueRunning = false;

            if (
                pdfRenderQueue.size > 0 &&
                pdfDocument &&
                !pdfLayoutChanging
            ) {

                processPdfRenderQueue();
            }
        }
    }


    /* ==========================================
       22. LAZY PDF PAGE RENDERING
       ========================================== */

    function setupPdfPageObserver() {

        if (pdfPageObserver) {

            pdfPageObserver.disconnect();
        }

        const generation = pdfRenderGeneration;

        pdfPageObserver = new IntersectionObserver(

            entries => {

                if (generation !== pdfRenderGeneration) {
                    return;
                }

                entries.forEach(entry => {

                    const pageNumber = Number(
                        entry.target.dataset.pageNumber
                    );

                    if (entry.isIntersecting) {

                        queuePdfPage(pageNumber);

                    } else {

                        if (
                            pageNumber !== pdfCurrentPage &&
                            pageNumber !== pdfNavigationTarget
                        ) {

                            pdfRenderQueue.delete(pageNumber);
                        }
                    }
                });
            },

            {

                root: pdfCanvasContainer,

                rootMargin:
                    `${PDF_PRELOAD_DISTANCE}px 0px`,

                threshold: 0
            }
        );

        pdfPages.forEach(item => {

            pdfPageObserver.observe(item.wrapper);
        });
    }


    /* ==========================================
       23. RELEASE DISTANT PDF CANVASES
       ========================================== */

    function releaseDistantPdfPages() {

        const containerRect =
            pdfCanvasContainer.getBoundingClientRect();

        pdfPages.forEach((item, pageNumber) => {

            if (
                !item.rendered ||
                item.rendering
            ) {
                return;
            }

            const distance = Math.abs(

                pageNumber - pdfCurrentPage
            );

            if (distance <= PDF_RENDER_BUFFER) {
                return;
            }

            const rect =
                item.wrapper.getBoundingClientRect();

            if (

                rect.bottom >=
                    containerRect.top - PDF_PRELOAD_DISTANCE &&

                rect.top <=
                    containerRect.bottom + PDF_PRELOAD_DISTANCE
            ) {
                return;
            }

            if (item.canvas) {

                item.canvas.width = 0;
                item.canvas.height = 0;

                item.canvas.remove();
            }

            item.canvas = null;

            item.rendered = false;

            item.placeholder.textContent =
                `Page ${pageNumber}`;

            item.wrapper.replaceChildren(
                item.placeholder
            );
        });
    }


    /* ==========================================
       24. DETECT CURRENT PDF PAGE ON SCROLL
       ========================================== */

    function updateCurrentPdfPage() {

        if (
            !pdfDocument ||
            pdfViewer.hidden ||
            pdfLayoutChanging
        ) {
            return;
        }

        const containerRect =
            pdfCanvasContainer.getBoundingClientRect();

        let mostVisiblePage = pdfCurrentPage;

        let largestVisibleHeight = 0;

        pdfPages.forEach((item, pageNumber) => {

            const rect =
                item.wrapper.getBoundingClientRect();

            const visibleTop = Math.max(

                rect.top,

                containerRect.top
            );

            const visibleBottom = Math.min(

                rect.bottom,

                containerRect.bottom
            );

            const visibleHeight = Math.max(

                0,

                visibleBottom - visibleTop
            );

            if (visibleHeight > largestVisibleHeight) {

                largestVisibleHeight = visibleHeight;

                mostVisiblePage = pageNumber;
            }
        });

        const maxScrollTop =

            pdfCanvasContainer.scrollHeight -

            pdfCanvasContainer.clientHeight;

        /*
         * Handle the first and last pages at the
         * beginning and end of the scroll container.
         */

        if (maxScrollTop > 2) {

            if (pdfCanvasContainer.scrollTop <= 2) {

                mostVisiblePage = 1;
            }

            if (

                pdfCanvasContainer.scrollTop >=

                maxScrollTop - 2
            ) {

                mostVisiblePage = pdfPageCount;
            }
        }

        /*
         * During toolbar navigation, preserve the
         * requested page until scrolling has settled.
         */

        if (pdfNavigationTarget !== null) {

            mostVisiblePage = pdfNavigationTarget;
        }

        pdfCurrentPage = mostVisiblePage;

        const item = pdfPages.get(pdfCurrentPage);

        if (pdfFitMode && item) {

            pdfScale = getPdfPageScale(item);
        }

        updatePdfToolbar();

        queuePdfPage(pdfCurrentPage);

        releaseDistantPdfPages();
    }


    pdfCanvasContainer.addEventListener(

        'scroll',

        () => {

            if (pdfScrollFrame !== null) {
                return;
            }

            pdfScrollFrame = requestAnimationFrame(() => {

                pdfScrollFrame = null;

                updateCurrentPdfPage();
            });
        },

        { passive: true }
    );


    /*
     * Manual scrolling cancels programmatic
     * page-navigation tracking.
     */

    pdfCanvasContainer.addEventListener(

        'wheel',

        clearPdfNavigationTarget,

        { passive: true }
    );


    pdfCanvasContainer.addEventListener(

        'touchstart',

        clearPdfNavigationTarget,

        { passive: true }
    );


    pdfCanvasContainer.addEventListener(

        'pointerdown',

        clearPdfNavigationTarget,

        { passive: true }
    );


    /* ==========================================
       25. LOAD PDF DOCUMENT
       ========================================== */

    async function renderPdf(file) {

        const url = getSafeUrl(file.url);

        if (!url) {

            showError();

            return;
        }

        const generation = previewGeneration;

        showLoading();

        try {

            await pdfCleanupPromise;

            if (generation !== previewGeneration) {
                return;
            }

            const pdfjs = await loadPdfJs();

            if (generation !== previewGeneration) {
                return;
            }

            const options = {

                url: url,

                isEvalSupported: false,

                enableXfa: false,

                withCredentials:

                    new URL(url).origin ===
                    window.location.origin,

                cMapPacked: true
            };

            /*
             * Load all PDF.js resources locally.
             */

            const resources = {

                cMapUrl: pdfjsPaths.cmaps,

                standardFontDataUrl: pdfjsPaths.fonts,

                wasmUrl: pdfjsPaths.wasm,

                iccUrl: pdfjsPaths.iccs
            };

            Object.entries(resources).forEach(

                ([key, value]) => {

                    const resourceUrl =
                        getLocalResourceUrl(value);

                    if (resourceUrl) {

                        options[key] = resourceUrl;
                    }
                }
            );

            const loadingTask = pdfjs.getDocument(options);

            pdfLoadingTask = loadingTask;

            let passwordRequired = false;

            loadingTask.onPassword = () => {

                if (generation !== previewGeneration) {
                    return;
                }

                passwordRequired = true;

                showError(
                    'This PDF requires a document password.'
                );

                cleanupPdf();
            };

            const documentRef = await loadingTask.promise;

            if (
                generation !== previewGeneration ||
                passwordRequired
            ) {
                return;
            }

            pdfDocument = documentRef;

            pdfPageCount = documentRef.numPages;

            pdfCurrentPage = 1;

            pdfScale = 1;

            pdfFitMode = true;

            pdfViewer.hidden = false;

            pdfCanvasContainer.scrollTop = 0;

            pdfCanvasContainer.scrollLeft = 0;

            await createPdfPages();

            if (generation !== previewGeneration) {
                return;
            }

            hideLoading();

            updatePdfToolbar(true);

        } catch (error) {

            if (generation !== previewGeneration) {
                return;
            }

            if (

                !errorEl.hidden &&

                errorMessageEl.textContent !==
                    defaultErrorMessage
            ) {
                return;
            }

            console.error('PDF loading failed:', error);

            if (error.name === 'PasswordException') {

                showError(
                    'This PDF requires a document password.'
                );

            } else if (
                error.name === 'InvalidPDFException'
            ) {

                showError(
                    'This PDF is invalid or corrupted.'
                );

            } else if (
                error.name === 'MissingPDFException'
            ) {

                showError(
                    'The PDF file could not be found.'
                );

            } else {

                showError();
            }

            cleanupPdf();
        }
    }


    /* ==========================================
       26. SCROLL TO A SPECIFIC PDF PAGE
       ========================================== */

    function scrollToPdfPage(

        pageNumber,

        behavior = 'smooth'
    ) {

        if (!pdfDocument || pdfLayoutChanging) {
            return;
        }

        pageNumber = Math.max(

            1,

            Math.min(pageNumber, pdfPageCount)
        );

        const item = pdfPages.get(pageNumber);

        if (!item) {
            return;
        }

        clearPdfNavigationTarget();

        const containerRect =
            pdfCanvasContainer.getBoundingClientRect();

        const pageRect =
            item.wrapper.getBoundingClientRect();

        const scrollPosition =

            pdfCanvasContainer.scrollTop +

            pageRect.top -

            containerRect.top -

            pdfCanvasContainer.clientTop;

        pdfCurrentPage = pageNumber;

        pdfNavigationTarget = pageNumber;

        if (pdfFitMode) {

            pdfScale = getPdfPageScale(item);
        }

        updatePdfToolbar(true);

        queuePdfPage(pageNumber);

        if (
            window.matchMedia(
                '(prefers-reduced-motion: reduce)'
            ).matches
        ) {

            behavior = 'auto';
        }

        pdfCanvasContainer.scrollTo({

            top: Math.max(0, scrollPosition),

            behavior: behavior
        });

        /*
         * Prevent the page indicator from jumping
         * through intermediate pages during navigation.
         */

        pdfNavigationTimer = setTimeout(() => {

            pdfNavigationTarget = null;

            pdfNavigationTimer = null;

        }, behavior === 'smooth' ? 900 : 100);
    }


    /* ==========================================
       27. PDF PAGE NAVIGATION
       ========================================== */

    function previousPdfPage() {

        if (
            !pdfDocument ||
            pdfLayoutChanging ||
            pdfCurrentPage <= 1
        ) {
            return;
        }

        scrollToPdfPage(pdfCurrentPage - 1);
    }


    function nextPdfPage() {

        if (
            !pdfDocument ||
            pdfLayoutChanging ||
            pdfCurrentPage >= pdfPageCount
        ) {
            return;
        }

        scrollToPdfPage(pdfCurrentPage + 1);
    }


    function goToPdfPage() {

        if (!pdfDocument || pdfLayoutChanging) {
            return;
        }

        let pageNumber = parseInt(

            pdfPageInput.value,

            10
        );

        if (!Number.isFinite(pageNumber)) {

            pageNumber = pdfCurrentPage;
        }

        pageNumber = Math.max(

            1,

            Math.min(pageNumber, pdfPageCount)
        );

        pdfPageInput.value = pageNumber;

        scrollToPdfPage(pageNumber, 'auto');
    }


    pdfPrevPageBtn.addEventListener(

        'click',

        previousPdfPage
    );


    pdfNextPageBtn.addEventListener(

        'click',

        nextPdfPage
    );


    pdfPageInput.addEventListener(

        'change',

        goToPdfPage
    );


    pdfPageInput.addEventListener('keydown', event => {

        if (event.key === 'Enter') {

            event.preventDefault();

            goToPdfPage();

            pdfPageInput.blur();
        }
    });


    pdfPageInput.addEventListener('blur', () => {

        pdfPageInput.value = pdfCurrentPage;
    });


    /* ==========================================
       28. RESIZE AND RERENDER PDF PAGES
       ========================================== */

    async function refreshPdfPages() {

        if (!pdfDocument || pdfLayoutChanging) {
            return;
        }

        pdfLayoutChanging = true;

        const generation = ++pdfRenderGeneration;

        const documentRef = pdfDocument;

        const savedPage = pdfCurrentPage;

        clearPdfNavigationTarget();

        updatePdfToolbar();

        try {

            if (pdfPageObserver) {

                pdfPageObserver.disconnect();
            }

            pdfRenderQueue.clear();

            const oldTasks = Array.from(
                pdfRenderTasks.values()
            );

            oldTasks.forEach(task => {

                task.cancel();
            });

            await Promise.allSettled(

                oldTasks.map(task => task.promise)
            );

            if (
                generation !== pdfRenderGeneration ||
                documentRef !== pdfDocument
            ) {
                return;
            }

            pdfRenderTasks.clear();

            pdfPages.forEach((item, pageNumber) => {

                if (item.canvas) {

                    item.canvas.width = 0;
                    item.canvas.height = 0;

                    item.canvas.remove();
                }

                item.canvas = null;

                item.rendered = false;
                item.rendering = false;
                item.failed = false;

                const pageScale = getPdfPageScale(item);

                item.wrapper.style.width =

                    `${item.baseWidth * pageScale}px`;

                item.wrapper.style.height =

                    `${item.baseHeight * pageScale}px`;

                item.placeholder.textContent =

                    `Page ${pageNumber}`;

                item.wrapper.replaceChildren(

                    item.placeholder
                );
            });

            const currentItem = pdfPages.get(savedPage);

            if (pdfFitMode && currentItem) {

                pdfScale = getPdfPageScale(currentItem);
            }

        } catch (error) {

            console.error('PDF layout refresh failed:', error);

        } finally {

            if (
                generation === pdfRenderGeneration &&
                documentRef === pdfDocument
            ) {

                pdfLayoutChanging = false;

                updatePdfToolbar(true);

                scrollToPdfPage(savedPage, 'auto');

                setupPdfPageObserver();

                queuePdfPage(savedPage);

                processPdfRenderQueue();
            }
        }
    }


    /* ==========================================
       29. PDF ZOOM CONTROLS
       ========================================== */

    function changePdfZoom(amount) {

        if (!pdfDocument || pdfLayoutChanging) {
            return;
        }

        pdfFitMode = false;

        pdfScale = Math.max(

            PDF_MIN_SCALE,

            Math.min(

                PDF_MAX_SCALE,

                pdfScale + amount
            )
        );

        refreshPdfPages();
    }


    pdfZoomInBtn.addEventListener('click', () => {

        changePdfZoom(PDF_ZOOM_STEP);
    });


    pdfZoomOutBtn.addEventListener('click', () => {

        changePdfZoom(-PDF_ZOOM_STEP);
    });


    pdfFitWidthBtn.addEventListener('click', () => {

        if (!pdfDocument || pdfLayoutChanging) {
            return;
        }

        pdfFitMode = true;

        pdfCanvasContainer.scrollLeft = 0;

        refreshPdfPages();
    });


    /* ==========================================
       30. RESPONSIVE PDF RESIZING
       ========================================== */

    window.addEventListener('resize', () => {

        clearTimeout(resizeTimer);

        resizeTimer = setTimeout(() => {

            if (

                modalIsOpen &&

                pdfDocument &&

                pdfFitMode
            ) {

                refreshPdfPages();
            }

        }, 200);
    });


    /* ==========================================
       31. DISPLAY SELECTED FILE
       ========================================== */

    function displayFile(index) {

        if (
            index < 0 ||
            index >= previewFiles.length
        ) {
            return;
        }

        currentIndex = index;

        const file = previewFiles[currentIndex];

        resetPreview();

        titleEl.textContent = file.title;

        titleEl.title = file.title;

        const fileTypes = {

            image: 'IMAGE',

            pdf: 'PDF',

            text: 'TXT'
        };

        typeEl.textContent =

            fileTypes[file.type] || 'FILE';

        modal.dataset.previewType = file.type;

        const downloadUrl = getSafeUrl(

            file.downloadUrl
        );

        if (downloadUrl) {

            downloadBtn.href = downloadUrl;

            downloadBtn.hidden = false;

        } else {

            downloadBtn.removeAttribute('href');

            downloadBtn.hidden = true;
        }

        updateNavigation();

        switch (file.type) {

            case 'image':

                renderImage(file);

                break;


            case 'pdf':

                renderPdf(file);

                break;


            case 'text':

                renderText(file);

                break;


            default:

                unsupportedEl.hidden = false;

                break;
        }
    }


    /* ==========================================
       32. OPEN MODAL
       ========================================== */

    function openModal(index) {

        if (!modalIsOpen) {

            previousFocusedElement =

                document.activeElement;

            previousBodyOverflow =

                document.body.style.overflow;

            document.body.style.overflow = 'hidden';

            modal.classList.add('show');

            modal.setAttribute(

                'aria-hidden',

                'false'
            );

            modalIsOpen = true;
        }

        displayFile(index);

        closeBtn.focus();
    }


    /* ==========================================
       33. CLOSE MODAL
       ========================================== */

    function closeModal() {

        if (!modalIsOpen) {
            return;
        }

        previewSession++;
        pageRequest?.abort();
        pageRequest = null;
        pageStatus.hidden = true;
        clearTimeout(resizeTimer);

        resetPreview();

        modal.classList.remove('show');

        document.body.style.overflow =

            previousBodyOverflow;

        modalIsOpen = false;

        currentIndex = -1;

        delete modal.dataset.previewType;

        if (previousFocusedElement) {

            previousFocusedElement.focus();

            previousFocusedElement = null;
        }

        modal.setAttribute(

            'aria-hidden',

            'true'
        );
    }


    /* ==========================================
       34. PREVIOUS AND NEXT FILE
       ========================================== */

    async function loadPreviewPage(direction) {
        if (pageRequest || !previewPage) return;
        const value = direction > 0 ? previewPage.nextUrl : previewPage.previousUrl;
        const url = getLocalResourceUrl(value);
        if (!url) return;

        const controller = new AbortController();
        const session = previewSession;
        pageRequest = controller;
        pageStatus.textContent = modal.dataset.pageLoading;
        pageStatus.hidden = false;
        updateNavigation();
        try {
            const response = await fetch(url, {
                credentials: 'same-origin',
                headers: { 'X-Requested-With': 'XMLHttpRequest' },
                signal: controller.signal
            });
            if (!response.ok) throw new Error('Preview page request failed');
            const page = await response.json();
            if (!modalIsOpen || session !== previewSession) return;
            if (!Array.isArray(page.files) || !page.files.length) {
                throw new Error('No files returned for preview page');
            }
            // Replace the current batch instead of accumulating every page.
            previewFiles = page.files;
            previewPage = page;
            pageRequest = null;
            pageStatus.hidden = true;
            displayFile(direction > 0 ? 0 : previewFiles.length - 1);
        } catch (error) {
            if (session !== previewSession || controller.signal.aborted) return;
            pageStatus.textContent = modal.dataset.pageError;
            pageStatus.hidden = false;
        } finally {
            if (pageRequest === controller) pageRequest = null;
            if (modalIsOpen && session === previewSession) updateNavigation();
        }
    }

    function previousFile() {
        if (pageRequest) return;
        if (currentIndex > 0) {
            displayFile(currentIndex - 1);
            if (prevBtn.disabled) closeBtn.focus();
        } else {
            return loadPreviewPage(-1);
        }
    }

    function nextFile() {
        if (pageRequest) return;
        if (currentIndex < previewFiles.length - 1) {
            displayFile(currentIndex + 1);
            if (nextBtn.disabled) closeBtn.focus();
        } else {
            return loadPreviewPage(1);
        }
    }


    /* ==========================================
       35. PREVIEW TRIGGERS
       ========================================== */

    // Rebuild the list at click time so searches, pagination, and deleted
    // rows cannot leave stale files or event handlers in the viewer.
    document.addEventListener('click', event => {
        const button = event.target.closest('.open-file-preview');
        if (!button) return;

        const buttons = Array.from(document.querySelectorAll('.open-file-preview'));
        const index = buttons.indexOf(button);
        if (index < 0) return;

        event.preventDefault();
        previewSession++;
        pageRequest?.abort();
        pageRequest = null;
        pageStatus.hidden = true;
        const container = button.closest('[data-preview-page]');
        previewPage = container ? {
            startIndex: Number(container.dataset.startIndex),
            total: Number(container.dataset.total),
            previousUrl: container.dataset.previousUrl || null,
            nextUrl: container.dataset.nextUrl || null
        } : null;
        previewFiles = collectPreviewFiles(buttons);
        openModal(index);
    });

    document.addEventListener('file-preview:close', closeModal);

    prevBtn.addEventListener(

        'click',

        previousFile
    );


    nextBtn.addEventListener(

        'click',

        nextFile
    );


    closeBtn.addEventListener(

        'click',

        closeModal
    );


    /* ==========================================
       36. CLOSE ON BACKGROUND CLICK
       ========================================== */

    modal.addEventListener('click', event => {

        if (event.target === modal) {

            closeModal();
        }
    });


    /* ==========================================
       37. COPY TXT PREVIEW
       ========================================== */

    copyTextBtn.addEventListener('click', async () => {

        const generation = previewGeneration;

        const text = textEl.textContent || '';

        const copied = await copyToClipboard(text);

        if (
            !copied ||
            generation !== previewGeneration
        ) {
            return;
        }

        clearTimeout(copyTextTimer);

        copyTextLabel.textContent =

            copyTextBtn.dataset.copiedLabel || 'Copied!';

        copyTextTimer = setTimeout(() => {

            copyTextLabel.textContent =

                copyTextBtn.dataset.copyLabel || 'Copy';

        }, 1500);
    });


    /* ==========================================
       38. KEYBOARD NAVIGATION
       ========================================== */

    document.addEventListener('keydown', event => {

        if (!modalIsOpen) {
            return;
        }

        if (event.key === 'Escape') {

            event.preventDefault();

            closeModal();

            return;
        }

        const target = event.target;

        const isEditable =

            target instanceof HTMLElement &&

            (

                target.matches('input, textarea, select') ||

                target.isContentEditable
            );


        /*
         * Keep keyboard focus inside the modal.
         */

        if (event.key === 'Tab') {

            const focusable = Array.from(

                modal.querySelectorAll(

                    'button, a[href], input, [tabindex="0"]'
                )

            ).filter(element =>

                !element.hidden &&

                !element.disabled &&

                element.getClientRects().length > 0
            );

            if (!focusable.length) {
                return;
            }

            const first = focusable[0];

            const last = focusable[focusable.length - 1];

            if (

                event.shiftKey &&

                document.activeElement === first
            ) {

                event.preventDefault();

                last.focus();

            } else if (

                !event.shiftKey &&

                document.activeElement === last
            ) {

                event.preventDefault();

                first.focus();
            }

            return;
        }

        if (isEditable || target === textEl) {
            return;
        }

        const insidePdfCanvas =

            target instanceof Node &&

            pdfCanvasContainer.contains(target);

        switch (event.key) {

            /*
             * Left and right arrows switch files.
             */

            case 'ArrowLeft':

                if (insidePdfCanvas) {
                    return;
                }

                event.preventDefault();

                previousFile();

                break;


            case 'ArrowRight':

                if (insidePdfCanvas) {
                    return;
                }

                event.preventDefault();

                nextFile();

                break;


            /*
             * Up and down arrows navigate PDF pages.
             * When the scroll container has focus,
             * allow normal vertical scrolling.
             */

            case 'ArrowUp':

                if (pdfDocument) {

                    if (insidePdfCanvas) {

                        clearPdfNavigationTarget();

                        return;
                    }

                    event.preventDefault();

                    previousPdfPage();
                }

                break;


            case 'ArrowDown':

                if (pdfDocument) {

                    if (insidePdfCanvas) {

                        clearPdfNavigationTarget();

                        return;
                    }

                    event.preventDefault();

                    nextPdfPage();
                }

                break;


            case 'PageUp':

                if (pdfDocument) {

                    event.preventDefault();

                    previousPdfPage();
                }

                break;


            case 'PageDown':

                if (pdfDocument) {

                    event.preventDefault();

                    nextPdfPage();
                }

                break;


            case 'Home':

                if (pdfDocument) {

                    event.preventDefault();

                    scrollToPdfPage(1, 'auto');
                }

                break;


            case 'End':

                if (pdfDocument) {

                    event.preventDefault();

                    scrollToPdfPage(pdfPageCount, 'auto');
                }

                break;
        }
    });


    /* ==========================================
       39. MOBILE IMAGE SWIPE NAVIGATION
       ========================================== */

    let touchStartX = 0;
    let touchStartY = 0;

    let swipeActive = false;


    imageEl.addEventListener('touchstart', event => {

        swipeActive = event.touches.length === 1 && !imageZoom?.isZoomed();

        if (!swipeActive) {
            return;
        }

        touchStartX = event.touches[0].clientX;

        touchStartY = event.touches[0].clientY;

    }, { passive: true });


    imageEl.addEventListener('touchcancel', () => {

        swipeActive = false;

    }, { passive: true });


    imageEl.addEventListener('touchend', event => {

        if (
            !modalIsOpen ||
            !swipeActive ||
            !event.changedTouches.length
        ) {
            return;
        }

        swipeActive = false;

        const touchEndX =

            event.changedTouches[0].clientX;

        const touchEndY =

            event.changedTouches[0].clientY;

        const differenceX =

            touchStartX - touchEndX;

        const differenceY =

            touchStartY - touchEndY;

        if (

            Math.abs(differenceX) < 70 ||

            Math.abs(differenceX) <
                Math.abs(differenceY) * 1.5
        ) {
            return;
        }

        if (differenceX > 0) {

            nextFile();

        } else {

            previousFile();
        }

    }, { passive: true });

});
