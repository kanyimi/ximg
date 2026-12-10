/* Image-only controls shared by section and dashboard file previews. */
window.createFilePreviewImageZoom = function (image, viewport, toolbar) {
    const zoomIn = document.getElementById('imageZoomIn');
    const zoomOut = document.getElementById('imageZoomOut');
    const resetButton = document.getElementById('imageZoomReset');
    const level = document.getElementById('imageZoomLevel');
    let scale = 1;
    let offsetX = 0;
    let offsetY = 0;
    let drag = null;
    let suppressClick = false;

    function draw() {
        const width = viewport.clientWidth;
        const height = viewport.clientHeight;
        const fit = Math.min(width / image.naturalWidth, height / image.naturalHeight);
        const limitX = Math.max(0, (image.naturalWidth * fit * scale - width) / 2) || 0;
        const limitY = Math.max(0, (image.naturalHeight * fit * scale - height) / 2) || 0;
        offsetX = Math.max(-limitX, Math.min(limitX, offsetX));
        offsetY = Math.max(-limitY, Math.min(limitY, offsetY));
        image.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
        image.classList.toggle('is-zoomed', scale > 1);
        image.setAttribute('aria-pressed', String(scale > 1));
        level.textContent = `${Math.round(scale * 100)}%`;
        zoomOut.disabled = scale <= 1;
        zoomIn.disabled = scale >= 8;
    }

    function setScale(value, clientX, clientY) {
        if (toolbar.hidden) return;
        const next = Math.max(1, Math.min(8, value));
        if (clientX !== undefined) {
            const rect = viewport.getBoundingClientRect();
            const anchorX = clientX - rect.left - rect.width / 2;
            const anchorY = clientY - rect.top - rect.height / 2;
            offsetX = anchorX - (anchorX - offsetX) * next / scale;
            offsetY = anchorY - (anchorY - offsetY) * next / scale;
        }
        scale = next;
        if (scale === 1) offsetX = offsetY = 0;
        draw();
    }

    function endDrag() {
        const pointer = drag?.id;
        drag = null;
        if (pointer !== undefined && image.hasPointerCapture?.(pointer)) image.releasePointerCapture(pointer);
        image.classList.remove('is-dragging');
    }

    function reset() {
        endDrag();
        scale = 1;
        offsetX = offsetY = 0;
        suppressClick = false;
        toolbar.hidden = true;
        image.removeAttribute('tabindex');
        draw();
    }

    image.addEventListener('click', event => {
        if (suppressClick) {
            suppressClick = false;
            return;
        }
        setScale(scale > 1 ? 1 : 2, event.clientX, event.clientY);
    });
    image.addEventListener('pointerdown', event => {
        if (scale <= 1 || toolbar.hidden || event.button !== 0 || !event.isPrimary) return;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, offsetX, offsetY };
        suppressClick = false;
        image.setPointerCapture(event.pointerId);
        image.classList.add('is-dragging');
    });
    image.addEventListener('pointermove', event => {
        if (!drag || event.pointerId !== drag.id) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (Math.hypot(dx, dy) > 4) suppressClick = true;
        offsetX = drag.offsetX + dx;
        offsetY = drag.offsetY + dy;
        draw();
    });
    image.addEventListener('pointerup', endDrag);
    image.addEventListener('pointercancel', () => { suppressClick = true; endDrag(); });
    image.addEventListener('lostpointercapture', endDrag);
    image.addEventListener('dragstart', event => event.preventDefault());
    viewport.addEventListener('wheel', event => {
        if (scale <= 1 || toolbar.hidden || event.ctrlKey) return;
        event.preventDefault();
        setScale(scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2), event.clientX, event.clientY);
    }, { passive: false });
    image.addEventListener('keydown', event => {
        const actions = {
            '+': () => setScale(scale * 1.5),
            '=': () => setScale(scale * 1.5),
            '-': () => setScale(scale / 1.5),
            '0': () => setScale(1),
            Enter: () => setScale(scale > 1 ? 1 : 2),
            ' ': () => setScale(scale > 1 ? 1 : 2),
        };
        if (actions[event.key]) { event.preventDefault(); actions[event.key](); }
    });
    zoomIn.addEventListener('click', () => setScale(scale * 1.5));
    zoomOut.addEventListener('click', () => setScale(scale / 1.5));
    resetButton.addEventListener('click', () => setScale(1));
    window.addEventListener('resize', draw);
    return {
        reset,
        isZoomed: () => scale > 1,
        ready() {
            toolbar.hidden = false;
            image.setAttribute('tabindex', '0');
            draw();
        },
    };
};
