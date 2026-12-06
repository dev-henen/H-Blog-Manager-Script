/*
 * Default theme: plays HLS live streams (<video data-hls="https://….m3u8">).
 * Safari and most phones play HLS natively; elsewhere the bundled hls.js (js/vendor) is loaded once.
 * Starts again for every page rendered in App-style mode (penrook:load).
 */
(function () {
    if (window.penrookStream) return;
    window.penrookStream = true;
    var loading = null;

    function loadHls(base) {
        if (window.Hls) return Promise.resolve(window.Hls);
        if (!loading) {
            loading = new Promise(function (resolve, reject) {
                var s = document.createElement('script');
                s.src = base + 'vendor/hls.light.min.js';
                s.onload = function () { resolve(window.Hls); };
                s.onerror = reject;
                document.head.appendChild(s);
            });
        }
        return loading;
    }

    function start() {
        var me = document.querySelector('script[src*="/js/stream.js"]');
        var base = me ? me.getAttribute('src').replace(/stream\.js.*$/, '') : '/themes/default/js/';
        document.querySelectorAll('video[data-hls]').forEach(function (video) {
            if (video.getAttribute('data-ready')) return;
            video.setAttribute('data-ready', '1');
            var src = video.getAttribute('data-hls');
            if (video.canPlayType('application/vnd.apple.mpegurl')) {
                video.src = src;
                return;
            }
            loadHls(base).then(function (Hls) {
                if (!Hls || !Hls.isSupported()) { video.src = src; return; }
                var hls = new Hls({ lowLatencyMode: true });
                hls.loadSource(src);
                hls.attachMedia(video);
                hls.on(Hls.Events.ERROR, function (e, data) {
                    if (data.fatal) {
                        var note = video.parentNode.querySelector('.pf-stream-error');
                        if (note) note.hidden = false;
                    }
                });
            }).catch(function () { video.src = src; });
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
    document.addEventListener('penrook:load', start);
})();
