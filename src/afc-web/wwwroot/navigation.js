// Remember the list context only for this tab; no account or preference data is stored.
(() => {
    let returnTarget = null;
    document.addEventListener("click", event => {
        const card = event.target.closest("a.trophy");
        if (card && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
            returnTarget = { id: card.id, y: window.scrollY };
        }
    });
    window.afcNavigation = {
        skip() {
            const main = document.getElementById("main-content");
            main?.focus();
            main?.scrollIntoView();
        },
        restore() {
            if (!returnTarget) return;
            const target = returnTarget;
            returnTarget = null;
            requestAnimationFrame(() => {
                document.getElementById(target.id)?.focus({ preventScroll: true });
                window.scrollTo({ top: target.y, behavior: "instant" });
            });
        }
    };
})();
