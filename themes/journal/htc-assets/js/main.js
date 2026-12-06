function leftNavigation() {
    let content = document.getElementById('left-navigation');
    if(content.style.display == "block") {
        content.style.display = "none";
    } else {
        content.style.display = "block";
    }
}
function searchPanel() {
    let content = document.getElementById('search');
    if(content.style.display == "block") {
        content.style.display = "none";
    } else {
        content.style.display = "block";
    }
}
// Clicking the dark overlay around a panel closes it. One listener for the whole page,
// so it keeps working when the page is re-rendered in client rendering mode.
if (!window.journalPanels) {
    window.journalPanels = true;
    document.addEventListener('click', (event) => {
        if (event.target.id === 'left-navigation') {
            leftNavigation();
        } else if (event.target.id === 'search') {
            searchPanel();
        }
    });
}
