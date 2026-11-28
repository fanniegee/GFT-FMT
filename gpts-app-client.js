// Network-only application worker: never cache customer or payment data offline.
if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/app-worker.js').catch(() => {});
}
