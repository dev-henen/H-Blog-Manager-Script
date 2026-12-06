/* Globals the theme runtime exposes for templates and old 1.x post HTML (inline onclick handlers). */
interface Window {
    /** cookies.js: show the notice, or dismiss it for good with `true`. */
    cookiesNotification: (dismiss?: boolean) => void;
    /** load-more.js: load the next batch of posts (old global name). */
    loadMorePosts: () => void;
    /** player.js: controls for 1.x `div.video` players. */
    play: () => void;
    next: () => void;
    previous: () => void;
    fullscreen: () => void;
    muteVolume: () => void;
    videoPreview: (v: HTMLVideoElement) => void;
    stopVideoPreview: (v: HTMLVideoElement) => void;
}
