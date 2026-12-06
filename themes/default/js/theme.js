/* Default theme: mobile menu, share and copy-link buttons. No dependencies. */
(function () {
    var toggle = document.querySelector('[data-menu-toggle]');
    var nav = document.getElementById('site-nav');
    if (toggle && nav) {
        toggle.addEventListener('click', function () {
            var open = nav.classList.toggle('open');
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    function toast(text) {
        var el = document.createElement('div');
        el.className = 'toast';
        el.setAttribute('role', 'status');
        el.textContent = text;
        document.body.appendChild(el);
        setTimeout(function () { el.remove(); }, 1800);
    }

    document.addEventListener('click', function (e) {
        var share = e.target.closest('[data-share]');
        if (share) {
            var data = { title: share.getAttribute('data-title'), url: share.getAttribute('data-url') };
            if (navigator.share) {
                navigator.share(data).catch(function () {});
            } else if (navigator.clipboard) {
                navigator.clipboard.writeText(data.url).then(function () { toast('Link copied'); });
            }
            return;
        }
        var copy = e.target.closest('[data-copy]');
        if (copy && navigator.clipboard) {
            navigator.clipboard.writeText(copy.getAttribute('data-copy')).then(function () { toast('Link copied'); });
        }
    });

    // The cookie notice starts hidden (no flash for returning visitors); cookies.js reveals it.
    var cookies = document.getElementById('cookies');
    if (cookies) {
        try {
            if (!localStorage.getItem('cookies-set')) cookies.hidden = false;
        } catch (err) {}
    }
})();
