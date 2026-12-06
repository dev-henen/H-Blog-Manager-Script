"use strict";
/*
 * Infinite scroll for the feed page.
 * Container: #view-more-posts-root   Spinner (optional): #is-loading-more-posts
 * Fetches /view-more-posts?offset=N, which returns rendered post cards
 * (HTTP 204 when there are no more).
 */
(function () {
    var _a;
    var found = document.getElementById('view-more-posts-root');
    if (!found) {
        return;
    }
    const root = found;
    var spinner = document.getElementById('is-loading-more-posts');
    var offset = parseInt(root.getAttribute('data-offset') || '', 10);
    if (isNaN(offset)) {
        offset = root.children.length;
    }
    var busy = false;
    var done = false;
    function load() {
        if (busy || done) {
            return;
        }
        busy = true;
        if (spinner)
            spinner.style.display = 'block';
        fetch('/view-more-posts?offset=' + offset, { headers: { 'X-Requested-With': 'fetch' } })
            .then(function (res) {
            if (res.status === 204) {
                done = true;
                return '';
            }
            return res.ok ? res.text() : '';
        })
            .then(function (html) {
            if (!html) {
                done = true;
                return;
            }
            var tmp = document.createElement('div');
            tmp.innerHTML = html;
            var added = tmp.children.length;
            while (tmp.firstChild) {
                root.appendChild(tmp.firstChild);
            }
            offset += added;
            if (added === 0)
                done = true;
        })
            .catch(function () { done = true; })
            .finally(function () {
            busy = false;
            if (spinner)
                spinner.style.display = 'none';
        });
    }
    // Keep the old global name working for themes that call it directly.
    window.loadMorePosts = function () { load(); };
    if (typeof IntersectionObserver === 'function') {
        var sentinel = document.createElement('div');
        sentinel.setAttribute('aria-hidden', 'true');
        (_a = root.parentNode) === null || _a === void 0 ? void 0 : _a.insertBefore(sentinel, root.nextSibling);
        new IntersectionObserver(function (entries) {
            if (entries[0].isIntersecting)
                load();
        }, { rootMargin: '600px' }).observe(sentinel);
    }
    else {
        window.addEventListener('scroll', function () {
            if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 600)
                load();
        }, { passive: true });
    }
})();
