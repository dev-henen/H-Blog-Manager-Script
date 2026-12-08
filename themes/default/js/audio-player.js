/*
 * Default theme: plays an album's tracks one after another.
 * Markup: <div data-tracklist> with buttons <button data-track="url" data-title="…">, and one
 * <audio data-player controls> inside it. One delegated listener (works in App-style mode).
 */
(function () {
    if (window.penrookAudio) return;
    window.penrookAudio = true;

    function buttons(list) { return Array.prototype.slice.call(list.querySelectorAll('[data-track]')); }

    function play(list, button) {
        var audio = list.querySelector('audio[data-player]');
        if (!audio) return;
        var now = list.querySelector('[data-now]');
        if (audio.getAttribute('data-current') === button.getAttribute('data-track') && !audio.ended) {
            if (audio.paused) audio.play(); else audio.pause();
            return;
        }
        audio.src = button.getAttribute('data-track');
        audio.setAttribute('data-current', button.getAttribute('data-track'));
        audio.play().catch(function () {});
        if (now) now.textContent = button.getAttribute('data-title') || '';
        buttons(list).forEach(function (b) { b.closest('tr, li').classList.toggle('playing', b === button); });
    }

    document.addEventListener('click', function (e) {
        var all = e.target.closest('[data-play-all]');
        if (all) {
            var scope = all.closest('article') || document;
            var list = scope.querySelector('[data-tracklist]');
            var first = list && list.querySelector('[data-track]');
            if (first) play(list, first);
            return;
        }
        var button = e.target.closest('[data-tracklist] [data-track]');
        if (!button) return;
        e.preventDefault();
        play(button.closest('[data-tracklist]'), button);
    });

    // Next track when one ends ("ended" does not bubble: listen in the capture phase).
    document.addEventListener('ended', function (e) {
        var audio = e.target;
        if (!audio.matches || !audio.matches('audio[data-player]')) return;
        var list = audio.closest('[data-tracklist]');
        var all = buttons(list);
        var i = all.findIndex(function (b) { return b.getAttribute('data-track') === audio.getAttribute('data-current'); });
        if (i >= 0 && i + 1 < all.length) play(list, all[i + 1]);
    }, true);
})();
