// Reçoit les demandes de toast (testeur, service worker) et les affiche sur
// la page. Injecté à la demande : il ne s'installe qu'une fois par page.
if (typeof window.__toastHandlerInitialized === 'undefined') {
    window.__toastHandlerInitialized = true;

    // brand.js et toast-manager.js sont injectés juste avant ce script.
    const { showToast } = SorryIDHMoney.toast;

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action !== 'showToast') return false;
        // showToast vérifie lui-même que les notifications sont activées.
        try {
            const toast = showToast(request.message, request.options);
            Promise.resolve(toast)
                .then((shown) => sendResponse({ success: true, toastsEnabled: shown !== null }))
                .catch(() => sendResponse({ success: false }));
        } catch {
            sendResponse({ success: false });
            return false;
        }
        return true;
    });
}
