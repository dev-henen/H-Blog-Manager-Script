/*
 * Default theme: full-screen photo viewer for galleries marked data-lightbox.
 * Click a photo to open; arrow keys or swipe to move; Escape or the close button to leave.
 * One delegated listener, so it keeps working when pages are re-rendered (App-style mode).
 */
(function () {
    if (window.penrookLightbox) return;
    window.penrookLightbox = true;

    var ICONS = {
        close: '<path d="M6 6l12 12M18 6 6 18"/>',
        prev: '<path d="m14.5 6-6 6 6 6"/>',
        next: '<path d="m9.5 6 6 6-6 6"/>'
    };
    function svg(name) {
        return '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
    }

    var box = null, img = null, counter = null, links = [], index = 0, lastFocus = null, startX = null;

    function build() {
        box = document.createElement('div');
        box.className = 'lightbox';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-label', 'Photo viewer');
        box.innerHTML = '<img alt="">' +
            '<button type="button" class="lb-close" aria-label="Close">' + svg('close') + '</button>' +
            '<button type="button" class="lb-prev" aria-label="Previous photo">' + svg('prev') + '</button>' +
            '<button type="button" class="lb-next" aria-label="Next photo">' + svg('next') + '</button>' +
            '<span class="lb-count" aria-live="polite"></span>';
        img = box.querySelector('img');
        counter = box.querySelector('.lb-count');
        box.addEventListener('click', function (e) {
            var t = e.target.closest('button');
            if (t && t.classList.contains('lb-close')) close();
            else if (t && t.classList.contains('lb-prev')) show(index - 1);
            else if (t && t.classList.contains('lb-next')) show(index + 1);
            else if (e.target === box) close();
        });
        box.addEventListener('touchstart', function (e) { startX = e.touches[0].clientX; }, { passive: true });
        box.addEventListener('touchend', function (e) {
            if (startX === null) return;
            var dx = e.changedTouches[0].clientX - startX;
            startX = null;
            if (Math.abs(dx) > 40) show(index + (dx < 0 ? 1 : -1));
        });
        document.body.appendChild(box);
    }

    function show(i) {
        index = (i + links.length) % links.length;
        img.src = links[index].getAttribute('href');
        img.alt = links[index].querySelector('img') ? links[index].querySelector('img').alt : '';
        counter.textContent = (index + 1) + ' / ' + links.length;
        box.classList.toggle('single', links.length < 2);
    }

    function open(gallery, link) {
        if (!box || !box.isConnected) build();
        links = Array.prototype.slice.call(gallery.querySelectorAll('a[href]'));
        lastFocus = document.activeElement;
        show(links.indexOf(link));
        box.hidden = false;
        document.documentElement.classList.add('lightbox-open');
        box.querySelector('.lb-close').focus();
    }

    function close() {
        if (!box) return;
        box.hidden = true;
        img.removeAttribute('src');
        document.documentElement.classList.remove('lightbox-open');
        if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    document.addEventListener('click', function (e) {
        var link = e.target.closest('[data-lightbox] a[href]');
        if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        open(link.closest('[data-lightbox]'), link);
    });
    document.addEventListener('keydown', function (e) {
        if (!box || box.hidden) return;
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowLeft') show(index - 1);
        else if (e.key === 'ArrowRight') show(index + 1);
    });
    // App-style rendering replaces the page body: start closed on every page.
    document.addEventListener('penrook:load', function () { if (box && !box.isConnected) box = null; });
})();
