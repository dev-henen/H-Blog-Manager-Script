"use strict";
/*
 * Video player for posts created with H-Blog-Manager 1.x (div.video blocks
 * with custom controls). Works for any number of videos on a page.
 * New posts use plain <video controls>, which needs no script.
 */
(function () {
    function fmt(t) {
        if (!isFinite(t))
            return '00:00:00';
        var h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t % 60);
        return [h, m, s].map(function (n) { return n < 10 ? '0' + n : '' + n; }).join(':');
    }
    function q(box, id) {
        return box.querySelector('#' + id);
    }
    function containerFromEvent() {
        var ev = window.event;
        var el = ev && ev.target instanceof Element ? ev.target : null;
        return el ? el.closest('.video') : document.querySelector('.video');
    }
    // SVG icons (no icon fonts). Old 1.x posts contain Font Awesome <i> tags: swapIcons() replaces them.
    var PATHS = {
        play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
        pause: '<path d="M8 5.5v13M16 5.5v13"/>',
        'play-circle': '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z" fill="currentColor"/>',
        'pause-circle': '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
        'volume-up': '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
        'volume-off': '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="m16 10 4 4M20 10l-4 4"/>',
        expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
        backward: '<path d="M11 6v12L3.5 12zM20.5 6v12L13 12z"/>',
        forward: '<path d="M13 6v12l7.5-6zM3.5 6v12L11 12z"/>',
        spinner: '<path d="M12 3a9 9 0 1 0 9 9"/>',
        warning: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/>'
    };
    var FA = {
        'fa-play': 'play', 'fa-pause': 'pause', 'fa-play-circle-o': 'play-circle', 'fa-play-circle': 'play-circle',
        'fa-pause-circle-o': 'pause-circle', 'fa-pause-circle': 'pause-circle', 'fa-volume-up': 'volume-up',
        'fa-volume-down': 'volume-up', 'fa-volume-off': 'volume-off', 'fa-expand': 'expand', 'fa-arrows-alt': 'expand',
        'fa-backward': 'backward', 'fa-step-backward': 'backward', 'fa-forward': 'forward', 'fa-step-forward': 'forward',
        'fa-spinner': 'spinner', 'fa-circle-o-notch': 'spinner', 'fa-refresh': 'spinner',
        'fa-exclamation-triangle': 'warning', 'fa-exclamation-circle': 'warning', 'fa-warning': 'warning'
    };
    function svg(name) {
        return '<svg class="player-icon" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8"'
            + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (PATHS[name] || PATHS.play) + '</svg>';
    }
    function swapIcons(box) {
        var tags = box.querySelectorAll('i[class*="fa-"]');
        for (var i = 0; i < tags.length; i++) {
            var names = (tags[i].getAttribute('class') || '').split(/\s+/);
            var name = '';
            for (var j = 0; j < names.length; j++)
                if (FA[names[j]])
                    name = FA[names[j]];
            var span = document.createElement('span');
            span.className = 'player-icon-wrap';
            span.innerHTML = name ? svg(name) : '';
            tags[i].replaceWith(span);
        }
    }
    function setIcons(box, playing) {
        var circle = q(box, 'playerCircle');
        var ctrl = q(box, 'playerInControls');
        if (circle)
            circle.innerHTML = svg(playing ? 'pause-circle' : 'play-circle');
        if (ctrl)
            ctrl.innerHTML = svg(playing ? 'pause' : 'play');
    }
    function init(box) {
        const found = q(box, 'video');
        if (!found || box.getAttribute('data-ready'))
            return;
        const video = found;
        box.setAttribute('data-ready', '1');
        swapIcons(box);
        video.controls = false;
        const track = q(box, 'track'), range = q(box, 'range'), shown = q(box, 'showDuration'), playing = q(box, 'playingDuration'), volume = q(box, 'volume'), percent = q(box, 'volumePercent'), spin = q(box, 'spin'), mute = q(box, 'mute');
        try {
            var saved = localStorage.getItem('volume');
            if (saved !== null)
                video.volume = Number(saved);
        }
        catch (e) { }
        video.addEventListener('loadedmetadata', function () {
            if (shown)
                shown.textContent = fmt(video.duration);
            if (spin)
                spin.style.display = 'none';
        });
        video.addEventListener('waiting', function () { if (spin)
            spin.style.display = 'flex'; });
        video.addEventListener('playing', function () { if (spin)
            spin.style.display = 'none'; });
        video.addEventListener('timeupdate', function () {
            var pct = video.duration ? video.currentTime / video.duration : 0;
            if (track)
                track.style.width = (pct * 100) + '%';
            if (range)
                range.value = String(pct * 60);
            if (playing)
                playing.textContent = fmt(video.currentTime);
        });
        video.addEventListener('ended', function () { setIcons(box, false); });
        video.addEventListener('volumechange', function () {
            if (volume)
                volume.value = String(Math.round(video.volume * 100));
            if (percent)
                percent.textContent = Math.round(video.volume * 100) + '%';
            if (mute)
                mute.innerHTML = video.volume === 0 ? svg('volume-off') : svg('volume-up');
            try {
                localStorage.setItem('volume', String(video.volume));
            }
            catch (e) { }
        });
        if (range)
            range.addEventListener('input', function () {
                if (video.duration)
                    video.currentTime = (video.duration / 60) * Number(range.value);
            });
        if (volume)
            volume.addEventListener('input', function () { video.volume = Number(volume.value) / 100; });
        if (video.readyState >= 1 && shown)
            shown.textContent = fmt(video.duration);
        if (spin && video.readyState >= 3)
            spin.style.display = 'none';
    }
    function boxVideo(box) {
        if (!box)
            return null;
        init(box);
        return q(box, 'video');
    }
    // Global functions referenced by onclick attributes in old post HTML.
    window.play = function () {
        var box = containerFromEvent(), video = boxVideo(box);
        if (!video)
            return;
        if (!box)
            return;
        if (video.paused) {
            video.play();
            setIcons(box, true);
        }
        else {
            video.pause();
            setIcons(box, false);
        }
    };
    window.next = function () { var v = boxVideo(containerFromEvent()); if (v)
        v.currentTime += 5; };
    window.previous = function () { var v = boxVideo(containerFromEvent()); if (v)
        v.currentTime -= 5; };
    window.fullscreen = function () { var v = boxVideo(containerFromEvent()); if (v && v.requestFullscreen)
        v.requestFullscreen(); };
    window.muteVolume = function () {
        var v = boxVideo(containerFromEvent());
        if (!v)
            return;
        if (v.volume === 0) {
            v.volume = Number(v.getAttribute('data-last-volume') || 1);
        }
        else {
            v.setAttribute('data-last-volume', String(v.volume));
            v.volume = 0;
        }
    };
    window.videoPreview = function (v) { v.muted = true; v.play(); };
    window.stopVideoPreview = function (v) { v.pause(); v.currentTime = 0; };
    function start() {
        var boxes = document.querySelectorAll('.video');
        for (var i = 0; i < boxes.length; i++)
            init(boxes[i]);
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', start);
    else
        start();
    // Client rendering mode: a new page was rendered without a reload.
    document.addEventListener('penrook:load', start);
})();
