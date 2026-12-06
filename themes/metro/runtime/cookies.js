"use strict";
/* Cookie notice: shown until the visitor dismisses it (themes call cookiesNotification(true)). */
(function () {
    var KEY = 'cookies-set';
    function banner() {
        return document.getElementById('cookies');
    }
    window.cookiesNotification = function (dismiss) {
        var el = banner();
        try {
            if (dismiss === true) {
                localStorage.setItem(KEY, '1');
            }
            if (el) {
                el.style.display = localStorage.getItem(KEY) ? 'none' : 'block';
            }
        }
        catch (e) {
            if (el && dismiss === true) {
                el.style.display = 'none';
            }
        }
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { window.cookiesNotification(); });
    }
    else {
        window.cookiesNotification();
    }
    // Client rendering mode: the banner is part of each newly rendered page.
    document.addEventListener('penrook:load', function () { window.cookiesNotification(); });
})();
