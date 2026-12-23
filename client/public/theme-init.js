// Pre-paint theme initializer loaded as a same-origin script so CSP keeps script-src 'self' with zero unsafe-inline.
(function () {
  try {
    var saved = localStorage.getItem('krikbuzz-theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  } catch (_e) {
    // ignore storage access errors
  }
})();
