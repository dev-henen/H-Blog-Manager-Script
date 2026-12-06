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
    function setIcons(box, playing) {
        var circle = q(box, 'playerCircle');
        var ctrl = q(box, 'playerInControls');
        if (circle)
            circle.innerHTML = playing ? "<i class='fa fa-pause-circle-o'></i>" : "<i class='fa fa-play-circle-o'></i>";
        if (ctrl)
            ctrl.innerHTML = playing ? "<i class='fa fa-pause'></i>" : "<i class='fa fa-play'></i>";
    }
    function init(box) {
        const found = q(box, 'video');
        if (!found || box.getAttribute('data-ready'))
            return;
        const video = found;
        box.setAttribute('data-ready', '1');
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
                mute.innerHTML = video.volume === 0 ? "<i class='fa fa-volume-off'></i>" : "<i class='fa fa-volume-up'></i>";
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
