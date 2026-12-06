function menuContent() {
    if(document.body.classList.contains('open-menu')) {
        document.body.classList.remove('open-menu');
    } else {
        document.body.classList.add('open-menu');
    }
}

// Looks the bar up each time: in client rendering mode the page is re-rendered.
window.onscroll = function() {
    const topNav = document.getElementById('top-navigation');
    if (!topNav) return;
    if(window.scrollY > 0) {
        topNav.classList.add('shadow');
    } else {
        topNav.classList.remove('shadow');
    }
}
